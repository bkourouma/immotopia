/** Attente partagée de la synchronisation des comptes propriétaires : planificateur remplacé. */
const mockAwait = jest.fn();
const mockState = jest.fn();

jest.mock('../../src/lib/accounting-exports/sync-scheduler', () => ({
  awaitFreshSync: (tenantId: string) => mockAwait(tenantId),
  getSyncState: (tenantId: string) => mockState(tenantId)
}));

import type { CopilotToolContext } from '../../src/lib/ai/contracts';
import { OWNER_SYNC_WAIT_MS, refreshOwnerAccounts } from '../../src/lib/ai/owner-sync';
import { getTenantContext } from '../../src/utils/tenant-context';

const PENDING = 'encore en cours';
const FAILED = 'a échoué';
const LAST = '2026-03-04T05:06:07.000Z';

let controller: AbortController;
const ctx = (shared = true): CopilotToolContext => ({
  tenantId: 'tenant-a',
  userId: 'user-1',
  permissions: new Set(),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: controller.signal,
  seenLeaseIds: new Set(),
  ...(shared ? { ownerSyncShare: {} } : {})
});

beforeEach(() => {
  jest.useFakeTimers();
  controller = new AbortController();
  mockAwait.mockReset().mockResolvedValue({});
  mockState.mockReset().mockReturnValue({ lastSyncedAt: LAST });
});
afterEach(() => jest.useRealTimers());

/** Lance l'attente puis avance jusqu'à la borne. */
async function pastDeadline(context: CopilotToolContext) {
  const pending = refreshOwnerAccounts(context);
  await jest.advanceTimersByTimeAsync(OWNER_SYNC_WAIT_MS);
  return pending;
}

it('réussite : aucun avertissement, une seule synchronisation pour trois requêtes', async () => {
  const context = ctx();
  for (let i = 0; i < 3; i += 1) await expect(refreshOwnerAccounts(context)).resolves.toBeUndefined();
  expect(mockAwait).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

it('trop longue : une seule attente, puis le même avertissement sans nouveau délai', async () => {
  mockAwait.mockReturnValue(new Promise(() => {}));
  const context = ctx();
  const first = await pastDeadline(context);
  expect(first).toContain(PENDING);
  expect(first).toContain('2026-03-04 05:06 UTC');
  // Sans avancer les minuteurs : une nouvelle attente resterait en suspens.
  await expect(refreshOwnerAccounts(context)).resolves.toBe(first);
  await expect(refreshOwnerAccounts({ ...context })).resolves.toBe(first);
  expect(mockAwait).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

it('requêtes simultanées : une seule attente', async () => {
  mockAwait.mockReturnValue(new Promise(() => {}));
  const context = ctx();
  const all = Promise.all([1, 2, 3].map(() => refreshOwnerAccounts(context)));
  await jest.advanceTimersByTimeAsync(OWNER_SYNC_WAIT_MS);
  expect(new Set(await all).size).toBe(1);
  expect(mockAwait).toHaveBeenCalledTimes(1);
});

it.each([
  [LAST, 'Montants arrêtés au 2026-03-04 05:06 UTC'],
  [null, 'les montants peuvent être incomplets']
])('échec (dernière synchronisation : %s)', async (lastSyncedAt, expected) => {
  mockAwait.mockRejectedValue(new Error('echec simule'));
  mockState.mockReturnValue({ lastSyncedAt });
  const context = ctx();
  const warning = await refreshOwnerAccounts(context);
  expect(warning).toContain(FAILED);
  expect(warning).toContain(expected);
  await expect(refreshOwnerAccounts(context)).resolves.toBe(warning);
  expect(mockAwait).toHaveBeenCalledTimes(1);
});

it('abandon pendant l’attente : toutes les requêtes remontent la raison', async () => {
  mockAwait.mockReturnValue(new Promise(() => {}));
  const context = ctx();
  const reason = new Error('abandon');
  const first = refreshOwnerAccounts(context);
  const rejected = expect(first).rejects.toBe(reason);
  await jest.advanceTimersByTimeAsync(0);
  controller.abort(reason);
  await rejected;
  await expect(refreshOwnerAccounts(context)).rejects.toBe(reason);
  expect(mockAwait).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

it('abandon préalable : la synchronisation n’est pas lancée', async () => {
  controller.abort(new Error('abandon'));
  await expect(refreshOwnerAccounts(ctx())).rejects.toThrow('abandon');
  expect(mockAwait).not.toHaveBeenCalled();
});

it('pose le contexte de l’agence', async () => {
  let seen: unknown;
  mockAwait.mockImplementation(async () => {
    seen = getTenantContext();
    return {};
  });
  await refreshOwnerAccounts(ctx());
  expect(mockAwait).toHaveBeenCalledWith('tenant-a');
  expect(seen).toMatchObject({ tenantId: 'tenant-a', userId: 'user-1' });
});

it('hors rejeu : rien n’est partagé, un avertissement ne reste pas figé', async () => {
  mockAwait.mockReturnValueOnce(new Promise(() => {}));
  const context = ctx(false);
  await expect(pastDeadline(context)).resolves.toContain(PENDING);
  await expect(refreshOwnerAccounts(context)).resolves.toBeUndefined();
  expect(mockAwait).toHaveBeenCalledTimes(2);
});
