import { prisma } from '../utils/database';
import type { PrismaTransactionClient } from '../utils/database';
import { logger } from '../utils/logger';
import { logAuditEvent, recordAuditEvent } from './audit-service';
import { diffForAudit } from '../lib/audit/changes';
import { Prisma, RentalPenaltyMode } from '@prisma/client';
import { roundForCurrency } from '../lib/finance/currency-rounding';
import { hasForbiddenDecimals } from '../lib/rental/payment-schemas';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import {
  compteLocataireTx,
  libellePeriodeEcheance,
  remettrePenaliteTx,
  updateInstallmentStatus
} from './rental-installment-service';
import * as path from 'path';
import * as fs from 'fs/promises';
import { getProjectRoot } from '../utils/project-root';
import { runWithTenantContext } from '../utils/tenant-context';
import { t } from '../i18n';
import { contentMatchesDeclaredType, detectDocumentKind, extensionForKind } from '../utils/file-signature';
import { AppError, NotFoundError, BadRequestError } from '../middleware/error-middleware';
import { corrigerNomFichier } from '../utils/multipart-filename';
import { containsFoldedSql, searchWordsSql } from '../utils/sql-text-search';

// ---------------------------------------------------------------------------
// Pont vers le grand livre des comptes de tiers — lot 1, tâche 1.3
//
// Une pénalité appliquée est facturée au locataire (`PENALTY`), une pénalité
// remise lui est réglée (`WAIVER`). Les deux portent la clé de source du
// rétro-remplissage, `(RENTAL_PENALTY, id)`.
//
// `RentalInstallment.penalty_amount` n'entre jamais dans un mouvement : c'est
// un miroir dénormalisé de la somme des lignes `RentalPenalty` (voir
// `deletePenalty` plus bas, qui le recalcule ainsi). Le facturer en plus des
// lignes doublerait chaque pénalité au compte du locataire.
// ---------------------------------------------------------------------------

/**
 * Inscrit la pénalité au compte du locataire, puis ramène l'inscription au
 * montant courant de la pénalité si celui-ci a baissé depuis.
 *
 * Les deux gestes sont dans le même appel parce qu'ils répondent à la même
 * question — « que doit porter le compte pour cette pénalité ? » — et que le
 * chemin de recalcul (`calculatePenalty` sur une pénalité déjà existante) peut
 * emprunter l'un ou l'autre selon que la pénalité vient de naître ou qu'elle
 * est réévaluée.
 */
async function inscrirePenaliteTx(
  tx: PrismaTransactionClient,
  params: {
    tenantId: string;
    tenantClientId: string;
    penaltyId: string;
    montant: number;
    leaseId: string;
    periodYear?: number | null;
    periodMonth?: number | null;
    movementDate?: Date;
  }
): Promise<void> {
  const accountId = await compteLocataireTx(tx, params.tenantId, params.tenantClientId);
  const periode = libellePeriodeEcheance(params.periodYear, params.periodMonth);

  await remettrePenaliteTx(tx, {
    tenantId: params.tenantId,
    accountId,
    penaltyId: params.penaltyId,
    montantRestant: params.montant,
    labelPenalite: periode ? `Pénalité de retard sur l'échéance ${periode}` : 'Pénalité de retard',
    label: periode ? `Remise de la pénalité de retard sur l'échéance ${periode}` : 'Remise de la pénalité de retard',
    leaseId: params.leaseId,
    movementDate: params.movementDate
  });
}

/**
 * Get default penalty rule for tenant (or create default if none exists)
 * @param tenantId - Tenant ID
 * @returns Penalty rule
 */
export async function getDefaultPenaltyRule(tenantId: string) {
  let rule = await prisma.rentalPenaltyRule.findFirst({
    where: {
      tenant_id: tenantId,
      is_active: true
    },
    orderBy: {
      created_at: 'desc'
    }
  });

  // Create default rule if none exists
  if (!rule) {
    rule = await prisma.rentalPenaltyRule.create({
      data: {
        tenant_id: tenantId,
        is_active: true,
        grace_days: 0,
        mode: RentalPenaltyMode.PERCENT_OF_BALANCE,
        fixed_amount: 0,
        rate: 2, // 2 %, en pourcentage comme `RentalLease.penalty_rate` (2 = 2 %)
        cap_amount: null,
        min_balance_to_apply: null
      }
    });
  }

  return rule;
}

/**
 * Calculate penalty for an installment
 * @param tenantId - Tenant ID
 * @param installmentId - Installment ID
 * @param rule - Penalty rule to use (optional, will fetch default if not provided)
 * @param actorUserId - User triggering calculation (optional)
 * @returns Calculated penalty
 */
