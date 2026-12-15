/**
 * Spec 053, lot R2 (G.2) : verrou de ligne de `terminateLease`.
 * Deux résiliations simultanées : la seconde, relue SOUS le verrou, est refusée (409) ;
 * le verrou est pris en tête de transaction, avant toute écriture. Dépendances simulées.
 */

type Row = Record<string, any>;

const store = { leaseEvents: [] as Row[], seq: 0 };
let LEASE: Row;

const mockPrisma: Row = {
  rentalLease: {
    findFirst: jest.fn(async () => ({ ...LEASE })),
    update: jest.fn(async ({ data }: Row) => ({
      ...LEASE,
      ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined))
    })),
    count: jest.fn(async () => 0)
  },
  leaseEvent: {
    count: jest.fn(async () => 0),
    create: jest.fn(async ({ data }: Row) => {
      const row = { id: `ev-${++store.seq}`, createdAt: new Date(), ...data };
      store.leaseEvents.push(row);
      return row;
    }),
    update: jest.fn(async ({ where, data }: Row) => ({ ...store.leaseEvents.find(e => e.id === where.id), ...data })),
    findMany: jest.fn(async () => [])
  },
  rentalInstallment: {
    findUnique: jest.fn(async () => null),
    create: jest.fn(async ({ data }: Row) => data),
    findMany: jest.fn(async () => []),
    findFirst: jest.fn(async () => null),
    updateMany: jest.fn(async () => ({ count: 0 })),
    count: jest.fn(async () => 0)
  },
  user: { findMany: jest.fn(async () => []) },
  $queryRaw: jest.fn(async () => [{ id: 'lease-1' }]),
  $transaction: jest.fn(async (cb: (tx: Row) => Promise<any>) => cb(mockPrisma))
};

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/lib/lease-lifecycle/period-overlap', () => ({ assertNoLeaseOverlapTx: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
const syncLotActivationsTx = jest.fn();
jest.mock('../../src/services/lot-registry-service', () => ({
  syncLotActivationsTx: (...a: any[]) => (syncLotActivationsTx as any)(...a)
}));
jest.mock('../../src/services/rental-installment-service', () => ({
  annulerPieceTx: jest.fn(),
  compteLocataireDuBailTx: jest.fn(async () => null),
  recalculateInstallmentStatuses: jest.fn(async () => undefined)
}));
jest.mock('../../src/lib/finance/ledger', () => ({ appendThirdPartyMovementTx: jest.fn() }));
const updatePropertyStatus = jest.fn(async () => undefined);
jest.mock('../../src/services/property-status-service', () => ({
  updatePropertyStatus: (...a: any[]) => (updatePropertyStatus as any)(...a)
}));
const generateLeaseEndingDocument = jest.fn();
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: (...a: any[]) => (generateLeaseEndingDocument as any)(...a)
}));

import { terminateLease } from '../../src/lib/lease-lifecycle/service';

const NOW = new Date(Date.UTC(2026, 10, 3, 12));
const termination = {
  noticeDate: '2026-08-01',
  effectiveDate: '2026-10-31',
  initiatedBy: 'TENANT'
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW.getTime());
  store.leaseEvents = [];
  store.seq = 0;
  mockPrisma.rentalLease.count.mockResolvedValue(0);
  mockPrisma.leaseEvent.count.mockResolvedValue(0);
  mockPrisma.$queryRaw.mockResolvedValue([{ id: 'lease-1' }]);
  LEASE = {
    id: 'lease-1',
    tenant_id: 'tenant-A',
    property_id: 'prop-1',
    status: 'ACTIVE',
    closed_at: null,
    start_date: new Date(Date.UTC(2026, 0, 1, 12)),
    end_date: new Date(Date.UTC(2026, 11, 31, 12)),
    billing_frequency: 'MONTHLY',
    due_day_of_month: 5,
    currency: 'FCFA',
    rent_amount: 150000,
    service_charge_amount: 0,
    move_out_date: null
  };
});
afterEach(() => jest.restoreAllMocks());

describe('terminateLease : verrou de ligne (G.2)', () => {
  it('prend le verrou FOR UPDATE en tête de transaction, avant toute écriture', async () => {
    await terminateLease('tenant-A', 'lease-1', termination, 'user-1');
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    const sql = String(mockPrisma.$queryRaw.mock.calls[0][0].join(' '));
    expect(sql).toContain('FOR UPDATE');
    expect(sql).toContain('tenant_id');
    const lockOrder = mockPrisma.$queryRaw.mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(mockPrisma.rentalLease.update.mock.invocationCallOrder[0]);
    expect(lockOrder).toBeLessThan(mockPrisma.leaseEvent.create.mock.invocationCallOrder[0]);
    expect(mockPrisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(lockOrder);
  });

  it('bail introuvable au verrou : 404, rien écrit', async () => {
    mockPrisma.$queryRaw.mockResolvedValueOnce([]);
    await expect(terminateLease('tenant-A', 'lease-1', termination)).rejects.toMatchObject({ status: 404 });
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
    expect(store.leaseEvents).toHaveLength(0);
  });

  it('seconde résiliation : TERMINATION apparue pendant l’attente du verrou, 409 et rien écrit', async () => {
    // Contrôle d'entrée (hors verrou) : aucune résiliation ; relecture sous verrou : elle existe.
    mockPrisma.leaseEvent.count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    await expect(terminateLease('tenant-A', 'lease-1', termination)).rejects.toMatchObject({
      status: 409,
      message: 'Ce bail est déjà résilié.'
    });
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
    expect(mockPrisma.leaseEvent.create).not.toHaveBeenCalled();
  });

  it('seconde résiliation : statut ENDED apparu sous le verrou, 409 et rien écrit', async () => {
    mockPrisma.rentalLease.findFirst
      .mockResolvedValueOnce({ ...LEASE }) // assertLeaseWritable
      .mockResolvedValueOnce({ ...LEASE }) // loadLease
      .mockResolvedValueOnce({ ...LEASE, status: 'ENDED' }); // relecture sous verrou
    await expect(terminateLease('tenant-A', 'lease-1', termination)).rejects.toMatchObject({
      status: 409,
      message: 'Ce bail est déjà résilié.'
    });
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
    expect(mockPrisma.leaseEvent.create).not.toHaveBeenCalled();
  });

  it('bail annulé sous le verrou : 409 « annulé », rien écrit', async () => {
    mockPrisma.rentalLease.findFirst
      .mockResolvedValueOnce({ ...LEASE })
      .mockResolvedValueOnce({ ...LEASE })
      .mockResolvedValueOnce({ ...LEASE, status: 'CANCELED' });
    await expect(terminateLease('tenant-A', 'lease-1', termination)).rejects.toMatchObject({
      status: 409,
      message: 'Ce bail est annulé.'
    });
    expect(mockPrisma.leaseEvent.create).not.toHaveBeenCalled();
  });

  it('bail clos : refus (garde) AVANT toute écriture et avant le verrou', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValueOnce({ ...LEASE, closed_at: new Date() });
    await expect(terminateLease('tenant-A', 'lease-1', termination)).rejects.toMatchObject({
      message: 'Ce bail est clos : il est en lecture seule.'
    });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
    expect(mockPrisma.leaseEvent.create).not.toHaveBeenCalled();
  });
});
