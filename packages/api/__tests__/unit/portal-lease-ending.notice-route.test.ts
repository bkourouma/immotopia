/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * `POST /portal/tenant/lease-ending/notice` : la ROUTE réelle (spec 053, lot 7, contracts.md §10.1
 * et §11), sur un mini Express (supertest) qui monte le routeur, le multer, le limiteur de débit
 * et le gestionnaire d'erreurs RÉELS.
 *
 *  - multipart accepté : champ `payload` (JSON en texte) + fichier facultatif `file` ;
 *  - limiteur : 5 dépôts par heure et par COMPTE (pas par adresse), le sixième répond 429 ;
 *  - fichier au-delà de 5 Mo : 413, aucun préavis créé ;
 *  - type RÉEL refusé (contrôle du contenu, jamais de l'extension ni du type déclaré) : 400,
 *    aucun préavis créé.
 *
 * Seuls l'authentification, le contexte du portail, Prisma et les services des congés, de
 * génération et de dépôt de pièces sont simulés.
 */
import '../helpers/app-shims';
import express from 'express';
import request from 'supertest';

const TENANT = 'agence-1';
const CLIENT = 'client-1';
const LEASE = '11111111-1111-4111-8111-000000000001';
const NOTICE_ID = '22222222-2222-4222-8222-000000000010';

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { userId: String(req.headers['x-test-user'] ?? 'user-1'), globalRole: 'USER' };
    next();
  }
}));
jest.mock('../../src/middleware/tenant-portal-access', () => ({
  requireTenantPortalAccess: (req: any, _res: any, next: any) => {
    req.tenantPortal = { leaseId: LEASE, tenantClientId: CLIENT, tenantId: TENANT, readOnly: false };
    next();
  }
}));

const noticeRow = {
  id: NOTICE_ID,
  status: 'NOTIFIED',
  requestedEffectiveDate: new Date(Date.UTC(2027, 11, 31)),
  effectiveDate: new Date(Date.UTC(2027, 11, 31)),
  isLate: false,
  receivedAt: new Date(Date.UTC(2027, 0, 5))
};
jest.mock('../../src/utils/database', () => ({
  prisma: {
    rentalLease: {
      findFirst: jest.fn(async (args: any) =>
        args.where.id === LEASE
          ? { id: LEASE, status: 'ACTIVE', closed_at: null, lease_number: 'BAIL-001', lease_type: 'HABITATION' }
          : null
      )
    },
    leaseNotice: {
      updateMany: jest.fn(async () => ({ count: 1 })),
      findFirst: jest.fn(async () => noticeRow)
    },
    rentalDocument: {
      findMany: jest.fn(async () => []),
      updateMany: jest.fn(async () => ({ count: 1 }))
    }
  }
}));

