/**
 * Remise en location anticipée (J3) — spec 053, lot 8 (contracts.md §8).
 *
 * Pose ou retire la date de disponibilité d'un bail encore en cours. La seule
 * écriture sur le bail et le bien passe par `setRelistingAvailability` : le bien
 * ne devient jamais « Disponible » ici (H4 : cela n'arrive qu'à la remise des clés).
 * Une transaction, la ligne du bail verrouillée (`FOR UPDATE`), `assertLeaseWritable`.
 */
import {
  LeaseCaseStepStatus,
  LeaseExitStatus,
  LeaseExitStepCode,
  LeaseNoticeKind,
  LeaseNoticeStatus,
  RentalLeaseStatus
} from '@prisma/client';
import { BadRequestError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { recordAuditEvent } from '../../../services/audit-service';
import { AuditActionKey } from '../../../types/audit-types';
import { prisma } from '../../../utils/database';
import type { PrismaTransactionClient } from '../../../utils/database';
import { EXIT_TX_OPTIONS } from '../exit/deposit-refund';
import { assertLeaseWritable } from '../lease-guards';
import { setRelistingAvailability } from '../relisting';

export interface EarlyRelistingResult {
  leaseId: string;
  propertyId: string;
  availableFrom: string | null;
  availability: 'AVAILABLE' | 'UNAVAILABLE' | 'SOON_AVAILABLE';
}

const NOTICE_KINDS = [
  LeaseNoticeKind.LANDLORD_NOTICE,
  LeaseNoticeKind.TENANT_NOTICE,
  LeaseNoticeKind.TERMINATION_REQUEST
];

const isoDay = (date: Date): string => date.toISOString().slice(0, 10);
const frenchDay = (date: Date): string => isoDay(date).split('-').reverse().join('/');

async function lockLeaseRow(tx: PrismaTransactionClient, tenantId: string, leaseId: string): Promise<void> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('Bail introuvable.');
}

/** Verrou, bail modifiable, clés non rendues ; renvoie l'état du bail. */
async function prepare(tx: PrismaTransactionClient, tenantId: string, leaseId: string) {
  await lockLeaseRow(tx, tenantId, leaseId);
  await assertLeaseWritable(tx, tenantId, leaseId);
  const lease = await tx.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { id: true, status: true, keys_returned_at: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');
  return lease;
}

const assertKeysNotReturned = (keysReturnedAt: Date | null): void => {
  if (keysReturnedAt) {
    throw new ConflictError('Les clés sont déjà rendues : la date de disponibilité ne peut plus être modifiée.');
  }
};

function audit(
  tx: PrismaTransactionClient,
  tenantId: string,
  actorUserId: string,
  leaseId: string,
  kind: 'LEASE_EARLY_RELISTING_SET' | 'LEASE_EARLY_RELISTING_CLEARED',
  payload: Record<string, unknown>
) {
  return recordAuditEvent(tx, {
    actorUserId,
    tenantId,
    actionKey: AuditActionKey.RENTAL_LEASE_UPDATED,
    entityType: 'RENTAL_LEASE',
    entityId: leaseId,
    payload: { kind, ...payload }
  });
}

const toDto = (result: {
  leaseId: string;
  propertyId: string;
  availableFrom: Date | null;
  availability: EarlyRelistingResult['availability'];
}): EarlyRelistingResult => ({
  leaseId: result.leaseId,
  propertyId: result.propertyId,
  availableFrom: result.availableFrom ? isoDay(result.availableFrom) : null,
  availability: result.availability
});

export async function setEarlyRelisting(
  tenantId: string,
  actorUserId: string,
  leaseId: string,
  availableFrom: Date
): Promise<EarlyRelistingResult> {
  return prisma.$transaction(async tx => {
    const lease = await prepare(tx, tenantId, leaseId);
    const inProgress: RentalLeaseStatus[] = [
      RentalLeaseStatus.ACTIVE,
      RentalLeaseStatus.SUSPENDED,
      RentalLeaseStatus.ENDED
    ];
    if (!inProgress.includes(lease.status)) {
      throw new ConflictError("Ce bail n'est pas en cours : la remise en location anticipée est impossible.");
    }
    assertKeysNotReturned(lease.keys_returned_at);

    const notice = await tx.leaseNotice.findFirst({
      where: {
        tenantId,
        leaseId,
        kind: { in: NOTICE_KINDS },
        status: LeaseNoticeStatus.NOTIFIED,
        isLate: false,
        effectiveDate: { not: null }
      },
      orderBy: [{ notifiedAt: 'desc' }, { createdAt: 'desc' }],
      select: { effectiveDate: true }
    });
    const exit = await tx.leaseExit.findFirst({
      where: { tenantId, leaseId, status: LeaseExitStatus.OPEN },
      select: { id: true, plannedDepartureDate: true }
    });
    if (!notice && !exit) {
      throw new ConflictError(
        'La remise en location anticipée exige un congé ou préavis notifié (non tardif) ou une sortie ouverte.'
      );
    }

    const boundary = notice?.effectiveDate ?? exit?.plannedDepartureDate ?? null;
    if (boundary && isoDay(availableFrom) < isoDay(boundary)) {
      throw new BadRequestError(
        `La date de disponibilité doit être postérieure ou égale à la date d'effet du congé ou du départ prévu (${frenchDay(boundary)}).`
      );
    }

    const result = await setRelistingAvailability(tx, tenantId, leaseId, availableFrom);
    if (exit) {
      await tx.leaseExitStep.updateMany({
        where: { tenantId, exitId: exit.id, code: LeaseExitStepCode.RELETTING },
        data: { status: LeaseCaseStepStatus.DONE, doneAt: new Date(), doneByUserId: actorUserId }
      });
    }
    await audit(tx, tenantId, actorUserId, leaseId, 'LEASE_EARLY_RELISTING_SET', {
      propertyId: result.propertyId,
      availableFrom: isoDay(availableFrom),
      exitId: exit?.id ?? null
    });
    return toDto(result);
  }, EXIT_TX_OPTIONS);
}

export async function clearEarlyRelisting(
  tenantId: string,
  actorUserId: string,
  leaseId: string
): Promise<EarlyRelistingResult> {
  return prisma.$transaction(async tx => {
    const lease = await prepare(tx, tenantId, leaseId);
    assertKeysNotReturned(lease.keys_returned_at);

    const exit = await tx.leaseExit.findFirst({
      where: { tenantId, leaseId, status: LeaseExitStatus.OPEN },
      select: { id: true }
    });
    const result = await setRelistingAvailability(tx, tenantId, leaseId, null);
    if (exit) {
      await tx.leaseExitStep.updateMany({
        where: { tenantId, exitId: exit.id, code: LeaseExitStepCode.RELETTING },
        data: { status: LeaseCaseStepStatus.TODO, doneAt: null, doneByUserId: null }
      });
    }
    await audit(tx, tenantId, actorUserId, leaseId, 'LEASE_EARLY_RELISTING_CLEARED', {
      propertyId: result.propertyId,
      exitId: exit?.id ?? null
    });
    return toDto(result);
  }, EXIT_TX_OPTIONS);
}
