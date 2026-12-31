import { Prisma } from '@prisma/client';
import type { Expr, ExprBinary, SelectedColumn, SelectFromStatement } from 'pgsql-ast-parser';
import { t } from '../../../../i18n';
import { only } from './ast';
import { charge, compileValue, mixedCurrencies, TYPE_NAMES, type Context } from './expressions';
import { asType, isDayOnly } from './literals';
import { refuse } from './refusal';
import { fixedNode, type Equality } from './scope';
import { isConstant, type Value } from './values';

const MAX_LIST = 100;
const MAX_WILDCARDS = 20;
/**
 * Recherches par requête, et début de texte où elles portent : `translate` ne s'interrompt pas. La borne est la
 * longueur maximale d'une note acceptée par l'application.
 */
const MAX_SEARCHES = 10;
export const SEARCHED_CHARS = 10_000;

export interface Condition {
  sql: Prisma.Sql;
  /** Égalités vraies chaque fois que la condition l'est : conjonctions de premier niveau seulement. */
  equalities: readonly Equality[];
  /** Valeurs lues, pour les contrôles de regroupement et de devise. */
  values: readonly Value[];
  /**
   * Condition sans ses recherches de texte, donc vraie sur au moins les mêmes lignes : sert à chercher les textes
   * trop longs parmi les lignes que la requête lit. Absent : toutes les lignes.
   */
  wide?: Prisma.Sql;
}

/** Vrai si le texte dépasse la borne des recherches. `octet_length` se lit sans décompresser la valeur. */
export const tooLong = (sql: Prisma.Sql): Prisma.Sql => {
  const max = Prisma.raw(String(SEARCHED_CHARS));
  const next = Prisma.raw(String(SEARCHED_CHARS + 1));
  return Prisma.sql`(pg_catalog.octet_length(${sql}) > ${max} AND pg_catalog.char_length(pg_catalog.left(${sql}, ${next})) > ${max})`;
};

export function and(a?: Prisma.Sql, b?: Prisma.Sql): Prisma.Sql | undefined {
  return a && b ? Prisma.sql`(${a} AND ${b})` : (a ?? b);
}

const COMPARISONS: Readonly<Record<string, Prisma.Sql>> = {
  '=': Prisma.sql`=`,
  '!=': Prisma.sql`<>`,
  '<': Prisma.sql`<`,
  '<=': Prisma.sql`<=`,
  '>': Prisma.sql`>`,
  '>=': Prisma.sql`>=`
};

/** Lettres latines accentuées et leur lettre de base, une pour une : `translate` tient lieu de `unaccent`. */
const [ACCENTED, PLAIN] = (() => {
  let from = '';
  let to = '';
  for (let code = 0xc0; code <= 0x17f; code++) {
    const letter = String.fromCharCode(code);
    const base = letter.normalize('NFD')[0];
    if (/[A-Za-z]/.test(base)) {
      from += letter;
      to += base;
    }
  }
  return [Prisma.raw(`'${from}'`), Prisma.raw(`'${to}'`)];
})();

const withoutAccents = (sql: Prisma.Sql) => Prisma.sql`pg_catalog.translate(${sql}, ${ACCENTED}, ${PLAIN})`;

function mismatch(left: Value, right: Value): never {
  return refuse(
    t('Comparaison impossible entre {{left}} et {{right}}.', {
      left: TYPE_NAMES[left.type](),
      right: TYPE_NAMES[right.type]()
    })
  );
}

/** Donne leur type aux textes, puis refuse ce que PostgreSQL refuserait ou comparerait à tort. */
function comparable(first: Value, second: Value, ordered: boolean, context: Context): [Value, Value] {
  if (isConstant(first) && isConstant(second))
    refuse(t('Cette condition ne porte sur aucune colonne : compare une colonne à une valeur.'));
  const target = (value: Value) => ({
    type: value.type,
    values: value.values,
    isCurrencyCode: value.column?.isCurrencyCode,
    label: value.column?.label
  });
  const left = asType(first, target(second));
  const right = asType(second, target(first));
  const types = [left.type, right.type];
  const both = (...allowed: Value['type'][]) => types.every(type => allowed.includes(type));

  if (types.includes('interval'))
    refuse(
      t("Une durée ne se compare pas : compare deux dates, par exemple date >= CURRENT_DATE - INTERVAL '30 days'.")
    );
  if (both('currency')) {
    if (!left.unit || !right.unit || !context.scope.commonUnit(left.unit, right.unit)) mixedCurrencies();
  } else if (types.includes('currency') && both('currency', 'number')) {
    if (![left, right].some(value => value.type === 'number' && isConstant(value))) mismatch(left, right);
  } else if (!both('number') && !both('date', 'datetime') && !both('string', 'enum') && !both('boolean')) {
    mismatch(left, right);
  }
  if (ordered && (types.includes('enum') || types.includes('boolean')))
    refuse(t('Un code ou un oui/non ne s’ordonne pas : utilise =, <> ou IN.'));
  return [left, right];
}

