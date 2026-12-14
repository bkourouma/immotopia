/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 0 : visibilité des documents locatifs.
 *  - portails : seuls les documents `visible_to_tenant` / `visible_to_owner` sortent ;
 *  - agence : les pièces de contentieux (`legal_case_id`) exigent RENTAL_LITIGATION_VIEW.
 *
 * Prisma est remplacé par un faux `rentalDocument` qui applique les clauses du
 * `where` utiles ici (égalités simples) sur un jeu de lignes : on vérifie à la
 * fois le `where` transmis et ce qui ressort.
 */

const AGENCE = 'agency-1';
const ID_OK = '00000000-0000-4000-8000-0000000000a1';
const ID_HIDDEN = '00000000-0000-4000-8000-0000000000a2';
const ID_CASE = '00000000-0000-4000-8000-0000000000a3';
const ID_UPLOADED = '00000000-0000-4000-8000-0000000000a4';

function row(over: Record<string, unknown>) {
  return {
    id: ID_OK,
    tenant_id: AGENCE,
    lease_id: 'L1',
    type: 'RENT_QUITTANCE',
    status: 'FINAL',
    origin: 'GENERATED',
    visible_to_tenant: true,
    visible_to_owner: true,
    legal_case_id: null,
    document_number: 'D-1',
    title: 't',
    mime_type: 'application/pdf',
    issued_at: new Date('2026-01-01'),
    created_at: new Date('2026-01-01'),
    file_path: 'C:/srv/uploads/secret.pdf',
    file_url: '/uploads/private/secret.pdf',
    ...over
  };
}

let rows: Record<string, any>[] = [];
const SCALAR_KEYS = ['id', 'tenant_id', 'status', 'origin', 'visible_to_tenant', 'visible_to_owner', 'legal_case_id'];
const matches = (r: Record<string, any>, where: Record<string, any>) =>
  SCALAR_KEYS.every(k => !(k in where) || r[k] === where[k]);

const findMany = jest.fn(async (args: any) => rows.filter(r => matches(r, args.where)));
const findFirst = jest.fn(async (args: any) => rows.find(r => matches(r, args.where)) ?? null);
const count = jest.fn(async (args: any) => rows.filter(r => matches(r, args.where)).length);
const update = jest.fn(async (args: any) => ({ ...rows.find(r => matches(r, args.where)), ...args.data }));

jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalDocument: {
      findMany: (...a: unknown[]) => (findMany as any)(...a),
      findFirst: (...a: unknown[]) => (findFirst as any)(...a),
      count: (...a: unknown[]) => (count as any)(...a),
      update: (...a: unknown[]) => (update as any)(...a)
    }
  }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));
jest.mock('../../src/utils/report-generator', () => ({}));
const getDocumentFile = jest.fn(async () => Buffer.from('pdf'));
jest.mock('../../src/services/document-generation-service', () => ({
  getDocumentFile: (...a: unknown[]) => (getDocumentFile as any)(...a)
}));
const hasPermission = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a)
}));
jest.mock('../../src/lib/maintenance/portal-visibility', () => ({
  tenantPortalTicketFilter: jest.fn(),
  findTenantPortalTicket: jest.fn(),
  resolveTenantPortalCrmContactId: jest.fn()
}));

import { TenantPortalService } from '../../src/services/tenant-portal-service';
import { OwnerPortalService } from '../../src/services/owner-portal-service';
import { getDocumentById, listDocuments, updateDocumentStatus } from '../../src/services/rental-document-service';
import {
  getDocumentHandler,
  listDocumentsHandler,
  updateDocumentStatusHandler
} from '../../src/controllers/rental-document-controller';
import { NotFoundError } from '../../src/middleware/error-middleware';

