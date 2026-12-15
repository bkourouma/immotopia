/**
 * Décompte de sortie (spec 053, contracts.md §3, étape FINAL_STATEMENT).
 *
 * Aucun calcul inventé : le décompte provisoire reprend `getFinalSettlement`
 * (lib/lease-lifecycle/service.ts, non modifié). Pas de pénalité, d'intérêt
 * ni de prorata ajoutés ici. Les montants circulent en `Money` ; les sommes
 * se font en centimes entiers.
 */
import { NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import { getFinalSettlement } from '../../lease-lifecycle/service';
import { centsToMoney, moneyToCents, numberToMoney, storedMoneyToCents } from './money';

export interface FinalStatementDeduction {
  label: string;
  amount: string;
  source: 'INSPECTION' | 'MANUAL';
}

export interface FinalStatement {
  depositHeld: string;
  arrears: string;
  deductions: FinalStatementDeduction[];
  deductionsTotal: string;
  /** > 0 : à restituer ; < 0 : dû par le locataire. */
  balance: string;
  currency: string;
  computedAt: string;
}

export interface ManualDeduction {
  label: string;
  amount: string;
}

/**
 * Décompte courant : dépôt détenu, arriérés et retenues de l'état des lieux
 * de sortie, tels que `getFinalSettlement` les calcule. `balance` est son
 * `balanceToRefund`. La devise est celle du bail (lue par agence).
 */
export async function computeProvisionalStatement(
  tenantId: string,
  leaseId: string,
  now: Date = new Date()
): Promise<FinalStatement> {
  const settlement = await getFinalSettlement(tenantId, leaseId);
  const lease = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { currency: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');

  return {
    depositHeld: numberToMoney(settlement.depositHeld),
    arrears: numberToMoney(settlement.arrears),
    deductions: settlement.deductions.map(deduction => ({
      label: deduction.label,
      amount: numberToMoney(deduction.amount),
      source: 'INSPECTION' as const
    })),
    deductionsTotal: numberToMoney(settlement.deductionsTotal),
    balance: numberToMoney(settlement.balanceToRefund),
    currency: lease.currency,
    computedAt: now.toISOString()
  };
}

/**
 * Décompte à figer : le provisoire plus les retenues manuelles (source
 * `MANUAL`). Pur. `deductionsTotal` et `balance` sont recalculés en centimes :
 * balance = dépôt détenu − arriérés − total des retenues. Négatif autorisé
 * (somme due par le locataire). `computedAt` et `currency` sont conservés.
 */
export function buildLockedStatement(provisional: FinalStatement, manualDeductions: ManualDeduction[]): FinalStatement {
  const deductions: FinalStatementDeduction[] = [
    ...provisional.deductions.map(deduction => ({
      label: deduction.label,
      amount: deduction.amount,
      source: deduction.source
    })),
    ...manualDeductions.map(deduction => ({
      label: deduction.label,
      amount: centsToMoney(moneyToCents(deduction.amount)),
      source: 'MANUAL' as const
    }))
  ];

  const deductionsCents = deductions.reduce((sum, deduction) => sum + storedMoneyToCents(deduction.amount), 0);
  const balanceCents =
    storedMoneyToCents(provisional.depositHeld) - storedMoneyToCents(provisional.arrears) - deductionsCents;

  return {
    depositHeld: provisional.depositHeld,
    arrears: provisional.arrears,
    deductions,
    deductionsTotal: centsToMoney(deductionsCents),
    balance: centsToMoney(balanceCents),
    currency: provisional.currency,
    computedAt: provisional.computedAt
  };
}
