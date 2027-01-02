import { prisma } from '../utils/database';
import type { PrismaTransactionClient } from '../utils/database';
import { logger } from '../utils/logger';
import { logAuditEvent, recordAuditEvent } from './audit-service';
import { RentalDepositMovementType } from '@prisma/client';
import {
  assertTreasuryAccountUsableTx,
  resolveOutflowTreasuryAccountTx,
  type PaymentMethodLike
} from '../lib/treasury/accounts';
import { t } from '../i18n';
import { syncDirectDepositMovementEntryTx, syncDirectRentPaymentEntryTx } from '../lib/finance/rental-direct-ledger';
import { annulerPieceTx, compteLocataireDuBailTx, compteLocataireTx } from './rental-installment-service';
import { NotFoundError, ConflictError, BadRequestError, ForbiddenError } from '../middleware/error-middleware';
import { actorMayTouchAdmin } from './tenant-admin-guard';
import { montantDisponibleTx } from './rental-payment-service';
import { hasForbiddenDecimals } from '../lib/rental/payment-schemas';
import { env } from '../config/env';

/**
 * Create security deposit for a lease
 * @param tenantId - Tenant ID
 * @param leaseId - Lease ID
 * @param actorUserId - User creating the deposit
 * @returns Created deposit
 */
export async function createDeposit(tenantId: string, leaseId: string, actorUserId: string) {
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

  // Check if deposit already exists
  const existingDeposit = await prisma.rentalSecurityDeposit.findUnique({
    where: {
      lease_id: leaseId
    }
  });

  if (existingDeposit) {
    throw new ConflictError(t('Un dépôt de garantie existe déjà pour ce bail'));
  }

  // Create deposit
  const deposit = await prisma.rentalSecurityDeposit.create({
    data: {
      tenant_id: tenantId,
      lease_id: leaseId,
      currency: lease.currency,
      target_amount: lease.security_deposit_amount,
      collected_amount: 0,
      held_amount: 0,
      refunded_amount: 0,
      forfeited_amount: 0
    },
    include: {
      lease: {
        select: {
          id: true,
          lease_number: true
        }
      },
      movements: {
        orderBy: {
          created_at: 'desc'
        },
        take: 10
      }
    }
  });

  logger.info('Security deposit created', {
    depositId: deposit.id,
    leaseId,
    tenantId,
    targetAmount: Number(deposit.target_amount)
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'RENTAL_DEPOSIT_CREATED',
    entityType: 'RENTAL_SECURITY_DEPOSIT',
    entityId: deposit.id,
    payload: {
      leaseId,
      targetAmount: Number(deposit.target_amount)
    }
  });

  return deposit;
}

/** Violation d'une contrainte unique Prisma (`P2002`). */
function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && (error as { code?: unknown }).code === 'P2002');
}

