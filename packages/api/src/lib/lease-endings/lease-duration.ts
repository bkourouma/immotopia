/**
 * Durée d'un bail en mois (spec 053, partie A). PUR.
 *
 * Règle commune (regles-lots.md §5, contracts.md §11) : mois entiers entre le
 * début et le LENDEMAIN de la fin ; un bail du 1er janvier au 31 décembre compte
 * 12 mois. Un bail sans date de fin est à durée indéterminée : `null`.
 * Un bail plus court qu'un mois entier compte 1 mois (jamais 0).
 */
import { addDaysUtc, startOfUtcDay } from './term-dates';

export function computeDurationMonths(startDate: Date, endDate: Date | null | undefined): number | null {
  if (!endDate) return null;
  const start = startOfUtcDay(startDate);
  const endExclusive = addDaysUtc(endDate, 1);
  let months =
    (endExclusive.getUTCFullYear() - start.getUTCFullYear()) * 12 + (endExclusive.getUTCMonth() - start.getUTCMonth());
  if (endExclusive.getUTCDate() < start.getUTCDate()) months -= 1;
  return Math.max(1, months);
}
