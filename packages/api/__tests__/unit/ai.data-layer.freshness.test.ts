/**
 * Fraîcheur des comptes propriétaires avant `query_data` : compilateur, lecteur
 * et synchronisation remplacés (le planificateur est réel dans le dernier bloc).
 */
const mockCompile = jest.fn();
const mockRead = jest.fn();
const mockAwait = jest.fn();
const mockState = jest.fn();
const mockSyncAll = jest.fn();

jest.mock('../../src/lib/ai/data-layer/query', () => ({
  compileDataQuery: (...a: unknown[]) => mockCompile(...a)
}));
jest.mock('../../src/lib/ai/assistant-sql-reader', () => ({
  readAssistantSql: (...a: unknown[]) => mockRead(...a)
}));
jest.mock('../../src/lib/ai/access-scope', () => ({
  resolveDataAccess: async () => ({ features: null, ownAssetsOnly: false, permissions: new Set() })
}));
jest.mock('../../src/lib/accounting-exports/sync-scheduler', () => {
  const actual = jest.requireActual('../../src/lib/accounting-exports/sync-scheduler');
  return {
    ...actual,
    awaitFreshSync: (tenantId: string) => mockAwait(tenantId, actual),
    getSyncState: (tenantId: string) => mockState(tenantId, actual)
  };
});
jest.mock('../../src/lib/owner-account/service', () => ({
  syncAllOwnerAccounts: (...a: unknown[]) => mockSyncAll(...a)
}));
jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import type { Prisma } from '@prisma/client';
import { resetSyncSchedulerForTests } from '../../src/lib/accounting-exports/sync-scheduler';
import type { AnalysisTable, CopilotToolContext } from '../../src/lib/ai/contracts';
import { DATA_QUERY_PROMPT } from '../../src/lib/ai/data-layer/prompt';
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';
import { OWNER_SYNC_WAIT_MS, queryDataTool } from '../../src/lib/ai/tools/query-data';
import { BadRequestError } from '../../src/middleware/error-middleware';
import { getTenantContext } from '../../src/utils/tenant-context';

const plain = dataRegistry.entities.find(entity => entity.recordPath)!;
const fresh = { ...plain, name: 'vue_comptes', freshness: 'OWNER_ACCOUNTS' };
const sqlOf = (name: string) => ({ name }) as unknown as Prisma.Sql;
const PENDING = 'la mise à jour des comptes propriétaires est encore en cours';
const FAILED = 'La synchronisation des comptes propriétaires a échoué';
const LAST = '2026-03-04T05:06:07.000Z';

function compiled(views: object[] = [plain, fresh]) {
  return {
    sql: sqlOf('sql'),
    countSql: sqlOf('count'),
    summaryColumns: [],
    columns: [{ key: 'name', label: 'Nom', type: 'string' }],
    links: [],
    rowLimit: 10,
    views,
    notices: ['Limite appliquée.']
  };
}

let controller: AbortController;
const ctx = (): CopilotToolContext => ({
  tenantId: 'tenant-a',
  userId: 'user-1',
  permissions: new Set(),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: controller.signal,
  seenLeaseIds: new Set()
});
// Une valeur « tenantId » glissée dans les arguments du modèle ne doit jamais servir.
const input = { sql: "SELECT name FROM x WHERE tenant = 'autre'", title: 'Titre', explanation: '' };

async function run() {
  const result = await queryDataTool.execute(input, ctx());
  if (result.uiEvent?.type !== 'artifact' || result.uiEvent.artifact.kind !== 'table') throw new Error('pas de table');
  return { table: result.uiEvent.artifact as AnalysisTable, model: result.modelResult };
}

/** Lance la requête et fait avancer le temps jusqu'à la borne d'attente. */
async function runPastDeadline() {
  const pending = run();
  await jest.advanceTimersByTimeAsync(OWNER_SYNC_WAIT_MS);
  return pending;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  resetSyncSchedulerForTests();
  controller = new AbortController();
  mockCompile.mockReturnValue(compiled());
  mockRead.mockResolvedValue([{ name: 'Villa' }]);
  mockAwait.mockResolvedValue({ status: 'idle', lastSyncedAt: LAST });
  mockState.mockReturnValue({ status: 'running', lastSyncedAt: LAST });
});
afterEach(() => jest.useRealTimers());

