/**
 * Fins de bail — service du lot 1 (spec 053, contracts.md §1).
 *
 * Tableau, compteurs, termes d'un bail, modification en masse, réglages d'agence.
 * Tout passe par `tenantId` ; la lecture des faits est celle de
 * `lib/lease-endings/lease-facts.ts` (en lots, jamais une requête par bail).
 *
 * Définitions des compteurs (calculés sur le périmètre de la période, AVANT les
 * filtres counter / situation / renewalMode / leaseType ; le filtre `counter` du
 * tableau applique exactement le même prédicat, donc cliquer un compteur ramène
 * autant de lignes que son chiffre) :
 *  - overdue             : situation OVERDUE ou HOLDING_OVER ;
 *  - actionRequired      : action attendue NOTIFY_NOTICE_BEFORE, DECIDE_RENEW_OR_NOTICE,
 *                          ANSWER_RENEWAL_REQUEST, QUALIFY_RENEWAL ou REGULARIZE, ou
 *                          ORGANIZE_EXIT tant que ni congé ni sortie n'est engagé
 *                          (situation autre que NOTICE_IN_PROGRESS et EXIT_IN_PROGRESS).
 *                          Exclus : WILL_BE_RENEWED_ON (automatique), AWAIT_RENEWAL_REQUEST
 *                          (attente du preneur), NONE ;
 *  - tacitRenewalPlanned : situation TACIT_RENEWAL_PLANNED ;
 *  - noticesInProgress   : un congé NOTIFIED ou CONTESTED non retiré existe ;
 *  - exitsInProgress     : un dossier de sortie OPEN existe ;
 *  - inLitigation        : un dossier contentieux OPEN existe.
 */
import { Prisma } from '@prisma/client';
import type { LeaseOwnerInstruction, LeaseRenewalMode, RentalLeaseType } from '@prisma/client';
import { AuditActionKey } from '../types/audit-types';
import { BadRequestError, NotFoundError } from '../middleware/error-middleware';
import { recordAuditEvent } from './audit-service';
import { prisma } from '../utils/database';
import { applyLeaseSearch } from '../lib/rental/lease-list-filters';
import {
  loadLeaseEndingCandidates,
  type LeaseEndingCandidate,
  type LoadLeaseEndingCandidatesOptions
} from '../lib/lease-endings/lease-facts';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import {
  CURRENT_LEASE_TERM_REFERENCE,
  getLeaseTermReference,
  type LeaseWarning
} from '../lib/lease-endings/lease-term-reference';
import {
  getLeaseEndingSettings,
  rowToSettings,
  settingsWarnings,
  type LeaseEndingSettingsValues
} from '../lib/lease-endings/settings';
import type { ExpectedAction, LeaseSituation } from '../lib/lease-endings/situation';
import { addDaysUtc, addMonthsUtc, startOfUtcDay, toIsoDay } from '../lib/lease-endings/term-dates';
import type {
  BulkEndingTermsBody,
  LeaseEndingCountersQuery,
  ListLeaseEndingsQuery,
  UpdateEndingTermsBody
} from '../lib/lease-endings/lease-endings-schemas';

type Day = string;
type CounterKey =
  'overdue' | 'actionRequired' | 'tacitRenewalPlanned' | 'noticesInProgress' | 'exitsInProgress' | 'inLitigation';
export type LeaseEndingCounters = Record<CounterKey, number>;

export interface LeaseEndingRow {
  lease: {
    id: string;
    leaseNumber: string;
    status: string;
    property: { id: string; title: string; internalReference: string | null; address: string | null };
    renter: { clientId: string; name: string };
  };
  owner: { clientId: string; name: string } | null;
  manager: { id: string; fullName: string | null } | null;
  leaseType: RentalLeaseType;
  renewalMode: LeaseRenewalMode | null;
  startDate: Day;
  endDate: Day | null;
  daysRemaining: number | null;
  noticeDeadline: Day | null;
  renewalRequestDeadline: Day | null;
  landlordResponseDeadline: Day | null;
  renewalsCount: number;
  situation: LeaseSituation;
  expectedAction: ExpectedAction;
  balanceDue: string;
  currency: string;
  autoRenewalBlockedReason: 'OVERLAP' | 'AUTO_RENEWAL_DISABLED' | 'PENDING_NOTICE' | null;
  openNoticeId: string | null;
  openExitId: string | null;
  openLegalCaseId: string | null;
  ownerInstruction: LeaseOwnerInstruction | null;
}

