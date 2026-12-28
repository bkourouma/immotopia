import { Prisma } from '@prisma/client';
import type { DataColumnType } from '../types';
import { QUERY_CUT_KEY, QUERY_MAX_BYTES, QUERY_MAX_TEXT } from './types';
import { ident } from './values';

/**
 * Dernière étape de chaque requête : ce qui sort de PostgreSQL est borné AVANT
 * d'être envoyé. Une fois la ligne partie, l'API la décode sans pouvoir
 * s'interrompre : ni l'abandon de la demande ni le délai de la base n'y font rien.
 */

export interface Sent {
  key: string;
  type: DataColumnType;
}

const constant = (value: number) => Prisma.raw(String(value));
const from = (source: string, { key }: Sent) => Prisma.sql`${ident(source)}.${ident(key)}`;
const isText = ({ type }: Sent) => type === 'string' || type === 'enum';

/** Colonne à sa taille maximale ; un caractère de plus que l'affichage, pour voir qu'un texte est coupé. */
export function capped(source: string, column: Sent): Prisma.Sql {
  const read = from(source, column);
  if (isText(column)) return Prisma.sql`pg_catalog.left(${read}, ${constant(QUERY_MAX_TEXT + 1)})`;
  if (column.type === 'number' || column.type === 'currency') return Prisma.sql`${read}::numeric(38,10)`;
  return read;
}

/**
 * Lignes de `rows`, colonnes bornées, jusqu'à `QUERY_MAX_BYTES` de texte. La
 * ligne qui dépasse est la dernière rendue et porte `QUERY_CUT_KEY` : l'appelant
 * la retire et annonce la coupe. L'ordre de `rows` est gardé : la fenêtre, sans
 * tri, lit et rend les lignes comme elles viennent.
 */
export function sent(rows: Prisma.Sql, columns: readonly Sent[]): Prisma.Sql {
  const cells = Prisma.join(columns.map(column => Prisma.sql`${capped('r', column)} AS ${ident(column.key)}`));
  const small = Prisma.sql`SELECT ${cells} FROM (${rows}) AS "r"`;
  const texts = columns.filter(isText);
  // Nombres, dates et oui/non ont une taille fixe : le nombre de lignes suffit à les borner.
  if (!texts.length) return small;
  const list = (source: string) => Prisma.join(columns.map(column => from(source, column)));
  const size = Prisma.join(
    texts.map(column => Prisma.sql`coalesce(pg_catalog.octet_length(${from('s', column)}), 0)`),
    ' + '
  );
  const max = constant(QUERY_MAX_BYTES);
  return Prisma.sql`SELECT ${list('t')}, ("t"."__total" > ${max}) AS ${ident(QUERY_CUT_KEY)} FROM (SELECT ${list('s')}, (${size}) AS "__size", pg_catalog.sum(${size}) OVER "w" AS "__total" FROM (${small}) AS "s" WINDOW "w" AS (ROWS UNBOUNDED PRECEDING)) AS "t" WHERE "t"."__total" - "t"."__size" <= ${max}`;
}
