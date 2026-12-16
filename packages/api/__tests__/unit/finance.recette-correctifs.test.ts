/**
 * Correctifs de relecture du lot finance (recettes F1/F2) : ouverture et
 * clôture de caisse concurrentes, chantier clos, compte de trésorerie par
 * défaut, bornes de dates et de montants, reversement sans solde.
 */
const prismaMock: any = {
  $transaction: jest.fn(async (fn: any) => fn(prismaMock)),
  $executeRaw: jest.fn(async () => 1),
  cashSession: { findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  rentalPayment: { findMany: jest.fn(async () => []) },
  ownerPayout: { findMany: jest.fn(async () => []) },
  cashVoucher: { findMany: jest.fn(async () => []) },
  voidDocument: { findMany: jest.fn(async () => []) },
  treasuryAccount: {
    findFirst: jest.fn(),
    count: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  },
  journalEntryLine: { groupBy: jest.fn(async () => []) }
};

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/lib/treasury/accounts', () => ({
  ensureDefaultTreasuryAccountTx: jest.fn(async () => ({ treasuryAccountId: 'treasury-default' })),
  ensureChartAccountTx: jest.fn(),
  journalForKind: jest.fn()
}));
jest.mock('../../src/lib/settings/finance-settings', () => ({
  DEFAULT_CASH_SHORTAGE_ACCOUNT: '658',
  DEFAULT_CASH_SURPLUS_ACCOUNT: '758',
  DEFAULT_WITHHOLDING_ACCOUNT: '4478',
  getAgencyFinanceSettings: jest.fn().mockResolvedValue({})
}));
jest.mock('../../src/services/permission-service', () => ({ hasPermission: jest.fn() }));

import { ConflictError } from '../../src/middleware/error-middleware';
import { openSession, closeSession } from '../../src/lib/cash-sessions/service';
import { patchAccount, createTransfer } from '../../src/lib/treasury/service';
import { recordSiteProgressTx } from '../../src/lib/finance/site-progress';
import { updateSiteLotTx, deleteSiteLotTx, setLotAllocationMethodTx } from '../../src/lib/finance/site-closing';
import { parsePeriod } from '../../src/lib/accounting-exports/service';
import { createSupplierPaymentSchema, MAX_MONEY_AMOUNT } from '../../src/lib/finance/schemas-suppliers';

const TENANT = 'tenant-1';
const USER = 'user-1';
const CLOSED_AT = new Date('2026-07-01T00:00:00.000Z');

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.$transaction.mockImplementation(async (fn: any) => fn(prismaMock));
});

describe('openSession : verrou et refus concurrent', () => {
  it("pose le verrou d'agence AVANT de lire la caisse déjà ouverte, puis renvoie 409", async () => {
    const order: string[] = [];
    prismaMock.$executeRaw.mockImplementationOnce(async () => {
      order.push('verrou');
      return 1;
    });
    prismaMock.cashSession.findFirst.mockImplementationOnce(async () => {
      order.push('lecture');
      return { id: 'deja-ouverte' };
    });
    await expect(openSession(TENANT, USER, { openingFloat: 0 })).rejects.toMatchObject({ status: 409 });
    expect(order).toEqual(['verrou', 'lecture']);
    expect(prismaMock.cashSession.create).not.toHaveBeenCalled();
  });
});

describe('closeSession : revendication atomique', () => {
  it('renvoie 409 quand une clôture concurrente a déjà gagné (updateMany count = 0)', async () => {
    prismaMock.cashSession.findFirst.mockResolvedValue({
      id: 's1',
      tenantId: TENANT,
      cashierUserId: USER,
      status: 'OPEN',
      treasuryAccountId: null,
      openingFloat: 0,
      openedAt: new Date('2026-07-01T08:00:00.000Z')
    });
    prismaMock.cashSession.updateMany.mockResolvedValue({ count: 0 });
    await expect(closeSession(TENANT, USER, 's1', { countedAmount: 0 })).rejects.toMatchObject({
      status: 409,
      message: expect.stringContaining('déjà clôturée')
    });
    expect(prismaMock.cashSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 's1', tenantId: TENANT, status: 'OPEN' }) })
    );
  });
});

