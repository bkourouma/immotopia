import {
  LeaseEventType,
  LeaseNoticeKind,
  LeaseNoticeReason,
  LeaseNoticeStatus,
  RentalLeaseStatus
} from '@prisma/client';
import type { LeaseExitReason } from '@prisma/client';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { prisma, type PrismaTransactionClient } from '../../../utils/database';
import { AuditActionKey } from '../../../types/audit-types';
import { recordAuditEvent } from '../../../services/audit-service';
import { withTransactionalAdvisoryLock } from '../../ai/advisory-lock';
import { renewLease, terminateLease } from '../../lease-lifecycle/service';
import { openLeaseExitTx } from '../exit-open';
import { assertLeaseWritable } from '../lease-guards';
import { computeTacitRenewal, startOfUtcDay, toIsoDay } from '../term-dates';

/**
 * Effet d'un congé devenu effectif (spec 053, contracts.md §2 « Rendre effectif »
 * et §9). Partagé par la route `make-effective` et la tâche quotidienne.
 *
 * `terminateLease` et `renewLease` ouvrent leur PROPRE transaction (autre connexion) et
 * la valident aussitôt : l'effet sur le bail n'est donc pas atomique avec le passage du
 * congé à EFFECTIVE, qui se fait dans la transaction englobante (celle du verrou).
 * L'enchaînement est rendu rejouable :
 *  (a) la résiliation est résolue : événement TERMINATION existant de même date réutilisé,
 *      sinon `terminateLease` (validé tout de suite) ;
 *  (b) son identifiant est écrit sur le congé par le client RACINE, hors de la transaction
 *      englobante : l'écriture survit à l'annulation de celle-ci. À ce moment la
 *      transaction englobante n'a fait que des lectures simples : elle ne tient aucun verrou
 *      de ligne sur le congé, l'écriture racine ne peut donc pas l'attendre ;
 *  (c) dans la transaction englobante : sortie ouverte, congé passé à EFFECTIVE.
 * Si (c) échoue, il reste « bail résilié, congé NOTIFIED/CONTESTED portant
 * `terminationEventId` » : le retrait et la contestation le refusent (409), et un rejeu
 * (route ou tâche quotidienne) réutilise l'événement en (a) puis termine (c) sans
 * seconde résiliation. Le renouvellement n'a pas de colonne sur le congé : son événement
 * RENEWAL, validé par `renewLease`, porte le marqueur du congé et sert de témoin.
 *
 * Verrou consultatif PAR BAIL (`noticeLockKey`), pris en premier dans la transaction
 * englobante. Toutes les transitions d'un congé (modifier, notifier, contester, retirer,
 * rendre effectif) le prennent (`withLeaseNoticeLock`) et relisent l'état sous lui : aucune
 * ne peut s'intercaler pendant l'application, et deux applications simultanées se
 * suivent (la seconde trouve le congé traité : 409 NOTICE_STATE).
 */
export interface ApplyNoticeEffectInput {
  tenantId: string;
  noticeId: string;
  /** Utilisateur qui agit ; null = tâche quotidienne. */
  actorUserId: string | null;
  /** Remplace la date d'effet calculée du congé (route make-effective). */
  effectiveDate?: Date | null;
  /** Défaut true : ouvre le dossier de sortie. */
  openExit?: boolean;
  /** Remise des clés : transmise à `terminateLease` (H4, le bien n'est libéré que par elle). */
  keysReturnedAt?: Date | null;
  /**
   * 'MANUAL' (défaut, route make-effective) : un gestionnaire peut rendre effectif un congé
   * contesté ou tardif. 'AUTOMATIC' (tâche quotidienne, H19) : seul un congé NOTIFIED, non
   * tardif, résiliant, à date d'effet connue (et atteinte si `today` est fourni), sur un
   * bail ni brouillon ni annulé, est appliqué ; sinon 409 NOTICE_STATE.
   */
  mode?: 'MANUAL' | 'AUTOMATIC';
  /** Jour UTC de la passe (mode AUTOMATIC) : la date d'effet ne doit pas lui être postérieure. */
  today?: Date;
}

export interface ApplyNoticeEffectResult {
  terminationEventId: string | null;
  renewalEventId: string | null;
  exitId: string | null;
}

const TERMINATING_KINDS: readonly LeaseNoticeKind[] = [
  LeaseNoticeKind.LANDLORD_NOTICE,
  LeaseNoticeKind.TENANT_NOTICE,
  LeaseNoticeKind.TERMINATION_REQUEST
];

const ACTIVE_STATUSES: readonly LeaseNoticeStatus[] = [LeaseNoticeStatus.NOTIFIED, LeaseNoticeStatus.CONTESTED];

