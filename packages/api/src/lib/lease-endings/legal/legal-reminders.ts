/**
 * Passe quotidienne « rappels des échéances de contentieux » (spec 053, tâche quotidienne, contracts.md §6 et §9).
 *
 * Pour chaque dossier OPEN de l'agence, rappelle au gestionnaire (gestionnaire du
 * bail s'il est encore membre actif de l'agence, sinon administrateurs) :
 *  - une échéance d'étape (`dueDate`) dans les 3 jours ou dépassée ;
 *  - la fin d'un délai de grâce (étape `GRACE_PERIOD`, même fenêtre, libellé propre) ;
 *  - une audience PENDING dans les 3 jours (rappel `HEARING_REMINDER` du référentiel,
 *    idempotent par `reminderSentAt`).
 *
 * Notification affichée dans l'application (clé `LEGAL_CASE_DEADLINE_REMINDER`) ;
 * aucune donnée d'intervenant (coordonnées, notes) dans le message. Une étape n'est
 * rappelée qu'une fois par échéance (`NotificationMarker`, clé `<étape>::<date>`) : une
 * échéance déplacée redéclenche un rappel. Tolérante : l'échec d'un dossier est
 * journalisé et n'arrête pas les autres. `count` = rappels émis.
 */
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { t } from '../../../i18n';
import { notify } from '../../notifications/notify';
import { MARKER_KIND, alreadyMarkedEntityIds, markNotified } from '../../notification-markers';
import { hasPermission } from '../../../services/permission-service';
import { stepsOf } from '../procedure-reference';

export interface LegalRemindersInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

/** Fenêtre par défaut (jours) des rappels d'échéance et d'audience. */
export const LEGAL_REMINDER_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const NOTIFICATION_KEY = 'LEGAL_CASE_DEADLINE_REMINDER';

function dayString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Jours avant l'audience prévus par le référentiel du dossier (`HEARING_REMINDER`), sinon 3. */
function hearingReminderDays(procedureVersion: string, track: Parameters<typeof stepsOf>[1]): number {
  try {
    const days = stepsOf(procedureVersion, track).flatMap(step =>
      step.constraints.flatMap(c => (c.kind === 'HEARING_REMINDER' ? [c.daysBefore] : []))
    );
    return days.length > 0 ? Math.max(...days) : LEGAL_REMINDER_DAYS;
  } catch {
    return LEGAL_REMINDER_DAYS;
  }
}

const LITIGATION_VIEW = 'RENTAL_LITIGATION_VIEW';

interface RecipientCache {
  ids?: string[];
  /** Droit `RENTAL_LITIGATION_VIEW` par utilisateur (une seule lecture par passage). */
  allowed: Map<string, boolean>;
  fallbackIds?: string[];
}

async function canViewLitigation(userId: string, tenantId: string, cache: RecipientCache): Promise<boolean> {
  const known = cache.allowed.get(userId);
  if (known !== undefined) return known;
  const allowed = await hasPermission(userId, LITIGATION_VIEW, tenantId);
  cache.allowed.set(userId, allowed);
  return allowed;
}

/**
 * Destinataires d'un rappel : les candidats (créateur du bail, sinon administrateurs)
 * qui ont le droit `RENTAL_LITIGATION_VIEW` ; si aucun ne l'a, les autres membres actifs
 * de l'agence qui l'ont. Personne : liste vide (rien n'est envoyé, journalisé).
 */
