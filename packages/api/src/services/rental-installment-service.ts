import { prisma } from '../utils/database';
import type { PrismaTransactionClient } from '../utils/database';
import { logger } from '../utils/logger';
import { RentalInstallmentStatus, RentalLeaseStatus, ThirdPartyMovementType } from '@prisma/client';
import { buildInstallmentForPeriod } from '../lib/finance/installment-builder';
import { appendThirdPartyMovementTx, getOrCreateTenantAccountTx } from '../lib/finance/ledger';
import { roundMoney } from '../lib/finance/money';
import { lockLeaseAndInstallmentsTx, lockThirdPartyAccountsTx } from '../lib/finance/ledger-locks';
import { distributeInstallmentToPartnersOrThrowTx, reversePartnerDistributionsTx } from '../lib/finance/partnerships';
import type { FinanceSourceType } from '../lib/finance/types';
import { computeInstallmentStatus, startOfDay, type InstallmentForStatus } from '../lib/finance/installment-status';
import { listBillingPeriods } from '../lib/rental/installment-periods';
import { withEffectiveAmounts } from '../lib/lease-lifecycle/effective-rent';
import { logAuditEvent } from './audit-service';
import { runWithTenantContext } from '../utils/tenant-context';
import { t } from '../i18n';
import { pendingDeclarationsByInstallment } from '../lib/rental/declared-payment/declaration-queries';
import type { PendingDeclarationSummary } from '../lib/rental/declared-payment/types';
import { applyInstallmentListExtras, type InstallmentListExtras } from '../lib/rental/lease-list-filters';
import { BadRequestError, ConflictError, NotFoundError } from '../middleware/error-middleware';

// ---------------------------------------------------------------------------
// Pont vers le grand livre des comptes de tiers — lot 1, tâche 1.3
//
// Ces fonctions sont partagées par les quatre services locatifs qui font
// bouger une créance (échéances, paiements, pénalités, déclarations). Elles
// vivent ici, et non dans `lib/finance/`, parce que ce branchement ne rouvre
// pas le contrat gelé du grand livre : elles n'ajoutent aucune règle
// financière, elles traduisent une pièce locative en paramètres de mouvement.
//
// Deux invariants les gouvernent, et rien ne doit les contourner :
//
//   1. **Elles n'écrivent que par un client de transaction.** Le mouvement
//      naît dans la même transaction que la pièce qui le provoque, ou il ne
//      naît pas (décision D3 du plan de mise en œuvre). Aucune ne prend
//      `prisma` : leur signature l'interdit.
//   2. **Elles reprennent les clés de source du rétro-remplissage**
//      (`rebuildThirdPartyAccount`, `lib/finance/ledger.ts`) : même
//      `sourceType` et même `sourceId` pour une même pièce. Sans cela, une
//      pièce porterait deux mouvements — celui écrit au fil de l'eau, puis
//      celui rejoué par le rétro-remplissage, que l'unicité
//      `(source_type, source_id, type)` ne reconnaîtrait pas comme le même.
// ---------------------------------------------------------------------------

/**
 * Noms de mois sans accent, identiques à ceux du rétro-remplissage et de la
 * campagne de facturation : les trois chemins écrivent sur le même relevé, et
 * « Loyer de fevrier 2026 » ne doit pas y côtoyer « Loyer de février 2026 ».
 */
const MOIS_FR = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre'
];

const MOIS_AVEC_ELISION = new Set(['avril', 'août', 'octobre']);

/** « de fevrier 2026 » ou « d'octobre 2026 », prêt à suivre « Loyer » ou « l'échéance ». */
export function libellePeriodeEcheance(periodYear?: number | null, periodMonth?: number | null): string | null {
  if (!periodYear || !periodMonth) {
    return null;
  }
  const mois = MOIS_FR[(periodMonth - 1 + 12) % 12] ?? `mois ${periodMonth}`;
  return `${MOIS_AVEC_ELISION.has(mois) ? `d'${mois}` : `de ${mois}`} ${periodYear}`;
}

/**
 * Montant facturé par une échéance : loyer + charges + autres frais.
 *
 * `penalty_amount` en est volontairement exclu. Ce champ est un miroir
 * dénormalisé des lignes `RentalPenalty` (voir `deletePenalty` dans
 * `rental-penalty-service.ts`, qui le recalcule comme la somme des pénalités
 * restantes) ; or chaque pénalité porte déjà son propre mouvement `PENALTY`.
 * L'inclure ici facturerait deux fois la même pénalité. Même calcul que le
 * rétro-remplissage et que la campagne de facturation.
 */
export function montantFactureEcheance(installment: {
  amount_rent: unknown;
  amount_service: unknown;
  amount_other_fees: unknown;
}): number {
  return roundMoney(
    Number(installment.amount_rent ?? 0) +
      Number(installment.amount_service ?? 0) +
      Number(installment.amount_other_fees ?? 0)
  );
}

