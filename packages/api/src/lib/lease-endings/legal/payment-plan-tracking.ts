/**
 * Passe quotidienne « suivi des plans de paiement » (spec 053, tâche quotidienne, contracts.md §9).
 *
 * Lot 3 : à implémenter. Squelette du lot 0 : la signature est figée, la passe
 * ne fait rien et retourne `{ count: 0 }`. Elle sera appelée par
 * `jobs/lease-endings-job.ts`, une agence à la fois, dans son contexte tenant.
 */

export interface PaymentPlanTrackingInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

export async function trackPaymentPlans(_input: PaymentPlanTrackingInput): Promise<{ count: number }> {
  return { count: 0 };
}
