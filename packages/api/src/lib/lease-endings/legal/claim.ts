/**
 * Créance courante d'un bail (spec 053, lot 3, contracts.md §4).
 *
 * Calcul en centimes entiers (jamais de flottant sur un total), sortie en chaînes
 * décimales à 2 chiffres (« 150000.00 »). Un seul accès pour les échéances
 * (`findMany` avec `select`) et un pour les frais du dossier.
 *
 * `computeLegalClaimDetail` est l'unique calcul de la créance (montants en centimes, lignes
 * détaillées) ; `computeLegalClaim` n'en est que l'adaptateur en chaînes. Les documents de
 * fin de bail passent par le détail (`documents/context-helpers.ts`), jamais par un second calcul.
 */
import type { PrismaTransactionClient } from '../../../utils/database';

export interface ClaimBreakdownView {
  rent: string;
  charges: string;
  penalties: string;
  occupancyIndemnities: string;
  costs: string;
  total: string;
}

export interface ClaimLineDetail {
  kind: 'RENT' | 'OCCUPANCY_INDEMNITY';
  periodYear: number | null;
  /** 1 à 12. */
  periodMonth: number | null;
  dueDate: Date | null;
  /** Restant dû sur l'échéance (loyer, charges et pénalités), en centimes, strictement positif. */
  remainingCents: number;
  currency: string | null;
}

export interface ClaimCostLineDetail {
  label: string;
  /** Montant à récupérer moins récupéré, en centimes, strictement positif. */
  remainingCents: number;
  currency: string | null;
}

export interface ClaimDetail {
  rentCents: number;
  chargesCents: number;
  penaltiesCents: number;
  occupancyIndemnitiesCents: number;
  costsCents: number;
  totalCents: number;
  /** Devise de la dernière échéance non soldée, `null` s'il n'y en a aucune. */
  currency: string | null;
  /** Une ligne par échéance non soldée, de la plus ancienne à la plus récente. */
  lines: ClaimLineDetail[];
  /** Frais de procédure à récupérer, non récupérés, du plus ancien au plus récent. */
  costLines: ClaimCostLineDetail[];
}

type DecimalLike = { toString(): string } | string | number | null | undefined;

