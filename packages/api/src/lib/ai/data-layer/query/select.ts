import { Prisma } from '@prisma/client';
import type { Expr, From, OrderByStatement, SelectedColumn, SelectFromStatement } from 'pgsql-ast-parser';
import { t } from '../../../../i18n';
import { viewColumnNames } from '../generate-views';
import type { DataAccess, DataRegistry } from '../registry';
import type { DataEntity } from '../types';
import { only } from './ast';
import { and, compileCondition, tooLong, type Condition } from './conditions';
import { compileValue, grainOf, type Budget, type Context } from './expressions';
import { readableView, refuse, shown } from './refusal';
import { fixedNode, isFixed, nodeOf, Scope, uniqueColumns, type Equality, type Source } from './scope';
import { checkSnapshots, pendingLimits, type Total } from './totals';
import { QUERY_MAX_COLUMNS, QUERY_MAX_ROWS } from './types';
import {
  allColumns,
  amountsIn,
  hasAggregate,
  ident,
  isConstant,
  isName,
  isRatio,
  isStatusOpen,
  openStatusFilters,
  type StatusFilter,
  NEVER_PINNED,
  traitsOf,
  plainColumns,
  type Node,
  type SourceColumn,
  type TotalLimit,
  type Value
} from './values';

const MAX_JOINS = 6;
const MAX_SOURCES = 10;
const MAX_SUBQUERIES = 5;
const MAX_NESTING = 3;
const MAX_KEYS = 8;
const MAX_OFFSET = 10_000;

/** Ce que partagent la requête et ses sous-requêtes. */
export interface Environment {
  access: DataAccess;
  registry: DataRegistry;
  views: Map<string, DataEntity>;
  notices: Set<string>;
  sources: number;
  subqueries: number;
  /** Un LIMIT ou un OFFSET est écrit quelque part : un total porterait sur d'autres lignes que celles rendues. */
  sliced?: boolean;
  budget: Budget;
  /** Lectures qui trouvent un texte cherché plus long que la borne des recherches. */
  probes: Prisma.Sql[];
}

export interface Output {
  key: string;
  label: string;
  value: Value;
  /** Colonne de devise d'un montant, ou code fixé par un filtre quand aucune colonne ne la montre. */
  currencyKey?: string;
  currencyCode?: string;
  /** Vrai si la valeur peut être additionnée sur les lignes du résultat sans double compte. */
  additive: boolean;
}

export interface Plan {
  scope: Scope;
  /** Colonnes lues par le WHERE et le GROUP BY. */
  touched: ReadonlySet<Node>;
  /** Entité de chaque source qui est une vue, par rang. */
  entities: readonly (DataEntity | undefined)[];
  outputs: readonly Output[];
  /** Ni agrégat, ni GROUP BY, ni DISTINCT. */
  isList: boolean;
  isAggregated: boolean;
  /** Clés uniques du résultat, en noms de colonnes de sortie. */
  keys: readonly (readonly string[])[];
  order: Prisma.Sql;
  limit?: number;
  offset?: number;
  /** SELECT sans ORDER BY, LIMIT ni OFFSET ; `hidden` ajoute des colonnes à la fin. */
  body(hidden?: readonly Prisma.Sql[]): Prisma.Sql;
}

type Role = 'top' | 'from' | 'in';

// @i18n-keys
const FIXED_LABELS = {
  currency: 'Devise',
  count: 'Nombre',
  sum: 'Total',
  avg: 'Valeur moyenne',
  min: 'Minimum',
  max: 'Maximum',
  year: 'Année',
  quarter: 'Trimestre',
  month: 'Mois',
  value: 'Valeur'
};

/* ------------------------------------------------------------------ FROM */

/** Un état par photo sans photo déclarée ne s'additionne jamais. */
function viewLimits(
  entity: DataEntity,
  column: DataEntity['columns'][number],
  index: number
): TotalLimit[] | undefined {
  const totals = 'totals' in column ? column.totals : undefined;
  const within = 'within' in column ? column.within : undefined;
  const fixed = (names: readonly string[]) => names.map(name => ({ name, nodes: [nodeOf(index, name)] }));
  const limits: TotalLimit[] = [];
  if (totals) {
    const snapshot = totals === 'PER_SNAPSHOT' ? (entity.snapshot?.columns ?? []) : [];
    const kind = totals === 'PER_SNAPSHOT' && !snapshot.length ? 'NEVER' : totals;
    limits.push({ totals: kind, column: column.name, entity, snapshot: fixed(snapshot) });
  }
  if (within)
    limits.push({
      totals: 'WITHIN',
      column: column.name,
      entity,
      snapshot: fixed(within),
      comparable: 'comparable' in column ? column.comparable : undefined
    });
  return limits.length ? limits : undefined;
}

/** Colonnes de statut qu'un total automatique exige de voir fixées. */
function openStatuses(entity: DataEntity, index: number): readonly Node[] | undefined {
  if (!entity.totalFilters) return undefined;
  return entity.totalFilters.length ? entity.totalFilters.map(name => nodeOf(index, name)) : [NEVER_PINNED];
}

