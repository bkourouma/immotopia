/**
 * Analyses syndic : un identifiant explicite n'est jamais exclu par une année par
 * défaut, et le modèle connaît toujours le total exact et la troncature. Prisma
 * est remplacé.
 */
const mockPrisma = {
  syndicate: { findFirst: jest.fn(), findMany: jest.fn() },
  chargeCall: { findMany: jest.fn(), groupBy: jest.fn() },
  syndicateBudget: { findMany: jest.fn(), groupBy: jest.fn() },
  incidentCostImputation: { findMany: jest.fn() },
  syndicProviderInvoice: { findMany: jest.fn() },
  maintenanceTicket: { findMany: jest.fn(), count: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import {
  COPILOT_ARTIFACT_MAX_ROWS,
  type CopilotToolContext,
  type CopilotToolOutcome
} from '../../src/lib/ai/contracts';
import { syndicateMaintenanceTool } from '../../src/lib/ai/tools/maintenance-overview';
import { syndicateBudgetTool } from '../../src/lib/ai/tools/syndicate-budget';
import { syndicateChargesTool } from '../../src/lib/ai/tools/syndicate-charges';
import { MAX_MODEL_RESULT_BYTES } from '../../src/lib/ai/tools/tool-utils';

const TENANT = 'tenant-a';
const BUDGET_ID = '11111111-1111-4111-8111-111111111111';
const SYNDICATE_ID = '22222222-2222-4222-8222-222222222222';

const ctx = (): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(['SYNDIC_VIEW', 'MAINTENANCE_ADMIN']),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

const artifactOf = (result: CopilotToolOutcome) => {
  if (result.uiEvent?.type !== 'artifact' || result.uiEvent.artifact.kind !== 'table') throw new Error('sans tableau');
  return result.uiEvent.artifact;
};

const bytes = (result: CopilotToolOutcome) => Buffer.byteLength(JSON.stringify(result.modelResult), 'utf8');

const call = (syndicateId: string, lotId: string, amount: number, currency = 'XOF') => ({
  syndicateId,
  lotId,
  lot: { lotNumber: lotId },
  amount,
  currency,
  dueDate: new Date(Date.UTC(2099, 0, 1)),
  status: 'PENDING',
  allocations: []
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.syndicate.findFirst.mockResolvedValue({ id: SYNDICATE_ID, name: 'Alpha' });
  mockPrisma.incidentCostImputation.findMany.mockResolvedValue([]);
  mockPrisma.syndicProviderInvoice.findMany.mockResolvedValue([]);
});

it('budget désigné sans année : trouvé quel que soit son exercice', async () => {
  mockPrisma.syndicateBudget.groupBy.mockResolvedValue([{ syndicateId: 's-1', _count: { _all: 1 } }]);
  mockPrisma.syndicateBudget.findMany.mockResolvedValue([
    {
      id: BUDGET_ID,
      syndicateId: 's-1',
      syndicate: { name: 'Alpha' },
      _count: { lines: 1 },
      label: 'Budget',
      fiscalYear: 2024,
      currency: 'XOF',
      status: 'APPROVED',
      lines: [{ id: 'l-1', category: 'Entretien', description: 'Pompe', amountForecast: 100, amountActual: 80 }]
    }
  ]);
  const result = await syndicateBudgetTool.execute({ budgetId: BUDGET_ID }, ctx());

  const wheres = [
    ...mockPrisma.syndicateBudget.groupBy.mock.calls,
    ...mockPrisma.syndicateBudget.findMany.mock.calls
  ].map(([args]) => args.where);
  for (const where of wheres) {
    expect(where.fiscalYear).toBeUndefined();
    expect(where.syndicate).toEqual({ tenantId: TENANT, status: { not: 'IN_LIQUIDATION' } });
  }
  const artifact = artifactOf(result);
  expect(artifact.provenance?.period).toBe('2024');
  expect(artifact.query).toEqual({ tool: 'syndicate_budget', budgetId: BUDGET_ID, fiscalYear: 2024 });
  expect(result.modelResult.fiscalYear).toBe(2024);
});

it('charges d’une copropriété : total et troncature annoncés', async () => {
  mockPrisma.chargeCall.findMany.mockResolvedValue(
    Array.from({ length: 40 }, (_, i) => call(SYNDICATE_ID, `lot-${i}`, 100))
  );
  const result = await syndicateChargesTool.execute({ syndicateId: SYNDICATE_ID }, ctx());

  expect(result.modelResult).toMatchObject({ total: 40, displayed: 40, count: 25, truncated: true });
  expect(result.modelResult.items).toHaveLength(25);
  expect(result.modelResult.note).toEqual(expect.any(String));
  expect(artifactOf(result).truncated).toBe(false);
  expect(bytes(result)).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
});

it('plus de 500 lignes : tableau coupé, totaux d’agence et résumé complets', async () => {
  mockPrisma.chargeCall.groupBy.mockResolvedValue([
    { syndicateId: 's-1', _count: { _all: 300 } },
    { syndicateId: 's-2', _count: { _all: 301 } }
  ]);
  mockPrisma.syndicate.findMany.mockResolvedValue([
    { id: 's-1', name: 'Alpha' },
    { id: 's-2', name: 'Beta' }
  ]);
  mockPrisma.chargeCall.findMany.mockResolvedValue([
    ...Array.from({ length: 300 }, (_, i) => call('s-1', `a-${i}`, 100)),
    ...Array.from({ length: 300 }, (_, i) => call('s-2', `b-${i}`, 200)),
    call('s-2', 'b-eur', 5, 'EUR')
  ]);
  const result = await syndicateChargesTool.execute({}, ctx());

  const artifact = artifactOf(result);
  expect(artifact.rows).toHaveLength(300);
  expect(artifact.truncated).toBe(true);
  expect(result.modelResult).toMatchObject({
    syndicatesTotal: 2,
    syndicatesIncluded: 2,
    total: 601,
    displayed: 300,
    truncated: true,
    summaryTotal: 3,
    agencyTotals: [
      { currency: 'EUR', called: 5 },
      { currency: 'XOF', called: 90_000 }
    ]
  });
  expect(result.modelResult.summary).toHaveLength(3);
  expect(result.modelResult.note).toContain('601');
  expect(bytes(result)).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
});

it('résumé trop gros : réduit et signalé, totaux d’agence conservés', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => `s-${i}`);
  mockPrisma.chargeCall.groupBy.mockResolvedValue(ids.map(syndicateId => ({ syndicateId, _count: { _all: 1 } })));
  mockPrisma.syndicate.findMany.mockResolvedValue(ids.map(id => ({ id, name: `Résidence ${id}` })));
  mockPrisma.chargeCall.findMany.mockResolvedValue(ids.map(id => call(id, `lot-${id}`, 10)));
  const result = await syndicateChargesTool.execute({}, ctx());

  expect(result.modelResult).toMatchObject({
    truncated: true,
    summaryTotal: 200,
    agencyTotals: [{ currency: 'XOF', called: 2000 }]
  });
  expect((result.modelResult.summary as unknown[]).length).toBeLessThan(200);
  expect(bytes(result)).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
});

