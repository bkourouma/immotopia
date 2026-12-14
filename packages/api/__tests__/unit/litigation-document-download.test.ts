/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 0 (securite) : un RentalDocument rattache a un dossier de
 * contentieux (`legal_case_id` non nul) n'est lisible cote agence qu'avec
 * RENTAL_LITIGATION_VIEW ; sans ce droit, meme 404 qu'un document inexistant.
 * Prisma, les permissions et le disque sont simules.
 */
import * as fs from 'fs/promises';

const DOCS: any[] = [];
const rentalDocumentFindFirst = jest.fn(async (args: any) => {
  const w = args.where;
  return (
    DOCS.find(
      d =>
        (!w.id || d.id === w.id) &&
        d.tenant_id === w.tenant_id &&
        (!('legal_case_id' in w) || d.legal_case_id === w.legal_case_id) &&
        (!w.type || d.type === w.type) &&
        (!w.status || d.status === w.status) &&
        (!w.lease_id || d.lease_id === w.lease_id)
    ) ?? null
  );
});

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalDocument: {
      findFirst: (...a: any[]) => rentalDocumentFindFirst(...(a as [any])),
      update: jest.fn()
    },
    rentalLease: { findFirst: jest.fn(async () => ({ id: 'lease-1', lease_number: 'BAIL-1' })) }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/services/document-template-service', () => ({ resolveTemplate: jest.fn() }));
jest.mock('../../src/services/document-context-builder', () => ({
  buildDocumentContext: jest.fn(),
  validateContext: jest.fn()
}));
jest.mock('../../src/services/docx-renderer', () => ({
  renderDocx: jest.fn(),
  calculateHash: jest.fn(),
  saveGeneratedDocument: jest.fn()
}));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));
jest.mock('../../src/services/document-number-lock', () => ({ withDocumentNumberLock: jest.fn() }));
jest.mock('../../src/lib/lease-endings/lease-guards', () => ({ assertLeaseWritable: jest.fn() }));
const generateLeaseEndingDocument = jest.fn(async () => ({ document: { id: 'regen-ok' } }));
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: (...a: unknown[]) => (generateLeaseEndingDocument as any)(...a),
  isLeaseEndingDocType: () => true,
  LEASE_ENDING_DOC_TYPES: []
}));
jest.mock('../../src/utils/assets-paths', () => ({
  getGeneratedDocumentsDir: () => '/gen',
  getLegacyGeneratedDocumentsDir: () => '/legacy',
  isInsideDir: () => true
}));
jest.mock('fs/promises', () => ({ readFile: jest.fn(async () => Buffer.from('DOCX-CONTENT')) }));
const hasPermission = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a)
}));
jest.mock('../../src/lib/pdf-convert', () => ({ convertDocxToPdf: jest.fn(async () => Buffer.from('%PDF-1.4')) }));

import { NotFoundError } from '../../src/middleware/error-middleware';
import { getDocumentFile, regenerateDocument } from '../../src/services/document-generation-service';
import {
  downloadDocumentHandler,
  regenerateDocumentHandler
} from '../../src/controllers/document-generation-controller';
import { leaseContractSource } from '../../src/lib/signature/sources/lease-contract';

const UUID = '00000000-0000-4000-8000-0000000000aa';
const caseDoc = {
  id: 'doc-case',
  tenant_id: 'tenant-1',
  type: 'OTHER',
  legal_case_id: 'case-1',
  lease_id: 'lease-1',
  file_path: '/gen/x.docx',
  document_number: 'MED-2026-0001',
  origin: 'GENERATED',
  generated_doc_type: 'PAYMENT_FORMAL_NOTICE',
  revision: 1,
  visible_to_tenant: true,
  visible_to_owner: true
};
const plainDoc = { ...caseDoc, id: 'doc-plain', legal_case_id: null, document_number: 'REC-1' };
const contract = {
  ...plainDoc,
  id: 'doc-contract',
  type: 'LEASE_CONTRACT',
  status: 'FINAL',
  mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};

beforeEach(() => {
  jest.clearAllMocks();
  DOCS.length = 0;
  DOCS.push(caseDoc, plainDoc, contract);
});

function fakeRes() {
  const res: any = { statusCode: 200, body: undefined, headers: {} };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: unknown) => ((res.body = b), res);
  res.send = (b: unknown) => ((res.body = b), res);
  res.setHeader = (k: string, v: string) => ((res.headers[k] = v), res);
  return res;
}
const req = (id: string, extra: object = {}) =>
  ({
    tenantContext: { tenantId: 'tenant-1' },
    user: { userId: 'user-1' },
    params: { id },
    body: {},
    get: () => undefined,
    ...extra
  }) as any;

