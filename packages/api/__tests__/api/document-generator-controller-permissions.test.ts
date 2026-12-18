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
import { listEntities } from '../../src/services/document-generator/entity-resolvers';
import { getDefinitions } from '../../src/services/document-generator/registry';
import {
  generateDocumentForType,
  getGeneratedDocumentFile,
  listGeneratedDocuments,
  voidGeneratedDocument
} from '../../src/services/document-generator/generated-document-service';
import {
  downloadHistoryHandler,
  generateHandler,
  listEntitiesHandler,
  listHistoryHandler,
  voidHistoryHandler
} from '../../src/controllers/document-generator-controller';

const mockPerms = getUserPermissions as jest.Mock;
const mockList = listGeneratedDocuments as jest.Mock;
const mockFile = getGeneratedDocumentFile as jest.Mock;
const mockVoid = voidGeneratedDocument as jest.Mock;
const mockListEntities = listEntities as jest.Mock;
const mockGenerate = generateDocumentForType as jest.Mock;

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

describe('historique : voidableTypeKeys transmis au service', () => {
  it('sans RENTAL_DOCUMENTS_EDIT : types locatifs lisibles mais non annulables', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', 'RENTAL_DOCUMENTS_VIEW']);
    await call(listHistoryHandler, {});
    const query = mockList.mock.calls[0][1];
    expect(query.typeKeys).toContain('rent-receipt');
    expect(query.voidableTypeKeys).not.toContain('rent-receipt');
  });

  it('avec RENTAL_DOCUMENTS_EDIT : annulables', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', 'RENTAL_DOCUMENTS_VIEW', 'RENTAL_DOCUMENTS_EDIT']);
    await call(listHistoryHandler, {});
    expect(mockList.mock.calls[0][1].voidableTypeKeys).toContain('rent-receipt');
  });
});

describe('liste d’entités : permission de lecture du module', () => {
  beforeEach(() => mockListEntities.mockResolvedValue([]));

  it.each([
    ['property', 'PROPERTIES_VIEW'],
    ['lease', 'RENTAL_LEASES_VIEW']
  ])('%s : la permission du type seule donne 403, avec %s la liste passe', async (entity, readPermission) => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE']);
    const denied = await call(listEntitiesHandler, { params: { entity } });
    expect(denied.next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
    expect(mockListEntities).not.toHaveBeenCalled();

    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', readPermission]);
    const allowed = await call(listEntitiesHandler, { params: { entity } });
    expect(allowed.next).not.toHaveBeenCalled();
    expect(mockListEntities).toHaveBeenCalledTimes(1);
  });

  it('lecture du module sans permission de type : 403', async () => {
    mockPerms.mockResolvedValue(['RENTAL_LEASES_VIEW']);
    const { next } = await call(listEntitiesHandler, { params: { entity: 'lease' } });
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
    expect(mockListEntities).not.toHaveBeenCalled();
  });

  it('entité sans mapping (owner) : la permission propre du type suffit, comportement inchangé', async () => {
    const def = getDefinitions().find(d => d.steps.some(step => step.kind === 'entity' && step.entity === 'owner'));
    expect(def).toBeDefined();
    mockPerms.mockResolvedValue([def!.requiredPermission]);
    const { next } = await call(listEntitiesHandler, { params: { entity: 'owner' } });
    expect(next).not.toHaveBeenCalled();
    expect(mockListEntities).toHaveBeenCalledTimes(1);
  });

  it('permissions lues une seule fois par requête', async () => {
    mockPerms.mockResolvedValue(['RENTAL_DOCUMENTS_GENERATE', 'PROPERTIES_VIEW']);
    await call(listEntitiesHandler, { params: { entity: 'property' } });
    expect(mockPerms).toHaveBeenCalledTimes(1);
  });
});

describe('génération : entités et valeurs', () => {
  beforeEach(() => mockGenerate.mockResolvedValue({ id: 'x' }));
  const body = (extra: Record<string, unknown>) => ({ body: { typeKey: 'rent-receipt', format: 'pdf', ...extra } });

  it.each([[['a']], ['chaîne'], [42]])('entities non objet (%p) : 400', async entities => {
    const { next } = await call(generateHandler, body({ entities }));
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it.each([[['a']], ['chaîne'], [42]])('values non objet (%p) : 400', async values => {
    const { next } = await call(generateHandler, body({ values }));
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it.each([[42], [['t']], [{ a: 1 }], [true]])('title non texte (%p) : 400 « Titre invalide. »', async title => {
    const { next } = await call(generateHandler, body({ title }));
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400, message: 'Titre invalide.' });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('entities et values absents : {} transmis au service', async () => {
    await call(generateHandler, body({}));
    expect(mockGenerate.mock.calls[0][1]).toMatchObject({ entities: {}, values: {} });
  });
});
