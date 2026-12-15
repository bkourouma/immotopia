import { prisma } from '../../../utils/database';
import { currencyLabel, formatDay, formatMoney, roundMoney, toNumber } from './context-helpers';

/**
 * Décompte de la créance d'un bail à une date (spec 053 : « créance courante » = échéances
 * échues non soldées du bail, loyers, charges, pénalités et indemnités d'occupation, plus les
 * frais de procédure à récupérer non récupérés). Calcul en lecture, rien n'est stocké ; les
 * montants viennent des échéances et des frais enregistrés, jamais saisis ni estimés.
 *
 * Règle d'imputation d'un paiement partiel d'échéance : d'abord le loyer, puis les charges,
 * puis les pénalités (le restant dû de chaque nature est donc la part non couverte).
 */

export interface ClaimLine {
  /** « Loyer de septembre 2026 », « Indemnité d'occupation de janvier 2027 »… */
  label: string;
  /** Échéance, « JJ/MM/AAAA ». */
  dueDate: string;
  /** Restant dû sur l'échéance, « 150 000 FCFA ». */
  remaining: string;
}

export interface ClaimBreakdownResult {
  rent: number;
  charges: number;
  penalties: number;
  occupancyIndemnities: number;
  costs: number;
  total: number;
  currency: string;
  /** Une ligne par échéance non soldée, de la plus ancienne à la plus récente. */
  lines: ClaimLine[];
  /** Frais de procédure à récupérer, non récupérés. */
  costLines: Array<{ label: string; remaining: string }>;
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre'
];

/**
 * Créance du bail `leaseId` (de l'agence `tenantId`) à la date `asOf`. Avec `legalCaseId`, y
 * ajoute les frais du dossier à récupérer auprès du locataire.
 */
export async function computeLeaseClaim(
  tenantId: string,
  leaseId: string,
  options: { legalCaseId?: string | null; asOf?: Date } = {}
): Promise<ClaimBreakdownResult> {
  const asOf = options.asOf ?? new Date();
  const installments = (await prisma.rentalInstallment.findMany({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      status: { notIn: ['CANCELED', 'PAID'] },
      due_date: { lte: asOf }
    },
    orderBy: [{ due_date: 'asc' }],
    select: {
      period_year: true,
      period_month: true,
      due_date: true,
      currency: true,
      kind: true,
      amount_rent: true,
      amount_service: true,
      amount_other_fees: true,
      penalty_amount: true,
      amount_paid: true
    }
  })) as Array<Record<string, any>>;

  const result: ClaimBreakdownResult = {
    rent: 0,
    charges: 0,
    penalties: 0,
    occupancyIndemnities: 0,
    costs: 0,
    total: 0,
    currency: 'FCFA',
    lines: [],
    costLines: []
  };

  for (const row of installments) {
    result.currency = currencyLabel(row.currency);
    let paid = toNumber(row.amount_paid);
    const take = (due: number): number => {
      const covered = Math.min(paid, due);
      paid -= covered;
      return roundMoney(due - covered);
    };
    const rent = take(toNumber(row.amount_rent));
    const charges = take(toNumber(row.amount_service) + toNumber(row.amount_other_fees));
    const penalties = take(toNumber(row.penalty_amount));
    const remaining = roundMoney(rent + charges + penalties);
    if (remaining <= 0) continue;
    const isIndemnity = row.kind === 'OCCUPANCY_INDEMNITY';
    if (isIndemnity) result.occupancyIndemnities += rent + charges;
    else {
      result.rent += rent;
      result.charges += charges;
    }
    result.penalties += penalties;
    const period = `${MONTHS[(Number(row.period_month) || 1) - 1]} ${row.period_year}`;
    result.lines.push({
      label: `${isIndemnity ? 'Indemnité d’occupation' : 'Loyer et charges'} de ${period}`,
      dueDate: formatDay(row.due_date),
      remaining: formatMoney(remaining, row.currency)
    });
  }

  if (options.legalCaseId) {
    const costs = (await prisma.legalCaseCost.findMany({
      where: { tenantId, legalCaseId: options.legalCaseId, recoverableFromTenant: true },
      orderBy: [{ incurredOn: 'asc' }],
      select: { label: true, amount: true, recoveredAmount: true, currency: true }
    })) as Array<Record<string, any>>;
    for (const cost of costs) {
      const remaining = roundMoney(toNumber(cost.amount) - toNumber(cost.recoveredAmount));
      if (remaining <= 0) continue;
      result.costs += remaining;
      result.costLines.push({ label: String(cost.label), remaining: formatMoney(remaining, cost.currency) });
    }
  }

  result.rent = roundMoney(result.rent);
  result.charges = roundMoney(result.charges);
  result.penalties = roundMoney(result.penalties);
  result.occupancyIndemnities = roundMoney(result.occupancyIndemnities);
  result.costs = roundMoney(result.costs);
  result.total = roundMoney(
    result.rent + result.charges + result.penalties + result.occupancyIndemnities + result.costs
  );
  return result;
}
