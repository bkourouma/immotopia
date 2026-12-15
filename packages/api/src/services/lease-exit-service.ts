/**
 * Dossier de sortie du locataire — spec 053, lot 4 (contracts.md §3).
 *
 * Une fonction par route. Toute écriture : transaction, ligne du bail
 * verrouillée (`FOR UPDATE`), `assertLeaseWritable`, sortie OPEN exigée.
 * Sortie ou bail d'une autre agence = même `NotFoundError` que l'inexistant.
 * Les réponses sont toujours le DTO `loadLeaseExitDto` (jamais d'objet Prisma
 * brut, jamais de chemin disque). Audit : une clé dédiée par action
 * (`LEASE_EXIT_<ACTION>`), entité `LEASE_EXIT`.
 */
import {
  LeaseCaseStepStatus,
  LeaseExitStatus,
  LeaseExitStepCode,
  LeaseInspectionStatus,
  LeaseInspectionType,
  Prisma,
  RentalLeaseStatus
} from '@prisma/client';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../middleware/error-middleware';
import { prisma } from '../utils/database';
import type { PrismaTransactionClient } from '../utils/database';
import { assertBelongsToTenant } from '../utils/tenant-ownership';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';
import { computeDepositBalance } from './rental-deposit-service';
import { openLeaseExitTx } from '../lib/lease-endings/exit-open';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import { setRelistingAvailability } from '../lib/lease-endings/relisting';
import {
  EXIT_TX_OPTIONS,
  hasEngagedDepositRefund,
  refundDepositForExit
} from '../lib/lease-endings/exit/deposit-refund';
import {
  EXIT_WITH_STEPS_INCLUDE,
  currentStepCode,
  depositRefundDaysLeft,
  loadExitUserRefs,
  loadLeaseExitDto,
  loadLeaseExitListContexts,
  parseStoredStatement,
  toLeaseExitListRow,
  type LeaseExitDto,
  type LeaseExitListRowDto,
  type StoredExit
} from '../lib/lease-endings/exit/exit-dto';
import {
  MANDATORY_EXIT_STEPS,
  STEPS_WITH_OWN_ROUTE,
  type CancelExitInput,
  type CompleteExitInput,
  type DepositRefundInput,
  type KeysHandoverInput,
  type ListExitsQuery,
  type LockFinalStatementInput,
  type OpenExitInput,
  type UpdateExitInput,
  type UpdateExitStepInput
} from '../lib/lease-endings/exit/exit-schemas';
import { buildLockedStatement, computeProvisionalStatement } from '../lib/lease-endings/exit/final-statement';
import { recordKeysHandoverForExit } from '../lib/lease-endings/exit/keys-handover';

/** Au plus ce nombre de sorties est lu pour les filtres calculés (note T1 du plan). */
export const EXIT_LIST_SCAN_LIMIT = 5000;

const TX_OPTIONS = EXIT_TX_OPTIONS;

const STEP_LABELS: Partial<Record<LeaseExitStepCode, string>> = {
  EXIT_INSPECTION: 'État des lieux de sortie',
  KEYS_HANDOVER: 'Remise des clés',
  FINAL_STATEMENT: 'Décompte de sortie',
  DEPOSIT_REFUND: 'Restitution du dépôt de garantie',
  END_CERTIFICATE: 'Attestation de fin de bail'
};

/** Réponse à la remise des clés : le DTO de la sortie + ce qui est arrivé au bien (H4). */
export type KeysHandoverResponse = LeaseExitDto & {
  propertyRelisting?: { status: string; reason?: string };
};

export interface ExitListPagination {
  page: number;
  limit: number;
}

export interface ExitListResult {
  items: LeaseExitListRowDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

const dayToDate = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

async function lockLeaseRow(tx: PrismaTransactionClient, tenantId: string, leaseId: string): Promise<void> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('Bail introuvable.');
}

