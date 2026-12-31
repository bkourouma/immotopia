import { Prisma } from '@prisma/client';
import type { DataColumnType, DataEntity, DataTotals } from '../types';

/** `unknown` : texte entre apostrophes dont le type dépend de ce à quoi il est comparé. */
export type ValueType = DataColumnType | 'interval' | 'unknown';

/**
 * Nœud du graphe des égalités : `0.currency` (colonne d'une source) ou `=XOF`
 * (valeur fixe). La devise d'un montant est un tel nœud.
 */
export type Node = string;

export interface SourceColumn {
  name: string;
  label: string;
  type: DataColumnType;
  values?: readonly { code: string; label: string }[];
  /** Vrai pour la colonne de devise elle-même. */
  isCurrencyCode: boolean;
  /** Devise d'un montant. */
  unit?: Node;
  /** Colonne de vue restituée telle quelle : seule une telle colonne prouve une relation. */
  origin?: { entity: DataEntity; column: string };
  /** Faux si la valeur peut déjà figurer sur plusieurs lignes de la sous-requête d'où elle vient. */
  clean: boolean;
  /** Moyenne ou quotient : le total d'une telle colonne n'a pas de sens. */
  isRatio?: boolean;
  /** Ce que SUM et AVG exigent encore de la valeur ; absent : rien. */
  limits?: readonly TotalLimit[];
  /** Vues dont un SUM ou un AVG de cette colonne compte tous les statuts : voir `totalFilters`. */
  statuses?: readonly StatusFilter[];
  /** Colonnes de statut à fixer avant un total automatique ; `NEVER_PINNED` : jamais. */
  open?: readonly Node[];
  /** La colonne d'une sous-requête est un total (nom de la colonne additionnée). */
  summed?: string;
  /** La colonne d'une sous-requête est la moyenne d'un prix ou d'un taux (son nom). */
  averaged?: string;
  /** Opérations qu'il faut refaire pour lire cette colonne d'une sous-requête. */
  cost?: number;
}

/** Colonne du registre qui porte `totals`, lue par une valeur. Règle : `totals.ts`. */
export interface TotalLimit {
  /** `WITHIN` : la marque `within` du registre, traitée comme une photo faite d'autres colonnes. */
  totals: DataTotals | 'WITHIN';
  column: string;
  entity: DataEntity;
  comparable?: string;
  /**
   * `PER_SNAPSHOT` : colonnes de la photo encore à fixer ou à grouper, et où elles se lisent dans la requête
   * courante. Aucun nœud : la sous-requête ne les rend pas.
   */
  snapshot: readonly { name: string; nodes: readonly Node[] }[];
}

/** Valeur compilée. `parts` garde l'arbre, nécessaire aux contrôles de regroupement et de total. */
export interface Value {
  sql: Prisma.Sql;
  type: ValueType;
  /** Forme canonique : deux valeurs de même clé sont la même expression. */
  key: string;
  op: string;
  parts: readonly Value[];
  column?: SourceColumn & { node: Node; source: number };
  /** Contenu d'un texte entre apostrophes. */
  text?: string;
  /** Nombre écrit dans la requête. */
  number?: number;
  aggregate?: 'count' | 'countDistinct' | 'sum' | 'avg' | 'min' | 'max';
  unit?: Node;
  values?: SourceColumn['values'];
  /** Opérations de l'expression, celles des colonnes de sous-requête comprises. */
  cost?: number;
}

const NAME = /^[a-z][a-z0-9_]{0,39}$/;
const HIDDEN = /^__[a-z0-9_]{1,60}$/;

export const isName = (name: string): boolean => NAME.test(name);

/** Seul passage d'un nom dans le SQL. Le format exclut guillemet, espace et ponctuation. */
export function ident(name: string): Prisma.Sql {
  if (!NAME.test(name) && !HIDDEN.test(name)) throw new Error('Identifiant SQL invalide.');
  return Prisma.raw(`"${name}"`);
}

/** Vrai pour une moyenne ou un quotient par une valeur variable. */
export function isRatio(value: Value): boolean {
  if (value.column) return value.column.isRatio ?? false;
  const product = averagedProduct(value);
  if (product) return false;
  if (value.aggregate === 'avg' || (value.op === '/' && !isConstant(value.parts[1]))) return true;
  return value.parts.some(isRatio);
}

/** Colonnes qui ne disent que l'unité d'une quantité : un prix la convertit en argent. */
const UNIT_COLUMNS = new Set(['item_id', 'label', 'line_label', 'cost_category_id', 'item_code', 'catalog_code']);

function withoutUnits(limit: TotalLimit): TotalLimit[] {
  if (limit.totals !== 'WITHIN') return [limit];
  const snapshot = limit.snapshot.filter(({ name }) => !UNIT_COLUMNS.has(name));
  return snapshot.length ? [{ ...limit, snapshot }] : [];
}

