import type { EvalExpected, EvalOracle, EvalOrderBy, EvalParam, EvalQuestion, EvalSource } from './types';
import { findModel, tenantPathOf } from './validate';

/**
 * Valeurs attendues du banc d'évaluation. PUR : la base est injectée.
 * Toute lecture porte le filtre d'agence, construit ici et jamais par la banque.
 */

export interface EvalDelegate {
  count(args: Record<string, unknown>): Promise<unknown>;
  findMany(args: Record<string, unknown>): Promise<unknown>;
  findFirst(args: Record<string, unknown>): Promise<unknown>;
}

/** Délégués Prisma, clé = nom du modèle avec minuscule initiale. */
export type EvalDb = Record<string, EvalDelegate>;

export interface EvalContext {
  tenantId: string;
  userId: string;
  now: Date;
  params: Record<string, { id: string; value: string }>;
}

/** Erreur du banc : son message ne contient aucune donnée de l'agence. */
export class OracleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OracleError';
  }
}

const SECRET_FIELD = /password|token|secret|hash|iban|apikey/i;
const RELATION_FILTERS = new Set(['some', 'none', 'every', 'is', 'isNot']);
const LIST_TAKE = 500;

type Row = Record<string, unknown>;

/* --- Jetons ---------------------------------------------------------------- */

function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day));
}

function resolveToken(token: string, context: EvalContext): unknown {
  const now = context.now;
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  switch (token) {
    case '$now':
      return new Date(now.getTime());
    case '$today':
      return utcDate(year, month, day);
    case '$tomorrow':
      return utcDate(year, month, day + 1);
    case '$monthStart':
      return utcDate(year, month, 1);
    case '$nextMonthStart':
      return utcDate(year, month + 1, 1);
    case '$lastMonthStart':
      return utcDate(year, month - 1, 1);
    case '$yearStart':
      return utcDate(year, 0, 1);
    case '$nextYearStart':
      return utcDate(year + 1, 0, 1);
    case '$lastYearStart':
      return utcDate(year - 1, 0, 1);
    case '$7DaysAgo':
      return utcDate(year, month, day - 7);
    case '$30DaysAgo':
      return utcDate(year, month, day - 30);
    case '$in7Days':
      return utcDate(year, month, day + 7);
    case '$in30Days':
      return utcDate(year, month, day + 30);
    case '$in90Days':
      return utcDate(year, month, day + 90);
    case '$year':
      return year;
    case '$lastYear':
      return year - 1;
    case '$month':
      return month + 1;
    case '$lastMonth':
      return month === 0 ? 12 : month;
    case '$lastMonthYear':
      return month === 0 ? year - 1 : year;
    case '$userId':
      return context.userId;
    case '$tenantId':
      return context.tenantId;
    default: {
      const match = /^\$param\.([A-Za-z]+)(\.value)?$/.exec(token);
      const param = match ? context.params[match[1]] : undefined;
      if (!match || !param) throw new OracleError(`jeton non résolu ${token}`);
      return match[2] ? param.value : param.id;
    }
  }
}

/** Remplace les jetons d'un `where` (copie : la banque n'est pas modifiée). */
export function resolveWhere(where: unknown, context: EvalContext): unknown {
  if (typeof where === 'string') return where.startsWith('$') ? resolveToken(where, context) : where;
  if (Array.isArray(where)) return where.map(item => resolveWhere(item, context));
  if (where && typeof where === 'object' && !(where instanceof Date)) {
    return Object.fromEntries(Object.entries(where).map(([key, value]) => [key, resolveWhere(value, context)]));
  }
  return where;
}

/* --- Filtre d'agence -------------------------------------------------------- */

function nest(path: string, leaf: unknown): Row {
  const segments = path.split('.');
  return segments.reduceRight<unknown>((inner, segment) => ({ [segment]: inner }), leaf) as Row;
}

/** Filtre d'agence d'une source ; lève si aucun chemin vers une colonne d'agence. */
export function tenantWhere(source: Pick<EvalSource, 'model' | 'tenantPath'>, tenantId: string): Row {
  const path = tenantPathOf(source);
  const last = path?.split('.').pop();
  if (!path || (last !== 'tenantId' && last !== 'tenant_id') || !tenantId) {
    throw new OracleError(`aucun chemin d'agence pour le modèle ${source.model} : lecture refusée`);
  }
  return nest(path, tenantId);
}

/**
 * Biens de l'agence : le périmètre de `listProperties(..., excludePublicListings: true)`
 * (`services/property-service.ts`). `Property.tenantId` seul oublie les biens de client
 * sous mandat saisis hors de l'agence.
 */