beforeEach(() => {
  jest.clearAllMocks();
  rows = [
    row({ id: ID_OK }),
    row({ id: ID_HIDDEN, visible_to_tenant: false, visible_to_owner: false }),
    row({ id: ID_CASE, legal_case_id: 'case-1', visible_to_tenant: false, visible_to_owner: false }),
    row({ id: ID_UPLOADED, origin: 'UPLOADED', file_path: null })
  ];
});

describe('portail locataire', () => {
  const service = new TenantPortalService();

  it('la liste exclut une pièce non visible et porte visible_to_tenant + tenantId', async () => {
    const result = await service.getDocuments('client-1', 'L1', AGENCE, undefined, ['L1']);
    const ids = result.documents.map((d: any) => d.id);
    expect(ids).toEqual([ID_OK]);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ tenant_id: AGENCE, visible_to_tenant: true });
    expect(JSON.stringify(result)).not.toMatch(/secret\.pdf|\/uploads\//);
  });

  it('le détail du bail n’en liste aucune non visible', async () => {
    // La liste du détail passe par la même clause : on la vérifie sur la requête du getDocuments.
    const result = await service.getDocuments('client-1', 'L1', AGENCE);
    expect(result.documents.map((d: any) => d.id)).not.toContain(ID_HIDDEN);
    expect(result.documents.map((d: any) => d.id)).not.toContain(ID_CASE);
  });

  it('téléchargement d’un document non visible : 404, fichier jamais lu', async () => {
    await expect(service.downloadDocument('client-1', 'L1', AGENCE, ID_HIDDEN, ['L1'])).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(getDocumentFile).not.toHaveBeenCalled();
    expect(findFirst.mock.calls[0][0].where).toMatchObject({ tenant_id: AGENCE, visible_to_tenant: true });
  });

  it('téléchargement d’une pièce déposée : 404 (lot 7)', async () => {
    await expect(service.downloadDocument('client-1', 'L1', AGENCE, ID_UPLOADED, ['L1'])).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(getDocumentFile).not.toHaveBeenCalled();
  });

  it('un document visible se télécharge', async () => {
    const file = await service.downloadDocument('client-1', 'L1', AGENCE, ID_OK, ['L1']);
    expect(file.buffer).toEqual(Buffer.from('pdf'));
    expect(getDocumentFile).toHaveBeenCalledWith(AGENCE, ID_OK, { ignoreLitigationScope: true });
  });
});

describe('portail propriétaire', () => {
  const service = new OwnerPortalService();
  const PROPS = ['prop-1'];

  it('la liste exclut une pièce non visible au propriétaire et porte visible_to_owner + tenantId', async () => {
    const result = await service.getDocuments(PROPS, AGENCE);
    expect(result.documents.map((d: any) => d.id)).toEqual([ID_OK]);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ tenant_id: AGENCE, visible_to_owner: true });
    expect(JSON.stringify(result)).not.toMatch(/secret\.pdf|\/uploads\//);
  });

  it('une pièce visible seulement au locataire reste cachée au propriétaire', async () => {
    rows = [row({ id: ID_HIDDEN, visible_to_tenant: true, visible_to_owner: false })];
    const result = await service.getDocuments(PROPS, AGENCE);
    expect(result.documents).toEqual([]);
  });

  it('téléchargement d’un document non visible : erreur, fichier jamais lu', async () => {
    await expect(service.downloadDocument(ID_HIDDEN, PROPS, AGENCE)).rejects.toThrow();
    expect(getDocumentFile).not.toHaveBeenCalled();
    expect(findFirst.mock.calls[0][0].where).toMatchObject({ tenant_id: AGENCE, visible_to_owner: true });
  });

  it('un document visible se télécharge', async () => {
    const file = await service.downloadDocument(ID_OK, PROPS, AGENCE);
    expect(file.buffer).toEqual(Buffer.from('pdf'));
  });
});

