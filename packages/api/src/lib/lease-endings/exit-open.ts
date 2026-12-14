import { LeaseCaseStepStatus, LeaseExitStatus, LeaseExitStepCode } from '@prisma/client';
import type { LeaseExitReason } from '@prisma/client';
import { NotFoundError } from '../../middleware/error-middleware';
import type { PrismaTransactionClient } from '../../utils/database';
import { assertLeaseWritable } from './lease-guards';

/** Les neuf étapes du dossier de sortie, dans l'ordre (position 1 à 9). */
export const LEASE_EXIT_STEP_ORDER: readonly LeaseExitStepCode[] = [
  LeaseExitStepCode.ANNOUNCEMENT,
  LeaseExitStepCode.PRE_VISIT,
  LeaseExitStepCode.RELETTING,
  LeaseExitStepCode.EXIT_INSPECTION,
  LeaseExitStepCode.KEYS_HANDOVER,
  LeaseExitStepCode.FINAL_STATEMENT,
  LeaseExitStepCode.DEPOSIT_REFUND,
  LeaseExitStepCode.END_CERTIFICATE,
  LeaseExitStepCode.CLOSING
];

export interface OpenLeaseExitInput {
  tenantId: string;
  leaseId: string;
  reason: LeaseExitReason;
  noticeId?: string | null;
  legalCaseId?: string | null;
  plannedDepartureDate?: Date | null;
  actorUserId: string;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const exitInclude = { steps: { orderBy: { position: 'asc' as const } } };

function findOpenExit(tx: PrismaTransactionClient, tenantId: string, leaseId: string) {
  return tx.leaseExit.findFirst({
    where: { tenantId, leaseId, status: LeaseExitStatus.OPEN },
    include: exitInclude
  });
}

/**
 * Ouvre le dossier de sortie d'un bail dans la transaction `tx`, ou renvoie
 * celui qui est déjà ouvert (idempotent : contrat des lots 2, 3 et 4).
 *
 * Course : la ligne du bail est verrouillée (`FOR UPDATE`) AVANT de relire la
 * sortie ouverte, ce qui sérialise les ouvertures concurrentes : la seconde
 * attend, relit la sortie créée par la première et la renvoie. Sur PostgreSQL
 * une transaction est annulée après une erreur : une violation de l'index
 * unique partiel `lease_exits_one_open_per_lease` (P2002) n'est donc PAS
 * rattrapée ici. Ce n'est plus qu'un filet ultime et l'erreur remonte telle
 * quelle ; seul un appelant hors transaction pourrait relancer l'opération.
 */
export async function openLeaseExitTx(tx: PrismaTransactionClient, input: OpenLeaseExitInput) {
  const { tenantId, leaseId, reason, noticeId, legalCaseId, plannedDepartureDate, actorUserId } = input;

  // Un identifiant mal formé ferait échouer le cast ::uuid en erreur 500 : même 404 qu'un bail absent.
  if (!UUID_RE.test(leaseId)) throw new NotFoundError('Bail introuvable.');

  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('Bail introuvable.');

  await assertLeaseWritable(tx, tenantId, leaseId);

  const existing = await findOpenExit(tx, tenantId, leaseId);
  if (existing) return existing;

  if (noticeId) {
    const notice = await tx.leaseNotice.findFirst({
      where: { id: noticeId, tenantId, leaseId },
      select: { id: true }
    });
    if (!notice) throw new NotFoundError('Congé introuvable.');
  }

  if (legalCaseId) {
    const legalCase = await tx.legalCase.findFirst({
      where: { id: legalCaseId, tenantId, leaseId },
      select: { id: true }
    });
    if (!legalCase) throw new NotFoundError('Dossier contentieux introuvable.');
  }

  const now = new Date();
  const created = await tx.leaseExit.create({
    data: {
      tenantId,
      leaseId,
      reason,
      status: LeaseExitStatus.OPEN,
      legalCaseId: legalCaseId ?? null,
      plannedDepartureDate: plannedDepartureDate ?? null,
      openedByUserId: actorUserId,
      steps: {
        create: LEASE_EXIT_STEP_ORDER.map((code, index) => {
          const announced = code === LeaseExitStepCode.ANNOUNCEMENT && Boolean(noticeId);
          return {
            tenantId,
            code,
            position: index + 1,
            status: announced ? LeaseCaseStepStatus.DONE : LeaseCaseStepStatus.TODO,
            doneAt: announced ? now : null,
            doneByUserId: announced ? actorUserId : null
          };
        })
      }
    },
    include: exitInclude
  });

  if (noticeId) {
    await tx.leaseNotice.update({ where: { id: noticeId, tenantId }, data: { exitId: created.id } });
  }

  return created;
}