function propertyPerimeter(tenantId: string): Row {
  if (!tenantId) throw new OracleError('aucune agence pour le modèle Property : lecture refusée');
  return {
    OR: [
      { ownershipType: 'TENANT', tenantId },
      {
        ownershipType: 'CLIENT',
        OR: [{ tenantId }, { tenantId: null }],
        mandates: { some: { tenantId, isActive: true } }
      },
      { ownershipType: 'CLIENT', tenantId, mandates: { none: { tenantId } } }
    ]
  };
}

/** Le `where` demande-t-il déjà un statut (à la racine ou dans un `AND`) ? */
function filtersStatus(where: unknown): boolean {
  if (Array.isArray(where)) return where.some(filtersStatus);
  if (!where || typeof where !== 'object') return false;
  return Object.entries(where).some(([key, value]) => key === 'status' || (key === 'AND' && filtersStatus(value)));
}

function scopedWhere(source: EvalSource, context: EvalContext): Row {
  const where = resolveWhere(source.where ?? {}, context);
  if (source.model !== 'Property') return { AND: [tenantWhere(source, context.tenantId), where] };
  // Comme la liste des biens : les archivés sont exclus, sauf statut demandé.
  const archived = filtersStatus(where) ? [] : [{ status: { not: 'ARCHIVED' } }];
  return { AND: [propertyPerimeter(context.tenantId), where, ...archived] };
}

/* --- Lecture ---------------------------------------------------------------- */

function delegateOf(db: EvalDb, model: string): EvalDelegate {
  const delegate = db[model.charAt(0).toLowerCase() + model.slice(1)];
  if (!delegate) throw new OracleError(`modèle inconnu ${model}`);
  return delegate;
}

function segmentsOf(path: string): string[] {
  const segments = path.split('.').filter(segment => !RELATION_FILTERS.has(segment));
  if (segments.some(segment => SECRET_FIELD.test(segment))) throw new OracleError(`champ sensible refusé : ${path}`);
  return segments;
}

/** `select` minimal construit depuis des chemins pointés. */
function selectOf(paths: readonly string[]): Row {
  const select: Row = {};
  for (const path of paths) {
    const segments = segmentsOf(path);
    let node = select;
    segments.forEach((segment, index) => {
      if (index === segments.length - 1) {
        node[segment] = node[segment] ?? true;
        return;
      }
      const current = node[segment];
      const next = current && typeof current === 'object' ? (current as { select: Row }) : { select: {} as Row };
      node[segment] = next;
      node = next.select;
    });
  }
  return select;
}

/** Valeurs d'un chemin, relations 1-n comprises. */
function valuesAt(node: unknown, segments: readonly string[]): unknown[] {
  if (Array.isArray(node)) return node.flatMap(item => valuesAt(item, segments));
  if (node === null || node === undefined) return [];
  if (segments.length === 0) return [node];
  return valuesAt((node as Row)[segments[0]], segments.slice(1));
}

function scalar(value: unknown): string | number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (value && typeof (value as { toNumber?: unknown }).toNumber === 'function') {
    return (value as { toNumber(): number }).toNumber();
  }
  return String(value);
}

/** Texte d'un libellé, simple ou composé (`firstName lastName`) ; '' si vide. */
function labelOf(row: unknown, label: string): string {
  return label
    .split(' ')
    .filter(Boolean)
    .flatMap(path => valuesAt(row, segmentsOf(path)))
    .map(value => String(scalar(value)).trim())
    .filter(Boolean)
    .join(' ');
}

const pathsOfLabels = (labels: readonly string[]): string[] =>
  labels.flatMap(label => label.split(' ').filter(Boolean));

function orderByOf(model: string, orderBy: EvalOrderBy | undefined): Row[] | undefined {
  const entries = Object.entries(orderBy ?? {});
  if (entries.length > 0) {
    return entries.map(([path, direction]) => {
      segmentsOf(path);
      return nest(path, direction);
    });
  }
  return findModel(model)?.fields.some(field => field.name === 'id') ? [{ id: 'asc' }] : undefined;
}

const round = (value: number): number => Math.round(value * 100) / 100;

/* --- Devises ---------------------------------------------------------------- */

/** `currencyPath: 'XOF'` : montant d'un modèle sans aucune colonne de devise. */
export const NO_CURRENCY_COLUMN = 'XOF';

/** Code de devise : FCFA, CFA et « F CFA » désignent le XOF ; vide vaut XOF. */
export function normalizeCurrency(value: unknown): string {
  const code = String(value ?? '')
    .replace(/[\s.]/g, '')
    .toUpperCase();
  return code === '' || code === 'FCFA' || code === 'CFA' ? 'XOF' : code;
}