function statusFilters(entity: DataEntity, index: number): readonly StatusFilter[] | undefined {
  const columns = entity.totalFilters?.map(name => ({
    label: entity.columns.find(column => column.name === name)!.label,
    node: nodeOf(index, name)
  }));
  return columns && [{ entity, columns }];
}

function viewColumns(entity: DataEntity, index: number): Map<string, SourceColumn> {
  const declared = new Map(entity.columns.map(column => [column.name, column]));
  const columns = new Map<string, SourceColumn>();
  for (const name of viewColumnNames(entity)) {
    const column = declared.get(name);
    columns.set(name, {
      name,
      label: column?.label ?? FIXED_LABELS.currency,
      type: column?.type ?? 'string',
      values: column?.type === 'enum' ? column.values : undefined,
      isCurrencyCode: !column,
      unit: column?.type === 'currency' ? nodeOf(index, 'currency') : undefined,
      origin: { entity, column: name },
      clean: true,
      open: column?.type === 'currency' ? openStatuses(entity, index) : undefined,
      statuses: column?.type === 'currency' || column?.type === 'number' ? statusFilters(entity, index) : undefined,
      limits: column && viewLimits(entity, column, index)
    });
  }
  return columns;
}

/** Limites d'une colonne de sous-requête : une photo ne se retrouve dehors que par ses colonnes rendues telles quelles. */
const outerLimits = (value: Value, plan: Plan, index: number): TotalLimit[] =>
  pendingLimits(value, plan.scope).map(limit => ({
    ...limit,
    snapshot: limit.snapshot.map(({ name, nodes }) => ({
      name,
      nodes: plan.outputs
        .filter(output => output.value.column && nodes.includes(output.value.column.node))
        .map(({ key }) => nodeOf(index, key))
    }))
  }));

/** Colonnes que le WHERE ou le GROUP BY lit : leurs statuts ne sont plus comptés en silence. */
const touchedNodes = (values: readonly Value[]): Set<Node> =>
  new Set(values.flatMap(allColumns).map(({ node }) => node));

/** Un statut non traité dans la sous-requête se traite dehors, par la colonne de statut qu'elle rend. */
const outerStatuses = (value: Value, plan: Plan, index: number): StatusFilter[] =>
  allColumns(value)
    .flatMap(column => openStatusFilters(column, plan.touched))
    .map(({ entity, columns }) => ({
      entity,
      columns: columns.flatMap(({ label, node }) =>
        plan.outputs
          .filter(output => output.value.column?.node === node)
          .map(({ key }) => ({ label, node: nodeOf(index, key) }))
          .concat({ label, node })
      )
    }));

/** Un seul avertissement par vue : le texte est le même pour toutes ses colonnes. */
function warnStatuses(totals: readonly Total[], touched: ReadonlySet<Node>, notices: Set<string>): void {
  const columns = totals.flatMap(total => allColumns(total.value));
  for (const { entity, columns: statuses } of columns.flatMap(column => openStatusFilters(column, touched))) {
    const view = t(entity.label);
    const names = [...new Set(statuses.map(({ label }) => t(label)))].join(', ');
    notices.add(
      names
        ? t(
            '« {{view}} » : ce total compte tous les statuts, y compris annulés ou brouillons, sauf filtre sur {{columns}}.',
            {
              view,
              columns: `« ${names} »`
            }
          )
        : t(
            '« {{view}} » : ce total compte toutes les pièces, y compris annulées ou brouillons, faute de statut à filtrer.',
            {
              view
            }
          )
    );
  }
}

function planColumns(plan: Plan, index: number): Map<string, SourceColumn> {
  return new Map(
    plan.outputs.map(({ key, label, value, currencyKey, currencyCode, additive }) => {
      const unit = currencyKey ? nodeOf(index, currencyKey) : currencyCode ? fixedNode(currencyCode) : undefined;
      const type = value.type as SourceColumn['type'];
      const isCurrencyCode = value.column?.isCurrencyCode ?? false;
      const column = { name: key, label, type, values: value.values, isCurrencyCode, unit };
      return [
        key,
        {
          ...column,
          origin: value.column?.origin,
          clean: additive,
          isRatio: isRatio(value),
          limits: outerLimits(value, plan, index),
          open: isStatusOpen(value, plan.scope.pinned) ? [NEVER_PINNED] : undefined,
          statuses: outerStatuses(value, plan, index),
          ...traitsOf(value),
          cost: value.cost
        }
      ];
    })
  );
}

function sourceName(name: string): string {
  if (!isName(name))
    refuse(
      t('Alias « {{alias}} » invalide : minuscules sans accent, chiffres et _, 40 caractères au plus.', {
        alias: shown(name)
      })
    );
  return name;
}

