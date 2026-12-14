/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 0 : câblage des 20 documents de fin de bail dans le pipeline de génération
 * existant (numérotation, type de pièce, régénération, route générique, contexte).
 * La génération elle-même est au lot 5 : le squelette répond 501. Prisma est simulé.
 */
const documentCounterUpsert = jest.fn();
const rentalDocumentFindFirst = jest.fn();
const rentalPaymentFindFirst = jest.fn();
const rentalInstallmentFindFirst = jest.fn();
const tenantFindUnique = jest.fn();

jest.mock('../../src/utils/database', () => ({
  prisma: {
    documentCounter: { upsert: (...a: any[]) => documentCounterUpsert(...a) },
    rentalDocument: { findFirst: (...a: any[]) => rentalDocumentFindFirst(...a) },
    rentalPayment: { findFirst: (...a: any[]) => rentalPaymentFindFirst(...a) },
    rentalInstallment: { findFirst: (...a: any[]) => rentalInstallmentFindFirst(...a), findMany: jest.fn() },
    rentalLease: { findFirst: jest.fn() },
    crmContact: { findFirst: jest.fn() },
    tenant: { findUnique: (...a: any[]) => tenantFindUnique(...a) },
    syndicate: { findFirst: jest.fn() }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/document-template-service', () => ({ resolveTemplate: jest.fn() }));
jest.mock('../../src/services/docx-renderer', () => ({
  renderDocx: jest.fn(),
  calculateHash: jest.fn(),
  saveGeneratedDocument: jest.fn()
}));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));
jest.mock('../../src/services/rental-document-service', () => ({ toRentalDocumentDto: (d: any) => ({ id: d.id }) }));
// Livré par un autre lot : simulé, le fichier n'a pas besoin d'exister ici.
const assertLeaseWritable = jest.fn();
jest.mock(
  '../../src/lib/lease-endings/lease-guards',
  () => ({ assertLeaseWritable: (...a: any[]) => assertLeaseWritable(...a) }),
  {
    virtual: true
  }
);

import { DocumentType, RentalDocumentType } from '@prisma/client';
import { AppError } from '../../src/middleware/error-middleware';
import {
  LEASE_ENDING_DOC_TYPES,
  generateLeaseEndingDocument,
  isLeaseEndingDocType
} from '../../src/lib/lease-endings/documents/generate';
import { buildLeaseEndingContext } from '../../src/lib/lease-endings/documents/context';
import {
  LEASE_ENDING_NUMBER_PREFIXES,
  generateDocumentNumber,
  regenerateDocument,
  rentalDocumentTypeForLeaseEnding
} from '../../src/services/document-generation-service';
import { buildDocumentContext, buildRentReceiptContext } from '../../src/services/document-context-builder';
import { generateDocumentHandler } from '../../src/controllers/document-generation-controller';

const PREFIXES: Record<string, string> = {
  LEASE_END_NOTICE: 'AEB',
  OWNER_END_INSTRUCTION_REQUEST: 'DIP',
  RENEWAL_PROPOSAL: 'PRN',
  RENEWAL_ADDENDUM: 'AVR',
  LANDLORD_REPOSSESSION_NOTICE: 'CGR',
  NON_RENEWAL_NOTICE: 'NRN',
  TENANT_NOTICE_ACKNOWLEDGMENT: 'ARP',
  RENEWAL_REQUEST_RESPONSE: 'RDR',
  EXIT_INSPECTION_CONVOCATION: 'CES',
  KEYS_HANDOVER_REPORT: 'PVC',
  EXIT_FINAL_STATEMENT: 'DSO',
  DEPOSIT_REFUND_LETTER: 'RDG',
  LEASE_END_CERTIFICATE: 'AFB',
  PAYMENT_FORMAL_NOTICE: 'MED',
  TERMINATION_REQUEST_LETTER: 'LDR',
  PAYMENT_PLAN_AGREEMENT: 'PAE',
  VACATE_COMMITMENT: 'ELL',
  LEGAL_TRANSMITTAL_SLIP: 'BTJ',
  LEGAL_CASE_FOLLOWUP_SHEET: 'FSD',
  LEASE_AMENDMENT: 'AVN'
};

const UUID = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  jest.clearAllMocks();
  documentCounterUpsert.mockResolvedValue({ last_number: 7 });
  tenantFindUnique.mockResolvedValue(null);
});