/**
 * Compte de tiers du locataire, créé au besoin, dans la transaction courante.
 *
 * Échoue plutôt que de renvoyer `null` : un compte impossible à ouvrir veut
 * dire que le `TenantClient` n'existe pas ou n'appartient pas à ce tenant. Un
 * mouvement perdu en silence rendrait le solde faux sans que rien ne le
 * signale — c'est exactement ce que la transaction est là pour empêcher.
 * Même parti pris que la campagne de facturation.
 */
export async function compteLocataireTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  tenantClientId: string
): Promise<string> {
  const compte = await getOrCreateTenantAccountTx(tx, tenantId, tenantClientId);
  if (!compte) {
    throw new Error(`Compte de tiers introuvable ou impossible à créer pour le locataire ${tenantClientId}`);
  }
  return compte.id;
}

/**
 * Compte de tiers du locataire principal d'un bail. Renvoie `null` si le bail
 * n'existe pas ou n'appartient pas au tenant : il n'y a alors aucune créance à
 * inscrire, et l'isolation multi-tenant est vérifiée ici comme ailleurs.
 *
 * `bienEnAssociation` : le bien loué, seulement s'il appartient à une
 * association. Lu ici pour que l'émission des autres n'ait rien à chercher.
 */
export async function compteLocataireDuBailTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  leaseId: string
): Promise<{ accountId: string; tenantClientId: string; bienEnAssociation: string | null } | null> {
  const bail = await tx.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { primary_renter_client_id: true, property_id: true, property: { select: { partnershipId: true } } }
  });

  if (!bail) {
    return null;
  }

  return {
    accountId: await compteLocataireTx(tx, tenantId, bail.primary_renter_client_id),
    tenantClientId: bail.primary_renter_client_id,
    bienEnAssociation: bail.property?.partnershipId ? bail.property_id : null
  };
}

/**
 * Même compte, verrouillé : à appeler avant d'écrire sur les comptes des associés
 * du bien, pour respecter l'ordre commun (`lib/finance/ledger-locks.ts`).
 */
export async function verrouillerCompteDuBailTx(tx: PrismaTransactionClient, tenantId: string, leaseId: string) {
  const compte = await compteLocataireDuBailTx(tx, tenantId, leaseId);
  if (compte) {
    await lockThirdPartyAccountsTx(tx, tenantId, [compte.accountId]);
  }
  return compte;
}

/**
 * Somme algébrique (facturé − réglé) de ce qu'une pièce a déjà inscrit au
 * grand livre. Sert à annuler ou corriger une pièce sans faire d'hypothèse sur
 * les mouvements qu'elle a produits : on lit ce qui est écrit plutôt que de le
 * redéduire du montant courant de la pièce, qui a pu changer entre-temps.
 */
export async function soldePieceTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  sourceType: FinanceSourceType,
  sourceId: string
): Promise<number> {
  const mouvements = await tx.thirdPartyMovement.findMany({
    where: { tenantId, sourceType, sourceId },
    select: { debit: true, credit: true }
  });

  // Une échéance révisée porte, en plus de ses propres mouvements, les
  // ajustements écrits par chaque révision de loyer (`LEASE_REVISION`, pièce
  // `<échéance>:<révision>`, voir `lib/lease-lifecycle`). Les oublier ici
  // ferait annuler l'ancien montant d'une échéance et laisser l'écart au compte.
  if (sourceType === 'RENTAL_INSTALLMENT') {
    const ajustements = await tx.thirdPartyMovement.findMany({
      where: { tenantId, sourceType: 'LEASE_REVISION', sourceId: { startsWith: `${sourceId}:` } },
      select: { debit: true, credit: true }
    });
    mouvements.push(...ajustements);
  }

  return roundMoney(mouvements.reduce((somme, m) => somme + Number(m.debit ?? 0) - Number(m.credit ?? 0), 0));
}

/**
 * Écrit le mouvement inverse d'une pièce annulée ou supprimée.
 *
 * Le sens est celui que la pièce avait réellement pris au grand livre, pas
 * celui qu'on lui suppose : une échéance annulée se règle, une allocation
 * annulée se refacture. Une pièce qui n'a rien inscrit, ou déjà neutralisée,
 * ne produit aucun mouvement.
 */
export async function annulerPieceTx(
  tx: PrismaTransactionClient,
  params: {
    tenantId: string;
    accountId: string;
    sourceType: FinanceSourceType;
    sourceId: string;
    label: string;
    leaseId?: string | null;
    movementDate?: Date;
  }
) {
  const solde = await soldePieceTx(tx, params.tenantId, params.sourceType, params.sourceId);

  if (solde === 0) {
    return null;
  }

  return appendThirdPartyMovementTx(tx, {
    accountId: params.accountId,
    tenantId: params.tenantId,
    type: ThirdPartyMovementType.VOID,
    billed: solde < 0 ? -solde : undefined,
    settled: solde > 0 ? solde : undefined,
    label: params.label,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    leaseId: params.leaseId ?? null,
    movementDate: params.movementDate
  });
}