// ---------------------------------------------------------------------------
// Période
// ---------------------------------------------------------------------------

export interface ResolvedPeriod {
  from: Date;
  to: Date;
}

/** Résout la période du tableau (jours UTC, bornes incluses). 400 si `custom` est invalide. */
export function resolvePeriod(query: { period?: string; from?: string; to?: string }, today: Date): ResolvedPeriod {
  const day = startOfUtcDay(today);
  const period = query.period ?? '90d';
  const y = day.getUTCFullYear();
  const quarterStart = (offset: number) => new Date(Date.UTC(y, Math.floor(day.getUTCMonth() / 3) * 3 + offset * 3, 1));
  switch (period) {
    case '30d':
    case '60d':
    case '90d':
      return { from: day, to: addDaysUtc(day, Number.parseInt(period, 10)) };
    case 'current_quarter':
    case 'next_quarter': {
      const start = quarterStart(period === 'current_quarter' ? 0 : 1);
      return { from: start, to: addDaysUtc(addMonthsUtc(start, 3), -1) };
    }
    case 'current_year':
      return { from: new Date(Date.UTC(y, 0, 1)), to: new Date(Date.UTC(y, 11, 31)) };
    case 'custom': {
      if (!query.from || !query.to) {
        throw new BadRequestError('Les dates de début et de fin sont obligatoires pour une période personnalisée.');
      }
      const from = new Date(`${query.from}T00:00:00.000Z`);
      const to = new Date(`${query.to}T00:00:00.000Z`);
      if (from > to) throw new BadRequestError('La date de fin doit être postérieure ou égale à la date de début.');
      if (to > addMonthsUtc(from, 36)) throw new BadRequestError('La période ne peut pas dépasser trois ans.');
      return { from, to };
    }
    default:
      throw new BadRequestError('Période invalide.');
  }
}

// ---------------------------------------------------------------------------
// Prédicats, compteurs, ligne
// ---------------------------------------------------------------------------

const OVERDUE_SITUATIONS: readonly LeaseSituation[] = ['OVERDUE', 'HOLDING_OVER'];
const ACTION_CODES = new Set([
  'NOTIFY_NOTICE_BEFORE',
  'DECIDE_RENEW_OR_NOTICE',
  'ANSWER_RENEWAL_REQUEST',
  'QUALIFY_RENEWAL',
  'REGULARIZE'
]);

export const COUNTER_PREDICATES: Record<CounterKey, (c: LeaseEndingCandidate) => boolean> = {
  overdue: c => OVERDUE_SITUATIONS.includes(c.situation),
  actionRequired: c =>
    ACTION_CODES.has(c.expectedAction.code) ||
    (c.expectedAction.code === 'ORGANIZE_EXIT' &&
      c.situation !== 'NOTICE_IN_PROGRESS' &&
      c.situation !== 'EXIT_IN_PROGRESS'),
  tacitRenewalPlanned: c => c.situation === 'TACIT_RENEWAL_PLANNED',
  noticesInProgress: c => c.openNotice !== null,
  exitsInProgress: c => c.openExitId !== null,
  inLitigation: c => c.openLegalCaseId !== null
};

export function computeCounters(candidates: LeaseEndingCandidate[]): LeaseEndingCounters {
  const counters: LeaseEndingCounters = {
    overdue: 0,
    actionRequired: 0,
    tacitRenewalPlanned: 0,
    noticesInProgress: 0,
    exitsInProgress: 0,
    inLitigation: 0
  };
  for (const c of candidates) {
    for (const key of Object.keys(counters) as CounterKey[]) {
      if (COUNTER_PREDICATES[key](c)) counters[key] += 1;
    }
  }
  return counters;
}

const dayOrNull = (d: Date | null): Day | null => (d ? toIsoDay(d) : null);

/**
 * `canViewLitigation` : sans `RENTAL_LITIGATION_VIEW`, l'identifiant du dossier de contentieux
 * disparaît (`null`) ; la situation « contentieux » et le compteur restent affichés.
 */
