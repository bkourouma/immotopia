/**
 * Passe quotidienne « alertes de fin de bail » (spec 053, tâche quotidienne,
 * contracts.md §6 et §9). Appelée par `jobs/lease-endings-job.ts`, une agence à la
 * fois, dans son contexte tenant.
 *
 * Règles :
 *  - H13, paliers : le palier courant d'un bail est la plus petite valeur de
 *    `alertDaysBefore` supérieure ou égale aux jours restants ; il part UNE fois par
 *    palier, par terme (`end_date`) et par destinataire (MANAGER, OWNER, TENANT).
 *    Un bail reconduit change de terme : nouvelles marques ;
 *  - gestionnaire : toujours (notification interne) ; propriétaire : si
 *    `alertOwner` ; locataire (H12) : si `alertTenant`, avec ses consentements. Sans
 *    consentement ni canal actif, rien ne part ET aucune marque n'est posée ;
 *  - bail échu (OVERDUE ou HOLDING_OVER) : rappel hebdomadaire au gestionnaire, par
 *    semaine ISO et par terme (`weeklyOverdueAlert`) ;
 *  - date limite de congé : alerte du gestionnaire (notification interne + e-mail) à
 *    `noticeDeadlineAlertDays` jours ou moins, une fois par terme ; 0 = le jour même ;
 *  - une erreur sur un bail est journalisée et ne bloque pas les autres.
 *
 * Retour : nombre d'envois effectifs (notifications écrites et messages partis).
 */
import { RentalLeaseStatus, type Prisma } from '@prisma/client';
import { env } from '../../../config/env';
import { logger } from '../../../utils/logger';
import { MARKER_KIND, alreadyMarkedEntityIds, markNotified, type MarkerKind } from '../../notification-markers';
import {
  LEASE_ALERT_TARGETS,
  deliverableRecipients,
  resolveDocumentOwnerRecipients,
  type ExpiringDocumentRecipient
} from '../../patrimoine/notifications';
import {
  anyChannelEnabled,
  deliverOnBestChannel,
  loadChannelConfigs,
  planChannels,
  type ChannelConfigs,
  type ChannelTargets
} from '../../patrimoine/notification-channels';
import { loadLeaseEndingCandidates, type LeaseEndingCandidate } from '../lease-facts';
import { leaseDetailLink, notifyLeaseManagers, resolveLeaseManagerRecipients } from '../manager-notify';
import { getLeaseEndingSettings, type LeaseEndingSettingsValues } from '../settings';
import { addDaysUtc, diffDaysUtc, startOfUtcDay, toIsoDay } from '../term-dates';
import { t } from '../../../i18n';
import {
  agencyNameOf,
  loadManagerEmailRecipients,
  loadPropertyOwnerUserIds,
  loadRenterContacts,
  sendManagerEmail,
  type TenantContactRecipient
} from './alert-recipients';
import {
  currentThreshold,
  formatDay,
  isOverdueSituation,
  isoWeekKey,
  leaseLabelOf,
  managerNextStep,
  ownerNextStep,
  tenantNextStep,
  type AlertRecipientKind
} from './alert-texts';

export { isTenantHandledByLeaseEndingsJob } from './handled-by-job';

export interface LeaseEndingAlertsInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

const ENTITY_TYPE = 'RentalLease';

/** Clés de notification externes (contracts.md §6). */
const TENANT_ALERT_TARGETS: ChannelTargets = { email: 'LEASE_ENDING_TENANT_NOTICE', whatsapp: 'LEASE_ENDING_SOON' };

/** Actions attendues pour lesquelles la date limite de congé reste d'actualité. */
const NOTICE_DEADLINE_ACTIONS = new Set(['NOTIFY_NOTICE_BEFORE', 'DECIDE_RENEW_OR_NOTICE', 'QUALIFY_RENEWAL']);

interface LeasePlan {
  candidate: LeaseEndingCandidate;
  /** Jour du terme AAAA-MM-JJ. */
  term: string;
  threshold: number | null;
  daysRemaining: number | null;
  overdueWeekId: string | null;
  noticeDaysLeft: number | null;
  thresholdIds: Record<AlertRecipientKind, string> | null;
  noticeId: string | null;
}