/**
 * Ramène au grand livre une pénalité dont le montant dû a baissé : remise
 * accordée par la gestionnaire, recalcul à la baisse, ou suppression pure et
 * simple (`montantRestant` vaut alors 0).
 *
 * Le grand livre est idempotent par `(sourceType, sourceId, type)` : une
 * pénalité ne peut donc porter qu'un mouvement `PENALTY` et qu'un mouvement
 * `WAIVER`. Une seconde baisse sur la même pénalité, comme une révision à la
 * hausse, n'a pas de clé disponible : on la journalise plutôt que d'écrire un
 * mouvement dont la clé serait absorbée en silence par l'unicité.
 */
export async function remettrePenaliteTx(
  tx: PrismaTransactionClient,
  params: {
    tenantId: string;
    accountId: string;
    penaltyId: string;
    montantRestant: number;
    label: string;
    /** Libellé d'un complément de pénalité (hausse). Absent : « Pénalité de retard ». */
    labelPenalite?: string;
    leaseId?: string | null;
    movementDate?: Date;
  }
) {
  // Net déjà inscrit pour cette pénalité : le mouvement d'origine (clé
  // `<id>`) et les compléments (clés `<id>:<n>`).
  const mouvements = await tx.thirdPartyMovement.findMany({
    where: { tenantId: params.tenantId, sourceType: 'RENTAL_PENALTY', sourceId: params.penaltyId },
    select: { debit: true, credit: true, type: true, sourceId: true }
  });
  const complements = await tx.thirdPartyMovement.findMany({
    where: {
      tenantId: params.tenantId,
      sourceType: 'RENTAL_PENALTY',
      sourceId: { startsWith: `${params.penaltyId}:` }
    },
    select: { debit: true, credit: true, type: true, sourceId: true }
  });
  const tous = [...mouvements, ...complements];
  const solde = roundMoney(tous.reduce((somme, m) => somme + Number(m.debit ?? 0) - Number(m.credit ?? 0), 0));
  const ecart = roundMoney(solde - roundMoney(params.montantRestant));

  if (ecart === 0) {
    return null;
  }

  const baisse = ecart > 0;
  const type = baisse ? ThirdPartyMovementType.WAIVER : ThirdPartyMovementType.PENALTY;
  // La clé d'unicité est `(sourceType, sourceId, type)` : le premier mouvement
  // de chaque type garde l'id de la pénalité, les suivants un suffixe unique.
  const premier = !tous.some(m => m.type === type && m.sourceId === params.penaltyId);
  const sourceId = premier ? params.penaltyId : `${params.penaltyId}:${tous.length}`;

  return appendThirdPartyMovementTx(tx, {
    accountId: params.accountId,
    tenantId: params.tenantId,
    type,
    billed: baisse ? undefined : -ecart,
    settled: baisse ? ecart : undefined,
    label: baisse ? params.label : (params.labelPenalite ?? 'Pénalité de retard'),
    sourceType: 'RENTAL_PENALTY',
    sourceId,
    leaseId: params.leaseId ?? null,
    movementDate: params.movementDate
  });
}

/**
 * Reprend au grand livre tout ce que les échéances d'un bail y ont inscrit,
 * avant leur suppression : la part des associés du bien, le loyer facturé au
 * locataire (révisions comprises, voir `soldePieceTx`) et ses pénalités.
 *
 * À appeler AVANT de supprimer les échéances ou le bail, dans la même
 * transaction : la suppression emporte ventilations et pénalités en cascade, et
 * la comptabilité de la gestion directe relit le bail pour savoir s'il en relève
 * (`syncDirectRenterMovementEntryTx`). Un bail déjà parti la ferait taire.
 *
 * Les frais de rejet de prélèvement (`DIRECT_DEBIT_REJECT_FEE`) ne sont pas
 * repris ici : leur pièce est la ligne de remise, dont les clés étrangères
 * (`onDelete: Restrict`) interdisent de supprimer l'échéance comme le bail.
 *
 * Verrouille d'abord le bail, ses échéances puis le compte du locataire, et les
 * comptes des associés ensuite (ordre commun, `lib/finance/ledger-locks.ts`).
 */
export async function contrePasserEcheancesDuBailTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  motif: string
): Promise<void> {
  await lockLeaseAndInstallmentsTx(tx, tenantId, leaseId);
  const echeances = await tx.rentalInstallment.findMany({
    where: { tenant_id: tenantId, lease_id: leaseId },
    select: {
      id: true,
      period_year: true,
      period_month: true,
      penalties: { select: { id: true } }
    }
  });
  if (echeances.length === 0) {
    return;
  }

  // Compte cherché, jamais ouvert : sans compte, rien n'a été facturé. En créer un
  // vide pour un bail en brouillon empêcherait ensuite de retirer le locataire.
  const bail = await tx.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { primary_renter_client_id: true }
  });
  const compte = bail
    ? await tx.thirdPartyAccount.findFirst({
        where: { tenantId, kind: 'TENANT', tenantClientId: bail.primary_renter_client_id },
        select: { id: true }
      })
    : null;
  if (compte) {
    await lockThirdPartyAccountsTx(tx, tenantId, [compte.id]);
  }

  await reversePartnerDistributionsTx(tx, tenantId, {
    rentalInstallmentIds: echeances.map(echeance => echeance.id),
    reason: motif
  });

  if (!compte) {
    return;
  }

  const commun = { tenantId, accountId: compte.id, leaseId, movementDate: new Date() };

  for (const echeance of echeances) {
    const periode = libellePeriodeEcheance(echeance.period_year, echeance.period_month);

    await annulerPieceTx(tx, {
      ...commun,
      sourceType: 'RENTAL_INSTALLMENT',
      sourceId: echeance.id,
      label: periode ? `Annulation du loyer ${periode}` : 'Annulation du loyer'
    });

    for (const penalite of echeance.penalties) {
      await remettrePenaliteTx(tx, {
        ...commun,
        penaltyId: penalite.id,
        montantRestant: 0,
        label: periode
          ? `Annulation de la pénalité de retard sur l'échéance ${periode}`
          : 'Annulation de la pénalité de retard'
      });
    }
  }
}

/**
 * Inscrit au compte du locataire l'échéance devenue exigible.
 *
 * Appelée à chaque changement de statut vers un statut exigible, et non à la
 * seule transition vers `DUE` : une échéance créée en `DRAFT` dont la date est
 * déjà passée bascule directement en `OVERDUE` (voir le calcul de statut
 * ci-dessous), et ne serait jamais facturée si l'on n'écoutait que `DUE`.
 * L'idempotence du grand livre rend ces appels répétés sans effet : la clé
 * `(RENTAL_INSTALLMENT, id, INSTALLMENT)` n'admet qu'un mouvement, celui-là
 * même que la campagne de facturation ou le rétro-remplissage auraient écrit.
 *
 * Quand l'échéance sort du Brouillon (`statutAvant`), elle est émise : la part
 * des associés du bien naît dans la même transaction que la créance, comme dans
 * la campagne, qui ne repassera pas sur une échéance déjà émise. Une échéance
 * émise auparavant sans ventilation n'est pas rattrapée ici : un simple
 * règlement ne doit pas créditer après coup des associés entrés depuis.
 */
export async function inscrireEcheanceFactureeTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  installment: {
    id: string;
    lease_id: string;
    status: RentalInstallmentStatus;
    due_date: Date;
    period_year: number;
    period_month: number;
    amount_rent: unknown;
    amount_service: unknown;
    amount_other_fees: unknown;
  },
  statutAvant: RentalInstallmentStatus
) {
  if (installment.status === RentalInstallmentStatus.DRAFT || installment.status === RentalInstallmentStatus.CANCELED) {
    return null;
  }

  const compte = await compteLocataireDuBailTx(tx, tenantId, installment.lease_id);
  if (!compte) {
    return null;
  }

  const periode = libellePeriodeEcheance(installment.period_year, installment.period_month);
  const montant = montantFactureEcheance(installment);

  const mouvement = await appendThirdPartyMovementTx(tx, {
    accountId: compte.accountId,
    tenantId,
    type: ThirdPartyMovementType.INSTALLMENT,
    billed: montant,
    label: periode ? `Loyer ${periode}` : 'Loyer',
    sourceType: 'RENTAL_INSTALLMENT',
    sourceId: installment.id,
    leaseId: installment.lease_id,
    movementDate: installment.due_date
  });

  if (statutAvant === RentalInstallmentStatus.DRAFT && compte.bienEnAssociation && montant > 0) {
    await distributeInstallmentToPartnersOrThrowTx(tx, tenantId, {
      rentalInstallmentId: installment.id,
      propertyId: compte.bienEnAssociation,
      amount: montant,
      periodYear: installment.period_year,
      periodMonth: installment.period_month
    });
  }

  return mouvement;
}

/**
 * Statut effectif d'une échéance (sans émission : un Brouillon à venir reste
 * Brouillon). `computeInstallmentStatus` ramène les montants au centime avant la
 * comparaison payé / dû ; ici on ne fait que normaliser les valeurs nulles.
 */
export function statutEcheance(echeance: InstallmentForStatus, now: Date): RentalInstallmentStatus {
  return computeInstallmentStatus(
    {
      ...echeance,
      amount_rent: Number(echeance.amount_rent ?? 0),
      amount_service: Number(echeance.amount_service ?? 0),
      amount_other_fees: Number(echeance.amount_other_fees ?? 0),
      penalty_amount: Number(echeance.penalty_amount ?? 0),
      amount_paid: Number(echeance.amount_paid ?? 0)
    },
    now,
    { emitDraft: false }
  );
}

