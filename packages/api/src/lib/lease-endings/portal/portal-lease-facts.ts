/**
 * Faits d'un lot de baux pour `computeLeaseSituation` et `computeTermDates` (spec 053,
 * lot 7, portail propriétaire).
 *
 * Rassemblés EN LOT : une requête groupée par nature de fait (dossiers, sorties,
 * congés, événements, noms de locataires), jamais une requête par bail. Chaque `where`
 * porte l'agence. Aucune valeur n'est déduite ici : les calculs restent dans
 * `situation.ts` et `term-dates.ts`.
 */
import type { Prisma } from '@prisma/client';
import { t } from '../../../i18n';
import { prisma } from '../../../utils/database';
import { getLeaseEndingSettings } from '../settings';
import { computeLeaseSituation } from '../situation';
import type { LeaseSituation, LeaseSituationFacts } from '../situation';
import { computeTermDates, toIsoDay } from '../term-dates';
import type { TermDates } from '../term-dates';

/** Lecture explicite d'un bail pour les portails (aucun champ financier ni interne inutile). */
export const PORTAL_LEASE_SELECT = {
  id: true,
  lease_number: true,
  status: true,
  lease_type: true,
  renewal_mode: true,
  start_date: true,
  end_date: true,
  duration_months: true,
  renewal_term_months: true,
  landlord_notice_months: true,
  tenant_notice_months: true,
  owner_instruction: true,
  owner_instruction_end_date: true,
  owner_instruction_at: true,
  owner_instruction_note: true,
  auto_renewal_blocked_reason: true,
  keys_returned_at: true,
  closed_at: true,
  primary_renter_client_id: true,
  property: { select: { id: true, title: true } }
} satisfies Prisma.RentalLeaseSelect;

export type PortalLeaseRow = Prisma.RentalLeaseGetPayload<{ select: typeof PORTAL_LEASE_SELECT }>;

export interface PortalLeaseComputed {
  situation: LeaseSituation;
  daysRemaining: number | null;
  /** Date limite de congé du bailleur. */
  noticeDeadline: Date | null;
  /** Une instruction valable pour le terme actuel est posée. */
  instructionForTerm: boolean;
}

/** L'instruction ne vaut que pour le terme pour lequel elle a été donnée. */
export function instructionForCurrentTerm(row: PortalLeaseRow): boolean {
  return (
    row.owner_instruction !== null &&
    row.owner_instruction_end_date !== null &&
    row.end_date !== null &&
    toIsoDay(row.owner_instruction_end_date) === toIsoDay(row.end_date)
  );
}

type NoticeFact = { leaseId: string; kind: string; status: string; effectiveDate: Date | null; id: string };

function groupBy<T extends { leaseId: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(row.leaseId) ?? [];
    list.push(row);
    out.set(row.leaseId, list);
  }
  return out;
}

function latest(dates: Array<Date | null>): Date | null {
  let best: Date | null = null;
  for (const d of dates) if (d && (!best || d > best)) best = d;
  return best;
}

/**
 * Situation, jours restants et date limite de congé de chaque bail, en lot.
 * `rows` appartient déjà à l'agence (relu avec `tenant_id`).
 */
