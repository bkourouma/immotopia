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
 * Notification affichée dans l'application et e-mail (clé `LEGAL_CASE_DEADLINE_REMINDER`,
 * configuration d'envoi de l'agence respectée ; un e-mail en échec n'empêche ni l'alerte ni la
 * marque) ; aucune donnée d'intervenant (coordonnées, notes) dans les messages. Une étape n'est
 * rappelée qu'une fois par échéance (`NotificationMarker`, clé `<étape>::<date>`) : une
 * échéance déplacée redéclenche un rappel. Tolérante : l'échec d'un dossier est
 * journalisé et n'arrête pas les autres. `count` = rappels émis.
 */
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { DEFAULT_LANGUAGE, isLanguage, runWithLanguage, t } from '../../../i18n';
import { env } from '../../../config/env';
import { emailService } from '../../../services/email-service';
import { getEmailNotificationConfig } from '../../../services/email-notification-config-service';
import { EMAIL_NOTIFICATION_DEFAULT_TEMPLATES } from '../../../constants/email-notification-default-templates';
import { applyTemplate, escapeHtml } from '../../patrimoine/notification-channels';
import { notify } from '../../notifications/notify';
import { MARKER_KIND, alreadyMarkedEntityIds, markNotified } from '../../notification-markers';
import {
  createRecipientCache,
  resolveManagersWithPermission,
  type ManagerRecipient,
  type RecipientCache
} from '../recipients';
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

/**
 * Destinataires d'un rappel : le créateur du bail (sinon les administrateurs) s'ils ont le
 * droit `RENTAL_LITIGATION_VIEW` ; si aucun ne l'a, les autres membres actifs de l'agence
 * qui l'ont. Personne : liste vide (rien n'est envoyé, journalisé).
 */
function resolveRecipients(
  tenantId: string,
  leaseCreatorId: string | null,
  cache: RecipientCache
): Promise<ManagerRecipient[]> {
  return resolveManagersWithPermission({
    tenantId,
    permission: LITIGATION_VIEW,
    preferredUserId: leaseCreatorId,
    cache,
    allowAnyMemberFallback: true,
    warnWhenEmpty: 'remindLegalDeadlines: aucun destinataire avec le droit contentieux'
  });
}

type ReminderKind = 'STEP_DUE' | 'GRACE_END' | 'HEARING';

interface ReminderTarget {
  tenantId: string;
  caseId: string;
  reference: string;
  leaseNumber: string;
  propertyTitle: string;
  recipients: ManagerRecipient[];
  kind: ReminderKind;
  entityType: 'LegalCaseStep' | 'LegalCaseHearing';
  entityId: string;
  date: Date;
  /** Début de journée UTC du passage (calcul des jours restants). */
  today: Date;
  /** Configuration e-mail de l'agence, lue une seule fois par passage. */
  email: EmailContext;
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

/** Contexte e-mail d'un passage : configuration d'envoi et nom de l'agence (lus au premier besoin). */
interface EmailContext {
  load(): Promise<{
    enabled: boolean;
    subjectOverride: string | null;
    bodyHtmlOverride: string | null;
    agencyName: string;
  } | null>;
}

function createEmailContext(tenantId: string): EmailContext {
  let loaded: ReturnType<EmailContext['load']> | null = null;
  return {
    load() {
      loaded ??= (async () => {
        try {
          const [config, tenant] = await Promise.all([
            getEmailNotificationConfig(tenantId, NOTIFICATION_KEY),
            prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } })
          ]);
          return { ...config, agencyName: tenant?.name ?? '' };
        } catch (error) {
          logger.warn('remindLegalDeadlines: configuration e-mail illisible, aucun e-mail', {
            tenantId,
            error: error instanceof Error ? error.message : String(error)
          });
          return null;
        }
      })();
      return loaded;
    }
  };
}

/** Nature de l'échéance, seule donnée « métier » du rappel avec la date (aucune donnée d'intervenant). */
function deadlineLabelFor(kind: ReminderKind): string {
  if (kind === 'HEARING') return t('Audience');
  if (kind === 'GRACE_END') return t('Fin du délai de grâce');
  return t("Échéance d'une étape de la procédure");
}