/**
 * Generate installments for a lease
 * @param tenantId - Tenant ID
 * @param leaseId - Lease ID
 * @param actorUserId - User generating installments (for audit)
 * @returns Array of created installments
 */
export async function generateInstallments(tenantId: string, leaseId: string, actorUserId: string): Promise<any[]> {
  // Get lease with validation
  const lease = await prisma.rentalLease.findFirst({
    where: {
      id: leaseId,
      tenant_id: tenantId
    }
  });

  if (!lease) {
    throw new NotFoundError(t('Bail introuvable'));
  }

  const revisions = await prisma.leaseEvent.findMany({
    where: { tenantId, leaseId, type: 'REVISION', newRent: { not: null } },
    select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
  });

  if (lease.status === RentalLeaseStatus.CANCELED || lease.status === RentalLeaseStatus.ENDED) {
    throw new ConflictError(t('Impossible de générer des échéances pour un bail annulé ou terminé'));
  }

  // Tout ou rien : le contrôle « des échéances existent déjà » et chaque création
  // vivent dans UNE transaction. Un échec en cours de route, ou un second appel
  // concurrent (la contrainte d'unicité bail/période le fait échouer), ne laisse
  // jamais un bail à moitié généré. Le délai est élargi : un bail de plusieurs
  // années crée plusieurs dizaines d'échéances.
  const installments = await prisma.$transaction(
    async tx => {
      const existingCount = await tx.rentalInstallment.count({
        where: {
          tenant_id: tenantId,
          lease_id: leaseId
        }
      });

      if (existingCount > 0) {
        throw new ConflictError(
          t("Des échéances existent déjà pour ce bail. Supprimez-les d'abord si vous souhaitez les régénérer.")
        );
      }

      const periods = listBillingPeriods(
        new Date(lease.start_date),
        lease.end_date ? new Date(lease.end_date) : null,
        lease.billing_frequency
      );

      if (periods.length === 0) {
        throw new BadRequestError(t('La durée du bail est invalide'));
      }

      const created = [];
      for (const { start: currentPeriodStart, end: currentPeriodEnd } of periods) {
        // Extract period year and month from the period start date
        // This represents which month/year the installment covers (the billing period)
        const periodYear = currentPeriodStart.getFullYear();
        const periodMonth = currentPeriodStart.getMonth() + 1; // JavaScript months are 0-indexed

        // Délègue le calcul de l'échéance (montants, date d'échéance) à la fonction
        // pure partagée avec la campagne de facturation (lot 1). La fin effective de
        // la période (horizon d'un an d'un bail sans date de fin comprise) est
        // transmise pour le prorata au jour (décision H5). Le cas « non inclus » ne
        // devrait jamais se produire ici : on l'ignore plutôt que de dupliquer le calcul.
        // Loyer effectif à la période : une révision future ne réécrit pas le passé.
        const built = buildInstallmentForPeriod(
          withEffectiveAmounts(lease, revisions, new Date(Date.UTC(periodYear, periodMonth - 1, 1, 12))),
          periodYear,
          periodMonth,
          undefined,
          { periodEnd: currentPeriodEnd }
        );

        if (!built.included) {
          continue;
        }

        // Check for duplicate (should not happen, but safety check)
        const existing = await tx.rentalInstallment.findUnique({
          where: {
            lease_id_period_year_period_month: {
              lease_id: leaseId,
              period_year: periodYear,
              period_month: periodMonth
            }
          }
        });

        if (existing) {
          logger.warn('Duplicate installment skipped', {
            leaseId,
            periodYear,
            periodMonth
          });
          continue;
        }

        created.push(await tx.rentalInstallment.create({ data: built.data }));
      }
      return created;
    },
    { timeout: 30_000, maxWait: 10_000 }
  );

  logger.info('Installments generated', {
    tenantId,
    leaseId,
    count: installments.length,
    actorUserId
  });

  return installments;
}

/**
 * List installments with filters
 * @param tenantId - Tenant ID
 * @param filters - Filter options
 * @param pagination - Pagination options
 * @returns List of installments with pagination
 */
/**
 * Champ additif `pendingDeclaration` des échéances : la plus ancienne
 * déclaration de paiement `PENDING` de chacune. Simple décoration de lecture :
 * en cas d'échec, les échéances sortent sans elle plutôt que de casser la liste.
 */
async function declarationsEnAttente(
  tenantId: string,
  installmentIds: string[]
): Promise<Map<string, PendingDeclarationSummary>> {
  try {
    return await pendingDeclarationsByInstallment(tenantId, installmentIds);
  } catch (error) {
    logger.warn('Déclarations en attente des échéances indisponibles', {
      tenantId,
      error: error instanceof Error ? error.message : String(error)
    });
    return new Map();
  }
}