export async function calculatePenalty(tenantId: string, installmentId: string, rule?: any, actorUserId?: string) {
  // Get installment with tenant isolation
  const installment = await prisma.rentalInstallment.findFirst({
    where: {
      id: installmentId,
      tenant_id: tenantId
    },
    include: {
      lease: true
    }
  });

  if (!installment) {
    throw new NotFoundError(t('Échéance introuvable'));
  }

  // Bail clos : lecture seule (spec 053). Même code et même message que `assertLeaseWritable` ;
  // le bail est déjà chargé ci-dessus, la garde se fait donc sur lui.
  if (installment.lease.closed_at) {
    throw new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED');
  }

  // Une échéance annulée ne doit rien, une échéance soldée n'a plus de retard :
  // sans cette garde, un montant fixe (ou la route unitaire) créait une
  // pénalité et un débit au compte du locataire sur une pièce qui ne doit rien.
  if (installment.status === 'CANCELED') {
    throw new BadRequestError(t('Aucune pénalité ne se calcule sur une échéance annulée'));
  }
  if (installment.status === 'PAID') {
    throw new BadRequestError(t('Aucune pénalité ne se calcule sur une échéance entièrement payée'));
  }

  // Une pénalité ne se calcule que pour un bail actif (brouillon, suspendu,
  // terminé ou annulé : rien n'est dû au titre du retard).
  if (installment.lease.status !== 'ACTIVE') {
    throw new BadRequestError(t('Les pénalités ne se calculent que pour un bail actif'));
  }

  // Get penalty rule (use provided or fetch default)
  const penaltyRule = rule || (await getDefaultPenaltyRule(tenantId));

  // Use lease penalty settings if available, otherwise use tenant rule
  const graceDays = installment.lease.penalty_grace_days ?? penaltyRule.grace_days;
  const mode = installment.lease.penalty_mode ?? penaltyRule.mode;
  // Règle de l'agence (H36) : les colonnes du bail sont NOT NULL avec défaut 0,
  // donc « 0 » veut dire « non renseigné » et prend la valeur de la règle de
  // l'agence (sinon tous les baux existants à 0 perdaient leurs pénalités). Pour
  // ne pas pénaliser un bail, on le rend non actif ou on désactive la règle.
  // Les deux taux sont en pourcentage (2 = 2 %).
  const rate = Number(installment.lease.penalty_rate) || Number(penaltyRule.rate);
  const fixedAmount = Number(installment.lease.penalty_fixed_amount) || Number(penaltyRule.fixed_amount);
  const capAmount = installment.lease.penalty_cap_amount
    ? Number(installment.lease.penalty_cap_amount)
    : penaltyRule.cap_amount
      ? Number(penaltyRule.cap_amount)
      : null;

  // Check if installment is overdue (considering grace days)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDate = new Date(installment.due_date);
  dueDate.setHours(0, 0, 0, 0);
  const graceDate = new Date(dueDate);
  graceDate.setDate(graceDate.getDate() + graceDays);

  if (today <= graceDate) {
    throw new BadRequestError(t("Cette échéance n'est pas encore en retard (délai de grâce en cours)"));
  }

  // Calculate days late
  const daysLate = Math.floor((today.getTime() - dueDate.getTime()) / (1000 * 60 * 60 * 24));

  // Calculate penalty amount based on mode
  let penaltyAmount = 0;

  if (mode === RentalPenaltyMode.FIXED_AMOUNT) {
    penaltyAmount = fixedAmount;
  } else if (mode === RentalPenaltyMode.PERCENT_OF_RENT) {
    const rentAmount = Number(installment.amount_rent);
    // Convert percentage to decimal (e.g., 10% becomes 0.10)
    penaltyAmount = rentAmount * (rate / 100);
  } else if (mode === RentalPenaltyMode.PERCENT_OF_BALANCE) {
    const totalDue =
      Number(installment.amount_rent) + Number(installment.amount_service) + Number(installment.amount_other_fees);
    const paid = Number(installment.amount_paid);
    // Jamais négatif : un règlement qui entame déjà la pénalité (payé > loyer + charges)
    // laissait un solde négatif, donc une pénalité négative qui créditait le locataire.
    const balance = Math.max(0, totalDue - paid);
    // Convert percentage to decimal (e.g., 10% becomes 0.10)
    penaltyAmount = balance * (rate / 100);
  }

  // Franc CFA : à l'unité ; autre devise : au centime (jamais 3266,66 FCFA).
  penaltyAmount = roundForCurrency(penaltyAmount, installment.currency);

  // Apply cap if set
  if (capAmount && penaltyAmount > capAmount) {
    penaltyAmount = capAmount;
  }

  // Check minimum balance threshold if set
  if (penaltyRule.min_balance_to_apply) {
    const totalDue =
      Number(installment.amount_rent) + Number(installment.amount_service) + Number(installment.amount_other_fees);
    const paid = Number(installment.amount_paid);
    const balance = totalDue - paid;
    if (balance < Number(penaltyRule.min_balance_to_apply)) {
      penaltyAmount = 0; // No penalty if balance below threshold
    }
  }

  // La pénalité, le miroir qu'en garde l'échéance et le mouvement qui la
  // facture au locataire naissent ensemble ou pas du tout : une pénalité
  // enregistrée sans son mouvement resterait invisible du relevé, et un
  // mouvement sans sa pénalité ferait payer une dette sans pièce.
  const outcome = await prisma.$transaction(async tx => {
    // Verrou de l'échéance, puis relecture de la pénalité existante DANS la
    // transaction : deux calculs simultanés lisaient « aucune pénalité » et en
    // créaient chacun une, doublant le débit au compte du locataire.
    await tx.$queryRaw`SELECT id FROM rental_installments WHERE id = ${installmentId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
    const existingPenalty = await tx.rentalPenalty.findFirst({
      where: {
        installment_id: installmentId,
        tenant_id: tenantId
      },
      orderBy: {
        calculated_at: 'desc'
      }
    });

    // Une pénalité ajustée à la main n'est pas recalculée (comme dans le calcul de
    // masse) : on la rend telle quelle plutôt que d'en créer une seconde pour la
    // même échéance, qui doublerait le débit au compte du locataire.
    if (existingPenalty?.is_manual_override) {
      return { skipped: true as const, ligne: existingPenalty };
    }

    let ligne;
    if (existingPenalty) {
      // Update existing penalty
      ligne = await tx.rentalPenalty.update({
        where: {
          id: existingPenalty.id,
          tenant_id: tenantId
        },
        data: {
          calculated_at: new Date(),
          days_late: daysLate,
          mode: mode,
          rate: mode !== RentalPenaltyMode.FIXED_AMOUNT ? rate : null,
          fixed_amount: mode === RentalPenaltyMode.FIXED_AMOUNT ? fixedAmount : null,
          amount: penaltyAmount,
          calculatedAmount: penaltyAmount
        }
      });
    } else {
      // Create new penalty
      ligne = await tx.rentalPenalty.create({
        data: {
          tenant_id: tenantId,
          installment_id: installmentId,
          calculated_at: new Date(),
          days_late: daysLate,
          mode: mode,
          rate: mode !== RentalPenaltyMode.FIXED_AMOUNT ? rate : null,
          fixed_amount: mode === RentalPenaltyMode.FIXED_AMOUNT ? fixedAmount : null,
          amount: penaltyAmount,
          calculatedAmount: penaltyAmount,
          currency: installment.currency,
          is_manual_override: false,
          created_by_user_id: actorUserId || null
        }
      });
    }

    // Le retour anticipé ci-dessus écarte déjà l'ajustement manuel : ici la
    // pénalité vient d'être recalculée, l'échéance en garde le miroir.
    await tx.rentalInstallment.update({
      where: {
        id: installmentId,
        tenant_id: tenantId
      },
      data: {
        penalty_amount: penaltyAmount
      }
    });

    await inscrirePenaliteTx(tx, {
      tenantId,
      tenantClientId: installment.lease.primary_renter_client_id,
      penaltyId: ligne.id,
      montant: penaltyAmount,
      leaseId: installment.lease_id,
      periodYear: installment.period_year,
      periodMonth: installment.period_month,
      movementDate: ligne.calculated_at
    });

    return { skipped: false as const, ligne };
  });

  // Jamais la ligne Prisma brute : `override_reason` porte le JSON du justificatif
  // (chemin interne, id utilisateur) — voir `presenterPenalite`.
  if (outcome.skipped) {
    return presenterPenalite(outcome.ligne);
  }
  const penalty = outcome.ligne;

  // Update installment status
  await updateInstallmentStatus(tenantId, installmentId);

  logger.info('Penalty calculated', {
    penaltyId: penalty.id,
    installmentId,
    tenantId,
    amount: penaltyAmount,
    daysLate
  });

  // Audit log
  if (actorUserId) {
    logAuditEvent({
      actorUserId,
      tenantId,
      actionKey: 'RENTAL_PENALTY_CALCULATED',
      entityType: 'RENTAL_PENALTY',
      entityId: penalty.id,
      payload: {
        installmentId,
        amount: penaltyAmount,
        daysLate,
        mode
      }
    });
  }

  return presenterPenalite(penalty);
}

/**
 * Calculate penalties for all overdue installments
 * @param tenantId - Tenant ID (optional, if not provided calculates for all tenants)
 * @param actorUserId - User triggering calculation (optional)
 * @returns Calculation results
 */
export async function calculatePenaltiesForOverdueInstallments(tenantId?: string, actorUserId?: string) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Échéances échues et non soldées. Les Brouillon en font partie : une échéance
  // générée mais jamais émise reste due à sa date (règle `computeInstallmentStatus`).
  const where: any = {
    status: {
      in: ['DRAFT', 'DUE', 'PARTIAL', 'OVERDUE']
    },
    due_date: { lt: today },
    // Bail actif seulement : pas de pénalité sur un bail brouillon, suspendu,
    // terminé ou annulé.
    lease: { status: 'ACTIVE' }
  };

  if (tenantId) {
    where.tenant_id = tenantId;
  }

  const installments = await prisma.rentalInstallment.findMany({
    where,
    include: {
      lease: true
    }
  });

  const results = {
    processed: 0,
    errors: [] as string[],
    penalties: [] as any[]
  };

  const graceParAgence = new Map<string, number>();

  for (const installment of installments) {
    // Lecture transverse ci-dessus ; chaque echeance est traitee dans le
    // contexte de SON agence, pour le garde-fou Prisma.
    await runWithTenantContext({ tenantId: installment.tenant_id }, async () => {
      // Un bail clos (spec 053) est en lecture seule : sauté sans erreur ni calcul.
      if (installment.lease.closed_at) return;
      try {
        // Check if there's already a manual override penalty for this installment
        const existingPenalty = await prisma.rentalPenalty.findFirst({
          where: {
            installment_id: installment.id,
            tenant_id: installment.tenant_id,
            is_manual_override: true
          },
          orderBy: {
            calculated_at: 'desc'
          }
        });

        // Skip calculation if there's a manual override penalty
        if (existingPenalty) {
          logger.debug('Skipping penalty calculation for installment with manual override', {
            installmentId: installment.id,
            penaltyId: existingPenalty.id
          });
          return;
        }

        const dueDate = new Date(installment.due_date);
        dueDate.setHours(0, 0, 0, 0);
        // Même délai de grâce que `calculatePenalty` : bail, sinon règle de l'agence.
        let graceDays = installment.lease.penalty_grace_days;
        if (graceDays === null || graceDays === undefined) {
          if (!graceParAgence.has(installment.tenant_id)) {
            const regle = await getDefaultPenaltyRule(installment.tenant_id);
            graceParAgence.set(installment.tenant_id, regle.grace_days ?? 0);
          }
          graceDays = graceParAgence.get(installment.tenant_id) ?? 0;
        }
        const graceDate = new Date(dueDate);
        graceDate.setDate(graceDate.getDate() + graceDays);

        // Only calculate if overdue (past grace period)
        if (today > graceDate) {
          const penalty = await calculatePenalty(installment.tenant_id, installment.id, undefined, actorUserId);
          results.penalties.push(penalty);
          results.processed++;
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : 'Unknown error';
        results.errors.push(`Installment ${installment.id}: ${errorMsg}`);
        logger.error('Error calculating penalty for installment', {
          installmentId: installment.id,
          error: errorMsg
        });
      }
    });
  }

  logger.info('Penalty calculation job completed', {
    tenantId: tenantId || 'all',
    processed: results.processed,
    errors: results.errors.length
  });

  return results;
}

/**
 * Le champ `override_reason` porte, en JSON, la raison de l'ajustement, le
 * montant calculé d'origine (`calculatedAmount`) et le justificatif éventuel.
 * Il peut aussi contenir du texte brut, écrit avant ce format.
 */
function lireAjustement(brut: string | null | undefined): {
  reason: string | null;
  calculatedAmount: number | null;
  raw: Record<string, unknown>;
} {
  if (!brut) return { reason: null, calculatedAmount: null, raw: {} };
  try {
    const parsed = JSON.parse(brut);
    if (parsed && typeof parsed === 'object') {
      const calc = parsed.calculatedAmount;
      return {
        reason: typeof parsed.reason === 'string' ? parsed.reason : null,
        calculatedAmount: typeof calc === 'number' ? calc : null,
        raw: parsed
      };
    }
  } catch {
    // texte brut
  }
  return { reason: brut, calculatedAmount: null, raw: { reason: brut } };
}

/**
 * Justificatif joint, sans chemin interne ni identifiant d'utilisateur : le
 * fichier se télécharge par la route authentifiée de la pénalité.
 */
function lireJustificatif(
  brut: string | null | undefined
): { fileName: string | null; uploadedAt: string | null } | null {
  const j = lireAjustement(brut).raw.justification;
  if (!j || typeof j !== 'object') return null;
  const { fileName, uploadedAt } = j as { fileName?: unknown; uploadedAt?: unknown };
  return {
    fileName: typeof fileName === 'string' ? fileName : null,
    uploadedAt: typeof uploadedAt === 'string' ? uploadedAt : null
  };
}

/**
 * Expose l'ajustement : `amount` reste le montant retenu (celui du compte du
 * locataire) ; une pénalité ajustée porte en plus `calculated_amount` (montant
 * calculé d'origine, quand il est connu), `adjusted_amount` et
 * `adjustment_reason` (BUG-2026-09-28-024).
 */
export function presenterPenalite<
  T extends {
    amount: unknown;
    is_manual_override: boolean;
    override_reason: string | null;
    calculatedAmount?: unknown;
  }
>(penalty: T) {
  // Le montant calculé vient de la colonne `calculatedAmount` quand elle est
  // renseignée (toute pénalité, ajustée ou non) ; sinon, du JSON d'ajustement
  // écrit avant la colonne (rétrocompatibilité).
  const colonne =
    penalty.calculatedAmount !== null && penalty.calculatedAmount !== undefined
      ? Number(penalty.calculatedAmount)
      : null;
  const justification = lireJustificatif(penalty.override_reason);
  if (!penalty.is_manual_override) {
    return {
      ...penalty,
      // Le champ brut porte le JSON du justificatif (chemin interne, id
      // utilisateur) : il ne sort jamais tel quel (BUG-2026-11-04-014).
      override_reason: null,
      justification,
      calculated_amount: colonne,
      adjusted_amount: null,
      adjustment_reason: null
    };
  }
  const ajustement = lireAjustement(penalty.override_reason);
  return {
    ...penalty,
    override_reason: ajustement.reason,
    justification,
    // Pour une pénalité ajustée, le JSON d'ajustement prime : la migration a
    // rempli la colonne avec `amount` pour l'existant, donc avec le montant déjà
    // ajusté, alors que le JSON a gardé le calcul d'origine.
    calculated_amount: ajustement.calculatedAmount ?? colonne,
    adjusted_amount: Number(penalty.amount),
    adjustment_reason: ajustement.reason
  };
}

/**
 * Update penalty manually (override)
 * @param tenantId - Tenant ID
 * @param penaltyId - Penalty ID
 * @param amount - New penalty amount
 * @param reason - Override reason
 * @param actorUserId - User updating the penalty
 * @returns Updated penalty
 */
export async function updatePenalty(
  tenantId: string,
  penaltyId: string,
  amount: number,
  reason: string,
  actorUserId: string
) {
  const penalty = await prisma.rentalPenalty.findFirst({
    where: {
      id: penaltyId,
      tenant_id: tenantId
    },
    include: {
      installment: true
    }
  });

  if (!penalty) {
    throw new NotFoundError(t('Pénalité introuvable'));
  }

  await assertLeaseWritable(prisma, tenantId, penalty.installment.lease_id);

  // Franc CFA : montant entier, refusé (400) et non arrondi, comme ailleurs.
  if (hasForbiddenDecimals(amount, penalty.installment?.currency)) {
    throw new BadRequestError(t('Le montant doit être un nombre entier en FCFA.'));
  }

  // Le JSON peut déjà porter un justificatif joint avant tout ajustement : on le
  // lit toujours, sinon l'ajustement l'écraserait.
  const ancienAjustement = lireAjustement(penalty.override_reason);

  // Le geste commercial de la gestionnaire et sa trace au compte du locataire
  // sont indivisibles : une pénalité ramenée à zéro dont le compte garderait le
  // débit laisserait le locataire débiteur d'une pénalité qu'on lui a remise.
  const updatedPenalty = await prisma.$transaction(async tx => {
    // Update penalty
    const ligne = await tx.rentalPenalty.update({
      where: {
        id: penaltyId,
        tenant_id: tenantId
      },
      data: {
        amount: amount,
        // Un ajustement ne touche JAMAIS au montant calculé : on ne le renseigne
        // que s'il est nul (pénalité antérieure à la colonne), sans écraser.
        calculatedAmount:
          penalty.calculatedAmount !== null && penalty.calculatedAmount !== undefined
            ? undefined
            : (ancienAjustement.calculatedAmount ?? (penalty.is_manual_override ? undefined : Number(penalty.amount))),
        is_manual_override: true,
        // Le montant calculé d'origine survit à l'ajustement (et aux suivants) ;
        // le justificatif déjà joint aussi.
        override_reason: JSON.stringify({
          ...ancienAjustement.raw,
          reason,
          calculatedAmount:
            ancienAjustement.calculatedAmount ?? (penalty.is_manual_override ? null : Number(penalty.amount))
        }),
        created_by_user_id: actorUserId
      }
    });

    // Update installment penalty amount
    await tx.rentalInstallment.update({
      where: {
        id: penalty.installment_id,
        tenant_id: tenantId
      },
      data: {
        penalty_amount: amount
      }
    });

    const bail = await tx.rentalLease.findFirst({
      where: { id: penalty.installment.lease_id, tenant_id: tenantId },
      select: { primary_renter_client_id: true }
    });

    if (bail) {
      await inscrirePenaliteTx(tx, {
        tenantId,
        tenantClientId: bail.primary_renter_client_id,
        penaltyId,
        montant: amount,
        leaseId: penalty.installment.lease_id,
        periodYear: penalty.installment.period_year,
        periodMonth: penalty.installment.period_month,
        movementDate: new Date()
      });
    }

    return ligne;
  });

  // Update installment status
  await updateInstallmentStatus(tenantId, penalty.installment_id);

  logger.info('Penalty manually updated', {
    penaltyId,
    tenantId,
    amount
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'RENTAL_PENALTY_UPDATED',
    entityType: 'RENTAL_PENALTY',
    entityId: penaltyId,
    payload: {
      oldAmount: Number(penalty.amount),
      newAmount: amount,
      reason
    },
    changes: diffForAudit(penalty as unknown as Record<string, unknown>, {
      amount,
      is_manual_override: true,
      override_reason: reason
    })
  });

  return presenterPenalite(updatedPenalty);
}

/**
 * Get penalty by ID
 * @param tenantId - Tenant ID
 * @param penaltyId - Penalty ID
 * @returns Penalty or null
 */
export async function getPenaltyById(tenantId: string, penaltyId: string) {
  const penalty = await prisma.rentalPenalty.findFirst({
    where: {
      id: penaltyId,
      tenant_id: tenantId
    },
    include: {
      installment: {
        include: {
          lease: {
            select: {
              id: true,
              lease_number: true
            }
          }
        }
      },
      createdBy: {
        select: {
          id: true,
          email: true,
          fullName: true
        }
      }
    }
  });

  return penalty ? presenterPenalite(penalty) : penalty;
}

/**
 * List penalties with filters
 * @param tenantId - Tenant ID
 * @param filters - Optional filters
 * @returns List of penalties
 */
export async function listPenalties(
  tenantId: string,
  filters: {
    leaseId?: string;
    installmentId?: string;
    search?: string;
    from?: string;
    to?: string;
    adjusted?: boolean;
    hasJustification?: boolean;
    minAmount?: number;
    maxAmount?: number;
    page: number;
    limit: number;
  }
) {
  const search = filters.search?.trim();
  const where: Prisma.RentalPenaltyWhereInput = {
    tenant_id: tenantId,
    ...(filters.leaseId ? { installment: { lease_id: filters.leaseId } } : {}),
    ...(filters.installmentId ? { installment_id: filters.installmentId } : {}),
    ...(filters.from || filters.to
      ? {
          calculated_at: {
            ...(filters.from ? { gte: new Date(`${filters.from}T00:00:00.000Z`) } : {}),
            ...(filters.to ? { lte: new Date(`${filters.to}T23:59:59.999Z`) } : {})
          }
        }
      : {}),
    ...(filters.adjusted !== undefined ? { is_manual_override: filters.adjusted } : {}),
    ...(filters.minAmount !== undefined || filters.maxAmount !== undefined
      ? {
          amount: {
            ...(filters.minAmount !== undefined ? { gte: filters.minAmount } : {}),
            ...(filters.maxAmount !== undefined ? { lte: filters.maxAmount } : {})
          }
        }
      : {}),
    ...(filters.hasJustification === true
      ? { override_reason: { contains: '"justification":{' } }
      : filters.hasJustification === false
        ? { OR: [{ override_reason: null }, { NOT: { override_reason: { contains: '"justification":{' } } }] }
        : {})
  };
  let pageIds: string[] | undefined;
  let searchTotal: number | undefined;
  if (search) {
    const clauses = [Prisma.sql`p.tenant_id = ${tenantId}`];
    if (filters.leaseId)
      clauses.push(
        Prisma.sql`EXISTS (SELECT 1 FROM rental_installments i WHERE i.id = p.installment_id AND i.tenant_id = ${tenantId} AND i.lease_id = ${filters.leaseId}::uuid)`
      );
    if (filters.installmentId) clauses.push(Prisma.sql`p.installment_id = ${filters.installmentId}::uuid`);
    if (filters.from) clauses.push(Prisma.sql`p.calculated_at >= ${new Date(`${filters.from}T00:00:00.000Z`)}`);
    if (filters.to) clauses.push(Prisma.sql`p.calculated_at <= ${new Date(`${filters.to}T23:59:59.999Z`)}`);
    if (filters.adjusted !== undefined) clauses.push(Prisma.sql`p.is_manual_override = ${filters.adjusted}`);
    if (filters.minAmount !== undefined) clauses.push(Prisma.sql`p.amount >= ${filters.minAmount}::numeric`);
    if (filters.maxAmount !== undefined) clauses.push(Prisma.sql`p.amount <= ${filters.maxAmount}::numeric`);
    if (filters.hasJustification !== undefined)
      clauses.push(
        Prisma.sql`(COALESCE(p.override_reason, '') LIKE ${'%"justification":{%'}) = ${filters.hasJustification}`
      );
    clauses.push(
      searchWordsSql(
        search,
        word =>
          Prisma.sql`(${Prisma.join(
            [
              containsFoldedSql(Prisma.sql`p.override_reason`, word),
              containsFoldedSql(Prisma.sql`concat(p.days_late::text, ' jours')`, word)
            ],
            ' OR '
          )})`
      )
    );
    const from = Prisma.sql`FROM rental_penalties p WHERE ${Prisma.join(clauses, ' AND ')}`;
    const [counts, ids] = await Promise.all([
      prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`SELECT count(*) AS total ${from}`),
      prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT p.id ${from} ORDER BY p.calculated_at DESC, p.id DESC LIMIT ${filters.limit} OFFSET ${(filters.page - 1) * filters.limit}`
      )
    ]);
    searchTotal = Number(counts[0]?.total ?? 0);
    pageIds = ids.map(row => row.id);
  }
  const [penalties, total] = await Promise.all([
    prisma.rentalPenalty.findMany({
      where: pageIds ? { tenant_id: tenantId, id: { in: pageIds } } : where,
      include: {
        installment: {
          include: {
            lease: {
              select: {
                id: true,
                lease_number: true
              }
            }
          }
        },
        createdBy: {
          select: {
            id: true,
            email: true,
            fullName: true
          }
        }
      },
      orderBy: [{ calculated_at: 'desc' }, { id: 'desc' }],
      ...(pageIds ? {} : { skip: (filters.page - 1) * filters.limit, take: filters.limit })
    }),
    pageIds ? Promise.resolve(searchTotal ?? 0) : prisma.rentalPenalty.count({ where })
  ]);

  return { items: penalties.map(presenterPenalite), total };
}

