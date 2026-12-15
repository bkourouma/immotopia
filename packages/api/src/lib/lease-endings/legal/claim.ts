/**
 * Créance courante d'un bail (spec 053, lot 3, contracts.md §4).
 *
 * Calcul en centimes entiers (jamais de flottant sur un total), sortie en chaînes
 * décimales à 2 chiffres (« 150000.00 »). Un seul accès pour les échéances
 * (`findMany` avec `select`) et un pour les frais du dossier.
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
export async function computeLegalClaim(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  opts: { legalCaseId?: string | null; asOf?: Date } = {}
): Promise<ClaimBreakdownView> {
  // Seules les échéances exigibles comptent (même règle que `amountDueAt` : une date
  // d'échéance future ne doit rien). Le bail génère ses échéances à l'avance ; le jour
  // courant (UTC) est inclus, d'où la borne en fin de journée.
  const asOf = opts.asOf ?? new Date();
  const endOfToday = new Date(Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate(), 23, 59, 59, 999));
  const installments = await client.rentalInstallment.findMany({
    where: { tenant_id: tenantId, lease_id: leaseId, status: { not: 'CANCELED' }, due_date: { lte: endOfToday } },
    select: {
      kind: true,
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

  for (const inst of installments) {
    const dueRent = toCents(inst.amount_rent);
    const dueCharges = toCents(inst.amount_service) + toCents(inst.amount_other_fees);
    const duePenalties = toCents(inst.penalty_amount);
    const paid = toCents(inst.amount_paid);
    const remaining = dueRent + dueCharges + duePenalties - paid;
    if (remaining <= 0) continue;

    if (inst.kind === 'OCCUPANCY_INDEMNITY') {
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
  if (opts.legalCaseId) {
    const rows = await client.legalCaseCost.findMany({
      where: { tenantId, legalCaseId: opts.legalCaseId, recoverableFromTenant: true },
      select: { amount: true, recoveredAmount: true }
    });
    for (const row of rows) costs += Math.max(0, toCents(row.amount) - toCents(row.recoveredAmount));
  }

  const total = rent + charges + penalties + occupancy + costs;
  return {
    rent: centsToMoney(rent),
    charges: centsToMoney(charges),
    penalties: centsToMoney(penalties),
    occupancyIndemnities: centsToMoney(occupancy),
    costs: centsToMoney(costs),
    total: centsToMoney(total)
  };
}
