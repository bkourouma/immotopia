import {
  ARTIFACT_MAX_CHART_POINTS,
  type AnalysisTable,
  type ArtifactCell,
  type CopilotArtifact
} from '../types/copilot';
import type { TranslationValues } from '../i18n/t';

/**
 * Graphique déduit d'un tableau de résultat, calculé dans le navigateur : ni
 * appel réseau ni IA. Fonctions pures, testables sans navigateur.
 */

/** Mesure « nombre de lignes » : aucune clé de colonne ne contient U+0000. */
export const ROW_COUNT = '\u0000count';

const MAX_CATEGORIES = 12;
const MAX_PARTS = 8;

export type TableChartType = 'bar' | 'horizontal_bar' | 'line' | 'area' | 'pie' | 'donut';
export type TableChartAggregation = 'sum' | 'average';

export interface TableChartConfig {
  chartType: TableChartType;
  dimension: string;
  measure: string;
  aggregation: TableChartAggregation;
  currency?: string;
}

/** Réglage conservé par résultat : graphique affiché ou non, et dernier choix de l'utilisateur. */
export interface TableChartView {
  shown: boolean;
  config?: TableChartConfig;
}

export interface TableChartChoices {
  chartTypes: TableChartType[];
  dimensions: { value: string; label: string }[];
  /** `value` vaut `ROW_COUNT` pour le nombre de lignes, dont le libellé reste à traduire. */
  measures: { value: string; label: string }[];
  aggregations: TableChartAggregation[];
  currencies: string[];
}

export interface TableChartTexts {
  t(text: string, values?: TranslationValues): string;
  enumLabel?(value: string, column: string): string | null;
}

type Column = AnalysisTable['columns'][number];
type Row = AnalysisTable['rows'][number];
type Period = 'month' | 'year';

interface Dimension {
  column: Column;
  temporal?: 'date' | 'year' | Period;
}

interface Columns {
  dimensions: Dimension[];
  measures: Column[];
}

interface Group {
  /** Valeur brute de la catégorie ; `null` : cellule vide. */
  raw: string | null;
  /** Abscisse 'AAAA-MM-01' d'une période datée. */
  iso?: string;
  rows: Row[];
}

interface Point {
  raw: string | null;
  iso?: string;
  rest?: boolean;
  value: number | null;
}

interface Series {
  points: Point[];
  period?: Period;
  /** Valeur reprise telle quelle : une ligne par catégorie, colonne non additionnable. */
  asIs: boolean;
  additive: boolean;
  /** Nombre total de catégories quand certaines ont été écartées. */
  droppedFrom?: number;
  droppedPeriods?: boolean;
}

// --- Colonnes ------------------------------------------------------------------

const YEAR_WORDS = /ann[ée]e|year|exercice|\ban\b|año|السنة|سنة|عام|年|वर्ष|साल/i;