/** Un jour comparé à un instant vaut minuit : la journée elle-même est alors mal comptée. */
function warnMidnight(left: Value, right: Value, op: string, context: Context): void {
  const [instant, day] = left.type === 'datetime' ? [left, right] : [right, left];
  if (instant.type !== 'datetime' || !isDayOnly(day)) return;
  const fromInstant =
    left === instant ? op : (({ '<': '>', '<=': '>=', '>': '<', '>=': '<=' } as Record<string, string>)[op] ?? op);
  if (fromInstant === '>=' || fromInstant === '<') return;
  context.notices.add(
    t(
      '« {{column}} » porte une heure : un jour y vaut minuit. Pour inclure toute la journée, compare avec « < jour suivant ».',
      {
        column: instant.column?.label ?? ''
      }
    )
  );
}

function equalitiesOf(left: Value, right: Value): Equality[] {
  const node = (value: Value) =>
    value.column?.node ?? (isConstant(value) ? fixedNode(value.text ?? value.key) : undefined);
  const a = node(left);
  const b = node(right);
  return a !== undefined && b !== undefined ? [{ a, b }] : [];
}

function comparison(expr: ExprBinary, context: Context): Condition {
  const operator = COMPARISONS[expr.op];
  const [left, right] = comparable(
    compileValue(expr.left, context),
    compileValue(expr.right, context),
    expr.op !== '=' && expr.op !== '!=',
    context
  );
  warnMidnight(left, right, expr.op, context);
  return {
    sql: Prisma.sql`(${left.sql} ${operator} ${right.sql})`,
    equalities: expr.op === '=' ? equalitiesOf(left, right) : [],
    values: [left, right]
  };
}

function like(expr: ExprBinary, context: Context): Condition {
  const value = compileValue(expr.left, context);
  const pattern = compileValue(expr.right, context).text;
  if (value.type === 'enum' && value.values)
    refuse(
      t('« {{column}} » contient des codes : utilise = ou IN. Codes possibles : {{codes}}.', {
        column: value.column?.label ?? '',
        codes: value.values.map(({ code }) => code).join(', ')
      })
    );
  if (value.type !== 'string' || pattern === undefined)
    return refuse(t("LIKE compare une colonne de texte à un motif entre apostrophes, par exemple '%kone%'."));
  // PostgreSQL échoue à l'exécution sur un motif qui se termine par un échappement.
  if ((/\\*$/.exec(pattern)?.[0].length ?? 0) % 2) refuse(t('Le motif de recherche ne peut pas finir par « \\ ».'));
  if ((pattern.match(/%/g)?.length ?? 0) > MAX_WILDCARDS) refuse(t('Le motif de recherche contient trop de « % ».'));
  if (++context.budget.searches > MAX_SEARCHES)
    refuse(
      t(
        'Trop de recherches de texte : {{max}} LIKE ou ILIKE au plus par requête, sous-requêtes comprises. Pour des valeurs exactes, utilise IN (…).',
        { max: MAX_SEARCHES }
      )
    );
  let text = withoutAccents(Prisma.sql`pg_catalog.left(${value.sql}, ${Prisma.raw(String(SEARCHED_CHARS))})`);
  let wanted = withoutAccents(Prisma.sql`${pattern.normalize('NFC')}::text`);
  if (expr.op.endsWith('ILIKE')) {
    text = Prisma.sql`pg_catalog.lower(${text})`;
    wanted = Prisma.sql`pg_catalog.lower(${wanted})`;
  }
  context.searched.push(value);
  // D'un texte coupé, seul un motif ouvert à la fin peut être prouvé ; tout le reste est inconnu (NULL), pour LIKE
  // comme pour sa négation.
  const matches = Prisma.sql`${text} LIKE ${wanted}`;
  const whole = Prisma.sql`NOT ${tooLong(value.sql)}`;
  const isOpen = /(^|[^\\])(\\\\)*%$/.test(pattern);
  const found = isOpen
    ? Prisma.sql`(CASE WHEN ${matches} THEN TRUE WHEN ${whole} THEN FALSE END)`
    : Prisma.sql`(CASE WHEN ${whole} THEN ${matches} END)`;
  return {
    sql: expr.op.startsWith('NOT') ? Prisma.sql`(NOT ${found})` : found,
    equalities: [],
    values: [value]
  };
}

