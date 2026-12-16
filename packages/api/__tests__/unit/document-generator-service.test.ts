import * as path from 'path';
import { createHash } from 'crypto';

/**
 * Service d'historique du générateur de documents : numérotation, écriture du fichier puis de la
 * ligne, nettoyage de l'orphelin, isolation d'agence, permission par type, annulation (VOID),
 * filtre d'historique par types permis, délégation au service DOCX existant. Pas de base ni de disque.
 */

const mockPrisma = {
  $queryRaw: jest.fn(),
  property: { findMany: jest.fn() },
  rentalDocument: { deleteMany: jest.fn() },
  generatedDocument: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    updateMany: jest.fn()
  }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

const mockFs = { mkdir: jest.fn(), writeFile: jest.fn(), unlink: jest.fn(), readFile: jest.fn() };
jest.mock('fs/promises', () => mockFs);

jest.mock('../../src/utils/assets-paths', () => {
  const nodePath = jest.requireActual('path');
  return {
    getGeneratedDocumentDir: (tenantId: string, docType: string, year: number, month: number) =>
      nodePath.join('/store', 'generated_documents', tenantId, docType, String(year), String(month).padStart(2, '0')),
    getGeneratedDocumentsDir: () => nodePath.resolve('/store/generated_documents'),
    getLegacyGeneratedDocumentsDir: () => nodePath.resolve('/legacy/generated_documents'),
    isInsideDir: (filePath: string, base: string) => {
      const rel = nodePath.relative(nodePath.resolve(base), nodePath.resolve(filePath));
      return rel === '' || (!rel.startsWith('..') && !nodePath.isAbsolute(rel));
    }
  };
});