/** Sortie de l'agence relue sous le verrou du bail ; bail modifiable, sortie OPEN. */
async function prepareWrite(tx: PrismaTransactionClient, tenantId: string, exitId: string): Promise<StoredExit> {
  const head = await tx.leaseExit.findFirst({ where: { id: exitId, tenantId }, select: { leaseId: true } });
  if (!head) throw new NotFoundError('Sortie introuvable.');
  await lockLeaseRow(tx, tenantId, head.leaseId);
  await assertLeaseWritable(tx, tenantId, head.leaseId);
  const exit = await tx.leaseExit.findFirst({ where: { id: exitId, tenantId }, include: EXIT_WITH_STEPS_INCLUDE });
  if (!exit) throw new NotFoundError('Sortie introuvable.');
  if (exit.status !== LeaseExitStatus.OPEN) throw new ConflictError('Cette sortie est terminée ou annulée.');
  return exit;
}

function audit(
  tx: PrismaTransactionClient,
  tenantId: string,
  actorUserId: string,
  exitId: string,
  actionKey: AuditActionKey,
  payload: Record<string, unknown>
) {
  return recordAuditEvent(tx, {
    actorUserId,
    tenantId,
    actionKey,
    entityType: 'LEASE_EXIT',
    entityId: exitId,
    payload
  });
}

const stepOf = (exit: StoredExit, code: LeaseExitStepCode) => exit.steps.find(step => step.code === code);

const reload = (tenantId: string, exitId: string): Promise<LeaseExitDto> => loadLeaseExitDto(prisma, tenantId, exitId);

// ---------------------------------------------------------------------------
// Lectures
// ---------------------------------------------------------------------------

/** Sortie ouverte du bail, sinon la plus récente, sinon null. */
export async function getLeaseExit(
  tenantId: string,
  _actorUserId: string,
  leaseId: string
): Promise<LeaseExitDto | null> {
  const lease = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { id: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');
  const open = await prisma.leaseExit.findFirst({
    where: { tenantId, leaseId, status: LeaseExitStatus.OPEN },
    select: { id: true }
  });
  const exit =
    open ??
    (await prisma.leaseExit.findFirst({
      where: { tenantId, leaseId },
      orderBy: { openedAt: 'desc' },
      select: { id: true }
    }));
  return exit ? reload(tenantId, exit.id) : null;
}

function matchesSearch(row: { lease: LeaseExitListRowDto['lease'] }, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const { lease } = row;
  return [lease.leaseNumber, lease.property.title, lease.renter.name].some(value =>
    (value ?? '').toLowerCase().includes(needle)
  );
}

async function heldDepositByLease(tenantId: string, leaseIds: string[]): Promise<Map<string, number>> {
  if (leaseIds.length === 0) return new Map();
  const deposits = await prisma.rentalSecurityDeposit.findMany({
    where: { tenant_id: tenantId, lease_id: { in: leaseIds } }
  });
  return new Map(deposits.map(deposit => [deposit.lease_id, computeDepositBalance(deposit)]));
}

const byDeadlineThenOpened = (a: StoredExit, b: StoredExit): number => {
  const da = a.depositRefundDeadline?.getTime() ?? Number.POSITIVE_INFINITY;
  const db = b.depositRefundDeadline?.getTime() ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da < db ? -1 : 1;
  return b.openedAt.getTime() - a.openedAt.getTime();
};

/** Liste des sorties (filtres calculés en mémoire sur 5 000 sorties au plus, puis pagination). */
export async function listExits(
  tenantId: string,
  _actorUserId: string,
  query: ListExitsQuery,
  pagination: ExitListPagination = { page: 1, limit: 50 }
): Promise<ExitListResult> {
  const today = new Date();
  const exits = await prisma.leaseExit.findMany({
    where: { tenantId, status: { in: query.status ?? [LeaseExitStatus.OPEN] } },
    include: EXIT_WITH_STEPS_INCLUDE,
    orderBy: { openedAt: 'desc' },
    take: EXIT_LIST_SCAN_LIMIT
  });
  const contexts = await loadLeaseExitListContexts(
    tenantId,
    exits.map(exit => ({ id: exit.id, leaseId: exit.leaseId }))
  );

  let rows = exits.filter(exit => {
    const context = contexts.get(exit.id);
    if (!context) return false;
    if (query.step && currentStepCode(exit.steps) !== query.step) return false;
    return query.search ? matchesSearch(context, query.search) : true;
  });

  if (query.depositOverdue) {
    const late = rows.filter(exit => (depositRefundDaysLeft(exit.depositRefundDeadline, today) ?? 0) < 0);
    const held = await heldDepositByLease(tenantId, [...new Set(late.map(exit => exit.leaseId))]);
    rows = late.filter(exit => (held.get(exit.leaseId) ?? 0) > 0);
  }

  rows.sort(byDeadlineThenOpened);
  const total = rows.length;
  const start = (pagination.page - 1) * pagination.limit;
  const pageRows = rows.slice(start, start + pagination.limit);
  const userRefs = await loadExitUserRefs(pageRows);
  return {
    items: pageRows.map(exit => toLeaseExitListRow(exit, contexts.get(exit.id)!, userRefs, today)),
    pagination: {
      page: pagination.page,
      limit: pagination.limit,
      total,
      totalPages: Math.ceil(total / pagination.limit)
    }
  };
}

// ---------------------------------------------------------------------------
// Écritures
// ---------------------------------------------------------------------------

export async function openLeaseExit(
  tenantId: string,
  actorUserId: string,
  leaseId: string,
  input: OpenExitInput
): Promise<LeaseExitDto> {
  const exitId = await prisma.$transaction(async tx => {
    await lockLeaseRow(tx, tenantId, leaseId);
    await assertLeaseWritable(tx, tenantId, leaseId);
    const lease = await tx.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { status: true }
    });
    if (!lease) throw new NotFoundError('Bail introuvable.');
    if (lease.status === RentalLeaseStatus.DRAFT || lease.status === RentalLeaseStatus.CANCELED) {
      throw new BadRequestError("Un bail en brouillon ou annulé n'a pas de dossier de sortie.");
    }
    const existing = await tx.leaseExit.findFirst({
      where: { tenantId, leaseId, status: LeaseExitStatus.OPEN },
      select: { id: true }
    });
    if (existing) throw new AppError('Une sortie est déjà ouverte sur ce bail.', 409, 'EXIT_ALREADY_OPEN');
    await assertBelongsToTenant(tx, 'leaseNotice', input.noticeId, tenantId, { message: 'Congé introuvable.' });

    const created = await openLeaseExitTx(tx, {
      tenantId,
      leaseId,
      reason: input.reason,
      noticeId: input.noticeId ?? null,
      plannedDepartureDate: input.plannedDepartureDate ? dayToDate(input.plannedDepartureDate) : null,
      actorUserId
    });
    await audit(tx, tenantId, actorUserId, created.id, AuditActionKey.LEASE_EXIT_OPENED, {
      leaseId,
      reason: input.reason,
      noticeId: input.noticeId ?? null
    });
    return created.id;
  }, TX_OPTIONS);
  return reload(tenantId, exitId);
}