function inSubquery(left: Value, select: SelectFromStatement, negated: boolean, context: Context): Condition {
  if (context.place !== 'where') refuse(t('Une sous-requête IN ou EXISTS n’est acceptée que dans WHERE.'));
  const { sql, column } = context.subquery(select);
  if (column.type === 'currency') refuse(t('La sous-requête d’un IN ne peut pas rendre un montant.'));
  const [value] = comparable(left, column, false, context);
  const operator = negated ? Prisma.sql`NOT IN` : Prisma.sql`IN`;
  return { sql: Prisma.sql`(${value.sql} ${operator} (${sql}))`, equalities: [], values: [value] };
}

function inList(expr: ExprBinary, context: Context): Condition {
  const negated = expr.op === 'NOT IN';
  const left = compileValue(expr.left, context);
  if (isConstant(left)) refuse(t('IN compare une colonne à une liste de valeurs.'));
  if (expr.right.type === 'select') return inSubquery(left, expr.right as SelectFromStatement, negated, context);
  let items: readonly Expr[] = [expr.right];
  if (expr.right.type === 'list') {
    only(expr.right, ['type', 'expressions']);
    items = expr.right.expressions;
  }
  if (!items.length || items.length > MAX_LIST)
    refuse(t('Une liste IN contient de 1 à {{max}} valeurs.', { max: MAX_LIST }));
  const values = items.map(item => {
    const value = compileValue(item, context);
    if (value.op !== 'literal') refuse(t('Une liste IN ne contient que des valeurs, ou une seule sous-requête.'));
    const [, typed] = comparable(left, value, false, context);
    warnMidnight(left, typed, '=', context);
    return typed;
  });
  return {
    sql: Prisma.sql`(${left.sql} ${negated ? Prisma.sql`NOT IN` : Prisma.sql`IN`} (${Prisma.join(values.map(value => value.sql))}))`,
    equalities: !negated && values.length === 1 ? equalitiesOf(left, values[0]) : [],
    values: [left]
  };
}

function between(expr: Extract<Expr, { type: 'ternary' }>, context: Context): Condition {
  only(expr, ['type', 'value', 'lo', 'hi', 'op']);
  const operator = { BETWEEN: Prisma.sql`BETWEEN`, 'NOT BETWEEN': Prisma.sql`NOT BETWEEN` }[expr.op];
  if (!operator) return refuse(t('Comparaison non acceptée.'));
  const raw = compileValue(expr.value, context);
  if (raw.type === 'unknown') refuse(t('BETWEEN porte sur une colonne.'));
  const [value, low] = comparable(raw, compileValue(expr.lo, context), true, context);
  const [, high] = comparable(raw, compileValue(expr.hi, context), true, context);
  warnMidnight(value, high, '<=', context);
  return {
    sql: Prisma.sql`(${value.sql} ${operator} ${low.sql} AND ${high.sql})`,
    equalities: [],
    values: [value, low, high]
  };
}

function unary(expr: Extract<Expr, { type: 'unary' }>, context: Context): Condition {
  only(expr, ['type', 'op', 'operand']);
  if (expr.op === 'NOT') {
    const inner = compileCondition(expr.operand, context);
    return { sql: Prisma.sql`(NOT ${inner.sql})`, equalities: [], values: inner.values };
  }
  if (expr.op === 'IS NULL' || expr.op === 'IS NOT NULL') {
    const value = compileValue(expr.operand, context);
    if (isConstant(value)) refuse(t('IS NULL porte sur une colonne.'));
    const test = expr.op === 'IS NULL' ? Prisma.sql`IS NULL` : Prisma.sql`IS NOT NULL`;
    return { sql: Prisma.sql`(${value.sql} ${test})`, equalities: [], values: [value] };
  }
  if (expr.op.startsWith('IS')) refuse(t('Pour un oui/non, écris « colonne = TRUE » ou « colonne = FALSE ».'));
  return notACondition();
}

function notACondition(): never {
  return refuse(t('Condition attendue : compare une colonne à une valeur (=, <>, <, >, IN, BETWEEN, IS NULL, ILIKE).'));
}

function conjunction(expr: Expr | null | undefined): Expr[] {
  if (!expr) return [];
  if (expr.type !== 'binary' || expr.op !== 'AND') return [expr];
  only(expr, ['type', 'left', 'right', 'op']);
  return [...conjunction(expr.left), ...conjunction(expr.right)];
}

/** Colonne sans effet d'un EXISTS : `1` ou `*`, seule et sans alias. */
function isPlaceholder(column: SelectedColumn | undefined): boolean {
  if (!column || column.alias) return false;
  const { expr } = column;
  if (expr.type !== 'integer' && (expr.type !== 'ref' || expr.name !== '*' || expr.table)) return false;
  only(column, ['expr']);
  only(expr, ['type', expr.type === 'integer' ? 'value' : 'name']);
  return true;
}