jest.mock('../../src/services/document-number-lock', () => ({
  withDocumentNumberLock: jest.fn(async (_key: string, fn: () => Promise<unknown>) => fn())
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/permission-service', () => ({ hasPermission: jest.fn() }));
jest.mock('../../src/services/docx-renderer', () => ({
  calculateHash: (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex')
}));
jest.mock('../../src/services/document-generation-service', () => ({
  generateDocument: jest.fn(),
  getDocumentFile: jest.fn(),
  resolveLeaseDocumentType: jest.fn()
}));
jest.mock('../../src/services/document-generator/engine', () => ({ renderEngineDocument: jest.fn() }));
jest.mock('../../src/services/document-generator/entity-resolvers', () => ({ resolveEntities: jest.fn() }));
jest.mock('../../src/services/document-generator/prefill', () => ({ buildGeneratorContext: jest.fn() }));
jest.mock('../../src/services/document-generator/registry', () => ({ getDefinition: jest.fn() }));

import { logAuditEvent } from '../../src/services/audit-service';
import { hasPermission } from '../../src/services/permission-service';
import { withDocumentNumberLock } from '../../src/services/document-number-lock';
import {
  generateDocument,
  getDocumentFile,
  resolveLeaseDocumentType
} from '../../src/services/document-generation-service';
import { renderEngineDocument } from '../../src/services/document-generator/engine';
import { resolveEntities } from '../../src/services/document-generator/entity-resolvers';
import { buildGeneratorContext } from '../../src/services/document-generator/prefill';
import { getDefinition } from '../../src/services/document-generator/registry';
import {
  formatGeneratedNumber,
  generateDocumentForType,
  getGeneratedDocumentFile,
  listGeneratedDocuments,
  voidGeneratedDocument
} from '../../src/services/document-generator/generated-document-service';
import { ForbiddenError, NotFoundError } from '../../src/middleware/error-middleware';
import type { DocumentDefinition } from '../../src/services/document-generator/types';

const TENANT = 'tenant-A';
const ACTOR = { tenantId: TENANT, userId: 'user-1' };
const LEASE_ID = '11111111-1111-4111-8111-111111111111';
const PROPERTY_ID = '22222222-2222-4222-8222-222222222222';

const engineDef: DocumentDefinition = {
  key: 'notice-test',
  categoryKey: 'locatif',
  label: 'Avis de test',
  description: 'Avis',
  keywords: [],
  requiredPermission: 'RENTAL_DOCUMENTS_GENERATE',
  steps: [
    { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: true },
    {
      kind: 'form',
      key: 'form',
      label: 'Saisie',
      fields: [{ key: 'note', label: 'Note', type: 'text', required: true }]
    }
  ],
  formats: ['pdf', 'docx'],
  source: 'engine',
  template: { title: 'Avis {{number}}', sections: [] }
};

const builtinDef: DocumentDefinition = {
  key: 'lease-test',
  categoryKey: 'locatif',
  label: 'Bail de test',
  description: 'Bail',
  keywords: [],
  requiredPermission: 'RENTAL_DOCUMENTS_GENERATE',
  steps: [
    { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
    {
      kind: 'form',
      key: 'period',
      label: 'Période',
      fields: [
        { key: 'from', label: 'Du', type: 'date' },
        { key: 'to', label: 'Au', type: 'date' }
      ]
    }
  ],
  formats: ['docx'],
  source: 'builtin-docx-template',
  builtin: { docType: 'RENT_STATEMENT', leaseStepKey: 'lease', params: { startDate: 'from', endDate: 'to' } }
};

const mockedGetDefinition = getDefinition as jest.Mock;
const mockedHas = hasPermission as jest.Mock;
const mockedResolve = resolveEntities as jest.Mock;
const mockedRender = renderEngineDocument as jest.Mock;
const mockedContext = buildGeneratorContext as jest.Mock;
const mockedLock = withDocumentNumberLock as jest.Mock;
const mockedGenerate = generateDocument as jest.Mock;
const mockedGetFile = getDocumentFile as jest.Mock;
const mockedLeaseType = resolveLeaseDocumentType as jest.Mock;
const mockedAudit = logAuditEvent as jest.Mock;

const year = new Date().getFullYear();
const PDF = Buffer.from('%PDF-fake');

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetDefinition.mockReturnValue(engineDef);
  mockedHas.mockResolvedValue(true);
  mockedResolve.mockResolvedValue({ property: { kind: 'property', id: PROPERTY_ID, record: { id: PROPERTY_ID } } });
  mockedContext.mockResolvedValue({ agency: { name: 'Agence' } });
  mockedRender.mockResolvedValue({
    buffer: PDF,
    mimeType: 'application/pdf',
    extension: 'pdf',
    title: 'Avis DG'
  });
  mockPrisma.generatedDocument.findMany.mockResolvedValue([]);
  mockPrisma.$queryRaw.mockResolvedValue([{ max: null }]);
  mockPrisma.property.findMany.mockResolvedValue([]);
  mockPrisma.rentalDocument.deleteMany.mockResolvedValue({ count: 1 });
  mockPrisma.generatedDocument.create.mockImplementation(async ({ data }: any) => ({
    id: 'doc-1',
    number: data.number,
    title: data.title,
    format: data.format
  }));
  mockFs.mkdir.mockResolvedValue(undefined);
  mockFs.writeFile.mockResolvedValue(undefined);
  mockFs.unlink.mockResolvedValue(undefined);
});

const request = {
  typeKey: 'notice-test',
  entities: { property: PROPERTY_ID },
  values: { note: 'ok' },
  format: 'pdf' as const
};

describe('numérotation', () => {
  it('formate DG-AAAA-NNNN', () => {
    expect(formatGeneratedNumber(2026, 7)).toBe('DG-2026-0007');
    expect(formatGeneratedNumber(2026, 12345)).toBe('DG-2026-12345');
  });

  it('premier numéro de l’année : 0001, et la clé du verrou est par agence et par année', async () => {
    const result = await generateDocumentForType(ACTOR, request);
    expect(result.number).toBe(`DG-${year}-0001`);
    expect(mockedLock).toHaveBeenCalledWith(`generated-document:${TENANT}:${year}`, expect.any(Function));
  });

  it('suit le plus grand suffixe existant (lecture bornée, filtrée par agence)', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ max: BigInt(12) }]);
    const result = await generateDocumentForType(ACTOR, request);
    expect(result.number).toBe(`DG-${year}-0013`);
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(mockPrisma.generatedDocument.findMany).not.toHaveBeenCalled();
    const sql = mockPrisma.$queryRaw.mock.calls[0][0];
    expect(sql.values).toEqual(expect.arrayContaining([TENANT, `DG-${year}-%`]));
  });

  it('type la position de `substring` en entier (PostgreSQL refuse un paramètre bigint)', async () => {
    await generateDocumentForType(ACTOR, request);
    const sql = mockPrisma.$queryRaw.mock.calls[0][0];
    // Sans CAST, Prisma lie le paramètre en bigint : « substring(text, bigint) n'existe pas ».
    expect(sql.strings.join('?')).toContain('substring("number" FROM CAST(');
    expect(sql.strings.join('?')).not.toMatch(/FROM\s*\?\s*\)/);
  });

  it.each([
    [9999, `DG-${year}-10000`],
    [10000, `DG-${year}-10001`]
  ])('après %i : %s (numérique, pas lexicographique)', async (max, expected) => {
    mockPrisma.$queryRaw.mockResolvedValue([{ max: BigInt(max) }]);
    const result = await generateDocumentForType(ACTOR, request);
    expect(result.number).toBe(expected);
  });
});