describe('chantier clos : critère unique closedAt', () => {
  const txWithSite = (site: any) => ({
    constructionSite: { findFirst: jest.fn(async () => site) },
    siteProgressEntry: { create: jest.fn(async () => ({ id: 'e1' })) },
    siteLot: {
      findFirst: jest.fn(async () => ({ id: 'lot-1', siteId: 'site-1', name: 'Lot', propertyId: null })),
      findMany: jest.fn(async () => []),
      update: jest.fn(),
      deleteMany: jest.fn()
    }
  });

  it("recordSiteProgressTx refuse (409) un chantier dont closedAt est renseigné, même avec un statut d'exploitation", async () => {
    const tx: any = txWithSite({ id: 'site-1', status: 'IN_PROGRESS', closedAt: CLOSED_AT });
    await expect(
      recordSiteProgressTx(tx, TENANT, {
        siteId: 'site-1',
        entryDate: new Date('2026-08-01'),
        percent: 50,
        createdByUserId: USER
      } as any)
    ).rejects.toBeInstanceOf(ConflictError);
    expect(tx.siteProgressEntry.create).not.toHaveBeenCalled();
  });

  it('recordSiteProgressTx ne se fie pas au statut seul : closedAt nul = chantier ouvert', async () => {
    const tx: any = txWithSite({ id: 'site-1', status: 'CLOSED', closedAt: null });
    tx.siteProgressEntry.create.mockRejectedValueOnce(new Error('stop-apres-garde'));
    await expect(
      recordSiteProgressTx(tx, TENANT, {
        siteId: 'site-1',
        entryDate: new Date('2026-08-01'),
        percent: 50,
        createdByUserId: USER
      } as any)
    ).rejects.toThrow('stop-apres-garde');
  });

  it.each([
    ['updateSiteLotTx', (tx: any) => updateSiteLotTx(tx, TENANT, 'lot-1', { name: 'Autre' } as any)],
    ['deleteSiteLotTx', (tx: any) => deleteSiteLotTx(tx, TENANT, 'lot-1')],
    ['setLotAllocationMethodTx', (tx: any) => setLotAllocationMethodTx(tx, TENANT, 'site-1', 'EQUAL' as any)]
  ])('%s refuse (409) sur un chantier clos', async (_name, run) => {
    const tx: any = txWithSite({ id: 'site-1', status: 'CLOSED', closedAt: CLOSED_AT });
    await expect(run(tx)).rejects.toMatchObject({ status: 409 });
    expect(tx.siteLot.update).not.toHaveBeenCalled();
    expect(tx.siteLot.deleteMany).not.toHaveBeenCalled();
  });
});

describe('patchAccount : compte par défaut', () => {
  const account = (overrides: Record<string, unknown> = {}) => ({
    id: 'acc-a',
    tenantId: TENANT,
    kind: 'CASH',
    label: 'Caisse A',
    accountNumber: '5711',
    chartOfAccountId: 'coa-a',
    mmOperator: null,
    bankName: null,
    bankAccountRef: null,
    isDefault: true,
    isActive: true,
    ...overrides
  });

  it('désactiver le compte par défaut promeut le plus ancien autre compte actif de la même nature', async () => {
    prismaMock.treasuryAccount.findFirst.mockResolvedValueOnce(account()).mockResolvedValueOnce({ id: 'acc-b' });
    prismaMock.treasuryAccount.count.mockResolvedValue(1);
    prismaMock.treasuryAccount.update.mockImplementation(async ({ where, data }: any) => ({
      ...account(),
      id: where.id,
      ...data
    }));

    const result = await patchAccount(TENANT, 'acc-a', { isActive: false });

    expect(prismaMock.treasuryAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'acc-b', tenantId: TENANT }, data: { isDefault: true } })
    );
    expect(prismaMock.treasuryAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'acc-a', tenantId: TENANT },
        data: expect.objectContaining({ isActive: false, isDefault: false })
      })
    );
    expect(result.isDefault).toBe(false);
  });

  it('refuse (400) de désigner par défaut un compte inactif', async () => {
    prismaMock.treasuryAccount.findFirst.mockResolvedValueOnce(account({ isActive: false, isDefault: false }));
    await expect(patchAccount(TENANT, 'acc-a', { isDefault: true })).rejects.toMatchObject({ status: 400 });
    expect(prismaMock.treasuryAccount.update).not.toHaveBeenCalled();
  });
});

describe('dates et montants : bornes', () => {
  const transfer = (transferredAt: string) => ({
    fromTreasuryAccountId: 'a',
    toTreasuryAccountId: 'b',
    amount: 1000,
    transferredAt
  });

  it("refuse une date de virement avant l'an 2000", async () => {
    await expect(createTransfer(TENANT, USER, transfer('1999-12-31'))).rejects.toThrow(/avant 2000/);
  });

  it('refuse une date de virement dans le futur', async () => {
    await expect(createTransfer(TENANT, USER, transfer('2999-01-01'))).rejects.toThrow(/futur/);
  });

  it("refuse un jour qui n'existe pas (31 février)", async () => {
    await expect(createTransfer(TENANT, USER, transfer('2026-02-31'))).rejects.toThrow();
  });

  it('parsePeriod refuse le mois 13 au lieu de le reporter à janvier suivant', () => {
    expect(() => parsePeriod({ from: '2026-13-01', to: '2026-12-31' })).toThrow(/n'existe pas/);
    expect(() => parsePeriod({ from: '2026-01-01', to: '2026-04-31' })).toThrow(/n'existe pas/);
  });

  it('plafonne un montant de règlement fournisseur à MAX_MONEY_AMOUNT', () => {
    const base = { paymentDate: '2026-09-12', method: 'CASH' };
    expect(createSupplierPaymentSchema.safeParse({ ...base, amount: MAX_MONEY_AMOUNT }).success).toBe(true);
    expect(createSupplierPaymentSchema.safeParse({ ...base, amount: MAX_MONEY_AMOUNT + 1 }).success).toBe(false);
  });
});
