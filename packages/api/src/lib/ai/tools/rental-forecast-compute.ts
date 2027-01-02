import { LeaseEventType, Prisma, RentalBillingFrequency } from '@prisma/client';
import { roundForCurrency } from '../../finance/currency-rounding';
import { buildInstallmentForPeriod, type LeaseForInstallmentBuilding } from '../../finance/installment-builder';
import { effectiveRentAt, withEffectiveAmounts } from '../../lease-lifecycle/effective-rent';

/** Calcul pur de la prévision des encaissements locatifs (aucun accès Prisma). */

export interface ForecastLease extends LeaseForInstallmentBuilding {
  lease_number: string;
  move_out_date: Date | null;
  events: {
    type: LeaseEventType;
    effectiveDate: Date;
    newRent: Prisma.Decimal | null;
    newCharges: Prisma.Decimal | null;
    previousRent: Prisma.Decimal | null;
    previousCharges: Prisma.Decimal | null;
  }[];
}

export interface ForecastInstallment {
  lease_id: string;
  period_year: number;
  period_month: number;
  currency: string;
  amount_rent: Prisma.Decimal;
  amount_service: Prisma.Decimal;
  amount_other_fees: Prisma.Decimal;
}

export interface ForecastMonth {
  year: number;
  month: number;
  period: string;
}

export interface ForecastAmounts {
  contractual: Prisma.Decimal;
  central: Prisma.Decimal;
  prudent: Prisma.Decimal;
}

export interface ForecastRow extends ForecastAmounts {
  period: string;
  currency: string;
  activeLeases: number;
  endingLeases: number;
}

const CYCLE_MONTHS: Record<RentalBillingFrequency, number> = {
  MONTHLY: 1,
  QUARTERLY: 3,
  SEMIANNUAL: 6,
  ANNUAL: 12
};
const zero = () => new Prisma.Decimal(0);

const MAX_CURRENCY_LENGTH = 10;
const MAX_LEASE_NUMBER_LENGTH = 60;
/** Textes libres : bornés avant de sortir (tableau et modèle). */
export const normalizeCurrency = (currency: string) =>
  (currency === 'FCFA' ? 'XOF' : currency).slice(0, MAX_CURRENCY_LENGTH);
export const shortLeaseNumber = (value: string) => value.slice(0, MAX_LEASE_NUMBER_LENGTH);
const periodOf = (date: Date) => date.toISOString().slice(0, 7);

export function forecastMonths(from: string, count: number): ForecastMonth[] {
  const [year, month] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(year, month - 1 + index, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, period: periodOf(date) };
  });
}

const terminationOf = (lease: ForecastLease) => lease.events.find(event => event.type === LeaseEventType.TERMINATION);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Date après laquelle le bail n'est plus PROJETÉ, ou null (les échéances
 * enregistrées restent dues). Résiliation : la date d'effet (`end_date`, posée
 * par `terminateLease`). Sinon la date de sortie, ignorée si elle suit la fin
 * du bail : la facturation ne lit pas `move_out_date`.
 */
export function departureDate(lease: ForecastLease): Date | null {
  const termination = terminationOf(lease);
  if (termination) return lease.end_date ?? termination.effectiveDate;
  const moveOut = lease.move_out_date;
  if (!moveOut || (lease.end_date && dayOf(moveOut) > dayOf(lease.end_date))) return null;
  return moveOut;
}

/** Ni résilié, ni parti avant la fin : seul un tel bail peut être reconduit à son terme. */
function isRenewalCandidate(lease: ForecastLease): boolean {
  if (terminationOf(lease)) return false;
  const { move_out_date: moveOut, end_date: end } = lease;
  return !(moveOut && end && dayOf(moveOut) < dayOf(end));
}

const revisionsOf = (lease: ForecastLease) => lease.events.filter(event => event.type === LeaseEventType.REVISION);

/**
 * Dû d'un bail pour un mois, ou null s'il n'y en a pas. Une échéance
 * enregistrée l'emporte toujours (ce qui est facturé est dû). Sinon la
 * projection réutilise `buildInstallmentForPeriod`, la fonction qui génère les
 * échéances (cycle ancré au début du bail, prorata, montant du bail par période).
 */
function dueFor(
  lease: ForecastLease,
  revisions: ForecastLease['events'],
  month: ForecastMonth,
  until: Date | null,
  existing: ForecastInstallment | undefined
): { amount: Prisma.Decimal; currency: string } | null {
  if (existing) {
    return {
      amount: existing.amount_rent.plus(existing.amount_service).plus(existing.amount_other_fees),
      currency: normalizeCurrency(existing.currency)
    };
  }
  if (periodOf(lease.start_date) > month.period) return null;
  if (until && periodOf(until) < month.period) return null;
  const firstDay = new Date(Date.UTC(month.year, month.month - 1, 1, 12));
  const built = buildInstallmentForPeriod(
    withEffectiveAmounts({ ...lease, end_date: until }, revisions, firstDay),
    month.year,
    month.month
  );
  const amount = built.included ? new Prisma.Decimal(built.data.amount_rent).plus(built.data.amount_service) : zero();
  return { amount, currency: normalizeCurrency(lease.currency) };
}

type RowMap = Map<string, ForecastRow>;

function rowAt(rows: RowMap, period: string, currency: string): ForecastRow {
  const key = `${period}|${currency}`;
  let row = rows.get(key);
  if (!row) {
    row = { period, currency, contractual: zero(), central: zero(), prudent: zero(), activeLeases: 0, endingLeases: 0 };
    rows.set(key, row);
  }
  return row;
}

