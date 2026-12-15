/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 5 : contrôleur de génération (contracts.md §5.2). Le service est simulé
 * (frontière de test des contrôleurs) ; on vérifie la validation, l'agence et l'utilisateur
 * lus du contexte, et la forme de la réponse (jamais de chemin disque).
 */
const mockGenerate = jest.fn();
const mockBulk = jest.fn();

jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/documents/generate'),
  generateLeaseEndingDocument: (...args: unknown[]) => mockGenerate(...args)
}));
jest.mock('../../src/lib/lease-endings/documents/bulk', () => ({
  generateLeaseEndingDocumentsBulk: (...args: unknown[]) => mockBulk(...args)
}));

import {
  generateLeaseEndingDocumentHandler,
  generateLeaseEndingDocumentsBulkHandler,
  listLeaseEndingDocumentTypesHandler
} from '../../src/controllers/lease-ending-documents-controller';

const LEASE = '10000000-0000-4000-8000-000000000001';
const NOTICE = '20000000-0000-4000-8000-000000000001';
const DOC = '95000000-0000-4000-8000-000000000001';
const STEP = '96000000-0000-4000-8000-000000000001';

function run(handler: any, body: any, tenantId: string | null = 'agency-1', userId: string | null = 'user-1') {
  const req: any = {
    body,
    params: {},
    tenantContext: tenantId ? { tenantId } : undefined,
    user: userId ? { userId } : undefined
  };
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
  return new Promise<{ res: any; error: any }>(resolve => {
    handler(req, res, (error: any) => resolve({ res, error }));
    // asyncHandler répond sans appeler next : on laisse la promesse de la réponse se résoudre.
    setImmediate(() => resolve({ res, error: undefined }));
  });
}

const storedDocument = {
  id: DOC,
  origin: 'GENERATED',
  generated_doc_type: 'NON_RENEWAL_NOTICE',
  category: null,
  title: 'Notification',
  document_number: 'NRN-2026-0001',
  document_date: null,
  issued_at: new Date('2026-12-15T09:00:00.000Z'),
  mime_type: 'application/docx',
  size_bytes: 1234,
  original_filename: null,
  file_hash: 'abc',
  visible_to_tenant: true,
  visible_to_owner: true,
  created_at: new Date('2026-12-15T09:00:00.000Z'),
  createdBy: { id: 'user-1', fullName: 'Gestionnaire', email: 'g@example.ci' },
  file_path: '/disque/prive/NRN-2026-0001.docx',
  file_key: null,
  file_url: null
};

beforeEach(() => {
  mockGenerate.mockReset();
  mockBulk.mockReset();
});

describe('POST lease-ending-documents', () => {
  it('201 : l’agence et l’utilisateur viennent du contexte, la réponse est un DocumentRef sans chemin disque', async () => {
    mockGenerate.mockResolvedValue({ document: storedDocument, signatureRequestId: null });
    const { res, error } = await run(generateLeaseEndingDocumentHandler, {
      docType: 'NON_RENEWAL_NOTICE',
      leaseId: LEASE,
      noticeId: NOTICE
    });
    expect(error).toBeUndefined();
    expect(mockGenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'agency-1',
        actorUserId: 'user-1',
        docType: 'NON_RENEWAL_NOTICE',
        noticeId: NOTICE
      })
    );
    expect(res.status).toHaveBeenCalledWith(201);
    const body = res.json.mock.calls[0][0];
    expect(body.success).toBe(true);
    expect(body.data.signatureRequestId).toBeNull();
    expect(body.data.document).toMatchObject({
      id: DOC,
      generatedDocType: 'NON_RENEWAL_NOTICE',
      documentNumber: 'NRN-2026-0001',
      visibleToTenant: true,
      visibleToOwner: true,
      downloadPath: `/tenants/agency-1/rental/leases/${LEASE}/attachments/${DOC}/download`
    });
    expect(JSON.stringify(body)).not.toContain('/disque/prive');
  });

  it('transmet signatureError quand l’envoi en signature a échoué', async () => {
    mockGenerate.mockResolvedValue({
      document: storedDocument,
      signatureRequestId: null,
      signatureError: 'Désactivée.'
    });
    const { res } = await run(generateLeaseEndingDocumentHandler, {
      docType: 'RENEWAL_ADDENDUM',
      leaseId: LEASE,
      sendForSignature: true
    });
    expect(res.json.mock.calls[0][0].data.signatureError).toBe('Désactivée.');
  });

  it.each([
    ['type inconnu', { docType: 'LEASE_HABITATION', leaseId: LEASE }],
    ['bail absent', { docType: 'LEASE_END_NOTICE' }],
    ['identifiant mal formé', { docType: 'LEASE_END_NOTICE', leaseId: 'pas-un-uuid' }],
    ['champ inconnu', { docType: 'LEASE_END_NOTICE', leaseId: LEASE, tenantId: 'autre-agence' }],
    ['utilisateur imposé', { docType: 'LEASE_END_NOTICE', leaseId: LEASE, actorUserId: 'autre-utilisateur' }],
    ['document à remplacer imposé', { docType: 'LEASE_END_NOTICE', leaseId: LEASE, regeneratesDocumentId: LEASE }],
    [
      'agence dans les champs saisis',
      { docType: 'LEASE_END_NOTICE', leaseId: LEASE, extra: { tenantId: 'autre-agence' } }
    ],
    ['champ saisi inconnu', { docType: 'LEASE_END_NOTICE', leaseId: LEASE, extra: { prix: 1 } }],
    [
      'lieu trop long',
      { docType: 'EXIT_INSPECTION_CONVOCATION', leaseId: LEASE, extra: { meetingPlace: 'x'.repeat(501) } }
    ],
    [
      'trop de pièces',
      { docType: 'LEGAL_TRANSMITTAL_SLIP', leaseId: LEASE, extra: { attachmentIds: Array(101).fill(NOTICE) } }
    ],
    ['jour mal formé', { docType: 'VACATE_COMMITMENT', leaseId: LEASE, extra: { vacateBy: '31/12/2026' } }]
  ])('400 : %s', async (_label, body) => {
    const { error } = await run(generateLeaseEndingDocumentHandler, body);
    expect(error).toBeDefined();
    expect(error.name).toBe('ZodError');
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('refuse sans agence ni utilisateur', async () => {
    const noTenant = await run(
      generateLeaseEndingDocumentHandler,
      { docType: 'LEASE_END_NOTICE', leaseId: LEASE },
      null
    );
    // Sans contexte d'agence : 403 (jamais de repli sur `req.params.tenantId`).
    expect(noTenant.error).toMatchObject({ statusCode: 403 });
    const noUser = await run(
      generateLeaseEndingDocumentHandler,
      { docType: 'LEASE_END_NOTICE', leaseId: LEASE },
      'agency-1',
      null
    );
    expect(noUser.error).toMatchObject({ statusCode: 401 });
    expect(mockGenerate).not.toHaveBeenCalled();
  });
});

