import { Prisma } from '@prisma/client';
import type { Expr, ExprBinary, ExprCall, SelectFromStatement } from 'pgsql-ast-parser';
import { t } from '../../../../i18n';
import { only } from './ast';
import { asType, interval, numberValue, parseInterval, textValue } from './literals';
import { refuse, shown } from './refusal';
import { nodeOf, type Scope } from './scope';
import { checkTotal, refuseAverageProduct, type Total } from './totals';
import { averagedProduct, ident, isConstant, plainColumns, type Value, type ValueType } from './values';

/** Endroit de la requête : dit si un agrégat ou une sous-requête y a sa place. */
export type Place = 'select' | 'having' | 'order' | 'where' | 'on' | 'group' | 'filter' | 'argument';

/** Compteurs de toute la requête, sous-requêtes comprises. */
export interface Budget {
  /** Opérations par ligne : une colonne calculée par une sous-requête recompte à chaque citation. */
  operators: number;
  /** Recherches LIKE. */
  searches: number;
}

export interface Context {
  scope: Scope;
  budget: Budget;
  place: Place;
  /** Alias de sortie, pour expliquer pourquoi on ne peut pas les citer ici. */
  outputs?: ReadonlySet<string>;
  notices: Set<string>;
  /** SUM et AVG du SELECT : leurs photos se contrôlent une fois le GROUP BY connu. */
  totals: Total[];
  /** Textes que les LIKE du SELECT lisent. */
  searched: Value[];
  /** Compile la sous-requête d'un IN : une seule colonne, valeurs nulles écartées. */
  subquery: (select: SelectFromStatement) => { sql: Prisma.Sql; column: Value };
  /** Compile une condition ; fourni par `conditions.ts`, qui dépend de ce fichier. */
  condition: (expr: Expr, context: Context) => { sql: Prisma.Sql };
}

const FUNCTIONS = 'count, sum, avg, min, max, coalesce, nullif, round, date_trunc, extract';
const AGGREGATES: ReadonlySet<string> = new Set(['count', 'sum', 'avg', 'min', 'max']);
const PERIODS = {
  year: { name: Prisma.sql`'year'` },
  quarter: { name: Prisma.sql`'quarter'` },
  month: { name: Prisma.sql`'month'` }
} as const;
type Period = keyof typeof PERIODS;

/**
 * PostgreSQL recopie l'expression d'une sous-requête partout où elle est citée :
 * compter seulement les signes écrits laisserait l'imbrication les multiplier.
 */
const MAX_OPERATORS = 50;
const MAX_QUERY_OPERATORS = 1_000;

export function charge(context: Context, operators: number): void {
  context.budget.operators += operators;
  if (context.budget.operators > MAX_QUERY_OPERATORS) tooManyOperators();
}

const tooManyOperators = () =>
  refuse(
    t(
      'Trop de calculs : {{max}} opérations au plus par expression et {{total}} par requête, sous-requêtes comprises. Simplifie le calcul, ou fais plusieurs requêtes.',
      { max: MAX_OPERATORS, total: MAX_QUERY_OPERATORS }
    )
  );

const isNumeric = (type: ValueType) => type === 'number' || type === 'currency';
export const isTemporal = (type: ValueType) => type === 'date' || type === 'datetime';

export const TYPE_NAMES: Readonly<Record<ValueType, () => string>> = {
  string: () => t('texte'),
  enum: () => t('code'),
  unknown: () => t('texte'),
  number: () => t('nombre'),
  currency: () => t('montant'),
  date: () => t('date'),
  datetime: () => t('date et heure'),
  boolean: () => t('oui/non'),
  interval: () => t('durée')
};

function scalar(
  op: string,
  type: ValueType,
  sql: Prisma.Sql,
  parts: readonly Value[],
  extra: Partial<Value> = {}
): Value {
  return { sql, type, key: `${op}(${parts.map(part => part.key).join(',')})`, op, parts, ...extra };
}

/** Aucune colonne lue à travers une jointure qui répète ses lignes : la valeur peut être additionnée. */
export type Grain = 'once' | 'repeated' | 'none';

/**
 * Un seul terme répété suffit à gonfler un total. Exceptions : un taux répété
 * qui multiplie une valeur de ligne unique (montant × taux de la règle), et le
 * diviseur, qui ne s'additionne pas. Quantité × prix unitaire : seule la
 * quantité compte, elle ne doit pas être répétée.
 */