/** Ajoute un bail aux lignes ; `prudent` reçoit ici le dû sans reconduction, avant taux. */
function addLease(
  rows: RowMap,
  lease: ForecastLease,
  months: ForecastMonth[],
  installments: Map<string, ForecastInstallment>
): void {
  const revisions = revisionsOf(lease);
  const departure = departureDate(lease);
  const firmUntil = departure ?? lease.end_date;
  const candidate = isRenewalCandidate(lease);
  for (const month of months) {
    const existing = installments.get(`${lease.id}|${month.period}`);
    if (candidate && lease.end_date && periodOf(lease.end_date) === month.period) {
      rowAt(rows, month.period, normalizeCurrency(lease.currency)).endingLeases++;
    }
    const renewed = dueFor(lease, revisions, month, departure, existing);
    if (!renewed) continue;
    const row = rowAt(rows, month.period, renewed.currency);
    row.activeLeases++;
    row.contractual = row.contractual.plus(renewed.amount);
    const firm = firmUntil === departure ? renewed : dueFor(lease, revisions, month, firmUntil, existing);
    if (firm) row.prudent = row.prudent.plus(firm.amount);
  }
}

/**
 * Une ligne par mois et par devise. `rates` : taux d'encaissement observé par
 * devise ; une devise sans taux n'est pas minorée.
 */
export function buildForecast(
  leases: ForecastLease[],
  installments: ForecastInstallment[],
  months: ForecastMonth[],
  rates: ReadonlyMap<string, Prisma.Decimal>
): ForecastRow[] {
  const byLeaseMonth = new Map(
    installments.map(item => [
      `${item.lease_id}|${item.period_year}-${String(item.period_month).padStart(2, '0')}`,
      item
    ])
  );
  const rows: RowMap = new Map();
  for (const lease of leases) addLease(rows, lease, months, byLeaseMonth);
  const currencies = [...new Set([...rows.values()].map(row => row.currency))].sort();
  return months.flatMap(month =>
    currencies.map(currency => {
      const row = rowAt(rows, month.period, currency);
      const rate = rates.get(currency) ?? new Prisma.Decimal(1);
      return { ...row, central: row.contractual.times(rate), prudent: row.prudent.times(rate) };
    })
  );
}

export interface CollectionLine {
  currency: string;
  /** Loyer, charges et frais, hors pénalités. */
  expected: Prisma.Decimal;
  paid: Prisma.Decimal;
}

/**
 * Σ payé / Σ attendu par devise, borné à [0, 1]. Le payé est plafonné à
 * l'attendu échéance par échéance : ni pénalités réglées ni trop-perçu ne
 * compensent un impayé. Sans montant attendu : pas de taux.
 */
export function collectionRates(lines: CollectionLine[]): Map<string, Prisma.Decimal> {
  const totals = new Map<string, { expected: Prisma.Decimal; paid: Prisma.Decimal }>();
  for (const line of lines) {
    const currency = normalizeCurrency(line.currency);
    const total = totals.get(currency) ?? { expected: zero(), paid: zero() };
    totals.set(currency, {
      expected: total.expected.plus(line.expected),
      paid: total.paid.plus(Prisma.Decimal.min(line.paid, line.expected))
    });
  }
  const rates = new Map<string, Prisma.Decimal>();
  for (const [currency, { expected, paid }] of totals) {
    if (expected.lte(0)) continue;
    rates.set(currency, Prisma.Decimal.max(0, Prisma.Decimal.min(1, paid.dividedBy(expected))));
  }
  return rates;
}

export function forecastTotals(rows: ForecastRow[]) {
  const totals = new Map<string, ForecastAmounts>();
  for (const row of rows) {
    const total = totals.get(row.currency) ?? { contractual: zero(), central: zero(), prudent: zero() };
    totals.set(row.currency, {
      contractual: total.contractual.plus(row.contractual),
      central: total.central.plus(row.central),
      prudent: total.prudent.plus(row.prudent)
    });
  }
  return [...totals].map(([currency, total]) => ({ currency, ...roundAmounts(total, currency) }));
}

export const roundMoneyValue = (value: Prisma.Decimal, currency: string) =>
  roundForCurrency(value.toNumber(), currency);

export function roundAmounts(amounts: ForecastAmounts, currency: string) {
  return {
    contractual: roundMoneyValue(amounts.contractual, currency),
    central: roundMoneyValue(amounts.central, currency),
    prudent: roundMoneyValue(amounts.prudent, currency)
  };
}

/** Baux dont la fin tombe dans l'horizon, sans aucune donnée personnelle. */
export function endingLeaseItems(leases: ForecastLease[], months: ForecastMonth[]) {
  const first = months[0].period;
  const last = months[months.length - 1].period;
  return leases
    .flatMap(lease => {
      const end = lease.end_date;
      if (!end || !isRenewalCandidate(lease) || periodOf(end) < first || periodOf(end) > last) return [];
      const amounts = effectiveRentAt(lease, revisionsOf(lease), end);
      const monthly = new Prisma.Decimal(amounts.rent)
        .plus(amounts.charges)
        .dividedBy(CYCLE_MONTHS[lease.billing_frequency]);
      return [
        {
          leaseNumber: shortLeaseNumber(lease.lease_number),
          endDate: end.toISOString().slice(0, 10),
          monthlyAmount: roundMoneyValue(monthly, normalizeCurrency(lease.currency)),
          currency: normalizeCurrency(lease.currency)
        }
      ];
    })
    .sort((a, b) => a.endDate.localeCompare(b.endDate) || a.leaseNumber.localeCompare(b.leaseNumber));
}