export function toLeaseEndingRow(c: LeaseEndingCandidate, canViewLitigation = true): LeaseEndingRow {
  return {
    lease: {
      id: c.leaseId,
      leaseNumber: c.leaseNumber,
      status: c.status,
      property: c.property,
      renter: c.renter
    },
    owner: c.owner,
    manager: c.manager,
    leaseType: c.leaseType,
    renewalMode: c.renewalMode,
    startDate: toIsoDay(c.startDate),
    endDate: dayOrNull(c.endDate),
    daysRemaining: c.termDates.daysRemaining,
    noticeDeadline: dayOrNull(c.termDates.noticeDeadline),
    renewalRequestDeadline: dayOrNull(c.termDates.renewalRequestDeadline),
    landlordResponseDeadline: dayOrNull(c.termDates.landlordResponseDeadline),
    renewalsCount: c.renewalsCount,
    situation: c.situation,
    expectedAction: c.expectedAction,
    balanceDue: c.balanceDue,
    currency: c.currency,
    autoRenewalBlockedReason: c.autoRenewalBlockedReason,
    openNoticeId: c.openNotice?.id ?? null,
    openExitId: c.openExitId,
    openLegalCaseId: canViewLitigation ? c.openLegalCaseId : null,
    ownerInstruction: c.ownerInstruction?.value ?? null
  };
}

/**
 * Périmètre exact (contracts §1.1) : bail ACTIVE/SUSPENDED dont le terme tombe dans
 * la période, PLUS TOUJOURS les OVERDUE et HOLDING_OVER. Clos et archivés exclus.
 */
export function isInPerimeter(c: LeaseEndingCandidate, period: ResolvedPeriod): boolean {
  if (c.closedAt || c.archivedAt) return false;
  if (OVERDUE_SITUATIONS.includes(c.situation)) return true;
  if (c.status !== 'ACTIVE' && c.status !== 'SUSPENDED') return false;
  if (!c.endDate) return false;
  const end = startOfUtcDay(c.endDate);
  return end >= period.from && end <= period.to;
}

// ---------------------------------------------------------------------------
// Tri
// ---------------------------------------------------------------------------

type SortKey = string | number | null;
const collator = new Intl.Collator('fr', { numeric: true, sensitivity: 'base' });

function sortKeys(sort: string, c: LeaseEndingCandidate): SortKey[] {
  const end = c.endDate ? c.endDate.getTime() : null;
  switch (sort) {
    case 'endDate':
      return [end];
    case 'daysRemaining':
      return [c.termDates.daysRemaining];
    case 'deadline':
      return [c.expectedAction.deadline];
    case 'leaseNumber':
      return [c.leaseNumber];
    case 'property':
      return [c.property.title];
    case 'renter':
      return [c.renter.name];
    case 'owner':
      return [c.owner?.name ?? null];
    case 'leaseType':
      return [c.leaseType];
    case 'renewalMode':
      return [c.renewalMode];
    case 'situation':
      return [c.situation];
    case 'balanceDue':
      return [Number(c.balanceDue)];
    case 'manager':
      return [c.manager?.fullName ?? null];
    default:
      // priority : échus et maintiens dans les lieux d'abord, puis échéance, puis terme.
      return [OVERDUE_SITUATIONS.includes(c.situation) ? 0 : 1, c.expectedAction.deadline, end];
  }
}

/** Tri en mémoire ; les valeurs nulles viennent toujours en dernier, quel que soit l'ordre. */
export function sortCandidates(
  list: LeaseEndingCandidate[],
  sort: string = 'priority',
  order: 'asc' | 'desc' = 'asc'
): LeaseEndingCandidate[] {
  const dir = order === 'desc' ? -1 : 1;
  const decorated = list.map(c => ({ c, keys: sortKeys(sort, c) }));
  decorated.sort((a, b) => {
    for (let i = 0; i < a.keys.length; i++) {
      const x = a.keys[i] ?? null;
      const y = b.keys[i] ?? null;
      if (x === y) continue;
      if (x === null) return 1;
      if (y === null) return -1;
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
      if (r !== 0) return r * dir;
    }
    return collator.compare(a.c.leaseNumber, b.c.leaseNumber) || (a.c.leaseId < b.c.leaseId ? -1 : 1);
  });
  return decorated.map(d => d.c);
}

