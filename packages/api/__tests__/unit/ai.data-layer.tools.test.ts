/**
 * Outils `describe_data` et `query_data` : le compilateur et le lecteur SQL sont
 * remplacés, aucune base ni aucun fournisseur.
 */
const mockCompile = jest.fn();
const mockRead = jest.fn();
const mockPermissions = jest.fn();
const mockEntitlements = jest.fn();
const mockEnforcement = jest.fn();
const mockExecuteRaw = jest.fn();
const mockFeatureAccess = jest.fn();

jest.mock('../../src/lib/ai/data-layer/query', () => ({
  compileDataQuery: (...a: unknown[]) => mockCompile(...a)
}));
jest.mock('../../src/lib/ai/assistant-sql-reader', () => ({
  readAssistantSql: (...a: unknown[]) => mockRead(...a)
}));
jest.mock('../../src/services/permission-service', () => ({
  getUserPermissions: (...a: unknown[]) => mockPermissions(...a)
}));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...a: unknown[]) => mockEntitlements(...a)
}));
jest.mock('../../src/lib/subscription/enforcement', () => ({
  getSubscriptionEnforcement: () => mockEnforcement()
}));
jest.mock('../../src/lib/subscription/feature-access', () => ({
  evaluateFeatureAccess: (...a: unknown[]) => mockFeatureAccess(...a)
}));
jest.mock('../../src/utils/database', () => ({
  prisma: { $executeRaw: (...a: unknown[]) => mockExecuteRaw(...a) }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { Prisma } from '@prisma/client';
import { env } from '../../src/config/env';
import { BadRequestError, ForbiddenError } from '../../src/middleware/error-middleware';
import { resolveAvailableTools, resolveDataAccess } from '../../src/lib/ai/access-scope';
import { replayArtifact } from '../../src/lib/ai/artifact-replay';
import { withAnalysisProvenance } from '../../src/lib/ai/artifact-sources';
import type { AnalysisTable, CopilotToolContext } from '../../src/lib/ai/contracts';
import { assistantScope, resolveSavedAssistantScope } from '../../src/lib/ai/conversations';
import { DATA_QUERY_PROMPT } from '../../src/lib/ai/data-layer/prompt';
import { buildRegistry, dataRegistry, readableEntities } from '../../src/lib/ai/data-layer/registry';
import type { DataEntity } from '../../src/lib/ai/data-layer/types';
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt';
import {
  createDescribeDataTool,
  DESCRIBE_DATA_MAX_BYTES,
  describeDataTool
} from '../../src/lib/ai/tools/describe-data';
import { queryDataTool } from '../../src/lib/ai/tools/query-data';
import { toLlmToolSpecs, toolsForUser } from '../../src/lib/ai/tools/registry';
import { MAX_MODEL_RESULT_BYTES } from '../../src/lib/ai/tools/tool-utils';

const TENANT = 'tenant-a';
const single = dataRegistry.entities.find(entity => entity.permissions.length === 1 && entity.recordPath)!;
const PERMS = [...single.permissions];
const other = dataRegistry.entities.find(entity => !entity.permissions.some(p => PERMS.includes(p)))!;

const ctx = (perms: string[] = PERMS): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

const column = (key: string, type: string, label = key, extra: object = {}) => ({ key, label, type, ...extra });
const sqlOf = (name: string) => ({ name }) as unknown as Prisma.Sql;

function compiled(overrides: object = {}) {
  return {
    sql: sqlOf('sql'),
    countSql: sqlOf('count'),
    summaryColumns: [],
    columns: [column('name', 'string', 'Nom')],
    links: [],
    rowLimit: 1000,
    views: [single],
    notices: ['Limite appliquée.'],
    ...overrides
  };
}

/** Répond à chaque lecture selon le nom de la requête compilée. */
function reads(results: Record<string, unknown[]>) {
  mockRead.mockImplementation((_tenant: string, sql: { name: string }) => Promise.resolve(results[sql.name]));
}

const input = { sql: 'SELECT name FROM x', title: 'Mon titre', explanation: 'Liste des noms.' };
async function run(context = ctx()) {
  const result = await queryDataTool.execute(input, context);
  if (result.uiEvent?.type !== 'artifact' || result.uiEvent.artifact.kind !== 'table') throw new Error('pas de table');
  return { table: result.uiEvent.artifact as AnalysisTable, model: result.modelResult };
}

beforeEach(() => {
  jest.clearAllMocks();
  env.AI_ASSISTANT_SQL_URL = 'postgresql://reader@localhost:1/x';
  mockEnforcement.mockReturnValue('off');
  mockFeatureAccess.mockReturnValue({ allowed: true });
  mockPermissions.mockResolvedValue(PERMS);
});

describe('proposition des outils', () => {
  const names = async () => (await resolveAvailableTools('user-1', TENANT)).tools.map(tool => tool.name);

  it('propose les deux outils avec au moins une vue lisible', async () => {
    expect(await names()).toEqual(expect.arrayContaining(['describe_data', 'query_data']));
  });

  it('ne les propose pas sans AI_ASSISTANT_SQL_URL, sans permission ou sans droits d’abonnement', async () => {
    env.AI_ASSISTANT_SQL_URL = undefined;
    expect(await names()).not.toContain('query_data');
    env.AI_ASSISTANT_SQL_URL = 'postgresql://reader@localhost:1/x';
    mockPermissions.mockResolvedValue([]);
    expect(await names()).not.toContain('describe_data');
    mockPermissions.mockResolvedValue(PERMS);
    mockEnforcement.mockReturnValue('enforce');
    mockEntitlements.mockRejectedValue(new Error('panne'));
    expect(await names()).not.toContain('query_data');
  });

  it('cache les deux outils quand la permission ne rend aucune vue lisible', async () => {
    // Droit du patrimoine détenu, mais module PATRIMOINE fermé par l'abonnement.
    mockPermissions.mockResolvedValue(['PATRIMOINE_PERSONAL_VIEW']);
    mockEnforcement.mockReturnValue('enforce');
    mockEntitlements.mockResolvedValue({ ownAssetsOnly: false });
    mockFeatureAccess.mockImplementation((_view, feature) => ({ allowed: feature === 'CORE' }));
    expect(await names()).not.toContain('describe_data');
    expect(await names()).not.toContain('query_data');
  });

  it('resolveDataAccess suit la règle des outils et refuse quand les droits manquent', async () => {
    await expect(resolveDataAccess(TENANT, new Set(PERMS))).resolves.toMatchObject({
      features: null,
      ownAssetsOnly: false
    });
    mockEnforcement.mockReturnValue('enforce');
    mockEntitlements.mockResolvedValue({ ownAssetsOnly: true });
    const access = await resolveDataAccess(TENANT, new Set(PERMS));
    expect(access.features?.has('RENTAL')).toBe(true);
    expect(access.ownAssetsOnly).toBe(true);
    mockEntitlements.mockRejectedValue(new Error('panne'));
    await expect(resolveDataAccess(TENANT, new Set(PERMS))).rejects.toMatchObject({ statusCode: 503 });
  });

  it('ne propose plus les anciens outils SQL au modèle quand query_data est là', () => {
    const perms = [...PERMS, 'RENTAL_PAYMENTS_VIEW', 'RENTAL_INSTALLMENTS_VIEW'];
    const tools = toolsForUser(perms);
    expect(tools.map(t => t.name)).toEqual(expect.arrayContaining(['rental_receipts_sql', 'query_data']));
    expect(toLlmToolSpecs(tools).map(t => t.name)).not.toContain('rental_receipts_sql');
    const without = tools.filter(tool => tool.name !== 'query_data');
    expect(toLlmToolSpecs(without).map(t => t.name)).toContain('rental_receipts_sql');
  });

  it('insère la consigne seulement quand query_data est exposé', () => {
    expect(buildSystemPrompt('fr', [{ name: 'query_data' }])).toContain(DATA_QUERY_PROMPT);
    expect(buildSystemPrompt('fr', [{ name: 'search_leases' }])).not.toContain(DATA_QUERY_PROMPT);
  });
});

describe('describe_data', () => {
  const describe_ = async (args: { names?: string[] }, context = ctx()) =>
    (await describeDataTool.execute(args, context)).modelResult;

  it('liste les vues lisibles seulement', async () => {
    const text = JSON.stringify(await describe_({}));
    expect(text).toContain(`"${single.name}`);
    expect(text).not.toContain(`"${other.name}"`);
  });

  it('détaille une vue avec sa colonne devise et ses seules relations lisibles', async () => {
    const money = dataRegistry.entities.find(e => e.currency && e.relations?.length)!;
    const result = (await describe_({ names: [money.name] }, ctx([...money.permissions]))) as {
      views: { name: string; columns: string; relations?: string[] }[];
    };
    expect(result.views[0].columns).toContain('currency (string)');
    for (const relation of result.views[0].relations ?? []) {
      const target = dataRegistry.entities.find(e => relation.includes(`-> ${e.name} (`))!;
      expect(target.permissions.every(p => money.permissions.includes(p))).toBe(true);
    }
  });

  it('répond de même pour une vue interdite et une vue inconnue', async () => {
    const forbidden = (await describe_({ names: [other.name] })) as { views: { name: string }[] };
    expect(forbidden.views.map(v => v.name)).not.toContain(other.name);
    const unknown = (await describe_({ names: ['zzzzqqqq'] })) as { notFound: unknown };
    expect(unknown.notFound).toEqual([{ term: 'zzzzqqqq', suggestions: [] }]);
  });

  it('cherche par mot-clé sans tenir compte des accents', async () => {
    const word = single.label
      .split(' ')[0]
      .normalize('NFD')
      .replace(/\p{M}+/gu, '')
      .toUpperCase();
    const result = (await describe_({ names: [word] })) as { views: { name: string }[] };
    expect(result.views.map(v => v.name)).toContain(single.name);
  });

  it('reste compact et utile avec 150 vues, et dit ce qui est omis', async () => {
    const entities = Array.from({ length: 150 }, (_, i) => ({ ...single, name: `vue_${String(i).padStart(3, '0')}` }));
    const tool = createDescribeDataTool(buildRegistry([{ key: 'rental', entities, exclusions: {}, pending: [] }], {}));
    const list = (await tool.execute({}, ctx())).modelResult;
    expect(Buffer.byteLength(JSON.stringify(list))).toBeLessThanOrEqual(DESCRIBE_DATA_MAX_BYTES);
    expect(list.total).toBe(150);
    expect(list.omitted).toBeDefined();
    expect(JSON.stringify(list)).toContain('vue_149');
    const found = (await tool.execute({ names: ['vue'] }, ctx())).modelResult as {
      views: unknown[];
      omittedCount: number;
    };
    expect(Buffer.byteLength(JSON.stringify(found))).toBeLessThanOrEqual(DESCRIBE_DATA_MAX_BYTES);
    expect(found.views.length).toBeGreaterThan(0);
    expect(found.views.length + found.omittedCount).toBe(150);
  });

  it('ne nomme aucune vue interdite, ni dans la liste ni dans le détail', async () => {
    const perms = ['PROPERTIES_VIEW'];
    const readable = readableEntities({ permissions: new Set(perms), features: null, ownAssetsOnly: false });
    const forbidden = dataRegistry.entities.filter(e => e.name.includes('_') && !readable.includes(e)).map(e => e.name);
    const answers = [await describe_({}, ctx(perms))];
    for (const view of readable) answers.push(await describe_({ names: [view.name] }, ctx(perms)));
    const text = JSON.stringify(answers);
    expect(forbidden.filter(name => new RegExp(`\\b${name}\\b`).test(text))).toEqual([]);
  });

  it('garde la phrase qui cite une vue pour qui a le droit de la lire', async () => {
    const cites = (e: DataEntity) =>
      dataRegistry.entities.find(o => o !== e && o.name.includes('_') && e.description.includes(o.name));
    const view = dataRegistry.entities.find(cites)!;
    const target = cites(view)!;
    const perms = [...view.permissions, ...target.permissions];
    const result = (await describe_({ names: [view.name] }, ctx(perms))) as { views: { description: string }[] };
    expect(result.views[0].description).toContain(target.name);
  });

  it('refuse sans vue lisible', async () => {
    await expect(describe_({}, ctx([]))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('query_data', () => {
  it('formate les valeurs, pose les liens et lit avec les droits de l’utilisateur', async () => {
    mockCompile.mockReturnValue(
      compiled({
        columns: [
          column('name', 'string', 'Nom'),
          column('status', 'enum', 'Statut', { values: [{ code: 'DRAFT', label: 'Brouillon' }] }),
          column('active', 'boolean'),
          column('due_on', 'date'),
          column('rent', 'currency'),
          column('n', 'number')
        ],
        links: [{ columnKey: 'name', recordPath: '/properties/{id}', params: { id: '__id' } }]
      })
    );
    reads({
      sql: [
        {
          name: 'Villa',
          status: 'DRAFT',
          active: false,
          due_on: new Date('2026-03-04T12:00:00Z'),
          rent: new Prisma.Decimal('1250.5'),
          n: 7n,
          __id: 'abc'
        }
      ]
    });
    const { table, model } = await run();
    expect(table.rows).toEqual([
      {
        name: 'Villa',
        status: 'Brouillon',
        active: 'Non',
        due_on: '2026-03-04',
        rent: 1250.5,
        n: 7,
        link_0: `/tenant/${TENANT}/properties/abc`
      }
    ]);
    expect(table.columns[0]).toEqual({ key: 'name', label: 'Nom', type: 'text', linkKey: 'link_0' });
    expect(table.provenance?.href).toMatch(/^\/tenant\/tenant-a\/[A-Za-z0-9_/-]+$/);
    expect(table.query).toEqual({ tool: 'query_data', ...input });
    expect(JSON.stringify(model)).not.toContain('link_0');
    expect(JSON.stringify(model)).not.toContain('__id');
    expect(mockCompile).toHaveBeenCalledWith(input.sql, {
      access: expect.objectContaining({ features: null, ownAssetsOnly: false })
    });
    expect(mockRead).toHaveBeenCalledWith(TENANT, sqlOf('sql'), expect.anything(), {
      userId: 'user-1',
      permissions: new Set(PERMS)
    });
    expect(mockRead).toHaveBeenCalledTimes(1);
  });

  it('tronque à 1000 lignes, compte le total et n’envoie qu’un échantillon', async () => {
    mockCompile.mockReturnValue(compiled());
    reads({ sql: Array.from({ length: 1001 }, (_, i) => ({ name: `n${i}` })), count: [{ total: 4321n }] });
    const { table, model } = await run();
    expect(table.rows).toHaveLength(1000);
    expect(table.truncated).toBe(true);
    expect(model).toMatchObject({ total: 4321, returned: 1000, truncated: true });
    expect(model.items).toHaveLength(8);
    expect(Buffer.byteLength(JSON.stringify(model))).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
  });

  it('met les totaux dans la table pour une devise, dans les règles pour plusieurs', async () => {
    mockCompile.mockReturnValue(
      compiled({
        columns: [column('name', 'string'), column('currency', 'string'), column('rent', 'currency')],
        summarySql: sqlOf('summary'),
        summaryColumns: [{ key: 'rent', label: 'Loyer', type: 'currency' }]
      })
    );
    const rows = [{ name: 'a', currency: 'XOF', rent: 1 }];
    reads({ sql: rows, summary: [{ currency: 'XOF', rent: new Prisma.Decimal(10) }] });
    expect((await run()).table.totals).toEqual({ name: 'Total', currency: 'XOF', rent: 10 });
    reads({
      sql: rows,
      summary: [
        { currency: 'XOF', rent: 10 },
        { currency: 'EUR', rent: 5 }
      ]
    });
    const { table } = await run();
    expect(table.totals).toBeUndefined();
    expect(table.provenance?.rules).toEqual(
      expect.arrayContaining(['Total en XOF : Loyer : 10', 'Total en EUR : Loyer : 5'])
    );
  });

  it('ne signale un texte trop long que si la lecture en trouve un', async () => {
    mockCompile.mockReturnValue(compiled({ longTextSql: sqlOf('long') }));
    const rules = async (cut: boolean) => {
      reads({ sql: [{ name: 'a' }], long: [{ cut }] });
      return (await run()).table.provenance!.rules.join(' ');
    };
    expect(await rules(false)).not.toContain('dépassent');
    expect(await rules(true)).toContain('Des textes dépassent 10000 caractères');
  });

  it('ne nomme dans la provenance aucune vue illisible, ni au rejeu ni au partage', async () => {
    const names = dataRegistry.entities.map(entity => entity.name).filter(name => name.includes('_'));
    const found = dataRegistry.entities.flatMap(entity =>
      names.flatMap(name => {
        const cited = dataRegistry.entities.find(candidate => candidate.name === name)!;
        const isHidden = cited.permissions.some(permission => !entity.permissions.includes(permission));
        return isHidden && new RegExp(`\\b${name}\\b`).test(entity.description) ? [{ entity, name }] : [];
      })
    )[0];
    expect(found).toBeDefined();
    const { entity, name } = found;
    mockCompile.mockReturnValue(compiled({ views: [entity] }));
    reads({ sql: [{ name: 'a' }] });
    const own = ctx([...entity.permissions]);
    const { table } = await run(own);
    expect(JSON.stringify(table.provenance)).not.toContain(name);
    const scope = {
      ...own,
      permissions: new Set(own.permissions),
      userId: 'destinataire',
      conversationId: 'fil',
      tools: [queryDataTool]
    };
    for (const shared of [false, true]) {
      const replayed = await replayArtifact(withAnalysisProvenance(table, 'agency'), scope, shared);
      expect(JSON.stringify((replayed as AnalysisTable).provenance)).not.toContain(name);
    }
    // Avec le droit de la lire, la phrase reste.
    const all = ctx(dataRegistry.entities.flatMap(candidate => [...candidate.permissions]));
    expect((await run(all)).table.provenance!.rules.join(' ')).toContain(name);
  });

  it('laisse remonter le refus du compilateur sans rien lire', async () => {
    mockCompile.mockImplementation(() => {
      throw new BadRequestError('Vue inconnue.');
    });
    await expect(queryDataTool.execute(input, ctx())).rejects.toThrow('Vue inconnue.');
    expect(mockRead).not.toHaveBeenCalled();
  });
});

describe('rejeu', () => {
  it('rejoue avec les droits donnés et, en partage, sans le titre ni l’explication du fil', async () => {
    mockCompile.mockReturnValue(compiled());
    reads({ sql: [{ name: 'Villa' }] });
    const { table } = await run();
    const stored = withAnalysisProvenance(table, 'agency');
    expect(stored.provenance?.filters).toHaveLength(1);
    const scope = {
      tenantId: TENANT,
      userId: 'destinataire',
      conversationId: 'conv-1',
      permissions: new Set(PERMS),
      tools: [queryDataTool]
    };
    mockRead.mockClear();
    const own = (await replayArtifact(stored, scope)) as AnalysisTable;
    expect(own.title).toBe('Mon titre');
    expect(mockRead.mock.calls[0][3]).toMatchObject({ userId: 'destinataire' });
    const shared = (await replayArtifact(stored, scope, true)) as AnalysisTable;
    expect(shared.title).toBe('Données partagées');
    expect(shared.query).toBeUndefined();
    expect(JSON.stringify(shared)).not.toContain('Liste des noms.');
  });
});

describe('fils enregistrés', () => {
  it('migre les fils créés avant les outils de données', async () => {
    const permissions = new Set(PERMS);
    const before = ['search_properties'];
    await resolveSavedAssistantScope({ tenantId: TENANT, ownerId: 'user-1' }, permissions, [
      ...before,
      'describe_data',
      'query_data'
    ]);
    const joined = mockExecuteRaw.mock.calls[0].at(-1) as Prisma.Sql;
    expect(joined.values).toContain(assistantScope(permissions, before));
  });
});