describe('query_data et comptes propriétaires', () => {
  it('synchronise une seule fois, avant toute lecture, dans le contexte de l’agence', async () => {
    let seen: unknown;
    let release!: () => void;
    mockAwait.mockImplementation(() => {
      seen = getTenantContext();
      return new Promise<void>(resolve => (release = resolve));
    });
    // Trois lectures (lignes, total, totaux) pour une seule synchronisation.
    mockCompile.mockReturnValue({ ...compiled([fresh, fresh]), summarySql: sqlOf('summary') });
    mockRead.mockResolvedValue(Array.from({ length: 11 }, () => ({ name: 'Villa' })));
    const pending = run();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(mockRead).not.toHaveBeenCalled();
    release();
    const { table, model } = await pending;
    expect(mockAwait).toHaveBeenCalledTimes(1);
    expect(mockAwait.mock.calls[0][0]).toBe('tenant-a');
    expect(seen).toEqual({ tenantId: 'tenant-a', userId: 'user-1' });
    expect(mockRead).toHaveBeenCalledTimes(3);
    expect(model).not.toHaveProperty('warning');
    expect(JSON.stringify(table.provenance?.rules)).not.toContain('comptes propriétaires');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('avertit avec la date quand la synchronisation est trop longue, sans échouer', async () => {
    let fail!: (error: Error) => void;
    mockAwait.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const { table, model } = await runPastDeadline();
    const expected = `Montants arrêtés au 2026-03-04 05:06 UTC : ${PENDING}.`;
    expect(model.warning).toBe(expected);
    expect(model.warningInstruction).toEqual(expect.stringContaining('avertissement'));
    expect(table.provenance?.rules[0]).toBe(expected);
    expect(table.rows).toHaveLength(1);
    // Rejet tardif : Jest ferait échouer la suite s'il n'était pas géré.
    fail(new Error('tardif'));
    await jest.advanceTimersByTimeAsync(0);
  });

  it('avertit sans date quand aucune synchronisation n’a réussi', async () => {
    mockAwait.mockReturnValue(new Promise(() => undefined));
    mockState.mockReturnValue({ status: 'running', lastSyncedAt: null });
    expect((await runPastDeadline()).model.warning).toBe(
      'La mise à jour des comptes propriétaires est encore en cours : les montants peuvent être incomplets.'
    );
  });

  it.each([
    [LAST, `${FAILED}. Montants arrêtés au 2026-03-04 05:06 UTC.`],
    [null, `${FAILED} : les montants peuvent être incomplets.`]
  ])('lit quand même après un échec (dernier succès : %s)', async (lastSyncedAt, expected) => {
    mockAwait.mockRejectedValue(new Error('panne'));
    mockState.mockReturnValue({ status: 'error', lastSyncedAt });
    const { table, model } = await run();
    expect(model.warning).toBe(expected);
    expect(table.provenance?.rules[0]).toBe(expected);
    expect(mockRead).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('interrompt l’attente sur abandon, sans lire, et nettoie minuteur et écouteur', async () => {
    let fail!: (error: Error) => void;
    mockAwait.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    const remove = jest.spyOn(controller.signal, 'removeEventListener');
    const pending = expect(queryDataTool.execute(input, ctx())).rejects.toMatchObject({ name: 'AbortError' });
    await jest.advanceTimersByTimeAsync(10);
    expect(mockAwait).toHaveBeenCalled();
    controller.abort();
    await pending;
    expect(mockRead).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
    expect(jest.getTimerCount()).toBe(0);
    fail(new Error('tardif'));
    await jest.advanceTimersByTimeAsync(0);
  });

  it('ne synchronise pas quand la demande est déjà abandonnée', async () => {
    controller.abort();
    await expect(queryDataTool.execute(input, ctx())).rejects.toMatchObject({ name: 'AbortError' });
    expect(mockAwait).not.toHaveBeenCalled();
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('ne fait rien pour des vues sans attribut de fraîcheur', async () => {
    mockCompile.mockReturnValue(compiled([plain]));
    await run();
    expect(mockAwait).not.toHaveBeenCalled();
  });

  it('ne déclenche rien quand le compilateur refuse', async () => {
    mockCompile.mockImplementation(() => {
      throw new BadRequestError('Vue inconnue.');
    });
    await expect(queryDataTool.execute(input, ctx())).rejects.toThrow('Vue inconnue.');
    expect(mockAwait).not.toHaveBeenCalled();
    expect(mockRead).not.toHaveBeenCalled();
  });

  it('demande au modèle de reprendre les avertissements', () => {
    expect(DATA_QUERY_PROMPT).toContain('avertissement');
  });
});

describe('avec le vrai planificateur', () => {
  beforeEach(() => {
    mockAwait.mockImplementation((tenantId, actual) => actual.awaitFreshSync(tenantId));
    mockState.mockImplementation((tenantId, actual) => actual.getSyncState(tenantId));
    mockSyncAll.mockResolvedValue(undefined);
  });

  it('synchronise un état périmé, pas un état frais', async () => {
    await run();
    await run();
    expect(mockSyncAll).toHaveBeenCalledTimes(1);
    expect(mockSyncAll).toHaveBeenCalledWith('tenant-a');
    await jest.advanceTimersByTimeAsync(61_000);
    await run();
    expect(mockSyncAll).toHaveBeenCalledTimes(2);
    expect(mockRead).toHaveBeenCalledTimes(3);
  });

  it('date l’avertissement du dernier succès après un échec', async () => {
    jest.setSystemTime(new Date(LAST));
    await run();
    await jest.advanceTimersByTimeAsync(61_000);
    mockSyncAll.mockRejectedValue(new Error('panne'));
    expect((await run()).model.warning).toBe(`${FAILED}. Montants arrêtés au 2026-03-04 05:06 UTC.`);
  });
});

describe('échec juste après un succès', () => {
  it('la lecture suivante avertit encore, avec la date du dernier succès', async () => {
    jest.setSystemTime(new Date(LAST));
    mockAwait.mockImplementation((tenantId, actual) => actual.awaitFreshSync(tenantId));
    mockState.mockImplementation((tenantId, actual) => actual.getSyncState(tenantId));
    mockSyncAll.mockResolvedValueOnce(undefined).mockRejectedValue(new Error('panne'));
    expect((await run()).model.warning).toBeUndefined();
    const { forceSync } = jest.requireMock('../../src/lib/accounting-exports/sync-scheduler');
    await expect(forceSync('tenant-a')).rejects.toMatchObject({ statusCode: 503 });
    expect((await run()).model.warning).toBe(`${FAILED}. Montants arrêtés au 2026-03-04 05:06 UTC.`);
    expect(mockSyncAll).toHaveBeenCalledTimes(2);
  });
});
