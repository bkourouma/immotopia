import { LeaseInspectionStatus, LeaseInspectionType, RentalDepositMovementType } from '@prisma/client';
import { prisma } from '../utils/database';
import { t } from '../i18n';
import { BadRequestError, ConflictError, NotFoundError } from '../middleware/error-middleware';
import { normalizeDeductions } from '../lib/lease-inspections/inventory';
import { computeDepositBalance, createDepositMovement } from './rental-deposit-service';
import { hasForbiddenDecimals } from '../lib/rental/payment-schemas';

/** Marque posée sur le mouvement de dépôt créé à partir d'un état des lieux de sortie. */
export const LEASE_INSPECTION_SOURCE = 'LEASE_INSPECTION';

/** Total des retenues d'un état des lieux : somme des montants strictement positifs. */
export function sumInspectionDeductions(deductions: unknown): number {
  const total = normalizeDeductions(deductions).reduce((sum, deduction) => {
    const amount = Number(deduction.amount);
    return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
  }, 0);
  return Math.round((total + Number.EPSILON) * 100) / 100;
}

function formatInspectionDate(date: Date): string {
  return date.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

/** Un mouvement du dépôt porte-t-il déjà cet état des lieux ? */
async function findAppliedMovement(tenantId: string, depositId: string, inspectionId: string) {
  return prisma.rentalDepositMovement.findFirst({
    where: {
      deposit_id: depositId,
      tenant_id: tenantId,
      metadata: { path: ['inspectionId'], equals: inspectionId }
    },
    select: { id: true }
  });
}

export interface ExitInspectionDeductionsInfo {
  inspectionId: string;
  inspectionDate: Date;
  total: number;
  applied: boolean;
}

/**
 * Retenues du dernier état des lieux de sortie finalisé du bail, à joindre à la
 * lecture du dépôt. `null` s'il n'y a rien à imputer (pas d'état des lieux de
 * sortie finalisé, ou aucune retenue).
 */
export async function getExitInspectionDeductions(
  tenantId: string,
  leaseId: string,
  depositId: string
): Promise<ExitInspectionDeductionsInfo | null> {
  const inspection = await prisma.leaseInspection.findFirst({
    where: {
      tenantId,
      leaseId,
      type: LeaseInspectionType.EXIT,
      status: LeaseInspectionStatus.FINALIZED
    },
    orderBy: [{ finalizedAt: 'desc' }, { inspectionDate: 'desc' }],
    select: { id: true, inspectionDate: true, deductions: true }
  });
  if (!inspection) return null;

  const total = sumInspectionDeductions(inspection.deductions);
  if (total <= 0) return null;

  const applied = Boolean(await findAppliedMovement(tenantId, depositId, inspection.id));
  return { inspectionId: inspection.id, inspectionDate: inspection.inspectionDate, total, applied };
}

/**
 * Impute les retenues d'un état des lieux de sortie finalisé sur le dépôt de
 * garantie : un mouvement FORFEIT (« Retenue définitive »), plafonné à ce que le
 * dépôt détient. Le reliquat non couvert est renvoyé, pas refusé. Une seule
 * imputation par état des lieux (contrôle sous verrou dans `createDepositMovement`).
 */
export async function applyInspectionDeductionsToDeposit(
  tenantId: string,
  leaseId: string,
  inspectionId: string,
  actorUserId: string
) {
  const lease = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { id: true }
  });
  if (!lease) {
    throw new NotFoundError(t('Bail introuvable'));
  }

  const inspection = await prisma.leaseInspection.findFirst({
    where: { id: inspectionId, tenantId },
    select: { id: true, leaseId: true, type: true, status: true, inspectionDate: true, deductions: true }
  });
  if (!inspection) {
    throw new NotFoundError(t('État des lieux introuvable.'));
  }
  if (inspection.leaseId !== leaseId) {
    throw new BadRequestError(t("Cet état des lieux n'appartient pas à ce bail"));
  }
  if (inspection.type !== LeaseInspectionType.EXIT) {
    throw new BadRequestError(
      t("Seules les retenues d'un état des lieux de sortie peuvent être imputées sur le dépôt")
    );
  }
  if (inspection.status !== LeaseInspectionStatus.FINALIZED) {
    throw new BadRequestError(t("L'état des lieux de sortie doit être finalisé avant d'imputer ses retenues"));
  }

  // Seul le dernier état des lieux de sortie finalisé (celui qu'annonce la
  // lecture du dépôt) s'impute : un ancien ne doit pas s'ajouter au récent.
  const latest = await prisma.leaseInspection.findFirst({
    where: { tenantId, leaseId, type: LeaseInspectionType.EXIT, status: LeaseInspectionStatus.FINALIZED },
    orderBy: [{ finalizedAt: 'desc' }, { inspectionDate: 'desc' }],
    select: { id: true }
  });
  if (latest?.id !== inspection.id) {
    throw new ConflictError(
      t('Seules les retenues du dernier état des lieux de sortie peuvent être imputées sur le dépôt')
    );
  }

  const total = sumInspectionDeductions(inspection.deductions);
  if (total <= 0) {
    throw new BadRequestError(t('Cet état des lieux ne comporte aucune retenue à imputer'));
  }

  const deposit = await prisma.rentalSecurityDeposit.findFirst({
    where: { lease_id: leaseId, tenant_id: tenantId }
  });
  if (!deposit) {
    throw new NotFoundError(t('Dépôt de garantie introuvable'));
  }

  if (await findAppliedMovement(tenantId, deposit.id, inspection.id)) {
    throw new ConflictError(t('Les retenues de cet état des lieux ont déjà été imputées sur le dépôt'));
  }

  const balance = computeDepositBalance(deposit);
  if (balance <= 0) {
    throw new BadRequestError(t('Le dépôt ne détient plus rien : aucune retenue ne peut être imputée'));
  }
  // En FCFA, un mouvement est entier : les centimes éventuels des retenues
  // restent dans le reliquat non couvert renvoyé à l'écran.
  const plafond = Math.min(total, balance);
  const appliedAmount = hasForbiddenDecimals(plafond, deposit.currency) ? Math.floor(plafond) : plafond;
  if (appliedAmount <= 0) {
    throw new BadRequestError(t('Le dépôt ne détient plus rien : aucune retenue ne peut être imputée'));
  }
  const uncoveredAmount = Math.round((total - appliedAmount + Number.EPSILON) * 100) / 100;

  const movement = await createDepositMovement(
    tenantId,
    deposit.id,
    RentalDepositMovementType.FORFEIT,
    appliedAmount,
    undefined,
    undefined,
    t("Retenues de l'état des lieux de sortie du {{date}}", { date: formatInspectionDate(inspection.inspectionDate) }),
    actorUserId,
    undefined,
    undefined,
    { source: LEASE_INSPECTION_SOURCE, inspectionId: inspection.id }
  );

  return { movement, appliedAmount, uncoveredAmount };
}
