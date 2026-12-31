/**
 * Outils de listing d'entités de l'assistant (copropriétés, lots, mandats de
 * vente, chantiers) : `q` facultatif, pagination par offset, total exact.
 */
const mockPrisma = {
  syndicate: { findMany: jest.fn(), count: jest.fn() },
  syndicateLot: { findMany: jest.fn(), count: jest.fn() },
  saleMandate: { findMany: jest.fn(), count: jest.fn() },
  constructionSite: { findMany: jest.fn(), count: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { ForbiddenError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext, CopilotToolDefinition } from '../../src/lib/ai/contracts';
import {
  searchConstructionSitesTool,
  searchSaleMandatesTool,
  searchSyndicateLotsTool,
  searchSyndicatesTool
} from '../../src/lib/ai/tools/search-entities';
import { MAX_DISPLAY_ROWS, MAX_TOOL_ITEMS } from '../../src/lib/ai/tools/tool-utils';

const TENANT = 'tenant-a';
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ctx = (perms: string[]): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set<string>()
});

interface Case {
  label: string;
  tool: CopilotToolDefinition;
  permission: string;
  model: { findMany: jest.Mock; count: jest.Mock };
  row: (n: number) => Record<string, unknown>;
  hrefPrefix: string;
  title: string;
  /** Filtre structurel attendu dans where, hors `OR`. */
  structural: Record<string, unknown>;
}

const cases: Case[] = [
  {
    label: 'search_syndicates',
    tool: searchSyndicatesTool as unknown as CopilotToolDefinition,
    permission: 'SYNDIC_VIEW',
    model: mockPrisma.syndicate,
    row: n => ({ id: ID(n), name: `Résidence ${n}`, registrationNo: `R-${n}`, cadastralReference: null }),
    hrefPrefix: `/tenant/${TENANT}/syndics/`,
    title: 'Copropriétés',
    structural: { tenantId: TENANT, status: { not: 'IN_LIQUIDATION' } }
  },
  {
    label: 'search_syndicate_lots',
    tool: searchSyndicateLotsTool as unknown as CopilotToolDefinition,
    permission: 'SYNDIC_VIEW',
    model: mockPrisma.syndicateLot,
    row: n => ({ id: ID(n), lotNumber: `A${n}`, lotType: 'APARTMENT', syndicate: { id: ID(900), name: 'Résidence' } }),
    hrefPrefix: `/tenant/${TENANT}/syndics/`,
    title: 'Lots de copropriété',
    structural: { syndicate: { tenantId: TENANT, id: undefined, status: { not: 'IN_LIQUIDATION' } } }
  },
  {
    label: 'search_sale_mandates',
    tool: searchSaleMandatesTool as unknown as CopilotToolDefinition,
    permission: 'CRM_DEALS_VIEW',
    model: mockPrisma.saleMandate,
    row: n => ({
      id: ID(n),
      year: 2026,
      sequence: n,
      status: 'ACTIVE',
      property: { id: ID(800 + n), title: `Villa ${n}` }
    }),
    hrefPrefix: `/tenant/${TENANT}/sales/mandates/`,
    title: 'Mandats de vente',
    structural: { tenantId: TENANT }
  },
  {
    label: 'search_construction_sites',
    tool: searchConstructionSitesTool as unknown as CopilotToolDefinition,
    permission: 'FINANCE_ACCOUNTS_READ',
    model: mockPrisma.constructionSite,
    row: n => ({ id: ID(n), name: `Chantier ${n}`, zone: 'Cocody', status: 'IN_PROGRESS' }),
    hrefPrefix: `/tenant/${TENANT}/finance/chantiers/`,
    title: 'Chantiers',
    structural: { tenantId: TENANT }
  }
];

beforeEach(() => jest.clearAllMocks());