const isNumber = (value: ArtifactCell | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const isEmpty = (value: ArtifactCell | undefined) => value === null || value === undefined || value === '';

function isYearColumn(column: Column, values: ArtifactCell[]): boolean {
  if (column.type === 'currency' || !YEAR_WORDS.test(`${column.key} ${column.label}`)) return false;
  return values.every(value => isNumber(value) && Number.isInteger(value) && value >= 1900 && value <= 2100);
}

function classify(table: AnalysisTable): Columns {
  const result: Columns = { dimensions: [], measures: [] };
  for (const column of table.columns) {
    const values = table.rows.map(row => row[column.key] ?? null).filter(value => !isEmpty(value));
    if (!values.length) continue;
    const numeric = column.type === 'number' || column.type === 'currency' || (!column.type && values.every(isNumber));
    if (column.period) result.dimensions.push({ column, temporal: column.period });
    else if (column.type === 'date') result.dimensions.push({ column, temporal: 'date' });
    else if (numeric && isYearColumn(column, values)) result.dimensions.push({ column, temporal: 'year' });
    else if (!numeric) result.dimensions.push({ column });
    else if (values.some(isNumber)) result.measures.push(column);
  }
  return result;
}

// --- Devises -------------------------------------------------------------------

function currencyCode(value: ArtifactCell | undefined): string | undefined {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : '';
  if (!code) return undefined;
  return code === 'FCFA' ? 'XOF' : code;
}

/** Devises du tableau pour une mesure monétaire, la plus fréquente en tête. */
function currenciesOf(table: AnalysisTable, measure: string): string[] {
  const column = table.columns.find(item => item.key === measure);
  if (column?.type !== 'currency' || !table.columns.some(item => item.key === 'currency')) return [];
  const counts = new Map<string, number>();
  for (const row of table.rows) {
    const code = currencyCode(row.currency);
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([code]) => code);
}

/** Lignes de la devise retenue ; une ligne sans devise n'est jamais ajoutée à un montant qui en a une. */
function rowsFor(table: AnalysisTable, measure: string, currency?: string): Row[] {
  if (!currenciesOf(table, measure).length) return table.rows;
  return table.rows.filter(row => currencyCode(row.currency) === currency);
}

// --- Regroupement ----------------------------------------------------------------

/** Rang d'une période (mois ou année), lu dans la chaîne : aucun fuseau n'intervient. */
function monthIndex(value: ArtifactCell | undefined): number | undefined {
  const match = /^(\d{4})(?:-(\d{2}))?/.exec(String(value ?? ''));
  if (!match) return undefined;
  const month = Number(match[2] ?? '01');
  return month >= 1 && month <= 12 ? Number(match[1]) * 12 + month - 1 : undefined;
}

function periodOf(dimension: Dimension, indexes: number[]): Period {
  const span = indexes.length ? Math.max(...indexes) - Math.min(...indexes) + 1 : 0;
  const { temporal } = dimension;
  if (temporal === 'year' || span > ARTIFACT_MAX_CHART_POINTS) return 'year';
  if (temporal === 'date') return span > 36 ? 'year' : 'month';
  return temporal ?? 'month';
}

const isoOf = (index: number, period: Period) =>
  period === 'year'
    ? `${String(index).padStart(4, '0')}-01-01`
    : `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}-01`;

function timeGroups(rows: Row[], dimension: Dimension): { groups: Group[]; period: Period; dropped: boolean } {
  const key = dimension.column.key;
  const indexed = rows.map(row => ({ row, index: monthIndex(row[key]) }));
  const known = indexed.flatMap(item => (item.index === undefined ? [] : [item.index]));
  const period = periodOf(dimension, known);
  const scale = (index: number) => (period === 'year' ? Math.floor(index / 12) : index);
  const buckets = new Map<number, Row[]>();
  const empty: Row[] = [];
  for (const { row, index } of indexed) {
    if (index === undefined) empty.push(row);
    else buckets.set(scale(index), [...(buckets.get(scale(index)) ?? []), row]);
  }
  const groups: Group[] = [];
  if (buckets.size) {
    const last = Math.max(...buckets.keys());
    for (let at = Math.min(...buckets.keys()); at <= last; at += 1) {
      const iso = isoOf(at, period);
      groups.push({ raw: iso, iso, rows: buckets.get(at) ?? [] });
    }
  }
  const room = ARTIFACT_MAX_CHART_POINTS - (empty.length ? 1 : 0);
  const dropped = groups.length > room;
  const kept = dropped ? groups.slice(-room) : groups;
  if (empty.length) kept.push({ raw: null, rows: empty });
  return { groups: kept, period, dropped };
}

function textGroups(rows: Row[], key: string): Group[] {
  const groups = new Map<string | null, Group>();
  for (const row of rows) {
    const raw = isEmpty(row[key]) ? null : String(row[key]);
    const group = groups.get(raw) ?? { raw, rows: [] };
    group.rows.push(row);
    groups.set(raw, group);
  }
  return [...groups.values()];
}

// --- Calcul ----------------------------------------------------------------------

/** Même règle que `variesWithin` côté API : colonne citée absente ou non constante. */
function restricted(table: AnalysisTable, column: Column, rows: Row[]): boolean {
  if (!column.within) return Boolean(column.totals);
  return column.within.some(
    name => !table.columns.some(item => item.key === name) || new Set(rows.map(row => row[name] ?? null)).size > 1
  );
}

const onePerGroup = (groups: Group[]) => groups.every(group => group.rows.length <= 1);
const withValue = (rows: Row[], key: string) => rows.filter(row => isNumber(row[key]));

function aggregationsFor(table: AnalysisTable, column: Column, groups: Group[]): TableChartAggregation[] {
  const used = groups.flatMap(group => withValue(group.rows, column.key));
  if (!used.length) return [];
  if (onePerGroup(groups) && restricted(table, column, used)) {
    return [column.totals === 'AVERAGE_ONLY' ? 'average' : 'sum'];
  }
  if (column.within) {
    return groups.some(group => restricted(table, column, withValue(group.rows, column.key))) ? [] : ['sum', 'average'];
  }
  if (column.totals === 'NEVER') return [];
  return column.totals ? ['average'] : ['sum', 'average'];
}

function aggregate(rows: Row[], column: Column, aggregation: TableChartAggregation): number | null {
  const values = rows.map(row => row[column.key]).filter(isNumber);
  if (!values.length) return null;
  const sum = values.reduce((total, value) => total + value, 0);
  if (aggregation === 'sum') return Math.round(sum * 1e6) / 1e6;
  const scale = column.type === 'currency' ? 100 : 1e4;
  return Math.round((sum / values.length) * scale) / scale;
}

/** Catégories sans ordre propre : les plus grandes d'abord, le reste réuni ou écarté. */
function rank(points: Point[], additive: boolean): { points: Point[]; droppedFrom?: number } {
  const sorted = [...points].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  if (sorted.length <= MAX_CATEGORIES) return { points: sorted };
  const kept = sorted.slice(0, MAX_CATEGORIES);
  if (!additive) return { points: kept, droppedFrom: sorted.length };
  const rest = sorted.slice(MAX_CATEGORIES).flatMap(point => (point.value === null ? [] : [point.value]));
  const value = rest.length ? Math.round(rest.reduce((total, item) => total + item, 0) * 1e6) / 1e6 : null;
  return { points: [...kept, { raw: null, rest: true, value }] };
}

type Selection = Omit<TableChartConfig, 'chartType'>;

function groupsFor(table: AnalysisTable, dimension: Dimension, measure: string, currency?: string) {
  const rows = rowsFor(table, measure, currency);
  if (dimension.temporal) return timeGroups(rows, dimension);
  return { groups: textGroups(rows, dimension.column.key), period: undefined, dropped: false };
}

function computeSeries(table: AnalysisTable, dimension: Dimension, selection: Selection): Series {
  const { measure, aggregation, currency } = selection;
  const column = table.columns.find(item => item.key === measure);
  const { groups, period, dropped } = groupsFor(table, dimension, measure, currency);
  const used = column ? groups.flatMap(group => withValue(group.rows, column.key)) : [];
  const limited = column ? restricted(table, column, used) : false;
  const asIs = limited && onePerGroup(groups);
  const additive = !column || (aggregation === 'sum' && !limited);
  const gap = asIs || aggregation === 'average' ? null : 0;
  const points: Point[] = groups.map(group => {
    let value: number | null = group.rows.length ? null : gap;
    if (group.rows.length) value = column ? aggregate(group.rows, column, aggregation) : group.rows.length;
    return { raw: group.raw, iso: group.iso, value };
  });
  const ranked = period ? { points } : rank(points, additive);
  return { ...ranked, period, asIs, additive, droppedPeriods: dropped };
}

const datedCount = (points: Point[]) => points.filter(point => point.iso).length;

function typesFor(series: Series): TableChartType[] {
  const types: TableChartType[] = ['bar', 'horizontal_bar'];
  if (series.period && datedCount(series.points) >= 2) types.push('line', 'area');
  const values = series.points.map(point => point.value);
  if (
    series.additive &&
    values.length >= 2 &&
    values.length <= MAX_PARTS &&
    values.every(value => value !== null && value >= 0) &&
    values.some(value => value !== null && value > 0)
  )
    types.push('pie', 'donut');
  return types;
}

// --- Proposition ------------------------------------------------------------------

const distinct = (rows: Row[], key: string) => textGroups(rows, key).length;

/** Première devise additionnable, sinon nombre, sinon une moyenne, sinon le nombre de lignes. */
function defaultMeasure(table: AnalysisTable, measures: Column[]): string {
  const additive = (column: Column) => !restricted(table, column, withValue(table.rows, column.key));
  const found =
    measures.find(column => column.type === 'currency' && additive(column)) ??
    measures.find(column => additive(column)) ??
    measures.find(column => column.totals === 'AVERAGE_ONLY' && !column.within);
  return found?.key ?? ROW_COUNT;
}

const timeType = (points: number): TableChartType => (points < 4 ? 'bar' : 'line');

function measureProposal(table: AnalysisTable, columns: Columns): TableChartConfig | undefined {
  const measure = defaultMeasure(table, columns.measures);
  const column = columns.measures.find(item => item.key === measure);
  if (!column) return undefined;
  const currency = currenciesOf(table, measure)[0];
  const texts = columns.dimensions
    .filter(item => !item.temporal && item.column.key !== 'currency')
    .sort((a, b) => distinct(table.rows, b.column.key) - distinct(table.rows, a.column.key));
  for (const dimension of [...columns.dimensions.filter(item => item.temporal), ...texts]) {
    const { groups } = groupsFor(table, dimension, measure, currency);
    const points = dimension.temporal ? groups.filter(group => group.iso).length : groups.length;
    const aggregation = aggregationsFor(table, column, groups)[0];
    if (points < 2 || !aggregation) continue;
    return {
      chartType: dimension.temporal ? timeType(points) : 'horizontal_bar',
      dimension: dimension.column.key,
      measure,
      aggregation,
      ...(currency ? { currency } : {})
    };
  }
  return undefined;
}

/** Entropie de Shannon : plus elle est haute, plus la répartition informe. */
function entropy(groups: Group[], total: number): number {
  return -groups.reduce((sum, group) => sum + (group.rows.length / total) * Math.log(group.rows.length / total), 0);
}

function countProposal(table: AnalysisTable, columns: Columns): TableChartConfig | undefined {
  const count = { measure: ROW_COUNT, aggregation: 'sum' as const };
  const total = table.rows.length;
  let best: { key: string; parts: number; score: number } | undefined;
  for (const { column, temporal } of columns.dimensions) {
    if (temporal || column.key === 'currency') continue;
    const groups = textGroups(table.rows, column.key);
    if (groups.length < 2 || groups.length > MAX_PARTS || groups.length >= total) continue;
    const score = entropy(groups, total);
    if (!best || score > best.score) best = { key: column.key, parts: groups.length, score };
  }
  if (best) return { chartType: best.parts <= 6 ? 'donut' : 'horizontal_bar', dimension: best.key, ...count };
  for (const dimension of columns.dimensions.filter(item => item.temporal)) {
    const dated = timeGroups(table.rows, dimension).groups.filter(group => group.iso);
    const filled = dated.filter(group => group.rows.length);
    if (filled.length < 2 || !filled.some(group => group.rows.length > 1)) continue;
    return { chartType: timeType(dated.length), dimension: dimension.column.key, ...count };
  }
  return undefined;
}

/** Graphique le plus parlant pour ce tableau ; `undefined` si rien ne s'y prête. */
export function proposeTableChart(table: AnalysisTable): TableChartConfig | undefined {
  const columns = classify(table);
  return measureProposal(table, columns) ?? countProposal(table, columns);
}

// --- Choix et remise en état -------------------------------------------------------

/** Ramène des réglages à un état valide pour ce tableau après un changement. */
export function normalizeTableChart(table: AnalysisTable, wanted: TableChartConfig): TableChartConfig | undefined {
  const columns = classify(table);
  const dimension =
    columns.dimensions.find(item => item.column.key === wanted.dimension) ??
    columns.dimensions.find(item => item.column.key === proposeTableChart(table)?.dimension) ??
    columns.dimensions[0];
  if (!dimension) return undefined;
  let column = columns.measures.find(item => item.key === wanted.measure);
  if (!column && wanted.measure !== ROW_COUNT) {
    column = columns.measures.find(item => item.key === defaultMeasure(table, columns.measures));
  }
  const currencies = column ? currenciesOf(table, column.key) : [];
  const currency = wanted.currency && currencies.includes(wanted.currency) ? wanted.currency : currencies[0];
  const allowed = column
    ? aggregationsFor(table, column, groupsFor(table, dimension, column.key, currency).groups)
    : [];
  const selection: Selection = {
    dimension: dimension.column.key,
    measure: column && allowed.length ? column.key : ROW_COUNT,
    aggregation: allowed.includes(wanted.aggregation) ? wanted.aggregation : (allowed[0] ?? 'sum'),
    ...(allowed.length && currencies.length > 1 ? { currency } : {})
  };
  if (allowed.length && currencies.length === 1) selection.currency = currency;
  const types = typesFor(computeSeries(table, dimension, selection));
  const fallback = dimension.temporal ? 'bar' : 'horizontal_bar';
  return { chartType: types.includes(wanted.chartType) ? wanted.chartType : fallback, ...selection };
}

/** Les réglages gardés s'ils restent valides, sinon la proposition. */
export function resolveTableChart(
  table: AnalysisTable,
  stored: TableChartConfig | undefined,
  proposal: TableChartConfig
): TableChartConfig {
  if (!stored) return proposal;
  const valid = normalizeTableChart(table, stored);
  const same =
    valid &&
    (['chartType', 'dimension', 'measure', 'aggregation', 'currency'] as const).every(
      key => valid[key] === stored[key]
    );
  return same ? stored : proposal;
}

export function tableChartChoices(table: AnalysisTable, config: TableChartConfig): TableChartChoices {
  const columns = classify(table);
  const dimension = columns.dimensions.find(item => item.column.key === config.dimension);
  const option = (column: Column) => ({ value: column.key, label: column.label });
  if (!dimension) return { chartTypes: [], dimensions: [], measures: [], aggregations: [], currencies: [] };
  const allowed = (column: Column) => {
    const currencies = currenciesOf(table, column.key);
    const currency = config.currency && currencies.includes(config.currency) ? config.currency : currencies[0];
    return aggregationsFor(table, column, groupsFor(table, dimension, column.key, currency).groups);
  };
  const measure = columns.measures.find(item => item.key === config.measure);
  const currencies = measure ? currenciesOf(table, measure.key) : [];
  return {
    chartTypes: typesFor(computeSeries(table, dimension, config)),
    dimensions: columns.dimensions
      .filter(item => item.column.key === config.dimension || distinct(table.rows, item.column.key) >= 2)
      .map(item => option(item.column)),
    measures: [
      { value: ROW_COUNT, label: '' },
      ...columns.measures.filter(column => allowed(column).length).map(option)
    ],
    aggregations: measure ? allowed(measure) : [],
    currencies: currencies.length > 1 ? currencies : []
  };
}

// --- Artefact -----------------------------------------------------------------------

/** Libellés de catégorie en clair, sans que deux catégories ne se confondent. */
function categoryLabels(series: Series, column: Column, texts: TableChartTexts): string[] {
  const taken = new Set<string>();
  const unique = (label: string) => {
    let result = label;
    for (let n = 2; taken.has(result); n += 1) result = `${label} (${n})`;
    taken.add(result);
    return result;
  };
  const isText = !column.type || column.type === 'text';
  return series.points.map(point => {
    if (point.iso) return point.iso;
    if (point.rest) return unique(texts.t('Autres'));
    if (point.raw === null) return unique(texts.t('Non renseigné'));
    return unique((isText && texts.enumLabel?.(point.raw, column.key)) || point.raw);
  });
}

function seriesLabel(table: AnalysisTable, config: TableChartConfig, asIs: boolean, t: TableChartTexts['t']): string {
  const column = table.columns.find(item => item.key === config.measure);
  if (!column) return t('Nombre de lignes');
  const operation = config.aggregation === 'sum' ? t('Somme') : t('Valeur moyenne');
  return [asIs ? undefined : operation, column.label, config.currency].filter(Boolean).join(' · ');
}

function noticesFor(table: AnalysisTable, config: TableChartConfig, series: Series, t: TableChartTexts['t']): string[] {
  const notices: string[] = [];
  const count = table.rows.length;
  const total = table.page && table.page.total > count ? table.page.total : undefined;
  if (total !== undefined) {
    notices.push(
      t('Graphique calculé sur les {{count}} lignes affichées sur {{total}}, pas sur tout le résultat.', {
        count,
        total
      })
    );
  } else if (table.truncated) {
    notices.push(t('Graphique calculé sur les {{count}} lignes affichées, pas sur tout le résultat.', { count }));
  }
  if (rowsFor(table, config.measure, config.currency).length < count) {
    notices.push(
      t('Montants en {{currency}} uniquement : les devises ne sont pas mélangées.', { currency: config.currency })
    );
  }
  if (series.droppedFrom) {
    notices.push(
      t('{{shown}} catégories affichées sur {{total}}.', { shown: series.points.length, total: series.droppedFrom })
    );
  }
  if (series.droppedPeriods) {
    notices.push(t('Seules les {{count}} périodes les plus récentes sont affichées.', { count: series.points.length }));
  }
  return notices;
}

/** Graphique à passer à `ArtifactChart` pour des réglages valides. */
export function buildTableChart(
  table: AnalysisTable,
  config: TableChartConfig,
  texts: TableChartTexts
): Extract<CopilotArtifact, { kind: 'chart' }> | undefined {
  const dimension = classify(table).dimensions.find(item => item.column.key === config.dimension);
  if (!dimension) return undefined;
  const series = computeSeries(table, dimension, config);
  const labels = categoryLabels(series, dimension.column, texts);
  const notices = noticesFor(table, config, series, texts.t);
  return {
    kind: 'chart',
    id: `${table.id}:chart`,
    title: table.title,
    chartType: config.chartType,
    xKey: 'category',
    xLabel: dimension.column.label,
    ...(series.period ? { xPeriod: series.period } : {}),
    ...(notices.length ? { notices } : {}),
    series: [{ key: 'value', label: seriesLabel(table, config, series.asIs, texts.t) }],
    data: series.points.map((point, index) => ({ category: labels[index], value: point.value }))
  };
}
