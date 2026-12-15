/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot R2 : bail clos en lecture seule pour les documents locatifs (A.3),
 * la route de génération (A.4, code LEASE_CLOSED dans la réponse) et les conditions
 * de gestion du bail (A.5). Reçus et relevés restent permis (contracts §11).
 */
const mockPrisma: any = {
  rentalLease: { findFirst: jest.fn() },
  rentalInstallment: { findFirst: jest.fn() },
  rentalPayment: { findFirst: jest.fn() },
  rentalDocument: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), count: jest.fn(async () => 0) },
  membership: { findFirst: jest.fn() },
  leaseManagementTerms: { upsert: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => mockPrisma[prop as string] })
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));
const freezeManagementFees = jest.fn();
jest.mock('../../src/lib/rental-fees/materialize', () => ({
  freezeManagementFees: (...a: any[]) => freezeManagementFees(...a)
}));
jest.mock('../../src/lib/settings/finance-settings', () => ({
  agencyFeeTerms: jest.fn(),
  getAgencyFinanceSettings: jest.fn()
}));

const generateDocumentFromTemplate = jest.fn();
jest.mock('../../src/services/document-generation-service', () => ({
  generateDocument: (...a: unknown[]) => generateDocumentFromTemplate(...a),
  regenerateDocument: jest.fn(),
  getDocumentFile: jest.fn(),
  resolveLeaseDocumentType: jest.fn().mockResolvedValue('LEASE_HABITATION')
}));

import { RentalDocumentType } from '@prisma/client';
import { generateDocument, updateDocumentStatus } from '../../src/services/rental-document-service';
import { generateDocumentHandler } from '../../src/controllers/document-generation-controller';
import { setLeaseManagementTerms } from '../../src/lib/rental-fees/terms-service';
import { AppError } from '../../src/middleware/error-middleware';

const T = 'tenant-A';
const LEASE = '00000000-0000-4000-8000-000000000001';
const CLOSED = { statusCode: 409, code: 'LEASE_CLOSED', message: 'Ce bail est clos : il est en lecture seule.' };

function leaseState(closed: boolean) {
  mockPrisma.rentalLease.findFirst.mockResolvedValue({ id: LEASE, closed_at: closed ? new Date('2026-12-01') : null });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.rentalDocument.create.mockResolvedValue({ id: 'd1', document_number: 'N1' });
  mockPrisma.rentalDocument.update.mockResolvedValue({ id: 'd1' });
  mockPrisma.membership.findFirst.mockResolvedValue({ id: 'm' });
});

describe('A.3 generateDocument (documents locatifs)', () => {
  const call = (type: RentalDocumentType) =>
    generateDocument(T, type, LEASE, undefined, undefined, undefined, undefined, 'u');

  it.each([RentalDocumentType.LEASE_CONTRACT, RentalDocumentType.LEASE_ADDENDUM, RentalDocumentType.OTHER])(
    '%s sur bail clos : 409 LEASE_CLOSED, aucune écriture',
    async type => {
      leaseState(true);
      await expect(call(type)).rejects.toMatchObject(CLOSED);
      expect(mockPrisma.rentalDocument.create).not.toHaveBeenCalled();
    }
  );

  it.each([
    RentalDocumentType.RENT_RECEIPT,
    RentalDocumentType.RENT_QUITTANCE,
    RentalDocumentType.DEPOSIT_RECEIPT,
    RentalDocumentType.STATEMENT
  ])('%s sur bail clos : reste permis', async type => {
    leaseState(true);
    await call(type);
    expect(mockPrisma.rentalDocument.create).toHaveBeenCalledTimes(1);
  });

  it('contrat sur bail ouvert : passe', async () => {
    leaseState(false);
    await call(RentalDocumentType.LEASE_CONTRACT);
    expect(mockPrisma.rentalDocument.create).toHaveBeenCalledTimes(1);
  });

  it('bail déduit de l’échéance : garde appliquée', async () => {
    leaseState(true);
    mockPrisma.rentalInstallment.findFirst.mockResolvedValue({ id: 'i1', lease_id: LEASE });
    await expect(
      generateDocument(T, RentalDocumentType.OTHER, undefined, 'i1', undefined, undefined, undefined, 'u')
    ).rejects.toMatchObject(CLOSED);
    expect(mockPrisma.rentalDocument.create).not.toHaveBeenCalled();
  });
});

