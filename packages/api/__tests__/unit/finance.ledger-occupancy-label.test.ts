/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053 (raccord E.4) : la reconstruction d'un compte de locataire libelle une échéance
 * d'indemnité d'occupation « Indemnité d'occupation de <mois> », un loyer « Loyer de <mois> »
 * (par `libelleLigneEcheance`, sans copie du libellé dans le grand livre).
 */
const created: Array<Record<string, any>> = [];

const tx: any = {
  thirdPartyAccount: {
    findFirst: jest.fn(async () => ({ id: 'acc-1', tenantClientId: 'tc-1', balance: 0, kind: 'TENANT' })),
    findUnique: jest.fn(async () => ({ balance: 0 })),
    update: jest.fn(async () => ({}))
  },
  rentalInstallment: {
    findMany: jest.fn(async () => [
      {
        id: 'inst-rent',
        lease_id: 'lease-1',
        due_date: new Date('2027-01-05'),
        period_year: 2027,
        period_month: 1,
        amount_rent: 100000,
        amount_service: 0,
        amount_other_fees: 0,
        kind: 'RENT'
      },
      {
        id: 'inst-occ',
        lease_id: 'lease-1',
        due_date: new Date('2027-02-05'),
        period_year: 2027,
        period_month: 2,
        amount_rent: 100000,
        amount_service: 0,
        amount_other_fees: 0,
        kind: 'OCCUPANCY_INDEMNITY'
      },
      {
        id: 'inst-occ-sans-periode',
        lease_id: 'lease-1',
        due_date: new Date('2027-03-05'),
        period_year: null,
        period_month: null,
        amount_rent: 100000,
        amount_service: 0,
        amount_other_fees: 0,
        kind: 'OCCUPANCY_INDEMNITY'
      }
    ])
  },
  rentalPaymentAllocation: { findMany: jest.fn(async () => []) },
  rentalPenalty: { findMany: jest.fn(async () => []) },
  rentalPayment: { findMany: jest.fn(async () => []) },
  thirdPartyMovement: {
    count: jest.fn(async () => 0),
    findUnique: jest.fn(async () => null),
    create: jest.fn(async ({ data }: any) => {
      created.push(data);
      return { id: `mv-${created.length}`, ...data };
    })
  }
};

jest.mock('../../src/utils/database', () => ({
  prisma: { $transaction: async (callback: (client: unknown) => unknown) => callback(tx) }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));

import { rebuildThirdPartyAccount } from '../../src/lib/finance/ledger';

describe('rebuildThirdPartyAccount : libellé des échéances', () => {
  it('loyer, indemnité d’occupation avec période, indemnité sans période', async () => {
    await rebuildThirdPartyAccount('tenant-1', 'acc-1');
    const labels = Object.fromEntries(created.map(m => [m.sourceId, m.label]));
    expect(labels['inst-rent']).toBe('Loyer de janvier 2027');
    expect(labels['inst-occ']).toBe("Indemnité d'occupation de février 2027");
    expect(labels['inst-occ-sans-periode']).toBe("Indemnité d'occupation");
  });

  it('lit le type de l’échéance (kind) dans la requête', async () => {
    await rebuildThirdPartyAccount('tenant-1', 'acc-1');
    const select = (tx.rentalInstallment.findMany.mock.calls[0] as any[])[0].select;
    expect(select.kind).toBe(true);
  });
});