/** Fenêtre de lecture des baux : paliers, baux échus et date limite de congé (qui précède le terme de plusieurs mois). */
function buildLeaseWhere(settings: LeaseEndingSettingsValues, today: Date): Prisma.RentalLeaseWhereInput {
  const maxAlertDays = Math.max(...settings.alertDaysBefore);
  const maxNoticeMonths = Math.max(
    ...Object.values(settings.noticeMonths).flatMap(pair => [pair.landlord, pair.tenant])
  );
  const horizonDays = Math.max(maxAlertDays, 31 * (maxNoticeMonths + 1) + settings.noticeDeadlineAlertDays);
  return {
    closed_at: null,
    AND: [
      {
        OR: [
          { status: { in: [RentalLeaseStatus.ACTIVE, RentalLeaseStatus.SUSPENDED] } },
          { status: RentalLeaseStatus.ENDED, keys_returned_at: null }
        ]
      },
      // Un préavis propre au bail plus long que les réglages de l'agence est lu quelle que soit la fin.
      {
        OR: [
          { end_date: { not: null, lte: addDaysUtc(today, horizonDays) } },
          { end_date: { not: null }, landlord_notice_months: { gt: maxNoticeMonths } }
        ]
      }
    ]
  };
}

function planLease(
  candidate: LeaseEndingCandidate,
  settings: LeaseEndingSettingsValues,
  today: Date
): LeasePlan | null {
  if (!candidate.endDate) return null;
  const term = toIsoDay(candidate.endDate);
  const activeLike = candidate.status === 'ACTIVE' || candidate.status === 'SUSPENDED';
  const daysRemaining = candidate.termDates.daysRemaining;
  const id = (suffix: string) => `${candidate.leaseId}::${term}::${suffix}`;

  // Un dossier de contentieux ouvert porte sa propre échéance : pas d'alerte de terme.
  const quiet = candidate.situation === 'IN_LITIGATION' || candidate.situation === 'CLOSED';

  const threshold =
    activeLike && !quiet && daysRemaining !== null ? currentThreshold(settings.alertDaysBefore, daysRemaining) : null;

  const overdueWeekId = settings.weeklyOverdueAlert && isOverdueSituation(candidate) ? id(isoWeekKey(today)) : null;

  let noticeDaysLeft: number | null = null;
  const noticeDeadline = candidate.termDates.noticeDeadline;
  if (
    activeLike &&
    noticeDeadline &&
    !candidate.facts.hasPendingNotice &&
    NOTICE_DEADLINE_ACTIONS.has(candidate.expectedAction.code)
  ) {
    const left = diffDaysUtc(noticeDeadline, today);
    if (left >= 0 && left <= settings.noticeDeadlineAlertDays) noticeDaysLeft = left;
  }

  const plan: LeasePlan = {
    candidate,
    term,
    threshold,
    daysRemaining,
    overdueWeekId,
    noticeDaysLeft,
    thresholdIds:
      threshold === null
        ? null
        : {
            MANAGER: id(`${threshold}::MANAGER`),
            OWNER: id(`${threshold}::OWNER`),
            TENANT: id(`${threshold}::TENANT`)
          },
    noticeId: noticeDaysLeft === null ? null : id('NOTICE')
  };
  return plan.threshold === null && !plan.overdueWeekId && plan.noticeId === null ? null : plan;
}

interface RunContext {
  tenantId: string;
  settings: LeaseEndingSettingsValues;
  agencyName: string;
  marked: Record<'threshold' | 'overdue' | 'notice', Set<string>>;
  renterContacts: Map<string, TenantContactRecipient>;
  propertyOwnerUserIds: Map<string, string | null>;
  ownerRecipientsCache: Map<string, ExpiringDocumentRecipient[]>;
  ownerConfigs?: ChannelConfigs;
  tenantConfigs?: ChannelConfigs;
}

async function mark(
  ctx: RunContext,
  kind: MarkerKind,
  entityId: string,
  payload: Record<string, unknown>
): Promise<void> {
  await markNotified(ctx.tenantId, kind, ENTITY_TYPE, entityId, payload);
}