// ---------------------------------------------------------------------------
// Tableau et compteurs
// ---------------------------------------------------------------------------

/** Superset en base du périmètre (le calcul exact se fait en mémoire). */
export function perimeterWhere(period: ResolvedPeriod, today: Date): Prisma.RentalLeaseWhereInput {
  return {
    closed_at: null,
    OR: [
      { status: { in: ['ACTIVE', 'SUSPENDED'] }, end_date: { gte: period.from, lt: addDaysUtc(period.to, 1) } },
      { status: { in: ['ACTIVE', 'SUSPENDED'] }, end_date: { lt: today } },
      { status: 'ENDED', keys_returned_at: null }
    ]
  };
}

async function loadPerimeter(
  tenantId: string,
  query: Pick<ListLeaseEndingsQuery, 'period' | 'from' | 'to'> &
    Partial<Pick<ListLeaseEndingsQuery, 'ownerClientId' | 'propertyId' | 'managerUserId' | 'search'>>,
  today?: Date
) {
  const day = startOfUtcDay(today ?? new Date());
  const period = resolvePeriod(query, day);
  const leaseWhere: Prisma.RentalLeaseWhereInput = perimeterWhere(period, day);
  if (query.ownerClientId) leaseWhere.owner_client_id = query.ownerClientId;
  if (query.propertyId) leaseWhere.property_id = query.propertyId;
  if (query.managerUserId) leaseWhere.managementTerms = { is: { agentUserId: query.managerUserId } };
  if (query.search) applyLeaseSearch(leaseWhere, query.search);
  const loaded = await loadLeaseEndingCandidates(tenantId, { today: day, leaseWhere });
  const inPeriod = loaded.candidates.filter(c => isInPerimeter(c, period));
  return { period, inPeriod };
}

const periodDto = (p: ResolvedPeriod) => ({ from: toIsoDay(p.from), to: toIsoDay(p.to) });

export async function listLeaseEndings(
  tenantId: string,
  query: ListLeaseEndingsQuery,
  pagination: { page: number; limit: number },
  options: { today?: Date; canViewLitigation?: boolean } = {}
) {
  const { period, inPeriod } = await loadPerimeter(tenantId, query, options.today);
  const counters = computeCounters(inPeriod);

  const modes = query.renewalMode;
  const filtered = inPeriod.filter(
    c =>
      (!query.counter || COUNTER_PREDICATES[query.counter](c)) &&
      (!query.situation || query.situation.includes(c.situation)) &&
      (!query.leaseType || query.leaseType.includes(c.leaseType)) &&
      (!modes || modes.includes(c.renewalMode ?? 'UNSET'))
  );
  const sorted = sortCandidates(filtered, query.sort, query.order);

  const { page, limit } = pagination;
  const total = sorted.length;
  const data = sorted.slice((page - 1) * limit, page * limit).map(c => toLeaseEndingRow(c, options.canViewLitigation));
  return {
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    counters,
    period: periodDto(period)
  };
}

export async function getLeaseEndingCounters(
  tenantId: string,
  query: LeaseEndingCountersQuery,
  options: { today?: Date } = {}
) {
  const { period, inPeriod } = await loadPerimeter(tenantId, query, options.today);
  return { counters: computeCounters(inPeriod), period: periodDto(period) };
}

// ---------------------------------------------------------------------------
// Termes d'un bail
// ---------------------------------------------------------------------------

