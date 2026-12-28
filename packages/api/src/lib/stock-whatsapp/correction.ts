/**
 * Écart entre le total proposé à partir d'une photo et la quantité tapée par le
 * chef (lot 041, spec W15). Fonctions pures, partagées par le moteur (alerte) et
 * la vue des captures d'un inventaire.
 */

/**
 * `|confirmé − proposé| / proposé × 100`, à 1 décimale. `null` si l'une des deux
 * quantités est absente ou non finie, ou si le total proposé n'est pas positif.
 */
export function computeCorrectionPercent(
  proposedTotal: number | null | undefined,
  confirmedQuantity: number | null | undefined
): number | null {
  if (typeof proposedTotal !== 'number' || !Number.isFinite(proposedTotal) || proposedTotal <= 0) return null;
  if (typeof confirmedQuantity !== 'number' || !Number.isFinite(confirmedQuantity)) return null;
  return Math.round((Math.abs(confirmedQuantity - proposedTotal) / proposedTotal) * 1000) / 10;
}

/** Vrai quand l'écart atteint le seuil de l'agence (seuil nul : désactivé). */
export function isCorrectionFlagged(percent: number | null, threshold: number | null): boolean {
  return percent !== null && threshold !== null && threshold > 0 && percent >= threshold;
}
