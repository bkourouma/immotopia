/**
 * Calendrier des fins de bail (spec 053, lot 8, contracts.md §8) — LECTURE SEULE.
 *
 * Les faits d'un bail (terme, date limite de congé, situation, congé en cours) viennent
 * UNIQUEMENT de `loadLeaseEndingCandidates` : aucune formule maison. Les événements qui ne
 * dépendent pas de ces faits (sorties, états des lieux, audiences, étapes de procédure) sont
 * lus directement, toujours filtrés par `tenantId`, avec un `select` explicite.
 *
 * Confidentialité : aucun nom de locataire ni de propriétaire, aucune somme. Le titre ne porte
 * que le numéro du bail et le titre du bien. Les audiences et échéances de procédure ne sont
 * ni demandées ni lues sans `canViewLitigation` (le service ne lit jamais les droits lui-même),
 * et ne figurent JAMAIS dans le fichier ICS (agenda tiers).
 */
import {
  LeaseCaseStepStatus,
  LeaseExitStatus,
  LeaseInspectionStatus,
  LeaseInspectionType,
  LeaseNoticeKind,
  LeaseNoticeStatus,
  LegalCaseStatus,
  LegalHearingResult
} from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { BadRequestError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { prisma } from '../utils/database';
import { dayStart } from '../utils/list-query-schemas';
import { loadLeaseEndingCandidates, type LeaseEndingCandidate } from '../lib/lease-endings/lease-facts';
import { addDaysUtc, addMonthsUtc, startOfUtcDay, toIsoDay } from '../lib/lease-endings/term-dates';
import { getStepDefinition } from '../lib/lease-endings/procedure-reference';
import {
  CALENDAR_EVENT_TYPES,
  type CalendarEventType,
  type CalendarQuery
} from '../lib/lease-endings/insights/insights-schemas';
import { buildIcs, type IcsEvent } from '../lib/lease-endings/insights/ics';
import { computeLeaseEndingIndicators } from '../lib/lease-endings/insights/indicators';

/** Indicateurs : calcul porté par `lib/lease-endings/insights/indicators.ts`. */
export const getLeaseEndingIndicators = computeLeaseEndingIndicators;

export interface LeaseEndingCalendarEvent {
  id: string;
  type: CalendarEventType;
  /** Jour AAAA-MM-JJ (UTC). */
  date: string;
  /** Instant ISO, ou null pour un événement de journée entière. */
  at: string | null;
  title: string;
  leaseId: string;
  legalCaseId: string | null;
  /** Chemin relatif de l'application web. */
  link: string;
}

export interface CalendarOptions {
  canViewLitigation: boolean;
  today?: Date;
}

export interface IcsOptions {
  /** Accepté pour symétrie avec le calendrier : le fichier n'expose jamais de contentieux. */
  canViewLitigation: boolean;
  now?: Date;
}

/** Événement et libellés du bail ; seul `event` part dans la réponse JSON. */
interface CalendarEntry {
  event: LeaseEndingCalendarEvent;
  leaseNumber: string;
  propertyTitle: string;
}

/** Événement dont le bail n'est pas encore résolu (titre construit une fois le bail relu). */
interface PendingEvent {
  id: string;
  type: CalendarEventType;
  date: string;
  at: string | null;
  leaseId: string;
  legalCaseId: string | null;
  link: string;
  title: (vars: { lease: string; property: string }) => string;
}

const LITIGATION_TYPES: readonly CalendarEventType[] = ['HEARING', 'LEGAL_DEADLINE'];
const CANDIDATE_TYPES: readonly CalendarEventType[] = ['TERM', 'NOTICE_DEADLINE', 'RENEWAL_REQUEST_DEADLINE'];
const MAX_ROWS = 5000;
const TOO_MANY_MESSAGE = 'Réduisez la période ou ajoutez un filtre.';
const ID_CHUNK = 500;
/** Un délai de congé peut atteindre 60 mois (contracts.md §1). */
const MAX_NOTICE_MONTHS = 60;
const OPEN_STATUSES = ['ACTIVE', 'SUSPENDED'] as const;

const leaseLink = (tenantId: string, leaseId: string, tab: 'ending' | 'notices' | 'exit') =>
  `/tenant/${tenantId}/rental/leases/${leaseId}?onglet=${tab}`;
const caseLink = (tenantId: string, legalCaseId: string) => `/tenant/${tenantId}/rental/legal-cases/${legalCaseId}`;

function assertNotTooMany(rows: unknown[]): void {
  if (rows.length > MAX_ROWS) throw new BadRequestError(TOO_MANY_MESSAGE);
}

function stepLabel(procedureVersion: string, track: Parameters<typeof getStepDefinition>[1], code: string): string {
  try {
    const label = getStepDefinition(procedureVersion, track, code)?.label;
    return label ? t(label) : code;
  } catch {
    // Version de référentiel inconnue : on garde le code de l'étape plutôt que d'échouer.
    return code;
  }
}

/** Événements issus des candidats (faits de `lease-facts`). */
function candidateEntries(
  tenantId: string,
  candidates: LeaseEndingCandidate[],
  wanted: ReadonlySet<CalendarEventType>,
  from: string,
  to: string
): CalendarEntry[] {
  const inWindow = (day: string | null): day is string => day !== null && day >= from && day <= to;
  const entries: CalendarEntry[] = [];

  for (const c of candidates) {
    if (c.closedAt || c.archivedAt) continue;
    if (!(OPEN_STATUSES as readonly string[]).includes(c.status)) continue;
    const vars = { lease: c.leaseNumber, property: c.property.title };
    const push = (
      id: string,
      type: CalendarEventType,
      date: string,
      title: string,
      tab: 'ending' | 'notices'
    ): void => {
      entries.push({
        event: {
          id,
          type,
          date,
          at: null,
          title,
          leaseId: c.leaseId,
          legalCaseId: null,
          link: leaseLink(tenantId, c.leaseId, tab)
        },
        leaseNumber: c.leaseNumber,
        propertyTitle: c.property.title
      });
    };

    if (wanted.has('TERM')) {
      const end = c.endDate ? toIsoDay(c.endDate) : null;
      if (inWindow(end)) {
        push(`term:${c.leaseId}:${end}`, 'TERM', end, t('Terme du bail {{lease}} — {{property}}', vars), 'ending');
      }
      // Pas de type dédié au contrat : l'effet d'un congé réutilise TERM.
      const effect = c.openNotice?.effectiveDate ? toIsoDay(c.openNotice.effectiveDate) : null;
      if (c.openNotice && inWindow(effect)) {
        push(
          `notice-effect:${c.openNotice.id}`,
          'TERM',
          effect,
          t('Effet du congé du bail {{lease}} — {{property}}', vars),
          'notices'
        );
      }
    }

    const deadlinesApply = c.situation === 'UPCOMING' || c.situation === 'TACIT_RENEWAL_PLANNED';
    if (!deadlinesApply) continue;

    if (wanted.has('NOTICE_DEADLINE') && c.termDates.noticeDeadline) {
      const day = toIsoDay(c.termDates.noticeDeadline);
      if (inWindow(day)) {
        push(
          `notice-deadline:${c.leaseId}:${day}`,
          'NOTICE_DEADLINE',
          day,
          t('Date limite de congé du bail {{lease}} — {{property}}', vars),
          'notices'
        );
      }
    }

    if (wanted.has('RENEWAL_REQUEST_DEADLINE') && c.leaseType === 'PROFESSIONAL') {
      if (c.renewalRequestReceived) {
        const deadline = c.termDates.landlordResponseDeadline;
        const day = deadline ? toIsoDay(deadline) : null;
        if (inWindow(day)) {
          push(
            `renewal-response:${c.leaseId}:${day}`,
            'RENEWAL_REQUEST_DEADLINE',
            day,
            t('Réponse du bailleur à la demande de renouvellement — bail {{lease}} — {{property}}', vars),
            'notices'
          );
        }
      } else {
        const deadline = c.termDates.renewalRequestDeadline;
        const day = deadline ? toIsoDay(deadline) : null;
        if (inWindow(day)) {
          push(
            `renewal-request:${c.leaseId}:${day}`,
            'RENEWAL_REQUEST_DEADLINE',
            day,
            t('Demande de renouvellement attendue du preneur — bail {{lease}} — {{property}}', vars),
            'notices'
          );
        }
      }
    }
  }
  return entries;
}

/** Événements lus directement (sorties, états des lieux, dépôt, audiences, étapes). */
async function directEvents(
  tenantId: string,
  wanted: ReadonlySet<CalendarEventType>,
  from: string,
  to: string
): Promise<PendingEvent[]> {
  const fromDate = dayStart(from);
  const toDate = dayStart(to);
  const toExclusive = addDaysUtc(toDate, 1);
  const openLease = { closed_at: null };
  const wantsExit = wanted.has('EXIT_INSPECTION');
  const wantsDeposit = wanted.has('DEPOSIT_REFUND_DEADLINE');

  const [keys, inspections, deposits, hearings, steps] = await Promise.all([
    wantsExit
      ? prisma.leaseExit.findMany({
          where: {
            tenantId,
            status: LeaseExitStatus.OPEN,
            plannedDepartureDate: { gte: fromDate, lte: toDate },
            lease: openLease
          },
          select: { id: true, leaseId: true, plannedDepartureDate: true },
          orderBy: { plannedDepartureDate: 'asc' },
          take: MAX_ROWS + 1
        })
      : Promise.resolve([]),
    wantsExit
      ? prisma.leaseInspection.findMany({
          where: {
            tenantId,
            type: LeaseInspectionType.EXIT,
            status: LeaseInspectionStatus.DRAFT,
            inspectionDate: { gte: fromDate, lt: toExclusive },
            lease: openLease
          },
          select: { id: true, leaseId: true, inspectionDate: true },
          orderBy: { inspectionDate: 'asc' },
          take: MAX_ROWS + 1
        })
      : Promise.resolve([]),
    wantsDeposit
      ? prisma.leaseExit.findMany({
          where: {
            tenantId,
            status: LeaseExitStatus.OPEN,
            depositRefundDeadline: { gte: fromDate, lte: toDate },
            lease: openLease
          },
          select: { id: true, leaseId: true, depositRefundDeadline: true },
          orderBy: { depositRefundDeadline: 'asc' },
          take: MAX_ROWS + 1
        })
      : Promise.resolve([]),
    wanted.has('HEARING')
      ? prisma.legalCaseHearing.findMany({
          where: {
            tenantId,
            scheduledAt: { gte: fromDate, lt: toExclusive },
            result: LegalHearingResult.PENDING,
            legalCase: { tenantId, status: LegalCaseStatus.OPEN, lease: openLease }
          },
          select: { id: true, scheduledAt: true, legalCaseId: true, legalCase: { select: { leaseId: true } } },
          orderBy: { scheduledAt: 'asc' },
          take: MAX_ROWS + 1
        })
      : Promise.resolve([]),
    wanted.has('LEGAL_DEADLINE')
      ? prisma.legalCaseStep.findMany({
          where: {
            tenantId,
            dueDate: { gte: fromDate, lte: toDate },
            status: { in: [LeaseCaseStepStatus.TODO, LeaseCaseStepStatus.IN_PROGRESS] },
            legalCase: { tenantId, status: LegalCaseStatus.OPEN, lease: openLease }
          },
          select: {
            id: true,
            code: true,
            dueDate: true,
            legalCaseId: true,
            legalCase: { select: { leaseId: true, track: true, procedureVersion: true } }
          },
          orderBy: { dueDate: 'asc' },
          take: MAX_ROWS + 1
        })
      : Promise.resolve([])
  ]);

  for (const rows of [keys, inspections, deposits, hearings, steps]) assertNotTooMany(rows);

  const pending: PendingEvent[] = [];
  for (const x of keys) {
    if (!x.plannedDepartureDate) continue;
    pending.push({
      id: `keys:${x.id}`,
      type: 'EXIT_INSPECTION',
      date: toIsoDay(x.plannedDepartureDate),
      at: null,
      leaseId: x.leaseId,
      legalCaseId: null,
      link: leaseLink(tenantId, x.leaseId, 'exit'),
      title: v => t('Remise des clés prévue — bail {{lease}} — {{property}}', v)
    });
  }
  for (const x of inspections) {
    pending.push({
      id: `inspection:${x.id}`,
      type: 'EXIT_INSPECTION',
      date: toIsoDay(x.inspectionDate),
      at: x.inspectionDate.toISOString(),
      leaseId: x.leaseId,
      legalCaseId: null,
      link: leaseLink(tenantId, x.leaseId, 'exit'),
      title: v => t('État des lieux de sortie — bail {{lease}} — {{property}}', v)
    });
  }
  for (const x of deposits) {
    if (!x.depositRefundDeadline) continue;
    pending.push({
      id: `deposit:${x.id}`,
      type: 'DEPOSIT_REFUND_DEADLINE',
      date: toIsoDay(x.depositRefundDeadline),
      at: null,
      leaseId: x.leaseId,
      legalCaseId: null,
      link: leaseLink(tenantId, x.leaseId, 'exit'),
      title: v => t('Date limite de restitution du dépôt de garantie — bail {{lease}} — {{property}}', v)
    });
  }
  for (const x of hearings) {
    pending.push({
      id: `hearing:${x.id}`,
      type: 'HEARING',
      date: toIsoDay(x.scheduledAt),
      at: x.scheduledAt.toISOString(),
      leaseId: x.legalCase.leaseId,
      legalCaseId: x.legalCaseId,
      link: caseLink(tenantId, x.legalCaseId),
      title: v => t('Audience — {{lease}} — {{property}}', v)
    });
  }
  for (const x of steps) {
    if (!x.dueDate) continue;
    const step = stepLabel(x.legalCase.procedureVersion, x.legalCase.track, x.code);
    pending.push({
      id: `legal-step:${x.id}`,
      type: 'LEGAL_DEADLINE',
      date: toIsoDay(x.dueDate),
      at: null,
      leaseId: x.legalCase.leaseId,
      legalCaseId: x.legalCaseId,
      link: caseLink(tenantId, x.legalCaseId),
      title: v => t('Échéance de procédure — {{step}} — {{lease}} — {{property}}', { step, ...v })
    });
  }
  return pending;
}

/** Relit les baux concernés (une requête par paquet de 500) : numéro et titre du bien seulement. */
async function resolveLeaseLabels(
  tenantId: string,
  leaseIds: string[]
): Promise<Map<string, { leaseNumber: string; propertyTitle: string }>> {
  const labels = new Map<string, { leaseNumber: string; propertyTitle: string }>();
  const unique = Array.from(new Set(leaseIds));
  for (let i = 0; i < unique.length; i += ID_CHUNK) {
    const rows = await prisma.rentalLease.findMany({
      where: { tenant_id: tenantId, closed_at: null, id: { in: unique.slice(i, i + ID_CHUNK) } },
      select: { id: true, lease_number: true, property: { select: { title: true } } }
    });
    for (const r of rows) labels.set(r.id, { leaseNumber: r.lease_number, propertyTitle: r.property.title });
  }
  return labels;
}

const TYPE_ORDER = new Map<string, number>(CALENDAR_EVENT_TYPES.map((type, index) => [type, index]));

/** Tri : date, puis instant (null en premier), puis type, puis id. */
function compareEntries(a: CalendarEntry, b: CalendarEntry): number {
  const x = a.event;
  const y = b.event;
  if (x.date !== y.date) return x.date < y.date ? -1 : 1;
  if (x.at !== y.at) {
    if (x.at === null) return -1;
    if (y.at === null) return 1;
    return x.at < y.at ? -1 : 1;
  }
  const byType = (TYPE_ORDER.get(x.type) ?? 0) - (TYPE_ORDER.get(y.type) ?? 0);
  if (byType !== 0) return byType;
  return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
}

/** Calendrier enrichi (numéro de bail et titre du bien conservés pour l'ICS). */
async function computeCalendarEntries(
  tenantId: string,
  query: CalendarQuery,
  options: CalendarOptions
): Promise<CalendarEntry[]> {
  const requested = query.types ?? CALENDAR_EVENT_TYPES;
  // Sans le droit, les types de contentieux ne sont NI demandés NI lus.
  const wanted = new Set<CalendarEventType>(
    requested.filter(type => options.canViewLitigation || !LITIGATION_TYPES.includes(type))
  );
  if (wanted.size === 0) return [];

  const { from, to } = query;
  const entries: CalendarEntry[] = [];

  if (CANDIDATE_TYPES.some(type => wanted.has(type))) {
    const today = startOfUtcDay(options.today ?? new Date());
    const leaseWhere: Prisma.RentalLeaseWhereInput = {
      closed_at: null,
      status: { in: [...OPEN_STATUSES] },
      OR: [
        { end_date: { gte: dayStart(from), lte: addMonthsUtc(dayStart(to), MAX_NOTICE_MONTHS) } },
        // Congé en cours dont la date d'effet tombe dans la fenêtre (bail sans terme ou terme éloigné).
        {
          notices: {
            some: {
              tenantId,
              kind: { in: [LeaseNoticeKind.LANDLORD_NOTICE, LeaseNoticeKind.TENANT_NOTICE] },
              status: { in: [LeaseNoticeStatus.NOTIFIED, LeaseNoticeStatus.CONTESTED] },
              effectiveDate: { gte: dayStart(from), lte: dayStart(to) }
            }
          }
        }
      ]
    };
    const { candidates } = await loadLeaseEndingCandidates(tenantId, { today, leaseWhere });
    entries.push(...candidateEntries(tenantId, candidates, wanted, from, to));
  }

  const pending = await directEvents(tenantId, wanted, from, to);
  if (pending.length > 0) {
    const labels = await resolveLeaseLabels(
      tenantId,
      pending.map(p => p.leaseId)
    );
    for (const p of pending) {
      const label = labels.get(p.leaseId);
      if (!label) continue; // bail clos ou introuvable : l'événement n'est pas affiché
      const { title, ...event } = p;
      entries.push({
        event: { ...event, title: title({ lease: label.leaseNumber, property: label.propertyTitle }) },
        leaseNumber: label.leaseNumber,
        propertyTitle: label.propertyTitle
      });
    }
  }

  return entries.sort(compareEntries);
}

export async function getLeaseEndingCalendar(
  tenantId: string,
  query: CalendarQuery,
  options: CalendarOptions
): Promise<LeaseEndingCalendarEvent[]> {
  const entries = await computeCalendarEntries(tenantId, query, options);
  return entries.map(e => e.event);
}

/**
 * Fichier ICS des fins de bail. Les audiences et échéances de procédure n'y figurent JAMAIS,
 * même avec le droit de contentieux : le fichier part dans un agenda tiers. Description :
 * numéro du bail et titre du bien seulement.
 */
export async function buildLeaseEndingsIcsFile(
  tenantId: string,
  query: CalendarQuery,
  options: IcsOptions
): Promise<string> {
  const entries = await computeCalendarEntries(tenantId, query, { canViewLitigation: false });
  const events: IcsEvent[] = entries
    .filter(e => !LITIGATION_TYPES.includes(e.event.type))
    .map(e => ({
      uid: `${e.event.id}@immotopia`,
      day: e.event.date,
      summary: e.event.title,
      description: t('Bail {{lease}} — {{property}}', { lease: e.leaseNumber, property: e.propertyTitle })
    }));
  return buildIcs(events, { now: options.now, calendarName: t('Fins de bail') });
}