/** H5 : délais sous le minimum légal, jamais bloquants. Codes stables, article cité. */
export function computeEndingTermsWarnings(c: {
  leaseType: RentalLeaseType;
  endDate: Date | null;
  renewalTermMonths: number | null;
  effectiveNoticeMonths: { landlord: number; tenant: number };
}): LeaseWarning[] {
  const terms = getLeaseTermReference().types[c.leaseType];
  const warnings: LeaseWarning[] = [];
  const landlordApplies = c.endDate === null || terms.landlordMinimumAppliesToFixedTerm;
  if (landlordApplies && c.effectiveNoticeMonths.landlord < terms.minLandlordNoticeMonths.value) {
    warnings.push({
      code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
      legalRef: terms.minLandlordNoticeMonths.legalRef,
      params: {
        leaseType: c.leaseType,
        party: 'landlord',
        months: c.effectiveNoticeMonths.landlord,
        minimumMonths: terms.minLandlordNoticeMonths.value
      }
    });
  }
  if (c.effectiveNoticeMonths.tenant < terms.minTenantNoticeMonths.value) {
    warnings.push({
      code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
      legalRef: terms.minTenantNoticeMonths.legalRef,
      params: {
        leaseType: c.leaseType,
        party: 'tenant',
        months: c.effectiveNoticeMonths.tenant,
        minimumMonths: terms.minTenantNoticeMonths.value
      }
    });
  }
  const minRenewal = terms.minRenewalTermMonths;
  if (minRenewal && c.renewalTermMonths !== null && c.renewalTermMonths < minRenewal.value) {
    warnings.push({
      code: 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM',
      legalRef: minRenewal.legalRef,
      params: { leaseType: c.leaseType, months: c.renewalTermMonths, minimumMonths: minRenewal.value }
    });
  }
  return warnings;
}

export function toEndingTerms(c: LeaseEndingCandidate) {
  return {
    leaseId: c.leaseId,
    leaseType: c.leaseType,
    durationMonths: c.durationMonths,
    openEnded: c.endDate === null,
    renewalMode: c.renewalMode,
    renewalTermMonths: c.renewalTermMonths,
    landlordNoticeMonths: c.landlordNoticeMonths,
    tenantNoticeMonths: c.tenantNoticeMonths,
    effectiveLandlordNoticeMonths: c.termDates.effectiveNoticeMonths.landlord,
    effectiveTenantNoticeMonths: c.termDates.effectiveNoticeMonths.tenant,
    terminationClause: c.terminationClause,
    operationStartDate: dayOrNull(c.operationStartDate),
    computed: {
      daysRemaining: c.termDates.daysRemaining,
      noticeDeadline: dayOrNull(c.termDates.noticeDeadline),
      renewalRequestDeadline: dayOrNull(c.termDates.renewalRequestDeadline),
      landlordResponseDeadline: dayOrNull(c.termDates.landlordResponseDeadline),
      renewalsCount: c.renewalsCount,
      situation: c.situation,
      expectedAction: c.expectedAction,
      keysReturnedAt: c.keysReturnedAt ? c.keysReturnedAt.toISOString() : null,
      holdingOver: c.situation === 'HOLDING_OVER'
    },
    ownerInstruction: c.ownerInstruction
      ? {
          value: c.ownerInstruction.value,
          forEndDate: toIsoDay(c.ownerInstruction.forEndDate),
          at: (c.ownerInstruction.at ?? c.ownerInstruction.forEndDate).toISOString(),
          note: c.ownerInstruction.note
        }
      : null,
    warnings: computeEndingTermsWarnings({
      leaseType: c.leaseType,
      endDate: c.endDate,
      renewalTermMonths: c.renewalTermMonths,
      effectiveNoticeMonths: c.termDates.effectiveNoticeMonths
    }),
    referenceVersion: CURRENT_LEASE_TERM_REFERENCE
  };
}

async function loadOne(
  tenantId: string,
  leaseId: string,
  options: Pick<LoadLeaseEndingCandidatesOptions, 'today'> = {}
): Promise<LeaseEndingCandidate> {
  const { candidates } = await loadLeaseEndingCandidates(tenantId, {
    today: options.today,
    leaseWhere: { id: leaseId },
    includeArchived: true
  });
  const found = candidates[0];
  if (!found) throw new NotFoundError('Bail introuvable.');
  return found;
}

export async function getLeaseEndingTerms(tenantId: string, leaseId: string, options: { today?: Date } = {}) {
  return toEndingTerms(await loadOne(tenantId, leaseId, options));
}

/** Charge utile d'audit des conditions de fin de bail : aucune donnée personnelle, aucun texte libre. */
function endingTermsAuditPayload(body: UpdateEndingTermsBody): Record<string, unknown> {
  const { ownerInstruction, terminationClause, ...rest } = body;
  const payload: Record<string, unknown> = { fields: Object.keys(body), ...rest };
  if (terminationClause !== undefined) payload.terminationClause = terminationClause;
  if (ownerInstruction !== undefined)
    payload.ownerInstruction = ownerInstruction === null ? null : ownerInstruction.value;
  return payload;
}

const dayDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

export async function updateLeaseEndingTerms(
  tenantId: string,
  leaseId: string,
  body: UpdateEndingTermsBody,
  actorUserId: string,
  options: { today?: Date } = {}
) {
  const data: Prisma.RentalLeaseUncheckedUpdateInput = {};
  if (body.leaseType !== undefined) data.lease_type = body.leaseType;
  if (body.durationMonths !== undefined) data.duration_months = body.durationMonths;
  if (body.renewalMode !== undefined) data.renewal_mode = body.renewalMode;
  if (body.renewalTermMonths !== undefined) data.renewal_term_months = body.renewalTermMonths;
  if (body.landlordNoticeMonths !== undefined) data.landlord_notice_months = body.landlordNoticeMonths;
  if (body.tenantNoticeMonths !== undefined) data.tenant_notice_months = body.tenantNoticeMonths;
  if (body.terminationClause !== undefined) data.termination_clause = body.terminationClause;
  if (body.operationStartDate !== undefined) {
    data.operation_start_date = body.operationStartDate === null ? null : dayDate(body.operationStartDate);
  }

  await prisma.$transaction(async tx => {
    // Écriture liée à un bail : bail introuvable / d'une autre agence = 404, clos = 409.
    await assertLeaseWritable(tx, tenantId, leaseId);
    const before = await tx.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: {
        lease_type: true,
        duration_months: true,
        renewal_mode: true,
        renewal_term_months: true,
        landlord_notice_months: true,
        tenant_notice_months: true,
        termination_clause: true,
        operation_start_date: true,
        end_date: true,
        owner_instruction: true
      }
    });
    if (!before) throw new NotFoundError('Bail introuvable.');

    if (body.ownerInstruction !== undefined) {
      if (body.ownerInstruction === null) {
        data.owner_instruction = null;
        data.owner_instruction_end_date = null;
        data.owner_instruction_at = null;
        data.owner_instruction_note = null;
      } else {
        if (!before.end_date) {
          throw new BadRequestError("Ce bail n'a pas de date de fin : aucune instruction n'est possible.");
        }
        data.owner_instruction = body.ownerInstruction.value;
        data.owner_instruction_end_date = before.end_date;
        data.owner_instruction_at = new Date();
        data.owner_instruction_note = body.ownerInstruction.note ?? null;
      }
    }

    await tx.rentalLease.update({ where: { id: leaseId, tenant_id: tenantId }, data });

    const diff: Record<string, { before: unknown; after: unknown }> = {};
    for (const [key, after] of Object.entries(data)) {
      // La note de l'instruction est un texte libre : jamais dans le journal.
      if (key === 'owner_instruction_note') continue;
      diff[key] = { before: (before as Record<string, unknown>)[key] ?? null, after: after ?? null };
    }

    // Dans la transaction de l'écriture : valeurs d'énumération, nombres et dates seulement.
    await recordAuditEvent(tx, {
      actorUserId,
      tenantId,
      actionKey: AuditActionKey.RENTAL_LEASE_ENDING_TERMS_UPDATED,
      entityType: 'RENTAL_LEASE',
      entityId: leaseId,
      payload: endingTermsAuditPayload(body),
      changes: diff
    });
  });

  return getLeaseEndingTerms(tenantId, leaseId, options);
}

// ---------------------------------------------------------------------------
// Modification en masse
// ---------------------------------------------------------------------------

export type BulkSkipReason = 'NOT_FOUND' | 'LEASE_CLOSED' | 'NOT_ACTIVE';