describe('collision de numéro (P2002)', () => {
  const p2002 = () =>
    Object.assign(new Error('Unique constraint'), { code: 'P2002', meta: { target: ['tenantId', 'number'] } });
  const leaseResolved = { lease: { kind: 'lease', id: LEASE_ID, record: { id: LEASE_ID, property_id: PROPERTY_ID } } };

  it('une collision puis succès : numéro recalculé, fichier réécrit, orphelin supprimé', async () => {
    mockPrisma.$queryRaw.mockResolvedValueOnce([{ max: null }]).mockResolvedValueOnce([{ max: BigInt(1) }]);
    mockPrisma.generatedDocument.create.mockRejectedValueOnce(p2002());
    const result = await generateDocumentForType(ACTOR, request);
    expect(result.number).toBe(`DG-${year}-0002`);
    expect(mockFs.writeFile).toHaveBeenCalledTimes(2);
    expect(mockFs.unlink).toHaveBeenCalledTimes(1);
    expect(mockedRender).toHaveBeenCalledTimes(2);
  });

  it('deux collisions : ConflictError 409, deux fichiers supprimés', async () => {
    mockPrisma.generatedDocument.create.mockRejectedValue(p2002());
    await expect(generateDocumentForType(ACTOR, request)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.generatedDocument.create).toHaveBeenCalledTimes(2);
    expect(mockFs.unlink).toHaveBeenCalledTimes(2);
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it('une erreur autre que P2002 : propagée sans nouvelle tentative', async () => {
    mockPrisma.generatedDocument.create.mockRejectedValue(new Error('boom'));
    await expect(generateDocumentForType(ACTOR, request)).rejects.toThrow('boom');
    expect(mockPrisma.generatedDocument.create).toHaveBeenCalledTimes(1);
  });

  describe('chemin builtin', () => {
    beforeEach(() => {
      mockedGetDefinition.mockReturnValue(builtinDef);
      mockedResolve.mockResolvedValue(leaseResolved);
      mockedGenerate.mockResolvedValue({
        id: 'rental-1',
        file_path: '/legacy/generated_documents/t/x.docx',
        title: 'R'
      });
      mockedGetFile.mockResolvedValue(Buffer.from('PK'));
    });
    const builtinRequest = {
      typeKey: 'lease-test',
      entities: { lease: LEASE_ID },
      values: { from: '2026-01-01', to: '2026-03-31' },
      format: 'docx' as const
    };

    it('collision puis succès : un seul RentalDocument créé, aucun nettoyage', async () => {
      mockPrisma.generatedDocument.create.mockRejectedValueOnce(p2002());
      const result = await generateDocumentForType(ACTOR, builtinRequest);
      expect(result.id).toBe('doc-1');
      expect(mockedGenerate).toHaveBeenCalledTimes(1);
      expect(mockPrisma.rentalDocument.deleteMany).not.toHaveBeenCalled();
      expect(mockFs.unlink).not.toHaveBeenCalled();
    });

    it('échec définitif : RentalDocument supprimé (filtré agence), fichier physique conservé', async () => {
      mockPrisma.generatedDocument.create.mockRejectedValue(new Error('boom'));
      await expect(generateDocumentForType(ACTOR, builtinRequest)).rejects.toThrow('boom');
      expect(mockPrisma.rentalDocument.deleteMany).toHaveBeenCalledTimes(1);
      expect(mockPrisma.rentalDocument.deleteMany).toHaveBeenCalledWith({
        where: { id: 'rental-1', tenant_id: TENANT }
      });
      expect(mockFs.unlink).not.toHaveBeenCalled();
    });

    it('deux collisions : ConflictError et RentalDocument nettoyé une seule fois', async () => {
      mockPrisma.generatedDocument.create.mockRejectedValue(p2002());
      await expect(generateDocumentForType(ACTOR, builtinRequest)).rejects.toMatchObject({ statusCode: 409 });
      expect(mockPrisma.rentalDocument.deleteMany).toHaveBeenCalledTimes(1);
    });

    it('échec du nettoyage : l’erreur d’origine n’est pas masquée', async () => {
      mockPrisma.generatedDocument.create.mockRejectedValue(new Error('boom'));
      mockPrisma.rentalDocument.deleteMany.mockRejectedValue(new Error('cleanup failed'));
      await expect(generateDocumentForType(ACTOR, builtinRequest)).rejects.toThrow('boom');
    });
  });
});

describe('génération engine', () => {
  it('écrit le fichier (nom serveur) puis crée la ligne avec hash, entités et valeurs', async () => {
    const result = await generateDocumentForType(ACTOR, { ...request, title: '  Mon avis  ' });

    expect(mockedRender).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'pdf',
        tenantId: TENANT,
        number: `DG-${year}-0001`,
        titleOverride: 'Mon avis',
        scope: expect.objectContaining({ values: { note: 'ok' }, agency: { name: 'Agence' } })
      })
    );
    const writtenPath = mockFs.writeFile.mock.calls[0][0] as string;
    expect(path.basename(writtenPath)).toBe(`DG-${year}-0001.pdf`);
    expect(writtenPath).toContain(path.join('generated_documents', TENANT, 'generated-documents'));
    expect(mockFs.writeFile.mock.invocationCallOrder[0]).toBeLessThan(
      mockPrisma.generatedDocument.create.mock.invocationCallOrder[0]
    );

    const data = mockPrisma.generatedDocument.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT,
      createdByUserId: 'user-1',
      typeKey: 'notice-test',
      categoryKey: 'locatif',
      format: 'pdf',
      mimeType: 'application/pdf',
      filePath: writtenPath,
      fileHash: createHash('sha256').update(PDF).digest('hex'),
      fileSize: PDF.length,
      propertyId: PROPERTY_ID,
      entities: { property: PROPERTY_ID },
      values: { note: 'ok' }
    });
    expect(result).toEqual({
      id: 'doc-1',
      number: `DG-${year}-0001`,
      title: 'Avis DG',
      format: 'pdf',
      downloadUrl: `/tenants/${TENANT}/document-generator/history/doc-1/download`
    });
    expect(mockedAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: TENANT,
        actionKey: 'DOCUMENT_GENERATED',
        entityType: 'GENERATED_DOCUMENT',
        entityId: 'doc-1'
      })
    );
  });

  it('supprime le fichier orphelin si l’insertion échoue, puis propage l’erreur', async () => {
    mockPrisma.generatedDocument.create.mockRejectedValue(new Error('unique violation'));
    await expect(generateDocumentForType(ACTOR, request)).rejects.toThrow('unique violation');
    expect(mockFs.unlink).toHaveBeenCalledWith(mockFs.writeFile.mock.calls[0][0]);
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it('entité d’une autre agence : NotFoundError, rien n’est écrit ni rendu', async () => {
    mockedResolve.mockRejectedValue(new NotFoundError('Introuvable'));
    await expect(generateDocumentForType(ACTOR, request)).rejects.toBeInstanceOf(NotFoundError);
    expect(mockedResolve).toHaveBeenCalledWith(TENANT, engineDef, { property: PROPERTY_ID });
    expect(mockedRender).not.toHaveBeenCalled();
    expect(mockFs.writeFile).not.toHaveBeenCalled();
    expect(mockPrisma.generatedDocument.create).not.toHaveBeenCalled();
  });

  it('permission du type manquante : ForbiddenError (403), rien n’est lu ni écrit', async () => {
    mockedHas.mockResolvedValue(false);
    await expect(generateDocumentForType(ACTOR, request)).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockedHas).toHaveBeenCalledWith('user-1', 'RENTAL_DOCUMENTS_GENERATE', TENANT);
    expect(mockedResolve).not.toHaveBeenCalled();
    expect(mockFs.writeFile).not.toHaveBeenCalled();
  });

  it('refuse des valeurs invalides (400) avant toute résolution', async () => {
    await expect(generateDocumentForType(ACTOR, { ...request, values: {} })).rejects.toMatchObject({ statusCode: 400 });
    await expect(generateDocumentForType(ACTOR, { ...request, format: 'xls' as any })).rejects.toMatchObject({
      statusCode: 400
    });
    expect(mockedResolve).not.toHaveBeenCalled();
  });

  it('refuse un titre de plus de 200 caractères', async () => {
    await expect(generateDocumentForType(ACTOR, { ...request, title: 'x'.repeat(201) })).rejects.toMatchObject({
      statusCode: 400
    });
    expect(mockFs.writeFile).not.toHaveBeenCalled();
  });
});

