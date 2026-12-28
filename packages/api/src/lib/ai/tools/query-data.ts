import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../../i18n';
import { BadRequestError } from '../../../middleware/error-middleware';
import { readAssistantSql } from '../assistant-sql-reader';
import type { AnalysisTable, ArtifactCell, CopilotToolContext, CopilotToolDefinition } from '../contracts';
import { compileDataQuery } from '../data-layer/query';
import { withColumnLabels } from '../data-layer/query/refusal';
import { SEARCHED_CHARS } from '../data-layer/query/conditions';
import {
  QUERY_CUT_KEY,
  QUERY_MAX_CHARS,
  QUERY_MAX_CURRENCIES,
  QUERY_MAX_TEXT,
  type CompiledColumn,
  type CompiledDataQuery
} from '../data-layer/query/types';
import { dataRegistry, readableEntities, type DataAccess } from '../data-layer/registry';
import type { DataEntity } from '../data-layer/types';
import { refreshOwnerAccounts } from '../owner-sync';
import { DATA_PERMISSIONS, describer } from './describe-data';
import { isoDay, outcome } from './tool-utils';

/**
 * `query_data` : un SELECT du modèle, recompilé par `compileDataQuery` (droits
 * vérifiés pour chaque vue citée), lu avec le rôle en lecture seule, affiché en
 * tableau. Le modèle n'en reçoit qu'un échantillon.
 */

const inputSchema = z
  .object({
    sql: z.string().trim().min(1).max(QUERY_MAX_CHARS),
    title: z.string().trim().min(1).max(120),
    explanation: z.string().trim().max(500)
  })
  .strict();

const SAMPLE_ROWS = 8;
export { OWNER_SYNC_WAIT_MS } from '../owner-sync';

/** Page de liste de chaque module, pour le lien de provenance quand la vue n'a pas de fiche. */
const MODULE_PAGES: Readonly<Record<string, string>> = {
  rental: '/rental/leases',
  'properties-crm': '/properties',
  finance: '/finance/comptabilite',
  syndic: '/syndics',
  patrimoine: '/patrimoine/actifs',
  'construction-stock': '/finance/chantiers',
  maintenance: '/maintenance',
  administration: '/collaborators'
};

/** `/tenant/<agence>/chemin` sans paramètre : toute autre forme fait rejeter la provenance par le web. */
function sourceHref(tenantId: string, view: DataEntity | undefined): string {
  const list = view?.recordPath?.replace(/\/\{[a-z0-9_]+\}.*$/, '');
  const module = dataRegistry.modules.find(candidate => candidate.entities.some(e => e.name === view?.name));
  const path = list && !list.includes('{') ? list : ((module && MODULE_PAGES[module.key]) ?? '/assistant');
  return `/tenant/${encodeURIComponent(tenantId)}${path}`;
}

/** Caractères entiers, comme PostgreSQL les compte : un émoji n'est jamais coupé en deux. */
const isLong = (value: unknown): value is string =>
  typeof value === 'string' && value.length > QUERY_MAX_TEXT && [...value].length > QUERY_MAX_TEXT;
const shortText = (value: string) => (isLong(value) ? [...value].slice(0, QUERY_MAX_TEXT).join('') : value);

function cell(value: unknown, column: CompiledColumn): ArtifactCell {
  if (value === null || value === undefined) return null;
  if (column.type === 'boolean' && typeof value === 'boolean') return value ? t('Oui') : t('Non');
  if (column.type === 'date' || column.type === 'datetime') {
    return value instanceof Date || typeof value === 'string' ? isoDay(value) : null;
  }
  if (typeof value === 'string') {
    const label = column.values?.find(candidate => candidate.code === value)?.label;
    return label ? t(label) : shortText(value);
  }
  if (value instanceof Date) return isoDay(value);
  const number = value instanceof Prisma.Decimal ? value.toNumber() : typeof value === 'bigint' ? Number(value) : value;
  if (typeof number === 'boolean') return number ? t('Oui') : t('Non');
  return typeof number === 'number' && Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER
    ? number
    : null;
}

const COLUMN_TYPES: Readonly<Record<CompiledColumn['type'], AnalysisTable['columns'][number]['type']>> = {
  string: 'text',
  enum: 'text',
  boolean: 'text',
  number: 'number',
  currency: 'currency',
  date: 'date',
  datetime: 'date'
};

/** Ajoute à chaque ligne le lien de fiche, sous une clé qui ne recouvre aucune colonne. */
function addLinks(
  tenantId: string,
  compiled: CompiledDataQuery,
  columns: AnalysisTable['columns'],
  source: readonly Record<string, unknown>[],
  rows: AnalysisTable['rows']
): void {
  const taken = new Set(columns.map(column => column.key));
  compiled.links.forEach((link, index) => {
    const column = columns.find(candidate => candidate.key === link.columnKey);
    if (!column || column.linkKey) return;
    let linkKey = `link_${index}`;
    while (taken.has(linkKey)) linkKey += '_';
    taken.add(linkKey);
    column.linkKey = linkKey;
    rows.forEach((row, position) => {
      let missing = false;
      const path = link.recordPath.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, slot: string) => {
        const value = source[position][link.params[slot]];
        // Un identifiant coupé mènerait à une autre fiche, ou à aucune.
        if ((typeof value !== 'string' && typeof value !== 'number') || isLong(value)) missing = true;
        return encodeURIComponent(String(value));
      });
      row[linkKey] = missing ? null : `/tenant/${encodeURIComponent(tenantId)}${path}`;
    });
  });
}