/** Le délai par défaut d'une transaction (5-10 s) couperait terminateLease en route. */
const LOCK_OPTIONS = { maxWaitMs: 10_000, timeoutMs: 60_000 } as const;

const stateError = (message: string) => new AppError(message, 409, 'NOTICE_STATE');

const NOTICE_LABEL: Record<LeaseNoticeKind, string> = {
  LANDLORD_NOTICE: 'congé du bailleur',
  TENANT_NOTICE: 'préavis du locataire',
  RENEWAL_REQUEST: 'demande de renouvellement',
  RENEWAL_RESPONSE: 'réponse de renouvellement',
  TERMINATION_REQUEST: 'demande de résiliation'
};

const NOTICE_SELECT = {
  id: true,
  leaseId: true,
  kind: true,
  reason: true,
  status: true,
  isLate: true,
  sentAt: true,
  receivedAt: true,
  notifiedAt: true,
  effectiveDate: true,
  proposedRent: true,
  proposedTermMonths: true,
  terminationEventId: true,
  exitId: true,
  createdByUserId: true,
  lease: {
    select: {
      status: true,
      start_date: true,
      end_date: true,
      lease_type: true,
      renewal_mode: true,
      duration_months: true,
      renewal_term_months: true,
      landlord_notice_months: true,
      tenant_notice_months: true,
      created_by_user_id: true
    }
  }
} as const;

function loadNotice(tx: PrismaTransactionClient, tenantId: string, noticeId: string) {
  return tx.leaseNotice.findFirst({ where: { id: noticeId, tenantId }, select: NOTICE_SELECT });
}

type LockedNotice = NonNullable<Awaited<ReturnType<typeof loadNotice>>>;

/** Clé du verrou consultatif qui sérialise toutes les transitions des congés d'un bail. */
export function noticeLockKey(tenantId: string, leaseId: string): string {
  return `lease-notice-effect:${tenantId}:${leaseId}`;
}

/**
 * Exécute `fn` dans une transaction qui détient le verrou des congés du bail. `fn` doit
 * relire l'état du congé avec `tx` (jamais celui lu avant l'attente) et écrire avec `tx`.
 * Délais élargis : un appel peut attendre une application en cours (`terminateLease`).
 */
export function withLeaseNoticeLock<T>(
  tenantId: string,
  leaseId: string,
  fn: (tx: PrismaTransactionClient) => Promise<T>
): Promise<T> {
  return withTransactionalAdvisoryLock(noticeLockKey(tenantId, leaseId), fn, LOCK_OPTIONS);
}

/** Marqueur porté par le résumé des événements de bail produits par un congé. */
export function noticeEventMarker(noticeId: string): string {
  return `[congé ${noticeId}]`;
}

/**
 * Événement de bail (résiliation ou renouvellement) déjà produit par ce congé, retrouvé par
 * le marqueur de son résumé. Défense pour l'état « effet validé sur le bail, identifiant non
 * enregistré sur le congé » (panne entre `terminateLease` et l'écriture de l'étape b).
 */
export async function findNoticeLeaseEvent(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  noticeId: string
): Promise<string | null> {
  const event = await client.leaseEvent.findFirst({
    where: {
      tenantId,
      leaseId,
      type: { in: [LeaseEventType.TERMINATION, LeaseEventType.RENEWAL] },
      summary: { contains: noticeEventMarker(noticeId) }
    },
    select: { id: true }
  });
  return event?.id ?? null;
}

export async function applyNoticeEffect(input: ApplyNoticeEffectInput): Promise<ApplyNoticeEffectResult> {
  const { tenantId, noticeId } = input;
  // Première lecture minimale (hors verrou) : il faut le bail pour choisir la clé.
  const head = await prisma.leaseNotice.findFirst({ where: { id: noticeId, tenantId }, select: { leaseId: true } });
  if (!head) throw new NotFoundError('Congé introuvable.');
  return withLeaseNoticeLock(tenantId, head.leaseId, tx => applyUnderLock(tx, input, head.leaseId));
}

/** Garde du mode AUTOMATIC (H19) : aucun effet automatique hors du cas nominal. */
function assertAutomaticallyApplicable(notice: LockedNotice, today: Date | undefined): void {
  const refuse = () => stateError("Ce congé n'est plus applicable automatiquement.");
  if (notice.status !== LeaseNoticeStatus.NOTIFIED || notice.isLate) throw refuse();
  if (!TERMINATING_KINDS.includes(notice.kind) || !notice.effectiveDate) throw refuse();
  if (today && startOfUtcDay(notice.effectiveDate).getTime() > startOfUtcDay(today).getTime()) throw refuse();
  if (notice.lease.status === RentalLeaseStatus.DRAFT || notice.lease.status === RentalLeaseStatus.CANCELED) {
    throw refuse();
  }
}