const createLeaseNotice = jest.fn(async () => ({ id: NOTICE_ID }));
jest.mock('../../src/services/lease-notices-service', () => ({
  createLeaseNotice: (...a: any[]) => (createLeaseNotice as any)(...a),
  notifyNotice: jest.fn(async () => ({ id: NOTICE_ID })),
  withdrawNotice: jest.fn(async () => ({}))
}));
jest.mock('../../src/lib/lease-endings/documents/generate', () => ({
  generateLeaseEndingDocument: jest.fn(async () => ({ document: { id: 'doc-ack' } }))
}));
const uploadLeaseAttachment = jest.fn(async () => ({ id: '44444444-4444-4444-8444-000000000001' }));
jest.mock('../../src/lib/lease-endings/attachments', () => ({
  ATTACHMENT_ALLOWED_KINDS: ['pdf', 'doc', 'docx', 'jpg', 'png', 'tiff'],
  uploadLeaseAttachment: (...a: any[]) => (uploadLeaseAttachment as any)(...a)
}));
jest.mock('../../src/lib/lease-endings/manager-notify', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/manager-notify'),
  notifyLeaseManagers: jest.fn(async () => ({ recipients: 1, notified: 1 }))
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

/* eslint-disable @typescript-eslint/no-var-requires */
const tenantPortalLeaseEndingRouter = require('../../src/routes/tenant-portal-lease-ending-routes').default;
const { errorHandler } = require('../../src/middleware/error-middleware');
/* eslint-enable @typescript-eslint/no-var-requires */

const app = express();
app.use(express.json());
app.use('/api/portal/tenant', tenantPortalLeaseEndingRouter);
app.use(errorHandler);

const URL = '/api/portal/tenant/lease-ending/notice';
const PAYLOAD = JSON.stringify({ requestedEffectiveDate: '2027-12-31', confirm: true });
const PDF = Buffer.from('%PDF-1.4\n%test\n');
const MAX_BYTES = 5 * 1024 * 1024;

/** Chaque test prend son propre compte : le limiteur garde son compteur en mémoire pendant le fichier. */
let userSeq = 0;
const freshUser = () => `user-route-${++userSeq}`;

function post(user: string, file?: { buffer: Buffer; name: string; type: string; field?: string }) {
  const req = request(app).post(URL).set('x-test-user', user).field('payload', PAYLOAD);
  return file ? req.attach(file.field ?? 'file', file.buffer, { filename: file.name, contentType: file.type }) : req;
}

beforeEach(() => {
  createLeaseNotice.mockClear();
  uploadLeaseAttachment.mockClear();
});

describe('POST /portal/tenant/lease-ending/notice (route réelle)', () => {
  it('accepte le multipart sans pièce : 201, le préavis déposé, pas de champ attachmentSaved', async () => {
    const res = await post(freshUser());
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ id: NOTICE_ID, kind: 'TENANT_NOTICE', status: 'NOTIFIED' });
    expect(res.body.data).not.toHaveProperty('attachmentSaved');
    expect(createLeaseNotice).toHaveBeenCalledTimes(1);
    expect(uploadLeaseAttachment).not.toHaveBeenCalled();
  });

  it('accepte le multipart avec une pièce PDF : 201, attachmentSaved: true, contexte pris du portail', async () => {
    const res = await post(freshUser(), { buffer: PDF, name: 'preavis.pdf', type: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.data.attachmentSaved).toBe(true);
    // Agence et bail viennent du contexte du portail, jamais du corps de la requête.
    expect(createLeaseNotice).toHaveBeenCalledWith(
      TENANT,
      LEASE,
      expect.objectContaining({ kind: 'TENANT_NOTICE' }),
      expect.any(String)
    );
    expect(uploadLeaseAttachment).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(res.body)).not.toMatch(/uploads|file_path|\/srv\//);
  });

  it('pièce non enregistrée : 201 quand même, attachmentSaved: false', async () => {
    uploadLeaseAttachment.mockRejectedValueOnce(new Error('disque plein'));
    const res = await post(freshUser(), { buffer: PDF, name: 'preavis.pdf', type: 'application/pdf' });
    expect(res.status).toBe(201);
    expect(res.body.data.attachmentSaved).toBe(false);
  });

  it('refuse un corps sans champ payload : 400, aucun préavis', async () => {
    const res = await request(app)
      .post(URL)
      .set('x-test-user', freshUser())
      .send({ requestedEffectiveDate: '2027-12-31' });
    expect(res.status).toBe(400);
    expect(createLeaseNotice).not.toHaveBeenCalled();
  });

  it('limiteur : 5 dépôts par heure et par compte, le sixième répond 429 sans rien créer', async () => {
    const account = freshUser();
    for (let i = 0; i < 5; i += 1) {
      const ok = await post(account);
      expect(ok.status).toBe(201);
    }
    expect(createLeaseNotice).toHaveBeenCalledTimes(5);
    const blocked = await post(account);
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ success: false, code: 'RATE_LIMITED' });
    expect(createLeaseNotice).toHaveBeenCalledTimes(5);

    // Par compte, pas par adresse : un autre compte (même adresse) n'est pas bloqué.
    const other = await post(freshUser());
    expect(other.status).toBe(201);
  });

  it('fichier au-delà de 5 Mo : 413, aucun préavis créé', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(MAX_BYTES + 1, 0x20)]);
    const res = await post(freshUser(), { buffer: big, name: 'gros.pdf', type: 'application/pdf' });
    expect(res.status).toBe(413);
    expect(res.body.success).toBe(false);
    expect(createLeaseNotice).not.toHaveBeenCalled();
    expect(uploadLeaseAttachment).not.toHaveBeenCalled();
  });

  it.each([
    [
      'un exécutable déclaré PDF (contenu non reconnu)',
      Buffer.from('MZ\x90\x00 pas un pdf'),
      'preavis.pdf',
      'application/pdf'
    ],
    ['un script nommé .pdf', Buffer.from('#!/bin/sh\nrm -rf /\n'), 'preavis.pdf', 'application/pdf'],
    ['un PDF déclaré image/png (type déclaré incohérent avec le contenu)', PDF, 'preavis.png', 'image/png'],
    ['du HTML déclaré image/png', Buffer.from('<html><script>alert(1)</script></html>'), 'a.png', 'image/png']
  ])('type réel refusé : %s : 400, aucun préavis créé', async (_label, buffer, name, type) => {
    const res = await post(freshUser(), { buffer, name, type });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(createLeaseNotice).not.toHaveBeenCalled();
    expect(uploadLeaseAttachment).not.toHaveBeenCalled();
  });

  it('refuse un fichier envoyé sous un autre nom de champ que « file » : 400', async () => {
    const res = await post(freshUser(), {
      buffer: PDF,
      name: 'preavis.pdf',
      type: 'application/pdf',
      field: 'document'
    });
    expect(res.status).toBe(400);
    expect(createLeaseNotice).not.toHaveBeenCalled();
  });
});