/** Phrase d'introduction de l'e-mail selon le nombre de jours restants (négatif = dépassée). */
function deadlineSentence(daysLeft: number): string {
  if (daysLeft < 0) return t('Cette échéance est dépassée depuis {{days}} jour(s).', { days: -daysLeft });
  if (daysLeft === 0) return t("Cette échéance est aujourd'hui.");
  return t('Cette échéance est dans {{days}} jour(s).', { days: daysLeft });
}

function daysUntil(date: Date, today: Date): number {
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return Math.round((day(date) - day(today)) / DAY_MS);
}

/** E-mail de rappel à un destinataire ; vrai s'il est parti. Ne lève jamais. */
async function sendReminderEmail(target: ReminderTarget, recipient: ManagerRecipient, link: string): Promise<boolean> {
  if (!recipient.email) return false;
  try {
    const config = await target.email.load();
    if (!config?.enabled) return false;
    const defaults = EMAIL_NOTIFICATION_DEFAULT_TEMPLATES[NOTIFICATION_KEY];
    const language = isLanguage(recipient.preferredLanguage) ? recipient.preferredLanguage : DEFAULT_LANGUAGE;
    const daysLeft = daysUntil(target.date, target.today);
    const name = recipient.fullName?.trim() || recipient.email;
    const { variables, journalBody } = runWithLanguage(language, () => {
      const deadlineLabel = deadlineLabelFor(target.kind);
      return {
        variables: {
          managerName: name,
          leaseNumber: target.leaseNumber,
          propertyTitle: target.propertyTitle,
          deadlineLabel,
          deadlineSentence: deadlineSentence(daysLeft),
          // Conservée pour les gabarits personnalisés des agences.
          daysRemaining: String(Math.max(0, daysLeft)),
          deadlineDate: dayString(target.date),
          caseUrl: `${env.FRONTEND_URL.replace(/\/+$/, '')}${link}`,
          agencyName: config.agencyName
        },
        journalBody: t('Échéance du dossier contentieux du bail {{leaseNumber}} le {{date}}', {
          leaseNumber: target.leaseNumber,
          date: dayString(target.date)
        })
      };
    });
    const bodyVariables = Object.fromEntries(Object.entries(variables).map(([k, v]) => [k, escapeHtml(v)]));
    const result = await emailService.sendEmail({
      to: recipient.email,
      subject: applyTemplate(config.subjectOverride || defaults.subject, { leaseNumber: target.leaseNumber }),
      html: applyTemplate(config.bodyHtmlOverride || defaults.bodyHtml, bodyVariables),
      tenantId: target.tenantId,
      journal: {
        key: NOTIFICATION_KEY,
        body: journalBody,
        recipient: { email: recipient.email, label: name },
        relatedEntity: { type: 'LegalCase', id: target.caseId }
      }
    });
    return result?.sent !== false;
  } catch (error) {
    logger.warn('remindLegalDeadlines: e-mail de rappel échoué', {
      tenantId: target.tenantId,
      legalCaseId: target.caseId,
      error: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

/** Émet un rappel (application puis e-mail) ; `true` si au moins un canal est parti. */
async function sendReminder(target: ReminderTarget): Promise<boolean> {
  if (target.recipients.length === 0) return false;
  const { title, body } = messageFor(target);
  const link = `/tenant/${target.tenantId}/rental/legal-cases/${target.caseId}`;
  const result = await notify({
    tenantId: target.tenantId,
    recipients: target.recipients.map(user => ({ userId: user.id })),
    key: NOTIFICATION_KEY,
    title,
    body,
    link,
    relatedEntity: { type: 'LegalCase', id: target.caseId },
    metadata: {
      kind: target.kind,
      entityType: target.entityType,
      entityId: target.entityId,
      date: dayString(target.date)
    }
  });
  let emailed = false;
  for (const recipient of target.recipients) {
    if (await sendReminderEmail(target, recipient, link)) emailed = true;
  }
  return result.notifications.length > 0 || emailed;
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
  const recipientCache = createRecipientCache();
  const email = createEmailContext(tenantId);

  for (const legalCase of cases) {
    try {
      const recipients = await resolveRecipients(tenantId, legalCase.lease.created_by_user_id, recipientCache);
      const base = {
        tenantId,
        caseId: legalCase.id,
        reference: legalCase.reference,
        leaseNumber: legalCase.lease.lease_number,
        propertyTitle: legalCase.lease.property.title,
        recipients,
        today,
        email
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