/** Refus du compilateur : le nom technique garde sa forme exacte, son libellé français l'accompagne. */
function compileWithLabels(sql: string, access: DataAccess): CompiledDataQuery {
  try {
    return compileDataQuery(sql, { access });
  } catch (error) {
    if (!(error instanceof BadRequestError)) throw error;
    throw new BadRequestError(withColumnLabels(error.message, sql, access, dataRegistry));
  }
}

/** Totaux de tout le résultat, une entrée par devise. */
function readSummary(compiled: CompiledDataQuery, result: readonly Record<string, unknown>[]) {
  return result.map(row => ({
    currency: typeof row.currency === 'string' ? row.currency : null,
    values: Object.fromEntries(
      compiled.summaryColumns.map(column => [
        column.key,
        cell(row[column.key], { key: column.key, label: column.label, type: column.type })
      ])
    )
  }));
}

/**
 * Lit une requête compilée. Le lecteur ne dit jamais pourquoi il échoue ; si la
 * base répond encore, c'est la requête qui est en cause (délai, ou nombre hors
 * bornes) : le modèle reçoit de quoi la corriger, et non une panne.
 */
async function readQuery(ctx: CopilotToolContext, sql: Prisma.Sql): Promise<Record<string, unknown>[]> {
  const read = (query: Prisma.Sql) =>
    readAssistantSql(ctx.tenantId, query, ctx.signal, { userId: ctx.userId, permissions: ctx.permissions });
  try {
    return await read(sql);
  } catch (error) {
    if (ctx.signal.aborted) throw error;
    // La requête n'est jamais partie : la dire « trop lourde » serait faux.
    if (error instanceof Error && error.name === 'AssistantReaderNotReadyError') throw error;
    const answers = await read(Prisma.sql`SELECT 1 AS "ok"`).then(
      () => true,
      () => false
    );
    if (!answers) throw error;
    throw new BadRequestError(
      t(
        'La lecture n’a pas abouti : la requête est trop lourde, ou un de ses calculs dépasse 28 chiffres. Ajoute des filtres, lis moins de vues ou simplifie les calculs.'
      )
    );
  }
}

/** Ce que l'affichage ne montre pas en entier : dit, jamais laissé deviner. */
function cutNotices(
  compiled: CompiledDataQuery,
  source: readonly Record<string, unknown>[],
  rows: AnalysisTable['rows'],
  isCut: boolean
): string[] {
  const some = (test: (value: unknown, shown: ArtifactCell, column: CompiledColumn) => boolean) =>
    source.some((row, index) =>
      compiled.columns.some(column => test(row[column.key], rows[index][column.key], column))
    );
  const notices: string[] = [];
  if (isCut)
    notices.push(
      t('Résultat trop volumineux : seules les {{count}} premières lignes sont rendues. Choisis moins de colonnes.', {
        count: rows.length
      })
    );
  if (some(isLong)) notices.push(t('Les textes de plus de {{max}} caractères sont coupés.', { max: QUERY_MAX_TEXT }));
  const isLost = (value: unknown, shown: ArtifactCell, { type }: CompiledColumn) =>
    shown === null && value !== null && value !== undefined && (type === 'number' || type === 'currency');
  if (some(isLost)) notices.push(t('Un nombre trop grand pour être affiché exactement est laissé vide.'));
  return notices;
}