describe('liste des types de fin de bail', () => {
  it('20 types distincts, tous préfixés', () => {
    expect(LEASE_ENDING_DOC_TYPES).toHaveLength(20);
    expect(new Set(LEASE_ENDING_DOC_TYPES).size).toBe(20);
    expect([...LEASE_ENDING_DOC_TYPES].sort()).toEqual(Object.keys(PREFIXES).sort());
    expect(LEASE_ENDING_DOC_TYPES.every(isLeaseEndingDocType)).toBe(true);
  });

  it('les types historiques ne sont pas des types 053', () => {
    for (const t of [DocumentType.LEASE_HABITATION, DocumentType.RENT_RECEIPT, DocumentType.RENT_STATEMENT]) {
      expect(isLeaseEndingDocType(t)).toBe(false);
    }
    expect(isLeaseEndingDocType(undefined)).toBe(false);
    expect(isLeaseEndingDocType(null)).toBe(false);
  });
});

describe('numérotation', () => {
  it.each(Object.entries(PREFIXES))('%s : %s-AAAA-NNNN, compteur annuel', async (docType, prefix) => {
    const year = new Date().getFullYear();
    await expect(generateDocumentNumber('agency-1', docType as DocumentType, String(year))).resolves.toBe(
      `${prefix}-${year}-0007`
    );
    expect(LEASE_ENDING_NUMBER_PREFIXES[docType as DocumentType]).toBe(prefix);
    expect(documentCounterUpsert.mock.calls[0][0].create).toMatchObject({
      tenant_id: 'agency-1',
      doc_type: docType,
      period_key: String(year)
    });
  });

  it('les numéros historiques sont inchangés', async () => {
    const year = new Date().getFullYear();
    await expect(generateDocumentNumber('a', DocumentType.LEASE_HABITATION, String(year))).resolves.toBe(
      `BAIL-${year}-0007`
    );
  });
});

describe('type de pièce du dossier du bail', () => {
  it.each(LEASE_ENDING_DOC_TYPES)('%s', docType => {
    const expected =
      docType === DocumentType.RENEWAL_ADDENDUM || docType === DocumentType.LEASE_AMENDMENT
        ? RentalDocumentType.LEASE_ADDENDUM
        : RentalDocumentType.OTHER;
    expect(rentalDocumentTypeForLeaseEnding(docType)).toBe(expected);
  });
});

describe('régénération', () => {
  it('une pièce déposée : 409 UPLOADED_NOT_REGENERABLE', async () => {
    rentalDocumentFindFirst.mockResolvedValue({ id: 'doc-1', origin: 'UPLOADED', lease_id: 'l', template: null });
    const error: any = await regenerateDocument('agency-1', 'doc-1', undefined, 'u').catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('UPLOADED_NOT_REGENERABLE');
    expect(rentalDocumentFindFirst.mock.calls[0][0].where).toEqual({
      id: 'doc-1',
      tenant_id: 'agency-1',
      legal_case_id: null
    });
  });

  it('un document 053 passe par le générateur de fin de bail (501 au lot 0)', async () => {
    rentalDocumentFindFirst.mockResolvedValue({
      id: 'doc-2',
      origin: 'GENERATED',
      generated_doc_type: 'LEASE_END_NOTICE',
      lease_id: 'lease-1',
      template: null
    });
    const error: any = await regenerateDocument('agency-1', 'doc-2', undefined, 'u').catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(501);
    expect(error.code).toBe('NOT_IMPLEMENTED');
  });
});

describe('route générique POST /documents/generate', () => {
  it.each(LEASE_ENDING_DOC_TYPES)('%s : 400 « Utilisez la génération de fin de bail. »', async docType => {
    const req: any = { tenantContext: { tenantId: 't' }, user: { userId: 'u' }, body: { docType, sourceKey: UUID } };
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    await generateDocumentHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].message).toBe('Utilisez la génération de fin de bail.');
  });
});

