/**
 * Une quittance n'a de valeur que tant que son paiement est réussi : quand le paiement quitte SUCCESS, ses
 * quittances FINAL passent VOID dans la même transaction.
 */

jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/lib/finance/rental-direct-ledger', () => ({
  syncDirectRentPaymentEntryTx: jest.fn(async () => 'none')
}));
jest.mock('../../src/lib/finance/ledger', () => ({
  appendThirdPartyMovementTx: jest.fn(),
  getOrCreateTenantAccountTx: jest.fn()
}));
jest.mock('../../src/services/rental-installment-service', () => ({
  annulerPieceTx: jest.fn(),
  compteLocataireDuBailTx: jest.fn(),
  compteLocataireTx: jest.fn(),
  inscrireEcheanceFactureeTx: jest.fn(),
  libellePeriodeEcheance: jest.fn(() => null)
}));

import { RentalDocumentStatus, RentalDocumentType, RentalPaymentStatus } from '@prisma/client';
import { voidReceiptsOfPaymentTx } from '../../src/lib/rental/payment-receipt-void';
import { updatePaymentStatusTx } from '../../src/services/rental-payment-service';

type Row = Record<string, any>;
const TENANT = 'tenant-A';

function makeTx(payment: Row): Row {
  return {
    $queryRaw: jest.fn(async () => []),
    rentalPayment: {
      findFirst: jest.fn(async () => ({
        id: 'pay-1',
        tenant_id: TENANT,
        lease_id: 'lease-1',
        amount: 100000,
        method: 'CASH',
        currency: 'FCFA',
        allocations: [],
        ...payment
      })),
      update: jest.fn(async ({ data }: Row) => ({ id: 'pay-1', ...data, allocations: [] }))
    },
    rentalDocument: { updateMany: jest.fn(async () => ({ count: 1 })) },
    rentalPaymentAllocation: { findMany: jest.fn(async () => []), deleteMany: jest.fn(async () => ({ count: 0 })) },
    rentalInstallment: { findUnique: jest.fn(async () => null), findMany: jest.fn(async () => []), update: jest.fn() },
    rentalDepositMovement: { findMany: jest.fn(async () => []) },
    thirdPartyMovement: { count: jest.fn(async () => 0), findMany: jest.fn(async () => []) }
  };
}

describe('voidReceiptsOfPaymentTx', () => {
  it('passe VOID les quittances FINAL du paiement, filtrées par agence', async () => {
    const tx = makeTx({});
    const count = await voidReceiptsOfPaymentTx(tx as any, TENANT, 'pay-1');
    expect(count).toBe(1);
    expect(tx.rentalDocument.updateMany).toHaveBeenCalledWith({
      where: {
        tenant_id: TENANT,
        payment_id: 'pay-1',
        type: RentalDocumentType.RENT_RECEIPT,
        status: RentalDocumentStatus.FINAL
      },
      data: { status: RentalDocumentStatus.VOID }
    });
  });
});

describe('updatePaymentStatusTx et quittances', () => {
  it.each([RentalPaymentStatus.CANCELED, RentalPaymentStatus.FAILED, RentalPaymentStatus.REFUNDED])(
    'Réussi -> %s : les quittances FINAL passent VOID dans la même transaction',
    async status => {
      const tx = makeTx({ status: 'SUCCESS', succeeded_at: new Date() });
      await updatePaymentStatusTx(tx as any, TENANT, 'pay-1', status);
      expect(tx.rentalDocument.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.rentalDocument.updateMany.mock.calls[0][0].where).toMatchObject({
        tenant_id: TENANT,
        payment_id: 'pay-1',
        status: RentalDocumentStatus.FINAL
      });
      expect(tx.rentalDocument.updateMany.mock.calls[0][0].data).toEqual({ status: RentalDocumentStatus.VOID });
    }
  );

  it.each(Object.values(RentalPaymentStatus).filter(status => status !== RentalPaymentStatus.SUCCESS))(
    "Réussi -> %s (chaque statut de l'enum) : quittances FINAL passées VOID, filtrées par agence",
    async status => {
      const tx = makeTx({ status: 'SUCCESS', succeeded_at: new Date() });
      await updatePaymentStatusTx(tx as any, TENANT, 'pay-1', status);
      expect(tx.rentalDocument.updateMany).toHaveBeenCalledTimes(1);
      expect(tx.rentalDocument.updateMany.mock.calls[0][0]).toEqual({
        where: {
          tenant_id: TENANT,
          payment_id: 'pay-1',
          type: RentalDocumentType.RENT_RECEIPT,
          status: RentalDocumentStatus.FINAL
        },
        data: { status: RentalDocumentStatus.VOID }
      });
    }
  );

  it.each(Object.values(RentalPaymentStatus).filter(status => status !== RentalPaymentStatus.SUCCESS))(
    'Réussi -> %s sans aucune quittance : aucune erreur, aucun effet',
    async status => {
      const tx = makeTx({ status: 'SUCCESS', succeeded_at: new Date() });
      tx.rentalDocument.updateMany.mockResolvedValue({ count: 0 });
      await expect(updatePaymentStatusTx(tx as any, TENANT, 'pay-1', status)).resolves.toBeDefined();
      expect(tx.rentalDocument.updateMany).toHaveBeenCalledTimes(1);
      await expect(voidReceiptsOfPaymentTx(tx as any, TENANT, 'pay-1')).resolves.toBe(0);
    }
  );

  it('Annulé -> Réussi : aucune quittance touchée', async () => {
    const tx = makeTx({ status: 'CANCELED', canceled_at: new Date(), succeeded_at: null });
    await updatePaymentStatusTx(tx as any, TENANT, 'pay-1', RentalPaymentStatus.SUCCESS);
    expect(tx.rentalDocument.updateMany).not.toHaveBeenCalled();
  });
});