/** Palier : alerte interne du gestionnaire. */
async function alertManagers(ctx: RunContext, plan: LeasePlan): Promise<number> {
  const { candidate: c } = plan;
  const days = plan.daysRemaining ?? 0;
  const result = await notifyLeaseManagers({
    tenantId: ctx.tenantId,
    leaseId: c.leaseId,
    title:
      days === 0
        ? t('Bail {{leaseNumber}} : échéance aujourd’hui', { leaseNumber: c.leaseNumber })
        : t('Bail {{leaseNumber}} : échéance dans {{days}} jour(s)', { leaseNumber: c.leaseNumber, days }),
    body: t('Bien : {{property}}. Locataire : {{tenant}}. {{step}}', {
      property: c.property.title,
      tenant: c.renter.name,
      step: managerNextStep(c)
    }),
    metadata: { threshold: plan.threshold, endDate: plan.term }
  });
  if (result.notified > 0) {
    await mark(ctx, MARKER_KIND.leaseEndingThreshold, plan.thresholdIds!.MANAGER, {
      leaseId: c.leaseId,
      endDate: plan.term,
      threshold: plan.threshold,
      recipient: 'MANAGER'
    });
  }
  return result.notified;
}

/** Palier : e-mail ou WhatsApp au propriétaire, avec le consentement de son contact CRM. */
async function alertOwner(ctx: RunContext, plan: LeasePlan): Promise<number> {
  const { candidate: c } = plan;
  ctx.ownerConfigs ??= await loadChannelConfigs(ctx.tenantId, LEASE_ALERT_TARGETS);
  const configs = ctx.ownerConfigs;
  if (!anyChannelEnabled(configs, LEASE_ALERT_TARGETS)) return 0;

  const cacheKey = `${c.property.id}::${c.owner?.clientId ?? ''}`;
  let recipients = ctx.ownerRecipientsCache.get(cacheKey);
  if (!recipients) {
    recipients = await resolveDocumentOwnerRecipients(
      ctx.tenantId,
      { id: c.property.id, ownerUserId: ctx.propertyOwnerUserIds.get(c.property.id) ?? null },
      c.owner?.clientId ? [c.owner.clientId] : []
    );
    ctx.ownerRecipientsCache.set(cacheKey, recipients);
  }
  const deliverable = deliverableRecipients(recipients, configs, LEASE_ALERT_TARGETS);
  if (deliverable.length === 0) return 0;

  const nextStep = ownerNextStep(c);
  let delivered = 0;
  for (const recipient of deliverable) {
    const delivery = await deliverOnBestChannel({
      tenantId: ctx.tenantId,
      recipient,
      configs,
      targets: LEASE_ALERT_TARGETS,
      variables: {
        ownerName: recipient.name,
        contactName: recipient.name,
        leaseLabel: leaseLabelOf(c),
        leaseEndDate: formatDay(c.endDate),
        agencyName: ctx.agencyName,
        tenantName: c.renter.name,
        propertyTitle: c.property.title,
        nextStep
      },
      journal: { relatedEntity: { type: ENTITY_TYPE, id: c.leaseId } }
    });
    if (delivery.sent) delivered += 1;
    else logger.warn('Lease endings: alerte propriétaire non envoyée', { leaseId: c.leaseId, reason: delivery.reason });
  }
  if (delivered > 0) {
    await mark(ctx, MARKER_KIND.leaseEndingThreshold, plan.thresholdIds!.OWNER, {
      leaseId: c.leaseId,
      endDate: plan.term,
      threshold: plan.threshold,
      recipient: 'OWNER'
    });
  }
  return delivered;
}