/**
 * (b) Identifiant de la résiliation écrit sur le congé par le client RACINE (validé tout de
 * suite, hors transaction englobante) : il survit à l'annulation de la suite. Filtré sur
 * l'identifiant encore nul : n'écrase jamais une valeur déjà posée.
 */
async function recordTerminationEvent(tenantId: string, noticeId: string, terminationEventId: string): Promise<void> {
  await prisma.leaseNotice.updateMany({
    where: { id: noticeId, tenantId, terminationEventId: null },
    data: { terminationEventId }
  });
}

/** (a) + (b) : résiliation résolue (réutilisée ou créée) et enregistrée sur le congé. */
async function resolveTermination(
  tx: PrismaTransactionClient,
  input: ApplyNoticeEffectInput,
  notice: LockedNotice,
  effectiveDay: Date
): Promise<string> {
  const { tenantId, actorUserId } = input;
  const existing = await tx.leaseEvent.findFirst({
    where: { tenantId, leaseId: notice.leaseId, type: LeaseEventType.TERMINATION },
    select: { id: true, effectiveDate: true }
  });
  let terminationEventId: string;
  if (existing) {
    if (toIsoDay(existing.effectiveDate) !== toIsoDay(effectiveDay)) {
      throw new ConflictError(`Ce bail est déjà résilié à une autre date (${toIsoDay(existing.effectiveDate)}).`);
    }
    terminationEventId = existing.id;
  } else {
    const noticeDay = notice.receivedAt ?? notice.sentAt ?? notice.notifiedAt;
    if (!noticeDay) {
      throw new BadRequestError('Date de réception du congé requise.');
    }
    const event = await terminateLease(
      tenantId,
      notice.leaseId,
      {
        noticeDate: toIsoDay(noticeDay),
        effectiveDate: toIsoDay(effectiveDay),
        initiatedBy: notice.kind === LeaseNoticeKind.TENANT_NOTICE ? 'TENANT' : 'LANDLORD',
        summary: `Résiliation du bail suite au ${NOTICE_LABEL[notice.kind]} ${noticeEventMarker(notice.id)}`,
        ...(input.keysReturnedAt ? { keysReturnedAt: input.keysReturnedAt.toISOString() } : {})
      },
      actorUserId ?? undefined
    );
    terminationEventId = event.id;
  }
  // (b) Hors de `tx` : la résiliation est validée, son identifiant doit l'être aussi.
  if (!notice.terminationEventId) {
    await recordTerminationEvent(tenantId, notice.id, terminationEventId);
  }
  return terminationEventId;
}

/** Renouvellement accepté : événement RENEWAL de ce congé réutilisé, sinon `renewLease`. */
async function resolveRenewal(
  tx: PrismaTransactionClient,
  input: ApplyNoticeEffectInput,
  notice: LockedNotice
): Promise<string> {
  const { tenantId, actorUserId } = input;
  const lease = notice.lease;
  if (!lease.end_date) {
    throw new BadRequestError("Ce bail est à durée indéterminée : il n'a pas de fin à repousser.");
  }
  const marker = noticeEventMarker(notice.id);
  const already = await tx.leaseEvent.findFirst({
    where: { tenantId, leaseId: notice.leaseId, type: LeaseEventType.RENEWAL, summary: { contains: marker } },
    select: { id: true }
  });
  if (already) return already.id;

  const renewal = computeTacitRenewal({
    ...lease,
    renewal_term_months: notice.proposedTermMonths ?? lease.renewal_term_months,
    renewalsCount: 0
  });
  if (!renewal) throw new BadRequestError("Ce bail n'a pas de fin à repousser.");
  const event = await renewLease(
    tenantId,
    notice.leaseId,
    {
      newEndDate: toIsoDay(renewal.newEnd),
      ...(notice.proposedRent !== null && notice.proposedRent !== undefined
        ? { newRent: Number(notice.proposedRent) }
        : {}),
      summary: `Renouvellement du bail suite à la ${NOTICE_LABEL[notice.kind]} ${marker}`
    },
    actorUserId ?? undefined
  );
  return event.renewal.id;
}