describe('A.3 updateDocumentStatus', () => {
  const doc = (type: string) => ({ id: 'd1', type, lease_id: LEASE, status: 'DRAFT' });

  it('contrat sur bail clos : 409 LEASE_CLOSED, aucune écriture', async () => {
    mockPrisma.rentalDocument.findFirst.mockResolvedValue(doc('LEASE_CONTRACT'));
    leaseState(true);
    await expect(updateDocumentStatus(T, 'd1', 'FINAL' as any, 'u')).rejects.toMatchObject(CLOSED);
    expect(mockPrisma.rentalDocument.update).not.toHaveBeenCalled();
  });

  it('reçu sur bail clos : reste permis', async () => {
    mockPrisma.rentalDocument.findFirst.mockResolvedValue(doc('RENT_RECEIPT'));
    leaseState(true);
    await updateDocumentStatus(T, 'd1', 'FINAL' as any, 'u');
    expect(mockPrisma.rentalDocument.update).toHaveBeenCalledTimes(1);
  });

  it('contrat sur bail ouvert : passe', async () => {
    mockPrisma.rentalDocument.findFirst.mockResolvedValue(doc('LEASE_CONTRACT'));
    leaseState(false);
    await updateDocumentStatus(T, 'd1', 'FINAL' as any, 'u');
    expect(mockPrisma.rentalDocument.update).toHaveBeenCalledTimes(1);
  });
});

describe('A.4 POST /documents/generate', () => {
  function run(body: Record<string, unknown>) {
    const req: any = { tenantContext: { tenantId: T }, user: { userId: 'u' }, body };
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    return generateDocumentHandler(req, res).then(() => res);
  }

  it('bail clos : 409 avec code LEASE_CLOSED', async () => {
    generateDocumentFromTemplate.mockRejectedValue(
      new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED')
    );
    const res = await run({ docType: 'LEASE_CONTRACT', sourceKey: LEASE });
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, code: 'LEASE_CLOSED', message: CLOSED.message })
    );
  });

  it('erreur sans code : pas de champ code', async () => {
    generateDocumentFromTemplate.mockRejectedValue(new AppError('x', 400));
    const res = await run({ docType: 'LEASE_CONTRACT', sourceKey: LEASE });
    expect(res.json.mock.calls[0][0]).not.toHaveProperty('code');
  });
});

describe('A.5 PUT management-terms', () => {
  const body = { override: null, agentUserId: null };

  it('bail clos : 409 LEASE_CLOSED, aucune écriture', async () => {
    leaseState(true);
    await expect(setLeaseManagementTerms(T, LEASE, body, 'u')).rejects.toMatchObject(CLOSED);
    expect(freezeManagementFees).not.toHaveBeenCalled();
    expect(mockPrisma.leaseManagementTerms.upsert).not.toHaveBeenCalled();
  });

  it('bail inconnu ou d’une autre agence : 404', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue(null);
    await expect(setLeaseManagementTerms(T, LEASE, body, 'u')).rejects.toMatchObject({ statusCode: 404 });
    expect(mockPrisma.leaseManagementTerms.upsert).not.toHaveBeenCalled();
  });

  it('bail ouvert : écrit', async () => {
    leaseState(false);
    mockPrisma.leaseManagementTerms.upsert.mockResolvedValue({});
    // La relecture finale n'est pas l'objet du test : elle peut échouer sans masquer l'écriture.
    await setLeaseManagementTerms(T, LEASE, body, 'u').catch(() => undefined);
    expect(mockPrisma.leaseManagementTerms.upsert).toHaveBeenCalledTimes(1);
  });
});