/** Palier : avis d'échéance au locataire (H12), seulement avec un consentement et un canal actif. */
async function alertTenant(ctx: RunContext, plan: LeasePlan): Promise<number> {
  const { candidate: c } = plan;
  const recipient = ctx.renterContacts.get(c.renter.clientId);
  if (!recipient) return 0;
  ctx.tenantConfigs ??= await loadChannelConfigs(ctx.tenantId, TENANT_ALERT_TARGETS);
  const configs = ctx.tenantConfigs;
  if (planChannels(recipient, configs, TENANT_ALERT_TARGETS).channels.length === 0) return 0;

  const delivery = await deliverOnBestChannel({
    tenantId: ctx.tenantId,
    recipient,
    configs,
    targets: TENANT_ALERT_TARGETS,
    variables: {
      tenantName: c.renter.name || recipient.name,
      leaseLabel: leaseLabelOf(c),
      propertyTitle: c.property.title,
      endDate: formatDay(c.endDate),
      nextStep: tenantNextStep(c),
      agencyName: ctx.agencyName
    },
    journal: { relatedEntity: { type: ENTITY_TYPE, id: c.leaseId } }
  });
  if (!delivery.sent) {
    logger.warn('Lease endings: avis au locataire non envoyé', { leaseId: c.leaseId, reason: delivery.reason });
    return 0;
  }
  await mark(ctx, MARKER_KIND.leaseEndingThreshold, plan.thresholdIds!.TENANT, {
    leaseId: c.leaseId,
    endDate: plan.term,
    threshold: plan.threshold,
    recipient: 'TENANT',
    channel: delivery.channel
  });
  return 1;
}

/** Bail échu : rappel hebdomadaire au gestionnaire. */
async function alertOverdueWeekly(ctx: RunContext, plan: LeasePlan, today: Date): Promise<number> {
  const { candidate: c } = plan;
  const daysLate = c.endDate ? Math.max(0, diffDaysUtc(today, c.endDate)) : 0;
  const result = await notifyLeaseManagers({
    tenantId: ctx.tenantId,
    leaseId: c.leaseId,
    title: t('Bail {{leaseNumber}} échu', { leaseNumber: c.leaseNumber }),
    body: t(
      'Terme dépassé depuis {{days}} jour(s) (le {{date}}). Bien : {{property}}. Locataire : {{tenant}}. À régulariser.',
      {
        days: daysLate,
        date: formatDay(c.endDate),
        property: c.property.title,
        tenant: c.renter.name
      }
    ),
    metadata: { endDate: plan.term, weekly: true }
  });
  if (result.notified > 0) {
    await mark(ctx, MARKER_KIND.leaseEndingOverdueWeekly, plan.overdueWeekId!, {
      leaseId: c.leaseId,
      endDate: plan.term
    });
  }
  return result.notified;
}

/** Date limite de congé proche : notification interne ET e-mail au gestionnaire. */
async function alertNoticeDeadline(ctx: RunContext, plan: LeasePlan): Promise<number> {
  const { candidate: c } = plan;
  const daysLeft = plan.noticeDaysLeft ?? 0;
  const deadline = formatDay(c.termDates.noticeDeadline);
  const inApp = await notifyLeaseManagers({
    tenantId: ctx.tenantId,
    leaseId: c.leaseId,
    title: t('Date limite de congé : bail {{leaseNumber}}', { leaseNumber: c.leaseNumber }),
    body: t(
      'Il reste {{days}} jour(s) avant la date limite de congé ({{date}}). Bien : {{property}}. Fin du bail : {{endDate}}.',
      {
        days: daysLeft,
        date: deadline,
        property: c.property.title,
        endDate: formatDay(c.endDate)
      }
    ),
    metadata: { noticeDeadline: toIsoDay(c.termDates.noticeDeadline!), endDate: plan.term }
  });

  let emails = 0;
  try {
    const managers = await resolveLeaseManagerRecipients(ctx.tenantId, c.leaseId);
    const recipients = await loadManagerEmailRecipients(
      ctx.tenantId,
      managers.map(manager => manager.userId)
    );
    for (const recipient of recipients) {
      const sent = await sendManagerEmail({
        tenantId: ctx.tenantId,
        key: 'LEASE_NOTICE_DEADLINE_ALERT',
        recipient,
        relatedEntity: { type: ENTITY_TYPE, id: c.leaseId },
        variablesFor: () => ({
          managerName: recipient.name,
          leaseNumber: c.leaseNumber,
          daysRemaining: String(daysLeft),
          propertyTitle: c.property.title,
          noticeDeadline: deadline,
          endDate: formatDay(c.endDate),
          leaseUrl: `${env.FRONTEND_URL.replace(/\/+$/, '')}${leaseDetailLink(ctx.tenantId, c.leaseId)}`,
          agencyName: ctx.agencyName
        })
      });
      if (sent) emails += 1;
    }
  } catch (error) {
    logger.warn('Lease endings: e-mail de date limite de congé non envoyé', {
      leaseId: c.leaseId,
      error: error instanceof Error ? error.message : String(error)
    });
  }

  const total = inApp.notified + emails;
  if (total > 0) {
    await mark(ctx, MARKER_KIND.leaseNoticeDeadline, plan.noticeId!, { leaseId: c.leaseId, endDate: plan.term });
  }
  return total;
}

