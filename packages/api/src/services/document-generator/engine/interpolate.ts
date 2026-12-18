/**
 * Moteur de gabarits : interpolation `{{chemin | filtre}}` et conditions.
 *
 * Simple parseur, aucun `eval` ni `Function` : un gabarit ne peut qu'attendre des
 * valeurs dans le contexte. Une variable introuvable rend « — », jamais une erreur.
 */

import { formatClauseDate, formatClauseMoney } from '../../../lib/documents/clause-document-pdf';
import type { EngineCondition } from '../types';

export const MISSING_VALUE = '—';

/** Lit un chemin pointé (`lease.rentAmount`, `values.items.0.name`) ; `undefined` si un maillon manque. */
export function getPath(scope: unknown, path: string): unknown {
  if (!path) return undefined;
  let current: unknown = scope;
  for (const rawKey of path.split('.')) {
    const key = rawKey.trim();
    if (!key) return undefined;
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(key)) return undefined;
      current = current[Number(key)];
    } else if (typeof current === 'object') {
      if (!Object.prototype.hasOwnProperty.call(current, key)) return undefined;
      current = (current as Record<string, unknown>)[key];
    } else {
      return undefined;
    }
  }
  return current;
}

function isBlank(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (typeof value === 'number') return Number.isNaN(value);
  return false;
}

/** Vrai si la valeur existe et n'est ni vide, ni `false`, ni tableau vide. */
function isFilled(value: unknown): boolean {
  if (isBlank(value)) return false;
  if (value === false) return false;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

function formatDate(value: unknown): string {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? String(MISSING_VALUE) : formatClauseDate(value);
  const text = String(value);
  const match = ISO_DATE.exec(text);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : text;
}

function currencyOf(scope: Record<string, unknown>): string {
  for (const path of ['currency', 'agency.currency', 'lease.currency']) {
    const found = getPath(scope, path);
    if (typeof found === 'string' && found.trim()) return found.trim();
  }
  return '';
}

function formatMoney(value: unknown, scope: Record<string, unknown>): string {
  const amount = typeof value === 'number' ? value : Number(String(value).replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(amount) || String(value).trim() === '') return String(value);
  return formatClauseMoney(amount, currencyOf(scope)).trim();
}

function stringify(value: unknown): string {
  if (value instanceof Date) return formatDate(value);
  if (Array.isArray(value)) return value.map(item => stringify(item)).join(', ');
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (typeof value === 'object') return MISSING_VALUE;
  return String(value);
}

function formatList(value: unknown): string {
  const items = (Array.isArray(value) ? value : [value]).filter(item => !isBlank(item)).map(item => stringify(item));
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`;
}

function applyFilter(value: unknown, filter: string, scope: Record<string, unknown>): unknown {
  switch (filter) {
    case 'date':
      return formatDate(value);
    case 'money':
      return formatMoney(value, scope);
    case 'upper':
      return stringify(value).toUpperCase();
    case 'list':
      return formatList(value);
    default:
      return value; // filtre inconnu : ignoré, jamais d'erreur
  }
}

function evaluateExpression(expression: string, scope: Record<string, unknown>): string {
  const [rawPath, ...rawFilters] = expression.split('|');
  const filters = rawFilters.map(filter => filter.trim()).filter(Boolean);
  let fallback: string | undefined;
  for (const filter of filters) {
    if (filter.startsWith('default:')) fallback = filter.slice('default:'.length).trim();
  }
  let value = getPath(scope, (rawPath ?? '').trim());
  if (isBlank(value) || (Array.isArray(value) && value.length === 0)) {
    return fallback !== undefined ? fallback : MISSING_VALUE;
  }
  for (const filter of filters) {
    if (filter.startsWith('default:')) continue;
    value = applyFilter(value, filter, scope);
  }
  const text = stringify(value);
  return text === '' ? (fallback ?? MISSING_VALUE) : text;
}

/** Remplace chaque `{{ chemin | filtre }}` du texte par sa valeur. */
export function interpolate(text: string, scope: Record<string, unknown>): string {
  if (typeof text !== 'string') return '';
  return text.replace(/\{\{([^{}]*)\}\}/g, (_match, expression: string) => evaluateExpression(expression, scope));
}

function sameValue(actual: unknown, expected: string | number | boolean): boolean {
  if (actual === undefined || actual === null) return false;
  if (typeof actual === typeof expected) return actual === expected;
  return String(actual) === String(expected);
}

/** Évalue une condition de gabarit ; une condition absente est vraie. */
export function evaluateCondition(cond: EngineCondition | undefined, scope: Record<string, unknown>): boolean {
  if (!cond) return true;
  if ('all' in cond) return cond.all.every(item => evaluateCondition(item, scope));
  if ('any' in cond) return cond.any.some(item => evaluateCondition(item, scope));
  if ('not' in cond) return !evaluateCondition(cond.not, scope);
  const value = getPath(scope, cond.path);
  if ('equals' in cond) return sameValue(value, cond.equals);
  if ('notEquals' in cond) return !sameValue(value, cond.notEquals);
  if ('filled' in cond) return isFilled(value) === cond.filled;
  if ('includes' in cond) {
    if (Array.isArray(value)) return value.some(item => String(item) === cond.includes);
    return typeof value === 'string' && value === cond.includes;
  }
  return false;
}