export async function bulkUpdateEndingTerms(tenantId: string, body: BulkEndingTermsBody, actorUserId: string) {
  const found = await prisma.rentalLease.findMany({
    where: { tenant_id: tenantId, id: { in: body.leaseIds } },
    select: { id: true, status: true, closed_at: true }
  });
  const byId = new Map(found.map(l => [l.id, l]));

  const eligible: string[] = [];
  const skipped: Array<{ leaseId: string; reason: BulkSkipReason }> = [];
  for (const leaseId of body.leaseIds) {
    const lease = byId.get(leaseId);
    if (!lease) skipped.push({ leaseId, reason: 'NOT_FOUND' });
    else if (lease.closed_at) skipped.push({ leaseId, reason: 'LEASE_CLOSED' });
    else if (lease.status !== 'ACTIVE' && lease.status !== 'SUSPENDED') skipped.push({ leaseId, reason: 'NOT_ACTIVE' });
    else eligible.push(leaseId);
  }

  let updated = 0;
  if (eligible.length > 0) {
    updated = await prisma.$transaction(async tx => {
      const result = await tx.rentalLease.updateMany({
        where: { tenant_id: tenantId, id: { in: eligible }, closed_at: null, status: { in: ['ACTIVE', 'SUSPENDED'] } },
        data: {
          renewal_mode: body.renewalMode,
          ...(body.renewalTermMonths !== undefined ? { renewal_term_months: body.renewalTermMonths } : {})
        }
      });
      await recordAuditEvent(tx, {
        actorUserId,
        tenantId,
        actionKey: AuditActionKey.RENTAL_LEASE_ENDING_TERMS_UPDATED,
        entityType: 'RENTAL_LEASE_ENDING_TERMS_BULK',
        entityId: tenantId,
        payload: {
          bulk: true,
          leaseIds: eligible,
          renewalMode: body.renewalMode,
          renewalTermMonths: body.renewalTermMonths ?? null
        }
      });
      return result.count;
    });
  }
  return { updated, skipped };
}

// ---------------------------------------------------------------------------
// Réglages d'agence
// ---------------------------------------------------------------------------

function settingsResponse(settings: LeaseEndingSettingsValues, isDefault: boolean, updatedAt: Date | null) {
  return {
    settings,
    isDefault,
    warnings: settingsWarnings(settings, getLeaseTermReference()),
    updatedAt: updatedAt ? updatedAt.toISOString() : null
  };
}

export async function getLeaseEndingSettingsData(tenantId: string) {
  const r = await getLeaseEndingSettings(tenantId);
  return settingsResponse(r.settings, r.isDefault, r.updatedAt);
}

export async function updateLeaseEndingSettings(
  tenantId: string,
  settings: LeaseEndingSettingsValues,
  actorUserId: string
) {
  const columns = {
    autoTacitRenewal: settings.autoTacitRenewal,
    alertDaysBefore: settings.alertDaysBefore,
    weeklyOverdueAlert: settings.weeklyOverdueAlert,
    noticeDeadlineAlertDays: settings.noticeDeadlineAlertDays,
    alertTenant: settings.alertTenant,
    alertOwner: settings.alertOwner,
    weeklyDigestEnabled: settings.weeklyDigestEnabled,
    weeklyDigestWeekday: settings.weeklyDigestWeekday,
    retentionYears: settings.retentionYears,
    formalNoticeDays: settings.formalNoticeDays,
    depositRefundAlertDays: settings.depositRefundAlertDays,
    habitationLandlordNoticeMonths: settings.noticeMonths.HABITATION.landlord,
    habitationTenantNoticeMonths: settings.noticeMonths.HABITATION.tenant,
    professionalLandlordNoticeMonths: settings.noticeMonths.PROFESSIONAL.landlord,
    professionalTenantNoticeMonths: settings.noticeMonths.PROFESSIONAL.tenant,
    otherLandlordNoticeMonths: settings.noticeMonths.OTHER.landlord,
    otherTenantNoticeMonths: settings.noticeMonths.OTHER.tenant,
    updatedByUserId: actorUserId
  };
  const row = await prisma.$transaction(async tx => {
    const saved = await tx.rentalLeaseEndingSettings.upsert({
      where: { tenantId },
      create: { tenantId, ...columns },
      update: columns
    });
    // Réglages : nombres, booléens et listes de jours seulement, aucun texte libre.
    await recordAuditEvent(tx, {
      actorUserId,
      tenantId,
      actionKey: AuditActionKey.RENTAL_LEASE_ENDING_SETTINGS_UPDATED,
      entityType: 'RENTAL_LEASE_ENDING_SETTINGS',
      entityId: saved.id,
      payload: { settings: settings as unknown as Record<string, unknown> }
    });
    return saved;
  });

  return settingsResponse(rowToSettings(row), false, row.updatedAt);
}