describe('contexte d’agence (E.5)', () => {
  it('403 sans contexte d’agence, même avec un tenantId dans les paramètres de la route', async () => {
    const req: any = {
      body: { docType: 'LEASE_END_NOTICE', leaseId: LEASE },
      params: { tenantId: 'agency-2' },
      user: { userId: 'user-1' }
    };
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
    const error: any = await new Promise(resolve => {
      generateLeaseEndingDocumentHandler(req, res, resolve);
      setImmediate(() => resolve(undefined));
    });
    expect(error).toMatchObject({ statusCode: 403 });
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('403 sans contexte d’agence pour la génération en lot', async () => {
    const { error } = await run(
      generateLeaseEndingDocumentsBulkHandler,
      { docType: 'LEASE_END_NOTICE', leaseIds: [LEASE] },
      null
    );
    expect(error).toMatchObject({ statusCode: 403 });
    expect(mockBulk).not.toHaveBeenCalled();
  });
});

describe('étape de procédure (E.1)', () => {
  it('transmet legalCaseStepId au service', async () => {
    mockGenerate.mockResolvedValue({ document: storedDocument, signatureRequestId: null });
    await run(generateLeaseEndingDocumentHandler, {
      docType: 'LEGAL_CASE_FOLLOWUP_SHEET',
      leaseId: LEASE,
      legalCaseStepId: STEP
    });
    expect(mockGenerate).toHaveBeenCalledWith(expect.objectContaining({ legalCaseStepId: STEP, tenantId: 'agency-1' }));
  });

  it('400 : identifiant d’étape mal formé', async () => {
    const { error } = await run(generateLeaseEndingDocumentHandler, {
      docType: 'LEGAL_CASE_FOLLOWUP_SHEET',
      leaseId: LEASE,
      legalCaseStepId: 'pas-un-uuid'
    });
    expect(error.name).toBe('ZodError');
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('400 : champ inconnu à côté de l’étape', async () => {
    const { error } = await run(generateLeaseEndingDocumentHandler, {
      docType: 'LEGAL_CASE_FOLLOWUP_SHEET',
      leaseId: LEASE,
      legalCaseStepId: STEP,
      stepCode: 'FORMAL_NOTICE'
    });
    expect(error.name).toBe('ZodError');
  });
});

describe('POST lease-ending-documents/bulk', () => {
  it('rend les documents générés et les échecs', async () => {
    mockBulk.mockResolvedValue({
      generated: [{ leaseId: LEASE, documentId: DOC }],
      failed: [{ leaseId: NOTICE, message: 'Bail clos.' }]
    });
    const { res } = await run(generateLeaseEndingDocumentsBulkHandler, {
      docType: 'LEASE_END_NOTICE',
      leaseIds: [LEASE, NOTICE]
    });
    expect(mockBulk).toHaveBeenCalledWith({
      tenantId: 'agency-1',
      actorUserId: 'user-1',
      docType: 'LEASE_END_NOTICE',
      leaseIds: [LEASE, NOTICE]
    });
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { generated: [{ leaseId: LEASE, documentId: DOC }], failed: [{ leaseId: NOTICE, message: 'Bail clos.' }] }
    });
  });

  it.each([
    ['autre type', { docType: 'DEPOSIT_REFUND_LETTER', leaseIds: [LEASE] }],
    ['liste vide', { docType: 'LEASE_END_NOTICE', leaseIds: [] }],
    ['plus de 200 baux', { docType: 'LEASE_END_NOTICE', leaseIds: Array(201).fill(LEASE) }],
    ['identifiant mal formé', { docType: 'LEASE_END_NOTICE', leaseIds: ['x'] }]
  ])('400 : %s', async (_label, body) => {
    const { error } = await run(generateLeaseEndingDocumentsBulkHandler, body);
    expect(error.name).toBe('ZodError');
    expect(mockBulk).not.toHaveBeenCalled();
  });
});

describe('GET lease-ending-documents/types', () => {
  it('liste les vingt types', async () => {
    const { res } = await run(listLeaseEndingDocumentTypesHandler, undefined);
    const { data } = res.json.mock.calls[0][0];
    expect(data).toHaveLength(20);
    expect(data[0]).toEqual({
      docType: 'LEASE_END_NOTICE',
      label: expect.any(String),
      source: 'LEASE',
      legalRef: expect.stringContaining('439'),
      reviewRequired: false,
      extraFields: []
    });
  });
});
