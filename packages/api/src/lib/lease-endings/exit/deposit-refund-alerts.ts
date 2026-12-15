/**
 * Passe quotidienne « délais de restitution du dépôt de garantie » (spec 053, critère 7,
 * contracts.md §6 et §9).
 *
 * Pour une agence et un jour donnés, alerte le gestionnaire du bail (résolveur unique
 * `manager-notify` : gestionnaire désigné, sinon créateur, sinon administrateurs) des sorties dont la date limite de restitution
 * (`depositRefundDeadline`) est à `depositRefundAlertDays` jours ou moins, ou
 * déjà dépassée, tant qu'un montant est détenu sur le dépôt de garantie.
 *
 * - Sorties candidates : OPEN ou COMPLETED (jamais CANCELED).
 * - Le dépôt est lu sans jamais être créé (`getDeposit` en crée un à la volée).
 *   Dépôt absent ou soldé : aucune alerte.
 * - Anti-doublon : marque `MARKER_KIND.depositRefundDue`, une par sortie et par
 *   échéance, posée APRÈS un envoi réussi. Une échéance déjà dépassée est donc
 *   alertée une seule fois.
 * - Canaux : application (notification `LEASE_DEPOSIT_REFUND_DUE`) et e-mail
 *   (gabarit de la clé, configuration d'envoi de l'agence respectée).
 * - Tolérance : un envoi en échec pour un destinataire ou une sortie en erreur
 *   est journalisé et n'arrête ni les autres destinataires ni la passe.
 */
import { LeaseExitStatus } from '@prisma/client';
import { EMAIL_NOTIFICATION_DEFAULT_TEMPLATES } from '../../../constants/email-notification-default-templates';
import { DEFAULT_LANGUAGE, isLanguage, runWithLanguage, t, type Language } from '../../../i18n';
import { emailService } from '../../../services/email-service';
import { getEmailNotificationConfig } from '../../../services/email-notification-config-service';
import { computeDepositBalance } from '../../../services/rental-deposit-service';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { env } from '../../../config/env';
import { alreadyMarkedEntityIds, markNotified, MARKER_KIND } from '../../notification-markers';
import { notify } from '../../notifications';
import { applyTemplate, escapeHtml } from '../../patrimoine/notification-channels';
import { resolveLeaseManagerRecipients, type LeaseManager } from '../manager-notify';
import { getLeaseEndingSettings } from '../settings';

export interface DepositRefundAlertsInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

const EVENT_KEY = 'LEASE_DEPOSIT_REFUND_DUE' as const;
const ENTITY_TYPE = 'LEASE_EXIT';
const DAY_MS = 24 * 60 * 60 * 1000;

interface Recipient {
  userId: string | null;
  email: string | null;
  name: string;
  language: Language;
}

interface AlertContext {
  tenantId: string;
  agencyName: string;
  config: { enabled: boolean; subjectOverride: string | null; bodyHtmlOverride: string | null };
  /** Repli quand aucun gestionnaire n'est résolu : e-mail de contact de l'agence, lu au premier besoin. */
  contactFallback: Recipient[] | null;
}