async function resolveRecipients(
  tenantId: string,
  leaseCreatorId: string | null,
  cache: RecipientCache
): Promise<string[]> {
  const candidates = await resolveManagerIds(tenantId, leaseCreatorId, cache);
  const allowed: string[] = [];
  for (const id of candidates) if (await canViewLitigation(id, tenantId, cache)) allowed.push(id);
  if (allowed.length > 0) return allowed;

  if (!cache.fallbackIds) {
    const members = await prisma.user.findMany({
      where: { isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
      select: { id: true }
    });
    cache.fallbackIds = members.map(u => u.id);
  }
  for (const id of cache.fallbackIds) {
    if (candidates.includes(id)) continue;
    if (await canViewLitigation(id, tenantId, cache)) allowed.push(id);
  }
  if (allowed.length === 0) {
    logger.warn('remindLegalDeadlines: aucun destinataire avec le droit contentieux', { tenantId });
  }
  return allowed;
}

/** Gestionnaires candidats : créateur du bail s'il est membre actif, sinon administrateurs de l'agence. */
async function resolveManagerIds(
  tenantId: string,
  leaseCreatorId: string | null,
  adminCache: RecipientCache
): Promise<string[]> {
  if (leaseCreatorId) {
    const creator = await prisma.user.findMany({
      where: { id: leaseCreatorId, isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
      select: { id: true }
    });
    if (creator.length > 0) return creator.map(u => u.id);
  }
  if (!adminCache.ids) {
    const role = await prisma.role.findUnique({ where: { key: 'TENANT_ADMIN' }, select: { id: true } });
    if (!role) {
      adminCache.ids = [];
    } else {
      const links = await prisma.userRole.findMany({ where: { tenantId, roleId: role.id }, select: { userId: true } });
      const ids = [...new Set(links.map(link => link.userId))];
      const users = ids.length
        ? await prisma.user.findMany({
            where: { id: { in: ids }, isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
            select: { id: true }
          })
        : [];
      adminCache.ids = users.map(u => u.id);
    }
  }
  return adminCache.ids;
}

type ReminderKind = 'STEP_DUE' | 'GRACE_END' | 'HEARING';

interface ReminderTarget {
  tenantId: string;
  caseId: string;
  reference: string;
  leaseNumber: string;
  propertyTitle: string;
  recipients: string[];
  kind: ReminderKind;
  entityType: 'LegalCaseStep' | 'LegalCaseHearing';
  entityId: string;
  date: Date;
}

function messageFor(target: ReminderTarget): { title: string; body: string } {
  const params = {
    reference: target.reference,
    leaseNumber: target.leaseNumber,
    property: target.propertyTitle,
    date: dayString(target.date)
  };
  const title = t('Échéance du dossier contentieux {{reference}}', params);
  if (target.kind === 'HEARING') {
    return { title, body: t('Une audience est prévue le {{date}} (bail {{leaseNumber}}, {{property}}).', params) };
  }
  if (target.kind === 'GRACE_END') {
    return { title, body: t('Le délai de grâce se termine le {{date}} (bail {{leaseNumber}}, {{property}}).', params) };
  }
  return {
    title,
    body: t('Une étape du dossier arrive à échéance le {{date}} (bail {{leaseNumber}}, {{property}}).', params)
  };
}

/** Émet un rappel ; `true` si au moins une notification est écrite. */
async function sendReminder(target: ReminderTarget): Promise<boolean> {
  if (target.recipients.length === 0) return false;
  const { title, body } = messageFor(target);
  const result = await notify({
    tenantId: target.tenantId,
    recipients: target.recipients.map(userId => ({ userId })),
    key: NOTIFICATION_KEY,
    title,
    body,
    link: `/tenant/${target.tenantId}/rental/legal-cases/${target.caseId}`,
    relatedEntity: { type: 'LegalCase', id: target.caseId },
    metadata: {
      kind: target.kind,
      entityType: target.entityType,
      entityId: target.entityId,
      date: dayString(target.date)
    }
  });
  return result.notifications.length > 0;
}

export async function remindLegalDeadlines(input: LegalRemindersInput): Promise<{ count: number }> {
  const { tenantId, today } = input;
  const stepLimit = new Date(today.getTime() + LEGAL_REMINDER_DAYS * DAY_MS);
  const hearingHorizon = new Date(today.getTime() + (LEGAL_REMINDER_DAYS + 7 + 1) * DAY_MS);

  const cases = await prisma.legalCase.findMany({
    where: { tenantId, status: 'OPEN' },
    select: {
      id: true,
      reference: true,
      track: true,
      procedureVersion: true,
      lease: { select: { lease_number: true, created_by_user_id: true, property: { select: { title: true } } } },
      steps: {
        where: { tenantId, status: { in: ['TODO', 'IN_PROGRESS'] }, dueDate: { not: null, lte: stepLimit } },
        select: { id: true, code: true, dueDate: true }
      },
      hearings: {
        where: { tenantId, result: 'PENDING', reminderSentAt: null, scheduledAt: { gte: today, lt: hearingHorizon } },
        select: { id: true, scheduledAt: true }
      }
    }
  });

  let count = 0;
  const adminCache: RecipientCache = { allowed: new Map() };

  for (const legalCase of cases) {
    try {
      const recipients = await resolveRecipients(tenantId, legalCase.lease.created_by_user_id, adminCache);
      const base = {
        tenantId,
        caseId: legalCase.id,
        reference: legalCase.reference,
        leaseNumber: legalCase.lease.lease_number,
        propertyTitle: legalCase.lease.property.title,
        recipients
      };

      // (a) et (c) : échéances d'étapes, une fois par étape et par date d'échéance.
      const steps = legalCase.steps.filter((s): s is typeof s & { dueDate: Date } => s.dueDate !== null);
      const keyOf = (s: { id: string; dueDate: Date }) => `${s.id}::${dayString(s.dueDate)}`;
      const marked = await alreadyMarkedEntityIds(
        tenantId,
        MARKER_KIND.legalDeadline,
        'LegalCaseStep',
        steps.map(keyOf)
      );
      for (const step of steps) {
        const key = keyOf(step);
        if (marked.has(key)) continue;
        const delivered = await sendReminder({
          ...base,
          kind: step.code === 'GRACE_PERIOD' ? 'GRACE_END' : 'STEP_DUE',
          entityType: 'LegalCaseStep',
          entityId: step.id,
          date: step.dueDate
        });
        if (!delivered) continue;
        await markNotified(tenantId, MARKER_KIND.legalDeadline, 'LegalCaseStep', key, {
          caseId: legalCase.id,
          stepId: step.id,
          dueDate: dayString(step.dueDate)
        });
        count += 1;
      }

      // (b) audiences à J-n (n du référentiel, 3 par défaut) : `reminderSentAt` rend la passe idempotente.
      const daysBefore = hearingReminderDays(legalCase.procedureVersion, legalCase.track);
      const hearingLimit = today.getTime() + (daysBefore + 1) * DAY_MS;
      for (const hearing of legalCase.hearings) {
        if (hearing.scheduledAt.getTime() >= hearingLimit) continue;
        // La marque est posée APRÈS un envoi réussi : un échec d'envoi ne perd jamais le
        // rappel (il sera retenté au prochain passage). Le garde `reminderSentAt: null`
        // évite d'écraser une marque posée entre-temps. Choix assumé : deux passages
        // réellement concurrents peuvent doubler un rappel, plutôt que d'en perdre un.
        const delivered = await sendReminder({
          ...base,
          kind: 'HEARING',
          entityType: 'LegalCaseHearing',
          entityId: hearing.id,
          date: hearing.scheduledAt
        });
        if (!delivered) continue;
        await prisma.legalCaseHearing.updateMany({
          where: { id: hearing.id, tenantId, reminderSentAt: null },
          data: { reminderSentAt: new Date() }
        });
        count += 1;
      }
    } catch (error) {
      logger.warn('remindLegalDeadlines: dossier ignoré', {
        tenantId,
        legalCaseId: legalCase.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return { count };
}