export async function updateExit(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  input: UpdateExitInput
): Promise<LeaseExitDto> {
  await prisma.$transaction(async tx => {
    const exit = await prepareWrite(tx, tenantId, exitId);
    const now = new Date();
    if (input.availableFrom !== undefined) {
      if (exit.keysReturnedAt) {
        throw new ConflictError('Les clés sont déjà rendues : la date de disponibilité ne peut plus être modifiée.');
      }
      const availableFrom = input.availableFrom ? dayToDate(input.availableFrom) : null;
      await setRelistingAvailability(tx, tenantId, exit.leaseId, availableFrom);
      await tx.leaseExitStep.updateMany({
        where: { tenantId, exitId: exit.id, code: LeaseExitStepCode.RELETTING },
        data: availableFrom
          ? { status: LeaseCaseStepStatus.DONE, doneAt: now, doneByUserId: actorUserId }
          : { status: LeaseCaseStepStatus.TODO, doneAt: null, doneByUserId: null }
      });
    }
    if (input.plannedDepartureDate !== undefined) {
      await tx.leaseExit.update({
        where: { id: exit.id, tenantId },
        data: {
          plannedDepartureDate: input.plannedDepartureDate ? dayToDate(input.plannedDepartureDate) : null
        }
      });
    }
    await audit(tx, tenantId, actorUserId, exit.id, AuditActionKey.LEASE_EXIT_UPDATED, {
      leaseId: exit.leaseId,
      changes: input
    });
  }, TX_OPTIONS);
  return reload(tenantId, exitId);
}