export async function computeLeaseBatch(
  tenantId: string,
  rows: PortalLeaseRow[],
  today: Date = new Date()
): Promise<Map<string, PortalLeaseComputed>> {
  const result = new Map<string, PortalLeaseComputed>();
  if (rows.length === 0) return result;
  const ids = rows.map(r => r.id);

  const [cases, exits, notices, events, settings] = await Promise.all([
    prisma.legalCase.findMany({
      where: { tenantId, leaseId: { in: ids }, status: 'OPEN' },
      select: { leaseId: true }
    }),
    prisma.leaseExit.findMany({
      where: { tenantId, leaseId: { in: ids }, status: 'OPEN' },
      select: { leaseId: true }
    }),
    prisma.leaseNotice.findMany({
      where: {
        tenantId,
        leaseId: { in: ids },
        kind: {
          in: ['LANDLORD_NOTICE', 'TENANT_NOTICE', 'TERMINATION_REQUEST', 'RENEWAL_REQUEST', 'RENEWAL_RESPONSE']
        },
        status: { in: ['NOTIFIED', 'CONTESTED', 'EFFECTIVE'] }
      },
      select: { id: true, leaseId: true, kind: true, status: true, effectiveDate: true, respondsToNoticeId: true }
    }),
    prisma.leaseEvent.findMany({
      where: { tenantId, leaseId: { in: ids }, type: { in: ['TERMINATION', 'RENEWAL'] } },
      select: { leaseId: true, type: true, effectiveDate: true }
    }),
    getLeaseEndingSettings(tenantId)
  ]);

  const openCase = new Set(cases.map(c => c.leaseId));
  const openExit = new Set(exits.map(e => e.leaseId));
  const noticesBy = groupBy(notices as Array<NoticeFact & { respondsToNoticeId: string | null }>);
  const eventsBy = groupBy(events);

  for (const row of rows) {
    const leaseNotices = (noticesBy.get(row.id) ?? []) as Array<NoticeFact & { respondsToNoticeId: string | null }>;
    const pending = leaseNotices.filter(
      n => ['LANDLORD_NOTICE', 'TENANT_NOTICE', 'TERMINATION_REQUEST'].includes(n.kind) && n.status !== 'EFFECTIVE'
    );
    const answered = new Set(
      leaseNotices.filter(n => n.kind === 'RENEWAL_RESPONSE' && n.respondsToNoticeId).map(n => n.respondsToNoticeId)
    );
    const requestReceived = leaseNotices.some(
      n => n.kind === 'RENEWAL_REQUEST' && n.status === 'NOTIFIED' && !answered.has(n.id)
    );
    const leaseEvents = eventsBy.get(row.id) ?? [];
    const renewalsCount = leaseEvents.filter(e => e.type === 'RENEWAL').length;

    const termDates: TermDates = computeTermDates(
      {
        start_date: row.start_date,
        end_date: row.end_date,
        lease_type: row.lease_type,
        renewal_mode: row.renewal_mode,
        duration_months: row.duration_months,
        renewal_term_months: row.renewal_term_months,
        landlord_notice_months: row.landlord_notice_months,
        tenant_notice_months: row.tenant_notice_months,
        renewalsCount
      },
      settings.settings,
      today
    );

    const forTerm = instructionForCurrentTerm(row);
    const facts: LeaseSituationFacts = {
      status: row.status,
      leaseType: row.lease_type,
      renewalMode: row.renewal_mode,
      endDate: row.end_date,
      closedAt: row.closed_at,
      keysReturnedAt: row.keys_returned_at,
      hasOpenLegalCase: openCase.has(row.id),
      hasOpenExit: openExit.has(row.id),
      hasPendingNotice: pending.length > 0,
      pendingNoticeEffectiveDate: latest(pending.map(n => n.effectiveDate)),
      terminationEndDate: latest(leaseEvents.filter(e => e.type === 'TERMINATION').map(e => e.effectiveDate)),
      ownerInstruction: forTerm ? row.owner_instruction : null,
      autoRenewalBlocked: row.auto_renewal_blocked_reason !== null,
      renewalRequestReceived: requestReceived,
      noticeDeadline: termDates.noticeDeadline,
      renewalRequestDeadline: termDates.renewalRequestDeadline,
      landlordResponseDeadline: termDates.landlordResponseDeadline
    };

    result.set(row.id, {
      situation: computeLeaseSituation(facts, today),
      daysRemaining: termDates.daysRemaining,
      noticeDeadline: termDates.noticeDeadline,
      instructionForTerm: forTerm
    });
  }
  return result;
}

/**
 * Nom d'affichage du locataire principal de chaque bail : nom du compte, sinon fiche CRM,
 * sinon « Locataire ». Jamais d'e-mail ni de téléphone (version groupée de `resolveLeaseRefs`).
 */
export async function resolveRenterNames(tenantId: string, clientIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(clientIds)];
  if (unique.length === 0) return names;

  const clients = await prisma.tenantClient.findMany({
    where: { tenantId, id: { in: unique } },
    select: { id: true, details: true, user: { select: { fullName: true } } }
  });
  const crmByClient = new Map<string, string>();
  for (const client of clients) {
    const own = client.user?.fullName?.trim();
    if (own) names.set(client.id, own);
    else {
      const crmId = (client.details as { crmContactId?: string } | null)?.crmContactId;
      if (crmId) crmByClient.set(client.id, crmId);
    }
  }
  if (crmByClient.size > 0) {
    const contacts = await prisma.crmContact.findMany({
      where: { tenantId, id: { in: [...new Set(crmByClient.values())] } },
      select: { id: true, firstName: true, lastName: true, legalName: true }
    });
    const labelById = new Map<string, string>();
    for (const c of contacts) {
      const label = c.legalName?.trim() || `${c.firstName ?? ''} ${c.lastName ?? ''}`.trim();
      if (label) labelById.set(c.id, label);
    }
    for (const [clientId, crmId] of crmByClient) {
      const label = labelById.get(crmId);
      if (label) names.set(clientId, label);
    }
  }
  for (const id of unique) if (!names.has(id)) names.set(id, t('Locataire'));
  return names;
}
