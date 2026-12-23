/**
 * Garde de `generateDocument` pour une quittance : le paiement (de l'agence) doit être réussi et lié à un bail.
 * Prisma et les services de rendu sont simulés.
 */
const rentalPaymentFindFirst = jest.fn();
const rentalLeaseFindFirst = jest.fn();
const rentalDocumentFindFirst = jest.fn();
const rentalDocumentUpdate = jest.fn();
const mockResolveTemplate = jest.fn();
const mockRenderDocx = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalPayment: { findFirst: (...a: any[]) => rentalPaymentFindFirst(...a) },
    rentalLease: { findFirst: (...a: any[]) => rentalLeaseFindFirst(...a) },
    rentalDocument: {
      findFirst: (...a: any[]) => rentalDocumentFindFirst(...a),
      update: (...a: any[]) => rentalDocumentUpdate(...a)
    }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/document-template-service', () => ({
  resolveTemplate: (...a: any[]) => mockResolveTemplate(...a)
}));
jest.mock('../../src/services/document-context-builder', () => ({
  buildDocumentContext: jest.fn(),
  validateContext: jest.fn()
}));
jest.mock('../../src/services/docx-renderer', () => ({
  renderDocx: (...a: any[]) => mockRenderDocx(...a),
  calculateHash: jest.fn(),
  saveGeneratedDocument: jest.fn()
}));

import { DocumentType, RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import { BadRequestError, NotFoundError } from '../../src/middleware/error-middleware';
import {
  assertReceiptPaymentEligible,
  generateDocument,
  regenerateDocument
} from '../../src/services/document-generation-service';

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveTemplate.mockRejectedValue(new Error('TEMPLATE_REACHED'));
});

describe('assertReceiptPaymentEligible', () => {
  it('paiement SUCCESS avec bail : passe, requête filtrée par tenant_id', async () => {
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'SUCCESS', lease_id: 'lease-1' });
    await expect(assertReceiptPaymentEligible('agency-1', 'pay-1')).resolves.toBeUndefined();
    expect(rentalPaymentFindFirst.mock.calls[0][0].where).toEqual({ id: 'pay-1', tenant_id: 'agency-1' });
  });

  it('paiement PENDING : 400', async () => {
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'PENDING', lease_id: 'lease-1' });
    await expect(assertReceiptPaymentEligible('agency-1', 'pay-1')).rejects.toBeInstanceOf(BadRequestError);
  });

  it('paiement sans bail : 400', async () => {
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'SUCCESS', lease_id: null });
    await expect(assertReceiptPaymentEligible('agency-1', 'pay-1')).rejects.toBeInstanceOf(BadRequestError);
  });

  it("paiement inconnu ou d'une autre agence : 404", async () => {
    rentalPaymentFindFirst.mockResolvedValue(null);
    await expect(assertReceiptPaymentEligible('agency-1', 'pay-x')).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('generateDocument RENT_RECEIPT', () => {
  const run = () => generateDocument('agency-1', DocumentType.RENT_RECEIPT, 'pay-1', undefined, undefined, 'user-1');

  it('paiement PENDING : refusé avant la résolution du modèle', async () => {
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'PENDING', lease_id: 'lease-1' });
    await expect(run()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockResolveTemplate).not.toHaveBeenCalled();
  });

  it('paiement sans bail : refusé avant la résolution du modèle', async () => {
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'SUCCESS', lease_id: null });
    await expect(run()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockResolveTemplate).not.toHaveBeenCalled();
  });

  it('paiement SUCCESS avec bail : la génération se poursuit', async () => {
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'SUCCESS', lease_id: 'lease-1' });
    await expect(run()).rejects.toThrow('TEMPLATE_REACHED');
    expect(mockResolveTemplate).toHaveBeenCalledTimes(1);
  });
});