export function grainOf(value: Value, scope: Scope): Grain {
  if (value.column) return value.column.clean && !scope.repeats(value.column.source) ? 'once' : 'repeated';
  const product = averagedProduct(value);
  if (product) return grainOf(product.additive, scope);
  const grains = value.parts.map(part => grainOf(part, scope));
  if (value.op === '/' && grains[0] !== 'none') return grains[0];
  const isRate = (part: Value, index: number) => part.type === 'number' && grains[index] === 'repeated';
  if (value.op === '*' && grains.includes('once') && value.parts.some(isRate)) return 'once';
  return grains.includes('repeated') ? 'repeated' : grains.includes('once') ? 'once' : 'none';
}

function reference(expr: Extract<Expr, { type: 'ref' }>, context: Context): Value {
  only(expr, ['type', 'table', 'name']);
  if (expr.table?.schema) refuse(t('N’écris pas de schéma : seulement alias.colonne.'));
  if (expr.table) only(expr.table, ['name']);
  if (expr.name === '*') refuse(t('« * » n’est accepté que dans COUNT(*) : écris le nom de chaque colonne.'));
  const alias = expr.table?.name;
  const found = context.scope.find(expr.name, alias);
  if (!found) {
    if (alias === undefined && context.outputs?.has(expr.name))
      refuse(
        t('L’alias « {{alias}} » ne peut pas être cité ici : répète l’expression, ou utilise une sous-requête.', {
          alias: shown(expr.name)
        })
      );
    return context.scope.unknown(expr.name, alias);
  }
  const { source, column } = found;
  charge(context, column.cost ?? 0);
  const node = nodeOf(source.index, column.name);
  return {
    sql: Prisma.sql`${ident(source.alias)}.${ident(column.name)}`,
    type: column.type,
    key: `c:${node}`,
    op: 'column',
    parts: [],
    column: { ...column, node, source: source.index },
    unit: column.unit,
    values: column.values
  };
}

/** Jour courant en UTC, comme les dates des vues : ne dépend pas du fuseau du serveur. */
function today(): Value {
  return {
    sql: Prisma.sql`(pg_catalog.now() AT TIME ZONE 'UTC')::date`,
    type: 'date',
    key: 'today',
    op: 'literal',
    parts: []
  };
}

/** Jour d'une valeur, sans passer par le fuseau de la session. */
const asDay = (value: Value) => (value.type === 'date' ? value.sql : Prisma.sql`(${value.sql})::date`);

function combineUnits(values: readonly Value[], scope: Scope): string | undefined {
  let unit: string | undefined;
  for (const value of values) {
    if (value.type !== 'currency' || value.unit === undefined) continue;
    const common = unit === undefined ? value.unit : scope.commonUnit(unit, value.unit);
    if (common === undefined) return mixedCurrencies();
    unit = common;
  }
  return unit;
}

export function mixedCurrencies(): never {
  return refuse(
    t(
      'Deux montants de vues différentes ne se combinent que si leurs devises sont égales : ajoute « a.currency = b.currency » à la jointure.'
    )
  );
}

function shiftDate(op: '+' | '-', left: Value, right: Value): Value {
  const [date, shift] = op === '+' && isTemporal(right.type) ? [right, left] : [left, right];
  let step = shift;
  if (shift.number !== undefined) step = interval(shift.number, 'days');
  if (!isTemporal(date.type) || step.type !== 'interval')
    return refuse(t("Une date se décale d’une durée fixe : date + INTERVAL '3 months', ou date + 30 (jours)."));
  const moved = Prisma.sql`(${date.sql} ${op === '+' ? Prisma.sql`+` : Prisma.sql`-`} ${step.sql})`;
  return scalar(op, date.type, date.type === 'date' ? Prisma.sql`${moved}::date` : moved, [date, step]);
}