function exitReasonOf(kind: LeaseNoticeKind): LeaseExitReason {
  if (kind === LeaseNoticeKind.TENANT_NOTICE) return 'TENANT_NOTICE' as LeaseExitReason;
  if (kind === LeaseNoticeKind.TERMINATION_REQUEST) return 'TERMINATION' as LeaseExitReason;
  return 'LANDLORD_NOTICE' as LeaseExitReason;
}

async function applyUnderLock(
  tx: PrismaTransactionClient,
  input: ApplyNoticeEffectInput,
  leaseId: string
): Promise<ApplyNoticeEffectResult> {
  const { tenantId, noticeId, actorUserId } = input;

  // Sous le verrou : état relu, jamais celui d'avant l'attente.
  const notice = await loadNotice(tx, tenantId, noticeId);
  if (!notice || notice.leaseId !== leaseId) throw new NotFoundError('Congé introuvable.');
  if (notice.status === LeaseNoticeStatus.EFFECTIVE) throw stateError('Ce congé a déjà été traité.');
  if (!ACTIVE_STATUSES.includes(notice.status)) {
    throw stateError('Ce congé ne peut pas être rendu effectif depuis son état actuel.');
  }
  // Avant tout effet : un bail clos est en lecture seule.
  await assertLeaseWritable(tx, tenantId, notice.leaseId);
  if (input.mode === 'AUTOMATIC') assertAutomaticallyApplicable(notice, input.today);

  const openExit = input.openExit ?? true;
  const terminating = TERMINATING_KINDS.includes(notice.kind);

  let terminationEventId: string | null = notice.terminationEventId ?? null;
  let renewalEventId: string | null = null;
  let retainedDate: Date | null = input.effectiveDate ? startOfUtcDay(input.effectiveDate) : null;

  if (terminating) {
    const rawDate = input.effectiveDate ?? notice.effectiveDate;
    if (!rawDate) {
      throw new BadRequestError("Date d'effet requise : ce congé est tardif, indiquez la date d'effet.");
    }
    retainedDate = startOfUtcDay(rawDate);
    terminationEventId = await resolveTermination(tx, input, notice, retainedDate);
  } else if (
    notice.kind === LeaseNoticeKind.RENEWAL_RESPONSE &&
    (notice.reason === LeaseNoticeReason.RENEWAL_ACCEPTED ||
      notice.reason === LeaseNoticeReason.RENEWAL_ACCEPTED_NEW_TERMS)
  ) {
    renewalEventId = await resolveRenewal(tx, input, notice);
  }
  // RENEWAL_REQUEST et réponse refusée : aucune écriture sur le bail, le fait est seulement enregistré.

  // (c) sortie ouverte (type résiliant) et congé EFFECTIVE, dans la transaction qui tient le verrou.
  let exitId: string | null = notice.exitId ?? null;
  if (terminating && openExit) {
    const exit = await openLeaseExitTx(tx, {
      tenantId,
      leaseId: notice.leaseId,
      reason: exitReasonOf(notice.kind),
      noticeId: notice.id,
      actorUserId: actorUserId ?? notice.createdByUserId ?? notice.lease.created_by_user_id,
      plannedDepartureDate: retainedDate
    });
    exitId = exit.id;
  }

  const updated = await tx.leaseNotice.updateMany({
    where: { id: notice.id, tenantId, status: { in: [...ACTIVE_STATUSES] } },
    data: {
      status: LeaseNoticeStatus.EFFECTIVE,
      effectiveAt: new Date(),
      ...(retainedDate ? { effectiveDate: retainedDate } : {}),
      terminationEventId,
      exitId,
      updatedByUserId: actorUserId
    }
  });
  if (updated.count !== 1) {
    throw stateError('Ce congé a déjà été traité.');
  }

  // Un événement par congé dont l'effet est réellement appliqué, dans la transaction qui tient le verrou.
  // Tâche quotidienne (AUTOMATIC) : événement système, sans utilisateur ; sinon l'acteur de la requête.
  const automatic = input.mode === 'AUTOMATIC';
  await recordAuditEvent(tx, {
    ...(automatic ? { actorUserId: null, actorType: 'SYSTEM' as const } : actorUserId ? { actorUserId } : {}),
    tenantId,
    actionKey: AuditActionKey.LEASE_NOTICE_EFFECT_APPLIED,
    entityType: 'LEASE_NOTICE',
    entityId: notice.id,
    payload: {
      noticeId: notice.id,
      leaseId: notice.leaseId,
      kind: notice.kind,
      mode: automatic ? 'AUTOMATIC' : 'MANUAL',
      effectiveDate: retainedDate ? toIsoDay(retainedDate) : null,
      terminationEventId,
      renewalEventId,
      exitId
    }
  });

  return { terminationEventId, renewalEventId, exitId };
}
