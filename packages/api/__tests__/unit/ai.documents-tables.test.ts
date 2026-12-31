/**
 * Listes de documents d'un bail ou d'un bien : au-delà de 10 (ou avec offset),
 * tableau paginé borné à l'agence ET à l'objet, avec des libellés et non des
 * codes. Prisma et les services sont remplacés.
 */
const mockPrisma = {
  rentalLease: { findFirst: jest.fn() },
  rentalDocument: { findMany: jest.fn(), count: jest.fn() },
  propertyDocument: { findMany: jest.fn(), count: jest.fn() },
  property: { findFirst: jest.fn() }
};
const mockListDocuments = jest.fn();
const mockGetDocuments = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/rental-document-service', () => ({
  listDocuments: (...a: unknown[]) => mockListDocuments(...a)
}));
jest.mock('../../src/services/property-document-service', () => ({
  getDocuments: (...a: unknown[]) => mockGetDocuments(...a)
}));

import { PropertyDocumentType, RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import { NotFoundError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext, CopilotToolOutcome } from '../../src/lib/ai/contracts';
import { listLeaseDocumentsTool } from '../../src/lib/ai/tools/list-lease-documents';
import { listPropertyDocumentsTool } from '../../src/lib/ai/tools/list-property-documents';

const TENANT = 'tenant-a';
const LEASE_ID = '11111111-1111-4111-8111-111111111111';
const PROPERTY_ID = '22222222-2222-4222-8222-222222222222';
const FOREIGN_ID = '99999999-9999-4999-8999-999999999999';

const ctx = (): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(['RENTAL_DOCUMENTS_VIEW', 'PROPERTIES_VIEW']),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

const artifactOf = (result: CopilotToolOutcome) => {
  if (result.uiEvent?.type !== 'artifact' || result.uiEvent.artifact.kind !== 'table') throw new Error('sans tableau');
  return result.uiEvent.artifact;
};

const rentalDocs = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const types = Object.values(RentalDocumentType);
    const statuses = Object.values(RentalDocumentStatus);
    return {
      id: `d-${i}`,
      type: types[i % types.length],
      status: statuses[i % statuses.length],
      document_number: null,
      title: null,
      issued_at: null,
      created_at: new Date('2026-01-01T00:00:00Z'),
      lease: { id: LEASE_ID, lease_number: 'L-1', tenant_id: TENANT }
    };
  });

const propertyDocs = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const types = Object.values(PropertyDocumentType);
    return {
      id: `pd-${i}`,
      documentType: types[i % types.length],
      fileName: `piece-${i}.pdf`,
      expirationDate: i % 2 ? new Date('2020-01-01T00:00:00Z') : null,
      createdAt: new Date('2026-01-02T00:00:00Z'),
      property: { id: PROPERTY_ID, title: 'Villa' }
    };
  });

/** Aucune cellule ne doit être un code d'enum (`RENT_QUITTANCE`, `VALID`, `OTHER`…). */
const expectNoRawCode = (rows: Array<Record<string, unknown>>) => {
  const codes = new Set<string>([
    ...Object.values(RentalDocumentType),
    ...Object.values(RentalDocumentStatus),
    ...Object.values(PropertyDocumentType),
    'VALID',
    'EXPIRED'
  ]);
  for (const row of rows) {
    for (const value of Object.values(row)) expect(codes.has(String(value))).toBe(false);
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.rentalLease.findFirst.mockResolvedValue({
    id: LEASE_ID,
    lease_number: 'L-1',
    currency: 'XOF',
    property: null,
    primaryRenter: null
  });
  mockPrisma.property.findFirst.mockResolvedValue({ id: PROPERTY_ID, tenantId: TENANT });
});