export async function listInstallments(
  tenantId: string,
  filters?: {
    leaseId?: string;
    /**
     * Locataire principal. Filtre a travers le bail : une echeance n'a pas de
     * locataire en propre, elle en herite de son contrat. Permet de voir en un
     * ecran ce qu'un meme locataire doit sur l'ensemble de ses baux.
     */
    renterClientId?: string;
    status?: RentalInstallmentStatus;
    year?: number;
    month?: number;
    overdue?: boolean;
  } & InstallmentListExtras,
  pagination?: {
    page?: number;
    limit?: number;
  }
) {
  const where: any = {
    tenant_id: tenantId
  };

  if (filters?.leaseId) {
    where.lease_id = filters.leaseId;
  }

  if (filters?.renterClientId) {
    where.lease = { primary_renter_client_id: filters.renterClientId };
  }

  // Statut EFFECTIF : une échéance Brouillon ou « À payer » dont la date est
  // passée est en retard, même si le job quotidien ne l'a pas encore basculée.
  const debutJour = startOfDay(new Date());
  const echuesNonBasculees = {
    status: { in: [RentalInstallmentStatus.DRAFT, RentalInstallmentStatus.DUE] },
    due_date: { lt: debutJour }
  };
  // Même règle que `computeInstallmentStatus` : un encaissement partiel prime sur le retard
  // (une échéance en retard à moitié payée s'affiche « Partiel », pas « En retard »).
  if (filters?.status === RentalInstallmentStatus.OVERDUE) {
    where.OR = [{ status: RentalInstallmentStatus.OVERDUE }, echuesNonBasculees];
    where.amount_paid = { lte: 0 };
  } else if (filters?.status === RentalInstallmentStatus.DRAFT || filters?.status === RentalInstallmentStatus.DUE) {
    where.status = filters.status;
    where.due_date = { gte: debutJour };
    where.amount_paid = { lte: 0 };
  } else if (filters?.status === RentalInstallmentStatus.PARTIAL) {
    where.OR = [
      { status: RentalInstallmentStatus.PARTIAL },
      {
        status: {
          in: [RentalInstallmentStatus.DRAFT, RentalInstallmentStatus.DUE, RentalInstallmentStatus.OVERDUE]
        },
        amount_paid: { gt: 0 }
      }
    ];
  } else if (filters?.status) {
    where.status = filters.status;
  }

  if (filters?.year) {
    where.period_year = filters.year;
  }

  if (filters?.month) {
    where.period_month = filters.month;
  }

  if (filters?.overdue) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    where.due_date = {
      lt: today
    };
    delete where.OR;
    where.status = {
      in: [
        RentalInstallmentStatus.DRAFT,
        RentalInstallmentStatus.DUE,
        RentalInstallmentStatus.PARTIAL,
        RentalInstallmentStatus.OVERDUE
      ]
    };
  }

  applyInstallmentListExtras(where, filters);

  const page = pagination?.page || 1;
  const limit = pagination?.limit || 50;
  const skip = (page - 1) * limit;

  const [installments, total] = await Promise.all([
    prisma.rentalInstallment.findMany({
      where,
      include: {
        lease: {
          select: {
            id: true,
            lease_number: true,
            status: true,
            property: {
              select: {
                id: true,
                internalReference: true,
                // Le titre d'abord : c'est lui que l'ecran Baux affiche, et une
                // reference interne ne dit rien a personne.
                title: true,
                address: true
              }
            },
            // Sans lui, la liste globale ne dit pas de qui vient l'echeance :
            // on voit une periode et un montant, jamais un nom.
            primaryRenter: {
              select: {
                id: true,
                user: { select: { fullName: true, email: true } }
              }
            }
          }
        }
      },
      orderBy: [{ due_date: 'asc' }, { period_year: 'asc' }, { period_month: 'asc' }],
      skip,
      take: limit
    }),
    prisma.rentalInstallment.count({ where })
  ]);

  const maintenant = new Date();
  const enAttente = await declarationsEnAttente(
    tenantId,
    installments.map(echeance => echeance.id)
  );
  return {
    data: installments.map(echeance => ({
      ...echeance,
      status: statutEcheance(echeance, maintenant),
      pendingDeclaration: enAttente.get(echeance.id) ?? null
    })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
}

/**
 * Get installment by ID
 * @param tenantId - Tenant ID
 * @param installmentId - Installment ID
 * @returns Installment or null
 */
export async function getInstallmentById(tenantId: string, installmentId: string): Promise<any | null> {
  const installment = await prisma.rentalInstallment.findFirst({
    where: {
      id: installmentId,
      tenant_id: tenantId
    },
    include: {
      lease: {
        select: {
          id: true,
          lease_number: true,
          status: true,
          property: {
            select: {
              id: true,
              internalReference: true,
              address: true
            }
          }
        }
      },
      items: true,
      payments: {
        include: {
          payment: {
            select: {
              id: true,
              amount: true,
              method: true,
              status: true,
              currency: true,
              initiated_at: true,
              succeeded_at: true
            }
          }
        }
      },
      penalties: true
    }
  });

  if (!installment) return installment;
  // Même statut dérivé que la liste (BUG-2026-10-02-015) : sans cela le détail
  // affiche « Brouillon » pour une échéance que la liste dit « En retard ».
  const enAttente = await declarationsEnAttente(tenantId, [installment.id]);
  return {
    ...installment,
    status: statutEcheance(installment, new Date()),
    pendingDeclaration: enAttente.get(installment.id) ?? null
  };
}

/**
 * Update status of a single installment based on payment and due date
 * @param tenantId - Tenant ID
 * @param installmentId - Installment ID
 * @returns Updated installment or null if not found
 */
export async function updateInstallmentStatus(tenantId: string, installmentId: string): Promise<any | null> {
  const installment = await prisma.rentalInstallment.findFirst({
    where: {
      id: installmentId,
      tenant_id: tenantId,
      status: {
        not: RentalInstallmentStatus.CANCELED
      }
    }
  });

  if (!installment) {
    return null;
  }

  // emitDraft:false : une échéance à venir reste Brouillon (aucun débit daté du futur).
  const newStatus = statutEcheance(installment, new Date());

  // Update if status changed
  if (newStatus !== installment.status) {
    // L'échéance exigible et le mouvement qui la porte au compte du locataire
    // naissent ensemble : sans cette transaction, un incident entre les deux
    // écritures laisserait une créance exigible qu'aucun relevé ne montre.
    const updatedInstallment = await prisma.$transaction(async tx => {
      const updated = await tx.rentalInstallment.update({
        where: { id: installment.id, tenant_id: tenantId },
        data: { status: newStatus }
      });

      await inscrireEcheanceFactureeTx(tx, tenantId, updated, installment.status);

      return updated;
    });

    logger.info('Installment status updated', {
      tenantId,
      installmentId,
      oldStatus: installment.status,
      newStatus
    });

    return updatedInstallment;
  }

  return installment;
}

/**
 * Recalculate installment statuses for a lease
 * @param tenantId - Tenant ID
 * @param leaseId - Lease ID
 * @returns Number of updated installments
 */
export async function recalculateInstallmentStatuses(tenantId: string, leaseId: string): Promise<number> {
  // Verify lease exists and belongs to tenant
  const lease = await prisma.rentalLease.findFirst({
    where: {
      id: leaseId,
      tenant_id: tenantId
    }
  });

  if (!lease) {
    throw new NotFoundError(t('Bail introuvable'));
  }

  // Get all installments for the lease
  const installments = await prisma.rentalInstallment.findMany({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      status: {
        not: RentalInstallmentStatus.CANCELED
      }
    }
  });

  let updatedCount = 0;

  for (const installment of installments) {
    // emitDraft:false : une échéance à venir reste Brouillon (aucun débit daté du futur).
    const newStatus = statutEcheance(installment, new Date());

    // Update if status changed
    if (newStatus !== installment.status) {
      // Une transaction par échéance, et non une pour le bail entier : le
      // recalcul reste, comme avant, un enchaînement d'échéances indépendantes
      // dont l'échec de l'une ne défait pas les précédentes. Ce qui est
      // indivisible, c'est le couple (statut, mouvement) d'une même échéance.
      await prisma.$transaction(async tx => {
        const updated = await tx.rentalInstallment.update({
          where: { id: installment.id, tenant_id: tenantId },
          data: { status: newStatus }
        });

        await inscrireEcheanceFactureeTx(tx, tenantId, updated, installment.status);
      });
      updatedCount++;
    }
  }

  logger.info('Installment statuses recalculated', {
    tenantId,
    leaseId,
    updatedCount
  });

  return updatedCount;
}