describe('génération builtin (service DOCX existant)', () => {
  const leaseResolved = { lease: { kind: 'lease', id: LEASE_ID, record: { id: LEASE_ID, property_id: PROPERTY_ID } } };
  const docx = Buffer.from('PK-docx');
  const builtinRequest = {
    typeKey: 'lease-test',
    entities: { lease: LEASE_ID },
    values: { from: '2026-01-01', to: '2026-03-31' },
    format: 'docx' as const
  };

  beforeEach(() => {
    mockedGetDefinition.mockReturnValue(builtinDef);
    mockedResolve.mockResolvedValue(leaseResolved);
    mockedGenerate.mockResolvedValue({
      id: 'rental-1',
      file_path: '/legacy/generated_documents/t/x.docx',
      title: 'Relevé'
    });
    mockedGetFile.mockResolvedValue(docx);
  });

  it('appelle generateDocument avec les bons paramètres et crée l’entrée sans copier le fichier', async () => {
    const result = await generateDocumentForType(ACTOR, builtinRequest);

    expect(mockedGenerate).toHaveBeenCalledWith(
      TENANT,
      'RENT_STATEMENT',
      LEASE_ID,
      undefined,
      { startDate: new Date('2026-01-01'), endDate: new Date('2026-03-31') },
      'user-1',
      { title: undefined }
    );
    expect(mockedGetFile).toHaveBeenCalledWith(TENANT, 'rental-1');
    expect(mockFs.writeFile).not.toHaveBeenCalled();
    const data = mockPrisma.generatedDocument.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT,
      format: 'docx',
      rentalDocumentId: 'rental-1',
      filePath: '/legacy/generated_documents/t/x.docx',
      fileHash: createHash('sha256').update(docx).digest('hex'),
      fileSize: docx.length,
      leaseId: LEASE_ID,
      propertyId: PROPERTY_ID,
      number: `DG-${year}-0001`
    });
    expect(result.number).toBe(`DG-${year}-0001`);
  });

  it('un échec d’insertion ne supprime JAMAIS le fichier du RentalDocument', async () => {
    mockPrisma.generatedDocument.create.mockRejectedValue(new Error('boom'));
    await expect(generateDocumentForType(ACTOR, builtinRequest)).rejects.toThrow('boom');
    expect(mockFs.unlink).not.toHaveBeenCalled();
  });

  it('relevé : période obligatoire et fin >= début (400)', async () => {
    await expect(
      generateDocumentForType(ACTOR, { ...builtinRequest, values: { from: '2026-05-01', to: '2026-01-01' } })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(generateDocumentForType(ACTOR, { ...builtinRequest, values: {} })).rejects.toMatchObject({
      statusCode: 400
    });
    expect(mockedGenerate).not.toHaveBeenCalled();
  });

  it('LEASE_CONTRACT passe par resolveLeaseDocumentType', async () => {
    mockedGetDefinition.mockReturnValue({
      ...builtinDef,
      builtin: { docType: 'LEASE_CONTRACT', leaseStepKey: 'lease' }
    });
    mockedLeaseType.mockResolvedValue('LEASE_COMMERCIAL');
    await generateDocumentForType(ACTOR, builtinRequest);
    expect(mockedLeaseType).toHaveBeenCalledWith(TENANT, LEASE_ID);
    expect(mockedGenerate.mock.calls[0][1]).toBe('LEASE_COMMERCIAL');
  });
});

