/**
 * Clôture, archivage, réouverture et conservation d'un bail — spec 053, lot 6
 * (partie H, contracts.md §7).
 *
 * Toute écriture : transaction, ligne du bail verrouillée (`FOR UPDATE`), relecture
 * sous verrou. Bail ou agence inconnus = même `NotFoundError`. Aucune suppression
 * nulle part (H10 : conservation 10 ans, sans purge). Audit : clé générique
 * dédiée par action (`RENTAL_LEASE_CLOSED`, `_REOPENED`, `_ARCHIVED`, `_UNARCHIVED`),
 * entité `RENTAL_LEASE` ; `recordAuditEvent` dans la transaction (clôture et réouverture
 * sont critiques : sans leur trace, rien n'est validé).
 *
 * `reopenLease` n'appelle PAS `assertLeaseWritable` : c'est l'exception voulue.
 */
import { LegalCaseStatus } from '@prisma/client';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../middleware/error-middleware';
import { prisma } from '../utils/database';
import type { PrismaTransactionClient } from '../utils/database';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';
import { computeClosureCheck, type ClosureCheck } from '../lib/lease-endings/archive/closure-check';
import { computeRetentionUntil, isRetentionExpired, startOfUtcDay } from '../lib/lease-endings/archive/retention';
import { getLeaseEndingSettings } from '../lib/lease-endings/settings';
import { loadLeaseRefs, type LeaseRefDto } from '../lib/lease-endings/exit/exit-dto';

export interface LeaseArchiveStateDto {
  leaseId: string;
  closedAt: string | null;
  archivedAt: string | null;
  /** AAAA-MM-JJ */
  retentionUntil: string | null;
}

export interface CloseLeaseInput {
  note?: string | null;
  archive?: boolean;
}

export type RetentionStatus = 'expired' | 'upcoming' | 'all';

export interface RetentionRowDto {
  lease: LeaseRefDto;
  closedAt: string;
  retentionUntil: string;
  purgeable: boolean;
}

export const CLOSE_NOTE_MAX = 1000;
export const REOPEN_REASON_MIN = 10;
export const REOPEN_REASON_MAX = 1000;

async function lockLeaseRow(tx: PrismaTransactionClient, tenantId: string, leaseId: string): Promise<void> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('Bail introuvable.');
}

function audit(
  tx: PrismaTransactionClient,
  tenantId: string,
  actorUserId: string,
  leaseId: string,
  actionKey: AuditActionKey,
  payload: Record<string, unknown> = {}
) {
  return recordAuditEvent(tx, {
    actorUserId,
    tenantId,
    actionKey,
    entityType: 'RENTAL_LEASE',
    entityId: leaseId,
    payload
  });
}

const toDay = (date: Date | null): string | null => (date ? date.toISOString().slice(0, 10) : null);

function toState(
  leaseId: string,
  closedAt: Date | null,
  archivedAt: Date | null,
  retentionUntil: Date | null
): LeaseArchiveStateDto {
  return {
    leaseId,
    closedAt: closedAt ? closedAt.toISOString() : null,
    archivedAt: archivedAt ? archivedAt.toISOString() : null,
    retentionUntil: toDay(retentionUntil)
  };
}

