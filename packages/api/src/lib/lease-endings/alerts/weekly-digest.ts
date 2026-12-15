/**
 * Passe quotidienne « synthèse hebdomadaire » (spec 053, contracts.md §6 et §9).
 *
 * Un seul e-mail `LEASE_ENDING_WEEKLY_DIGEST` par gestionnaire et par semaine ISO,
 * le jour réglé par l'agence (`weeklyDigestWeekday`, lundi = 1 … dimanche = 7, jours
 * UTC). Il liste les baux échus ou arrivant à échéance dans les 90 jours qui
 * attendent une décision. Les baux sans gestionnaire valide vont aux administrateurs
 * de l'agence (`resolveLeaseManagerRecipients`). Pas d'e-mail quand la liste est
 * vide. Anti-doublon : `NotificationMarker`, entityId `<agence>::<utilisateur>::<AAAA-Sww>`.
 */
import { env } from '../../../config/env';
import { t } from '../../../i18n';
import { getEmailNotificationConfig } from '../../../services/email-notification-config-service';
import { logger } from '../../../utils/logger';
import { MARKER_KIND, alreadyMarkedEntityIds, markNotified } from '../../notification-markers';
import { loadLeaseEndingCandidates, type LeaseEndingCandidate } from '../lease-facts';
import { resolveLeaseManagerRecipients } from '../manager-notify';
import { getLeaseEndingSettings } from '../settings';
import { addDaysUtc, startOfUtcDay } from '../term-dates';
import { agencyNameOf, loadManagerEmailRecipients, sendManagerEmail } from './alert-recipients';
import { awaitsDecision, formatDay, isoWeekKey, isoWeekday, managerNextStep } from './alert-texts';

export interface WeeklyDigestInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

const DIGEST_KEY = 'LEASE_ENDING_WEEKLY_DIGEST' as const;
const ENTITY_TYPE = 'Tenant';
/** Horizon des baux listés. */
const DIGEST_HORIZON_DAYS = 90;
const MAX_LINES = 10;

function digestLine(c: LeaseEndingCandidate): string {
  return t('{{leaseNumber}} — {{property}} — {{tenant}} — échéance le {{endDate}} : {{step}}', {
    leaseNumber: c.leaseNumber,
    property: c.property.title,
    tenant: c.renter.name,
    endDate: formatDay(c.endDate),
    step: managerNextStep(c)
  });
}

/** Une ligne par bail, plafonnée à 10, puis « et n autre(s) ». Texte brut : le gabarit échappe. */
function digestLines(leases: LeaseEndingCandidate[]): string {
  const lines = leases.slice(0, MAX_LINES).map(digestLine);
  if (leases.length > lines.length) {
    lines.push(t('et {{n}} autre(s)', { n: leases.length - lines.length }));
  }
  return lines.join('\n');
}

export async function sendWeeklyDigest(input: WeeklyDigestInput): Promise<{ count: number }> {
  const { tenantId } = input;
  const today = startOfUtcDay(input.today);
  const { settings } = await getLeaseEndingSettings(tenantId);
  if (!settings.weeklyDigestEnabled || isoWeekday(today) !== settings.weeklyDigestWeekday) return { count: 0 };

  const config = await getEmailNotificationConfig(tenantId, DIGEST_KEY);
  if (!config.enabled) return { count: 0 };

  const { candidates } = await loadLeaseEndingCandidates(tenantId, {
    today,
    settings,
    leaseWhere: {
      closed_at: null,
      OR: [
        {
          status: { in: ['ACTIVE', 'SUSPENDED'] },
          end_date: { not: null, lte: addDaysUtc(today, DIGEST_HORIZON_DAYS) }
        },
        { status: 'ENDED', keys_returned_at: null }
      ]
    }
  });
  const pending = candidates.filter(
    c => c.endDate !== null && awaitsDecision(c) && (c.termDates.daysRemaining ?? 0) <= DIGEST_HORIZON_DAYS
  );
  if (pending.length === 0) return { count: 0 };

  // Les baux d'un même gestionnaire (ou sans gestionnaire valide) partagent leurs destinataires.
  const groups = new Map<string, LeaseEndingCandidate[]>();
  for (const c of pending) {
    const key = c.manager?.id ?? '';
    const list = groups.get(key);
    if (list) list.push(c);
    else groups.set(key, [c]);
  }
  const leasesByUser = new Map<string, LeaseEndingCandidate[]>();
  for (const leases of groups.values()) {
    const managers = await resolveLeaseManagerRecipients(tenantId, leases[0]!.leaseId);
    for (const manager of managers) {
      const list = leasesByUser.get(manager.userId) ?? [];
      list.push(...leases);
      leasesByUser.set(manager.userId, list);
    }
  }
  if (leasesByUser.size === 0) return { count: 0 };

  const week = isoWeekKey(today);
  const markerId = (userId: string) => `${tenantId}::${userId}::${week}`;
  const already = await alreadyMarkedEntityIds(
    tenantId,
    MARKER_KIND.leaseEndingDigest,
    ENTITY_TYPE,
    [...leasesByUser.keys()].map(markerId)
  );
  const userIds = [...leasesByUser.keys()].filter(userId => !already.has(markerId(userId)));
  const recipients = await loadManagerEmailRecipients(tenantId, userIds);
  if (recipients.length === 0) return { count: 0 };

  const agencyName = await agencyNameOf(tenantId);
  const leasesUrl = `${env.FRONTEND_URL.replace(/\/+$/, '')}/tenant/${encodeURIComponent(tenantId)}/rental/lease-endings`;

  let count = 0;
  for (const recipient of recipients) {
    try {
      const leases = (leasesByUser.get(recipient.userId) ?? []).sort(
        (a, b) => (a.endDate?.getTime() ?? 0) - (b.endDate?.getTime() ?? 0)
      );
      if (leases.length === 0) continue;
      const sent = await sendManagerEmail({
        tenantId,
        key: DIGEST_KEY,
        recipient,
        variablesFor: () => ({
          managerName: recipient.name,
          leaseCount: String(leases.length),
          agencyName,
          digestLines: digestLines(leases),
          leasesUrl
        })
      });
      if (!sent) continue;
      count += 1;
      await markNotified(tenantId, MARKER_KIND.leaseEndingDigest, ENTITY_TYPE, markerId(recipient.userId), {
        userId: recipient.userId,
        week,
        leases: leases.length
      });
    } catch (error) {
      logger.error('Lease endings: récapitulatif hebdomadaire en échec', {
        tenantId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return { count };
}
