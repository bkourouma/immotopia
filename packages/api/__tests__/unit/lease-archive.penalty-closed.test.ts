/**
 * Pénalités et bail clos (spec 053, lot 6) : l'appel manuel est refusé, la tâche
 * saute le bail clos, un bail non clos ne change pas.
 */
type Row = Record<string, any>;

const store = { installments: [] as Row[] };
let leaseRow: Row;

const mockPrisma: Row = {
  rentalInstallment: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const found = store.installments.find(i => i.id === where.id && i.tenant_id === where.tenant_id);
      return found ? { ...found, lease: leaseRow } : null;
    }),
    findMany: jest.fn(async () => []),
    update: jest.fn(async () => ({}))
  },
  rentalPenalty: {
    findFirst: jest.fn(async () => null),
    create: jest.fn(async ({ data }: Row) => ({ id: 'pen-1', ...data })),
    update: jest.fn()
  },
  $queryRaw: jest.fn(async () => []),
  $transaction: jest.fn(async (cb: (tx: Row) => Promise<any>) => cb(mockPrisma))
};

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/rental-installment-service', () => ({
  compteLocataireTx: jest.fn(async () => 'acc-1'),
  libellePeriodeEcheance: jest.fn(() => '09/2026'),
  remettrePenaliteTx: jest.fn(async () => undefined),
  updateInstallmentStatus: jest.fn(async () => undefined)
}));

import { AppError } from '../../src/middleware/error-middleware';
import { calculatePenalty, calculatePenaltiesForOverdueInstallments } from '../../src/services/rental-penalty-service';

const TENANT = 'tenant-A';
const rule = {
  grace_days: 0,
  mode: 'PERCENT_OF_BALANCE',
  rate: 2,
  fixed_amount: 0,
  cap_amount: null,
  min_balance_to_apply: null
};

function lease(overrides: Row = {}): Row {
  return {
    id: 'lease-1',
    status: 'ACTIVE',
    closed_at: null,
    primary_renter_client_id: 'client-1',
    penalty_grace_days: 0,
    penalty_mode: 'PERCENT_OF_BALANCE',
    penalty_rate: 2,
    penalty_fixed_amount: 0,
    penalty_cap_amount: null,
    ...overrides
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  const due = new Date();
  due.setDate(due.getDate() - 20);
  store.installments = [
    {
      id: 'inst-1',
      tenant_id: TENANT,
      lease_id: 'lease-1',
      due_date: due,
      period_year: 2026,
      period_month: 9,
      status: 'OVERDUE',
      amount_rent: 160000,
      amount_service: 0,
      amount_other_fees: 0,
      amount_paid: 0,
      currency: 'FCFA'
    }
  ];
  leaseRow = lease();
});

describe('bail clos', () => {
  it('appel manuel : 409 LEASE_CLOSED, aucune pénalité créée', async () => {
    leaseRow = lease({ closed_at: new Date('2026-12-01T00:00:00Z') });
    const error = await calculatePenalty(TENANT, 'inst-1', rule).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(error.message).toBe('Ce bail est clos : il est en lecture seule.');
    expect(mockPrisma.rentalPenalty.create).not.toHaveBeenCalled();
  });

  it('la tâche quotidienne saute un bail clos sans calcul ni erreur', async () => {
    const closedLease = lease({ closed_at: new Date('2026-12-01T00:00:00Z') });
    mockPrisma.rentalInstallment.findMany.mockResolvedValueOnce([{ ...store.installments[0], lease: closedLease }]);
    const results = await calculatePenaltiesForOverdueInstallments(TENANT);
    expect(results.processed).toBe(0);
    expect(results.errors).toEqual([]);
    expect(mockPrisma.rentalPenalty.create).not.toHaveBeenCalled();
    expect(mockPrisma.rentalPenalty.findFirst).not.toHaveBeenCalled();
  });

  it('la tâche interroge le bail non clos (contrôle témoin : le saut ne vient que de closed_at)', async () => {
    mockPrisma.rentalInstallment.findMany.mockResolvedValueOnce([{ ...store.installments[0], lease: lease() }]);
    await calculatePenaltiesForOverdueInstallments(TENANT);
    expect(mockPrisma.rentalPenalty.findFirst).toHaveBeenCalledTimes(1);
  });
});

describe('bail non clos', () => {
  it('le calcul manuel reste possible', async () => {
    await expect(calculatePenalty(TENANT, 'inst-1', rule)).resolves.toBeDefined();
    expect(mockPrisma.rentalPenalty.create).toHaveBeenCalledTimes(1);
  });
});
