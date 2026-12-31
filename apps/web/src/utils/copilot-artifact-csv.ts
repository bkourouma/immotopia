import type { ArtifactCell } from '../types/copilot';
import { neutralizeCommaCsvText, neutralizeFormula } from './formula-guard';

/**
 * Écriture CSV des artefacts téléchargés par l'assistant : chaque cellule passe
 * par la règle anti-formule commune (`formula-guard.ts`), puis tient sur une ligne.
 */

/** Une cellule CSV tient sur une ligne. À appliquer APRÈS la règle anti-formule, qui lit le texte d'origine. */
export function singleLineCell(text: string): string {
  return text.replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, ' ');
}

function csvField(value: ArtifactCell, sep: ';' | ','): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    const text = sep === ';' ? String(value).replace('.', ',') : String(value);
    return text.includes(sep) ? `"${text}"` : text;
  }
  const guarded = sep === ',' ? neutralizeCommaCsvText(value) : neutralizeFormula(value);
  const text = singleLineCell(guarded);
  // Les deux séparateurs sont protégés : un tableur réglé sur l'autre ne doit pas découper la cellule.
  return /["\t;,]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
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