async function readState(tx: PrismaTransactionClient, tenantId: string, leaseId: string) {
  const lease = await tx.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { closed_at: true, archived_at: true, retention_until: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');
  return lease;
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export async function getClosureCheck(tenantId: string, leaseId: string): Promise<ClosureCheck> {
  return computeClosureCheck(prisma, tenantId, leaseId);
}

// ---------------------------------------------------------------------------
// Écritures
// ---------------------------------------------------------------------------

export async function closeLease(
  tenantId: string,
  actorUserId: string,
  leaseId: string,
  input: CloseLeaseInput = {}
): Promise<LeaseArchiveStateDto> {
  const note = input.note?.trim() ? input.note.trim() : null;
  if (note && note.length > CLOSE_NOTE_MAX) {
    throw new BadRequestError(`La note de clôture ne peut pas dépasser ${CLOSE_NOTE_MAX} caractères.`);
  }
  const archive = input.archive ?? true;
  const { settings } = await getLeaseEndingSettings(tenantId);

  return prisma.$transaction(async tx => {
    await lockLeaseRow(tx, tenantId, leaseId);
    // Contrôle recalculé SOUS le verrou : la seconde de deux clôtures simultanées voit `closed_at`.
    const check = await computeClosureCheck(tx, tenantId, leaseId);
    if (!check.closable) {
      throw new AppError(
        'Ce bail ne peut pas être clos.',
        409,
        'LEASE_NOT_CLOSABLE',
        check.blockers.map(blocker => ({ field: blocker.code, message: blocker.message }))
      );
    }

    const closedAt = new Date();
    const retentionUntil = computeRetentionUntil(closedAt, settings.retentionYears);
    const archivedAt = archive ? closedAt : null;
    await tx.rentalLease.updateMany({
      where: { id: leaseId, tenant_id: tenantId },
      data: {
        closed_at: closedAt,
        closed_by_user_id: actorUserId,
        close_note: note,
        retention_until: retentionUntil,
        archived_at: archivedAt,
        archived_by_user_id: archive ? actorUserId : null
      }
    });
    await audit(tx, tenantId, actorUserId, leaseId, AuditActionKey.RENTAL_LEASE_CLOSED, {
      archived: archive,
      retentionUntil: toDay(retentionUntil),
      note,
      balance: check.balance,
      irrecoverable: check.irrecoverable
    });
    return toState(leaseId, closedAt, archivedAt, retentionUntil);
  });
}

export async function archiveLease(
  tenantId: string,
  actorUserId: string,
  leaseId: string
): Promise<LeaseArchiveStateDto> {
  return prisma.$transaction(async tx => {
    await lockLeaseRow(tx, tenantId, leaseId);
    const lease = await readState(tx, tenantId, leaseId);
    if (!lease.closed_at) throw new ConflictError('Seul un bail clos peut être archivé.');
    if (lease.archived_at) throw new ConflictError('Ce bail est déjà archivé.');
    const archivedAt = new Date();
    await tx.rentalLease.updateMany({
      where: { id: leaseId, tenant_id: tenantId },
      data: { archived_at: archivedAt, archived_by_user_id: actorUserId }
    });
    await audit(tx, tenantId, actorUserId, leaseId, AuditActionKey.RENTAL_LEASE_ARCHIVED);
    return toState(leaseId, lease.closed_at, archivedAt, lease.retention_until);
  });
}

export async function unarchiveLease(
  tenantId: string,
  actorUserId: string,
  leaseId: string
): Promise<LeaseArchiveStateDto> {
  return prisma.$transaction(async tx => {
    await lockLeaseRow(tx, tenantId, leaseId);
    const lease = await readState(tx, tenantId, leaseId);
    if (!lease.archived_at) throw new ConflictError("Ce bail n'est pas archivé.");
    await tx.rentalLease.updateMany({
      where: { id: leaseId, tenant_id: tenantId },
      data: { archived_at: null, archived_by_user_id: null }
    });
    await audit(tx, tenantId, actorUserId, leaseId, AuditActionKey.RENTAL_LEASE_UNARCHIVED);
    return toState(leaseId, lease.closed_at, null, lease.retention_until);
  });
}

export async function reopenLease(
  tenantId: string,
  actorUserId: string,
  leaseId: string,
  input: { reason: string }
): Promise<LeaseArchiveStateDto> {
  const reason = (input.reason ?? '').trim();
  if (reason.length < REOPEN_REASON_MIN || reason.length > REOPEN_REASON_MAX) {
    throw new BadRequestError(
      `Le motif de réouverture doit comporter entre ${REOPEN_REASON_MIN} et ${REOPEN_REASON_MAX} caractères.`,
      [{ field: 'reason', message: `Entre ${REOPEN_REASON_MIN} et ${REOPEN_REASON_MAX} caractères.` }]
    );
  }

  return prisma.$transaction(async tx => {
    await lockLeaseRow(tx, tenantId, leaseId);
    // Pas d'`assertLeaseWritable` : rouvrir un bail clos est justement l'exception.
    const lease = await readState(tx, tenantId, leaseId);
    if (!lease.closed_at) throw new ConflictError("Ce bail n'est pas clos.");
    const reopenedAt = new Date();
    await tx.rentalLease.updateMany({
      where: { id: leaseId, tenant_id: tenantId },
      data: {
        closed_at: null,
        closed_by_user_id: null,
        close_note: null,
        archived_at: null,
        archived_by_user_id: null,
        retention_until: null,
        reopened_at: reopenedAt,
        reopened_by_user_id: actorUserId,
        reopen_reason: reason
      }
    });
    await audit(tx, tenantId, actorUserId, leaseId, AuditActionKey.RENTAL_LEASE_REOPENED, {
      reason,
      previousClosedAt: lease.closed_at.toISOString(),
      previousRetentionUntil: toDay(lease.retention_until)
    });
    return toState(leaseId, null, null, null);
  });
}

// ---------------------------------------------------------------------------
// Conservation (H10 : signalement seul, aucune purge)
// ---------------------------------------------------------------------------

export async function listRetention(
  tenantId: string,
  query: { status?: RetentionStatus; page: number; limit: number },
  now: Date = new Date()
): Promise<{
  items: RetentionRowDto[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}> {
  const status = query.status ?? 'expired';
  const today = startOfUtcDay(now);
  const retentionFilter = status === 'expired' ? { lte: today } : status === 'upcoming' ? { gt: today } : { not: null };
  const where = { tenant_id: tenantId, closed_at: { not: null }, retention_until: retentionFilter };

  const [total, rows] = await Promise.all([
    prisma.rentalLease.count({ where }),
    prisma.rentalLease.findMany({
      where,
      orderBy: [{ retention_until: 'asc' }, { id: 'asc' }],
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      select: { id: true, closed_at: true, retention_until: true }
    })
  ]);

  const ids = rows.map(row => row.id);
  const [refs, openCases] = await Promise.all([
    loadLeaseRefs(tenantId, ids),
    ids.length === 0
      ? Promise.resolve([] as Array<{ leaseId: string }>)
      : prisma.legalCase.findMany({
          where: { tenantId, leaseId: { in: ids }, status: LegalCaseStatus.OPEN },
          select: { leaseId: true },
          distinct: ['leaseId']
        })
  ]);
  const withOpenCase = new Set(openCases.map(row => row.leaseId));

  const items: RetentionRowDto[] = [];
  for (const row of rows) {
    const lease = refs.get(row.id);
    if (!lease || !row.closed_at || !row.retention_until) continue;
    items.push({
      lease,
      closedAt: row.closed_at.toISOString(),
      retentionUntil: row.retention_until.toISOString().slice(0, 10),
      purgeable: isRetentionExpired(row.retention_until, now) && !withOpenCase.has(row.id)
    });
  }

  return {
    items,
    pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) }
  };
}