describe('historique', () => {
  it('filtre toujours par agence et par types permis, VOID compris', async () => {
    mockPrisma.generatedDocument.count.mockResolvedValue(45);
    mockPrisma.generatedDocument.findMany.mockResolvedValue([
      { id: 'a', status: 'VOID', createdBy: { id: 'u', fullName: 'Awa' } }
    ]);

    const page = await listGeneratedDocuments(TENANT, {
      typeKeys: ['t1', 't2'],
      voidableTypeKeys: [],
      page: 2,
      pageSize: 20
    });

    const args = mockPrisma.generatedDocument.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ tenantId: TENANT, typeKey: { in: ['t1', 't2'] } });
    expect(args.where.status).toBeUndefined();
    expect(args.skip).toBe(20);
    expect(args.take).toBe(20);
    expect(args.select.createdBy).toEqual({ select: { id: true, fullName: true } });
    expect(args.select.filePath).toBeUndefined();
    expect(mockPrisma.generatedDocument.count.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(page).toMatchObject({ total: 45, totalPages: 3, page: 2, pageSize: 20 });
    expect(page.items[0].downloadUrl).toBe(`/tenants/${TENANT}/document-generator/history/a/download`);
  });

  it('un typeKey non permis donne une liste vide sans lire la base', async () => {
    const page = await listGeneratedDocuments(TENANT, {
      typeKeys: ['t1'],
      voidableTypeKeys: [],
      typeKey: 'secret',
      page: 1,
      pageSize: 20
    });
    expect(page.items).toEqual([]);
    expect(mockPrisma.generatedDocument.findMany).not.toHaveBeenCalled();
  });

  it('applique le filtre bien dans la même clause tenant', async () => {
    mockPrisma.generatedDocument.count.mockResolvedValue(0);
    mockPrisma.generatedDocument.findMany.mockResolvedValue([]);
    await listGeneratedDocuments(TENANT, {
      typeKeys: ['t1'],
      voidableTypeKeys: [],
      typeKey: 't1',
      propertyId: 'p1',
      page: 1,
      pageSize: 10
    });
    expect(mockPrisma.generatedDocument.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      typeKey: 't1',
      propertyId: 'p1'
    });
  });
});