function compileSource(from: From, scope: Scope, env: Environment, depth: number, always: boolean) {
  if (++env.sources > MAX_SOURCES) refuse(t('Trop de vues dans la requête : {{max}} au plus.', { max: MAX_SOURCES }));
  const index = scope.sources.length;
  if (from.type === 'table') {
    only(from, ['type', 'name', 'join']);
    if (from.name.schema) refuse(t('N’écris pas de schéma : seulement le nom de la vue.'));
    only(from.name, ['name', 'alias']);
    const entity = readableView(from.name.name, env.access, env.registry);
    env.views.set(entity.name, entity);
    const alias = sourceName(from.name.alias ?? from.name.name);
    const sql = Prisma.sql`assistant_read.${ident(entity.name)} AS ${ident(alias)}`;
    const keys = [...uniqueColumns(env.registry, entity.name)].map(column => [column]);
    scope.add({ index, alias, sql, columns: viewColumns(entity, index), keys, always });
    if (entity.currency && 'fixed' in entity.currency) {
      const currency = { a: nodeOf(index, 'currency'), b: fixedNode(entity.currency.fixed) };
      scope.learn([{ ...currency, owner: index, declared: true }]);
    }
    return entity;
  }
  if (from.type !== 'statement')
    return refuse(t('FROM ne lit que des vues ou des sous-requêtes, jamais une fonction.'));
  only(from, ['type', 'statement', 'alias', 'join']);
  const plan = compileNested(from.statement as SelectFromStatement, env, 'from', depth);
  const alias = sourceName(from.alias);
  const sql = Prisma.sql`(${bounded(plan)}) AS ${ident(alias)}`;
  scope.add({ index, alias, sql, columns: planColumns(plan, index), keys: plan.keys, always });
  return undefined;
}

function compileNested(select: SelectFromStatement, env: Environment, role: Role, depth: number): Plan {
  if (++env.subqueries > MAX_SUBQUERIES || depth >= MAX_NESTING)
    refuse(
      t('Trop de sous-requêtes : {{max}} au plus, sur {{depth}} niveaux.', { max: MAX_SUBQUERIES, depth: MAX_NESTING })
    );
  if (select.type !== 'select') refuse(t('Une sous-requête est un SELECT simple.'));
  return compileSelect(select, env, role, depth + 1);
}

/** Requête complète, avec son ordre et ses bornes écrites par le modèle. */
export function bounded(plan: Plan): Prisma.Sql {
  const limit = plan.limit === undefined ? Prisma.empty : Prisma.sql` LIMIT ${plan.limit}::integer`;
  const offset = plan.offset ? Prisma.sql` OFFSET ${plan.offset}::integer` : Prisma.empty;
  return Prisma.sql`${plan.body()}${plan.order}${limit}${offset}`;
}

type Origin = NonNullable<SourceColumn['origin']>;

function isDeclared(a: Origin | undefined, b: Origin | undefined): boolean {
  const links = (from: Origin, to: Origin) =>
    (from.entity.relations ?? []).some(
      relation =>
        relation.view === to.entity.name && relation.localColumn === from.column && relation.remoteColumn === to.column
    );
  return Boolean(a && b && (links(a, b) || links(b, a)));
}

/** Conditions de jointure possibles, dans les mots de la requête : toutes les vues citées sont déjà lisibles. */
function possibleJoins(scope: Scope, joined: Source): string[] {
  return scope.sources
    .filter(source => source !== joined)
    .flatMap(source =>
      [...joined.columns.values()].flatMap(column =>
        [...source.columns.values()]
          .filter(other => isDeclared(column.origin, other.origin))
          .map(other => `${joined.alias}.${column.name} = ${source.alias}.${other.name}`)
      )
    );
}

function compileFrom(select: SelectFromStatement, scope: Scope, context: Context, env: Environment, depth: number) {
  const items = select.from ?? [];
  if (!items.length) refuse(t('La requête doit lire une vue : SELECT … FROM vue.'));
  if (items.length > MAX_JOINS + 1) refuse(t('Trop de jointures : {{max}} au plus.', { max: MAX_JOINS }));
  const entities: (DataEntity | undefined)[] = [];
  const parts: Prisma.Sql[] = [];
  const wide: Prisma.Sql[] = [];
  items.forEach((item, index) => {
    const { join } = item;
    if (Boolean(join) !== index > 0) refuse(t('Sépare les vues par JOIN … ON …, pas par une virgule.'));
    if (join && join.type !== 'INNER JOIN' && join.type !== 'LEFT JOIN')
      refuse(
        t(
          'Seuls INNER JOIN et LEFT JOIN sont acceptés, avec une condition ON : écris « JOIN vue v ON v.colonne = u.colonne ».'
        )
      );
    const inner = join?.type !== 'LEFT JOIN';
    entities.push(compileSource(item, scope, env, depth, inner));
    const source = scope.sources[index];
    if (!join) {
      parts.push(source.sql);
      wide.push(source.sql);
      return;
    }
    only(join, ['type', 'on']);
    const on = join.on ? compileCondition(join.on, { ...context, place: 'on' }) : undefined;
    const links = (on?.equalities ?? []).filter(({ a, b }) => {
      const sides = [a, b].map(node => (isFixed(node) ? undefined : scope.column(node)));
      return (
        new Set([a, b].map(node => node.startsWith(`${index}.`))).size === 2 &&
        isDeclared(sides[0]?.origin, sides[1]?.origin)
      );
    });
    if (!on || !links.length) return refuseJoin(scope, source);
    scope.learn(inner ? on.equalities : owned(on.equalities, index));
    const joined = Prisma.sql`${inner ? Prisma.sql`INNER JOIN` : Prisma.sql`LEFT JOIN`} ${source.sql}`;
    parts.push(Prisma.sql`${joined} ON ${on.sql}`);
    wide.push(Prisma.sql`${joined} ON ${on.wide ?? Prisma.sql`TRUE`}`);
  });
  return { entities, sql: Prisma.join(parts, ' '), wide: Prisma.join(wide, ' ') };
}

