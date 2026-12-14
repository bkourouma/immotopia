/** Listings opérations de l'assistant : fournisseurs et assemblées générales. */
const mockPrisma = {
  supplier: { findMany: jest.fn(), count: jest.fn() },
  generalMeeting: { findMany: jest.fn(), count: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { ForbiddenError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext } from '../../src/lib/ai/contracts';
import { listGeneralMeetingsTool, listSuppliersTool } from '../../src/lib/ai/tools/list-operations';

const TENANT = 'tenant-a';
const OTHER_SYNDICATE = '99999999-9999-4999-8999-999999999999';

const ctx = (perms: string[]): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});
const FIN = ctx(['FINANCE_ACCOUNTS_READ']);
const SYN = ctx(['SYNDIC_VIEW']);

const supplierRow = (n: number) => ({ id: `s${n}`, name: `Fournisseur ${n}`, kind: 'MIXED', isActive: n % 2 === 0 });
const meetingRow = (n: number) => ({
  id: `m${n}`,
  type: 'ORDINARY',
  scheduledAt: new Date('2026-03-15T10:00:00Z'),
  status: 'PLANNED',
  syndicate: { id: 'syn-1', name: 'Résidence Les Palmiers' }
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.supplier.findMany.mockResolvedValue([supplierRow(1), supplierRow(2)]);
  mockPrisma.supplier.count.mockResolvedValue(5);
  mockPrisma.generalMeeting.findMany.mockResolvedValue([meetingRow(1)]);
  mockPrisma.generalMeeting.count.mockResolvedValue(1);
});

describe('list_suppliers', () => {
  it('liste sans q : pas de OR, tenantId partout, total et page suivante, artefact table', async () => {
    const input = listSuppliersTool.inputSchema.parse({ limit: 2 });
    const out = await listSuppliersTool.execute(input, FIN);
    const findArgs = mockPrisma.supplier.findMany.mock.calls[0][0];
    expect(findArgs.where).toEqual({ tenantId: TENANT });
    expect(findArgs.where.OR).toBeUndefined();
    expect(mockPrisma.supplier.count).toHaveBeenCalledWith({ where: { tenantId: TENANT } });
    expect(findArgs.orderBy).toEqual([{ name: 'asc' }, { id: 'asc' }]);
    expect(findArgs.take).toBe(2);
    expect(out.modelResult).toMatchObject({ total: 5, count: 2, truncated: true, nextOffset: 2 });
    expect(out.uiEvent).toMatchObject({ type: 'artifact', artifact: { kind: 'table' } });
    const items = (out.modelResult as { items: Array<{ kind: string; isActive: string }> }).items;
    expect(items[0].kind).toBe('Mixte');
    expect(items[0].isActive).toBe('Non');
  });

  it('applique q, kind et activeOnly', async () => {
    const input = listSuppliersTool.inputSchema.parse({ q: ' bâti ', kind: 'SERVICES', activeOnly: true });
    await listSuppliersTool.execute(input, FIN);
    const where = mockPrisma.supplier.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: TENANT, kind: 'SERVICES', isActive: true });
    expect(where.OR).toEqual([{ name: { contains: 'bâti', mode: 'insensitive' } }]);
    expect(mockPrisma.supplier.count.mock.calls[0][0].where).toEqual(where);
  });

  it('accepte q vide sans OR', async () => {
    const input = listSuppliersTool.inputSchema.parse({ q: '' });
    await listSuppliersTool.execute(input, FIN);
    expect(mockPrisma.supplier.findMany.mock.calls[0][0].where.OR).toBeUndefined();
  });

  it('offset => skip', async () => {
    await listSuppliersTool.execute(listSuppliersTool.inputSchema.parse({ offset: 10, limit: 5 }), FIN);
    const args = mockPrisma.supplier.findMany.mock.calls[0][0];
    expect(args.skip).toBe(10);
    expect(args.take).toBe(5);
  });

  it('refuse sans permission', async () => {
    await expect(listSuppliersTool.execute(listSuppliersTool.inputSchema.parse({}), ctx([]))).rejects.toBeInstanceOf(
      ForbiddenError
    );
    expect(mockPrisma.supplier.findMany).not.toHaveBeenCalled();
  });

  it('ne lit ni ne renvoie téléphone, e-mail ou contact', async () => {
    mockPrisma.supplier.findMany.mockResolvedValue([
      { ...supplierRow(1), contactPhone: '+2250700000000', contactEmail: 'secret@example.com' }
    ]);
    const out = await listSuppliersTool.execute(listSuppliersTool.inputSchema.parse({}), FIN);
    const select = mockPrisma.supplier.findMany.mock.calls[0][0].select;
    expect(select).toEqual({ id: true, name: true, kind: true, isActive: true });
    const json = JSON.stringify(out);
    for (const leak of ['+2250700000000', 'secret@example.com', 'contactPhone', 'contactEmail', 'contactName']) {
      expect(json).not.toContain(leak);
    }
  });

  it('schéma JSON sans minLength ni required, métadonnées attendues', () => {
    const json = JSON.stringify(listSuppliersTool.jsonSchema);
    expect(json).not.toContain('minLength');
    expect(json).not.toContain('required');
    expect(listSuppliersTool.requiredPermission).toBe('FINANCE_ACCOUNTS_READ');
    expect(listSuppliersTool.feature).toBe('CORE');
    expect(listSuppliersTool.kind).toBe('read');
    expect(listSuppliersTool.description).toContain('ne demande JAMAIS de nom');
  });
});

