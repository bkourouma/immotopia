/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Téléchargement des documents de fin de bail par les portails (spec 053, lot 7, contracts.md §10).
 */
type Row = Record<string, any>;

const TENANT = 'agence-1';
const CLIENT = 'client-1';
const LEASE = '11111111-1111-4111-8111-000000000001';
const PROPERTY = 'bien-1';
const DOC = '33333333-3333-4333-8333-000000000001';

const db: { leases: Row[]; docs: Row[] } = { leases: [], docs: [] };

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalLease: {
      findFirst: jest.fn(async (args: any) => {
        const w = args.where;
        return (
          db.leases.find(
            l =>
              l.id === w.id &&
              l.tenant_id === w.tenant_id &&
              w.OR.some(
                (c: any) =>
                  (c.primary_renter_client_id && l.primary_renter_client_id === c.primary_renter_client_id) ||
                  (c.coRenters &&
                    (l.coRenters ?? []).some((r: any) => r.renter_client_id === c.coRenters.some.renter_client_id))
              )
          ) ?? null
        );
      })
    },
    rentalDocument: {
      findFirst: jest.fn(async (args: any) => {
        const { lease, ...rest } = args.where;
        return (
          db.docs.find(d => {
            for (const [k, v] of Object.entries(rest)) if ((d[k] ?? null) !== v) return false;
            if (lease) {
              const l = db.leases.find(x => x.id === d.lease_id);
              if (!l || l.tenant_id !== lease.tenant_id || !lease.property_id.in.includes(l.property_id)) return false;
            }
            return true;
          }) ?? null
        );
      })
    }
  }
}));

const getDocumentFile = jest.fn();
jest.mock('../../src/services/document-generation-service', () => ({
  getDocumentFile: (...a: any[]) => getDocumentFile(...a)
}));
jest.mock('../../src/lib/lease-endings/settings', () => ({}));
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({}));
jest.mock('../../src/lib/lease-endings/attachments', () => ({ ATTACHMENT_ALLOWED_KINDS: [] }));
jest.mock('../../src/services/lease-notices-service', () => ({}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/lease-endings/portal/portal-shared', () => ({}));

import {
  getOwnerPortalDocumentFile,
  getTenantPortalDocumentFile
} from '../../src/lib/lease-endings/portal/portal-documents';

const tctx = (over: Partial<any> = {}) => ({
  tenantId: TENANT,
  tenantClientId: CLIENT,
  leaseId: LEASE,
  userId: 'u',
  readOnly: false,
  ...over
});
const octx = (over: Partial<any> = {}) => ({
  tenantId: TENANT,
  tenantClientId: 'owner-1',
  propertyIds: [PROPERTY],
  userId: 'u',
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  db.leases = [
    {
      id: LEASE,
      tenant_id: TENANT,
      primary_renter_client_id: CLIENT,
      coRenters: [],
      property_id: PROPERTY,
      closed_at: new Date()
    }
  ];
  db.docs = [
    {
      id: DOC,
      tenant_id: TENANT,
      lease_id: LEASE,
      origin: 'GENERATED',
      status: 'FINAL',
      visible_to_tenant: true,
      visible_to_owner: true,
      file_path: '/x/doc.pdf',
      document_number: 'ATT-001',
      mime_type: 'application/pdf'
    }
  ];
  getDocumentFile.mockResolvedValue(Buffer.from('pdf'));
});

describe('getTenantPortalDocumentFile', () => {
  it('sert un document généré, final et visible, même sur un bail clos', async () => {
    const res = await getTenantPortalDocumentFile(tctx(), DOC);
    expect(res).toEqual({ buffer: Buffer.from('pdf'), fileName: 'ATT-001.pdf', mimeType: 'application/pdf' });
    expect(getDocumentFile).toHaveBeenCalledWith(TENANT, DOC, { ignoreLitigationScope: true });
  });

  it.each([
    ['non visible', { visible_to_tenant: false }],
    ['brouillon', { status: 'DRAFT' }],
    ['pièce déposée', { origin: 'UPLOADED' }],
    ['autre bail', { lease_id: '11111111-1111-4111-8111-000000000002' }],
    ['autre agence', { tenant_id: 'autre' }]
  ])('404 : %s', async (_l, over) => {
    Object.assign(db.docs[0]!, over);
    await expect(getTenantPortalDocumentFile(tctx(), DOC)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Document introuvable.'
    });
    expect(getDocumentFile).not.toHaveBeenCalled();
  });

  it('404 : identifiant mal formé, autre locataire, autre agence', async () => {
    await expect(getTenantPortalDocumentFile(tctx(), 'pas-un-id')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Document introuvable.'
    });
    db.leases[0]!.primary_renter_client_id = 'autre';
    await expect(getTenantPortalDocumentFile(tctx(), DOC)).rejects.toMatchObject({ statusCode: 404 });
    await expect(getTenantPortalDocumentFile(tctx({ tenantId: 'autre' }), DOC)).rejects.toMatchObject({
      statusCode: 404
    });
  });
});

describe('getOwnerPortalDocumentFile', () => {
  it('sert un document visible d’un bien du périmètre, bail clos compris', async () => {
    const res = await getOwnerPortalDocumentFile(octx(), DOC);
    expect(res.fileName).toBe('ATT-001.pdf');
    expect(res.mimeType).toBe('application/pdf');
  });

  it.each([
    ['non visible', { visible_to_owner: false }],
    ['brouillon', { status: 'DRAFT' }],
    ['pièce déposée', { origin: 'UPLOADED' }],
    ['autre agence', { tenant_id: 'autre' }]
  ])('404 : %s', async (_l, over) => {
    Object.assign(db.docs[0]!, over);
    await expect(getOwnerPortalDocumentFile(octx(), DOC)).rejects.toMatchObject({
      statusCode: 404,
      message: 'Document introuvable.'
    });
  });

  it('404 : bien hors périmètre, périmètre vide, identifiant mal formé', async () => {
    await expect(getOwnerPortalDocumentFile(octx({ propertyIds: ['autre-bien'] }), DOC)).rejects.toMatchObject({
      statusCode: 404
    });
    await expect(getOwnerPortalDocumentFile(octx({ propertyIds: [] }), DOC)).rejects.toMatchObject({ statusCode: 404 });
    await expect(getOwnerPortalDocumentFile(octx(), '../etc')).rejects.toMatchObject({ statusCode: 404 });
    expect(getDocumentFile).not.toHaveBeenCalled();
  });
});
