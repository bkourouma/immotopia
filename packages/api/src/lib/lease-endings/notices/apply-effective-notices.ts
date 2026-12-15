import { LeaseNoticeKind, LeaseNoticeStatus, RentalLeaseStatus } from '@prisma/client';
import { t } from '../../../i18n';
import { AppError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { alreadyMarkedEntityIds, markNotified, MARKER_KIND } from '../../notification-markers';
import { addDaysUtc, startOfUtcDay, toIsoDay } from '../term-dates';
import { applyNoticeEffect } from './notice-effect';
import { notifyLeaseManagers } from '../manager-notify';

/**
 * Passe quotidienne « congés et préavis devenus effectifs » (spec 053, contracts.md §9, H19).
 *
 * - Un congé NOTIFIED, non tardif, de nature résiliante, dont la date d'effet est atteinte
 *   est rendu effectif comme par la route `make-effective` (`applyNoticeEffect`), puis le
 *   gestionnaire est notifié. `count` = congés rendus effectifs.
 * - Un congé CONTESTED, ou NOTIFIED et tardif, dont la date est atteinte, n'a AUCUN effet
 *   automatique : rappel au gestionnaire, une fois par congé et par semaine (marqueur
 *   `<noticeId>::<lundi>::reminder`). Les rappels ne comptent pas dans `count`.
 * - Un congé qui ne peut pas aboutir sans action humaine (bail brouillon ou annulé, résiliation
 *   existante à une autre date, date manquante…) est « bloqué » : un seul `logger.warn`, un
 *   rappel hebdomadaire (marqueur `<noticeId>::<lundi>::blocked`) et `blocked` en résultat, jamais
 *   un `logger.error` quotidien. Seule une erreur inattendue reste en `logger.error`.
 * - La reconduction tacite et le passage du bail à ENDED relèvent de `processLeaseTerms`.
 */
export interface ApplyEffectiveNoticesInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

const TERMINATING_KINDS = [
  LeaseNoticeKind.LANDLORD_NOTICE,
  LeaseNoticeKind.TENANT_NOTICE,
  LeaseNoticeKind.TERMINATION_REQUEST
];

const MARKER_ENTITY_TYPE = 'LeaseNotice';

/** Lundi (jour UTC) de la semaine de `day`. */
function mondayOf(day: Date): Date {
  return addDaysUtc(day, -((day.getUTCDay() + 6) % 7));
}

interface NoticeAlert {
  tenantId: string;
  leaseId: string;
  title: string;
  body: string;
  noticeId: string;
}

/**
 * Alerte du gestionnaire (module unique, qui ne lève jamais), rattachée au congé.
 * Vrai si au moins une notification est écrite : sinon la marque anti-doublon n'est pas
 * posée et le prochain passage réessaie.
 */
async function safeNotify(input: NoticeAlert): Promise<boolean> {
  const { noticeId, ...rest } = input;
  const result = await notifyLeaseManagers({
    ...rest,
    relatedEntity: { type: 'LeaseNotice', id: noticeId }
  });
  if (result.notified === 0) {
    logger.warn('Notification du gestionnaire non envoyée (congé)', {
      tenantId: input.tenantId,
      leaseId: input.leaseId,
      noticeId,
      recipients: result.recipients
    });
  }
  return result.notified > 0;
}

function isIgnorable(error: unknown): boolean {
  return (
    error instanceof AppError &&
    error.statusCode === 409 &&
    (error.code === 'LEASE_CLOSED' || error.code === 'NOTICE_STATE')
  );
}

/** Erreur « métier » qui attend une action humaine (tout AppError sous 500 non ignoré). */
function isBlocking(error: unknown): error is AppError {
  return error instanceof AppError && error.statusCode < 500;
}

interface BlockedNotice {
  id: string;
  leaseId: string;
  effectiveDate: Date | null;
  lease: { lease_number: string };
}

/** Rappel « bloqué » : une fois par congé et par semaine, marque posée seulement si l'envoi a réussi. */
async function remindBlocked(tenantId: string, notice: BlockedNotice, reason: string, monday: string): Promise<void> {
  const entityId = `${notice.id}::${monday}::blocked`;
  const marked = await alreadyMarkedEntityIds(tenantId, MARKER_KIND.leaseNoticeDeadline, MARKER_ENTITY_TYPE, [
    entityId
  ]);
  if (marked.has(entityId)) return;
  logger.warn('Congé non applicable automatiquement : action du gestionnaire nécessaire', {
    tenantId,
    noticeId: notice.id,
    reason
  });
  const sent = await safeNotify({
    tenantId,
    leaseId: notice.leaseId,

    title: t('Congé à traiter'),
    body: t(
      "Le congé du bail {{leaseNumber}} (date d'effet {{date}}) ne peut pas être appliqué automatiquement : une action du gestionnaire est nécessaire. Motif : {{reason}}",
      {
        leaseNumber: notice.lease.lease_number,
        date: notice.effectiveDate ? toIsoDay(notice.effectiveDate) : '',
        reason
      }
    ),
    noticeId: notice.id
  });
  if (sent) {
    await markNotified(tenantId, MARKER_KIND.leaseNoticeDeadline, MARKER_ENTITY_TYPE, entityId, {
      noticeId: notice.id,
      week: monday,
      type: 'blocked'
    });
  }
}

const DUE_WHERE = (tenantId: string, today: Date) => ({
  tenantId,
  status: LeaseNoticeStatus.NOTIFIED,
  isLate: false,
  kind: { in: TERMINATING_KINDS },
  effectiveDate: { not: null, lte: today }
});

const DUE_SELECT = {
  id: true,
  leaseId: true,
  effectiveDate: true,
  lease: { select: { lease_number: true } }
} as const;

export async function applyEffectiveNotices(
  input: ApplyEffectiveNoticesInput
): Promise<{ count: number; blocked: number }> {
  const { tenantId } = input;
  const today = startOfUtcDay(input.today);
  const monday = toIsoDay(mondayOf(today));
  let count = 0;
  let blocked = 0;

  // 1. Congés à rendre effectifs (H19), sur des baux actifs, suspendus ou échus.
  const due = await prisma.leaseNotice.findMany({
    where: {
      ...DUE_WHERE(tenantId, today),
      lease: {
        closed_at: null,
        status: { in: [RentalLeaseStatus.ACTIVE, RentalLeaseStatus.SUSPENDED, RentalLeaseStatus.ENDED] }
      }
    },
    select: DUE_SELECT,
    orderBy: { effectiveDate: 'asc' }
  });

  for (const notice of due) {
    try {
      await applyNoticeEffect({ tenantId, noticeId: notice.id, actorUserId: null, mode: 'AUTOMATIC', today });
    } catch (error) {
      if (isIgnorable(error)) continue;
      if (isBlocking(error)) {
        blocked += 1;
        await remindBlocked(tenantId, notice, error.message, monday);
        continue;
      }
      logger.error('Congé non rendu effectif', {
        tenantId,
        noticeId: notice.id,
        error: error instanceof Error ? error.message : String(error)
      });
      continue;
    }
    count += 1;
    await safeNotify({
      tenantId,
      leaseId: notice.leaseId,

      title: t('Congé rendu effectif'),
      body: t(
        'Le congé du bail {{leaseNumber}} est devenu effectif le {{date}} : le bail est résilié et le dossier de sortie est ouvert.',
        { leaseNumber: notice.lease.lease_number, date: notice.effectiveDate ? toIsoDay(notice.effectiveDate) : '' }
      ),
      noticeId: notice.id
    });
  }

  // 1 bis. Congés échus dont le bail est brouillon ou annulé : jamais appliqués, rappel au gestionnaire.
  const onBlockedLeases = await prisma.leaseNotice.findMany({
    where: {
      ...DUE_WHERE(tenantId, today),
      lease: { closed_at: null, status: { in: [RentalLeaseStatus.DRAFT, RentalLeaseStatus.CANCELED] } }
    },
    select: DUE_SELECT,
    orderBy: { effectiveDate: 'asc' }
  });
  for (const notice of onBlockedLeases) {
    blocked += 1;
    await remindBlocked(tenantId, notice, 'le bail est un brouillon ou il est annulé.', monday);
  }

  // 2. Rappels hebdomadaires : congé contesté ou tardif dont la date est atteinte, sans effet automatique.
  const candidates = await prisma.leaseNotice.findMany({
    where: {
      tenantId,
      kind: { in: TERMINATING_KINDS },
      lease: { closed_at: null },
      OR: [{ status: LeaseNoticeStatus.CONTESTED }, { status: LeaseNoticeStatus.NOTIFIED, isLate: true }]
    },
    select: {
      id: true,
      leaseId: true,
      status: true,
      effectiveDate: true,
      requestedEffectiveDate: true,
      lease: { select: { lease_number: true } }
    }
  });
  const reminders = candidates
    .map(notice => ({ notice, date: notice.effectiveDate ?? notice.requestedEffectiveDate }))
    .filter(({ date }) => date && startOfUtcDay(date).getTime() <= today.getTime());

  if (reminders.length > 0) {
    const markerId = (noticeId: string) => `${noticeId}::${monday}::reminder`;
    const marked = await alreadyMarkedEntityIds(
      tenantId,
      MARKER_KIND.leaseNoticeDeadline,
      MARKER_ENTITY_TYPE,
      reminders.map(({ notice }) => markerId(notice.id))
    );

    for (const { notice, date } of reminders) {
      const entityId = markerId(notice.id);
      if (marked.has(entityId)) continue;
      const values = { leaseNumber: notice.lease.lease_number, date: date ? toIsoDay(date) : '' };
      const body =
        notice.status === LeaseNoticeStatus.CONTESTED
          ? t(
              'Le congé du bail {{leaseNumber}} est contesté et sa date ({{date}}) est atteinte : aucun effet automatique, à traiter par le gestionnaire.',
              values
            )
          : t(
              'Le congé du bail {{leaseNumber}} est tardif et sa date ({{date}}) est atteinte : aucun effet automatique, à traiter par le gestionnaire.',
              values
            );
      const sent = await safeNotify({
        tenantId,
        leaseId: notice.leaseId,

        title: t('Congé à traiter'),
        body,
        noticeId: notice.id
      });
      if (sent) {
        await markNotified(tenantId, MARKER_KIND.leaseNoticeDeadline, MARKER_ENTITY_TYPE, entityId, {
          noticeId: notice.id,
          week: monday,
          type: 'reminder'
        });
      }
    }
  }

  return { count, blocked };
}