describe('getDocumentFile (service)', () => {
  it('sans option : un document de contentieux est introuvable, comme un inexistant', async () => {
    const hidden = await getDocumentFile('tenant-1', 'doc-case').catch(e => e);
    const missing = await getDocumentFile('tenant-1', 'inconnu').catch(e => e);
    expect(hidden).toBeInstanceOf(NotFoundError);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(hidden.message).toBe(missing.message);
    expect(hidden.statusCode).toBe(missing.statusCode);
  });

  it('avec canViewLitigation : le contenu est servi', async () => {
    await expect(getDocumentFile('tenant-1', 'doc-case', { canViewLitigation: true })).resolves.toEqual(
      Buffer.from('DOCX-CONTENT')
    );
  });

  it('un document ordinaire reste servi sans option', async () => {
    await expect(getDocumentFile('tenant-1', 'doc-plain')).resolves.toBeInstanceOf(Buffer);
  });

  it('une autre agence : introuvable meme avec le droit', async () => {
    await expect(getDocumentFile('tenant-2', 'doc-case', { canViewLitigation: true })).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  it('portail (ignoreLitigationScope) : comportement inchange, document visible_to_* servi', async () => {
    await expect(getDocumentFile('tenant-1', 'doc-case', { ignoreLitigationScope: true })).resolves.toBeInstanceOf(
      Buffer
    );
    expect(rentalDocumentFindFirst.mock.calls[0][0].where).not.toHaveProperty('legal_case_id');
  });

  it('les trois appels internes (portails, signature) passent ignoreLitigationScope', () => {
    const read = (p: string) => require('fs').readFileSync(require('path').join(__dirname, '../../src', p), 'utf8');
    expect(read('services/tenant-portal-service.ts')).toContain(
      'getDocumentFile(tenantId, documentId, { ignoreLitigationScope: true })'
    );
    expect(read('services/owner-portal-service.ts')).toContain(
      'getDocumentFile(tenantId, documentId, { ignoreLitigationScope: true })'
    );
    expect(read('lib/signature/sources/lease-contract.ts')).toContain(
      'getDocumentFile(ctx.tenantId, document.id, { ignoreLitigationScope: true })'
    );
  });
});

describe('regenerateDocument (service)', () => {
  it('sans droit : 404 identique a un document inexistant, rien regenere', async () => {
    const hidden = await regenerateDocument('tenant-1', 'doc-case', undefined, 'user-1').catch(e => e);
    const missing = await regenerateDocument('tenant-1', 'inconnu', undefined, 'user-1').catch(e => e);
    expect(hidden).toBeInstanceOf(NotFoundError);
    expect(hidden.message).toBe(missing.message);
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });

  it('avec droit : regeneration lancee', async () => {
    await expect(
      regenerateDocument('tenant-1', 'doc-case', undefined, 'user-1', { canViewLitigation: true })
    ).resolves.toEqual({ id: 'regen-ok' });
    expect(generateLeaseEndingDocument).toHaveBeenCalled();
  });
});

describe('downloadDocumentHandler', () => {
  it('sans RENTAL_LITIGATION_VIEW : 404 identique a un document inexistant', async () => {
    hasPermission.mockResolvedValue(false);
    const hidden = fakeRes();
    const missing = fakeRes();
    await downloadDocumentHandler(req('doc-case'), hidden);
    await downloadDocumentHandler(req('inconnu'), missing);
    expect(hidden.statusCode).toBe(404);
    expect(hidden.statusCode).toBe(missing.statusCode);
    expect(hidden.body).toEqual(missing.body);
    expect(hasPermission).toHaveBeenCalledWith('user-1', 'RENTAL_LITIGATION_VIEW', 'tenant-1');
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('avec le droit : le fichier est envoye', async () => {
    hasPermission.mockResolvedValue(true);
    const res = fakeRes();
    await downloadDocumentHandler(req('doc-case'), res);
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual(Buffer.from('DOCX-CONTENT'));
  });

  it('document ordinaire : servi sans le droit', async () => {
    hasPermission.mockResolvedValue(false);
    const res = fakeRes();
    await downloadDocumentHandler(req('doc-plain'), res);
    expect(res.statusCode).toBe(200);
  });
});

describe('regenerateDocumentHandler', () => {
  it('sans droit : 404 (NotFoundError propagee a errorHandler), avec droit : OK', async () => {
    hasPermission.mockResolvedValue(false);
    const next = jest.fn();
    await (regenerateDocumentHandler as any)(req(UUID, { params: { id: 'doc-case' } }), fakeRes(), next);
    expect(next.mock.calls[0][0]).toBeInstanceOf(NotFoundError);

    hasPermission.mockResolvedValue(true);
    const res = fakeRes();
    const next2 = jest.fn();
    await (regenerateDocumentHandler as any)(req(UUID, { params: { id: 'doc-case' } }), res, next2);
    await new Promise(r => setImmediate(r));
    expect(next2).not.toHaveBeenCalled();
    expect(res.body.success).toBe(true);
  });
});

describe('source de signature du contrat de bail', () => {
  it('continue de charger le contrat (PDF) du bail', async () => {
    const out = await leaseContractSource.loadSource({ tenantId: 'tenant-1' } as any, 'lease-1');
    expect(out.documentId).toBe('doc-contract');
    expect(out.pdf.subarray(0, 4).toString('latin1')).toBe('%PDF');
  });
});