describe('historique : bien et annulation par ligne', () => {
  it('une seule requête bien, filtrée agence, et canVoid par type', async () => {
    mockPrisma.generatedDocument.count.mockResolvedValue(3);
    mockPrisma.generatedDocument.findMany.mockResolvedValue([
      { id: 'a', typeKey: 't1', propertyId: 'p1', createdBy: null },
      { id: 'b', typeKey: 't2', propertyId: 'p1', createdBy: null },
      { id: 'c', typeKey: 't1', propertyId: null, createdBy: null }
    ]);
    mockPrisma.property.findMany.mockResolvedValue([{ id: 'p1', title: 'Villa Cocody' }]);

    const page = await listGeneratedDocuments(TENANT, {
      typeKeys: ['t1', 't2'],
      voidableTypeKeys: ['t1'],
      page: 1,
      pageSize: 20
    });

    expect(mockPrisma.property.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.property.findMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT, id: { in: ['p1'] } },
      select: { id: true, title: true }
    });
    expect(page.items.map(i => [i.propertyLabel, i.canVoid])).toEqual([
      ['Villa Cocody', true],
      ['Villa Cocody', false],
      [null, true]
    ]);
  });

  it('bien introuvable dans l’agence : propertyLabel null ; aucun propertyId : aucune requête bien', async () => {
    mockPrisma.generatedDocument.count.mockResolvedValue(1);
    mockPrisma.generatedDocument.findMany.mockResolvedValue([
      { id: 'a', typeKey: 't1', propertyId: 'ailleurs', createdBy: null }
    ]);
    const first = await listGeneratedDocuments(TENANT, {
      typeKeys: ['t1'],
      voidableTypeKeys: [],
      page: 1,
      pageSize: 20
    });
    expect(first.items[0].propertyLabel).toBeNull();

    mockPrisma.property.findMany.mockClear();
    mockPrisma.generatedDocument.findMany.mockResolvedValue([
      { id: 'b', typeKey: 't1', propertyId: null, createdBy: null }
    ]);
    await listGeneratedDocuments(TENANT, { typeKeys: ['t1'], voidableTypeKeys: [], page: 1, pageSize: 20 });
    expect(mockPrisma.property.findMany).not.toHaveBeenCalled();
  });
});

