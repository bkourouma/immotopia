/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053 : le mouvement de grand livre d'une échéance d'indemnité d'occupation porte
 * « Indemnité d'occupation <période> », celui d'un loyer reste « Loyer <période> ».
 */
const appendThirdPartyMovementTx = jest.fn(async (..._a: any[]) => ({ id: 'mv' }));
jest.mock('../../src/lib/finance/ledger', () => ({
  appendThirdPartyMovementTx: (...a: any[]) => (appendThirdPartyMovementTx as any)(...a),
  getOrCreateTenantAccountTx: jest.fn(async () => ({ id: 'acc-1' }))
}));
jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));

import { inscrireEcheanceFactureeTx, libelleLigneEcheance } from '../../src/services/rental-installment-service';

const tx: any = {
  rentalLease: {
    findFirst: jest.fn(async () => ({ id: 'lease-1', primary_renter_client_id: 'client-1' }))
  }
};

const echeance = (over: Record<string, unknown> = {}) => ({
  id: 'inst-1',
  lease_id: 'lease-1',
  status: 'DUE' as any,
  due_date: new Date('2027-01-05'),
  period_year: 2027,
  period_month: 1,
  amount_rent: 100000,
  amount_service: 0,
  amount_other_fees: 0,
  ...over
});

describe('libelleLigneEcheance', () => {
  it('indemnité d’occupation, avec et sans période', () => {
    expect(libelleLigneEcheance('OCCUPANCY_INDEMNITY' as any, 'de janvier 2027')).toBe(
      "Indemnité d'occupation de janvier 2027"
    );
    expect(libelleLigneEcheance('OCCUPANCY_INDEMNITY' as any, null)).toBe("Indemnité d'occupation");
  });

  it('loyer, kind absent ou RENT, avec et sans période', () => {
    expect(libelleLigneEcheance('RENT' as any, 'de janvier 2027')).toBe('Loyer de janvier 2027');
    expect(libelleLigneEcheance(undefined, "d'octobre 2027")).toBe("Loyer d'octobre 2027");
    expect(libelleLigneEcheance(null, null)).toBe('Loyer');
  });
});

describe('inscrireEcheanceFactureeTx : libellé du mouvement', () => {
  beforeEach(() => appendThirdPartyMovementTx.mockClear());

  const labelFor = async (over: Record<string, unknown>) => {
    await inscrireEcheanceFactureeTx(tx, 'tenant-1', echeance(over));
    return (appendThirdPartyMovementTx.mock.calls[0] as any[])[1].label;
  };

  it('OCCUPANCY_INDEMNITY', async () => {
    expect(await labelFor({ kind: 'OCCUPANCY_INDEMNITY' })).toBe("Indemnité d'occupation de janvier 2027");
  });
  it('RENT', async () => {
    expect(await labelFor({ kind: 'RENT' })).toBe('Loyer de janvier 2027');
  });
  it('kind absent', async () => {
    expect(await labelFor({})).toBe('Loyer de janvier 2027');
  });
  it('sans période : formes courtes', async () => {
    expect(await labelFor({ kind: 'OCCUPANCY_INDEMNITY', period_year: 0, period_month: 0 })).toBe(
      "Indemnité d'occupation"
    );
    appendThirdPartyMovementTx.mockClear();
    expect(await labelFor({ kind: 'RENT', period_year: 0, period_month: 0 })).toBe('Loyer');
  });
});
