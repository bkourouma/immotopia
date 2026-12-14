/**
 * Dépôt de garantie : l'ajustement (ADJUSTMENT) augmente le détenu sans
 * paiement. Il est réservé à un administrateur actif (ou au super-admin), exige
 * une note d'au moins 10 caractères et ne dépasse jamais le montant prévu.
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
    create: jest.fn(async ({ data }: Row) => {
      const created = { id: `mv-${++store.seq}`, ...data };
      store.movements.push(created);
      return created;
    })
  }
};

// Rôles, adhésions et comptes pour exercer le VRAI garde actorMayTouchAdmin (suite « VRAI garde » en fin de fichier).
const guardData = {
  users: [] as Row[],
  userRoles: [] as Row[]
};

const mockPrisma: Row = {
  user: {
    findUnique: jest.fn(async ({ where }: Row) => guardData.users.find(u => u.id === where.id) ?? null)
  },
  userRole: {
    // Interprète le filtre du garde : rôle, agence, compte actif et adhésion ACTIVE dans l'agence.
    count: jest.fn(async ({ where }: Row) => {
      return guardData.userRoles.filter(ur => {
        const user = guardData.users.find(u => u.id === ur.userId);
        if (ur.userId !== where.userId || ur.tenantId !== where.tenantId) return false;
        if (where.role && ur.roleKey !== where.role.key) return false;
        if (where.user?.isActive !== undefined && user?.isActive !== where.user.isActive) return false;
        const some = where.user?.memberships?.some;
        if (
          some &&
          !(user?.memberships ?? []).some((m: Row) => m.tenantId === some.tenantId && m.status === some.status)
        ) {
          return false;
        }
        return true;
      }).length;
    })
  },
  rentalSecurityDeposit: { findFirst: jest.fn(async () => ({ ...store.deposit })) },
  rentalPayment: { findFirst: jest.fn(async () => ({ id: 'pay-1' })) },
  rentalInstallment: { findFirst: jest.fn(async () => null) },
  $transaction: jest.fn(async (callback: (tx: Row) => Promise<any>) => callback(mockTx))
};

// Garde « bail clos » (spec 053) : hors sujet ici, le test ne mocke pas rentalLease.
jest.mock('../../src/lib/lease-endings/lease-guards', () => ({
  assertLeaseWritable: jest.fn().mockResolvedValue(undefined)
}));
jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/lib/finance/rental-direct-ledger', () => ({
  syncDirectDepositMovementEntryTx: jest.fn(async () => 'none'),
  syncDirectRentPaymentEntryTx: jest.fn(async () => 'none')
}));
jest.mock('../../src/services/rental-installment-service', () => ({
  annulerPieceTx: jest.fn(async () => null),
  compteLocataireTx: jest.fn(async () => 'acc-locataire'),
  compteLocataireDuBailTx: jest.fn(async () => ({ accountId: 'acc-locataire' }))
}));
const mockMayTouchAdmin = jest.fn();
const actualGuard = jest.requireActual('../../src/services/tenant-admin-guard');
jest.mock('../../src/services/tenant-admin-guard', () => ({
  actorMayTouchAdmin: (...args: unknown[]) => mockMayTouchAdmin(...args)
}));

import { RentalDepositMovementType as T } from '@prisma/client';
import { createDepositMovement } from '../../src/services/rental-deposit-service';
import { BadRequestError, ForbiddenError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-A';
const NOTE = 'Correction de saisie validée par la direction';

beforeEach(() => {
  store.movements = [];
  store.seq = 0;
  mockMayTouchAdmin.mockReset();
  mockMayTouchAdmin.mockResolvedValue(true);
  store.deposit = {
    id: 'dep-1',
    tenant_id: TENANT,
    lease_id: 'lease-1',
    currency: 'FCFA',
    target_amount: 500000,
    collected_amount: 0,
    held_amount: 0,
    refunded_amount: 0,
    forfeited_amount: 0
  };
});

describe('createDepositMovement — ajustement', () => {
  it('un acteur qui n’est pas administrateur est refusé (403), rien n’est écrit', async () => {
    mockMayTouchAdmin.mockResolvedValue(false);
    await expect(
      createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 1000, undefined, undefined, NOTE, 'u-1')
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(store.movements).toHaveLength(0);
    expect(mockMayTouchAdmin).toHaveBeenCalledWith('u-1', TENANT);
  });

  it('un acteur absent est refusé (403)', async () => {
    mockMayTouchAdmin.mockResolvedValue(false);
    await expect(
      createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 1000, undefined, undefined, NOTE)
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it.each([[undefined], [''], ['   '], ['court'], ['  neuf car  ']])('une note %p est refusée (400)', async note => {
    await expect(
      createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 1000, undefined, undefined, note as any, 'u-1')
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(store.movements).toHaveLength(0);
  });

  it('un ajustement au-delà du montant prévu est refusé (400) avec le maximum ajustable', async () => {
    store.deposit!.collected_amount = 400000;
    const promise = createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 100001, undefined, undefined, NOTE, 'u-1');
    await expect(promise).rejects.toBeInstanceOf(BadRequestError);
    await expect(promise).rejects.toThrow('100000');
    expect(store.movements).toHaveLength(0);
    expect(Number(store.deposit!.collected_amount)).toBe(400000);
  });

  it('ajustement de 1 000 000 puis remboursement sur un dépôt à zéro : refusé dès l’ajustement', async () => {
    await expect(
      createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 1000000, undefined, undefined, NOTE, 'u-1')
    ).rejects.toBeInstanceOf(BadRequestError);
    await expect(
      createDepositMovement(TENANT, 'dep-1', T.REFUND, 1000000, undefined, undefined, undefined, 'u-1')
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(store.movements).toHaveLength(0);
  });

  it('un ajustement valide d’un administrateur dans le plafond réussit', async () => {
    store.deposit!.collected_amount = 400000;
    const movement = await createDepositMovement(
      TENANT,
      'dep-1',
      T.ADJUSTMENT,
      100000,
      undefined,
      undefined,
      NOTE,
      'u-1'
    );
    expect(movement.type).toBe('ADJUSTMENT');
    expect(Number(store.deposit!.collected_amount)).toBe(500000);
    expect(store.movements).toHaveLength(1);
  });

  it('le super-admin (accepté par le garde) peut ajuster', async () => {
    mockMayTouchAdmin.mockResolvedValue(true);
    await createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 500000, undefined, undefined, NOTE, 'super-1');
    expect(Number(store.deposit!.collected_amount)).toBe(500000);
  });

  it('les autres types ne passent pas par le contrôle de rôle', async () => {
    mockMayTouchAdmin.mockResolvedValue(false);
    store.deposit!.collected_amount = 500000;
    await createDepositMovement(TENANT, 'dep-1', T.HOLD, 1000, undefined, undefined, undefined, 'u-1');
    expect(mockMayTouchAdmin).not.toHaveBeenCalled();
    expect(store.movements).toHaveLength(1);
  });
});

describe('createDepositMovement — ajustement avec le VRAI garde de rôle (base simulée)', () => {
  const ADMIN = 'TENANT_ADMIN';
  const member = (id: string, isActive: boolean, status: string, tenantId = TENANT) => ({
    id,
    isActive,
    globalRole: null,
    memberships: [{ tenantId, status }]
  });

  beforeEach(() => {
    mockMayTouchAdmin.mockImplementation((...args: unknown[]) => actualGuard.actorMayTouchAdmin(...args));
    guardData.users = [
      member('manager', true, 'ACTIVE'),
      member('admin-ok', true, 'ACTIVE'),
      member('admin-suspended', true, 'SUSPENDED'),
      member('admin-disabled', false, 'ACTIVE'),
      member('admin-other-tenant', true, 'ACTIVE', 'tenant-B'),
      { id: 'super-1', isActive: true, globalRole: 'SUPER_ADMIN', memberships: [] }
    ];
    guardData.userRoles = [
      { userId: 'manager', tenantId: TENANT, roleKey: 'TENANT_MANAGER' },
      { userId: 'admin-ok', tenantId: TENANT, roleKey: ADMIN },
      { userId: 'admin-suspended', tenantId: TENANT, roleKey: ADMIN },
      { userId: 'admin-disabled', tenantId: TENANT, roleKey: ADMIN },
      { userId: 'admin-other-tenant', tenantId: 'tenant-B', roleKey: ADMIN }
    ];
  });

  const adjust = (actor: string | undefined) =>
    createDepositMovement(TENANT, 'dep-1', T.ADJUSTMENT, 1000, undefined, undefined, NOTE, actor);

  it.each([
    ['acteur absent', undefined],
    ['membre non administrateur', 'manager'],
    ['administrateur dont l’adhésion n’est pas ACTIVE', 'admin-suspended'],
    ['administrateur dont le compte est désactivé', 'admin-disabled'],
    ['administrateur d’une autre agence', 'admin-other-tenant']
  ])('%s : refusé (403), rien n’est écrit', async (_label, actor) => {
    await expect(adjust(actor)).rejects.toBeInstanceOf(ForbiddenError);
    expect(store.movements).toHaveLength(0);
  });

  it('administrateur actif : accepté', async () => {
    await adjust('admin-ok');
    expect(store.movements).toHaveLength(1);
    expect(Number(store.deposit!.collected_amount)).toBe(1000);
  });

  it('super-admin : accepté', async () => {
    await adjust('super-1');
    expect(store.movements).toHaveLength(1);
  });
});