describe('list_general_meetings', () => {
  it('liste sans q : syndicate.tenantId, pas de OR, total exact, artefact table', async () => {
    const out = await listGeneralMeetingsTool.execute(listGeneralMeetingsTool.inputSchema.parse({}), SYN);
    const args = mockPrisma.generalMeeting.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ syndicate: { tenantId: TENANT } });
    expect(args.where.OR).toBeUndefined();
    expect(mockPrisma.generalMeeting.count).toHaveBeenCalledWith({ where: args.where });
    expect(args.orderBy).toEqual([{ scheduledAt: 'desc' }, { id: 'asc' }]);
    expect(out.modelResult).toMatchObject({ total: 1, count: 1, truncated: false, nextOffset: null });
    expect(out.uiEvent).toMatchObject({ type: 'artifact', artifact: { kind: 'table' } });
    const item = (out.modelResult as { items: Array<Record<string, string>> }).items[0];
    expect(item.scheduledAt).toBe('2026-03-15');
    expect(item.type).toBe('Ordinaire');
    expect(item.status).toBe('Planifiée');
    expect(item.href).toBe('/tenant/tenant-a/syndics/syn-1/assemblees/m1');
  });

  it('applique q (copropriété et lieu) et status', async () => {
    const input = listGeneralMeetingsTool.inputSchema.parse({ q: 'palmiers', status: 'COMPLETED' });
    await listGeneralMeetingsTool.execute(input, SYN);
    const where = mockPrisma.generalMeeting.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('COMPLETED');
    expect(where.OR).toEqual([
      { syndicate: { name: { contains: 'palmiers', mode: 'insensitive' } } },
      { location: { contains: 'palmiers', mode: 'insensitive' } }
    ]);
    expect(mockPrisma.generalMeeting.count.mock.calls[0][0].where).toEqual(where);
  });

  it('accepte q vide', async () => {
    await listGeneralMeetingsTool.execute(listGeneralMeetingsTool.inputSchema.parse({ q: '' }), SYN);
    expect(mockPrisma.generalMeeting.findMany.mock.calls[0][0].where.OR).toBeUndefined();
  });

  it('offset => skip', async () => {
    await listGeneralMeetingsTool.execute(listGeneralMeetingsTool.inputSchema.parse({ offset: 20 }), SYN);
    expect(mockPrisma.generalMeeting.findMany.mock.calls[0][0].skip).toBe(20);
  });

  it('refuse sans permission', async () => {
    await expect(
      listGeneralMeetingsTool.execute(listGeneralMeetingsTool.inputSchema.parse({}), ctx(['FINANCE_ACCOUNTS_READ']))
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockPrisma.generalMeeting.findMany).not.toHaveBeenCalled();
  });

  it('syndicateId d’une autre agence : le where impose syndicate.tenantId, résultat vide', async () => {
    mockPrisma.generalMeeting.findMany.mockResolvedValue([]);
    mockPrisma.generalMeeting.count.mockResolvedValue(0);
    const input = listGeneralMeetingsTool.inputSchema.parse({ syndicateId: OTHER_SYNDICATE });
    const out = await listGeneralMeetingsTool.execute(input, SYN);
    const where = mockPrisma.generalMeeting.findMany.mock.calls[0][0].where;
    expect(where.syndicate).toEqual({ tenantId: TENANT, id: OTHER_SYNDICATE });
    expect(mockPrisma.generalMeeting.count.mock.calls[0][0].where).toEqual(where);
    expect(out.modelResult).toMatchObject({ total: 0, count: 0, items: [] });
    expect(out.uiEvent).toBeUndefined();
  });

  it('rejette un syndicateId invalide', () => {
    expect(listGeneralMeetingsTool.inputSchema.safeParse({ syndicateId: 'pas-un-uuid' }).success).toBe(false);
  });

  it('schéma JSON sans minLength ni required, métadonnées attendues', () => {
    const json = JSON.stringify(listGeneralMeetingsTool.jsonSchema);
    expect(json).not.toContain('minLength');
    expect(json).not.toContain('required');
    expect(listGeneralMeetingsTool.requiredPermission).toBe('SYNDIC_VIEW');
    expect(listGeneralMeetingsTool.feature).toBe('SYNDIC');
    expect(listGeneralMeetingsTool.kind).toBe('read');
    expect(listGeneralMeetingsTool.description).toContain('ne demande JAMAIS de nom');
  });
});
