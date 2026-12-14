/**
 * Passe quotidienne « rappels des échéances de contentieux » (spec 053, tâche quotidienne, contracts.md §9).
 *
 * Lot 3 : à implémenter. Squelette du lot 0 : la signature est figée, la passe
 * ne fait rien et retourne `{ count: 0 }`. Elle sera appelée par
 * `jobs/lease-endings-job.ts`, une agence à la fois, dans son contexte tenant.
 */

export interface LegalRemindersInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

export async function remindLegalDeadlines(_input: LegalRemindersInput): Promise<{ count: number }> {
  return { count: 0 };
}
