/**
 * Indicateurs de fin de bail (spec 053, lot 8, contracts.md §8) — LECTURE SEULE.
 *
 * Définitions retenues (hypothèses métier prudentes, signalées au rapport) :
 *
 *  - Jour courant : jour UTC de `options.today` (défaut : maintenant). Fenêtre de 90 jours :
 *    `resolvePeriod({ period: '90d' }, today)` du service du tableau « Fins de bail ».
 *  - Périmètre des baux : EXACTEMENT celui du tableau « Fins de bail » sur 90 jours (même
 *    superset en base, puis `isInPerimeter` en mémoire). Le plafond de 5 000 baux et son
 *    message viennent du chargeur de faits et remontent tels quels.
 *  - Devise : `currency` est la devise la plus fréquente des baux du périmètre (égalité :
 *    ordre alphabétique ; repli « FCFA »). Les montants d'une autre devise ne sont jamais
 *    additionnés ni convertis : ils sont exclus. Une seule devise pour toute la réponse.
 *  - rentAtRisk90d : somme du loyer MENSUEL (loyer du bail ramené au mois selon la
 *    périodicité : MONTHLY x1, QUARTERLY /3, SEMIANNUAL /6, ANNUAL /12, en Decimal) des baux
 *    du périmètre dont la situation est dans `AT_RISK_SITUATIONS`.
 *  - renewalRate12m : renouvelés / (renouvelés + partis) x 100, une décimale, sur
 *    [aujourd'hui - 12 mois, aujourd'hui] ; renouvelés = événements RENEWAL à date d'effet
 *    dans la fenêtre ; partis = baux ENDED dont la fin tombe dans la fenêtre (archivés
 *    compris). `null` si le dénominateur est nul.
 *  - plannedVacancyDays90d : pour chaque BIEN (dédoublonné, on garde le départ le plus tôt)
 *    ayant un bail du périmètre dont l'action attendue est ORGANIZE_EXIT avec une date de
 *    départ prévue D : vacance de max(aujourd'hui, D + 1 jour) à aujourd'hui + 90 jours, ou
 *    à la veille du début d'un bail suivant (autre bail du bien, DRAFT, ACTIVE ou SUSPENDED,
 *    commençant après D dans la fenêtre). Jours inclusifs, jamais négatifs ; somme entière.
 *  - avgDepositRefundDays : moyenne, sur les étapes DEPOSIT_REFUND terminées dans les 12
 *    derniers mois, des jours calendaires UTC entre la remise des clés et l'étape terminée
 *    (jamais négatif) ; une décimale ; `null` sans étape. Plafonné à 5 000 étapes.
 *  - Contentieux (seulement avec `canViewLitigation` : sinon AUCUNE requête n'est lancée) :
 *      casesByPhase        dossiers OUVERTS par phase, les 5 phases (0 par défaut) ;
 *      claimInLitigation   somme des créances courantes (`computeLegalClaim`, une seule
 *                          formule) des dossiers ouverts de la devise retenue, en centimes
 *                          entiers ; au plus 1 000 dossiers ouverts ;
 *      avgCaseDurationDays moyenne (clôture - ouverture), jours calendaires, des dossiers
 *                          CLOS dans les 12 derniers mois, une décimale ; `null` sans dossier ;
 *      avgCaseCost         somme des frais (devise retenue) par dossier clos, moyenne par
 *                          dossier clos DE LA DEVISE RETENUE ; `null` s'il n'y en a aucun.
 *  - Isolation : `tenantId` dans chaque requête.
 */
import { Prisma } from '@prisma/client';
import type { LegalCasePhase } from '@prisma/client';
import { BadRequestError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import {
  isInPerimeter,
  perimeterWhere,
  resolvePeriod,
  type ResolvedPeriod
} from '../../../services/lease-endings-service';
import { loadLeaseEndingCandidates, type LeaseEndingCandidate } from '../lease-facts';
import { centsToMoney, computeLegalClaim, toCents } from '../legal/claim';
import type { LeaseSituation } from '../situation';
import { addDaysUtc, addMonthsUtc, diffDaysUtc, startOfUtcDay } from '../term-dates';

export interface LeaseEndingIndicatorsData {
  /** Money « 150000.00 ». */
  rentAtRisk90d: string;
  /** Pourcentage de 0 à 100, une décimale. */
  renewalRate12m: number | null;
  plannedVacancyDays90d: number;
  avgDepositRefundDays: number | null;
  casesByPhase: Partial<Record<LegalCasePhase, number>>;
  claimInLitigation: string | null;
  avgCaseDurationDays: number | null;
  avgCaseCost: string | null;
  currency: string;
}

/** Situations dont le loyer est « à risque » (exclus : reconduit seul, déjà terminés, clos, durée indéterminée). */
export const AT_RISK_SITUATIONS: readonly LeaseSituation[] = [
  'UPCOMING',
  'NOTICE_IN_PROGRESS',
  'OVERDUE',
  'EXIT_IN_PROGRESS',
  'IN_LITIGATION'
];

const DEFAULT_CURRENCY = 'FCFA';
const CHUNK = 500;
const MAX_STEPS = 5000;
const MAX_OPEN_CASES = 1000;
const CLAIM_PARALLEL = 10;
const LEGAL_PHASES: readonly LegalCasePhase[] = ['AMICABLE', 'PRELIMINARY', 'JUDICIAL', 'ENFORCEMENT', 'CLOSING'];
const MONTHS_PER_PERIOD: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12 };

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Partie pure : les baux du périmètre dont la situation est à risque (même règle que le tableau). */
export function selectAtRiskCandidates(inPeriod: LeaseEndingCandidate[]): LeaseEndingCandidate[] {
  return inPeriod.filter(c => AT_RISK_SITUATIONS.includes(c.situation));
}