export async function updateExitStep(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  stepCode: LeaseExitStepCode,
  input: UpdateExitStepInput
): Promise<LeaseExitDto> {
  if (STEPS_WITH_OWN_ROUTE.includes(stepCode)) throw new BadRequestError('Cette étape a sa propre action.');
  await prisma.$transaction(async tx => {
    const exit = await prepareWrite(tx, tenantId, exitId);
    const step = stepOf(exit, stepCode);
    if (!step) throw new NotFoundError('Étape de sortie introuvable.');

    if (stepCode === LeaseExitStepCode.EXIT_INSPECTION && input.status === LeaseCaseStepStatus.DONE) {
      const finalized = await tx.leaseInspection.findFirst({
        where: {
          tenantId,
          leaseId: exit.leaseId,
          type: LeaseInspectionType.EXIT,
          status: LeaseInspectionStatus.FINALIZED
        },
        select: { id: true }
      });
      if (!finalized) {
        throw new AppError("L'état des lieux de sortie doit être finalisé.", 409, 'EXIT_STEP_ORDER');
      }
    }

    const done = input.status === LeaseCaseStepStatus.DONE;
    const data: Prisma.LeaseExitStepUpdateInput = {
      status: input.status,
      doneAt: done ? (step.status === LeaseCaseStepStatus.DONE && step.doneAt ? step.doneAt : new Date()) : null,
      doneByUserId: done ? (step.status === LeaseCaseStepStatus.DONE ? step.doneByUserId : actorUserId) : null
    };
    if (input.note !== undefined) data.note = input.note;
    if (input.data !== undefined)
      data.data = input.data === null ? Prisma.DbNull : (input.data as Prisma.InputJsonValue);
    await tx.leaseExitStep.update({ where: { id: step.id, tenantId }, data });
    await audit(tx, tenantId, actorUserId, exit.id, AuditActionKey.LEASE_EXIT_STEP_UPDATED, {
      leaseId: exit.leaseId,
      stepCode,
      from: step.status,
      to: input.status
    });
  }, TX_OPTIONS);
  return reload(tenantId, exitId);
}

/**
 * Aucune vérification propre au service : refus, rejeu à dates identiques après
 * arrêt du décompte et libération du bien sont décidés par `recordKeysHandoverForExit`.
 * Un échec de libération du bien ne fait jamais échouer la requête (statut `FAILED`).
 */
export async function recordKeysHandover(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  input: KeysHandoverInput
): Promise<KeysHandoverResponse> {
  const result: { propertyRelisting?: string; propertyRelistingReason?: string } | undefined =
    await recordKeysHandoverForExit({
      tenantId,
      exitId,
      actorUserId,
      keysReturnedAt: new Date(input.keysReturnedAt),
      keysCount: input.keysCount,
      meters: input.meters,
      tenantNewAddress: input.tenantNewAddress
    });
  const exit = await reload(tenantId, exitId);
  const status = result?.propertyRelisting;
  if (!status) return exit;
  const reason = result?.propertyRelistingReason;
  return { ...exit, propertyRelisting: reason ? { status, reason } : { status } };
}

export async function lockFinalStatement(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  input: LockFinalStatementInput
): Promise<LeaseExitDto> {
  await prisma.$transaction(async tx => {
    const exit = await prepareWrite(tx, tenantId, exitId);
    if (!exit.keysReturnedAt) {
      throw new AppError("Les clés doivent être rendues avant d'arrêter le décompte.", 409, 'EXIT_STEP_ORDER');
    }
    const refund = stepOf(exit, LeaseExitStepCode.DEPOSIT_REFUND);
    if (refund && (refund.status === LeaseCaseStepStatus.DONE || hasEngagedDepositRefund(refund.data))) {
      throw new ConflictError('La restitution du dépôt est engagée : le décompte ne peut plus être arrêté de nouveau.');
    }

    const previous = parseStoredStatement(exit.finalStatement);
    // Le corps REMPLACE les retenues manuelles précédentes ; sans `deductions`, elles sont conservées.
    const manual =
      input.deductions ??
      (previous?.deductions ?? [])
        .filter(deduction => deduction.source === 'MANUAL')
        .map(({ label, amount }) => ({ label, amount }));
    const provisional = await computeProvisionalStatement(tenantId, exit.leaseId);
    const locked = buildLockedStatement(provisional, manual);
    const now = new Date();

    await tx.leaseExit.update({
      where: { id: exit.id, tenantId },
      data: {
        finalStatement: locked as unknown as Prisma.InputJsonValue,
        finalBalance: locked.balance,
        finalStatementLockedAt: now,
        finalStatementLockedBy: actorUserId
      }
    });
    await tx.leaseExitStep.updateMany({
      where: { tenantId, exitId: exit.id, code: LeaseExitStepCode.FINAL_STATEMENT },
      data: { status: LeaseCaseStepStatus.DONE, doneAt: now, doneByUserId: actorUserId }
    });
    await audit(tx, tenantId, actorUserId, exit.id, AuditActionKey.LEASE_EXIT_FINAL_STATEMENT_LOCKED, {
      leaseId: exit.leaseId,
      balance: locked.balance,
      deductionsTotal: locked.deductionsTotal,
      relock: previous !== null,
      previous: previous ?? null
    });
  }, TX_OPTIONS);
  return reload(tenantId, exitId);
}