function arithmetic(expr: ExprBinary, context: Context): Value {
  const op = expr.op as '+' | '-' | '*' | '/';
  let left = compileValue(expr.left, context);
  let right = compileValue(expr.right, context);
  if (isTemporal(left.type)) right = asType(right, { type: 'date' });
  if (isTemporal(right.type)) left = asType(left, { type: 'date' });
  if (op === '-' && isTemporal(left.type) && isTemporal(right.type))
    // Nombre de jours calendaires, même si l'une des deux valeurs porte une heure.
    return scalar('-', 'number', Prisma.sql`(${asDay(left)} - ${asDay(right)})`, [left, right]);
  if ((op === '+' || op === '-') && (isTemporal(left.type) || isTemporal(right.type)))
    return shiftDate(op, left, right);
  if (!isNumeric(left.type) || !isNumeric(right.type))
    return refuse(
      t('Calcul impossible entre {{left}} et {{right}} : + - * / s’appliquent à des nombres ou à des montants.', {
        left: TYPE_NAMES[left.type](),
        right: TYPE_NAMES[right.type]()
      })
    );
  return calculate(op, left, right, context.scope);
}

/**
 * Résultat de chaque calcul : 28 chiffres avant la virgule, 20 après. Sans
 * borne, des produits imbriqués fabriquent un nombre de milliers de chiffres,
 * que l'API met des minutes à décoder. Vingt décimales, et non dix comme en
 * sortie : un taux arrondi à dix fausse de 23 francs un total de mille milliards.
 */
const bounded = (sql: Prisma.Sql) => Prisma.sql`${sql}::numeric(48,20)`;

function calculate(op: '+' | '-' | '*' | '/', left: Value, right: Value, scope: Scope): Value {
  if (op === '*' || op === '/') refuseAverageProduct(left, right);
  const amounts = [left, right].filter(value => value.type === 'currency').length;
  const parts = [left, right];
  // `numeric` partout : ni division entière, ni dépassement d'un entier.
  const a = Prisma.sql`(${left.sql})::numeric`;
  const b = Prisma.sql`(${right.sql})::numeric`;
  if (op === '+' || op === '-') {
    if (amounts === 1) return refuse(t('Un montant ne s’ajoute qu’à un montant de même devise, pas à un nombre.'));
    const sql = op === '+' ? Prisma.sql`(${a} + ${b})` : Prisma.sql`(${a} - ${b})`;
    return scalar(op, left.type, bounded(sql), parts, { unit: combineUnits(parts, scope) });
  }
  if (op === '*') {
    if (amounts === 2) return refuse(t('Deux montants ne se multiplient pas entre eux.'));
    const unit = left.unit ?? right.unit;
    return scalar(op, amounts ? 'currency' : 'number', bounded(Prisma.sql`(${a} * ${b})`), parts, { unit });
  }
  if (right.number === 0) return refuse(t('Division par zéro.'));
  if (right.type === 'currency' && left.type !== 'currency')
    return refuse(t('Un nombre ne se divise pas par un montant.'));
  // Même devise exigée : le rapport de deux montants est alors un simple nombre.
  if (amounts === 2) combineUnits(parts, scope);
  const sql = bounded(Prisma.sql`(${a} / nullif(${b}, 0))`);
  return amounts === 1 ? scalar(op, 'currency', sql, parts, { unit: left.unit }) : scalar(op, 'number', sql, parts);
}

function negate(expr: Extract<Expr, { type: 'unary' }>, context: Context): Value {
  only(expr, ['type', 'op', 'operand']);
  const value = compileValue(expr.operand, context);
  if (!isNumeric(value.type)) return refuse(t('Le signe « - » ne s’applique qu’à un nombre ou à un montant.'));
  if (expr.op === '+') return value;
  if (value.number !== undefined) return numberValue(-value.number);
  return scalar('neg', value.type, Prisma.sql`(- (${value.sql}))`, [value], { unit: value.unit });
}

function period(name: string): Period {
  const wanted = name.toLowerCase();
  return Object.prototype.hasOwnProperty.call(PERIODS, wanted)
    ? (wanted as Period)
    : refuse(t('Période « {{period}} » non acceptée : year, quarter ou month.', { period: shown(name) }));
}

/** `timestamp` sans fuseau : date_trunc(date) passerait sinon par le fuseau de la session. */
const asTimestamp = (value: Value) => Prisma.sql`(${value.sql})::timestamp`;

function temporal(value: Value, fn: string): Value {
  const typed = asType(value, { type: 'date' });
  if (!isTemporal(typed.type)) refuse(t('{{function}} s’applique à une date.', { function: fn }));
  return typed;
}