/** Un LEFT JOIN n'apprend rien sur les sources qui le précèdent. */
function owned(equalities: readonly Equality[], index: number): Equality[] {
  return equalities
    .filter(({ a, b }) => a.startsWith(`${index}.`) || b.startsWith(`${index}.`))
    .map(equality => ({ ...equality, owner: index }));
}

function refuseJoin(scope: Scope, source: Source): never {
  const joins = possibleJoins(scope, source);
  return refuse(
    joins.length
      ? t('La jointure de « {{alias}} » doit suivre une relation déclarée. Conditions possibles : {{joins}}.', {
          alias: source.alias,
          joins: joins.join(' ; ')
        })
      : t(
          'Aucune relation déclarée ne relie « {{alias}} » aux vues précédentes : passe par une vue intermédiaire, ou fais deux requêtes.',
          {
            alias: source.alias
          }
        )
  );
}

/* ---------------------------------------------------------------- SELECT */

function defaultName(value: Value): string {
  if (value.column) return value.column.name;
  if (value.op.startsWith('trunc_')) return value.op.slice(6);
  if (value.op.startsWith('extract_')) return value.op.slice(8);
  if (value.aggregate) {
    const [argument] = value.parts;
    return argument?.column ? `${value.op}_${argument.column.name}`.slice(0, 40) : value.op;
  }
  if (value.op === 'coalesce' || value.op.startsWith('round')) return defaultName(value.parts[0]);
  return 'value';
}

function defaultLabel(value: Value): string {
  if (value.column) return value.column.label;
  const name = value.aggregate ? value.op : value.op.replace(/^(trunc|extract)_/, '');
  if (Object.prototype.hasOwnProperty.call(FIXED_LABELS, name)) return FIXED_LABELS[name as keyof typeof FIXED_LABELS];
  if (value.op === 'coalesce' || value.op.startsWith('round')) return defaultLabel(value.parts[0]);
  return FIXED_LABELS.value;
}