/**
 * EXISTS (SELECT 1 FROM v WHERE v.cle = x.id AND …) devient
 * x.id IN (SELECT v.cle FROM v WHERE …), compilé comme tout IN. Aucune
 * sous-requête ne voit donc jamais les colonnes de la requête qui la contient.
 */
function exists(expr: Extract<Expr, { type: 'call' }>, context: Context): Condition {
  only(expr, ['type', 'function', 'args']);
  only(expr.function, ['name']);
  const help = () =>
    refuse(
      t(
        'EXISTS n’est accepté que sous la forme EXISTS (SELECT 1 FROM vue v WHERE v.colonne = x.colonne AND …), avec une seule égalité vers la requête principale. Sinon, écris x.colonne IN (SELECT v.colonne FROM vue v WHERE …).'
      )
    );
  const [select] = expr.args;
  if (expr.args.length !== 1 || select.type !== 'select') return help();
  only(select, ['type', 'columns', 'from', 'where']);
  const [first, ...others] = select.columns ?? [];
  if (!isPlaceholder(first) || others.length) return help();

  const inner = new Set(
    (select.from ?? []).map(from =>
      from.type === 'table' ? (from.name.alias ?? from.name.name) : from.type === 'statement' ? from.alias : ''
    )
  );
  const outer = new Set(context.scope.sources.map(source => source.alias));
  const isInner = (side: Expr) => side.type === 'ref' && side.table !== undefined && inner.has(side.table.name);
  const isOuter = (side: Expr) =>
    side.type === 'ref' && side.table !== undefined && !inner.has(side.table.name) && outer.has(side.table.name);
  const parts = conjunction(select.where);
  const links = parts.flatMap(part => {
    if (part.type !== 'binary' || part.op !== '=') return [];
    only(part, ['type', 'left', 'right', 'op']);
    if (isInner(part.left) && isOuter(part.right)) return [{ part, inside: part.left, outside: part.right }];
    if (isOuter(part.left) && isInner(part.right)) return [{ part, inside: part.right, outside: part.left }];
    return [];
  });
  if (links.length !== 1) return help();
  const [{ part: link, inside, outside }] = links;
  const where = parts
    .filter(part => part !== link)
    .reduce<Expr | undefined>(
      (all, part) => (all ? { type: 'binary', op: 'AND', left: all, right: part } : part),
      undefined
    );
  const value = compileValue(outside, context);
  const membership = inSubquery(
    value,
    { type: 'select', columns: [{ expr: inside }], from: select.from, where },
    false,
    context
  );
  // EXISTS rend toujours vrai ou faux ; IN rendrait NULL sur une clé vide, et NOT EXISTS perdrait la ligne.
  return { ...membership, sql: Prisma.sql`(${value.sql} IS NOT NULL AND ${membership.sql})` };
}

export function compileCondition(expr: Expr, context: Context): Condition {
  const searches = context.budget.searches;
  const condition = compileNode(expr, context);
  if ('wide' in condition) return condition;
  return { ...condition, wide: context.budget.searches === searches ? condition.sql : undefined };
}

function compileNode(expr: Expr, context: Context): Condition {
  if (expr.type !== 'ref') charge(context, 1);
  if (expr.type === 'binary') {
    only(expr, ['type', 'left', 'right', 'op']);
    if (expr.op === 'AND' || expr.op === 'OR') {
      const left = compileCondition(expr.left, context);
      const right = compileCondition(expr.right, context);
      const values = [...left.values, ...right.values];
      return expr.op === 'AND'
        ? {
            sql: Prisma.sql`(${left.sql} AND ${right.sql})`,
            equalities: [...left.equalities, ...right.equalities],
            values,
            wide: and(left.wide, right.wide)
          }
        : { sql: Prisma.sql`(${left.sql} OR ${right.sql})`, equalities: [], values };
    }
    if (Object.prototype.hasOwnProperty.call(COMPARISONS, expr.op)) return comparison(expr, context);
    if (expr.op === 'IN' || expr.op === 'NOT IN') return inList(expr, context);
    if (expr.op === 'LIKE' || expr.op === 'NOT LIKE' || expr.op === 'ILIKE' || expr.op === 'NOT ILIKE')
      return like(expr, context);
    return notACondition();
  }
  if (expr.type === 'unary' && expr.op !== '-' && expr.op !== '+') return unary(expr, context);
  if (expr.type === 'ternary') return between(expr, context);
  if (expr.type === 'call' && expr.function.name === 'exists') return exists(expr, context);
  if (expr.type === 'ref') {
    const value = compileValue(expr, context);
    if (value.type === 'boolean') return { sql: value.sql, equalities: [], values: [value] };
  }
  // Fonctions interdites, sous-requêtes, littéraux : leur propre message, sinon celui d'une condition.
  if (expr.type !== 'boolean') compileValue(expr, context);
  return notACondition();
}
