/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053 (raccord R1) : la régénération d'un document de fin de bail rejoue l'événement du bail
 * et les champs saisis, et passe `regeneratesDocumentId` pour que l'ancien document soit remplacé.
 * Prisma et le générateur sont simulés.
 */
const DOCS: any[] = [];
const rentalDocumentFindFirst = jest.fn(async (args: any) => {
  const w = args.where;
  return (
    DOCS.find(
      d =>
        (!w.id || d.id === w.id) &&
        d.tenant_id === w.tenant_id &&
        (!('legal_case_id' in w) || d.legal_case_id === w.legal_case_id)
    ) ?? null
  );
});

jest.mock('../../src/utils/database', () => ({
  prisma: { rentalDocument: { findFirst: (...a: any[]) => rentalDocumentFindFirst(...(a as [any])) } }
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
const generateLeaseEndingDocument = jest.fn(async (..._a: any[]) => ({ document: { id: 'regen-ok' } }));
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: (...a: unknown[]) => (generateLeaseEndingDocument as any)(...a),
  isLeaseEndingDocType: () => true
}));
jest.mock('../../src/utils/assets-paths', () => ({
  getGeneratedDocumentsDir: () => '/gen',
  getLegacyGeneratedDocumentsDir: () => '/legacy',
  isInsideDir: () => true
}));

import { NotFoundError } from '../../src/middleware/error-middleware';
import { regenerateDocument } from '../../src/services/document-generation-service';

const base = {
  tenant_id: 'tenant-1',
  lease_id: 'lease-1',
  origin: 'GENERATED',
  template_id: 'tpl-1',
  template: null,
  notice_id: null,
  exit_id: null,
  legal_case_id: null,
  payment_plan_id: null
};

beforeEach(() => {
  jest.clearAllMocks();
  DOCS.length = 0;
});

const lastCall = () => generateLeaseEndingDocument.mock.calls[0][0];

describe('regenerateDocument : documents de fin de bail', () => {
  it('un avenant rejoue l’événement du bail et remplace l’ancien document', async () => {
    DOCS.push({
      ...base,
      id: 'doc-addendum',
      generated_doc_type: 'RENEWAL_ADDENDUM',
      metadata: { leaseEventId: 'event-1', extra: { proposedRent: '450000', proposedTermMonths: 12, junk: 'x' } }
    });
    await expect(regenerateDocument('tenant-1', 'doc-addendum', undefined, 'user-1')).resolves.toEqual({
      id: 'regen-ok'
    });
    expect(lastCall()).toMatchObject({
      docType: 'RENEWAL_ADDENDUM',
      leaseEventId: 'event-1',
      regeneratesDocumentId: 'doc-addendum',
      extra: { proposedRent: '450000', proposedTermMonths: 12 }
    });
    expect(lastCall().extra).not.toHaveProperty('junk');
  });

  it('un bordereau reprend pièces et destinataire stockés au premier niveau des métadonnées', async () => {
    DOCS.push({
      ...base,
      id: 'doc-slip',
      legal_case_id: 'case-1',
      generated_doc_type: 'LEGAL_TRANSMITTAL_SLIP',
      metadata: { attachmentIds: ['a1', 'a2'], recipientPartnerId: 'partner-1' }
    });
    await regenerateDocument('tenant-1', 'doc-slip', undefined, 'user-1', { canViewLitigation: true });
    expect(lastCall()).toMatchObject({
      legalCaseId: 'case-1',
      regeneratesDocumentId: 'doc-slip',
      extra: { attachmentIds: ['a1', 'a2'], recipientPartnerId: 'partner-1' }
    });
  });

  it('métadonnées absentes ou de type inattendu : rien n’est rejoué, l’ancien est tout de même remplacé', async () => {
    DOCS.push(
      { ...base, id: 'd-null', generated_doc_type: 'KEYS_HANDOVER_REPORT', metadata: null },
      {
        ...base,
        id: 'd-bad',
        generated_doc_type: 'KEYS_HANDOVER_REPORT',
        metadata: { leaseEventId: 42, extra: 'texte', attachmentIds: [1, 2] }
      }
    );
    await regenerateDocument('tenant-1', 'd-null', undefined, 'user-1');
    await regenerateDocument('tenant-1', 'd-bad', undefined, 'user-1');
    for (const [call, id] of [
      [generateLeaseEndingDocument.mock.calls[0][0], 'd-null'],
      [generateLeaseEndingDocument.mock.calls[1][0], 'd-bad']
    ] as const) {
      expect(call.leaseEventId).toBeNull();
      expect(call.extra).toBeUndefined();
      expect(call.regeneratesDocumentId).toBe(id);
    }
  });

  it('un document de contentieux sans le droit reste un 404, comme un inexistant', async () => {
    DOCS.push({ ...base, id: 'doc-case', legal_case_id: 'case-1', generated_doc_type: 'PAYMENT_FORMAL_NOTICE' });
    const hidden = await regenerateDocument('tenant-1', 'doc-case', undefined, 'user-1').catch(e => e);
    const missing = await regenerateDocument('tenant-1', 'inconnu', undefined, 'user-1').catch(e => e);
    expect(hidden).toBeInstanceOf(NotFoundError);
    expect(hidden.message).toBe(missing.message);
    expect(generateLeaseEndingDocument).not.toHaveBeenCalled();
  });
});
