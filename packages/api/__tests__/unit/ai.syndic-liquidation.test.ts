/**
 * Une copropriété en liquidation est introuvable dans l'application : les outils
 * syndic de l'assistant l'excluent aussi. Prisma est remplacé.
 */
const mockPrisma = {
  syndicate: { findFirst: jest.fn(), findMany: jest.fn() },
  syndicateLot: { findFirst: jest.fn() },
  chargeCall: { findMany: jest.fn(), groupBy: jest.fn() },
  syndicateBudget: { findMany: jest.fn(), groupBy: jest.fn() },
  generalMeeting: { findMany: jest.fn(), count: jest.fn() },
  crmContact: { findMany: jest.fn(), count: jest.fn() },
  maintenanceTicket: { findMany: jest.fn(), count: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { NotFoundError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext } from '../../src/lib/ai/contracts';
import { listGeneralMeetingsTool } from '../../src/lib/ai/tools/list-operations';
import { listCoOwnersTool } from '../../src/lib/ai/tools/list-people';
import { maintenanceOverviewTool, syndicateMaintenanceTool } from '../../src/lib/ai/tools/maintenance-overview';
import { syndicateBudgetTool } from '../../src/lib/ai/tools/syndicate-budget';
import { syndicateChargesTool } from '../../src/lib/ai/tools/syndicate-charges';

const TENANT = 'tenant-a';
const LIQUIDATED = '33333333-3333-4333-8333-333333333333';
const LISTED = { tenantId: TENANT, status: { not: 'IN_LIQUIDATION' } };

const ctx = (): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(['SYNDIC_VIEW', 'MAINTENANCE_ADMIN']),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

beforeEach(() => {
  jest.clearAllMocks();
  // La copropriété existe, en liquidation : seule une requête qui filtre le statut ne la trouve pas.
  mockPrisma.syndicate.findFirst.mockImplementation(async ({ where }) =>
    where.status ? null : { id: LIQUIDATED, name: 'Liquidée' }
  );
  mockPrisma.syndicateLot.findFirst.mockImplementation(async ({ where }) =>
    where.syndicate.status ? null : { id: 'lot-1', syndicateId: LIQUIDATED }
  );
  mockPrisma.syndicate.findMany.mockResolvedValue([]);
  mockPrisma.chargeCall.groupBy.mockResolvedValue([{ syndicateId: 's-1', _count: { _all: 1 } }]);
  mockPrisma.chargeCall.findMany.mockResolvedValue([]);
  mockPrisma.syndicateBudget.groupBy.mockResolvedValue([]);
  // Un budget de la copropriété en liquidation : rendu seulement si le filtre manque.
  mockPrisma.syndicateBudget.findMany.mockImplementation(async ({ where }) =>
    where.syndicate.status ? [] : [{ id: 'b-1', syndicateId: LIQUIDATED, fiscalYear: 2024, _count: { lines: 0 } }]
  );
  mockPrisma.generalMeeting.findMany.mockResolvedValue([]);
  mockPrisma.generalMeeting.count.mockResolvedValue(0);
  mockPrisma.crmContact.findMany.mockResolvedValue([]);
  mockPrisma.crmContact.count.mockResolvedValue(0);
  mockPrisma.maintenanceTicket.findMany.mockResolvedValue([]);
});

describe('sans identifiant : la liquidation est exclue de chaque requête', () => {
  it('charges', async () => {
    mockPrisma.syndicate.findMany.mockResolvedValue([{ id: 's-1', name: 'Alpha' }]);
    await syndicateChargesTool.execute({}, ctx());

    for (const [args] of [...mockPrisma.chargeCall.groupBy.mock.calls, ...mockPrisma.chargeCall.findMany.mock.calls]) {
      expect(args.where.syndicate).toEqual(LISTED);
      expect(args.where.lot).toEqual({ syndicate: LISTED });
    }
    expect(mockPrisma.chargeCall.findMany).toHaveBeenCalled();
    expect(mockPrisma.syndicate.findMany.mock.calls[0][0].where).toMatchObject(LISTED);
  });

  it('budgets', async () => {
    await syndicateBudgetTool.execute({}, ctx());

    expect(mockPrisma.syndicateBudget.groupBy.mock.calls[0][0].where.syndicate).toEqual(LISTED);
    expect(mockPrisma.syndicateBudget.findMany.mock.calls[0][0].where.syndicate).toEqual(LISTED);
  });

  it('maintenance des copropriétés', async () => {
    await syndicateMaintenanceTool.execute({}, ctx());

    expect(mockPrisma.maintenanceTicket.findMany.mock.calls[0][0].where.syndicateLink).toEqual({
      is: { syndicateId: undefined, syndicate: LISTED }
    });
  });

  it('la maintenance de toute l’agence ne change pas', async () => {
    await maintenanceOverviewTool.execute({}, ctx());

    expect(mockPrisma.maintenanceTicket.findMany.mock.calls[0][0].where.syndicateLink).toBeUndefined();
  });

  it('assemblées', async () => {
    await listGeneralMeetingsTool.execute({}, ctx());

    expect(mockPrisma.generalMeeting.findMany.mock.calls[0][0].where.syndicate).toEqual(LISTED);
    expect(mockPrisma.generalMeeting.count.mock.calls[0][0].where.syndicate).toEqual(LISTED);
  });

  it('copropriétaires : les lots en liquidation ne comptent pas, le rôle de contact reste', async () => {
    await listCoOwnersTool.execute({}, ctx());

    const args = mockPrisma.crmContact.findMany.mock.calls[0][0];
    const activeLots = { isActive: true, lot: { syndicate: LISTED } };
    expect(args.where.OR[0].roles.some.role).toEqual({ in: ['COPROPRIETAIRE', 'COOWNER'] });
    expect(args.where.OR[1]).toEqual({ lotOwnerProfiles: { some: activeLots } });
    expect(args.select._count.select.lotOwnerProfiles.where).toEqual(activeLots);
  });
});

describe('identifiant d’une copropriété en liquidation : introuvable', () => {
  it.each([
    ['charges par copropriété', () => syndicateChargesTool.execute({ syndicateId: LIQUIDATED }, ctx())],
    ['charges par lot seul', () => syndicateChargesTool.execute({ lotId: LIQUIDATED }, ctx())],
    ['budgets par copropriété', () => syndicateBudgetTool.execute({ syndicateId: LIQUIDATED }, ctx())],
    ['budget désigné', () => syndicateBudgetTool.execute({ budgetId: LIQUIDATED }, ctx())],
    ['maintenance', () => syndicateMaintenanceTool.execute({ syndicateId: LIQUIDATED }, ctx())],
    ['assemblées', () => listGeneralMeetingsTool.execute({ syndicateId: LIQUIDATED }, ctx())]
  ])('%s', async (_name, run) => {
    await expect(run()).rejects.toBeInstanceOf(NotFoundError);
    expect(mockPrisma.chargeCall.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.maintenanceTicket.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.generalMeeting.findMany).not.toHaveBeenCalled();
  });
});