export const queryDataTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'query_data',
  description:
    'Interroge en lecture seule les vues décrites par describe_data avec un SELECT (jointures, filtres, agrégats). Le tableau complet est affiché à l’utilisateur ; tu en reçois un échantillon, le total et les totaux par devise. LIKE et ILIKE lisent les 10000 premiers caractères d’un texte ; le résultat le signale quand un texte est plus long. En cas d’erreur, corrige la requête d’après le message.',
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['sql', 'title', 'explanation'],
    properties: {
      sql: { type: 'string', maxLength: QUERY_MAX_CHARS, description: 'Un seul SELECT sur les vues décrites.' },
      title: { type: 'string', maxLength: 120, description: 'Titre du tableau, dans la langue de l’utilisateur.' },
      explanation: { type: 'string', maxLength: 500, description: 'Ce que la requête calcule, en une phrase.' }
    }
  },
  requiredPermission: '',
  anyOfPermissions: DATA_PERMISSIONS,
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    // Import différé : access-scope lit le registre des outils, qui contient celui-ci.
    const { resolveDataAccess } = await import('../access-scope');
    const access = await resolveDataAccess(ctx.tenantId, ctx.permissions);
    // Les droits sur chaque vue citée sont vérifiés par le compilateur : un refus remonte tel quel.
    const compiled = compileWithLabels(input.sql, access);
    const needsSync = compiled.views.some(view => view.freshness === 'OWNER_ACCOUNTS');
    const warning = needsSync ? await refreshOwnerAccounts(ctx) : undefined;

    const result = await readQuery(ctx, compiled.sql);
    const isCut = result.length <= compiled.rowLimit && result[result.length - 1]?.[QUERY_CUT_KEY] === true;
    const source = result.slice(0, isCut ? result.length - 1 : compiled.rowLimit);
    const truncated = isCut || result.length > compiled.rowLimit;
    const total = truncated
      ? Number((await readQuery(ctx, compiled.countSql))[0]?.total ?? source.length)
      : source.length;
    const totalsRead = compiled.summarySql ? await readQuery(ctx, compiled.summarySql) : [];
    const summary = readSummary(compiled, totalsRead.slice(0, QUERY_MAX_CURRENCIES));

    const columns: AnalysisTable['columns'] = compiled.columns.map(column => ({
      key: column.key,
      label: t(column.label),
      type: COLUMN_TYPES[column.type],
      ...(column.period ? { period: column.period } : {}),
      ...(column.totals ? { totals: column.totals } : {}),
      ...(column.within ? { within: column.within } : {})
    }));
    const rows: AnalysisTable['rows'] = source.map(row =>
      Object.fromEntries(compiled.columns.map(column => [column.key, cell(row[column.key], column)]))
    );
    const sample = rows
      .slice(0, SAMPLE_ROWS)
      .map(row =>
        Object.fromEntries(
          Object.entries(row).map(([key, value]) => [key, typeof value === 'string' ? value.slice(0, 80) : value])
        )
      );
    addLinks(ctx.tenantId, compiled, columns, source, rows);
    const notices = [...compiled.notices, ...cutNotices(compiled, source, rows, isCut)];
    if (totalsRead.length > QUERY_MAX_CURRENCIES)
      notices.push(t('Totaux donnés pour {{max}} devises seulement.', { max: QUERY_MAX_CURRENCIES }));
    if (compiled.longTextSql && (await readQuery(ctx, compiled.longTextSql))[0]?.cut === true)
      notices.push(
        t(
          'Des textes dépassent {{max}} caractères : LIKE et ILIKE n’en lisent que le début. Le résultat peut être incomplet ou inexact pour ces lignes.',
          { max: SEARCHED_CHARS }
        )
      );

    // Une seule devise : ligne de totaux du tableau ; plusieurs : jamais additionnées, dites dans les règles.
    let totals: AnalysisTable['totals'];
    const totalRules: string[] = [];
    const visible = new Set(columns.map(column => column.key));
    if (summary.length === 1 && compiled.summaryColumns.every(column => visible.has(column.key))) {
      const [only] = summary;
      totals = { ...only.values };
      if (only.currency && visible.has('currency')) totals.currency = only.currency;
      const labelKey = columns.find(column => !(column.key in totals!))?.key;
      if (labelKey) totals[labelKey] = t('Total');
      if (only.currency && !visible.has('currency')) {
        totalRules.push(t('Devise des totaux : {{currency}}.', { currency: only.currency }));
      }
    } else {
      for (const line of summary) {
        const amounts = compiled.summaryColumns
          .map(column => `${t(column.label)} : ${line.values[column.key] ?? '-'}`)
          .join(' ; ');
        totalRules.push(
          line.currency
            ? t('Total en {{currency}} : {{amounts}}', { currency: line.currency, amounts })
            : t('Total : {{amounts}}', { amounts })
        );
      }
    }

    // Une règle ne nomme jamais une vue que l'utilisateur, ou celui qui rejoue le tableau, ne peut pas lire.
    const describe = describer(readableEntities(access, dataRegistry), dataRegistry);
    const artifact: AnalysisTable = {
      kind: 'table',
      id: randomUUID(),
      title: input.title,
      columns,
      rows,
      ...(totals ? { totals } : {}),
      truncated,
      query: { tool: 'query_data', sql: input.sql, title: input.title, explanation: input.explanation },
      provenance: {
        source: compiled.views.map(view => t(view.label)).join(', '),
        href: sourceHref(ctx.tenantId, compiled.views[0]),
        period: t('Selon les filtres de la requête'),
        calculatedAt: new Date().toISOString(),
        rules: [
          ...(warning ? [warning] : []),
          ...totalRules,
          ...notices,
          ...(input.explanation ? [input.explanation] : []),
          ...compiled.views.map(describe).filter(Boolean)
        ]
      }
    };
    return outcome(
      {
        ...(warning
          ? { warning, warningInstruction: 'Reprends cet avertissement dans ta réponse à l’utilisateur.' }
          : {}),
        artifactId: artifact.id,
        total,
        returned: rows.length,
        truncated,
        columns: columns.map(({ key, label }) => ({ key, label })),
        ...(summary.length ? { totals: summary } : {}),
        notices,
        items: sample
      },
      { type: 'artifact', artifact }
    );
  }
};