export async function refundDeposit(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  input: DepositRefundInput
): Promise<LeaseExitDto> {
  await refundDepositForExit({
    tenantId,
    exitId,
    actorUserId,
    refundAmount: input.refundAmount,
    forfeitAmount: input.forfeitAmount,
    paidAt: input.paidAt,
    method: input.method,
    reference: input.reference ?? null
  });
  return reload(tenantId, exitId);
}

export async function completeExit(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  input: CompleteExitInput
): Promise<LeaseExitDto> {
  await prisma.$transaction(async tx => {
    const exit = await prepareWrite(tx, tenantId, exitId);
    const errors = MANDATORY_EXIT_STEPS.filter(code => {
      const status = stepOf(exit, code)?.status;
      return status !== LeaseCaseStepStatus.DONE && status !== LeaseCaseStepStatus.NOT_APPLICABLE;
    }).map(code => ({
      field: code,
      message: `L'étape « ${STEP_LABELS[code] ?? code} » doit être faite ou marquée sans objet avant de terminer la sortie.`
    }));
    if (errors.length > 0) {
      throw new AppError('Des étapes obligatoires ne sont pas terminées.', 409, 'EXIT_STEP_ORDER', errors);
    }
    const now = new Date();
    await tx.leaseExitStep.updateMany({
      where: { tenantId, exitId: exit.id, code: LeaseExitStepCode.CLOSING },
      data: {
        status: LeaseCaseStepStatus.DONE,
        doneAt: now,
        doneByUserId: actorUserId,
        ...(input.note !== undefined ? { note: input.note } : {})
      }
    });
    await tx.leaseExit.update({
      where: { id: exit.id, tenantId },
      data: { status: LeaseExitStatus.COMPLETED, completedAt: now, completedByUserId: actorUserId }
    });
    await audit(tx, tenantId, actorUserId, exit.id, AuditActionKey.LEASE_EXIT_COMPLETED, { leaseId: exit.leaseId });
  }, TX_OPTIONS);
  return reload(tenantId, exitId);
}

export async function cancelExit(
  tenantId: string,
  actorUserId: string,
  exitId: string,
  input: CancelExitInput
): Promise<LeaseExitDto> {
  await prisma.$transaction(async tx => {
    const exit = await prepareWrite(tx, tenantId, exitId);
    if (exit.keysReturnedAt) {
      throw new ConflictError('Les clés sont déjà rendues : la sortie ne peut plus être annulée.');
    }
    const lease = await tx.rentalLease.findFirst({
      where: { id: exit.leaseId, tenant_id: tenantId },
      select: { relisting_available_from: true }
    });
    if (lease?.relisting_available_from) {
      await setRelistingAvailability(tx, tenantId, exit.leaseId, null);
    }
    await tx.leaseExit.update({
      where: { id: exit.id, tenantId },
      data: { status: LeaseExitStatus.CANCELED, canceledAt: new Date(), cancelReason: input.reason }
    });
    await audit(tx, tenantId, actorUserId, exit.id, AuditActionKey.LEASE_EXIT_CANCELED, {
      leaseId: exit.leaseId,
      reason: input.reason
    });
  }, TX_OPTIONS);
  return reload(tenantId, exitId);
}
