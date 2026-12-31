/**
 * Constats de l'audit du compilateur de requêtes de l'assistant : chacun a son
 * cas de non-régression ici, sans base. Les tailles et les durées réelles sont
 * éprouvées sur PostgreSQL par `ai.data-layer.query.usage.test.ts`.
 */
const mockRead = jest.fn();
let mockMutate: ((statements: unknown) => void) | undefined;

jest.mock('../../src/lib/ai/assistant-sql-reader', () => ({
  readAssistantSql: (...a: unknown[]) => mockRead(...a)
}));
jest.mock('../../src/lib/ai/access-scope', () => ({
  resolveDataAccess: (_tenant: string, permissions: Set<string>) =>
    Promise.resolve({ permissions, features: null, ownAssetsOnly: false })
}));
jest.mock('../../src/lib/accounting-exports/sync-scheduler', () => ({
  awaitFreshSync: () => Promise.resolve(),
  getSyncState: () => ({ lastSyncedAt: null })
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('pgsql-ast-parser', () => {
  const actual = jest.requireActual('pgsql-ast-parser');
  return {
    ...actual,
    parse: (source: string) => {
      const statements = actual.parse(source);
      mockMutate?.(statements);
      return statements;
    }
  };
});

import { Prisma } from '@prisma/client';
import type { AnalysisTable, CopilotToolContext } from '../../src/lib/ai/contracts';
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import {
  QUERY_CUT_KEY,
  QUERY_MAX_BYTES,
  QUERY_MAX_CURRENCIES,
  QUERY_MAX_TEXT
} from '../../src/lib/ai/data-layer/query/types';
import { buildRegistry, dataRegistry, type DataAccess } from '../../src/lib/ai/data-layer/registry';
import { averageOnly, noTotal, type DataColumn, type DataEntity } from '../../src/lib/ai/data-layer/types';
import { queryDataTool } from '../../src/lib/ai/tools/query-data';
import { AppError, BadRequestError } from '../../src/middleware/error-middleware';

const id: DataColumn = { name: 'id', label: 'Identifiant', type: 'string', field: 'id' };
const text = (name: string): DataColumn => ({ name, label: name, type: 'string', field: name });
const amount = (name: string): DataColumn => ({ name, label: name, type: 'currency', field: name });
const base = { model: 'X', description: '', tenantPath: 'tenantId', feature: 'RENTAL' as DataEntity['feature'] };

const accounts: DataEntity = {
  ...base,
  name: 'accounts',
  label: 'Comptes',
  permissions: ['P'],
  currency: { field: 'currency' },
  recordPath: '/accounts/{id}',
  columns: [
    id,
    text('name'),
    amount('paid'),
    noTotal(amount('balance')),
    { name: 'surface', label: 'Surface', type: 'number', field: 'surface' },
    averageOnly({ name: 'level', label: 'Niveau', type: 'number', field: 'level' }),
    { name: 'opened_on', label: 'Ouvert le', type: 'date', field: 'openedOn' },
    { name: 'is_open', label: 'Ouvert', type: 'boolean', field: 'isOpen' },
    { name: 'kind', label: 'Nature', type: 'enum', field: 'kind', values: [{ code: 'A', label: 'Actif' }] }
  ]
};
const moves: DataEntity = {
  ...base,
  name: 'moves',
  label: 'Mouvements réservés',
  permissions: ['P'],
  rowRestriction: { permission: 'ALL_ROWS', orWhen: [{ field: 'userId', op: 'isCurrentUser' }] },
  columns: [id, text('account_id'), text('note')],
  relations: [
    { name: 'account', view: 'accounts', localColumn: 'account_id', remoteColumn: 'id', cardinality: 'many-to-one' }
  ]
};
const registry = buildRegistry([{ key: 'rental', entities: [accounts, moves], exclusions: {}, pending: [] }], {});
const access = (...permissions: string[]): DataAccess => ({
  permissions: new Set(permissions),
  features: null,
  ownAssetsOnly: false
});
const compile = (source: string, who = access('P', 'ALL_ROWS')) => compileDataQuery(source, { access: who, registry });
function refusal(source: string): string {
  try {
    compile(source);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestError);
    return (error as Error).message;
  }
  throw new Error(`Requête acceptée à tort : ${source}`);
}

/** Produit équilibré de `n` facteurs : `n - 1` opérations, peu de parenthèses imbriquées. */
const product = (n: number, leaf: string): string =>
  n === 1 ? leaf : `(${product(n >> 1, leaf)} * ${product(n - (n >> 1), leaf)})`;

afterEach(() => {
  mockMutate = undefined;
});

describe('E1 : un nombre ne grossit pas', () => {
  it.each(['+', '-', '*', '/'])('borne le résultat de chaque %s, à chaque niveau', op => {
    const { sql } = compile(`SELECT (surface ${op} surface) ${op} surface AS x FROM accounts`);
    expect(sql.text.match(/::numeric\(48,20\)/g)).toHaveLength(2);
  });

  it('borne aussi les calculs d’un agrégat, d’un filtre, d’un tri et d’une sous-requête', () => {
    const { sql, countSql, summarySql } = compile(
      'SELECT s.id, s.p * 2 AS q, s.currency FROM (SELECT id, paid * 3 AS p, currency FROM accounts) s WHERE s.p * 4 > 5 ORDER BY s.p * 6'
    );
    expect(sql.text.match(/ \* [^*]*?::numeric\(48,20\)/g)).toHaveLength(4);
    expect(countSql.text.match(/::numeric\(48,20\)/g)).toHaveLength(3);
    expect(summarySql?.text.match(/::numeric\(48,20\)/g)).toHaveLength(3);
    expect(compile('SELECT sum(surface * surface) / count(*) AS x FROM accounts').sql.text).toMatch(
      /sum\(\(.*?::numeric\(48,20\)\).*::numeric\(48,20\) AS "x"/
    );
  });

  it('rend chaque nombre en numeric(38,10), colonne brute, somme et total compris', () => {
    const { sql, summarySql } = compile('SELECT paid, surface FROM accounts');
    expect(sql.text).toContain('"r"."paid"::numeric(38,10) AS "paid"');
    expect(sql.text).toContain('"r"."surface"::numeric(38,10) AS "surface"');
    expect(summarySql?.text).toContain('sum("r"."paid")::numeric(38,10)');
    expect(compile('SELECT avg(surface) AS m FROM accounts').sql.text).toContain('"r"."m"::numeric(38,10)');
  });

  it('refuse trop d’opérations, même réparties entre des sous-requêtes', () => {
    expect(() => compile(`SELECT ${product(40, 'surface')} AS x FROM accounts`)).not.toThrow();
    expect(refusal(`SELECT ${product(60, 'surface')} AS x FROM accounts`)).toMatch(/50 opérations/);
    // 9 opérations écrites à chaque niveau, 99 à refaire pour chaque ligne.
    const inner = `SELECT id, ${product(10, 'surface')} AS a FROM accounts`;
    expect(() => compile(`SELECT s.a + 1 AS b FROM (${inner}) s`)).not.toThrow();
    expect(refusal(`SELECT ${product(10, 's.a')} AS b FROM (${inner}) s`)).toMatch(/sous-requêtes comprises/);
    expect(refusal(`SELECT s.id FROM (${inner}) s WHERE ${product(10, 's.a')} > 1`)).toMatch(/opérations/);
    expect(refusal(`SELECT sum(${product(10, 's.a')}) AS b FROM (${inner}) s`)).toMatch(/opérations/);
    expect(refusal(`SELECT count(*) FILTER (WHERE ${product(10, 's.a')} > 1) AS n FROM (${inner}) s`)).toMatch(
      /opérations/
    );
  });

  it('borne aussi la requête entière', () => {
    const inner = `SELECT id, ${product(30, 'surface')} AS a FROM accounts`;
    const many = (n: number) => Array.from({ length: n }, (_, i) => `s.a > ${i}`).join(' AND ');
    expect(() => compile(`SELECT s.id FROM (${inner}) s WHERE ${many(10)}`)).not.toThrow();
    expect(refusal(`SELECT s.id FROM (${inner}) s WHERE ${many(60)}`)).toMatch(/1000 par requête/);
  });
});

describe('E1 : le volume est borné par PostgreSQL', () => {
  it('coupe chaque texte affiché et chaque clé cachée d’un lien', () => {
    const { sql } = compile('SELECT name, kind, opened_on FROM accounts');
    for (const key of ['name', 'kind', '__link0_id'])
      expect(sql.text).toContain(`pg_catalog.left("r"."${key}", ${QUERY_MAX_TEXT + 1}) AS "${key}"`);
    expect(sql.text).toContain('"r"."opened_on" AS "opened_on"');
  });

  it.each(["coalesce(name, '?')", 'min(name)', 'max(name)'])('coupe aussi %s', expr => {
    expect(compile(`SELECT ${expr} AS x FROM accounts`).sql.text).toContain('pg_catalog.left("r"."x", 201)');
  });

  it('compte la taille de tous les textes et s’arrête au plafond', () => {
    const { sql } = compile('SELECT name, kind FROM accounts');
    const total = /sum\((.*?)\) OVER "w"/.exec(sql.text)?.[1];
    for (const key of ['name', 'kind', '__link0_id']) expect(total).toContain(`octet_length("s"."${key}")`);
    expect(sql.text).toMatch(new RegExp(`"__total" - "t"\\."__size" <= ${QUERY_MAX_BYTES}$`));
  });

  it('ne coupe un texte qu’après le tri, le dédoublonnage et le regroupement', () => {
    const { sql, countSql } = compile('SELECT DISTINCT name FROM accounts ORDER BY name');
    expect(sql.text).toContain('(SELECT DISTINCT "accounts"."name" AS "name" FROM');
    expect(countSql.text).not.toContain('left(');
  });

  it('borne la devise et le nombre de devises des totaux', () => {
    expect(compile('SELECT name, paid FROM accounts').summarySql?.text).toMatch(
      new RegExp(`left\\("r"\\."currency", 201\\).* LIMIT ${QUERY_MAX_CURRENCIES + 1}$`)
    );
  });
});

describe('E1 : ce que dit query_data', () => {
  const view = dataRegistry.entities.find(entity => entity.name === 'properties')!;
  const ctx: CopilotToolContext = {
    tenantId: 'agence',
    userId: 'u',
    permissions: new Set(view.permissions),
    requestId: 'r',
    conversationId: 'c',
    signal: new AbortController().signal,
    seenLeaseIds: new Set()
  };
  const run = async (sql: string, context = ctx) => {
    const result = await queryDataTool.execute({ sql, title: 'T', explanation: '' }, context);
    return {
      model: result.modelResult as Record<string, unknown> & { notices: string[] },
      table: (result.uiEvent as { artifact: AnalysisTable }).artifact
    };
  };
  const answers = (rows: unknown[], total = rows.length) =>
    mockRead.mockImplementation((_tenant: string, sql: Prisma.Sql) =>
      Promise.resolve(sql.text.includes('AS "total"') ? [{ total }] : rows)
    );
  beforeEach(() => mockRead.mockReset());

  it('retire la ligne de trop, annonce la coupe et donne le vrai total', async () => {
    answers([{ title: 'a' }, { title: 'b' }, { title: 'c', [QUERY_CUT_KEY]: true }], 40);
    const { model, table } = await run('SELECT title FROM properties');
    expect(table.rows.map(row => row.title)).toEqual(['a', 'b']);
    expect(table.truncated).toBe(true);
    expect(model).toMatchObject({ total: 40, returned: 2, truncated: true });
    expect(model.notices.join()).toMatch(/seules les 2 premières lignes/);
    expect(table.provenance?.rules).toEqual(expect.arrayContaining(model.notices));
    expect(JSON.stringify({ model, table })).not.toContain(QUERY_CUT_KEY);
  });

  it('n’annonce rien quand LIMIT est servi en entier', async () => {
    answers([{ title: 'a' }, { title: 'b', [QUERY_CUT_KEY]: true }]);
    const { model } = await run('SELECT title FROM properties LIMIT 1');
    expect(model).toMatchObject({ returned: 1, truncated: true, notices: [] });
  });

  it('dit qu’un texte est coupé, sans couper un émoji en deux', async () => {
    answers([{ title: '🙂'.repeat(QUERY_MAX_TEXT + 1) }]);
    const cut = await run('SELECT title FROM properties');
    expect(cut.table.rows[0].title).toBe('🙂'.repeat(QUERY_MAX_TEXT));
    expect(cut.model.notices.join()).toMatch(/plus de 200 caractères sont coupés/);
    // Aucune ligne ne manque : le tableau n'est pas dit tronqué.
    expect(cut.table.truncated).toBe(false);
    answers([{ title: '🙂'.repeat(QUERY_MAX_TEXT) }]);
    expect((await run('SELECT title FROM properties')).model.notices).toEqual([]);
  });

  it('dit qu’un nombre est laissé vide, et pas une valeur absente', async () => {
    answers([{ surface_area: new Prisma.Decimal('1e20') }]);
    expect((await run('SELECT surface_area FROM properties')).model.notices.join()).toMatch(/laissé vide/);
    answers([{ surface_area: null }]);
    expect((await run('SELECT surface_area FROM properties')).model.notices).toEqual([]);
  });

  it('ne pose pas de lien sur un identifiant coupé', async () => {
    const link = async (key: string) => {
      answers([{ title: 'a', __link0_id: key }]);
      const { table } = await run('SELECT title FROM properties');
      return table.rows[0][table.columns[0].linkKey!];
    };
    expect(await link('abc')).toMatch(/\/abc$/);
    expect(await link('x'.repeat(QUERY_MAX_TEXT + 1))).toBeNull();
  });

  it('refus du compilateur : le libellé français accompagne le nom technique', async () => {
    await expect(run('SELECT reference, count(*) FROM properties')).rejects.toMatchObject({
      message: expect.stringMatching(/« reference » \([^)]+\) doit figurer/)
    });
  });

  it('lecteur pas prêt : l’erreur 503 remonte, sans accuser la requête ni sonder la base', async () => {
    const down = Object.assign(new AppError('momentanément indisponible', 503), {
      name: 'AssistantReaderNotReadyError'
    });
    mockRead.mockClear();
    mockRead.mockRejectedValueOnce(down).mockResolvedValueOnce([{ ok: 1 }]);
    await expect(run('SELECT title FROM properties')).rejects.toBe(down);
    expect(mockRead).toHaveBeenCalledTimes(1);
  });

  it('explique l’échec d’une requête quand la base répond, sinon rend l’erreur d’origine', async () => {
    const down = new AppError('indisponible', 503);
    mockRead.mockRejectedValueOnce(down).mockResolvedValueOnce([{ ok: 1 }]);
    const failure = await run('SELECT title FROM properties').catch(error => error);
    expect(failure).toBeInstanceOf(BadRequestError);
    expect(failure.message).toMatch(/trop lourde.*28 chiffres/);
    mockRead.mockRejectedValue(down);
    await expect(run('SELECT title FROM properties')).rejects.toBe(down);
  });

  it('ne relance rien après un abandon', async () => {
    const aborted = new AbortController();
    const reason = new Error('abandon');
    mockRead.mockImplementation(() => {
      aborted.abort(reason);
      return Promise.reject(reason);
    });
    await expect(run('SELECT title FROM properties', { ...ctx, signal: aborted.signal })).rejects.toBe(reason);
    expect(mockRead).toHaveBeenCalledTimes(1);
  });
});

describe('M1 : recherche de texte', () => {
  it('ne cherche que dans le début d’un texte', () => {
    const { sql } = compile("SELECT id FROM accounts WHERE name ILIKE '%é%'");
    expect(sql.text).toContain('translate(pg_catalog.left("accounts"."name", 10000), ');
  });

  it('accepte dix recherches et refuse la onzième, sous-requêtes comprises', () => {
    const likes = (n: number, column = 'name') => Array(n).fill(`${column} LIKE '%a%'`).join(' OR ');
    expect(() => compile(`SELECT id FROM accounts WHERE ${likes(10)}`)).not.toThrow();
    expect(refusal(`SELECT id FROM accounts WHERE ${likes(11)}`)).toMatch(/10 LIKE ou ILIKE/);
    const nested = (n: number) =>
      `SELECT s.id FROM (SELECT id, name FROM accounts WHERE ${likes(4)}) s ` +
      `WHERE (${likes(3, 's.name')}) AND s.id IN (SELECT account_id FROM moves WHERE ${likes(n, 'note')})`;
    expect(() => compile(nested(3))).not.toThrow();
    expect(refusal(nested(4))).toMatch(/10 LIKE ou ILIKE/);
  });
});

describe('F2 : aucune propriété de l’arbre n’est ignorée', () => {
  const QUERIES = [
    "SELECT a.name AS n, -a.surface AS s, a.paid, extract(year FROM a.opened_on) AS y FROM accounts a WHERE a.opened_on >= DATE '2024-01-01' AND a.opened_on < CURRENT_DATE - INTERVAL '3 days' ORDER BY a.name DESC NULLS LAST, 2 LIMIT 5 OFFSET 2",
    'SELECT kind, count(*) AS n, count(DISTINCT name) AS d, sum(paid) FILTER (WHERE is_open = TRUE) AS p FROM accounts GROUP BY kind, 1 HAVING count(*) > 1 ORDER BY n',
    'SELECT DISTINCT kind FROM accounts ORDER BY kind',
    "SELECT m.id FROM moves m JOIN accounts a ON a.id = m.account_id LEFT JOIN (SELECT id, name FROM accounts) s ON s.id = m.account_id WHERE a.kind IN ('A') AND NOT a.is_open OR a.surface BETWEEN 1 AND 2 AND a.name IS NOT NULL",
    "SELECT a.id FROM accounts a WHERE EXISTS (SELECT 1 FROM moves m WHERE m.account_id = a.id AND m.note LIKE '%x%' AND m.note <> 'y')",
    'SELECT a.id FROM accounts a WHERE NOT EXISTS (SELECT * FROM moves m WHERE a.id = m.account_id)',
    "SELECT coalesce(name, '?') AS c, round(surface / nullif(surface, 0), 2) AS r, date_trunc('month', opened_on) AS m FROM accounts WHERE id NOT IN (SELECT account_id FROM moves)",
    "SELECT date_trunc('month', opened_on) AS mois, count(*) AS n FROM accounts GROUP BY mois, name ORDER BY mois"
  ];

  /** Tous les objets de l'arbre, tableaux exclus, dans un ordre stable. */
  function nodesOf(root: unknown): { node: Record<string, unknown>; path: string }[] {
    const found: { node: Record<string, unknown>; path: string }[] = [];
    const visit = (value: unknown, path: string) => {
      if (typeof value !== 'object' || value === null) return;
      if (!Array.isArray(value)) found.push({ node: value as Record<string, unknown>, path });
      for (const [name, child] of Object.entries(value)) visit(child, `${path}.${name}`);
    };
    visit(root, '');
    return found;
  }

  it.each(QUERIES)('refuse une propriété inconnue sur chaque nœud : %s', source => {
    let paths: string[] = [];
    mockMutate = statements => {
      paths = nodesOf(statements).map(({ path }) => path);
    };
    expect(() => compile(source)).not.toThrow();
    expect(paths.length).toBeGreaterThan(3);

    const ignored = paths.filter((_path, index) => {
      mockMutate = statements => {
        nodesOf(statements)[index].node.zzz = 'x';
      };
      try {
        compile(source);
        return true;
      } catch (error) {
        return !(error as Error).message.includes('zzz');
      }
    });
    expect(ignored).toEqual([]);
  });
});

describe('F4 : lignes réservées', () => {
  const warning = (source: string, ...permissions: string[]) =>
    compile(source, access('P', ...permissions)).notices.filter(notice => notice.includes('peuvent être absentes'));

  it.each([
    'SELECT note FROM moves',
    'SELECT count(*) AS n FROM moves',
    'SELECT a.name FROM accounts a JOIN moves m ON m.account_id = a.id',
    'SELECT name FROM accounts WHERE id NOT IN (SELECT account_id FROM moves)',
    'SELECT s.n FROM (SELECT count(*) AS n FROM moves) s'
  ])('prévient sans le droit, pas avec : %s', source => {
    const [notice, ...others] = warning(source);
    expect(others).toEqual([]);
    expect(notice).toContain('« Mouvements réservés »');
    // Ni droit, ni nombre, ni condition : rien qui dise si des lignes manquent.
    expect(notice).not.toMatch(/ALL_ROWS|\d|userId/);
    expect(warning(source, 'ALL_ROWS')).toEqual([]);
  });

  it('ne dit rien d’une vue sans restriction', () => {
    expect(warning('SELECT name FROM accounts')).toEqual([]);
  });
});

describe('F7 : alias réservés', () => {
  it.each([
    'warning',
    'warnings',
    'warning_instruction',
    'notice',
    'notices',
    'totals',
    'truncated',
    'returned',
    'columns',
    'items',
    'artifact_id',
    'error',
    'warning_2'
  ])('refuse %s', alias => {
    expect(refusal(`SELECT name AS ${alias} FROM accounts`)).toMatch(/réservé au résultat/);
    expect(refusal(`SELECT s.${alias} FROM (SELECT name AS ${alias} FROM accounts) s`)).toMatch(/réservé/);
  });

  it.each(['total', 'item_name', 'warning_date', 'returned_on'])('garde %s', alias => {
    expect(() => compile(`SELECT name AS ${alias} FROM accounts`)).not.toThrow();
  });

  it('ne prend le nom d’aucune colonne du registre', () => {
    const names = [...new Set(dataRegistry.entities.flatMap(entity => entity.columns.map(({ name }) => name)))];
    const fixture = (name: string) =>
      buildRegistry(
        [{ key: 'rental', entities: [{ ...accounts, columns: [id, text(name)] }], exclusions: {}, pending: [] }],
        {}
      );
    const refused = names.filter(name => {
      try {
        compileDataQuery(`SELECT "${name}" FROM accounts`, { access: access('P'), registry: fixture(name) });
        return false;
      } catch (error) {
        return (error as Error).message.includes('réservé au résultat');
      }
    });
    expect(refused).toEqual([]);
  });
});

describe('colonnes qui ne s’additionnent pas', () => {
  it('n’en fait jamais un total de liste', () => {
    const keys = (source: string) => compile(source).summaryColumns.map(({ key }) => key);
    expect(keys('SELECT name, paid, balance FROM accounts')).toEqual(['paid']);
    expect(keys('SELECT name, paid + balance AS x FROM accounts')).toEqual([]);
    expect(
      keys('SELECT s.b, s.paid, s.currency FROM (SELECT id, balance AS b, paid, currency FROM accounts) s')
    ).toEqual(['paid']);
    expect(compile('SELECT name, balance FROM accounts').summarySql).toBeUndefined();
  });
});