describe('téléchargement', () => {
  const row = {
    id: 'doc-1',
    typeKey: 't1',
    number: 'DG-2026-0001',
    format: 'pdf',
    mimeType: 'application/pdf',
    filePath: path.resolve('/store/generated_documents/tenant-A/generated-documents/2026/12/DG-2026-0001.pdf'),
    status: 'FINAL',
    voidedAt: null
  };

  it('relit avec { id, tenantId } et renvoie le fichier', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValue(row);
    mockFs.readFile.mockResolvedValue(PDF);
    const file = await getGeneratedDocumentFile(TENANT, 'doc-1', ['t1']);
    expect(mockPrisma.generatedDocument.findFirst.mock.calls[0][0].where).toEqual({ id: 'doc-1', tenantId: TENANT });
    expect(file).toEqual({ buffer: PDF, mimeType: 'application/pdf', filename: 'DG-2026-0001.pdf' });
  });

  it('autre agence, inexistant ou type non permis : même NotFoundError', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValueOnce(null);
    await expect(getGeneratedDocumentFile(TENANT, 'x', ['t1'])).rejects.toBeInstanceOf(NotFoundError);
    mockPrisma.generatedDocument.findFirst.mockResolvedValueOnce(row);
    await expect(getGeneratedDocumentFile(TENANT, 'doc-1', ['autre'])).rejects.toBeInstanceOf(NotFoundError);
    expect(mockFs.readFile).not.toHaveBeenCalled();
  });

  it('refuse un chemin hors des dossiers de documents générés', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValue({ ...row, filePath: path.resolve('/etc/passwd') });
    await expect(getGeneratedDocumentFile(TENANT, 'doc-1', ['t1'])).rejects.toMatchObject({ statusCode: 400 });
    expect(mockFs.readFile).not.toHaveBeenCalled();
  });
});

describe('annulation (VOID)', () => {
  const base = { id: 'doc-1', typeKey: 't1', status: 'FINAL', voidedAt: null };

  it('passe à VOID avec tenantId dans le where, sans supprimer ligne ni fichier', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValue(base);
    mockPrisma.generatedDocument.updateMany.mockResolvedValue({ count: 1 });
    const result = await voidGeneratedDocument(ACTOR, 'doc-1', { viewable: ['t1'], voidable: ['t1'] });
    expect(mockPrisma.generatedDocument.updateMany).toHaveBeenCalledWith({
      where: { id: 'doc-1', tenantId: TENANT, status: 'FINAL' },
      data: { status: 'VOID', voidedAt: expect.any(Date) }
    });
    expect(result.status).toBe('VOID');
    expect(mockFs.unlink).not.toHaveBeenCalled();
    expect(mockedAudit).toHaveBeenCalledWith(
      expect.objectContaining({ actionKey: 'DOCUMENT_VOIDED', tenantId: TENANT })
    );
  });

  it('déjà VOID : idempotent, aucune écriture', async () => {
    const voidedAt = new Date('2026-01-01');
    mockPrisma.generatedDocument.findFirst.mockResolvedValue({ ...base, status: 'VOID', voidedAt });
    const result = await voidGeneratedDocument(ACTOR, 'doc-1', { viewable: ['t1'], voidable: ['t1'] });
    expect(result).toEqual({ id: 'doc-1', status: 'VOID', voidedAt });
    expect(mockPrisma.generatedDocument.updateMany).not.toHaveBeenCalled();
  });

  it('autre agence ou type non lisible : NotFoundError, rien n’est écrit', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValueOnce(null);
    await expect(voidGeneratedDocument(ACTOR, 'doc-1', { viewable: ['t1'], voidable: ['t1'] })).rejects.toBeInstanceOf(
      NotFoundError
    );
    mockPrisma.generatedDocument.findFirst.mockResolvedValueOnce(base);
    await expect(
      voidGeneratedDocument(ACTOR, 'doc-1', { viewable: ['autre'], voidable: ['t1'] })
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(mockPrisma.generatedDocument.updateMany).not.toHaveBeenCalled();
  });

  it('document visible mais type non annulable (sans voidPermission) : ForbiddenError, rien n’est modifié', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValue(base);
    await expect(voidGeneratedDocument(ACTOR, 'doc-1', { viewable: ['t1'], voidable: [] })).rejects.toBeInstanceOf(
      ForbiddenError
    );
    expect(mockPrisma.generatedDocument.updateMany).not.toHaveBeenCalled();
    expect(mockedAudit).not.toHaveBeenCalled();
  });

  it('même un document déjà VOID exige le droit d’annulation', async () => {
    mockPrisma.generatedDocument.findFirst.mockResolvedValue({ ...base, status: 'VOID', voidedAt: new Date() });
    await expect(voidGeneratedDocument(ACTOR, 'doc-1', { viewable: ['t1'], voidable: [] })).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });
});
