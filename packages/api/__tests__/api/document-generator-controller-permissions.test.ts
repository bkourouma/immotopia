import type { NextFunction, Request, Response } from 'express';

/**
 * Droits INTERNES par type (`viewPermission`, `voidPermission`) appliqués par le contrôleur :
 * historique et téléchargement exigent requiredPermission ET viewPermission ; l'annulation exige
 * en plus voidPermission. Service d'historique et permissions simulés : on contrôle les listes de
 * types transmises au service.
 */

jest.mock('../../src/services/permission-service', () => ({ getUserPermissions: jest.fn() }));
jest.mock('../../src/services/document-generator/generated-document-service', () => ({
  assertCanUseType: jest.fn(),
  generateDocumentForType: jest.fn(),
  getGeneratedDocumentFile: jest.fn(),
  listGeneratedDocuments: jest.fn(),
  voidGeneratedDocument: jest.fn()
}));
jest.mock('../../src/services/document-generator/entity-resolvers', () => ({ listEntities: jest.fn() }));
jest.mock('../../src/services/document-generator/prefill', () => ({ prefillFor: jest.fn() }));

import { getUserPermissions } from '../../src/services/permission-service';
import {
  getGeneratedDocumentFile,
  listGeneratedDocuments,
  voidGeneratedDocument
} from '../../src/services/document-generator/generated-document-service';
import {
  downloadHistoryHandler,
  listHistoryHandler,
  voidHistoryHandler
} from '../../src/controllers/document-generator-controller';

const mockPerms = getUserPermissions as jest.Mock;
const mockList = listGeneratedDocuments as jest.Mock;
const mockFile = getGeneratedDocumentFile as jest.Mock;
const mockVoid = voidGeneratedDocument as jest.Mock;

const DOC_ID = '11111111-1111-4111-8111-111111111111';

const RENTAL_TYPES = ['lease-habitation', 'lease-commercial', 'rent-receipt', 'rent-statement', 'lease-notice-tenant'];

function call(handler: (req: Request, res: Response, next: NextFunction) => unknown, req: Record<string, unknown>) {
  const res = { json: jest.fn(), setHeader: jest.fn(), send: jest.fn() } as unknown as Response;
  const next = jest.fn();
  const full = {
    user: { userId: 'user-1' },
    tenantContext: { tenantId: 'tenant-A' },
    params: {},
    query: {},
    ...req
  } as unknown as Request;
  return Promise.resolve(handler(full, res, next)).then(() => ({ res, next }));
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue({ items: [], page: 1, pageSize: 20, total: 0, totalPages: 0 });
});

describe('historique : GENERATE sans VIEW', () => {
  it('les types locatifs sont absents de la liste transmise au service', async () => {
    mockPerms.mockResolvedValue(['DOCUMENT_GENERATOR_USE', 'RENTAL_DOCUMENTS_GENERATE']);
    await call(listHistoryHandler, {});
    const { typeKeys } = mockList.mock.calls[0][1];
    for (const key of RENTAL_TYPES) expect(typeKeys).not.toContain(key);
  });

  it('avec GENERATE et VIEW, les types locatifs sont listés', async () => {
    mockPerms.mockResolvedValue(['DOCUMENT_GENERATOR_USE', 'RENTAL_DOCUMENTS_GENERATE', 'RENTAL_DOCUMENTS_VIEW']);
    await call(listHistoryHandler, {});
    expect(mockList.mock.calls[0][1].typeKeys).toEqual(expect.arrayContaining(RENTAL_TYPES));
  });

  it('VIEW sans GENERATE : toujours absent (les deux sont exigés)', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_VIEW']);
    await call(listHistoryHandler, {});
    expect(mockList.mock.calls[0][1].typeKeys).toEqual([]);
  });

  it('la fiche d’intervention exige MAINTENANCE_ADMIN', async () => {
    mockPerms.mockResolvedValue(['MAINTENANCE_ADMIN']);
    await call(listHistoryHandler, {});
    expect(mockList.mock.calls[0][1].typeKeys).toContain('intervention-sheet');
  });
});

describe('téléchargement : types transmis au service', () => {
  it('GENERATE sans VIEW : le type du document n’est pas autorisé (le service répond 404)', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE']);
    mockFile.mockResolvedValue({ buffer: Buffer.from('x'), mimeType: 'application/pdf', filename: 'a.pdf' });
    await call(downloadHistoryHandler, { params: { id: DOC_ID } });
    expect(mockFile.mock.calls[0][2]).not.toContain('rent-receipt');
  });

  it('avec les deux droits, le type est autorisé', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', 'RENTAL_DOCUMENTS_VIEW']);
    mockFile.mockResolvedValue({ buffer: Buffer.from('x'), mimeType: 'application/pdf', filename: 'a.pdf' });
    await call(downloadHistoryHandler, { params: { id: DOC_ID } });
    expect(mockFile.mock.calls[0][2]).toContain('rent-receipt');
  });
});

describe('annulation : voidPermission', () => {
  beforeEach(() => mockVoid.mockResolvedValue({ id: DOC_ID, status: 'VOID', voidedAt: new Date() }));

  it('sans RENTAL_DOCUMENTS_EDIT : le type locatif est lisible mais non annulable', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', 'RENTAL_DOCUMENTS_VIEW']);
    await call(voidHistoryHandler, { params: { id: DOC_ID } });
    const { viewable, voidable } = mockVoid.mock.calls[0][2];
    expect(viewable).toContain('rent-receipt');
    expect(voidable).not.toContain('rent-receipt');
  });

  it('avec RENTAL_DOCUMENTS_EDIT : annulable', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', 'RENTAL_DOCUMENTS_VIEW', 'RENTAL_DOCUMENTS_EDIT']);
    await call(voidHistoryHandler, { params: { id: DOC_ID } });
    expect(mockVoid.mock.calls[0][2].voidable).toEqual(expect.arrayContaining(RENTAL_TYPES));
  });

  it('type sans voidPermission : requiredPermission suffit (fiche d’intervention)', async () => {
    mockPerms.mockResolvedValue(['MAINTENANCE_ADMIN']);
    await call(voidHistoryHandler, { params: { id: DOC_ID } });
    expect(mockVoid.mock.calls[0][2].voidable).toContain('intervention-sheet');
  });
});