function extract(expr: Extract<Expr, { type: 'extract' }>, context: Context): Value {
  only(expr, ['type', 'field', 'from']);
  only(expr.field, ['name']);
  const field = period(expr.field.name);
  const value = temporal(compileValue(expr.from, context), 'EXTRACT');
  const sql = Prisma.sql`pg_catalog.date_part(${PERIODS[field].name}, ${asTimestamp(value)})::integer`;
  return scalar(`extract_${field}`, 'number', sql, [value]);
}

/** Seules conversions reconnues : un texte écrit comme date, date et heure, ou durée. */
function typedLiteral(expr: Extract<Expr, { type: 'cast' }>): Value {
  only(expr, ['type', 'operand', 'to']);
  only(expr.to, ['name']);
  const type = 'name' in expr.to ? expr.to.name : '';
  if (expr.operand.type === 'string') {
    only(expr.operand, ['type', 'value']);
    if (type === 'interval') return parseInterval(expr.operand.value);
    if (type === 'date') return asType(textValue(expr.operand.value), { type: 'date' });
    if (type === 'timestamp') return asType(textValue(expr.operand.value), { type: 'datetime' });
  }
  return refuse(
    t(
      'Les conversions de type (CAST, ::) ne sont pas acceptées : utilise la colonne telle quelle, et écris une date entre apostrophes.'
    )
  );
}

function aggregatePlace(place: Place): void {
  if (place === 'select' || place === 'having' || place === 'order') return;
  if (place === 'argument')
    refuse(t('Un agrégat ne peut pas en contenir un autre : calcule le premier dans une sous-requête FROM.'));
  refuse(t('Un agrégat n’est accepté que dans SELECT, HAVING et ORDER BY : filtre un total avec HAVING.'));
}

function countAll(expr: ExprCall): boolean {
  const [argument] = expr.args;
  if (expr.args.length !== 1 || argument.type !== 'ref' || argument.name !== '*' || argument.table) return false;
  only(argument, ['type', 'name']);
  return true;
}

function warnRepeatedCount(context: Context, source?: string): void {
  context.notices.add(
    source === undefined
      ? t(
          'COUNT(*) compte les lignes de la jointure, où chaque élément peut être répété : COUNT(DISTINCT alias.id) compte les éléments.'
        )
      : t(
          'COUNT compte plusieurs fois les lignes de « {{source}} », répétées par la jointure : COUNT(DISTINCT …) les compte une seule fois.',
          { source }
        )
  );
}

function refuseRepeatedTotal(value: Value, fn: string, context: Context): never {
  const { scope } = context;
  const repeated = plainColumns(value).find(column => !column.clean || scope.repeats(column.source));
  if (repeated && !repeated.clean)
    return refuse(
      t(
        '{{function}} compterait plusieurs fois les mêmes lignes : la sous-requête « {{source}} » a déjà répété ou fusionné « {{column}} ». Calcule ce total directement sur la vue, ou ajoute sa clé (id) aux colonnes de la sous-requête.',
        { function: fn.toUpperCase(), source: scope.sources[repeated.source].alias, column: repeated.name }
      )
    );
  return refuse(
    t(
      '{{function}} compterait plusieurs fois les lignes de « {{source}} », répétées par une jointure. Calcule ce total sans la jointure, ou agrège d’abord l’autre vue dans une sous-requête : JOIN (SELECT cle, currency, SUM(…) AS total FROM … GROUP BY cle, currency) x ON x.cle = {{source}}.… AND x.currency = {{source}}.currency.',
      {
        function: fn.toUpperCase(),
        source: repeated ? scope.sources[repeated.source].alias : ''
      }
    )
  );
}