/** Jour UTC (AAAA-MM-JJ) d'une date. */
function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Identifiant de marque : une alerte par sortie et par échéance. */
function markerId(exitId: string, deadline: Date): string {
  return `${exitId}::${dayKey(deadline)}`;
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

/** Jours entiers entre `today` et l'échéance (négatif = dépassée). */
function daysUntil(deadline: Date, today: Date): number {
  return Math.round((startOfUtcDay(deadline) - startOfUtcDay(today)) / DAY_MS);
}

function toRecipient(user: LeaseManager): Recipient {
  return {
    userId: user.userId,
    email: user.email || null,
    name: user.fullName?.trim() || user.email || '',
    language: isLanguage(user.preferredLanguage) ? user.preferredLanguage : DEFAULT_LANGUAGE
  };
}

/**
 * E-mail de contact de l'agence, quand aucun compte n'est résolu (même repli que
 * `resolveAgencyAdminRecipients`, `lib/patrimoine/notifications.ts`).
 */
async function resolveContactFallback(ctx: AlertContext): Promise<Recipient[]> {
  if (ctx.contactFallback) return ctx.contactFallback;
  const tenant = await prisma.tenant.findUnique({
    where: { id: ctx.tenantId },
    select: { contactEmail: true, name: true }
  });
  ctx.contactFallback = tenant?.contactEmail
    ? [{ userId: null, email: tenant.contactEmail, name: tenant.name, language: DEFAULT_LANGUAGE }]
    : [];
  return ctx.contactFallback;
}

async function resolveRecipients(ctx: AlertContext, leaseId: string): Promise<Recipient[]> {
  const managers = await resolveLeaseManagerRecipients(ctx.tenantId, leaseId);
  return managers.length > 0 ? managers.map(toRecipient) : resolveContactFallback(ctx);
}

function leasePath(tenantId: string, leaseId: string): string {
  return `/tenant/${encodeURIComponent(tenantId)}/rental/leases/${encodeURIComponent(leaseId)}?onglet=exit`;
}

function formatAmount(amount: number, currency: string): string {
  return `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} ${currency}`.trim();
}

function formatDay(date: Date): string {
  return date.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

interface AlertFacts {
  exitId: string;
  leaseId: string;
  leaseNumber: string;
  propertyTitle: string;
  deadline: Date;
  daysLeft: number;
  balance: number;
  currency: string;
}

/** Texte de l'alerte dans l'application (français, traduit selon la langue du destinataire). */
function inAppText(facts: AlertFacts): { title: string; body: string } {
  const variables = {
    leaseNumber: facts.leaseNumber,
    propertyTitle: facts.propertyTitle,
    deadline: formatDay(facts.deadline),
    balance: formatAmount(facts.balance, facts.currency)
  };
  const title = t('Restitution du dépôt de garantie à échéance - {{leaseNumber}}', variables);
  let body: string;
  if (facts.daysLeft < 0) {
    body = t(
      'La date limite de restitution du dépôt de garantie du bail {{leaseNumber}} ({{propertyTitle}}) est dépassée ({{deadline}}). Solde du dépôt : {{balance}}.',
      variables
    );
  } else if (facts.daysLeft === 0) {
    body = t(
      "La date limite de restitution du dépôt de garantie du bail {{leaseNumber}} ({{propertyTitle}}) est aujourd'hui ({{deadline}}). Solde du dépôt : {{balance}}.",
      variables
    );
  } else {
    body = t(
      'La date limite de restitution du dépôt de garantie du bail {{leaseNumber}} ({{propertyTitle}}) approche : {{deadline}}, dans {{days}} jour(s). Solde du dépôt : {{balance}}.',
      { ...variables, days: String(facts.daysLeft) }
    );
  }
  return { title, body };
}

/** Phrase de l'e-mail selon les jours restants (négatif = dépassée), dans la langue courante. */
function deadlineSentence(daysLeft: number): string {
  if (daysLeft < 0)
    return t('La date limite de restitution est dépassée depuis {{days}} jour(s).', { days: -daysLeft });
  if (daysLeft === 0) return t("Sa date limite de restitution est aujourd'hui.");
  return t('Sa date limite de restitution approche : il reste {{days}} jour(s).', { days: daysLeft });
}

/** Alerte dans l'application ; vrai si la notification est partie. Ne lève pas. */
async function sendInApp(ctx: AlertContext, recipient: Recipient, facts: AlertFacts): Promise<boolean> {
  if (!recipient.userId) return false;
  try {
    const { title, body } = runWithLanguage(recipient.language, () => inAppText(facts));
    const result = await notify({
      tenantId: ctx.tenantId,
      recipients: [{ userId: recipient.userId }],
      key: EVENT_KEY,
      title,
      body,
      link: leasePath(ctx.tenantId, facts.leaseId),
      channels: ['IN_APP'],
      relatedEntity: { type: ENTITY_TYPE, id: facts.exitId },
      metadata: { leaseId: facts.leaseId, depositRefundDeadline: dayKey(facts.deadline) }
    });
    return result.notifications.some(n => n.status === 'SENT' || n.status === 'DELIVERED');
  } catch (error) {
    logger.warn('alertDepositRefundDeadlines: alerte applicative échouée', {
      tenantId: ctx.tenantId,
      exitId: facts.exitId,
      userId: recipient.userId,
      error: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

/** E-mail par le gabarit de la clé ; vrai si parti. Ne lève pas. */
async function sendEmail(ctx: AlertContext, recipient: Recipient, facts: AlertFacts): Promise<boolean> {
  if (!ctx.config.enabled || !recipient.email) return false;
  try {
    const defaults = EMAIL_NOTIFICATION_DEFAULT_TEMPLATES[EVENT_KEY];
    const base = env.FRONTEND_URL.replace(/\/+$/, '');
    const variables = {
      managerName: recipient.name,
      leaseNumber: facts.leaseNumber,
      deadlineSentence: runWithLanguage(recipient.language, () => deadlineSentence(facts.daysLeft)),
      // Conservée pour les gabarits personnalisés des agences ; la phrase du gabarit par défaut est ci-dessus.
      daysRemaining: String(Math.max(0, facts.daysLeft)),
      propertyTitle: facts.propertyTitle,
      depositRefundDeadline: formatDay(facts.deadline),
      depositBalance: formatAmount(facts.balance, facts.currency),
      leaseUrl: `${base}${leasePath(ctx.tenantId, facts.leaseId)}`,
      agencyName: ctx.agencyName
    };
    const bodyVariables = Object.fromEntries(Object.entries(variables).map(([key, value]) => [key, escapeHtml(value)]));
    const subjectVariables = { leaseNumber: facts.leaseNumber };
    const result = await emailService.sendEmail({
      to: recipient.email,
      subject: applyTemplate(ctx.config.subjectOverride || defaults.subject, subjectVariables),
      html: applyTemplate(ctx.config.bodyHtmlOverride || defaults.bodyHtml, bodyVariables),
      tenantId: ctx.tenantId,
      journal: {
        key: EVENT_KEY,
        body: t('Restitution du dépôt de garantie du bail {{leaseNumber}} à échéance le {{deadline}}', {
          leaseNumber: facts.leaseNumber,
          deadline: variables.depositRefundDeadline
        }),
        recipient: { email: recipient.email, label: recipient.name },
        relatedEntity: { type: ENTITY_TYPE, id: facts.exitId }
      }
    });
    return result?.sent !== false;
  } catch (error) {
    logger.warn('alertDepositRefundDeadlines: e-mail échoué pour un destinataire', {
      tenantId: ctx.tenantId,
      exitId: facts.exitId,
      error: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

export async function alertDepositRefundDeadlines({
  tenantId,
  today
}: DepositRefundAlertsInput): Promise<{ count: number }> {
  const { settings } = await getLeaseEndingSettings(tenantId);
  const limit = new Date(startOfUtcDay(today) + settings.depositRefundAlertDays * DAY_MS);

  const exits = await prisma.leaseExit.findMany({
    where: {
      tenantId,
      status: { in: [LeaseExitStatus.OPEN, LeaseExitStatus.COMPLETED] },
      depositRefundDeadline: { not: null, lte: limit }
    },
    select: { id: true, leaseId: true, depositRefundDeadline: true },
    orderBy: [{ depositRefundDeadline: 'asc' }, { id: 'asc' }]
  });
  const candidates = exits.flatMap(exit =>
    exit.depositRefundDeadline ? [{ ...exit, deadline: exit.depositRefundDeadline }] : []
  );
  if (candidates.length === 0) return { count: 0 };

  const alreadySent = await alreadyMarkedEntityIds(
    tenantId,
    MARKER_KIND.depositRefundDue,
    ENTITY_TYPE,
    candidates.map(exit => markerId(exit.id, exit.deadline))
  );
  const pending = candidates.filter(exit => !alreadySent.has(markerId(exit.id, exit.deadline)));
  if (pending.length === 0) return { count: 0 };

  const [config, tenant] = await Promise.all([
    getEmailNotificationConfig(tenantId, EVENT_KEY),
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } })
  ]);
  const ctx: AlertContext = {
    tenantId,
    agencyName: tenant?.name ?? '',
    config,
    contactFallback: null
  };

  let count = 0;
  for (const exit of pending) {
    try {
      const lease = await prisma.rentalLease.findFirst({
        where: { id: exit.leaseId, tenant_id: tenantId },
        select: { id: true, lease_number: true, property: { select: { title: true } } }
      });
      if (!lease) continue;
      // Lecture seule : `getDeposit` créerait un dépôt absent.
      const deposit = await prisma.rentalSecurityDeposit.findFirst({
        where: { tenant_id: tenantId, lease_id: exit.leaseId }
      });
      if (!deposit) continue;
      const balance = computeDepositBalance(deposit);
      if (!(balance > 0)) continue;

      const facts: AlertFacts = {
        exitId: exit.id,
        leaseId: exit.leaseId,
        leaseNumber: lease.lease_number,
        propertyTitle: lease.property?.title ?? '',
        deadline: exit.deadline,
        daysLeft: daysUntil(exit.deadline, today),
        balance,
        currency: deposit.currency
      };
      const recipients = await resolveRecipients(ctx, exit.leaseId);
      if (recipients.length === 0) {
        logger.warn('alertDepositRefundDeadlines: aucun destinataire', { tenantId, exitId: exit.id });
        continue;
      }

      let delivered = 0;
      for (const recipient of recipients) {
        const inApp = await sendInApp(ctx, recipient, facts);
        const email = await sendEmail(ctx, recipient, facts);
        if (inApp || email) delivered += 1;
      }
      if (delivered === 0) continue;

      count += 1;
      await markNotified(tenantId, MARKER_KIND.depositRefundDue, ENTITY_TYPE, markerId(exit.id, exit.deadline), {
        exitId: exit.id,
        leaseId: exit.leaseId,
        depositRefundDeadline: dayKey(exit.deadline),
        recipients: delivered
      });
    } catch (error) {
      logger.error('alertDepositRefundDeadlines: sortie en erreur', {
        tenantId,
        exitId: exit.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  logger.info('alertDepositRefundDeadlines terminée', { tenantId, matched: pending.length, alerted: count });
  return { count };
}