describe('agence : pièces de contentieux', () => {
  it('sans droit (défaut), la liste exclut legal_case_id dans le where', async () => {
    const res = await listDocuments(AGENCE);
    expect(findMany.mock.calls[0][0].where).toMatchObject({ tenant_id: AGENCE, legal_case_id: null });
    expect(count.mock.calls[0][0].where).toMatchObject({ legal_case_id: null });
    expect(res.data.map((d: any) => d.id)).not.toContain(ID_CASE);
  });

  it('avec le droit, la pièce de contentieux apparaît', async () => {
    const res = await listDocuments(AGENCE, undefined, undefined, true);
    expect(findMany.mock.calls[0][0].where).not.toHaveProperty('legal_case_id');
    expect(res.data.map((d: any) => d.id)).toContain(ID_CASE);
  });

  it('lecture unitaire : sans droit null (404 au contrôleur), avec droit la pièce', async () => {
    expect(await getDocumentById(AGENCE, ID_CASE)).toBeNull();
    expect(await getDocumentById(AGENCE, ID_CASE, true)).toMatchObject({ id: ID_CASE });
  });

  it('changement de statut : sans droit 404, avec droit autorisé', async () => {
    await expect(updateDocumentStatus(AGENCE, ID_CASE, 'VOID' as any, 'u1')).rejects.toBeInstanceOf(NotFoundError);
    expect(update).not.toHaveBeenCalled();
    await updateDocumentStatus(AGENCE, ID_CASE, 'FINAL' as any, 'u1', true);
    expect(update).toHaveBeenCalled();
  });
});

describe('contrôleur', () => {
  const res = () => {
    const r: any = {};
    r.status = jest.fn(() => r);
    r.json = jest.fn(() => r);
    return r;
  };
  const req = (extra: Record<string, unknown> = {}): any => ({
    user: { userId: 'user-1' },
    tenantContext: { tenantId: AGENCE },
    params: { documentId: ID_CASE },
    query: {},
    body: {},
    ...extra
  });
  const run = (handler: any, rq: any, rs: any) =>
    new Promise<any>(resolve => handler(rq, rs, (e: unknown) => resolve(e)).then?.(() => resolve(undefined)));

  it('liste : interroge RENTAL_LITIGATION_VIEW pour l’utilisateur et l’agence', async () => {
    hasPermission.mockResolvedValue(true);
    const rs = res();
    await run(listDocumentsHandler, req(), rs);
    expect(hasPermission).toHaveBeenCalledWith('user-1', 'RENTAL_LITIGATION_VIEW', AGENCE);
    const body = rs.json.mock.calls[0][0];
    expect(body.data.map((d: any) => d.id)).toContain(ID_CASE);
    expect(JSON.stringify(body)).not.toMatch(/secret\.pdf|file_path/);
  });

  it('liste sans droit : pas de pièce de contentieux', async () => {
    hasPermission.mockResolvedValue(false);
    const rs = res();
    await run(listDocumentsHandler, req(), rs);
    expect(rs.json.mock.calls[0][0].data.map((d: any) => d.id)).not.toContain(ID_CASE);
  });

  it('lecture sans droit : 404', async () => {
    hasPermission.mockResolvedValue(false);
    const rs = res();
    const err = await run(getDocumentHandler, req(), rs);
    expect(err).toBeInstanceOf(NotFoundError);
    expect(hasPermission).toHaveBeenCalledWith('user-1', 'RENTAL_LITIGATION_VIEW', AGENCE);
  });

  it('lecture avec droit : la pièce est renvoyée', async () => {
    hasPermission.mockResolvedValue(true);
    const rs = res();
    await run(getDocumentHandler, req(), rs);
    expect(rs.json.mock.calls[0][0].data.id).toBe(ID_CASE);
  });

  it('changement de statut sans droit : 404', async () => {
    hasPermission.mockResolvedValue(false);
    const err = await run(updateDocumentStatusHandler, req({ body: { status: 'VOID' } }), res());
    expect(err).toBeInstanceOf(NotFoundError);
  });
});