function aggregate(expr: ExprCall, context: Context): Value {
  const name = expr.function.name as 'count' | 'sum' | 'avg' | 'min' | 'max';
  only(expr, ['type', 'function', 'args', 'distinct', 'filter']);
  aggregatePlace(context.place);
  if (expr.distinct && (expr.distinct !== 'distinct' || name !== 'count'))
    refuse(t('DISTINCT n’est accepté que dans COUNT(DISTINCT colonne).'));
  if (expr.args.length !== 1) refuse(t('{{function}} attend une seule valeur.', { function: name.toUpperCase() }));
  const { scope } = context;
  const condition = expr.filter && context.condition(expr.filter, { ...context, place: 'filter' }).sql;
  const filter = condition ? Prisma.sql` FILTER (WHERE ${condition})` : Prisma.empty;
  const suffix = condition ? ` filter ${JSON.stringify([condition.sql, condition.values])}` : '';

  if (countAll(expr)) {
    if (name !== 'count' || expr.distinct) refuse(t('« * » n’est accepté que dans COUNT(*).'));
    if (scope.sources.length > 1 && scope.sources.every(source => scope.repeats(source.index)))
      warnRepeatedCount(context);
    const sql = Prisma.sql`pg_catalog.count(*)${filter}`;
    return { sql, type: 'number', key: `count(*)${suffix}`, op: 'count', parts: [], aggregate: 'count' };
  }

  const value = compileValue(expr.args[0], { ...context, place: 'argument' });
  if (isConstant(value))
    refuse(
      t('{{function}} attend une colonne ; pour compter les lignes, écris COUNT(*).', { function: name.toUpperCase() })
    );
  if (value.type === 'interval') refuse(t('Une durée ne s’agrège pas.'));
  const repeated = grainOf(value, scope) === 'repeated';

  if (name === 'count') {
    const [column] = plainColumns(value);
    if (repeated && !expr.distinct && column) warnRepeatedCount(context, scope.sources[column.source].alias);
    const sql = expr.distinct
      ? Prisma.sql`pg_catalog.count(DISTINCT ${value.sql})${filter}`
      : Prisma.sql`pg_catalog.count(${value.sql})${filter}`;
    const kind = expr.distinct ? 'countDistinct' : 'count';
    return { sql, type: 'number', key: `${kind}(${value.key})${suffix}`, op: 'count', parts: [value], aggregate: kind };
  }
  if ((name === 'sum' || name === 'avg') && !isNumeric(value.type))
    refuse(
      t('{{function}} s’applique à un nombre ou à un montant, pas à : {{type}}.', {
        function: name.toUpperCase(),
        type: TYPE_NAMES[value.type]()
      })
    );
  if (value.type === 'boolean') refuse(t('Un oui/non se compte : COUNT(*) FILTER (WHERE colonne = TRUE).'));
  if (name === 'sum' || name === 'avg') {
    checkTotal(name, value);
    if (repeated) refuseRepeatedTotal(value, name, context);
    context.totals.push({ fn: name, value, filtered: condition !== undefined });
  }
  const fn = { sum: Prisma.sql`sum`, avg: Prisma.sql`avg`, min: Prisma.sql`min`, max: Prisma.sql`max` }[name];
  return {
    sql: Prisma.sql`pg_catalog.${fn}(${value.sql})${filter}`,
    type: value.type,
    key: `${name}(${value.key})${suffix}`,
    op: name,
    parts: [value],
    aggregate: name,
    unit: value.unit,
    values: value.values
  };
}

function coalesce(args: readonly Value[], scope: Scope): Value {
  if (args.length < 2 || args.length > 5) refuse(t('COALESCE attend de 2 à 5 valeurs.'));
  const model = args.find(value => !isConstant(value));
  if (!model) return refuse(t('COALESCE attend au moins une colonne.'));
  // Un code remplacé par un texte libre n'est plus un code : l'ensemble devient un texte.
  const type = model.type === 'enum' ? 'string' : model.type;
  const typed = args.map(value => asType(value, { type }));
  for (const value of typed) {
    const same =
      value.type === type ||
      (type === 'string' && value.type === 'enum') ||
      (type === 'currency' && value.type === 'number' && isConstant(value));
    if (!same)
      refuse(
        t('COALESCE mélange {{left}} et {{right}} : ses valeurs doivent être de même nature.', {
          left: TYPE_NAMES[type](),
          right: TYPE_NAMES[value.type]()
        })
      );
  }
  const sql = Prisma.sql`coalesce(${Prisma.join(typed.map(value => value.sql))})`;
  return scalar('coalesce', type, sql, typed, { unit: combineUnits(typed, scope) });
}

function round(args: readonly Value[]): Value {
  const [value, digits] = args;
  const places = digits === undefined ? 0 : digits.number;
  if (
    !value ||
    args.length > 2 ||
    !isNumeric(value.type) ||
    places === undefined ||
    !Number.isInteger(places) ||
    places < 0 ||
    places > 6
  )
    return refuse(t('ROUND attend un nombre ou un montant, puis un nombre de décimales de 0 à 6.'));
  const sql = Prisma.sql`pg_catalog.round((${value.sql})::numeric, ${places}::integer)`;
  return scalar(`round${places}`, value.type, sql, [value], { unit: value.unit });
}

