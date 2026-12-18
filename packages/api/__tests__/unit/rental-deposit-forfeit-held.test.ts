/**
 * Dépôt de garantie : une retenue définitive (FORFEIT) solde d'abord la part
 * bloquée (HOLD). Sans cela, HOLD 180 000 puis FORFEIT 180 000 laissait
 * `held_amount` à 180 000 et le remboursement du reste était refusé.
 */

type Row = Record<string, any>;

const store = { deposit: null as Row | null, movements: [] as Row[], seq: 0 };

function applyUpdate(row: Row, data: Row) {
  for (const [key, value] of Object.entries(data)) {
    if (value && typeof value === 'object' && ('increment' in value || 'decrement' in value)) {
      row[key] = Number(row[key]) + Number(value.increment ?? 0) - Number(value.decrement ?? 0);
    } else {
      row[key] = value;
    }
  }
}

const mockTx: Row = {
  $queryRaw: jest.fn(async () => undefined),
  rentalSecurityDeposit: {
    findFirst: jest.fn(async () => ({ ...store.deposit })),
    update: jest.fn(async ({ data }: Row) => {
      applyUpdate(store.deposit!, data);
      return { ...store.deposit };
    })
  },
  rentalDepositMovement: {
    findMany: jest.fn(async () => []),
    findFirst: jest.fn(async ({ where }: Row) => {
      const id = where?.metadata?.equals;
      return store.movements.find(m => m.metadata?.inspectionId === id) ?? null;
    }),
    create: jest.fn(async ({ data }: Row) => {
      const created = { id: `mv-${++store.seq}`, ...data };
      store.movements.push(created);
      return created;
    })
  }
};

const mockPrisma: Row = {
  rentalSecurityDeposit: { findFirst: jest.fn(async () => ({ ...store.deposit })) },
  rentalPayment: { findFirst: jest.fn(async () => null) },
  rentalInstallment: { findFirst: jest.fn(async () => null) },
  $transaction: jest.fn(async (callback: (tx: Row) => Promise<any>) => callback(mockTx))
};

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
const mockSyncDirectDeposit = jest.fn(async (..._args: unknown[]) => 'none');
jest.mock('../../src/lib/finance/rental-direct-ledger', () => ({
  syncDirectDepositMovementEntryTx: (...a: unknown[]) => mockSyncDirectDeposit(...a),
  syncDirectRentPaymentEntryTx: jest.fn(async () => 'none')
}));
jest.mock('../../src/services/rental-installment-service', () => ({
  annulerPieceTx: jest.fn(async () => null),
  compteLocataireTx: jest.fn(async () => 'acc-locataire'),
  compteLocataireDuBailTx: jest.fn(async () => ({ accountId: 'acc-locataire' }))
}));
jest.mock('../../src/services/tenant-admin-guard', () => ({ actorMayTouchAdmin: jest.fn(async () => true) }));

import { RentalDepositMovementType as T } from '@prisma/client';
import { computeDepositBalance, createDepositMovement } from '../../src/services/rental-deposit-service';
import { BadRequestError, ConflictError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-A';

const move = (type: T, amount: number, metadata?: Record<string, string>) =>
  createDepositMovement(
    TENANT,
    'dep-1',
    type,
    amount,
    undefined,
    undefined,
    undefined,
    'u-1',
    undefined,
    undefined,
    metadata
  );

beforeEach(() => {
  store.movements = [];
  store.seq = 0;
  mockSyncDirectDeposit.mockClear();
  store.deposit = {
    id: 'dep-1',
    tenant_id: TENANT,
    lease_id: 'lease-1',
    currency: 'FCFA',
    target_amount: 400000,
    collected_amount: 400000,
    held_amount: 0,
    refunded_amount: 0,
    forfeited_amount: 0
  };
});

describe('createDepositMovement — retenue définitive et part bloquée', () => {
  it('HOLD 180 000 puis FORFEIT 180 000 libère la part bloquée : les 220 000 restants sont remboursables', async () => {
    await move(T.HOLD, 180000);
    expect(Number(store.deposit!.held_amount)).toBe(180000);

    await move(T.FORFEIT, 180000);
    expect(Number(store.deposit!.held_amount)).toBe(0);
    expect(Number(store.deposit!.forfeited_amount)).toBe(180000);
    expect(computeDepositBalance(store.deposit! as any)).toBe(220000);

    await move(T.REFUND, 220000);
    expect(computeDepositBalance(store.deposit! as any)).toBe(0);
    expect(Number(store.deposit!.held_amount)).toBe(0);
  });

  it('une retenue définitive plus petite que la part bloquée n’en consomme que son montant', async () => {
    await move(T.HOLD, 180000);
    await move(T.FORFEIT, 50000);
    expect(Number(store.deposit!.held_amount)).toBe(130000);
    expect(Number(store.deposit!.forfeited_amount)).toBe(50000);
  });

  it('une retenue définitive plus grande que la part bloquée la ramène à zéro, jamais en négatif', async () => {
    await move(T.HOLD, 100000);
    await move(T.FORFEIT, 150000);
    expect(Number(store.deposit!.held_amount)).toBe(0);
    expect(Number(store.deposit!.forfeited_amount)).toBe(150000);
  });

  it('sans part bloquée, la retenue définitive ne touche pas held_amount', async () => {
    await move(T.FORFEIT, 60000);
    expect(Number(store.deposit!.held_amount)).toBe(0);
    expect(Number(store.deposit!.forfeited_amount)).toBe(60000);
  });

  it('l’écriture comptable de la retenue définitive est postée comme avant (une fois, sur le mouvement)', async () => {
    await move(T.HOLD, 180000);
    const forfeit = await move(T.FORFEIT, 180000);
    expect(mockSyncDirectDeposit).toHaveBeenCalledTimes(1);
    expect(mockSyncDirectDeposit.mock.calls[0][2]).toBe(forfeit.id);
  });

  it('un remboursement reste refusé tant que la part bloquée n’est pas soldée', async () => {
    await move(T.HOLD, 180000);
    await expect(move(T.REFUND, 300000)).rejects.toBeInstanceOf(BadRequestError);
  });

  it('une provenance déjà imputée est refusée (409), sans second mouvement', async () => {
    const meta = { source: 'LEASE_INSPECTION', inspectionId: 'insp-1' };
    const first = await move(T.FORFEIT, 10000, meta);
    expect(first.metadata).toEqual(meta);
    await expect(move(T.FORFEIT, 10000, meta)).rejects.toBeInstanceOf(ConflictError);
    expect(store.movements).toHaveLength(1);
  });
});
