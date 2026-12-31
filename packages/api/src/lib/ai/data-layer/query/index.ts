import { Prisma } from '@prisma/client';
import { t } from '../../../../i18n';
import { BadRequestError } from '../../../../middleware/error-middleware';
import { dataRegistry } from '../registry';
import { parseSelect } from './ast';
import { capped, sent, type Sent } from './output';
import { refuse } from './refusal';
import { compileSelect, type Environment, type Output, type Plan } from './select';
import { pendingLimits } from './totals';
import {
  QUERY_MAX_CURRENCIES,
  QUERY_MAX_ROWS,
  type CompiledColumn,
  type CompiledDataQuery,
  type CompiledRecordLink,
  type CompileOptions
} from './types';
import { ident, isRatio, isStatusOpen } from './values';

/**
 * Compilateur de requêtes de la couche de données. Rôle de chaque fichier :
 *
 * - `scan.ts`        : jetons, bornes et constructions écartées avant l'analyse ;
 * - `ast.ts`         : analyse, propriétés permises de chaque nœud ;
 * - `scope.ts`       : sources, égalités prouvées, lignes répétées par une jointure ;
 * - `expressions.ts` : valeurs (colonnes, calculs, fonctions, agrégats) ;
 * - `conditions.ts`  : conditions de WHERE, ON, HAVING et FILTER ;
 * - `totals.ts`      : colonnes qui ne s'additionnent pas, ou pas d'une photo à l'autre ;
 * - `select.ts`      : un SELECT entier, sous-requêtes comprises ;
 * - `output.ts`      : taille de ce qui sort de la base.
 *
 * Le SQL ne contient que des mots écrits dans ces fichiers, des noms du registre
 * et des alias au format strict ; toute valeur de la requête est liée.
 */

/** Ce que vaut le total d'une colonne du résultat, pour qui recalcule dessus ; absent : somme et moyenne justes. */
function totalsOf({ value, additive }: Output, plan: Plan): Pick<CompiledColumn, 'totals' | 'within'> {
  if (value.type !== 'number' && value.type !== 'currency') return {};
  const limits = pendingLimits(value, plan.scope);
  if (!additive || limits.some(({ totals }) => totals !== 'AVERAGE_ONLY' && totals !== 'WITHIN'))
    return { totals: 'NEVER' };
  const groups = limits.filter(({ totals }) => totals === 'WITHIN').flatMap(({ snapshot }) => snapshot);
  if (!groups.length) return limits.length || isRatio(value) ? { totals: 'AVERAGE_ONLY' } : {};
  // Le résultat montre les colonnes du groupe : un tableau croisé ou un graphique peut les prendre pour axe.
  const keys = groups.map(
    ({ nodes }) => plan.outputs.find(output => output.value.column && nodes.includes(output.value.column.node))?.key
  );
  return keys.every((key): key is string => key !== undefined)
    ? { totals: 'NEVER', within: [...new Set(keys)] }
    : { totals: 'NEVER' };
}

function columnOf(output: Output, plan: Plan): CompiledColumn {
  const { key, label, value, currencyKey, currencyCode } = output;
  const period = value.op === 'trunc_month' ? 'month' : value.op === 'trunc_year' ? 'year' : undefined;
  return {
    ...totalsOf(output, plan),
    ...(period ? { period } : {}),
    key,
    label,
    type: value.type as CompiledColumn['type'],
    ...(value.type === 'enum' && value.values ? { values: value.values } : {}),
    ...(currencyKey ? { currencyKey } : {}),
    ...(currencyCode ? { currencyCode } : {})
  };
}

/** Un lien par vue de la liste qui a une fiche, porté par sa première colonne lisible. */
function linksOf(plan: Plan): { links: CompiledRecordLink[]; hidden: (Sent & { sql: Prisma.Sql })[] } {
  const links: CompiledRecordLink[] = [];
  const hidden: (Sent & { sql: Prisma.Sql })[] = [];
  if (!plan.isList) return { links, hidden };
  plan.entities.forEach((entity, index) => {
    if (!entity?.recordPath) return;
    const shown = plan.outputs.filter(({ value }) => value.column?.source === index && !value.column.isCurrencyCode);
    const texts = shown.filter(({ value }) => value.type === 'string');
    const carrier = texts.find(({ value }) => !/(^|_)id$/.test(value.column?.name ?? '')) ?? texts[0] ?? shown[0];
    if (!carrier) return;
    const source = plan.scope.sources[index];
    const params: Record<string, string> = {};
    const read: typeof hidden = [];
    for (const [, name] of entity.recordPath.matchAll(/\{([a-z0-9_]+)\}/g)) {
      const column = source.columns.get(name);
      if (!column) return;
      const key = `__link${index}_${name}`;
      if (Object.values(params).includes(key)) continue;
      params[name] = key;
      read.push({ key, type: column.type, sql: Prisma.sql`${ident(source.alias)}.${ident(name)} AS ${ident(key)}` });
    }
    hidden.push(...read);
    links.push({ columnKey: carrier.key, recordPath: entity.recordPath, params });
  });
  return { links, hidden };
}