/** Chemin à lire pour la devise : déclaré, sinon le champ `currency` du modèle, sinon aucun. */
function currencyPathOf(model: string, declared: string | undefined): string | null {
  if (declared) return declared === NO_CURRENCY_COLUMN ? null : declared;
  return findModel(model)?.fields.some(field => field.name === 'currency') ? 'currency' : null;
}

const currencyAt = (row: unknown, path: string | null): string =>
  normalizeCurrency(path ? valuesAt(row, segmentsOf(path))[0] : null);

/** Valeur attendue d'un oracle, sur les seules données de l'agence. */
export async function computeExpected(oracle: EvalOracle, db: EvalDb, context: EvalContext): Promise<EvalExpected> {
  const where = scopedWhere(oracle, context);
  const delegate = delegateOf(db, oracle.model);

  switch (oracle.kind) {
    case 'count':
      return { kind: 'count', value: Number(await delegate.count({ where })) };

    case 'sum': {
      const minus = oracle.minus ?? [];
      const quantity = oracle.unit === 'quantity';
      const currencyPath = quantity ? null : currencyPathOf(oracle.model, oracle.currencyPath);
      const paths = [...oracle.fields, ...minus, ...(currencyPath ? [currencyPath] : [])];
      const rows = (await delegate.findMany({ where, select: selectOf(paths) })) as Row[];
      const total = (row: Row, paths: readonly string[]) =>
        paths
          .flatMap(path => valuesAt(row, segmentsOf(path)))
          .reduce<number>((sum, value) => sum + Number(scalar(value)), 0);
      // Jamais d'addition entre devises.
      const totals = new Map<string | null, number>();
      for (const row of rows) {
        const currency = quantity ? null : currencyAt(row, currencyPath);
        totals.set(currency, (totals.get(currency) ?? 0) + total(row, oracle.fields) - total(row, minus));
      }
      return {
        kind: 'sum',
        totals: [...totals]
          .map(([currency, value]) => ({ currency, value: round(value) }))
          .sort((a, b) => String(a.currency).localeCompare(String(b.currency)))
      };
    }

    case 'list': {
      const select = selectOf(pathsOfLabels(oracle.labels));
      const total = Number(await delegate.count({ where }));
      const rows = (await delegate.findMany({
        where,
        select,
        take: LIST_TAKE,
        orderBy: orderByOf(oracle.model, oracle.orderBy)
      })) as Row[];
      return {
        kind: 'list',
        total,
        items: rows.map(row => [...new Set(oracle.labels.map(label => labelOf(row, label)).filter(Boolean))])
      };
    }

    case 'value': {
      const paths = pathsOfLabels([oracle.field]);
      const declared = oracle.currencyPath;
      const currencyPath = declared ? currencyPathOf(oracle.model, declared) : null;
      const row = await delegate.findFirst({
        where,
        select: selectOf(currencyPath ? [...paths, currencyPath] : paths),
        orderBy: orderByOf(oracle.model, oracle.orderBy)
      });
      if (!row) return { kind: 'value', value: null };
      if (paths.length > 1) return { kind: 'value', value: labelOf(row, oracle.field) || null };
      const values = valuesAt(row, segmentsOf(oracle.field)).map(scalar);
      if (values.length === 0) return { kind: 'value', value: null };
      return {
        kind: 'value',
        value: values.length === 1 ? values[0] : values.join(' '),
        ...(declared ? { currency: currencyAt(row, currencyPath) } : {})
      };
    }
  }
}

/* --- Paramètres ------------------------------------------------------------- */

async function readParam(
  param: EvalParam,
  db: EvalDb,
  context: EvalContext
): Promise<{ id: string; value: string } | null> {
  const where = scopedWhere(param, context);
  const paths = pathsOfLabels([param.field]);
  const hasId = findModel(param.model)?.fields.some(field => field.name === 'id') ?? false;
  const row = (await delegateOf(db, param.model).findFirst({
    where,
    select: selectOf(hasId ? ['id', ...paths] : paths),
    orderBy: orderByOf(param.model, param.orderBy)
  })) as Row | null;
  if (!row) return null;
  const value = labelOf(row, param.field);
  return value ? { id: String(row.id ?? ''), value } : null;
}

/** Remplit les `{param}` de la question depuis la base ; `null` si une donnée manque. */
export async function prepareQuestion(
  question: EvalQuestion,
  db: EvalDb,
  context: EvalContext
): Promise<{ text: string; context: EvalContext } | null> {
  const params: EvalContext['params'] = { ...context.params };
  for (const [name, param] of Object.entries(question.params ?? {})) {
    const found = await readParam(param, db, context);
    if (!found) return null;
    params[name] = found;
  }
  return {
    text: question.question.replace(/\{([A-Za-z]+)\}/g, (match, name: string) => params[name]?.value ?? match),
    context: { ...context, params }
  };
}