function call(expr: ExprCall, context: Context): Value {
  only(expr.function, ['name']);
  const { name } = expr.function;
  if (AGGREGATES.has(name)) return aggregate(expr, context);
  if (name !== 'coalesce' && name !== 'nullif' && name !== 'round' && name !== 'date_trunc')
    return refuse(
      t(
        'Fonction « {{function}} » non acceptée. Fonctions permises : {{functions}}. Pour chercher un texte, ILIKE ignore déjà la casse et les accents ; pour la date du jour, CURRENT_DATE.',
        {
          function: shown(name),
          functions: FUNCTIONS
        }
      )
    );
  only(expr, ['type', 'function', 'args']);
  const args = expr.args.map(argument => compileValue(argument, context));
  if (name === 'coalesce') return coalesce(args, context.scope);
  if (name === 'round') return round(args);
  if (args.length !== 2) return refuse(t('{{function}} attend deux valeurs.', { function: name.toUpperCase() }));
  if (name === 'nullif') {
    if (!isNumeric(args[0].type) || args[1].number !== 0) refuse(t('Seul NULLIF(nombre, 0) est accepté.'));
    return scalar('nullif', args[0].type, Prisma.sql`nullif(${args[0].sql}, 0)`, args, { unit: args[0].unit });
  }
  const unit = period(args[0].text ?? '');
  const value = temporal(args[1], 'DATE_TRUNC');
  const sql = Prisma.sql`pg_catalog.date_trunc(${PERIODS[unit].name}, ${asTimestamp(value)})::date`;
  return scalar(`trunc_${unit}`, 'date', sql, [value]);
}

const OPERATIONS: ReadonlySet<string> = new Set(['unary', 'binary', 'extract', 'call']);

/** Expression qui rend une valeur, avec le nombre d'opérations qu'elle demande. */
export function compileValue(expr: Expr, context: Context): Value {
  const before = context.budget.operators;
  if (OPERATIONS.has(expr.type)) charge(context, 1);
  const value = compileNode(expr, context);
  const cost = context.budget.operators - before;
  if (cost > MAX_OPERATORS) tooManyOperators();
  return cost ? { ...value, cost } : value;
}

/** Tout nœud absent de ce `switch` est refusé. */
function compileNode(expr: Expr, context: Context): Value {
  switch (expr.type) {
    case 'ref':
      return reference(expr, context);
    case 'integer':
    case 'numeric':
      only(expr, ['type', 'value']);
      return numberValue(expr.value);
    case 'string':
      only(expr, ['type', 'value']);
      return textValue(expr.value);
    case 'boolean':
      only(expr, ['type', 'value']);
      return {
        sql: expr.value ? Prisma.sql`TRUE` : Prisma.sql`FALSE`,
        type: 'boolean',
        key: `b:${expr.value}`,
        op: 'literal',
        parts: []
      };
    case 'keyword':
      only(expr, ['type', 'keyword']);
      if (expr.keyword === 'current_date') return today();
      return refuse(
        t('« {{word}} » n’est pas accepté. Pour la date du jour, utilise CURRENT_DATE.', { word: shown(expr.keyword) })
      );
    case 'unary':
      if (expr.op === '-' || expr.op === '+') return negate(expr, context);
      break;
    case 'binary':
      only(expr, ['type', 'left', 'right', 'op']);
      if (expr.op === '+' || expr.op === '-' || expr.op === '*' || expr.op === '/') return arithmetic(expr, context);
      break;
    case 'extract':
      return extract(expr, context);
    case 'cast':
      return typedLiteral(expr);
    case 'call':
      if (expr.function.name === 'exists' && !expr.function.schema) break;
      return call(expr, context);
    case 'null':
      return refuse(t('NULL ne se compare pas et ne se calcule pas : utilise IS NULL ou IS NOT NULL.'));
    case 'select':
      return refuse(
        t('Une sous-requête n’est acceptée que dans FROM (…) alias, IN (…) ou EXISTS (…), pas comme valeur.')
      );
    case 'ternary':
      break;
    default:
      return refuse(t('Construction non acceptée : {{construct}}.', { construct: shown(expr.type) }));
  }
  return refuse(t('Une condition n’est acceptée que dans WHERE, ON, HAVING ou FILTER, pas comme valeur.'));
}