/**
 * Bascule en retard (OVERDUE) les échéances échues et non soldées restées
 * Brouillon ou « À payer » : aucun paiement n'est là pour le faire à leur place.
 *
 * Idempotente : une échéance déjà OVERDUE, PARTIAL ou PAID n'est pas
 * sélectionnée, et la mise à jour est gardée par le statut lu (un second passage
 * ou un passage concurrent ne change rien et n'écrit pas d'audit). Chaque
 * échéance est traitée dans le contexte de SON agence. Le mouvement de créance
 * passe par la clé d'idempotence du grand livre : aucun doublon.
 * Ne calcule pas de pénalité : `calculatePenaltiesForOverdueInstallments` s'en
 * charge (une ligne par échéance, recalculée).
 */
export async function markOverdueInstallments(
  tenantId?: string,
  now: Date = new Date()
): Promise<{ updated: number; errors: string[] }> {
  const candidates = await prisma.rentalInstallment.findMany({
    where: {
      ...(tenantId ? { tenant_id: tenantId } : {}),
      status: { in: [RentalInstallmentStatus.DRAFT, RentalInstallmentStatus.DUE] },
      due_date: { lt: startOfDay(now) }
    }
  });

  const result = { updated: 0, errors: [] as string[] };

  for (const installment of candidates) {
    await runWithTenantContext({ tenantId: installment.tenant_id }, async () => {
      try {
        const newStatus = statutEcheance(installment, now);
        if (newStatus === installment.status || newStatus === RentalInstallmentStatus.DRAFT) {
          return;
        }

        const changed = await prisma.$transaction(async tx => {
          const { count } = await tx.rentalInstallment.updateMany({
            where: { id: installment.id, tenant_id: installment.tenant_id, status: installment.status },
            data: { status: newStatus }
          });
          if (count === 0) {
            return false;
          }
          await inscrireEcheanceFactureeTx(
            tx,
            installment.tenant_id,
            { ...installment, status: newStatus },
            installment.status
          );
          return true;
        });

        if (changed) {
          result.updated++;
          logAuditEvent({
            actorUserId: null,
            tenantId: installment.tenant_id,
            actionKey: 'RENTAL_INSTALLMENT_MARKED_OVERDUE',
            entityType: 'RENTAL_INSTALLMENT',
            entityId: installment.id,
            payload: { from: installment.status, to: newStatus, job: 'installment-overdue' }
          });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        result.errors.push(`Installment ${installment.id}: ${message}`);
        logger.error('Error marking installment overdue', { installmentId: installment.id, error: message });
      }
    });
  }

  logger.info('Overdue installments marked', { tenantId: tenantId || 'all', updated: result.updated });
  return result;
}

/** Refuse de supprimer des échéances dont l'une porte un règlement : l'affectation partirait en cascade. */
async function refuserEcheancesReglees(db: PrismaTransactionClient, tenantId: string, leaseId: string): Promise<void> {
  const reglee = await db.rentalInstallment.findFirst({
    where: { tenant_id: tenantId, lease_id: leaseId, payments: { some: {} } },
    select: { id: true }
  });
  if (reglee) {
    throw new ConflictError(
      t(
        "Impossible de supprimer les échéances : certaines échéances ont des paiements alloués. Supprimez d'abord les paiements."
      )
    );
  }
}

/**
 * Delete all installments for a lease
 * @param tenantId - Tenant ID
 * @param leaseId - Lease ID
 * @param actorUserId - User deleting installments (for audit)
 * @returns Number of deleted installments
 */
export async function deleteAllInstallments(tenantId: string, leaseId: string, actorUserId: string): Promise<number> {
  // Verify lease exists and belongs to tenant
  const lease = await prisma.rentalLease.findFirst({
    where: {
      id: leaseId,
      tenant_id: tenantId
    }
  });

  if (!lease) {
    throw new NotFoundError(t('Bail introuvable'));
  }

  // Check if lease is in a state that allows deletion
  if (lease.status === RentalLeaseStatus.ENDED && lease.end_date) {
    const endDate = new Date(lease.end_date);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Allow deletion if lease ended more than 30 days ago
    const daysSinceEnd = Math.floor((today.getTime() - endDate.getTime()) / (1000 * 60 * 60 * 24));
    if (daysSinceEnd < 30) {
      throw new ConflictError(
        t("Impossible de supprimer les échéances d'un bail récemment terminé. Attendez 30 jours après la fin du bail.")
      );
    }
  }

  // Count installments before deletion
  const count = await prisma.rentalInstallment.count({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId
    }
  });

  if (count === 0) {
    return 0;
  }

  // Check if any installments have payments allocated
  await refuserEcheancesReglees(prisma, tenantId, leaseId);

  // Delete all installments (cascade will handle related items)
  //
  // La suppression et les mouvements qui la contrepassent sont indivisibles :
  // une échéance disparue dont le débit resterait au compte laisserait le
  // locataire débiteur d'un loyer qui n'existe plus. Les pénalités partent
  // avec leurs échéances (cascade en base) : leurs mouvements aussi.
  await prisma.$transaction(
    async tx => {
      // Un règlement a pu aboutir pendant l'attente du verrou : on revérifie.
      await lockLeaseAndInstallmentsTx(tx, tenantId, leaseId);
      await refuserEcheancesReglees(tx, tenantId, leaseId);
      await contrePasserEcheancesDuBailTx(tx, tenantId, leaseId, 'échéance supprimée');

      await tx.rentalInstallment.deleteMany({
        where: {
          tenant_id: tenantId,
          lease_id: leaseId
        }
      });
    },
    { timeout: 30_000, maxWait: 10_000 }
  );

  logger.info('All installments deleted', {
    tenantId,
    leaseId,
    count,
    actorUserId
  });

  return count;
}
