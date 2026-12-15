/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, plan.md §16 T4 : la source de signature `RENTAL_DOCUMENT`. Le noyau (spec 044)
 * n'exige d'une source que `assertTarget`, `loadSource`, `isSourceIntact` et `onSealed` : le
 * PDF vient du fichier d'un `RentalDocument` déjà rendu, converti à l'envoi.
 */
import { AGENCY, IDS, OTHER_AGENCY, createLeaseEndingDb, seedLeaseEndingData } from '../helpers/lease-ending-db';

const mockDb = createLeaseEndingDb();
seedLeaseEndingData(mockDb);
const mockGetDocumentFile = jest.fn();
const mockConvert = jest.fn();
const mockPermissions = new Set<string>();

jest.mock('../../src/utils/database', () => ({ prisma: mockDb }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/document-generation-service', () => ({
  getDocumentFile: (...args: unknown[]) => mockGetDocumentFile(...args)
}));
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: jest.fn(async (_userId: string, key: string) => mockPermissions.has(key))
}));
jest.mock('../../src/lib/pdf-convert', () => ({ convertDocxToPdf: (...args: unknown[]) => mockConvert(...args) }));

import { getSignatureSource } from '../../src/lib/signature/sources';
import { rentalDocumentSource } from '../../src/lib/signature/sources/rental-document';
import { SIGNATURE_DOCUMENT_KINDS } from '../../src/config/env';

const ctx = { tenantId: AGENCY, userId: 'user-1' };
const DOC = '95000000-0000-4000-8000-000000000001';
const SLIP = '95000000-0000-4000-8000-000000000002';
const DRAFT = '95000000-0000-4000-8000-000000000003';
const SIGNED = '95000000-0000-4000-8000-000000000004';
const UPLOADED = '95000000-0000-4000-8000-000000000005';
const FOREIGN = '95000000-0000-4000-8000-000000000006';
const PROTOCOL = '95000000-0000-4000-8000-000000000007';
const PROTOCOL_PLAN = '95000000-0000-4000-8000-000000000008';

const docRow = (id: string, over: Record<string, any> = {}) => ({
  id,
  tenant_id: AGENCY,
  lease_id: IDS.lease,
  type: 'LEASE_ADDENDUM',
  status: 'FINAL',
  origin: 'GENERATED',
  generated_doc_type: 'RENEWAL_ADDENDUM',
  document_number: 'AVR-2026-0001',
  title: 'Avenant de renouvellement du bail',
  mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  file_hash: 'hash-1',
  metadata: { leaseEventId: IDS.eventRenewal },
  ...over
});

beforeEach(() => {
  mockGetDocumentFile.mockReset();
  mockConvert.mockReset();
  mockDb.rentalDocument.rows.splice(
    0,
    mockDb.rentalDocument.rows.length,
    ...mockDb.rentalDocument.rows.filter((r: any) => r.origin === 'UPLOADED'),
    docRow(DOC),
    docRow(SLIP, { generated_doc_type: 'LEGAL_TRANSMITTAL_SLIP' }),
    docRow(DRAFT, { status: 'DRAFT' }),
    docRow(SIGNED, { metadata: { signature: { requestId: 'r1', signedAt: '2026-12-10T10:00:00.000Z' } } }),
    docRow(UPLOADED, { origin: 'UPLOADED', generated_doc_type: null }),
    docRow(FOREIGN, { tenant_id: OTHER_AGENCY, lease_id: IDS.foreignLease }),
    docRow(PROTOCOL, {
      generated_doc_type: 'PAYMENT_PLAN_AGREEMENT',
      legal_case_id: IDS.legalCase,
      payment_plan_id: IDS.plan
    }),
    docRow(PROTOCOL_PLAN, {
      generated_doc_type: 'PAYMENT_PLAN_AGREEMENT',
      legal_case_id: null,
      payment_plan_id: IDS.plan
    })
  );
  mockPermissions.clear();
});

describe('enregistrement dans le noyau', () => {
  it('le type est connu du noyau et la source est enregistrée', () => {
    expect(SIGNATURE_DOCUMENT_KINDS).toContain('RENTAL_DOCUMENT');
    expect(getSignatureSource('RENTAL_DOCUMENT')).toBe(rentalDocumentSource);
    expect(rentalDocumentSource).toMatchObject({
      targetType: 'RentalDocument',
      viewPermission: 'RENTAL_DOCUMENTS_VIEW',
      editPermission: 'RENTAL_DOCUMENTS_EDIT',
      feature: 'RENTAL'
    });
  });
});

describe('assertTarget', () => {
  it('accepte un document généré en vigueur d’un type signable', async () => {
    await expect(rentalDocumentSource.assertTarget(ctx, DOC)).resolves.toBeUndefined();
  });

  it.each([
    ['identifiant mal formé', 'pas-un-uuid', 404],
    ['document inexistant', '95000000-0000-4000-8000-0000000000ff', 404],
    ['document d’une autre agence', FOREIGN, 404],
    ['type non signable', SLIP, 400],
    ['pièce déposée', UPLOADED, 400],
    ['document remplacé ou brouillon', DRAFT, 400],
    ['document déjà signé', SIGNED, 409]
  ])('refuse : %s', async (_label, id, status) => {
    await expect(rentalDocumentSource.assertTarget(ctx, id)).rejects.toMatchObject({ statusCode: status });
  });
});