/** Montant décimal (Prisma `Decimal`, chaîne ou nombre) vers des centimes entiers. */
export function toCents(value: DecimalLike): number {
  if (value === null || value === undefined) return 0;
  const n = Number(value.toString());
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

/** Centimes entiers vers « 150000.00 ». */
export function centsToMoney(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const numberOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

/**
 * Créance courante : échéances non annulées et déjà exigibles (`due_date` ≤ jour courant
 * UTC inclus, indemnités d'occupation comprises) du bail (agence ET bail), partie non
 * soldée (dû − payé, ignorée si ≤ 0), ventilée en loyer, charges et pénalités ;
 * les échéances `OCCUPANCY_INDEMNITY` vont tout entières dans `occupancyIndemnities` ;
 * `costs` = frais du dossier (si `legalCaseId`) à récupérer auprès du locataire,
 * moins ce qui est déjà récupéré, jamais négatif.
 *
 * Règle d'imputation d'un règlement : d'abord sur le loyer, puis sur les charges
 * (service + autres frais), puis sur les pénalités. Elle ne change que la
 * ventilation, jamais le total. Règle retenue par instruction du lot 3 (hypothèse
 * métier signalée au rapport) : le principal est soldé avant l'accessoire.
 */
export async function computeLegalClaimDetail(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  opts: { legalCaseId?: string | null; asOf?: Date } = {}
): Promise<ClaimDetail> {
  // Seules les échéances exigibles comptent (même règle que `amountDueAt` : une date
  // d'échéance future ne doit rien). Le bail génère ses échéances à l'avance ; le jour
  // courant (UTC) est inclus, d'où la borne en fin de journée.
  const asOf = opts.asOf ?? new Date();
  const endOfToday = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate(), 23, 59, 59, 999));
  const installments = await client.rentalInstallment.findMany({
    where: { tenant_id: tenantId, lease_id: leaseId, status: { not: 'CANCELED' }, due_date: { lte: endOfToday } },
    orderBy: [{ due_date: 'asc' }],
    select: {
      kind: true,
      period_year: true,
      period_month: true,
      due_date: true,
      currency: true,
      amount_rent: true,
      amount_service: true,
      amount_other_fees: true,
      penalty_amount: true,
      amount_paid: true
    }
  });

  let rent = 0;
  let charges = 0;
  let penalties = 0;
  let occupancy = 0;
  let currency: string | null = null;
  const lines: ClaimLineDetail[] = [];

  for (const inst of installments) {
    const dueRent = toCents(inst.amount_rent);
    const dueCharges = toCents(inst.amount_service) + toCents(inst.amount_other_fees);
    const duePenalties = toCents(inst.penalty_amount);
    const paid = toCents(inst.amount_paid);
    const remaining = dueRent + dueCharges + duePenalties - paid;
    if (remaining <= 0) continue;

    const instCurrency = inst.currency ? String(inst.currency) : null;
    currency = instCurrency ?? currency;
    const isIndemnity = inst.kind === 'OCCUPANCY_INDEMNITY';
    lines.push({
      kind: isIndemnity ? 'OCCUPANCY_INDEMNITY' : 'RENT',
      periodYear: numberOrNull(inst.period_year),
      periodMonth: numberOrNull(inst.period_month),
      dueDate: inst.due_date ?? null,
      remainingCents: remaining,
      currency: instCurrency
    });

    if (isIndemnity) {
      occupancy += remaining;
      continue;
    }

    // Imputation : loyer, puis charges, puis pénalités (voir ci-dessus).
    let left = paid;
    const onRent = Math.min(left, dueRent);
    left -= onRent;
    const onCharges = Math.min(left, dueCharges);
    left -= onCharges;
    const onPenalties = Math.min(left, duePenalties);

    rent += dueRent - onRent;
    charges += dueCharges - onCharges;
    penalties += duePenalties - onPenalties;
  }

  let costs = 0;
  const costLines: ClaimCostLineDetail[] = [];
  if (opts.legalCaseId) {
    const rows = await client.legalCaseCost.findMany({
      where: { tenantId, legalCaseId: opts.legalCaseId, recoverableFromTenant: true },
      orderBy: [{ incurredOn: 'asc' }],
      select: { label: true, amount: true, recoveredAmount: true, currency: true }
    });
    for (const row of rows) {
      const remaining = Math.max(0, toCents(row.amount) - toCents(row.recoveredAmount));
      if (remaining <= 0) continue;
      costs += remaining;
      costLines.push({
        label: String(row.label),
        remainingCents: remaining,
        currency: row.currency ? String(row.currency) : null
      });
    }
  }

  return {
    rentCents: rent,
    chargesCents: charges,
    penaltiesCents: penalties,
    occupancyIndemnitiesCents: occupancy,
    costsCents: costs,
    totalCents: rent + charges + penalties + occupancy + costs,
    currency,
    lines,
    costLines
  };
}

/** Créance courante en chaînes décimales (« 150000.00 »), adaptateur de `computeLegalClaimDetail`. */
export async function computeLegalClaim(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  opts: { legalCaseId?: string | null; asOf?: Date } = {}
): Promise<ClaimBreakdownView> {
  const detail = await computeLegalClaimDetail(client, tenantId, leaseId, opts);
  return {
    rent: centsToMoney(detail.rentCents),
    charges: centsToMoney(detail.chargesCents),
    penalties: centsToMoney(detail.penaltiesCents),
    occupancyIndemnities: centsToMoney(detail.occupancyIndemnitiesCents),
    costs: centsToMoney(detail.costsCents),
    total: centsToMoney(detail.totalCents)
  };
}