function readable(alias: string): string {
  const words = alias.replace(/_+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Champs du résultat rendu au modèle par `query_data`. Une colonne qui en
 * prendrait le nom ferait lire une donnée de l'agence comme un avertissement ou
 * une consigne. `total` reste permis : c'est l'alias courant d'une somme, et un
 * nombre ne porte aucune consigne.
 */
const RESERVED =
  /^(warnings?|warning_?instructions?|notices?|totals|truncated|returned|columns|items|artifact_?id|instructions?|errors?)[_0-9]*$/;

function compileOutput({ expr, alias, ...rest }: SelectedColumn, context: Context): Output {
  only(rest, []);
  if (alias) only(alias, ['name']);
  const value = compileValue(expr, context);
  if (isConstant(value)) refuse(t('Chaque colonne du SELECT doit lire une colonne de vue, pas une valeur fixe.'));
  if (value.type === 'interval' || value.type === 'unknown')
    refuse(t('Une durée ne s’affiche pas : affiche une date.'));
  const key = alias?.name ?? defaultName(value);
  if (!isName(key))
    refuse(
      t('Alias « {{alias}} » invalide : minuscules sans accent, chiffres et _, 40 caractères au plus.', {
        alias: shown(key)
      })
    );
  if (RESERVED.test(key))
    refuse(
      t('L’alias « {{alias}} » est réservé au résultat lui-même : choisis un autre nom avec AS.', { alias: shown(key) })
    );
  if (key === 'currency' && !value.column?.isCurrencyCode)
    refuse(t('L’alias « currency » est réservé à la colonne de devise : choisis un autre nom.'));
  const label = alias && alias.name !== value.column?.name ? readable(key) : defaultLabel(value);
  return { key, label, value, additive: false };
}

function compileOutputs(select: SelectFromStatement, context: Context): Output[] {
  const columns = select.columns ?? [];
  if (!columns.length) refuse(t('Écris au moins une colonne après SELECT.'));
  if (columns.length > QUERY_MAX_COLUMNS) tooManyColumns();
  const outputs = columns.map(column => compileOutput(column, context));
  const seen = new Set<string>();
  for (const { key } of outputs) {
    if (seen.has(key))
      refuse(t('Deux colonnes du résultat s’appellent « {{key}} » : donne un alias différent avec AS.', { key }));
    seen.add(key);
  }
  return outputs;
}

const tooManyColumns = () =>
  refuse(t('Trop de colonnes : {{max}} au plus, devise comprise.', { max: QUERY_MAX_COLUMNS }));

function ordinal(position: number, outputs: readonly Output[]): Output {
  return (
    (Number.isSafeInteger(position) ? outputs[position - 1] : undefined) ??
    refuse(t('Position {{position}} hors du SELECT : écris le nom de la colonne.', { position: shown(position) }))
  );
}

/* -------------------------------------------------------------- GROUP BY */

/** PostgreSQL lit d'abord une colonne de vue, puis un alias : un nom qui désigne deux choses est refusé. */
function compileGroup(expr: Expr, outputs: readonly Output[], context: Context): Value {
  let value: Value;
  if (expr.type === 'integer') {
    only(expr, ['type', 'value']);
    ({ value } = ordinal(expr.value, outputs));
  } else {
    const output = expr.type === 'ref' && !expr.table ? outputs.find(({ key }) => key === expr.name) : undefined;
    const isColumn = expr.type === 'ref' && context.scope.find(expr.name, expr.table?.name) !== undefined;
    if (output) only(expr, ['type', 'name']);
    value = output && !isColumn ? output.value : compileValue(expr, { ...context, place: 'group', outputs: undefined });
    if (output && value.key !== output.value.key)
      refuse(
        t('« {{name}} » désigne à la fois une colonne et un alias différent : choisis un autre alias.', {
          name: output.key
        })
      );
  }
  if (hasAggregate(value)) refuse(t('GROUP BY ne porte pas sur un agrégat : groupe par les autres colonnes.'));
  if (isConstant(value)) refuse(t('GROUP BY porte sur des colonnes, pas sur une valeur fixe.'));
  if (value.type === 'interval') refuse(t('Une durée ne s’agrège pas.'));
  return value;
}

/**
 * Une expression groupée qui lie une valeur (`coalesce(zone, $1)`) n'est
 * reconnue par PostgreSQL que par sa position : `$1` et `$2` diffèrent pour lui.
 */
function checkGrouped(value: Value, groups: ReadonlyMap<string, Value>, whole: boolean): void {
  if (value.aggregate || isConstant(value)) return;
  if (groups.has(value.key)) {
    if (!whole && value.sql.values.length)
      refuse(
        t(
          'Cette expression groupée ne peut pas être réutilisée dans une autre : calcule-la d’abord dans une sous-requête FROM.'
        )
      );
    return;
  }
  if (value.column || !value.parts.length)
    refuse(
      t('« {{column}} » doit figurer dans GROUP BY ou dans un agrégat (SUM, COUNT, MIN…).', {
        column: value.column?.name ?? ''
      })
    );
  for (const part of value.parts) checkGrouped(part, groups, false);
}

/* -------------------------------------------------------------- ORDER BY */

interface Order {
  /** Alias de sortie, sinon `value`. */
  key?: string;
  value: Value;
  suffix: Prisma.Sql;
}

function compileOrder(item: OrderByStatement, outputs: readonly Output[], context: Context): Order {
  only(item, ['by', 'order', 'nulls']);
  const direction = { ASC: Prisma.sql` ASC`, DESC: Prisma.sql` DESC` }[item.order ?? 'ASC'];
  const nulls = item.nulls
    ? { FIRST: Prisma.sql` NULLS FIRST`, LAST: Prisma.sql` NULLS LAST` }[item.nulls]
    : Prisma.empty;
  if (!direction || !nulls) return refuse(t('Tri non reconnu : ASC ou DESC, puis NULLS FIRST ou NULLS LAST.'));
  const suffix = Prisma.sql`${direction}${nulls}`;
  const { by } = item;
  if (by.type === 'integer') {
    only(by, ['type', 'value']);
    const output = ordinal(by.value, outputs);
    return { key: output.key, value: output.value, suffix };
  }
  if (by.type === 'ref' && !by.table) {
    only(by, ['type', 'name']);
    const output = outputs.find(({ key }) => key === by.name);
    if (output) return { key: output.key, value: output.value, suffix };
  }
  const value = compileValue(by, { ...context, place: 'order' });
  if (isConstant(value)) refuse(t('ORDER BY porte sur une colonne ou un alias du SELECT.'));
  if (value.type === 'interval') refuse(t('Une durée ne se trie pas.'));
  return { key: outputs.find(output => output.value.key === value.key)?.key, value, suffix };
}

/* ---------------------------------------------------------------- Devise */

function currencyValue(node: Node, scope: Scope): Value {
  const column = scope.column(node);
  const source = Number(node.slice(0, node.indexOf('.')));
  if (!column) return refuse(t('Devise introuvable pour un montant.'));
  return {
    sql: Prisma.sql`${ident(scope.sources[source].alias)}.${ident(column.name)}`,
    type: column.type,
    key: `c:${node}`,
    op: 'column',
    parts: [],
    column: { ...column, node, source }
  };
}

const fixedCode = (nodes: Iterable<Node>): string | undefined => [...nodes].find(isFixed)?.slice(1);

/**
 * Un montant n'est jamais agrégé sans que sa devise soit groupée ou fixée par
 * un filtre : sinon la devise rejoint le GROUP BY.
 */
function groupCurrencies(
  amounts: readonly Value[],
  groups: Map<string, Value>,
  scope: Scope,
  notices: Set<string>
): void {
  for (const { unit } of amounts) {
    if (unit === undefined || isFixed(unit)) continue;
    const same = scope.reach(unit, false);
    const grouped = [...groups.values()].some(group => group.column && same.has(group.column.node));
    if (grouped || fixedCode(same) !== undefined) continue;
    const currency = currencyValue(unit, scope);
    groups.set(currency.key, currency);
    notices.add(t('Les montants sont séparés par devise : des devises différentes ne s’additionnent jamais.'));
  }
}

/** Relie chaque montant affiché à la colonne qui montre sa devise, ajoutée au besoin. */
function showCurrencies(
  outputs: Output[],
  groups: ReadonlyMap<string, Value> | undefined,
  scope: Scope,
  notices: Set<string>
): void {
  const add = (value: Value): string => {
    let key = 'currency';
    for (let rank = 2; outputs.some(output => output.key === key); rank++) key = `currency_${rank}`;
    outputs.push({ key, label: FIXED_LABELS.currency, value, additive: false });
    notices.add(t('La devise a été ajoutée au résultat : un montant ne se lit pas sans elle.'));
    return key;
  };
  for (const output of outputs.filter(({ value }) => value.type === 'currency')) {
    const { unit } = output.value;
    if (unit === undefined) refuse(t('Devise introuvable pour un montant.'));
    const same = scope.reach(unit, false);
    output.currencyCode = fixedCode(same);
    output.currencyKey = outputs.find(({ value }) => value.column?.isCurrencyCode && same.has(value.column.node))?.key;
    if (output.currencyKey) continue;
    if (groups) {
      const group = [...groups.values()].find(value => value.column?.isCurrencyCode && same.has(value.column.node));
      // Devise fixée par un filtre : le code suffit, sans changer le regroupement.
      if (group) output.currencyKey = add(group);
    } else {
      const code = output.currencyCode;
      const label = code ?? '';
      output.currencyKey = add(
        isFixed(unit)
          ? {
              sql: Prisma.sql`${label}::text`,
              type: 'string',
              key: `t:${label}`,
              op: 'literal',
              parts: [],
              text: label
            }
          : currencyValue(unit, scope)
      );
    }
  }
}

/* ------------------------------------------------- Unicité et totaux sûrs */

const sourcesOf = (values: readonly Value[]) => new Set(values.flatMap(plainColumns).map(column => column.source));

/** Clé unique de la source contenue dans les valeurs groupées, s'il y en a une. */
function groupedKey(source: Source, groups: readonly Value[]): string[] | undefined {
  const names = new Set(groups.flatMap(({ column }) => (column?.source === source.index ? [column.name] : [])));
  const key = source.keys.find(columns => columns.every(name => names.has(name)));
  return key && [...key];
}

/**
 * Vrai si aucune ligne de vue ne compte dans deux lignes du résultat groupé
 * (ou dédoublonné) : la colonne peut alors être additionnée par-dessus.
 */
function additiveOnceGrouped(value: Value, groups: readonly Value[], scope: Scope): boolean {
  const sources = sourcesOf(groups);
  if (value.aggregate) {
    const [argument] = value.parts;
    if (!argument || value.aggregate === 'sum' || value.aggregate === 'avg') return true;
    if (value.aggregate === 'count') return grainOf(argument, scope) !== 'repeated';
    return allColumns(argument).every(column => {
      if (!column.clean || !scope.covers(column.source, sources)) return false;
      const isKey = scope.sources[column.source].keys.some(key => key.length === 1 && key[0] === column.name);
      return value.aggregate !== 'countDistinct' || isKey;
    });
  }
  if (value.column) {
    const { source, clean } = value.column;
    return clean && groupedKey(scope.sources[source], groups) !== undefined && scope.covers(source, sources);
  }
  return value.parts.every(part => additiveOnceGrouped(part, groups, scope));
}

/** Clés uniques d'un résultat dont les lignes sont distinctes sur `groups`. */
function groupedKeys(groups: readonly Value[], outputs: readonly Output[], scope: Scope): string[][] {
  // Une valeur fixée par un filtre ne distingue aucune ligne ; celle d'un LEFT JOIN peut encore être nulle.
  const isFixedColumn = ({ column }: Value) =>
    column && scope.sources[column.source].always && fixedCode(scope.reach(column.node, true)) !== undefined;
  const varying = groups.filter(value => !isFixedColumn(value));
  const candidates = [varying];
  for (const source of scope.sources) {
    const key = groupedKey(source, groups);
    if (!key) continue;
    // La clé d'une source fixe tout ce qui en dépend.
    candidates.push(
      varying.filter(value => {
        const inKey = value.column?.source === source.index && key.includes(value.column.name);
        return inKey || !scope.covers(source.index, sourcesOf([value]));
      })
    );
  }
  return candidates.flatMap(values => {
    const names = values.map(value => outputs.find(output => output.value.key === value.key)?.key);
    return names.every((name): name is string => name !== undefined) ? [names] : [];
  });
}

/** Clés uniques d'une liste : celles des sources que la jointure ne répète pas. */
function listKeys(outputs: readonly Output[], scope: Scope): string[][] {
  return scope.sources
    .filter(source => !scope.repeats(source.index))
    .flatMap(source =>
      source.keys.flatMap(key => {
        const names = key.map(
          name => outputs.find(({ value }) => value.column?.node === nodeOf(source.index, name))?.key
        );
        return names.every((name): name is string => name !== undefined) ? [names] : [];
      })
    );
}

/* ---------------------------------------------------------- Requête entière */

function bounds(select: SelectFromStatement, role: Role, notices: Set<string>): Pick<Plan, 'limit' | 'offset'> {
  if (!select.limit) return {};
  if (typeof select.limit !== 'object') return refuse(t('LIMIT et OFFSET ne s’écrivent qu’une fois.'));
  only(select.limit, ['limit', 'offset']);
  const read = (expr: Expr | null | undefined, min: number): number | undefined => {
    if (!expr) return undefined;
    if (expr.type !== 'integer' || !Number.isSafeInteger(expr.value) || expr.value < min)
      return refuse(t('LIMIT et OFFSET attendent un nombre entier positif.'));
    only(expr, ['type', 'value']);
    return expr.value;
  };
  let limit = read(select.limit.limit, 1);
  const offset = read(select.limit.offset, 0);
  if (offset !== undefined && offset > MAX_OFFSET) refuse(t('OFFSET est limité à {{max}}.', { max: MAX_OFFSET }));
  if (limit !== undefined && limit > QUERY_MAX_ROWS) {
    // Dans une sous-requête, plafonner en silence fausserait le résultat.
    if (role !== 'top')
      refuse(t('Dans une sous-requête, LIMIT ne dépasse pas {{max}} : retire-le.', { max: QUERY_MAX_ROWS }));
    limit = QUERY_MAX_ROWS;
    notices.add(t('Le résultat est limité à {{max}} lignes.', { max: QUERY_MAX_ROWS }));
  }
  if (offset && !select.orderBy?.length)
    notices.add(t('Sans ORDER BY, l’ordre des lignes peut changer d’une page à l’autre.'));
  return { limit, offset };
}

function checkClauses(select: SelectFromStatement): void {
  only(select, ['type', 'columns', 'from', 'where', 'groupBy', 'having', 'limit', 'orderBy', 'distinct']);
  if (select.distinct && select.distinct !== 'distinct') refuse(t('Seul SELECT DISTINCT est accepté, sans ON ni ALL.'));
  if ((select.groupBy?.length ?? 0) > MAX_KEYS || (select.orderBy?.length ?? 0) > MAX_KEYS)
    refuse(t('Trop de colonnes dans GROUP BY ou ORDER BY : {{max}} au plus.', { max: MAX_KEYS }));
}

export function compileSelect(select: SelectFromStatement, env: Environment, role: Role = 'top', depth = 0): Plan {
  checkClauses(select);
  const scope = new Scope();
  const context: Context = {
    scope,
    budget: env.budget,
    place: 'where',
    notices: env.notices,
    totals: [],
    searched: [],
    condition: compileCondition,
    subquery: nested => compileMembership(nested, env, depth)
  };
  const from = compileFrom(select, scope, context, env, depth);
  const names = new Set((select.columns ?? []).flatMap(({ alias }) => (alias ? [alias.name] : [])));
  const named: Context = { ...context, outputs: names };
  const where = select.where ? compileCondition(select.where, named) : undefined;
  if (where) scope.filter(where.equalities);

  const outputs = compileOutputs(select, { ...named, place: 'select' });
  if (role === 'in' && outputs.length !== 1) refuse(t('La sous-requête d’un IN rend une seule colonne.'));
  const groups = new Map<string, Value>();
  for (const expr of select.groupBy ?? []) {
    const value = compileGroup(expr, outputs, context);
    groups.set(value.key, value);
  }
  const having = select.having ? compileCondition(select.having, { ...named, place: 'having' }) : undefined;
  const orders = (select.orderBy ?? []).map(item => compileOrder(item, outputs, named));
  checkSnapshots(context.totals, groups.values(), scope, env);
  const touched = touchedNodes([...(where?.values ?? []), ...groups.values()]);
  warnStatuses(context.totals, touched, env.notices);
  env.probes.push(...longTextProbes(context.searched, from.wide, where?.wide));
  const read = [...outputs.map(output => output.value), ...(having?.values ?? []), ...orders.map(order => order.value)];
  const isAggregated = groups.size > 0 || having !== undefined || read.some(hasAggregate);
  const distinct = select.distinct === 'distinct';
  if (distinct && isAggregated) refuse(t('DISTINCT est inutile avec un agrégat ou GROUP BY : retire-le.'));
  if (distinct && orders.some(order => order.key === undefined))
    refuse(t('Avec DISTINCT, ORDER BY ne porte que sur des colonnes du SELECT.'));

  if (isAggregated) {
    for (const { value } of outputs) checkGrouped(value, groups, true);
    for (const value of having?.values ?? []) checkGrouped(value, groups, false);
    for (const order of orders) checkGrouped(order.value, groups, order.key !== undefined);
    groupCurrencies(read.flatMap(amountsIn), groups, scope, env.notices);
  }
  if (role !== 'in') showCurrencies(outputs, isAggregated ? groups : undefined, scope, env.notices);
  if (outputs.length > QUERY_MAX_COLUMNS) tooManyColumns();

  const grouping = isAggregated ? [...groups.values()] : distinct ? outputs.map(output => output.value) : undefined;
  for (const output of outputs)
    output.additive = grouping
      ? additiveOnceGrouped(output.value, grouping, scope)
      : grainOf(output.value, scope) !== 'repeated';

  return {
    scope,
    touched,
    entities: from.entities,
    outputs,
    isList: !isAggregated && !distinct,
    isAggregated,
    keys: grouping ? groupedKeys(grouping, outputs, scope) : listKeys(outputs, scope),
    order: orders.length ? Prisma.sql` ORDER BY ${Prisma.join(orders.map(orderSql))}` : Prisma.empty,
    ...slice(bounds(select, role, env.notices), env),
    body: hidden => assemble({ outputs, hidden, distinct, from: from.sql, where, groups, having })
  };
}

function slice<T extends Pick<Plan, 'limit' | 'offset'>>(range: T, env: Environment): T {
  if (range.limit !== undefined || range.offset !== undefined) env.sliced = true;
  return range;
}

/** Colonnes lues par une valeur, chacune telle qu'elle s'écrit dans le SQL. */
const columnValues = (value: Value): Value[] => (value.column ? [value] : value.parts.flatMap(columnValues));

/** Une ligne lue par les recherches de ce SELECT dont le texte dépasse la borne : une lecture par texte cherché. */
function longTextProbes(searched: readonly Value[], from: Prisma.Sql, where: Prisma.Sql | undefined): Prisma.Sql[] {
  const texts = new Map(
    searched
      // Un agrégat (MIN, MAX) n'a pas sa place dans WHERE : ses colonnes sont lues.
      .flatMap(value => (hasAggregate(value) ? columnValues(value).filter(({ type }) => type === 'string') : [value]))
      .map(value => [value.key, value.sql])
  );
  return [...texts.values()].map(sql => Prisma.sql`SELECT 1 FROM ${from} WHERE ${and(where, tooLong(sql))!}`);
}

const orderSql = ({ key, value, suffix }: Order) => Prisma.sql`${key === undefined ? value.sql : ident(key)}${suffix}`;

/** Sous-requête d'un IN. Les valeurs nulles sont écartées : une seule viderait un NOT IN. */
function compileMembership(select: SelectFromStatement, env: Environment, depth: number) {
  const plan = compileNested(select, env, 'in', depth);
  const [{ key, value }] = plan.outputs;
  const name = ident(key);
  return {
    sql: Prisma.sql`SELECT "r".${name} FROM (${bounded(plan)}) AS "r" WHERE "r".${name} IS NOT NULL`,
    // Lue par la requête principale comme une valeur de même type, sans colonne de sa propre portée.
    column: { ...value, column: undefined, parts: [], op: 'subquery', aggregate: 'max' as const }
  };
}

interface Assembly {
  outputs: readonly Output[];
  hidden?: readonly Prisma.Sql[];
  distinct: boolean;
  from: Prisma.Sql;
  where?: Condition;
  groups: ReadonlyMap<string, Value>;
  having?: Condition;
}

function assemble({ outputs, hidden = [], distinct, from, where, groups, having }: Assembly): Prisma.Sql {
  const columns = [...outputs.map(({ key, value }) => Prisma.sql`${value.sql} AS ${ident(key)}`), ...hidden];
  const groupBy = [...groups.values()].flatMap(value => {
    if (!value.sql.values.length) return [value.sql];
    // Chaque colonne qui répète l'expression : pour PostgreSQL, `$1` et `$2` font deux expressions.
    const positions = outputs.flatMap(({ value: { key } }, index) => (key === value.key ? [index + 1] : []));
    return positions.length ? positions.map(position => Prisma.raw(String(position))) : [value.sql];
  });
  return Prisma.join(
    [
      Prisma.sql`SELECT ${distinct ? Prisma.sql`DISTINCT ` : Prisma.empty}${Prisma.join(columns)} FROM ${from}`,
      ...(where ? [Prisma.sql`WHERE ${where.sql}`] : []),
      ...(groupBy.length ? [Prisma.sql`GROUP BY ${Prisma.join(groupBy)}`] : []),
      ...(having ? [Prisma.sql`HAVING ${having.sql}`] : [])
    ],
    ' '
  );
}
