import type { ArtifactCell } from '../types/copilot';

/**
 * Règle anti-formule des exports de l'assistant (CSV et classeurs).
 *
 * Copie à l'identique de `packages/api/src/lib/ai/artifact-formula-guard.ts` (les deux
 * paquets ne s'importent pas) : toute retouche se fait des deux côtés, avec la
 * même liste de cas de test.
 *
 * Un texte est neutralisé (apostrophe en tête) s'il commence par une tabulation
 * ou un retour chariot, ou si son premier caractère significatif — après les
 * espaces, contrôles et caractères invisibles — vaut `=`, `+`, `-`, `@`, une
 * variante de compatibilité (pleine chasse, petite forme…) ou le signe moins.
 * Seule exception : un nombre négatif pur (« -1 250,5 »).
 */

const INVISIBLES = /^[\s\p{Z}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]+/u;
const NEGATIVE_NUMBER =
  /^[-\u2212](?:\d+(?:[.,]\d+)?|\d{1,3}(?:[ \u00A0\u202F]\d{3})+(?:[.,]\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?:\.\d{3})+(?:,\d+)?)$/;

function startsFormula(text: string): boolean {
  if (text.startsWith('\t') || text.startsWith('\r')) return true;
  const first = String.fromCodePoint(text.replace(INVISIBLES, '').codePointAt(0) ?? 0x20);
  return /^[=+\-@\u2212]/.test(first.normalize('NFKC'));
}

export function neutralizeFormulaCell<T>(value: T): T | string {
  if (typeof value !== 'string' || NEGATIVE_NUMBER.test(value) || !startsFormula(value)) return value;
  return `'${value}`;
}

function csvField(value: ArtifactCell, sep: ';' | ','): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    const text = sep === ';' ? String(value).replace('.', ',') : String(value);
    return text.includes(sep) ? `"${text}"` : text;
  }
  const text = neutralizeFormulaCell(value);
  // Les deux séparateurs sont protégés : un tableur réglé sur l'autre ne doit pas découper la cellule.
  return /["\r\n\t;,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV des artefacts, sans BOM, lignes séparées par CRLF. */
export function toGuardedCsv(
  columns: { key: string; label: string }[],
  rows: Record<string, ArtifactCell>[],
  sep: ';' | ','
): string {
  const lines = [columns.map(c => csvField(c.label, sep)).join(sep)];
  for (const row of rows) lines.push(columns.map(c => csvField(row[c.key] ?? null, sep)).join(sep));
  return lines.join('\r\n');
}