/**
 * Delete penalty
 * @param tenantId - Tenant ID
 * @param penaltyId - Penalty ID
 * @param actorUserId - User deleting the penalty
 * @returns Deleted penalty
 */
export async function deletePenalty(tenantId: string, penaltyId: string, actorUserId: string) {
  const penalty = await prisma.rentalPenalty.findFirst({
    where: {
      id: penaltyId,
      tenant_id: tenantId
    },
    include: {
      installment: true
    }
  });

  if (!penalty) {
    throw new NotFoundError(t('Pénalité introuvable'));
  }

  await assertLeaseWritable(prisma, tenantId, penalty.installment.lease_id);

  // La suppression et la remise qu'elle vaut au compte du locataire sont
  // indivisibles : une pénalité supprimée dont le débit resterait inscrit
  // rendrait le solde faux sans que rien ne le signale.
  await prisma.$transaction(async tx => {
    // Delete penalty
    await tx.rentalPenalty.delete({
      where: {
        id: penaltyId,
        tenant_id: tenantId
      }
    });

    // Recalculate installment penalty amount (set to 0 if no other penalties)
    const remainingPenalties = await tx.rentalPenalty.findMany({
      where: {
        installment_id: penalty.installment_id,
        tenant_id: tenantId
      }
    });

    const totalPenaltyAmount = remainingPenalties.reduce((sum, p) => sum + Number(p.amount), 0);

    // Update installment penalty amount
    await tx.rentalInstallment.update({
      where: {
        id: penalty.installment_id,
        tenant_id: tenantId
      },
      data: {
        penalty_amount: totalPenaltyAmount
      }
    });

    // Critical action: audit trail written in the same transaction (before
    // the early return below, which must not skip it).
    await recordAuditEvent(tx, {
      actorUserId,
      tenantId,
      actionKey: 'RENTAL_PENALTY_DELETED',
      entityType: 'RENTAL_PENALTY',
      entityId: penaltyId,
      payload: {
        installmentId: penalty.installment_id,
        amount: Number(penalty.amount)
      }
    });

    const bail = await tx.rentalLease.findFirst({
      where: { id: penalty.installment.lease_id, tenant_id: tenantId },
      select: { primary_renter_client_id: true }
    });

    if (!bail) {
      return;
    }

    const periode = libellePeriodeEcheance(penalty.installment.period_year, penalty.installment.period_month);

    await remettrePenaliteTx(tx, {
      tenantId,
      accountId: await compteLocataireTx(tx, tenantId, bail.primary_renter_client_id),
      penaltyId,
      montantRestant: 0,
      label: periode ? `Remise de la pénalité de retard sur l'échéance ${periode}` : 'Remise de la pénalité de retard',
      leaseId: penalty.installment.lease_id,
      movementDate: new Date()
    });
  });

  // Update installment status
  await updateInstallmentStatus(tenantId, penalty.installment_id);

  logger.info('Penalty deleted', {
    penaltyId,
    tenantId,
    actorUserId
  });

  return penalty;
}