/** Dépôt d'un bail, avec le bail, ses mouvements, leur paiement et leur auteur. */
function findDepositByLease(leaseId: string) {
  return prisma.rentalSecurityDeposit.findUnique({
    where: {
      lease_id: leaseId
    },
    include: {
      lease: {
        select: {
          id: true,
          lease_number: true
        }
      },
      movements: {
        orderBy: {
          created_at: 'desc'
        },
        include: {
          payment: {
            select: {
              id: true,
              method: true,
              amount: true,
              succeeded_at: true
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
      }
    }
  });
}

/**
 * Get deposit for a lease
 *
 * Le dépôt naît à la première lecture quand le bail porte un dépôt de garantie
 * (aucune autre route ne le crée à la création du bail). Cette lecture doit
 * rester idempotente : deux lectures simultanées (double montage de l'onglet
 * sous React.StrictMode, deux onglets, un rafraîchissement) trouvent toutes deux
 * le dépôt absent et tentent toutes deux de le créer ; la seconde bute sur
 * l'unicité de `lease_id` (`P2002`), que le middleware d'erreurs traduit en 409
 * — or un GET ne doit jamais répondre « existe déjà » (BUG-2026-11-03-020).
 * Perdre la course n'est donc pas une erreur : on relit le dépôt que l'autre
 * lecture vient de créer. L'écriture est hors transaction, donc rien n'est
 * condamné par la violation et la relecture est permise.
 *
 * @param tenantId - Tenant ID
 * @param leaseId - Lease ID
 * @param actorUserId - Optional user ID for auto-creation (if deposit doesn't exist but lease has security_deposit_amount)
 * @returns Deposit or null
 */
export async function getDeposit(tenantId: string, leaseId: string, actorUserId?: string) {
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

  let deposit = await findDepositByLease(leaseId);

  // If deposit doesn't exist but lease has security_deposit_amount, create it automatically
  if (!deposit && lease.security_deposit_amount && Number(lease.security_deposit_amount) > 0) {
    try {
      deposit = await prisma.rentalSecurityDeposit.create({
        data: {
          tenant_id: tenantId,
          lease_id: leaseId,
          currency: lease.currency,
          target_amount: lease.security_deposit_amount,
          collected_amount: 0,
          held_amount: 0,
          refunded_amount: 0,
          forfeited_amount: 0
        },
        include: {
          lease: {
            select: {
              id: true,
              lease_number: true
            }
          },
          movements: {
            orderBy: {
              created_at: 'desc'
            },
            include: {
              payment: {
                select: {
                  id: true,
                  method: true,
                  amount: true,
                  succeeded_at: true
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
          }
        }
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Course perdue : une lecture concurrente a créé le dépôt entre-temps.
      const concurrent = await findDepositByLease(leaseId);
      if (!concurrent) throw error;
      return concurrent;
    }

    logger.info('Security deposit auto-created from lease', {
      depositId: deposit.id,
      leaseId,
      tenantId,
      targetAmount: Number(deposit.target_amount)
    });

    // Audit log if actorUserId provided
    if (actorUserId) {
      logAuditEvent({
        actorUserId,
        tenantId,
        actionKey: 'RENTAL_DEPOSIT_CREATED',
        entityType: 'RENTAL_SECURITY_DEPOSIT',
        entityId: deposit.id,
        payload: {
          leaseId,
          targetAmount: Number(deposit.target_amount),
          autoCreated: true
        }
      });
    }
  }

  return deposit;
}

/**
 * Create deposit movement
 * @param tenantId - Tenant ID
 * @param depositId - Deposit ID
 * @param type - Movement type
 * @param amount - Movement amount
 * @param paymentId - Optional payment ID
 * @param installmentId - Optional installment ID
 * @param note - Optional note
 * @param actorUserId - User creating the movement
 * @returns Created movement
 */
/**
 * Solde détenu d'un dépôt : SEULE définition, partagée par le contrôleur et
 * la validation des mouvements. `collected_amount`, `refunded_amount` et
 * `forfeited_amount` sont des cumuls qui ne font que croître (à l'ajustement
 * près) : une restitution ou une retenue augmente son propre cumul et ne
 * touche jamais `collected_amount`, sans quoi elle serait retranchée deux fois.
 */
export function computeDepositBalance(deposit: {
  collected_amount: unknown;
  refunded_amount: unknown;
  forfeited_amount: unknown;
}): number {
  return roundCents(
    Number(deposit.collected_amount) - Number(deposit.refunded_amount) - Number(deposit.forfeited_amount)
  );
}

/**
 * Arrondi au centime : les colonnes sont `Decimal(12,2)` mais les calculs se
 * font en flottants (`100,10 - 100` donne `0,0999999…` et refuserait le
 * remboursement du dernier dixième).
 */
function roundCents(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Plus grand montant que la colonne `Decimal(12,2)` sait stocker. */
const MAX_MOVEMENT_AMOUNT = 9_999_999_999.99;

/** Montant d'un mouvement : fini, strictement positif, au plus deux décimales, dans la colonne. */
function assertMovementAmount(amount: number): void {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    throw new BadRequestError(t('Le montant du mouvement est invalide'));
  }
  if (amount <= 0) {
    throw new BadRequestError(t('Le montant du mouvement doit être positif'));
  }
  if (amount > MAX_MOVEMENT_AMOUNT) {
    throw new BadRequestError(t('Le montant du mouvement dépasse le maximum autorisé'));
  }
  if (Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-6) {
    throw new BadRequestError(t('Le montant du mouvement ne peut avoir plus de deux décimales'));
  }
}

/** Contrôles métier d'un mouvement, sur le dépôt relu sous verrou. */
async function assertDepositMovementAllowedTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  deposit: {
    id: string;
    lease_id?: string | null;
    currency?: string | null;
    target_amount: unknown;
    collected_amount: unknown;
    refunded_amount: unknown;
    forfeited_amount: unknown;
    held_amount: unknown;
    lease?: { status?: string | null; primary_renter_client_id?: string | null } | null;
  },
  type: RentalDepositMovementType,
  amount: number,
  paymentId?: string
): Promise<void> {
  if (type === RentalDepositMovementType.COLLECT) {
    const existingCollectMovements = await tx.rentalDepositMovement.findMany({
      where: { deposit_id: deposit.id, type: RentalDepositMovementType.COLLECT }
    });
    if (existingCollectMovements.length > 0) {
      throw new BadRequestError(
        t("Le dépôt de garantie ne peut être encaissé qu'une seule fois (paiement unique exigé)")
      );
    }
    if (Number(amount) !== Number(deposit.target_amount)) {
      throw new BadRequestError(
        t('Le montant encaissé ({{amount}}) doit être égal au montant cible ({{target}})', {
          amount: String(amount),
          target: String(deposit.target_amount)
        })
      );
    }
    if (!paymentId) {
      throw new BadRequestError(t("L'identifiant du paiement est requis pour l'encaissement du dépôt"));
    }
    if (deposit.lease?.status === 'CANCELED') {
      throw new ConflictError(t('Le bail est annulé : le dépôt de garantie ne peut pas être encaissé'));
    }

    // Un paiement ne sert qu'à une destination à la fois : la collecte ne peut
    // s'appuyer que sur un règlement encaissé, du même bail, dont le montant
    // n'est ni déjà affecté à des loyers ni déjà déposé en garantie.
    const payment = await tx.rentalPayment.findFirst({ where: { id: paymentId, tenant_id: tenantId } });
    if (!payment) {
      throw new NotFoundError(t('Paiement introuvable'));
    }
    if (payment.status !== 'SUCCESS') {
      throw new ConflictError(t('Seul un paiement encaissé peut servir à collecter le dépôt de garantie'));
    }
    if (payment.lease_id && deposit.lease_id && payment.lease_id !== deposit.lease_id) {
      throw new BadRequestError(t("Ce paiement n'appartient pas au bail de ce dépôt de garantie"));
    }
    // Un règlement sans bail doit au moins être celui du locataire du bail.
    if (
      !payment.lease_id &&
      payment.renter_client_id &&
      deposit.lease?.primary_renter_client_id &&
      payment.renter_client_id !== deposit.lease.primary_renter_client_id
    ) {
      throw new BadRequestError(t("Ce paiement n'appartient pas au locataire de ce dépôt de garantie"));
    }
    if (payment.currency && payment.currency !== deposit.currency) {
      throw new BadRequestError(
        t('La devise du paiement ({{payment}}) diffère de celle du dépôt ({{deposit}})', {
          payment: String(payment.currency),
          deposit: String(deposit.currency ?? '')
        })
      );
    }
    const disponible = await montantDisponibleTx(tx, tenantId, payment);
    if (disponible < Number(amount)) {
      throw new ConflictError(
        t("Ce paiement n'est plus assez disponible : il est déjà affecté à un loyer ou à un dépôt de garantie")
      );
    }
  }

  if (type === RentalDepositMovementType.REFUND || type === RentalDepositMovementType.FORFEIT) {
    const availableAmount = computeDepositBalance(deposit);
    if (amount > availableAmount) {
      throw new BadRequestError(
        t('Solde du dépôt insuffisant (disponible : {{available}}, demandé : {{requested}})', {
          available: String(availableAmount),
          requested: String(amount)
        })
      );
    }
  }

  // Un ajustement augmente le montant détenu sans paiement : il ne peut jamais
  // porter le détenu au-delà du montant prévu du dépôt.
  if (type === RentalDepositMovementType.ADJUSTMENT) {
    const maxAdjustable = Math.max(0, roundCents(Number(deposit.target_amount) - computeDepositBalance(deposit)));
    if (roundCents(amount) > maxAdjustable) {
      throw new BadRequestError(
        t(
          "L'ajustement ferait dépasser le montant prévu du dépôt (maximum ajustable : {{max}}, demandé : {{requested}})",
          { max: String(maxAdjustable), requested: String(amount) }
        )
      );
    }
  }

  // Un remboursement ne touche pas la part bloquée (HOLD) : il faut d'abord la
  // libérer. Sans cela, `held_amount` dépasserait le solde détenu.
  if (type === RentalDepositMovementType.REFUND && Number(deposit.held_amount) > 0) {
    const refundable = roundCents(computeDepositBalance(deposit) - Number(deposit.held_amount));
    if (amount > refundable) {
      throw new BadRequestError(
        t(
          'Une partie du dépôt est bloquée ({{held}}) : libérez-la avant de la rembourser (remboursable : {{available}}, demandé : {{requested}})',
          {
            held: String(Number(deposit.held_amount)),
            available: String(Math.max(0, refundable)),
            requested: String(amount)
          }
        )
      );
    }
  }

  // Une retenue ne peut pas dépasser ce que le dépôt détient encore, retenues
  // déjà posées comprises : sinon la retenue excéderait le dépôt accepté.
  if (type === RentalDepositMovementType.HOLD) {
    const availableToHold = roundCents(computeDepositBalance(deposit) - Number(deposit.held_amount));
    if (amount > availableToHold) {
      throw new BadRequestError(
        t('Le montant à retenir dépasse le dépôt disponible (disponible : {{available}}, demandé : {{requested}})', {
          available: String(Math.max(0, availableToHold)),
          requested: String(amount)
        })
      );
    }
  }

  // Une libération ne peut pas dépasser ce qui est retenu : sinon held_amount
  // deviendrait négatif.
  if (type === RentalDepositMovementType.RELEASE && amount > roundCents(Number(deposit.held_amount))) {
    throw new BadRequestError(
      t('Le montant retenu est insuffisant pour cette libération (retenu : {{held}}, demandé : {{requested}})', {
        held: String(Number(deposit.held_amount)),
        requested: String(amount)
      })
    );
  }
}

/**
 * Cumuls à mettre à jour pour un mouvement. `heldAmount` (part bloquée par un
 * HOLD, relue sous verrou) sert à la retenue définitive : elle solde d'abord ce
 * qui était bloqué, sinon `held_amount` resterait figé au-dessus du détenu et
 * le remboursement du reste serait refusé (« Une partie du dépôt est bloquée »).
 */
function depositAggregateUpdate(type: RentalDepositMovementType, amount: number, heldAmount = 0) {
  const updateData: Record<string, unknown> = {};
  if (type === RentalDepositMovementType.COLLECT) {
    updateData.collected_amount = { increment: amount };
  } else if (type === RentalDepositMovementType.HOLD) {
    updateData.held_amount = { increment: amount };
  } else if (type === RentalDepositMovementType.RELEASE) {
    updateData.held_amount = { decrement: amount };
  } else if (type === RentalDepositMovementType.REFUND) {
    updateData.refunded_amount = { increment: amount };
  } else if (type === RentalDepositMovementType.FORFEIT) {
    updateData.forfeited_amount = { increment: amount };
    const consumedHeld = Math.min(amount, Math.max(0, roundCents(Number(heldAmount))));
    if (consumedHeld > 0) {
      updateData.held_amount = { decrement: consumedHeld };
    }
  } else if (type === RentalDepositMovementType.ADJUSTMENT) {
    // Adjustment can be positive or negative - handled by amount sign
    updateData.collected_amount = amount > 0 ? { increment: amount } : { decrement: Math.abs(amount) };
  }
  return updateData;
}

/**
 * Retire du compte du locataire l'« avance reçue » qu'un règlement de dépôt de
 * garantie y a fait naître à l'encaissement : un dépôt est une dette envers le
 * locataire, jamais une avance imputable sur un loyer (la campagne de
 * facturation impute les avances). Sans effet si rien n'a été porté au compte,
 * et idempotent (la pièce est contre-passée une seule fois : solde nul ensuite).
 * Sert aussi au rattrapage des dépôts déjà encaissés.
 */
export async function retirerAvanceDuDepotTx(tx: PrismaTransactionClient, tenantId: string, paymentId: string) {
  const payment = await tx.rentalPayment.findFirst({
    where: { id: paymentId, tenant_id: tenantId },
    select: {
      id: true,
      lease_id: true,
      renter_client_id: true,
      succeeded_at: true,
      initiated_at: true
    }
  });
  if (!payment) return null;
  const accountId = payment.renter_client_id
    ? await compteLocataireTx(tx, tenantId, payment.renter_client_id)
    : payment.lease_id
      ? ((await compteLocataireDuBailTx(tx, tenantId, payment.lease_id))?.accountId ?? null)
      : null;
  if (!accountId) return null;

  return annulerPieceTx(tx, {
    tenantId,
    accountId,
    sourceType: 'RENTAL_PAYMENT',
    sourceId: paymentId,
    label: 'Dépôt de garantie encaissé : retiré des avances du locataire',
    leaseId: payment.lease_id ?? null,
    movementDate: payment.succeeded_at ?? payment.initiated_at
  });
}

/** Écritures d'un mouvement de dépôt (gestion directe) et neutralisation de l'avance à l'encaissement. */
async function postDepositAccountingTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  type: RentalDepositMovementType,
  movementId: string,
  paymentId?: string
): Promise<void> {
  if (type === RentalDepositMovementType.COLLECT && paymentId) {
    await retirerAvanceDuDepotTx(tx, tenantId, paymentId);
    // Le règlement est désormais reconnu comme un dépôt : trésorerie / 165.
    await syncDirectRentPaymentEntryTx(tx, tenantId, paymentId);
  } else if (type === RentalDepositMovementType.REFUND || type === RentalDepositMovementType.FORFEIT) {
    await syncDirectDepositMovementEntryTx(tx, tenantId, movementId);
  }
}

export async function createDepositMovement(
  tenantId: string,
  depositId: string,
  type: RentalDepositMovementType,
  amount: number,
  paymentId?: string,
  installmentId?: string,
  note?: string,
  actorUserId?: string,
  /** Lot 10 : compte de tresorerie d'un remboursement. Nul : caisse par defaut. */
  treasuryAccountId?: string | null,
  /**
   * Moyen de paiement du mouvement, pour valider `treasuryAccountId`. Ce
   * champ n'a pas de colonne propre sur `RentalDepositMovement` (seule
   * `treasury_account_id` a ete ajoutee au lot 10) : il ne sert qu'a la
   * verification, `CASH` par defaut quand il manque.
   */
  method?: PaymentMethodLike,
  /** Provenance du mouvement (ex. `{ source: 'LEASE_INSPECTION', inspectionId }`). */
  metadata?: Record<string, string> | null
) {
  assertMovementAmount(amount);

  // Un ajustement modifie le détenu sans paiement : réservé à un administrateur
  // actif de l'agence (ou au super-admin), avec une note qui l'explique. Contrôlé
  // avant toute lecture ou écriture.
  if (type === RentalDepositMovementType.ADJUSTMENT) {
    if (!(await actorMayTouchAdmin(actorUserId, tenantId))) {
      throw new ForbiddenError(t("Seul un administrateur de l'agence peut ajuster un dépôt de garantie"));
    }
    if ((note ?? '').trim().length < 10) {
      throw new BadRequestError(
        t("Une note d'au moins 10 caractères est obligatoire pour un ajustement du dépôt de garantie")
      );
    }
  }

  // Get deposit with tenant isolation
  const deposit = await prisma.rentalSecurityDeposit.findFirst({
    where: {
      id: depositId,
      tenant_id: tenantId
    }
  });

  if (!deposit) {
    throw new NotFoundError(t('Dépôt de garantie introuvable'));
  }

  // Devise entière (décision H3) : la devise du dépôt est celle du bail ; en
  // FCFA, un montant avec décimales est refusé, jamais arrondi en silence.
  if (hasForbiddenDecimals(amount, deposit.currency)) {
    throw new BadRequestError(t('Le montant doit être un nombre entier en FCFA.'));
  }

  // Validate that the referenced payment and installment, when provided,
  // belong to this tenant before storing them on the movement.
  if (paymentId) {
    const payment = await prisma.rentalPayment.findFirst({
      where: { id: paymentId, tenant_id: tenantId }
    });
    if (!payment) {
      throw new NotFoundError(t('Paiement introuvable'));
    }
  }

  if (installmentId) {
    const installment = await prisma.rentalInstallment.findFirst({
      where: { id: installmentId, tenant_id: tenantId }
    });
    if (!installment) {
      throw new NotFoundError(t('Échéance introuvable'));
    }
  }

  // Les contrôles de solde, l'écriture du mouvement et la mise à jour des
  // cumuls se font dans UNE transaction, sous verrou de ligne du dépôt : deux
  // remboursements concurrents de 300 000 sur 500 000 lisaient le même solde et
  // passaient tous deux, et un second encaissement passait la règle « un seul
  // COLLECT ». Le verrou sérialise les mouvements d'un même dépôt ; le solde est
  // relu APRÈS l'avoir pris.
  //
  // Le compte de tresorerie d'un remboursement est verifie et la piece
  // ecrite dans la meme transaction : un remboursement enregistre sur un
  // compte finalement invalide ne doit rien laisser derriere lui.
  const movement = await prisma.$transaction(
    async tx => {
      // Le paiement avant le dépôt (`ledger-locks.ts`) : son disponible se lit plus bas,
      // et une affectation ou la campagne de facturation peut être en train de le prendre.
      if (paymentId) {
        await tx.$queryRaw`SELECT id FROM rental_payments WHERE id = ${paymentId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
      }
      await tx.$queryRaw`SELECT id FROM rental_security_deposits WHERE id = ${depositId}::uuid FOR UPDATE`;
      const locked = await tx.rentalSecurityDeposit.findFirst({
        where: { id: depositId, tenant_id: tenantId },
        include: { lease: { select: { status: true, primary_renter_client_id: true } } }
      });
      if (!locked) {
        throw new NotFoundError(t('Dépôt de garantie introuvable'));
      }

      await assertDepositMovementAllowedTx(tx, tenantId, locked, type, amount, paymentId);
      if (type === 'REFUND' && treasuryAccountId) {
        // Sortie d'argent : compte actif de l'agence dont la nature peut payer
        // (caisse, banque, Mobile Money) selon `outflowKindsForMethod`.
        await resolveOutflowTreasuryAccountTx(tx, tenantId, { method: method ?? 'OTHER', treasuryAccountId });
      } else {
        await assertTreasuryAccountUsableTx(tx, tenantId, treasuryAccountId, method ?? 'CASH');
      }

      // Une retenue d'état des lieux ne s'impute qu'une fois : le contrôle se
      // fait sous le verrou du dépôt, donc deux clics simultanés ne passent pas.
      if (metadata?.inspectionId) {
        const already = await tx.rentalDepositMovement.findFirst({
          where: {
            deposit_id: depositId,
            tenant_id: tenantId,
            metadata: { path: ['inspectionId'], equals: metadata.inspectionId }
          },
          select: { id: true }
        });
        if (already) {
          throw new ConflictError(t('Les retenues de cet état des lieux ont déjà été imputées sur le dépôt'));
        }
      }

      const created = await tx.rentalDepositMovement.create({
        data: {
          tenant_id: tenantId,
          deposit_id: depositId,
          type: type,
          currency: locked.currency,
          amount: amount,
          payment_id: paymentId || null,
          installment_id: installmentId || null,
          treasury_account_id: treasuryAccountId || null,
          note: note || null,
          ...(metadata ? { metadata } : {}),
          created_by_user_id: actorUserId || null
        }
      });

      await tx.rentalSecurityDeposit.update({
        where: {
          id: depositId,
          tenant_id: tenantId
        },
        data: depositAggregateUpdate(type, amount, Number(locked.held_amount))
      });

      await postDepositAccountingTx(tx, tenantId, type, created.id, paymentId);

      // Critical action: audit trail written in the same transaction.
      if (actorUserId) {
        await recordAuditEvent(tx, {
          actorUserId,
          tenantId,
          actionKey: 'RENTAL_DEPOSIT_MOVEMENT_CREATED',
          entityType: 'RENTAL_DEPOSIT_MOVEMENT',
          entityId: created.id,
          payload: {
            depositId,
            type,
            amount
          }
        });
      }

      return created;
    },
    { timeout: 15000, maxWait: 10000 }
  );

  logger.info('Deposit movement created', {
    movementId: movement.id,
    depositId,
    tenantId,
    type,
    amount
  });

  // Notifications email (locataire + propriétaire) si config activée
  try {
    await sendDepositMovementNotifications(tenantId, depositId, type, Number(amount), deposit.currency);
  } catch (notifErr: any) {
    logger.warn('Deposit movement notification failed', { depositId, error: notifErr?.message });
  }

  return movement;
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  COLLECT: 'Collecte',
  HOLD: 'Mise en retenue',
  RELEASE: 'Libération',
  REFUND: 'Remboursement',
  FORFEIT: 'Retenue définitive',
  ADJUSTMENT: 'Ajustement'
};

async function sendDepositMovementNotifications(
  tenantId: string,
  depositId: string,
  type: string,
  amount: number,
  currency: string
): Promise<void> {
  const deposit = await prisma.rentalSecurityDeposit.findFirst({
    where: { id: depositId, tenant_id: tenantId },
    include: {
      lease: {
        include: {
          primaryRenter: { include: { user: { select: { email: true, fullName: true } } } },
          ownerClient: { include: { user: { select: { email: true, fullName: true } } } },
          property: {
            select: {
              title: true,
              internalReference: true,
              owner: { select: { fullName: true } },
              containerParent: { select: { title: true } }
            }
          }
        }
      }
    }
  });
  if (!deposit?.lease) return;

  const lease = deposit.lease;
  const leaseNumber = lease.lease_number || '';
  const { getPropertyDisplayLabel } = await import('../utils/property-display');
  const leaseLabel = lease.property ? getPropertyDisplayLabel(lease.property) : leaseNumber;
  const movementTypeLabel = MOVEMENT_TYPE_LABELS[type] || type;
  const amountStr = new Intl.NumberFormat('fr-FR', { style: 'decimal' }).format(amount);

  const tenantEmail = lease.primaryRenter?.user?.email;
  const tenantName = lease.primaryRenter?.user?.fullName || 'Locataire';
  const ownerEmail = lease.ownerClient?.user?.email;
  const ownerName = lease.ownerClient?.user?.fullName || 'Propriétaire';
  const renterName = tenantName;

  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { name: true }
  });
  const agencyName = tenant?.name || undefined;
  const baseUrl = env.FRONTEND_URL;
  const portalUrl = `${baseUrl}/tenant/deposit`;

  const { getEmailNotificationConfig } = await import('./email-notification-config-service');
  const { emailService: svc } = await import('./email-service');

  const configTenant = await getEmailNotificationConfig(tenantId, 'DEPOSIT_MOVEMENT_TENANT');
  if (configTenant.enabled && tenantEmail) {
    await svc.sendDepositMovementToTenant(
      tenantEmail,
      tenantName,
      movementTypeLabel,
      amountStr,
      currency,
      leaseNumber,
      {
        leaseLabel,
        agencyName,
        portalUrl,
        templateOverrides:
          configTenant.subjectOverride || configTenant.bodyHtmlOverride
            ? {
                subject: configTenant.subjectOverride ?? undefined,
                bodyHtml: configTenant.bodyHtmlOverride ?? undefined
              }
            : undefined
      }
    );
    logger.info('Deposit movement notification sent to tenant', { depositId, tenantEmail });
  }

  const { getCrmContactIdForWhatsApp } = await import('./whatsapp-contact-resolve');
  const contactIdDeposit = tenantEmail ? await getCrmContactIdForWhatsApp(tenantId, tenantEmail) : null;
  if (contactIdDeposit) {
    const { sendWhatsappNotification } = await import('./whatsapp-notification-send-service');
    await sendWhatsappNotification({
      tenantId,
      notificationKey: 'DEPOSIT_MOVEMENT_TENANT',
      variables: {
        tenantName: tenantName || 'Locataire',
        movementTypeLabel,
        amount: amountStr,
        currency: currency || '',
        leaseLabel: leaseLabel || leaseNumber,
        agencyName: agencyName || "L'agence"
      },
      contactId: contactIdDeposit
    });
  }

  const configOwner = await getEmailNotificationConfig(tenantId, 'DEPOSIT_MOVEMENT_OWNER');
  if (configOwner.enabled && ownerEmail) {
    await svc.sendDepositMovementToOwner(
      ownerEmail,
      ownerName,
      renterName,
      movementTypeLabel,
      amountStr,
      currency,
      leaseNumber,
      {
        leaseLabel,
        agencyName,
        templateOverrides:
          configOwner.subjectOverride || configOwner.bodyHtmlOverride
            ? {
                subject: configOwner.subjectOverride ?? undefined,
                bodyHtml: configOwner.bodyHtmlOverride ?? undefined
              }
            : undefined
      }
    );
    logger.info('Deposit movement notification sent to owner', { depositId, ownerEmail });
  }
}

/**
 * List deposit movements
 * @param tenantId - Tenant ID
 * @param depositId - Deposit ID
 * @returns List of movements
 */
export async function listDepositMovements(tenantId: string, depositId: string) {
  // Verify deposit belongs to tenant
  const deposit = await prisma.rentalSecurityDeposit.findFirst({
    where: {
      id: depositId,
      tenant_id: tenantId
    }
  });

  if (!deposit) {
    throw new NotFoundError(t('Dépôt de garantie introuvable'));
  }

  const movements = await prisma.rentalDepositMovement.findMany({
    where: {
      deposit_id: depositId,
      tenant_id: tenantId
    },
    include: {
      payment: {
        select: {
          id: true,
          method: true,
          amount: true,
          succeeded_at: true
        }
      },
      installment: {
        select: {
          id: true,
          period_year: true,
          period_month: true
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
    orderBy: {
      created_at: 'desc'
    }
  });

  return movements;
}
