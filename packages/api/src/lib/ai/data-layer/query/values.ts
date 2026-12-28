import { Prisma } from '@prisma/client';
import type { DataColumnType, DataEntity } from '../types';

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
  /** Colonne du registre `additive: false` d'où vient la valeur : jamais reprise dans un total de liste. */
  shared?: SharedColumn;
  /** Opérations qu'il faut refaire pour lire cette colonne d'une sous-requête. */
  cost?: number;
}

/** Colonne `additive: false` du registre, et sa vue. */
export interface SharedColumn {
  column: string;
  view: string;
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
  if (value.aggregate === 'avg' || (value.op === '/' && !isConstant(value.parts[1]))) return true;
  return value.parts.some(isRatio);
}

/**
 * Colonne `additive: false` lue par la valeur, même à travers un calcul, un
 * MIN ou un MAX : l'additionner compterait un solde partagé plusieurs fois. Un
 * comptage n'en garde rien.
 */
export function sharedIn(value: Value): SharedColumn | undefined {
  if (value.column) return value.column.shared;
  if (value.aggregate === 'count' || value.aggregate === 'countDistinct') return undefined;
  for (const part of value.parts) {
    const shared = sharedIn(part);
    if (shared) return shared;
  }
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
