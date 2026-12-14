/**
 * Passe quotidienne « termes des baux » (spec 053, contracts.md §9, passe 2).
 *
 * Lot 1 : à implémenter (H1 reconduction tacite, H3 bail échu, H4 bail résilié
 * arrivé à `end_date`). Squelette du lot 0 : la signature est figée, la passe
 * ne fait rien. Seule passe au rapport étendu : le job agrège `renewed`,
 * `ended` et `blocked`.
 */

export interface ProcessLeaseTermsInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

export interface ProcessLeaseTermsResult {
  count: number;
  renewed: number;
  ended: number;
  blocked: number;
}

export async function processLeaseTerms(_input: ProcessLeaseTermsInput): Promise<ProcessLeaseTermsResult> {
  return { count: 0, renewed: 0, ended: 0, blocked: 0 };
}