describe('generateDocument RENT_RECEIPT avec un bail en sourceKey', () => {
  it('résout le dernier paiement encaissé du bail puis passe la garde', async () => {
    rentalPaymentFindFirst
      .mockResolvedValueOnce(null) // la clé n'est pas un paiement
      .mockResolvedValueOnce({ id: 'pay-last' }) // dernier paiement encaissé du bail
      .mockResolvedValueOnce({ id: 'pay-last', status: 'SUCCESS', lease_id: 'lease-1' }); // garde
    rentalLeaseFindFirst.mockResolvedValue({ id: 'lease-1' });

    await expect(
      generateDocument('agency-1', DocumentType.RENT_RECEIPT, 'lease-1', undefined, undefined, 'user-1')
    ).rejects.toThrow('TEMPLATE_REACHED');

    expect(rentalPaymentFindFirst.mock.calls[1][0].where).toMatchObject({
      tenant_id: 'agency-1',
      lease_id: 'lease-1',
      status: 'SUCCESS'
    });
    expect(rentalPaymentFindFirst.mock.calls[2][0].where).toEqual({ id: 'pay-last', tenant_id: 'agency-1' });
    expect(mockResolveTemplate).toHaveBeenCalledTimes(1);
  });
});

describe('regenerateDocument : quittance', () => {
  const receipt = (over: Record<string, unknown> = {}) => ({
    id: 'doc-1',
    tenant_id: 'agency-1',
    type: RentalDocumentType.RENT_RECEIPT,
    status: RentalDocumentStatus.FINAL,
    payment_id: 'pay-1',
    lease_id: 'lease-1',
    template: { doc_type: DocumentType.RENT_RECEIPT },
    template_id: 'tpl-1',
    ...over
  });
  const run = () => regenerateDocument('agency-1', 'doc-1', undefined, 'user-1');

  it('quittance VOID : 400, aucun rendu, aucune écriture', async () => {
    rentalDocumentFindFirst.mockResolvedValue(receipt({ status: RentalDocumentStatus.VOID }));
    await expect(run()).rejects.toBeInstanceOf(BadRequestError);
    expect(rentalPaymentFindFirst).not.toHaveBeenCalled();
    expect(mockResolveTemplate).not.toHaveBeenCalled();
    expect(mockRenderDocx).not.toHaveBeenCalled();
    expect(rentalDocumentUpdate).not.toHaveBeenCalled();
  });

  it("quittance FINAL dont le paiement n'est plus SUCCESS : 400 avant le rendu", async () => {
    rentalDocumentFindFirst.mockResolvedValue(receipt());
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'FAILED', lease_id: 'lease-1' });
    await expect(run()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockResolveTemplate).not.toHaveBeenCalled();
    expect(rentalDocumentUpdate).not.toHaveBeenCalled();
  });

  it('quittance sans paiement lié : même 400', async () => {
    rentalDocumentFindFirst.mockResolvedValue(receipt({ payment_id: null }));
    await expect(run()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockResolveTemplate).not.toHaveBeenCalled();
  });

  it("quittance FINAL d'un paiement SUCCESS avec bail : la régénération se poursuit", async () => {
    rentalDocumentFindFirst.mockResolvedValue(receipt());
    rentalPaymentFindFirst.mockResolvedValue({ id: 'pay-1', status: 'SUCCESS', lease_id: 'lease-1' });
    await expect(run()).rejects.toThrow('TEMPLATE_REACHED');
    expect(rentalPaymentFindFirst.mock.calls[0][0].where).toEqual({ id: 'pay-1', tenant_id: 'agency-1' });
    expect(mockResolveTemplate).toHaveBeenCalledTimes(1);
  });

  it("document d'un autre type VOID : comportement inchangé (aucune garde de quittance)", async () => {
    rentalDocumentFindFirst.mockResolvedValue(
      receipt({
        type: RentalDocumentType.LEASE_CONTRACT,
        status: RentalDocumentStatus.VOID,
        payment_id: null,
        template: { doc_type: DocumentType.LEASE_HABITATION }
      })
    );
    await expect(run()).rejects.toThrow('TEMPLATE_REACHED');
    expect(rentalPaymentFindFirst).not.toHaveBeenCalled();
  });
});
