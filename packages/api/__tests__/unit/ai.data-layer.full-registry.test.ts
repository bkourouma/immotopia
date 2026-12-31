/**
 * Couche de données, registre ENTIER : chaque vue se compile et se décrit.
 *
 * Porte sur `dataRegistry`, donc sur toutes les vues intégrées. La variable
 * facultative `ASSISTANT_REGISTRY_DIR` (chemin absolu d'un dossier
 * `data-layer/`) le fait porter sur les modules d'un autre dossier, sans les
 * copier. `ASSISTANT_SQL_DUMP` (fichier) écrit les requêtes compilées, pour les
 * jouer sur une vraie base.
 */
jest.mock('../../src/lib/ai/data-layer/registry', () => {
  const actual = jest.requireActual('../../src/lib/ai/data-layer/registry');
  const dir = process.env.ASSISTANT_REGISTRY_DIR;
  if (!dir) return actual;
  const files = [
    'rental',
    'properties-crm',
    'finance',
    'syndic',
    'patrimoine',
    'construction-stock',
    'maintenance',
    'administration'
  ];
  const modules = files.map(file =>
    Object.values(jest.requireActual(`${dir}/modules/${file}`)).find(value =>
      Array.isArray((value as { entities?: unknown }).entities)
    )
  );
  return { ...actual, dataRegistry: actual.buildRegistry(modules) };
});