/** Devise la plus fréquente ; égalité : ordre alphabétique ; repli « FCFA ». */
export function pickDominantCurrency(currencies: string[]): string {
  const counts = new Map<string, number>();
  for (const c of currencies) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best: string | null = null;
  for (const [cur, n] of [...counts.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (best === null || n > (counts.get(best) ?? 0)) best = cur;
  }
  return best ?? DEFAULT_CURRENCY;
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

async function computeRentAtRisk(tenantId: string, atRisk: LeaseEndingCandidate[], currency: string): Promise<string> {
  const ids = atRisk.filter(c => c.currency === currency).map(c => c.leaseId);
  let total = new Prisma.Decimal(0);
  for (const part of chunks(ids, CHUNK)) {
    const rows = await prisma.rentalLease.findMany({
      where: { tenant_id: tenantId, id: { in: part } },
      select: { id: true, rent_amount: true, billing_frequency: true }
    });
    for (const r of rows) {
      const months = MONTHS_PER_PERIOD[r.billing_frequency] ?? 1;
      total = total.plus(new Prisma.Decimal(r.rent_amount).div(months));
    }
  }
  return total.toDecimalPlaces(2).toFixed(2);
}

async function computeRenewalRate(tenantId: string, today: Date): Promise<number | null> {
  const from = addMonthsUtc(today, -12);
  const until = addDaysUtc(today, 1);
  const [renewed, left] = await Promise.all([
    prisma.leaseEvent.count({
      where: { tenantId, type: 'RENEWAL', effectiveDate: { gte: from, lt: until } }
    }),
    prisma.rentalLease.count({
      where: { tenant_id: tenantId, status: 'ENDED', end_date: { gte: from, lt: until } }
    })
  ]);
  const denominator = renewed + left;
  return denominator === 0 ? null : round1((renewed / denominator) * 100);
}

async function computePlannedVacancy(
  tenantId: string,
  inPeriod: LeaseEndingCandidate[],
  period: ResolvedPeriod,
  today: Date
): Promise<number> {
  // Un départ prévu par bien : le plus tôt.
  const departures = new Map<string, { leaseId: string; departure: Date }>();
  for (const c of inPeriod) {
    if (c.expectedAction.code !== 'ORGANIZE_EXIT' || !c.expectedAction.deadline) continue;
    const departure = new Date(`${c.expectedAction.deadline}T00:00:00.000Z`);
    const known = departures.get(c.property.id);
    if (!known || departure < known.departure) departures.set(c.property.id, { leaseId: c.leaseId, departure });
  }
  if (departures.size === 0) return 0;

  const windowEnd = period.to;
  let totalDays = 0;
  for (const part of chunks([...departures.keys()], CHUNK)) {
    const earliest = part.reduce(
      (min, id) => {
        const d = (departures.get(id) as { departure: Date }).departure;
        return d < min ? d : min;
      },
      (departures.get(part[0]) as { departure: Date }).departure
    );
    const successors = await prisma.rentalLease.findMany({
      where: {
        tenant_id: tenantId,
        property_id: { in: part },
        status: { in: ['DRAFT', 'ACTIVE', 'SUSPENDED'] },
        start_date: { gt: earliest, lt: addDaysUtc(windowEnd, 1) }
      },
      select: { id: true, property_id: true, start_date: true }
    });
    for (const propertyId of part) {
      const { leaseId, departure } = departures.get(propertyId) as { leaseId: string; departure: Date };
      const from = addDaysUtc(departure, 1) > today ? addDaysUtc(departure, 1) : today;
      let end = windowEnd;
      for (const s of successors) {
        if (s.property_id !== propertyId || s.id === leaseId) continue;
        const start = startOfUtcDay(s.start_date);
        if (start <= departure || start > windowEnd) continue;
        const eve = addDaysUtc(start, -1);
        if (eve < end) end = eve;
      }
      totalDays += Math.max(0, diffDaysUtc(end, from) + 1);
    }
  }
  return totalDays;
}

async function computeAvgDepositRefundDays(tenantId: string, today: Date): Promise<number | null> {
  const steps = await prisma.leaseExitStep.findMany({
    where: {
      tenantId,
      code: 'DEPOSIT_REFUND',
      status: 'DONE',
      doneAt: { gte: addMonthsUtc(today, -12), lt: addDaysUtc(today, 1) },
      exit: { tenantId, keysReturnedAt: { not: null } }
    },
    select: { doneAt: true, exit: { select: { keysReturnedAt: true } } },
    take: MAX_STEPS
  });
  const days: number[] = [];
  for (const s of steps) {
    if (!s.doneAt || !s.exit.keysReturnedAt) continue;
    days.push(Math.max(0, diffDaysUtc(s.doneAt, s.exit.keysReturnedAt)));
  }
  if (days.length === 0) return null;
  return round1(days.reduce((a, b) => a + b, 0) / days.length);
}

async function computeCasesByPhase(tenantId: string): Promise<Partial<Record<LegalCasePhase, number>>> {
  const groups = await prisma.legalCase.groupBy({
    by: ['phase'],
    where: { tenantId, status: 'OPEN' },
    _count: { _all: true }
  });
  const out: Partial<Record<LegalCasePhase, number>> = {};
  for (const p of LEGAL_PHASES) out[p] = 0;
  for (const g of groups) out[g.phase] = g._count._all;
  return out;
}

async function computeClaimInLitigation(tenantId: string, currency: string, today: Date): Promise<string> {
  const cases = await prisma.legalCase.findMany({
    where: { tenantId, status: 'OPEN' },
    select: { id: true, leaseId: true, lease: { select: { currency: true } } },
    take: MAX_OPEN_CASES + 1
  });
  if (cases.length > MAX_OPEN_CASES) {
    throw new BadRequestError('Trop de dossiers ouverts pour calculer cet indicateur.');
  }
  const inCurrency = cases.filter(c => c.lease.currency === currency);
  let cents = 0;
  for (const part of chunks(inCurrency, CLAIM_PARALLEL)) {
    const claims = await Promise.all(
      part.map(c => computeLegalClaim(prisma, tenantId, c.leaseId, { legalCaseId: c.id, asOf: today }))
    );
    for (const claim of claims) cents += toCents(claim.total);
  }
  return centsToMoney(cents);
}

async function computeClosedCaseIndicators(
  tenantId: string,
  currency: string,
  today: Date
): Promise<{ avgCaseDurationDays: number | null; avgCaseCost: string | null }> {
  const closed = await prisma.legalCase.findMany({
    where: {
      tenantId,
      status: 'CLOSED',
      closedAt: { gte: addMonthsUtc(today, -12), lt: addDaysUtc(today, 1) }
    },
    select: { id: true, openedAt: true, closedAt: true, lease: { select: { currency: true } } },
    take: MAX_STEPS
  });
  if (closed.length === 0) return { avgCaseDurationDays: null, avgCaseCost: null };

  const durations = closed.map(c => Math.max(0, diffDaysUtc(c.closedAt as Date, c.openedAt)));
  const avgCaseDurationDays = round1(durations.reduce((a, b) => a + b, 0) / durations.length);

  const sameCurrency = closed.filter(c => c.lease.currency === currency);
  if (sameCurrency.length === 0) return { avgCaseDurationDays, avgCaseCost: null };
  let cents = 0;
  for (const part of chunks(
    sameCurrency.map(c => c.id),
    CHUNK
  )) {
    const costs = await prisma.legalCaseCost.findMany({
      where: { tenantId, legalCaseId: { in: part }, currency },
      select: { amount: true }
    });
    for (const cost of costs) cents += toCents(cost.amount);
  }
  return { avgCaseDurationDays, avgCaseCost: centsToMoney(Math.round(cents / sameCurrency.length)) };
}

export async function computeLeaseEndingIndicators(
  tenantId: string,
  options: { canViewLitigation: boolean; today?: Date }
): Promise<LeaseEndingIndicatorsData> {
  const today = startOfUtcDay(options.today ?? new Date());
  const period = resolvePeriod({ period: '90d' }, today);
  const loaded = await loadLeaseEndingCandidates(tenantId, { today, leaseWhere: perimeterWhere(period, today) });
  const inPeriod = loaded.candidates.filter(c => isInPerimeter(c, period));
  const currency = pickDominantCurrency(inPeriod.map(c => c.currency));

  const [rentAtRisk90d, renewalRate12m, plannedVacancyDays90d, avgDepositRefundDays] = await Promise.all([
    computeRentAtRisk(tenantId, selectAtRiskCandidates(inPeriod), currency),
    computeRenewalRate(tenantId, today),
    computePlannedVacancy(tenantId, inPeriod, period, today),
    computeAvgDepositRefundDays(tenantId, today)
  ]);

  const base = {
    rentAtRisk90d,
    renewalRate12m,
    plannedVacancyDays90d,
    avgDepositRefundDays,
    currency
  };
  if (!options.canViewLitigation) {
    return { ...base, casesByPhase: {}, claimInLitigation: null, avgCaseDurationDays: null, avgCaseCost: null };
  }

  const [casesByPhase, claimInLitigation, closedIndicators] = await Promise.all([
    computeCasesByPhase(tenantId),
    computeClaimInLitigation(tenantId, currency, today),
    computeClosedCaseIndicators(tenantId, currency, today)
  ]);
  return { ...base, casesByPhase, claimInLitigation, ...closedIndicators };
}
