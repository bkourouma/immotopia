/* eslint-disable @typescript-eslint/no-explicit-any */
/** Quittance : `updateDocumentStatus` ne ressuscite jamais une quittance annulée et exige un paiement éligible. */
const mockFindFirst = jest.fn();
const mockUpdate = jest.fn();
const mockPaymentFindFirst = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalDocument: {
      findFirst: (...a: unknown[]) => mockFindFirst(...a),
      update: (...a: unknown[]) => mockUpdate(...a)
    },
    rentalPayment: { findFirst: (...a: unknown[]) => mockPaymentFindFirst(...a) }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));

import { updateDocumentStatus } from '../../src/services/rental-document-service';
import { BadRequestError, NotFoundError } from '../../src/middleware/error-middleware';

const T = 'tenant-1';

function doc(over: Record<string, unknown>) {
  return { id: 'doc-1', tenant_id: T, type: 'RENT_RECEIPT', status: 'DRAFT', payment_id: 'pay-1', ...over };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdate.mockResolvedValue({ id: 'doc-1' });
  mockPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'SUCCESS', lease_id: 'lease-1' });
});

describe('updateDocumentStatus : quittance', () => {
  it('VOID -> FINAL : 400, aucune écriture', async () => {
    mockFindFirst.mockResolvedValue(doc({ status: 'VOID' }));
    await expect(updateDocumentStatus(T, 'doc-1', 'FINAL' as any, 'u')).rejects.toBeInstanceOf(BadRequestError);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockPaymentFindFirst).not.toHaveBeenCalled();
  });

  it('VOID -> DRAFT : 400, aucune écriture', async () => {
    mockFindFirst.mockResolvedValue(doc({ status: 'VOID' }));
    await expect(updateDocumentStatus(T, 'doc-1', 'DRAFT' as any, 'u')).rejects.toBeInstanceOf(BadRequestError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('VOID -> VOID : accepté', async () => {
    mockFindFirst.mockResolvedValue(doc({ status: 'VOID' }));
    await updateDocumentStatus(T, 'doc-1', 'VOID' as any, 'u');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('DRAFT -> FINAL avec paiement réussi et bail : passe', async () => {
    mockFindFirst.mockResolvedValue(doc({}));
    await updateDocumentStatus(T, 'doc-1', 'FINAL' as any, 'u');
    expect(mockPaymentFindFirst).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('DRAFT -> FINAL avec paiement non réussi : 400, aucune écriture', async () => {
    mockFindFirst.mockResolvedValue(doc({}));
    mockPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'FAILED', lease_id: 'lease-1' });
    await expect(updateDocumentStatus(T, 'doc-1', 'FINAL' as any, 'u')).rejects.toBeInstanceOf(BadRequestError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('payment_id nul : 400, aucune écriture', async () => {
    mockFindFirst.mockResolvedValue(doc({ payment_id: null }));
    await expect(updateDocumentStatus(T, 'doc-1', 'FINAL' as any, 'u')).rejects.toBeInstanceOf(BadRequestError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('FINAL -> VOID : passe sans consulter le paiement', async () => {
    mockFindFirst.mockResolvedValue(doc({ status: 'FINAL' }));
    await updateDocumentStatus(T, 'doc-1', 'VOID' as any, 'u');
    expect(mockPaymentFindFirst).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('updateDocumentStatus : autres cas', () => {
  it('autre type (LEASE_CONTRACT) VOID -> FINAL : passe comme avant', async () => {
    mockFindFirst.mockResolvedValue(doc({ type: 'LEASE_CONTRACT', status: 'VOID', payment_id: null }));
    await updateDocumentStatus(T, 'doc-1', 'FINAL' as any, 'u');
    expect(mockPaymentFindFirst).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it('autre type (LEASE_CONTRACT) VOID -> DRAFT : passe', async () => {
    mockFindFirst.mockResolvedValue(doc({ type: 'LEASE_CONTRACT', status: 'VOID', payment_id: null }));
    await updateDocumentStatus(T, 'doc-1', 'DRAFT' as any, 'u');
    expect(mockUpdate).toHaveBeenCalledTimes(1);
  });

  it("document d'une autre agence : NotFoundError", async () => {
    mockFindFirst.mockResolvedValue(null);
    await expect(updateDocumentStatus(T, 'doc-1', 'FINAL' as any, 'u')).rejects.toBeInstanceOf(NotFoundError);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
