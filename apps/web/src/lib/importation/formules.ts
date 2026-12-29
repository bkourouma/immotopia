/**
 * Protection contre l'injection de formules à l'import et dans ses fichiers.
 * La neutralisation suit la règle commune de `utils/formula-guard`.
 */

import { isFormulaLike, neutralizeFormula } from '../../utils/formula-guard';

const DEBUT_REFUSE = /^[\t\r]|^\s*[=@＝＠]/;

/** Vrai si un tableur exécuterait ce texte comme une formule (règle commune). */
export function commenceParUneFormule(texte: string): boolean {
  return isFormulaLike(texte);
}

/** Préfixe d'une apostrophe toute chaîne qui commence par une formule. */
export function neutraliserFormule<T extends string | number | null | undefined>(valeur: T): T | string {
  if (valeur === null || valeur === undefined) return '';
  return neutralizeFormula(valeur);
}

/**
 * Règle stricte appliquée par les descripteurs à l'import : `=` et `@`
 * (et tabulation / retour chariot) en tête sont refusés ; « - » et « + »
 * restent admis (un titre peut commencer par un tiret, un numéro par +225).
 */
export function estUneFormuleRefusee(texte: string): boolean {
  return DEBUT_REFUSE.test(texte);
}
