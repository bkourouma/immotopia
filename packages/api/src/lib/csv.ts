/**
 * Export CSV partagé (RFC 4180) : UN seul endroit pour échapper une cellule.
 *
 * - un champ contenant le séparateur, un guillemet, un saut de ligne ou une
 *   tabulation est entouré de guillemets doubles, les guillemets sont doublés ;
 * - un texte qu'un tableur exécuterait comme une formule est préfixé d'une
 *   apostrophe (règle et exceptions : `formula-guard.ts`) ; avec le séparateur
 *   « , », chaque morceau après « ; » ou un saut de ligne l'est aussi ;
 * - lignes séparées par CRLF ; BOM UTF-8 par défaut pour Excel.
 */
import { neutralizeCommaCsvText, neutralizeFormula } from './formula-guard';

export type CsvValue = string | number | boolean | Date | null | undefined;

export function csvCell(value: CsvValue, separator = ','): string {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (typeof value === 'string') {
    text = separator === ',' ? neutralizeCommaCsvText(text) : neutralizeFormula(text);
  }
  const needsQuotes = text.includes(separator) || /["\r\n\t]/.test(text);
  return needsQuotes ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvRow(values: CsvValue[], separator = ','): string {
  return values.map(v => csvCell(v, separator)).join(separator);
}

export function toCsvString(rows: CsvValue[][], options: { separator?: string; bom?: boolean } = {}): string {
  const separator = options.separator ?? ',';
  const body = rows.map(row => csvRow(row, separator)).join('\r\n');
  return (options.bom === false ? '' : '﻿') + body;
}
