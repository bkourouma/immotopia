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
  /** Opérations qu'il faut refaire pour lire cette colonne d'une sous-requête. */
  cost?: number;
}

/** Colonne du registre qui porte `totals`, lue par une valeur. Règle : `totals.ts`. */
export interface TotalLimit {
  totals: DataTotals;
  column: string;
  entity: DataEntity;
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

/** Limites de toutes les colonnes lues par la valeur, même à travers un calcul ou un agrégat. Un comptage n'en garde rien. */
export function limitsOf(value: Value): readonly TotalLimit[] {
  if (value.column) return value.column.limits ?? [];
  if (value.aggregate === 'count' || value.aggregate === 'countDistinct') return [];
  const product = averagedProduct(value);
  if (!product) return value.parts.flatMap(limitsOf);
  const carried = limitsOf(product.averaged).filter(({ totals }) => totals !== 'AVERAGE_ONLY');
  return [...limitsOf(product.additive), ...carried];
}

/** Lit une colonne, n'est ni moyenne ni quotient, et n'exige au plus qu'une photo fixée. */
const isAdditive = (value: Value): boolean =>
  !isConstant(value) && !isRatio(value) && limitsOf(value).every(({ totals }) => totals === 'PER_SNAPSHOT');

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
