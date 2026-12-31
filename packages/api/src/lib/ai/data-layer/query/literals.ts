import { Prisma } from '@prisma/client';
import { t } from '../../../../i18n';
import { refuse, shown } from './refusal';
import type { SourceColumn, Value } from './values';

/** Ce à quoi un texte entre apostrophes est comparé ou substitué. */
export interface Target {
  type: Value['type'];
  values?: SourceColumn['values'];
  isCurrencyCode?: boolean;
  label?: string;
}

const DAY = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const INSTANT = /^([1-9]\d{3}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function isDay(text: string): boolean {
  if (!DAY.test(text)) return false;
  const day = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
}

export const isDayOnly = (value: Value): boolean =>
  value.type === 'date' || (value.text !== undefined && isDay(value.text));

/** Code d'énumération vérifié : un code inconnu ne rendrait aucune ligne, sans rien dire. */
function checkCode(text: string, values: NonNullable<Target['values']>, label?: string): void {
  if (values.some(value => value.code === text)) return;
  refuse(
    t('Valeur « {{value}} » inconnue pour « {{column}} ». Codes possibles : {{codes}}.', {
      value: shown(text),
      column: label ?? '',
      codes: values.map(value => `${value.code} (${t(value.label)})`).join(', ')
    })
  );
}

/** Donne au texte le type de sa cible. Toujours lié, jamais recopié dans le SQL. */
export function asType(value: Value, target: Target): Value {
  const { text } = value;
  if (value.type !== 'unknown' || text === undefined) return value;
  const typed = (sql: Prisma.Sql): Value => ({ ...value, sql, type: target.type });
  switch (target.type) {
    case 'enum':
      if (target.values) checkCode(text, target.values, target.label);
      return typed(Prisma.sql`${text}::text`);
    case 'string':
      if (target.isCurrencyCode && /^f?cfa$/i.test(text.trim()))
        refuse(t('Le franc CFA s’écrit « XOF » dans la colonne de devise.'));
      return typed(Prisma.sql`${text}::text`);
    case 'date':
      if (!isDay(text)) refuse(t('Date « {{value}} » invalide : écris-la AAAA-MM-JJ.', { value: shown(text) }));
      return typed(Prisma.sql`${text}::text::date`);
    case 'datetime':
      if (!isDay(text) && !(INSTANT.test(text) && isDay(text.slice(0, 10))))
        refuse(t('Date « {{value}} » invalide : écris-la AAAA-MM-JJ ou AAAA-MM-JJ HH:MM.', { value: shown(text) }));
      return typed(Prisma.sql`${text}::text::timestamp`);
    default:
      return refuse(
        t(
          'Le texte « {{value}} » est comparé ou combiné à une valeur qui n’est pas un texte : retire les apostrophes d’un nombre, et écris TRUE ou FALSE pour un oui/non.',
          {
            value: shown(text)
          }
        )
      );
  }
}

export function numberValue(number: number): Value {
  if (!Number.isFinite(number) || Math.abs(number) >= 1e15) refuse(t('Nombre trop grand.'));
  return {
    sql: Prisma.sql`${new Prisma.Decimal(number)}::numeric`,
    type: 'number',
    key: `n:${number}`,
    op: 'literal',
    parts: [],
    number
  };
}

export function textValue(text: string): Value {
  return { sql: Prisma.sql`${text}::text`, type: 'unknown', key: `t:${text}`, op: 'literal', parts: [], text };
}

const UNITS: ReadonlyMap<string, 'days' | 'months' | 'years'> = new Map([
  ['day', 'days'],
  ['days', 'days'],
  ['month', 'months'],
  ['months', 'months'],
  ['mon', 'months'],
  ['mons', 'months'],
  ['year', 'years'],
  ['years', 'years']
]);

/** Un siècle : au-delà, une date décalée peut sortir du calendrier de PostgreSQL. */
const MAX_COUNT = { days: 36_500, months: 1_200, years: 100 };

const INTERVALS = {
  days: Prisma.sql`days`,
  months: Prisma.sql`months`,
  years: Prisma.sql`years`
};

/** Durée en jours, mois ou années entiers, liée par `make_interval`. */
export function interval(count: number, unit: keyof typeof INTERVALS): Value {
  if (!Number.isSafeInteger(count) || Math.abs(count) > MAX_COUNT[unit]) refuse(t('Durée trop longue.'));
  return {
    sql: Prisma.sql`pg_catalog.make_interval(${INTERVALS[unit]} => ${count}::integer)`,
    type: 'interval',
    key: `i:${count}:${unit}`,
    op: 'literal',
    parts: []
  };
}

export function parseInterval(text: string): Value {
  const [, count, word] = /^\s*(\d{1,5})\s+([a-z]+)\s*$/i.exec(text) ?? [];
  const unit = word === undefined ? undefined : UNITS.get(word.toLowerCase());
  if (count === undefined || !unit)
    return refuse(
      t("Durée non reconnue : écris INTERVAL '3 months', en jours (days), mois (months) ou années (years).")
    );
  return interval(Number(count), unit);
}