const mockRead = jest.fn();
const mockAccess = jest.fn();
jest.mock('../../src/lib/ai/assistant-sql-reader', () => ({
  readAssistantSql: (...a: unknown[]) => mockRead(...a)
}));
jest.mock('../../src/lib/ai/access-scope', () => ({ resolveDataAccess: () => mockAccess() }));
jest.mock('../../src/lib/accounting-exports/sync-scheduler', () => ({
  awaitFreshSync: () => Promise.resolve(),
  getSyncState: () => ({ lastSyncedAt: null })
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnalysisTable, CopilotToolContext } from '../../src/lib/ai/contracts';
import { loadCheckContext } from '../../src/lib/ai/data-layer/check-context';
import { checkRegistry } from '../../src/lib/ai/data-layer/check-registry';
import { viewColumnNames } from '../../src/lib/ai/data-layer/generate-views';
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import { uniqueColumns } from '../../src/lib/ai/data-layer/query/scope';
import { dataRegistry, type DataAccess } from '../../src/lib/ai/data-layer/registry';
import { agencyFieldOf, modelNamed } from '../../src/lib/ai/data-layer/schema-metadata';
import type { DataEntity } from '../../src/lib/ai/data-layer/types';
import { describeDataTool, DESCRIBE_DATA_MAX_BYTES } from '../../src/lib/ai/tools/describe-data';
import { queryDataTool } from '../../src/lib/ai/tools/query-data';

const entities = dataRegistry.entities;
const access: DataAccess = {
  permissions: new Set(entities.flatMap(entity => [...entity.permissions])),
  features: null,
  ownAssetsOnly: false
};
const ctx: CopilotToolContext = {
  tenantId: 'agence-1_test',
  userId: 'user-1',
  permissions: access.permissions as Set<string>,
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
};
/** Règle du web : toute autre forme fait rejeter la provenance ou le lien. */
const WEB_PATH = /^\/tenant\/[A-Za-z0-9_-]+\/[A-Za-z0-9_/-]+$/;
const BATCH = 19;

const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const byName = new Map(entities.map(entity => [entity.name, entity]));
const totalsOf = (column: DataEntity['columns'][number]) => ('totals' in column ? column.totals : undefined);
const amountsOf = (entity: DataEntity) => entity.columns.filter(c => c.type === 'currency').map(c => c.name);
const withinOf = (column: DataEntity['columns'][number]): readonly string[] =>
  ('within' in column ? column.within : undefined) ?? [];
const summableOf = (entity: DataEntity) =>
  entity.columns.filter(c => c.type === 'currency' && !totalsOf(c) && !withinOf(c).length).map(c => c.name);
const chunks = <T>(list: readonly T[], length: number): T[][] =>
  Array.from({ length: Math.ceil(list.length / length) }, (_, i) => list.slice(i * length, (i + 1) * length));

/** Listes, filtres, regroupements et totaux d'une vue. */
function viewQueries(entity: DataEntity): string[] {
  const names = viewColumnNames(entity).filter(name => name !== 'currency');
  const queries = chunks(names, BATCH).map(list => `SELECT ${list.join(', ')} FROM ${entity.name}`);
  const amounts = summableOf(entity);
  queries.push(`SELECT COUNT(*) AS n FROM ${entity.name}`);
  for (const list of chunks(amounts, BATCH))
    queries.push(`SELECT ${list.map((name, i) => `SUM(${name}) AS s${i}`).join(', ')} FROM ${entity.name}`);
  // Une colonne `within` se totalise groupée par ce qu'elle cite.
  for (const column of entity.columns)
    if (column.type === 'currency' && !totalsOf(column) && withinOf(column).length) {
      const group = withinOf(column).join(', ');
      queries.push(`SELECT ${group}, SUM(${column.name}) AS s FROM ${entity.name} GROUP BY ${group}`);
    }
  for (const column of entity.columns) {
    if (column.type === 'enum') {
      const codes = column.values.map(value => `'${value.code}'`).join(', ');
      queries.push(`SELECT ${column.name}, COUNT(*) AS n FROM ${entity.name} GROUP BY ${column.name}`);
      queries.push(`SELECT ${names[0]} FROM ${entity.name} WHERE ${column.name} IN (${codes})`);
    }
    if (column.type === 'date' || column.type === 'datetime') {
      queries.push(
        `SELECT ${names[0]} FROM ${entity.name} WHERE ${column.name} >= '2026-01-01' ` +
          `AND ${column.name} < CURRENT_DATE ORDER BY ${column.name} DESC`
      );
      queries.push(
        `SELECT date_trunc('month', ${column.name}) AS mois, COUNT(*) AS n FROM ${entity.name} ` +
          `GROUP BY mois ORDER BY mois`
      );
    }
  }
  return queries;
}

const relations = entities.flatMap(entity =>
  (entity.relations ?? []).map(relation => ({ entity, relation, target: byName.get(relation.view)! }))
);

/** Jointure d'une relation, écrite depuis l'une puis l'autre des deux vues. */
function joinQueries({ entity, relation, target }: (typeof relations)[number]): string[] {
  const left = `${viewColumnNames(entity)[0]} AS de`;
  const on = `a.${relation.localColumn} = b.${relation.remoteColumn}`;
  const select = `a.${left}, b.${viewColumnNames(target)[0]} AS vers`;
  return ['JOIN', 'LEFT JOIN'].flatMap(join => [
    `SELECT ${select} FROM ${entity.name} a ${join} ${target.name} b ON ${on}`,
    `SELECT ${select} FROM ${target.name} b ${join} ${entity.name} a ON ${on}`
  ]);
}

const compileAll = (queries: readonly string[]) =>
  queries.flatMap(sql => {
    try {
      compileDataQuery(sql, { access });
      return [];
    } catch (error) {
      return [`${sql} -> ${(error as Error).message}`];
    }
  });

afterAll(() => {
  const file = process.env.ASSISTANT_SQL_DUMP;
  if (!file) return;
  const queries = [...entities.flatMap(viewQueries), ...relations.flatMap(joinQueries)];
  const text = (sql: { text: string; values: unknown[] } | undefined) => sql && { text: sql.text, values: sql.values };
  const compiled = queries.map(source => {
    const { sql, countSql, summarySql } = compileDataQuery(source, { access });
    return { source, statements: [text(sql), text(countSql), text(summarySql)].filter(Boolean) };
  });
  writeFileSync(file, JSON.stringify(compiled), 'utf8');
});

describe('registre entier', () => {
  it('passe le contrôle du registre', () => {
    process.stdout.write(`[registre] ${entities.length} vues, ${relations.length} relations\n`);
    // Un autre dossier est jugé par son propre contrôle : les règles évoluent avec les modules.
    const dir = process.env.ASSISTANT_REGISTRY_DIR;
    const check: typeof checkRegistry = dir ? jest.requireActual(`${dir}/check-registry`).checkRegistry : checkRegistry;
    expect(check(dataRegistry, loadCheckContext(join(__dirname, '..', '..')))).toEqual([]);
  });

  it('compile listes, filtres, regroupements et totaux de chaque vue', () => {
    expect(compileAll(entities.flatMap(viewQueries))).toEqual([]);
  });

  it('compile chaque relation déclarée dans les deux sens', () => {
    expect(compileAll(relations.flatMap(joinQueries))).toEqual([]);
  });

  it('ne tient pour unique qu’une colonne que le schéma garantit unique', () => {
    const wrong = entities.flatMap(entity => {
      const model = modelNamed(entity.model) as ReturnType<typeof modelNamed> & { uniqueFields?: string[][] };
      const agency = agencyFieldOf(model);
      return [...uniqueColumns(dataRegistry, entity.name)].filter(name => {
        const path = entity.columns.find(column => column.name === name)?.field;
        const field = model.fields.find(candidate => candidate.name === path) as
          { isId?: boolean; isUnique?: boolean } | undefined;
        return !(
          field?.isId ||
          field?.isUnique ||
          model.uniqueFields?.some(key => key.includes(path!) && key.every(part => part === path || part === agency))
        );
      });
    });
    expect(wrong).toEqual([]);
  });

  it('ne compte jamais deux fois un montant à travers une relation', () => {
    const wrong: string[] = [];
    for (const { entity, relation, target } of relations) {
      if (relation.cardinality === 'one-to-many') continue;
      const [amount] = amountsOf(target);
      // La vue visée est répétée dès que plusieurs lignes peuvent la désigner.
      if (!amount || uniqueColumns(dataRegistry, entity.name).has(relation.localColumn)) continue;
      const sql =
        `SELECT SUM(b.${amount}) AS total FROM ${entity.name} a ` +
        `JOIN ${target.name} b ON a.${relation.localColumn} = b.${relation.remoteColumn}`;
      if (!compileAll([sql]).length) wrong.push(sql);
    }
    expect(wrong).toEqual([]);
  });

  it('n’ouvre une fiche que sur des identifiants', () => {
    const wrong = entities.flatMap(entity =>
      [...(entity.recordPath ?? '').matchAll(/\{([a-z0-9_]+)\}/g)].flatMap(([, name]) => {
        const field = entity.columns.find(column => column.name === name)?.field ?? '';
        return /(^id|Id|_id)$/.test(field) ? [] : [`${entity.name}.${name}`];
      })
    );
    expect(wrong).toEqual([]);
  });
});

/** Valeur écrite qui fixe une colonne de photo, selon son type. */
function constantFor(column: DataEntity['columns'][number]): string {
  if (column.type === 'number' || column.type === 'currency') return '1';
  if (column.type === 'date' || column.type === 'datetime') return "'2026-03-01'";
  if (column.type === 'boolean') return 'TRUE';
  return column.type === 'enum' ? `'${column.values[0].code}'` : "'x'";
}

describe('colonnes qui ne s’additionnent pas, sur le registre entier', () => {
  const marked = entities.flatMap(entity =>
    entity.columns.flatMap(column => (totalsOf(column) ? [{ entity, column, totals: totalsOf(column)! }] : []))
  );

  it('chaque colonne marquée est refusée ou acceptée comme sa nature le dit, avec et sans photo fixée', () => {
    const wrong: string[] = [];
    const count = { NEVER: 0, AVERAGE_ONLY: 0, PER_SNAPSHOT: 0 };
    const expectations = (sql: string, isAccepted: boolean) => {
      if (!compileAll([sql]).length !== isAccepted) wrong.push(`${isAccepted ? 'refusée' : 'ACCEPTÉE'} : ${sql}`);
    };
    for (const { entity, column, totals } of marked) {
      count[totals] += 1;
      const snapshot = totals === 'PER_SNAPSHOT' ? (entity.snapshot?.columns ?? []) : [];
      const columns = [...new Set([...snapshot, ...withinOf(column)])];
      const filters = columns.map(name => {
        const snapshot = entity.columns.find(candidate => candidate.name === name)!;
        return `${name} = ${constantFor(snapshot)}`;
      });
      const where = filters.length ? ` WHERE ${filters.join(' AND ')}` : '';
      const group = columns.length ? ` GROUP BY ${columns.join(', ')}` : '';
      for (const fn of ['SUM', 'AVG']) {
        const select = `SELECT ${fn}(${column.name}) AS r FROM ${entity.name}`;
        const free = totals === 'AVERAGE_ONLY' && fn === 'AVG';
        const pinned = free || (totals === 'PER_SNAPSHOT' && snapshot.length > 0);
        expectations(select, free);
        expectations(`${select}${where}`, pinned);
        expectations(`${select}${group}`, pinned);
        // Une photo à plusieurs colonnes n'est pas fixée tant qu'il en manque une.
        if (filters.length > 1) filters.forEach(filter => expectations(`${select} WHERE ${filter}`, free));
        // Un intervalle ou un OR ne fixe rien.
        if (filters.length === 1) expectations(`${select} WHERE ${filters[0]} OR ${filters[0]}`, free);
      }
      expectations(
        `SELECT MIN(${column.name}) AS a, MAX(${column.name}) AS b, COUNT(${column.name}) AS n FROM ${entity.name}`,
        true
      );
      expectations(`SELECT ${column.name} FROM ${entity.name}`, true);
    }
    process.stdout.write(`[totaux] ${marked.length} colonnes marquées : ${JSON.stringify(count)}\n`);
    expect(Object.values(count).every(value => value > 0)).toBe(true);
    expect(wrong).toEqual([]);
  });

  it('describe_data annonce la règle sur chaque colonne marquée', async () => {
    mockAccess.mockResolvedValue(access);
    const silent: string[] = [];
    for (const { entity, column } of marked) {
      const { views } = (await describeDataTool.execute({ names: [entity.name] }, ctx)).modelResult as {
        views: { columns: string; totals?: string }[];
      };
      const listed = views[0].columns
        .split(/ \| |, (?=[a-z0-9_]+:)/)
        .find(text => text.split(/[ :]/)[0] === column.name);
      if (!listed?.includes('[')) silent.push(`${entity.name}.${column.name}`);
    }
    expect(silent).toEqual([]);
  });
});

describe('describe_data sur le registre entier', () => {
  beforeAll(() => mockAccess.mockResolvedValue(access));
  beforeEach(() => mockAccess.mockResolvedValue(access));

  it('cite toutes les vues dans la vue d’ensemble, sous le plafond', async () => {
    const result = (await describeDataTool.execute({}, ctx)).modelResult;
    const text = JSON.stringify(result);
    process.stdout.write(`[describe_data] vue d’ensemble : ${size(result)} octets\n`);
    expect(size(result)).toBeLessThanOrEqual(DESCRIBE_DATA_MAX_BYTES);
    expect(entities.filter(entity => !new RegExp(`\\b${entity.name}\\b`).test(text))).toEqual([]);
  });

  it('détaille chaque vue, y compris la plus large', async () => {
    let widest = { name: '', bytes: 0 };
    const missing: string[] = [];
    for (const entity of entities) {
      const result = (await describeDataTool.execute({ names: [entity.name] }, ctx)).modelResult as {
        views: { name: string; columns: string }[];
      };
      const bytes = size(result);
      if (bytes > widest.bytes) widest = { name: entity.name, bytes };
      const [view] = result.views;
      const columns = viewColumnNames(entity);
      if (view?.name !== entity.name || columns.some(name => !view.columns.includes(name))) missing.push(entity.name);
    }
    process.stdout.write(`[describe_data] détail le plus lourd : ${widest.name}, ${widest.bytes} octets\n`);
    expect(missing).toEqual([]);
    expect(widest.bytes).toBeLessThanOrEqual(DESCRIBE_DATA_MAX_BYTES);
  });

  it('mesure dix recherches par mots-clés', async () => {
    const terms = [
      'loyers impayés',
      'appels de fonds',
      'bons de commande',
      'factures fournisseurs',
      'dépôt de garantie'
    ];
    const run = async () => {
      const start = performance.now();
      for (const term of [...terms, ...terms]) await describeDataTool.execute({ names: [term] }, ctx);
      return Math.round(performance.now() - start);
    };
    const first = await run();
    const second = await run();
    process.stdout.write(`[describe_data] dix recherches : ${first} ms, puis ${second} ms\n`);
  });

  it.each([
    ['loyers impayés', ['rental_installments']],
    ['échéances de loyer', ['rental_installments']],
    ['appels de fonds', ['syndic_charge_calls', 'syndic_charge_call_batches']],
    ['bons de commande', ['purchase_orders']],
    ['factures fournisseurs', ['supplier_invoices']],
    ['dépôt de garantie', ['rental_deposits']],
    ['mandats de vente', ['sale_mandates']],
    ['tickets de maintenance', ['maintenance_tickets']],
    ['comptes propriétaires', ['owner_accounts']],
    ['assemblées générales', ['syndic_meetings']],
    ['mouvements de stock', ['stock_movements']],
    ['écritures comptables', ['journal_entries']],
    ['contrat d’assurance', ['insurance_policies']],
    ['copropriétés', ['syndicates']],
    ['BIEN', ['properties']]
  ])('sort la bonne vue en tête pour « %s »', async (term, expected) => {
    // Une vue pas encore déclarée ne peut pas être attendue.
    const present = expected.filter(name => byName.has(name));
    if (!present.length) return;
    const result = (await describeDataTool.execute({ names: [term] }, ctx)).modelResult as {
      views: { name: string }[];
    };
    expect(present).toContain(result.views[0]?.name);
  });
});

describe('liens et provenance de query_data', () => {
  it('suivent la règle du web pour chaque vue', async () => {
    mockAccess.mockResolvedValue(access);
    const id = '3f2b8c1e-0000-4000-8000-000000000001';
    mockRead.mockImplementation(() => Promise.resolve([new Proxy({}, { get: () => id })]));
    const wrong: string[] = [];
    for (const entity of entities) {
      const names = viewColumnNames(entity).filter(name => name !== 'currency');
      // Les colonnes d'un lien sont lues en plus : la première liste suffit.
      const sql = `SELECT ${names.slice(0, BATCH).join(', ')} FROM ${entity.name}`;
      const result = await queryDataTool.execute({ sql, title: 'T', explanation: '' }, ctx);
      const table = (result.uiEvent as { artifact: AnalysisTable }).artifact;
      const hrefs = [
        table.provenance!.href,
        ...table.columns.flatMap(column => (column.linkKey ? [table.rows[0][column.linkKey]] : []))
      ];
      if (entity.recordPath && !table.columns.some(column => column.linkKey)) wrong.push(`${entity.name} : sans lien`);
      for (const href of hrefs)
        if (typeof href !== 'string' || !WEB_PATH.test(href)) wrong.push(`${entity.name} : ${String(href)}`);
    }
    expect(wrong).toEqual([]);
  });
});
