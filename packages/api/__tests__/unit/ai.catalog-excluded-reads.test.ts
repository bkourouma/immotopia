/**
 * Deux GET qui agissent (prestataire de paiement, salle vidéo) : ni proposés par
 * `list_capabilities`, ni appelables par `call_read`. Loopback simulé.
 */
jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import type { CopilotToolContext } from '../../src/lib/ai/contracts';
import {
  EXCLUDED_READS,
  findCatalogEntry,
  getCatalogEntries,
  listReadableModules,
  searchCapabilities
} from '../../src/lib/ai/gateway/catalog';
import * as loopback from '../../src/lib/ai/gateway/loopback';
import { callReadTool } from '../../src/lib/ai/tools/call-read';

const T = 'GET /api/tenants/:tenantId';
const EXCLUDED = [`${T}/subscription/checkouts/:codePaiement`, `${T}/syndics/:syndicId/assemblees/:meetingId/visio`];

const permissions = new Set(
  getCatalogEntries().flatMap(entry => [...(entry.permissions ?? []), ...(entry.anyOfPermissions ?? []).flat()])
);

const ctx: CopilotToolContext = {
  tenantId: 'tenant-a',
  userId: 'user-1',
  permissions: new Set(['PROPERTIES_VIEW']),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set(),
  loopbackHeaders: () => ({ Authorization: 'Bearer test' })
};

afterEach(() => jest.restoreAllMocks());

describe('lectures exclues de la passerelle', () => {
  it('sont exactement les deux routes décidées, présentes au catalogue, chacune avec un motif', () => {
    expect([...EXCLUDED_READS.keys()].sort()).toEqual([...EXCLUDED].sort());
    const ids = new Set(getCatalogEntries().map(entry => entry.id));
    for (const [id, motif] of EXCLUDED_READS) {
      expect(ids.has(id)).toBe(true);
      expect(motif.length).toBeGreaterThan(20);
    }
  });

  it('ne sont ni trouvées, ni listées, ni comptées dans les modules', () => {
    for (const id of EXCLUDED) expect(findCatalogEntry(id)).toBeUndefined();

    for (const query of ['paiement en ligne abonnement checkout', 'visio assemblée', 'subscription checkouts visio']) {
      const found = searchCapabilities({ query, permissions }).entries.map(entry => entry.id);
      expect(found.filter(id => EXCLUDED.includes(id))).toEqual([]);
    }

    const readable = getCatalogEntries().filter(entry => entry.method === 'GET' && !entry.sensitive);
    const counted = listReadableModules(permissions).reduce((sum, item) => sum + item.routes, 0);
    expect(counted).toBe(readable.length - EXCLUDED.length);
  });

  it.each(EXCLUDED)('call_read refuse %s sans aucun appel', async capabilityId => {
    const spy = jest.spyOn(loopback, 'loopbackGet');
    const pathParams = Object.fromEntries(
      [...capabilityId.matchAll(/:([A-Za-z0-9_]+)/g)]
        .map(match => match[1])
        .filter(name => name !== 'tenantId')
        .map(name => [name, 'abc'])
    );
    const input = callReadTool.inputSchema.parse({ capabilityId, pathParams });
    await expect(callReadTool.execute(input, ctx)).rejects.toThrow(/n'existe pas dans le catalogue/);
    expect(spy).not.toHaveBeenCalled();
  });
});