/**
 * Upload justification document for a penalty
 * @param tenantId - Tenant ID
 * @param penaltyId - Penalty ID
 * @param file - Uploaded file (from multer)
 * @param actorUserId - User uploading the document
 * @returns Updated penalty with justification URL
 */
export async function uploadPenaltyJustification(
  tenantId: string,
  penaltyId: string,
  file: Express.Multer.File,
  actorUserId: string
) {
  const penalty = await prisma.rentalPenalty.findFirst({
    where: {
      id: penaltyId,
      tenant_id: tenantId
    },
    include: {
      installment: { select: { lease_id: true } }
    }
  });

  if (!penalty) {
    throw new NotFoundError(t('Pénalité introuvable'));
  }

  await assertLeaseWritable(prisma, tenantId, penalty.installment.lease_id);

  // Validate file type (PDF, images, documents)
  const allowedTypes = [
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'image/jpeg',
    'image/png',
    'image/jpg'
  ];

  if (!file.mimetype || !allowedTypes.includes(file.mimetype)) {
    throw new BadRequestError(
      t('Type de fichier invalide. Formats acceptés : {{types}}', { types: allowedTypes.join(', ') })
    );
  }

  // Le contenu doit correspondre au type déclaré : un faux .png (texte, HTML…)
  // est refusé (BUG-2026-11-04-019).
  if (!file.buffer || !contentMatchesDeclaredType(file.buffer, file.mimetype)) {
    throw new BadRequestError(
      t('Le contenu du fichier ne correspond pas à son type. Envoyez un vrai PDF, DOC, DOCX, JPEG ou PNG.')
    );
  }

  // Generate file path
  const projectRoot = getProjectRoot();
  const uploadDir = path.join(projectRoot, 'uploads', 'rental', 'penalties', penaltyId);
  await fs.mkdir(uploadDir, { recursive: true });

  // L'extension vient du type détecté par signature, jamais du nom envoyé.
  const detectedKind = detectDocumentKind(file.buffer);
  if (!detectedKind) {
    throw new BadRequestError(
      t('Le contenu du fichier ne correspond pas à son type. Envoyez un vrai PDF, DOC, DOCX, JPEG ou PNG.')
    );
  }
  const fileName = `justification-${Date.now()}-${Math.random().toString(36).substring(7)}${extensionForKind(detectedKind)}`;
  const filePath = path.join(uploadDir, fileName);

  // Save file
  await fs.writeFile(filePath, file.buffer);

  const fileUrl = `/uploads/rental/penalties/${penaltyId}/${fileName}`;

  const nomFichier = corrigerNomFichier(file.originalname);

  // Store justification info in override_reason as JSON
  // Format: { "reason": "...", "justification": { "fileUrl": "...", "fileName": "...", ... } }
  let justificationInfo: any = {};
  if (penalty.override_reason) {
    try {
      justificationInfo = JSON.parse(penalty.override_reason);
    } catch {
      // If not JSON, store original reason
      justificationInfo = { reason: penalty.override_reason };
    }
  }

  // Ancien justificatif, supprimé une fois le nouveau enregistré.
  const previousFileUrl: unknown = justificationInfo?.justification?.fileUrl;

  justificationInfo.justification = {
    fileUrl,
    fileName: nomFichier,
    uploadedAt: new Date().toISOString(),
    uploadedBy: actorUserId
  };

  let updatedPenalty;
  try {
    updatedPenalty = await prisma.rentalPenalty.update({
      where: {
        id: penaltyId,
        tenant_id: tenantId
      },
      data: {
        override_reason: JSON.stringify(justificationInfo)
      }
    });
  } catch (dbError) {
    // Écriture en base échouée : le fichier qu'on vient d'écrire n'est référencé nulle part.
    await fs.unlink(filePath).catch(() => undefined);
    throw dbError;
  }

  // Seulement un fichier de CETTE pénalité (même dossier), jamais un chemin libre.
  const previousPrefix = `/uploads/rental/penalties/${penaltyId}/`;
  if (
    typeof previousFileUrl === 'string' &&
    previousFileUrl.startsWith(previousPrefix) &&
    previousFileUrl !== fileUrl
  ) {
    const previousName = path.basename(previousFileUrl);
    await fs.unlink(path.join(uploadDir, previousName)).catch(() => undefined);
  }

  logger.info('Penalty justification uploaded', {
    penaltyId,
    tenantId,
    fileName: nomFichier,
    fileUrl
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'RENTAL_PENALTY_JUSTIFICATION_UPLOADED',
    entityType: 'RENTAL_PENALTY',
    entityId: penaltyId,
    payload: {
      fileName: nomFichier,
      fileUrl
    }
  });

  // Le chemin interne ne sort pas : le fichier se télécharge par la route
  // authentifiée du justificatif.
  return presenterPenalite(updatedPenalty);
}