/** Totaux d'une liste : montants d'une même colonne de devise, sans double compte, et dont SUM serait accepté. */
function summaryOf(plan: Plan, sliced: boolean): Pick<CompiledDataQuery, 'summarySql' | 'summaryColumns'> {
  const amounts =
    plan.isAggregated || sliced
      ? []
      : plan.outputs.filter(
          ({ value, additive, currencyKey }) =>
            value.type === 'currency' &&
            additive &&
            currencyKey &&
            !isRatio(value) &&
            !isStatusOpen(value, plan.scope.pinned) &&
            !pendingLimits(value, plan.scope).length
        );
  const currencyKey = amounts[0]?.currencyKey;
  if (!currencyKey) return { summaryColumns: [] };
  const summed = amounts.filter(output => output.currencyKey === currencyKey);
  const currency = capped('r', { key: currencyKey, type: 'string' });
  const totals = summed.map(
    ({ key }) => Prisma.sql`pg_catalog.sum("r".${ident(key)})::numeric(38,10) AS ${ident(key)}`
  );
  const limit = Prisma.raw(String(QUERY_MAX_CURRENCIES + 1));
  return {
    summarySql: Prisma.sql`SELECT ${currency} AS "currency", ${Prisma.join(totals)} FROM (${plan.body()}) AS "r" GROUP BY ${currency} ORDER BY ${currency} LIMIT ${limit}`,
    summaryColumns: summed.map(({ key, label }) => ({ key, label, type: 'currency' as const }))
  };
}

/** Vrai si une ligne lue par une recherche porte un texte plus long que ce que `LIKE` lit. */
function longTextsOf(probes: readonly Prisma.Sql[]): Pick<CompiledDataQuery, 'longTextSql'> {
  if (!probes.length) return {};
  const found = probes.map(probe => Prisma.sql`EXISTS (${probe})`);
  return { longTextSql: Prisma.sql`SELECT (${Prisma.join(found, ' OR ')}) AS "cut"` };
}

/** Une vue à lignes réservées, lue sans le droit qui les ouvre toutes : le dire, sans dire s'il en manque. */
function rowNotices(env: Environment): string[] {
  return [...env.views.values()]
    .filter(({ rowRestriction }) => rowRestriction && !env.access.permissions.has(rowRestriction.permission))
    .map(({ label }) =>
      t('« {{view}} » : certaines lignes peuvent être absentes de ce résultat, selon vos droits.', { view: t(label) })
    );
}

function compile(source: string, { access, registry = dataRegistry }: CompileOptions): CompiledDataQuery {
  const env: Environment = {
    access,
    registry,
    views: new Map(),
    notices: new Set(),
    sources: 0,
    subqueries: 0,
    budget: { operators: 0, searches: 0 },
    probes: []
  };
  const plan = compileSelect(parseSelect(source), env);
  const { links, hidden } = linksOf(plan);
  const rowLimit = plan.limit ?? QUERY_MAX_ROWS;
  const offset = plan.offset ? Prisma.sql` OFFSET ${plan.offset}::integer` : Prisma.empty;
  const rows = Prisma.sql`${plan.body(hidden.map(({ sql }) => sql))}${plan.order} LIMIT ${rowLimit + 1}::integer${offset}`;
  const columns = plan.outputs.map(output => columnOf(output, plan));
  return {
    sql: sent(rows, [...columns, ...hidden]),
    countSql: Prisma.sql`SELECT pg_catalog.count(*) AS "total" FROM (${plan.body()}) AS "r"`,
    ...summaryOf(plan, Boolean(env.sliced)),
    ...longTextsOf(env.probes),
    columns,
    links,
    rowLimit,
    views: [...env.views.values()],
    notices: [...env.notices, ...rowNotices(env)]
  };
}

export function compileDataQuery(source: string, options: CompileOptions): CompiledDataQuery {
  try {
    return compile(source, options);
  } catch (error) {
    if (error instanceof BadRequestError) throw error;
    // Un défaut interne ferme la porte sans rien révéler de sa cause.
    return refuse(t('Requête non comprise : simplifie-la.'));
  }
}