async function processPlan(ctx: RunContext, plan: LeasePlan, today: Date): Promise<number> {
  let count = 0;
  const ids = plan.thresholdIds;
  if (ids) {
    if (!ctx.marked.threshold.has(ids.MANAGER)) count += await alertManagers(ctx, plan);
    if (ctx.settings.alertOwner && !ctx.marked.threshold.has(ids.OWNER)) count += await alertOwner(ctx, plan);
    if (ctx.settings.alertTenant && !ctx.marked.threshold.has(ids.TENANT)) count += await alertTenant(ctx, plan);
  }
  if (plan.overdueWeekId && !ctx.marked.overdue.has(plan.overdueWeekId)) {
    count += await alertOverdueWeekly(ctx, plan, today);
  }
  if (plan.noticeId && !ctx.marked.notice.has(plan.noticeId)) count += await alertNoticeDeadline(ctx, plan);
  return count;
}

export async function sendLeaseEndingAlerts(input: LeaseEndingAlertsInput): Promise<{ count: number }> {
  const { tenantId } = input;
  const today = startOfUtcDay(input.today);
  const { settings } = await getLeaseEndingSettings(tenantId);

  const { candidates } = await loadLeaseEndingCandidates(tenantId, {
    today,
    settings,
    leaseWhere: buildLeaseWhere(settings, today)
  });

  const plans = candidates
    .map(candidate => planLease(candidate, settings, today))
    .filter((plan): plan is LeasePlan => plan !== null);
  if (plans.length === 0) return { count: 0 };

  const thresholdIds = plans.flatMap(plan => (plan.thresholdIds ? Object.values(plan.thresholdIds) : []));
  const overdueIds = plans.flatMap(plan => (plan.overdueWeekId ? [plan.overdueWeekId] : []));
  const noticeIds = plans.flatMap(plan => (plan.noticeId ? [plan.noticeId] : []));
  const [markedThreshold, markedOverdue, markedNotice] = await Promise.all([
    alreadyMarkedEntityIds(tenantId, MARKER_KIND.leaseEndingThreshold, ENTITY_TYPE, thresholdIds),
    alreadyMarkedEntityIds(tenantId, MARKER_KIND.leaseEndingOverdueWeekly, ENTITY_TYPE, overdueIds),
    alreadyMarkedEntityIds(tenantId, MARKER_KIND.leaseNoticeDeadline, ENTITY_TYPE, noticeIds)
  ]);

  const withThreshold = plans.filter(plan => plan.thresholdIds);
  const [agencyName, renterContacts, propertyOwnerUserIds] = await Promise.all([
    agencyNameOf(tenantId),
    settings.alertTenant
      ? loadRenterContacts(
          tenantId,
          withThreshold.map(plan => plan.candidate.renter.clientId)
        )
      : Promise.resolve(new Map<string, TenantContactRecipient>()),
    settings.alertOwner
      ? loadPropertyOwnerUserIds(
          tenantId,
          withThreshold.map(plan => plan.candidate.property.id)
        )
      : Promise.resolve(new Map<string, string | null>())
  ]);

  const ctx: RunContext = {
    tenantId,
    settings,
    agencyName,
    marked: { threshold: markedThreshold, overdue: markedOverdue, notice: markedNotice },
    renterContacts,
    propertyOwnerUserIds,
    ownerRecipientsCache: new Map()
  };

  let count = 0;
  for (const plan of plans) {
    try {
      count += await processPlan(ctx, plan, today);
    } catch (error) {
      logger.error('Lease endings: alertes en échec pour un bail', {
        tenantId,
        leaseId: plan.candidate.leaseId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  logger.info('Lease endings: alertes envoyées', { tenantId, leases: plans.length, count });
  return { count };
}