describe('documents d’un bail', () => {
  it('au-delà de 10 : tableau complet borné à l’agence et au bail, sans code brut', async () => {
    mockListDocuments.mockResolvedValue({ data: [], pagination: { total: 45 } });
    mockPrisma.rentalDocument.findMany.mockResolvedValue(rentalDocs(45));
    mockPrisma.rentalDocument.count.mockResolvedValue(45);
    const context = ctx();
    const result = await listLeaseDocumentsTool.execute({ leaseId: LEASE_ID }, context);

    const where = { tenant_id: TENANT, lease_id: LEASE_ID };
    expect(mockPrisma.rentalDocument.findMany.mock.calls[0][0].where).toEqual(where);
    expect(mockPrisma.rentalDocument.count.mock.calls[0][0].where).toEqual(where);
    const artifact = artifactOf(result);
    expect(artifact.rows).toHaveLength(45);
    expect(artifact.page).toEqual({ total: 45, offset: 0 });
    expect(artifact.truncated).toBe(false);
    expectNoRawCode(artifact.rows);
    expectNoRawCode(result.modelResult.items as Array<Record<string, unknown>>);
    expect(result.modelResult).toMatchObject({ total: 45, displayed: 45, leaseNumber: 'L-1' });
    expect([...context.seenLeaseIds]).toEqual([LEASE_ID]);
  });

  it('respecte offset, avec le type demandé', async () => {
    mockPrisma.rentalDocument.findMany.mockResolvedValue(rentalDocs(5));
    mockPrisma.rentalDocument.count.mockResolvedValue(8);
    const result = await listLeaseDocumentsTool.execute({ leaseId: LEASE_ID, offset: 3, type: 'RENT_RECEIPT' }, ctx());

    const args = mockPrisma.rentalDocument.findMany.mock.calls[0][0];
    expect(args.skip).toBe(3);
    expect(args.where).toEqual({ tenant_id: TENANT, lease_id: LEASE_ID, type: 'RENT_RECEIPT' });
    expect(artifactOf(result).page).toEqual({ total: 8, offset: 3 });
    expect(mockListDocuments).not.toHaveBeenCalled();
  });

  it('à 10 ou moins : cartes, avec leurs codes', async () => {
    mockListDocuments.mockResolvedValue({ data: rentalDocs(10), pagination: { total: 10 } });
    const result = await listLeaseDocumentsTool.execute({ leaseId: LEASE_ID }, ctx());

    expect(result.uiEvent).toMatchObject({ type: 'document_list', scope: 'lease' });
    expect(result.modelResult).toMatchObject({ total: 10, truncated: false });
    expect(mockPrisma.rentalDocument.findMany).not.toHaveBeenCalled();
  });

  it('refuse le bail d’une autre agence', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue(null);
    await expect(listLeaseDocumentsTool.execute({ leaseId: FOREIGN_ID, offset: 5 }, ctx())).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(mockPrisma.rentalDocument.findMany).not.toHaveBeenCalled();
  });
});

describe('documents d’un bien', () => {
  it('au-delà de 10 : tableau borné à l’agence et au bien, sans code brut', async () => {
    mockGetDocuments.mockResolvedValue(propertyDocs(45));
    mockPrisma.propertyDocument.findMany.mockResolvedValue(propertyDocs(45));
    mockPrisma.propertyDocument.count.mockResolvedValue(45);
    const result = await listPropertyDocumentsTool.execute({ propertyId: PROPERTY_ID }, ctx());

    const { where } = mockPrisma.propertyDocument.findMany.mock.calls[0][0];
    expect(where).toMatchObject({ tenantId: TENANT, propertyId: PROPERTY_ID, property: { tenantId: TENANT } });
    expect(mockPrisma.propertyDocument.count.mock.calls[0][0].where).toEqual(where);
    const artifact = artifactOf(result);
    expect(artifact.rows).toHaveLength(45);
    expect(artifact.page).toEqual({ total: 45, offset: 0 });
    expectNoRawCode(artifact.rows);
    expectNoRawCode(result.modelResult.items as Array<Record<string, unknown>>);
  });

  it('respecte offset et includeExpired', async () => {
    mockPrisma.propertyDocument.findMany.mockResolvedValue(propertyDocs(2));
    mockPrisma.propertyDocument.count.mockResolvedValue(12);
    await listPropertyDocumentsTool.execute({ propertyId: PROPERTY_ID, offset: 10, includeExpired: false }, ctx());

    const args = mockPrisma.propertyDocument.findMany.mock.calls[0][0];
    expect(args.skip).toBe(10);
    expect(args.where.propertyId).toBe(PROPERTY_ID);
    expect(args.where.OR).toHaveLength(2);
    expect(mockGetDocuments).not.toHaveBeenCalled();
  });

  it('à 10 ou moins : cartes', async () => {
    mockGetDocuments.mockResolvedValue(propertyDocs(10));
    const result = await listPropertyDocumentsTool.execute({ propertyId: PROPERTY_ID }, ctx());

    expect(result.uiEvent).toMatchObject({ type: 'document_list', scope: 'property' });
    expect(mockPrisma.propertyDocument.findMany).not.toHaveBeenCalled();
  });

  it('refuse le bien d’une autre agence', async () => {
    mockPrisma.property.findFirst.mockResolvedValue(null);
    await expect(
      listPropertyDocumentsTool.execute({ propertyId: FOREIGN_ID, offset: 5 }, ctx())
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(mockPrisma.propertyDocument.findMany).not.toHaveBeenCalled();
  });
});