describe('protocole d’accord : lié à un dossier ou à un échéancier', () => {
  it.each([
    ['dossier et échéancier', PROTOCOL],
    ['échéancier seul', PROTOCOL_PLAN]
  ])('%s : sans RENTAL_LITIGATION_MANAGE, la même 404 qu’un document inexistant', async (_label, id) => {
    const absent = await rentalDocumentSource
      .assertTarget(ctx, '95000000-0000-4000-8000-0000000000ff')
      .catch((e: any) => e);
    const refused = await rentalDocumentSource.assertTarget(ctx, id).catch((e: any) => e);
    expect(refused).toMatchObject({ statusCode: 404, message: absent.message });
    // Ni le PDF, ni les signataires, ni l'intégrité ne sont lisibles sans ce droit.
    await expect(rentalDocumentSource.loadSource(ctx, id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(rentalDocumentSource.defaultSigners!(ctx, id)).rejects.toMatchObject({ statusCode: 404 });
    expect(mockGetDocumentFile).not.toHaveBeenCalled();
  });

  it('avec RENTAL_LITIGATION_MANAGE : accepté', async () => {
    mockPermissions.add('RENTAL_LITIGATION_MANAGE');
    await expect(rentalDocumentSource.assertTarget(ctx, PROTOCOL)).resolves.toBeUndefined();
    await expect(rentalDocumentSource.assertTarget(ctx, PROTOCOL_PLAN)).resolves.toBeUndefined();
  });

  it('un autre droit ne suffit pas (RENTAL_DOCUMENTS_EDIT seul)', async () => {
    mockPermissions.add('RENTAL_DOCUMENTS_EDIT');
    await expect(rentalDocumentSource.assertTarget(ctx, PROTOCOL)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('un document sans dossier ni échéancier ne demande pas ce droit', async () => {
    await expect(rentalDocumentSource.assertTarget(ctx, DOC)).resolves.toBeUndefined();
  });
});

describe('loadSource : le PDF vient du fichier rendu', () => {
  it('convertit le DOCX du document en PDF et rend son empreinte', async () => {
    mockGetDocumentFile.mockResolvedValue(Buffer.from('docx'));
    mockConvert.mockResolvedValue(Buffer.from('%PDF-1.7 contenu'));
    const loaded = await rentalDocumentSource.loadSource(ctx, DOC);
    expect(mockGetDocumentFile).toHaveBeenCalledWith(AGENCY, DOC, { ignoreLitigationScope: true });
    expect(loaded).toMatchObject({ documentId: DOC, documentHash: 'hash-1' });
    expect(loaded.pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(loaded.title).toContain('Avenant de renouvellement du bail');
    expect(loaded.title).toContain('AVR-2026-0001');
  });

  it('une conversion qui ne rend pas un PDF est une erreur 502', async () => {
    mockGetDocumentFile.mockResolvedValue(Buffer.from('docx'));
    mockConvert.mockResolvedValue(Buffer.from('pas un pdf'));
    await expect(rentalDocumentSource.loadSource(ctx, DOC)).rejects.toMatchObject({ statusCode: 502 });
  });

  it('un document d’une autre agence est introuvable', async () => {
    await expect(rentalDocumentSource.loadSource(ctx, FOREIGN)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('defaultSigners', () => {
  it('locataire puis bailleur du bail du document, avec leur e-mail', async () => {
    const signers = await rentalDocumentSource.defaultSigners!(ctx, DOC);
    expect(signers).toEqual([
      expect.objectContaining({ role: 'LOCATAIRE', fullName: 'Awa Koné', email: 'awa.kone@example.ci' }),
      expect.objectContaining({ role: 'BAILLEUR', fullName: 'Moussa Traoré', email: 'moussa.traore@example.ci' })
    ]);
  });

  it('un document d’une autre agence n’en révèle aucun', async () => {
    await expect(rentalDocumentSource.defaultSigners!(ctx, FOREIGN)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('isSourceIntact (SG-R2)', () => {
  const view = (over: Record<string, any> = {}): any => ({
    id: 'req',
    tenantId: AGENCY,
    kind: 'RENTAL_DOCUMENT',
    targetType: 'RentalDocument',
    targetId: DOC,
    sourceDocumentId: DOC,
    sourceDocHash: 'hash-1',
    ...over
  });

  it('intact : toujours en vigueur, même empreinte', async () => {
    await expect(rentalDocumentSource.isSourceIntact(view())).resolves.toBe(true);
  });

  it('modifié ou remplacé : plus intact', async () => {
    await expect(rentalDocumentSource.isSourceIntact(view({ sourceDocHash: 'autre' }))).resolves.toBe(false);
    await expect(rentalDocumentSource.isSourceIntact(view({ sourceDocumentId: DRAFT }))).resolves.toBe(false);
    await expect(rentalDocumentSource.isSourceIntact(view({ sourceDocumentId: FOREIGN }))).resolves.toBe(false);
  });
});

describe('onSealed', () => {
  const request: any = { id: 'req-9', tenantId: AGENCY, targetId: DOC };
  const stored = () => mockDb.rentalDocument.rows.find((r: any) => r.id === DOC);

  it('pose la preuve de signature sans écraser le reste de metadata, une seule fois', async () => {
    await rentalDocumentSource.onSealed(mockDb as any, request, new Date('2026-12-15T09:00:00.000Z'));
    expect(stored().metadata).toEqual({
      leaseEventId: IDS.eventRenewal,
      signature: { requestId: 'req-9', signedAt: '2026-12-15T09:00:00.000Z' }
    });
    await rentalDocumentSource.onSealed(
      mockDb as any,
      { ...request, id: 'req-10' },
      new Date('2026-12-16T09:00:00.000Z')
    );
    expect(stored().metadata.signature.requestId).toBe('req-9');
  });

  it('ne touche jamais un document d’une autre agence', async () => {
    await rentalDocumentSource.onSealed(mockDb as any, { ...request, targetId: FOREIGN }, new Date());
    expect(mockDb.rentalDocument.rows.find((r: any) => r.id === FOREIGN).metadata.signature).toBeUndefined();
  });
});