it('retards coupés : total exact recompté avec le même filtre', async () => {
  mockPrisma.maintenanceTicket.findMany.mockResolvedValue(
    Array.from({ length: COPILOT_ARTIFACT_MAX_ROWS + 1 }, (_, i) => ({
      id: `t-${i}`,
      title: 'Fuite',
      status: 'DECLARED',
      priority: 'URGENT',
      declared_at: new Date('2020-01-01'),
      resolved_at: null,
      contract_due_date: new Date('2020-02-01'),
      property: { title: 'Immeuble' }
    }))
  );
  mockPrisma.maintenanceTicket.count.mockResolvedValue(812);
  const result = await syndicateMaintenanceTool.execute({ syndicateId: SYNDICATE_ID, onlyOverdue: true }, ctx());

  expect(result.modelResult).toMatchObject({ total: 812, truncated: true });
  const where = mockPrisma.maintenanceTicket.count.mock.calls[0][0].where;
  expect(where).toEqual(mockPrisma.maintenanceTicket.findMany.mock.calls[0][0].where);
  expect(where.tenant_id).toBe(TENANT);
});

it('charges d’une copropriété : totaux par devise complets même quand le tableau est coupé', async () => {
  mockPrisma.chargeCall.findMany.mockResolvedValue([
    ...Array.from({ length: 600 }, (_, i) => call(SYNDICATE_ID, `lot-${i}`, 100)),
    call(SYNDICATE_ID, 'lot-eur', 7, 'EUR')
  ]);
  const result = await syndicateChargesTool.execute({ syndicateId: SYNDICATE_ID }, ctx());

  expect(artifactOf(result).truncated).toBe(true);
  expect(result.modelResult.syndicateTotals).toEqual([
    { currency: 'EUR', called: 7, paid: 0, outstanding: 7, overdue: 0 },
    { currency: 'XOF', called: 60_000, paid: 0, outstanding: 60_000, overdue: 0 }
  ]);
  expect(bytes(result)).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
});
