/**
 * Mise en forme CSV de l'export complet (lot S7).
 *
 * Meme convention que les exports comptables (`lib/accounting-exports`) :
 * separateur `;` (Excel francais), UTF-8 avec BOM, fins de ligne CRLF.
 * Dates en ISO 8601, montants `Decimal` en texte exact (jamais de flottant),
 * JSON et listes serialises en JSON.
 */

import { neutralizeFormula } from '../../lib/formula-guard';

export const CSV_BOM = '﻿';
const SEPARATOR = ';';

function isDecimalLike(value: object): value is { toFixed: () => string; toString: () => string } {
  const ctor = (value as { constructor?: { name?: string; isDecimal?: (v: unknown) => boolean } }).constructor;
  return Boolean(ctor && (ctor.name === 'Decimal' || ctor.isDecimal?.(value)));
}

/** Valeur d'une cellule, avant echappement. */
export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (typeof value === 'object' && isDecimalLike(value)) return value.toString();
  return JSON.stringify(value, (_key, inner) => (typeof inner === 'bigint' ? inner.toString() : inner));
}

export function csvCell(value: unknown): string {
  // Seuls les textes d'origine sont neutralisés : un montant (Decimal, nombre) reste un nombre.
  const text = typeof value === 'string' ? neutralizeFormula(value) : formatValue(value);
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function csvLine(values: unknown[]): string {
  return `${values.map(csvCell).join(SEPARATOR)}\r\n`;
}
