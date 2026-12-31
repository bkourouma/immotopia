/**
 * Assistant « répondre d'abord » : les analyses syndic et les listes de
 * documents répondent sans copropriété, année, bail ni bien, toujours bornées à
 * l'agence. Prisma est remplacé.
 */
const mockPrisma = {
  syndicate: { findFirst: jest.fn(), findMany: jest.fn() },
  syndicateLot: { findFirst: jest.fn() },
  chargeCall: { findMany: jest.fn(), groupBy: jest.fn() },
  syndicateBudget: { findMany: jest.fn(), groupBy: jest.fn() },
  incidentCostImputation: { findMany: jest.fn() },
  syndicProviderInvoice: { findMany: jest.fn() },
  maintenanceTicket: { findMany: jest.fn() },
  maintenanceVendor: { findFirst: jest.fn() },
  rentalLease: { findFirst: jest.fn() },
  rentalDocument: { findMany: jest.fn(), count: jest.fn() },
  propertyDocument: { findMany: jest.fn(), count: jest.fn() },
  property: { findFirst: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/rental-document-service', () => ({ listDocuments: jest.fn() }));
jest.mock('../../src/services/property-document-service', () => ({ getDocuments: jest.fn() }));

import { NotFoundError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext, CopilotToolOutcome } from '../../src/lib/ai/contracts';
import { listLeaseDocumentsTool } from '../../src/lib/ai/tools/list-lease-documents';
import { listPropertyDocumentsTool } from '../../src/lib/ai/tools/list-property-documents';
import { syndicateMaintenanceTool } from '../../src/lib/ai/tools/maintenance-overview';
import { syndicateBudgetTool } from '../../src/lib/ai/tools/syndicate-budget';
import { syndicateChargesTool } from '../../src/lib/ai/tools/syndicate-charges';
import { MAX_MODEL_RESULT_BYTES } from '../../src/lib/ai/tools/tool-utils';

const TENANT = 'tenant-a';
const FOREIGN_ID = '99999999-9999-4999-8999-999999999999';
const PERMS = ['SYNDIC_VIEW', 'MAINTENANCE_ADMIN', 'RENTAL_DOCUMENTS_VIEW', 'PROPERTIES_VIEW'];

const ctx = (): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(PERMS),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

const artifactOf = (result: CopilotToolOutcome) => {
  if (result.uiEvent?.type !== 'artifact' || result.uiEvent.artifact.kind !== 'table') throw new Error('sans tableau');
  return result.uiEvent.artifact;
};

const year = new Date().getUTCFullYear();

const call = (syndicateId: string, lotId: string, amount: number, currency = 'XOF') => ({
  syndicateId,
  lotId,
  lot: { lotNumber: 'lot 1' },
  amount,
  currency,
  dueDate: new Date(Date.UTC(year, 0, 1)),
  status: 'PENDING',
  allocations: []
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.syndicate.findMany.mockResolvedValue([
    { id: 's-1', name: 'Alpha' },
    { id: 's-2', name: 'Beta' }
  ]);
  mockPrisma.incidentCostImputation.findMany.mockResolvedValue([]);
  mockPrisma.syndicProviderInvoice.findMany.mockResolvedValue([]);
});

describe('syndicate_charges sans copropriété ni année', () => {
  it('borne à l’agence, prend l’année en cours, ventile et sépare les devises', async () => {
    mockPrisma.chargeCall.groupBy.mockResolvedValue([
      { syndicateId: 's-1', _count: { _all: 2 } },
      { syndicateId: 's-2', _count: { _all: 1 } }
    ]);
    mockPrisma.chargeCall.findMany.mockResolvedValue([
      call('s-1', 'l-1', 100),
      call('s-1', 'l-1', 50, 'EUR'),
      call('s-2', 'l-2', 200)
    ]);
    const result = await syndicateChargesTool.execute({}, ctx());

    const where = mockPrisma.chargeCall.groupBy.mock.calls[0][0].where;
    expect(where.syndicate).toEqual({ tenantId: TENANT, status: { not: 'IN_LIQUIDATION' } });
    expect(where.dueDate).toEqual({ gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) });
    expect(mockPrisma.syndicate.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);

    const artifact = artifactOf(result);
    expect(artifact.columns[0].key).toBe('syndicate');
    expect(artifact.rows.map(row => [row.lot, row.currency, row.called])).toEqual([
      ['Alpha — lot 1', 'EUR', 50],
      ['Beta — lot 1', 'XOF', 200],
      ['Alpha — lot 1', 'XOF', 100]
    ]);
    expect(artifact.truncated).toBe(false);
    expect(artifact.provenance?.period).toBe(String(year));
    expect(artifact.provenance?.href).toBe(`/tenant/${TENANT}/syndics`);
    expect(result.modelResult).toMatchObject({ syndicatesTotal: 2, syndicatesIncluded: 2 });

    const { tool, ...query } = artifact.query as { tool: string; year: number };
    expect(tool).toBe('syndicate_charges');
    expect(query.year).toBe(year);
    expect(syndicateChargesTool.inputSchema.parse(query)).toEqual(query);
  });

  it('n’inclut que des copropriétés entières et le signale', async () => {
    mockPrisma.chargeCall.groupBy.mockResolvedValue([
      { syndicateId: 's-1', _count: { _all: 15_000 } },
      { syndicateId: 's-2', _count: { _all: 15_000 } }
    ]);
    mockPrisma.chargeCall.findMany.mockResolvedValue([call('s-1', 'l-1', 100)]);
    const result = await syndicateChargesTool.execute({}, ctx());

    expect(mockPrisma.chargeCall.findMany.mock.calls[0][0].where.syndicateId).toEqual({ in: ['s-1'] });
    expect(artifactOf(result).truncated).toBe(true);
    expect(result.modelResult).toMatchObject({ syndicatesTotal: 2, syndicatesIncluded: 1, truncated: true });
    expect(result.modelResult.note).toEqual(expect.any(String));
  });

  it('avec le mois sans année, prend l’année du mois', async () => {
    mockPrisma.chargeCall.groupBy.mockResolvedValue([]);
    const result = await syndicateChargesTool.execute({ month: '2024-03' }, ctx());
    expect(artifactOf(result).query).toMatchObject({ year: 2024, month: '2024-03' });
    expect(mockPrisma.chargeCall.findMany).not.toHaveBeenCalled();
  });

  it('refuse la copropriété ou le lot d’une autre agence', async () => {
    mockPrisma.syndicate.findFirst.mockResolvedValue(null);
    mockPrisma.syndicateLot.findFirst.mockResolvedValue(null);
    await expect(syndicateChargesTool.execute({ syndicateId: FOREIGN_ID }, ctx())).rejects.toBeInstanceOf(
      NotFoundError
    );
    await expect(syndicateChargesTool.execute({ lotId: FOREIGN_ID }, ctx())).rejects.toBeInstanceOf(NotFoundError);
    expect(mockPrisma.chargeCall.findMany).not.toHaveBeenCalled();
  });
});

describe('syndicate_budget sans copropriété ni exercice', () => {
  const budget = (syndicateId: string, name: string, lines = 1) => ({
    id: `b-${syndicateId}`,
    syndicateId,
    syndicate: { name },
    _count: { lines },
    label: 'Budget',
    fiscalYear: year,
    currency: 'XOF',
    status: 'APPROVED',
    lines: [
      { id: `line-${syndicateId}`, category: 'Entretien', description: 'Pompe', amountForecast: 100, amountActual: 80 }
    ]
  });

  it('borne à l’agence, prend l’exercice en cours et ventile par copropriété', async () => {
    const budgets = [budget('s-1', 'Alpha'), budget('s-2', 'Beta')];
    mockPrisma.syndicateBudget.groupBy.mockResolvedValue([
      { syndicateId: 's-1', _count: { _all: 1 } },
      { syndicateId: 's-2', _count: { _all: 1 } }
    ]);
    mockPrisma.syndicateBudget.findMany.mockResolvedValue(budgets);
    const result = await syndicateBudgetTool.execute({}, ctx());

    for (const [args] of mockPrisma.syndicateBudget.findMany.mock.calls) {
      expect(args.where).toMatchObject({ syndicate: { tenantId: TENANT }, fiscalYear: year });
    }
    const artifact = artifactOf(result);
    expect(artifact.rows.map(row => row.budget)).toEqual(['Alpha — Budget', 'Beta — Budget']);
    expect(artifact.truncated).toBe(false);
    expect(result.modelResult.summary).toHaveLength(2);
    expect(artifact.query).toEqual({ tool: 'syndicate_budget', fiscalYear: year });
    expect(syndicateBudgetTool.inputSchema.parse({ fiscalYear: year })).toEqual({ fiscalYear: year });
  });

  it('garde des budgets entiers et signale le reste', async () => {
    mockPrisma.syndicateBudget.groupBy.mockResolvedValue([
      { syndicateId: 's-1', _count: { _all: 1 } },
      { syndicateId: 's-2', _count: { _all: 1 } }
    ]);
    mockPrisma.syndicateBudget.findMany
      .mockResolvedValueOnce([budget('s-1', 'Alpha', 400), budget('s-2', 'Beta', 400)])
      .mockResolvedValueOnce([budget('s-1', 'Alpha')]);
    const result = await syndicateBudgetTool.execute({}, ctx());

    expect(mockPrisma.syndicateBudget.findMany.mock.calls[1][0].where.id).toEqual({ in: ['b-s-1'] });
    expect(artifactOf(result).truncated).toBe(true);
    expect(result.modelResult.truncated).toBe(true);
  });
});

describe('syndicate_maintenance sans copropriété', () => {
  const ticket = (syndicateId: string, name: string) => ({
    id: `t-${syndicateId}`,
    title: 'Fuite',
    status: 'DECLARED',
    priority: 'URGENT',
    declared_at: new Date(),
    resolved_at: null,
    contract_due_date: null,
    property: { title: 'Immeuble' },
    syndicateLink: { syndicateId, syndicate: { name } }
  });

  it('prend les tickets liés à toute copropriété de l’agence, ventilés', async () => {
    mockPrisma.maintenanceTicket.findMany.mockResolvedValue([ticket('s-1', 'Alpha'), ticket('s-2', 'Beta')]);
    const result = await syndicateMaintenanceTool.execute({}, ctx());

    expect(mockPrisma.maintenanceTicket.findMany.mock.calls[0][0].where).toMatchObject({
      tenant_id: TENANT,
      syndicateLink: { is: { syndicate: { tenantId: TENANT } } }
    });
    const artifact = artifactOf(result);
    expect(artifact.rows.map(row => row.syndicate)).toEqual(['Alpha', 'Beta']);
    expect(artifact.query).toEqual({ tool: 'syndicate_maintenance' });
    expect(result.modelResult).toMatchObject({ total: 2, syndicatesTotal: 2 });
  });

  it('exige SYNDIC_VIEW et refuse une copropriété d’une autre agence', async () => {
    const limited: CopilotToolContext = { ...ctx(), permissions: new Set(['MAINTENANCE_ADMIN']) };
    await expect(syndicateMaintenanceTool.execute({}, limited)).rejects.toMatchObject({ statusCode: 403 });
    mockPrisma.syndicate.findFirst.mockResolvedValue(null);
    await expect(syndicateMaintenanceTool.execute({ syndicateId: FOREIGN_ID }, ctx())).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(mockPrisma.maintenanceTicket.findMany).not.toHaveBeenCalled();
  });
});

describe('documents sans bail ni bien', () => {
  it('liste les documents de location de l’agence : tableau, total, échantillon et baux vus', async () => {
    mockPrisma.rentalDocument.findMany.mockResolvedValue(
      Array.from({ length: 12 }, (_, i) => ({
        id: `d-${i}`,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        document_number: `N-${i}`,
        title: null,
        issued_at: null,
        created_at: new Date('2026-01-01T00:00:00Z'),
        lease: { id: `lease-${i}`, lease_number: `L-${i}`, tenant_id: TENANT }
      }))
    );
    mockPrisma.rentalDocument.count.mockResolvedValue(150);
    const context = ctx();
    const result = await listLeaseDocumentsTool.execute({}, context);

    const args = mockPrisma.rentalDocument.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ tenant_id: TENANT, type: undefined });
    expect(JSON.stringify(args.select)).not.toMatch(/file|createdBy|payment|email/);
    const artifact = artifactOf(result);
    expect(artifact.page).toEqual({ total: 150, offset: 0 });
    expect(artifact.truncated).toBe(true);
    expect(artifact.rows[0].href).toBe(`/tenant/${TENANT}/rental/leases/lease-0`);
    expect(result.modelResult).toMatchObject({ total: 150, truncated: true, nextOffset: 12, count: 10 });
    expect(context.seenLeaseIds.size).toBe(10);
    expect(Buffer.byteLength(JSON.stringify(result.modelResult))).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
  });

  it('liste les pièces de tous les biens de l’agence sans chemin de fichier', async () => {
    mockPrisma.propertyDocument.findMany.mockResolvedValue([
      {
        documentType: 'TITLE_DEED',
        fileName: 'titre.pdf',
        expirationDate: null,
        createdAt: new Date('2026-01-02T00:00:00Z'),
        property: { id: 'p-1', title: 'Villa' }
      }
    ]);
    mockPrisma.propertyDocument.count.mockResolvedValue(1);
    const result = await listPropertyDocumentsTool.execute({ includeExpired: false }, ctx());

    const args = mockPrisma.propertyDocument.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ tenantId: TENANT, property: { tenantId: TENANT } });
    expect(args.where.OR).toHaveLength(2);
    expect(JSON.stringify(args.select)).not.toMatch(/filePath|fileUrl/);
    expect(artifactOf(result).page).toEqual({ total: 1, offset: 0 });
    expect(result.modelResult).toMatchObject({ total: 1, truncated: false, nextOffset: null });
  });

  it('refuse le bail ou le bien d’une autre agence', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue(null);
    mockPrisma.property.findFirst.mockResolvedValue(null);
    await expect(listLeaseDocumentsTool.execute({ leaseId: FOREIGN_ID }, ctx())).rejects.toBeInstanceOf(NotFoundError);
    await expect(listPropertyDocumentsTool.execute({ propertyId: FOREIGN_ID }, ctx())).rejects.toBeInstanceOf(
      NotFoundError
    );
  });
});