/** Limites de toutes les colonnes lues par la valeur, même à travers un calcul ou un agrégat. Un comptage n'en garde rien. */
export function limitsOf(value: Value): readonly TotalLimit[] {
  if (value.column) return value.column.limits ?? [];
  if (value.aggregate === 'count' || value.aggregate === 'countDistinct') return [];
  const product = averagedProduct(value);
  if (!product) return value.parts.flatMap(limitsOf);
  const carried = limitsOf(product.averaged).filter(({ totals }) => totals !== 'AVERAGE_ONLY');
  // Quantité × prix donne de l'argent : des quantités d'articles différents s'y additionnent. Le sens et le type de
  // mouvement, eux, restent exigés.
  const isAmount = product.additive.type === 'number' && product.averaged.type === 'currency';
  const additive = limitsOf(product.additive);
  return [...(isAmount ? additive.flatMap(withoutUnits) : additive), ...carried];
}

/** Lit une colonne, n'est ni moyenne ni quotient, et n'exige au plus qu'une photo ou un groupe fixé. */
const isAdditive = (value: Value): boolean =>
  !isConstant(value) &&
  !isRatio(value) &&
  limitsOf(value).every(({ totals }) => totals === 'PER_SNAPSHOT' || totals === 'WITHIN');

/** Ne lit que des colonnes `AVERAGE_ONLY`, et au moins une. */
function isAveraged(value: Value): boolean {
  const columns = allColumns(value);
  return columns.length > 0 && columns.every(({ limits }) => limits?.some(({ totals }) => totals === 'AVERAGE_ONLY'));
}

/**
 * Quantité × prix unitaire, ou quotient d'une quantité par un taux ou un prix : le résultat s'additionne comme son
 * facteur additif. Le diviseur ne peut pas être ce facteur.
 */
export function averagedProduct(value: Value): { additive: Value; averaged: Value } | undefined {
  if (value.op !== '*' && value.op !== '/') return undefined;
  const [left, right] = value.parts;
  if (isAveraged(right) && isAdditive(left)) return { additive: left, averaged: right };
  if (value.op === '*' && isAveraged(left) && isAdditive(right)) return { additive: right, averaged: left };
  return undefined;
}

/** Ce que la valeur tient d'un SUM et d'un AVG de prix ou de taux, à travers calculs et sous-requêtes. */
export function traitsOf(value: Value): { summed?: string; averaged?: string } {
  if (value.column) return { summed: value.column.summed, averaged: value.column.averaged };
  if (value.aggregate === 'count' || value.aggregate === 'countDistinct') return {};
  const found = value.parts.map(traitsOf);
  const traits = {
    summed: found.find(part => part.summed)?.summed,
    averaged: found.find(part => part.averaged)?.averaged
  };
  const [argument] = value.parts;
  if (value.aggregate === 'sum' && argument) traits.summed ??= allColumns(argument)[0]?.name;
  if (value.aggregate === 'avg' && argument)
    traits.averaged ??= limitsOf(argument).find(({ totals }) => totals === 'AVERAGE_ONLY')?.column;
  return traits;
}

/** Statuts d'une vue que ni un WHERE ni un GROUP BY n'a encore touchés ; sans colonne : rien ne peut les écarter. */
export interface StatusFilter {
  entity: DataEntity;
  columns: readonly { label: string; node: Node }[];
}

/** Statuts que la colonne garde ouverts : filtrer ou grouper l'une des colonnes suffit. */
export const openStatusFilters = (column: SourceColumn, touched: ReadonlySet<Node>): StatusFilter[] =>
  (column.statuses ?? []).filter(({ columns }) => !columns.some(({ node }) => touched.has(node)));

/** Nœud qu'aucun filtre ne fixe : pas de total automatique. */
export const NEVER_PINNED: Node = '!';

/** Vrai si la valeur lit un montant dont le statut qui compte n'est pas fixé. */
export const isStatusOpen = (value: Value, pinned: ReadonlySet<Node>): boolean =>
  allColumns(value).some(column => column.open?.some(node => !pinned.has(node)));

/** Vrai si aucune colonne n'est lue. */
export function isConstant(value: Value): boolean {
  return !value.column && !value.aggregate && value.parts.every(isConstant);
}

export function hasAggregate(value: Value): boolean {
  return Boolean(value.aggregate) || value.parts.some(hasAggregate);
}

/** Colonnes lues hors de tout agrégat. */
export function plainColumns(value: Value): NonNullable<Value['column']>[] {
  if (value.aggregate) return [];
  return value.column ? [value.column] : value.parts.flatMap(plainColumns);
}

/** Toutes les colonnes lues, agrégats compris. */
export function allColumns(value: Value): NonNullable<Value['column']>[] {
  return value.column ? [value.column] : value.parts.flatMap(allColumns);
}

/** Montants dont la devise doit être connue : ceux d'un ratio ou d'un total, jamais ceux d'un comptage. */
export function amountsIn(value: Value): Value[] {
  if (value.type === 'currency') return [value];
  return value.aggregate ? [] : value.parts.flatMap(amountsIn);
}