describe('squelettes du lot 5', () => {
  it('generateLeaseEndingDocument : 501 NOT_IMPLEMENTED', async () => {
    const error: any = await generateLeaseEndingDocument({
      tenantId: 't',
      actorUserId: 'u',
      docType: DocumentType.LEASE_END_NOTICE,
      leaseId: UUID
    }).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect([error.statusCode, error.code]).toEqual([501, 'NOT_IMPLEMENTED']);
  });

  it('buildLeaseEndingContext : 501 NOT_IMPLEMENTED', async () => {
    const error: any = await buildLeaseEndingContext('t', DocumentType.LEASE_END_NOTICE, { leaseId: UUID }).catch(
      e => e
    );
    expect([error.statusCode, error.code]).toEqual([501, 'NOT_IMPLEMENTED']);
  });

  it('buildDocumentContext délègue les types 053', async () => {
    const error: any = await buildDocumentContext('t', DocumentType.NON_RENEWAL_NOTICE, UUID).catch(e => e);
    expect([error.statusCode, error.code]).toEqual([501, 'NOT_IMPLEMENTED']);
  });
});

describe("reçu d'une indemnité d'occupation (H9)", () => {
  const lease = {
    id: 'lease-1',
    lease_number: 'BAIL-2026-001',
    currency: 'FCFA',
    rent_amount: 120000,
    property: { address: '12 rue des Palmiers', propertyType: 'MAISON_VILLA', owner: null },
    primaryRenter: { id: 'r', user: { id: 'u1', email: 'l@test.ci', fullName: 'Awa Koné' }, details: null },
    ownerClient: { id: 'o', user: { id: 'u2', email: 'b@test.ci', fullName: 'Moussa Traoré' }, details: null },
    tenant: {
      id: 'agency-1',
      name: 'Agence Test',
      city: 'Abidjan',
      address: 'Cocody',
      contactPhone: '',
      contactEmail: ''
    }
  };
  const installment = (kind: string) => ({
    id: 'inst-1',
    kind,
    period_year: 2026,
    period_month: 6,
    due_date: new Date(2026, 5, 5),
    status: 'PAID',
    currency: 'FCFA',
    amount_rent: 120000,
    amount_service: 0,
    amount_other_fees: 0,
    penalty_amount: 0,
    amount_paid: 120000
  });
  const payment = (kind: string) => ({
    id: 'bbbbbbbb-1111-2222-3333-444444444444',
    lease_id: lease.id,
    method: 'CASH',
    currency: 'FCFA',
    amount: 120000,
    psp_reference: null,
    psp_transaction_id: null,
    initiated_at: new Date(2026, 5, 7),
    succeeded_at: new Date(2026, 5, 8),
    lease,
    renterClient: null,
    allocations: [{ installment_id: 'inst-1', amount: 120000, installment: installment(kind) }]
  });

  it("échéance OCCUPANCY_INDEMNITY : titrée « Indemnité d'occupation »", async () => {
    rentalPaymentFindFirst.mockResolvedValue(payment('OCCUPANCY_INDEMNITY'));
    rentalInstallmentFindFirst.mockResolvedValue(installment('OCCUPANCY_INDEMNITY'));
    const context = await buildRentReceiptContext('agency-1', 'pay-1');
    expect(context.TITRE_DOCUMENT).toBe("Indemnité d'occupation");
    expect(context.NATURE_REGLEMENT).toBe("Indemnité d'occupation");
  });

  it('échéance de loyer : contexte inchangé (aucune clé ajoutée)', async () => {
    rentalPaymentFindFirst.mockResolvedValue(payment('RENT'));
    rentalInstallmentFindFirst.mockResolvedValue(installment('RENT'));
    const context = await buildRentReceiptContext('agency-1', 'pay-1');
    expect(context).not.toHaveProperty('TITRE_DOCUMENT');
    expect(context).not.toHaveProperty('NATURE_REGLEMENT');
  });
});