describe.each(cases)('$label', ({ tool, permission, model, row, hrefPrefix, title, structural }) => {
  const rows = (count: number, from = 1) => Array.from({ length: count }, (_, i) => row(from + i));
  const run = (input: unknown, perms: string[] = [permission]) =>
    tool.execute(tool.inputSchema.parse(input), ctx(perms));

  it('liste sans q : aucun OR, tenantId dans findMany et count, total exact et artefact', async () => {
    model.findMany.mockResolvedValue(rows(3));
    model.count.mockResolvedValue(25);
    const result = await run({});
    const findWhere = model.findMany.mock.calls[0][0].where;
    const countWhere = model.count.mock.calls[0][0].where;
    expect(findWhere).not.toHaveProperty('OR');
    expect(findWhere).toEqual(expect.objectContaining(structural));
    expect(countWhere).toEqual(findWhere);
    expect(JSON.stringify(findWhere)).toContain(TENANT);
    expect(JSON.stringify(countWhere)).toContain(TENANT);
    expect(model.findMany.mock.calls[0][0]).toEqual(expect.objectContaining({ skip: 0, take: MAX_DISPLAY_ROWS }));
    expect(result.modelResult).toEqual(
      expect.objectContaining({ total: 25, count: 3, offset: 0, truncated: true, nextOffset: 3 })
    );
    expect(result.uiEvent).toEqual(
      expect.objectContaining({
        type: 'artifact',
        artifact: expect.objectContaining({ kind: 'table', title, truncated: true })
      })
    );
    const items = (result.modelResult as { items: Array<{ href: string }> }).items;
    for (const item of items) expect(item.href.startsWith(hrefPrefix)).toBe(true);
    const text = JSON.stringify(result.modelResult);
    expect(text).not.toMatch(/email|phone/i);
  });

  it('dernière page : truncated faux et nextOffset nul', async () => {
    model.findMany.mockResolvedValue(rows(2, 21));
    model.count.mockResolvedValue(22);
    const result = await run({ offset: 20 });
    expect(result.modelResult).toEqual(
      expect.objectContaining({ total: 22, count: 2, offset: 20, truncated: false, nextOffset: null })
    );
  });

  it('collection vide : aucun artefact', async () => {
    model.findMany.mockResolvedValue([]);
    model.count.mockResolvedValue(0);
    const result = await run({ q: '' });
    expect(result.uiEvent).toBeUndefined();
    expect(result.modelResult).toEqual(expect.objectContaining({ total: 0, count: 0, truncated: false }));
  });

  it('avec q : OR présent, tenantId conservé dans findMany et count', async () => {
    model.findMany.mockResolvedValue(rows(1));
    model.count.mockResolvedValue(1);
    await run({ q: 'abc' });
    const findWhere = model.findMany.mock.calls[0][0].where;
    expect(findWhere.OR).toEqual(expect.any(Array));
    expect(findWhere.OR.length).toBeGreaterThan(0);
    expect(model.count.mock.calls[0][0].where).toEqual(findWhere);
    expect(JSON.stringify(findWhere)).toContain(TENANT);
  });

  it('accepte q vide dans le schéma zod', () => {
    expect(tool.inputSchema.safeParse({ q: '' }).success).toBe(true);
    expect(tool.inputSchema.safeParse({}).success).toBe(true);
    expect(tool.inputSchema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
    expect(tool.inputSchema.safeParse({ offset: -1 }).success).toBe(false);
  });

  it('schéma JSON sans minLength ni required, avec offset', () => {
    const json = JSON.stringify(tool.jsonSchema);
    expect(json).not.toContain('minLength');
    expect(tool.jsonSchema).not.toHaveProperty('required');
    expect(tool.jsonSchema).toEqual(
      expect.objectContaining({
        properties: expect.objectContaining({
          q: expect.any(Object),
          limit: expect.any(Object),
          offset: expect.any(Object)
        })
      })
    );
  });

  it('description : ne pas demander de nom pour lister', () => {
    expect(tool.description).toContain('SANS q');
    expect(tool.description).toContain('Ne demande JAMAIS de nom');
  });

  it('refuse sans permission, sans toucher à la base', async () => {
    await expect(run({}, [])).rejects.toBeInstanceOf(ForbiddenError);
    await expect(run({}, [])).rejects.toThrow("Vous n'avez pas la permission d'utiliser cet outil.");
    expect(model.findMany).not.toHaveBeenCalled();
    expect(model.count).not.toHaveBeenCalled();
  });

  it('transmet offset en skip et limit en take', async () => {
    model.findMany.mockResolvedValue(rows(5, 11));
    model.count.mockResolvedValue(30);
    const result = await run({ offset: 10, limit: 5 });
    expect(model.findMany.mock.calls[0][0]).toEqual(expect.objectContaining({ skip: 10, take: 5 }));
    expect(result.modelResult).toEqual(
      expect.objectContaining({ total: 30, count: 5, offset: 10, truncated: true, nextOffset: 15 })
    );
  });

  it('plafonne une page à MAX_DISPLAY_ROWS ; le modèle n’en lit que MAX_TOOL_ITEMS', async () => {
    expect(tool.inputSchema.safeParse({ limit: MAX_DISPLAY_ROWS + 1 }).success).toBe(false);
    model.findMany.mockResolvedValue(rows(MAX_DISPLAY_ROWS + 5));
    model.count.mockResolvedValue(500);
    const result = await tool.execute({ limit: MAX_DISPLAY_ROWS + 5 }, ctx([permission]));
    expect(model.findMany.mock.calls[0][0].take).toBe(MAX_DISPLAY_ROWS);
    expect((result.modelResult as { items: unknown[] }).items).toHaveLength(MAX_TOOL_ITEMS);
    expect(result.modelResult).toMatchObject({ displayed: MAX_DISPLAY_ROWS, nextOffset: MAX_DISPLAY_ROWS });
    expect((result.uiEvent as { artifact: { rows: unknown[] } }).artifact.rows).toHaveLength(MAX_DISPLAY_ROWS);
  });
});

describe('search_syndicate_lots : cas particuliers', () => {
  const lotCtx = () => ctx(['SYNDIC_VIEW']);
  beforeEach(() => {
    mockPrisma.syndicateLot.findMany.mockResolvedValue([]);
    mockPrisma.syndicateLot.count.mockResolvedValue(0);
  });

  it('q d’un caractère : égalité exacte du numéro de lot', async () => {
    await searchSyndicateLotsTool.execute({ q: '1' }, lotCtx());
    const { OR } = mockPrisma.syndicateLot.findMany.mock.calls[0][0].where;
    expect(OR[0]).toEqual({ lotNumber: { equals: '1', mode: 'insensitive' } });
  });

  it('q plus long : contains échappé', async () => {
    await searchSyndicateLotsTool.execute({ q: 'A_1' }, lotCtx());
    const { OR } = mockPrisma.syndicateLot.findMany.mock.calls[0][0].where;
    expect(OR[0].lotNumber.contains).not.toBe('A_1');
    expect(OR[0].lotNumber.mode).toBe('insensitive');
  });

  it('syndicateId reste filtré dans syndicate avec tenantId (findMany et count)', async () => {
    await searchSyndicateLotsTool.execute({ syndicateId: ID(7) }, lotCtx());
    const expected = { tenantId: TENANT, id: ID(7), status: { not: 'IN_LIQUIDATION' } };
    expect(mockPrisma.syndicateLot.findMany.mock.calls[0][0].where.syndicate).toEqual(expected);
    expect(mockPrisma.syndicateLot.count.mock.calls[0][0].where.syndicate).toEqual(expected);
  });
});

describe('search_sale_mandates : numéro de mandat', () => {
  it('q = MV-AAAA-NNNN ajoute le filtre année/séquence', async () => {
    mockPrisma.saleMandate.findMany.mockResolvedValue([]);
    mockPrisma.saleMandate.count.mockResolvedValue(0);
    await searchSaleMandatesTool.execute({ q: 'MV-2042-0027' }, ctx(['CRM_DEALS_VIEW']));
    const { OR } = mockPrisma.saleMandate.findMany.mock.calls[0][0].where;
    expect(OR[0]).toEqual({ year: 2042, sequence: 27 });
  });
});
