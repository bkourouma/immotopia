/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Maintenance côté agence : « Mes demandes » = ses propres tickets (constat A2-01).
 *
 * `MAINTENANCE_TENANT` est donnée à tous les rôles d'agence ; seuls l'admin et
 * le gestionnaire ont `MAINTENANCE_ADMIN`. La restriction « mes tickets » ne
 * reposait que sur un filtre facultatif `tenantContactId` envoyé par le client :
 * sans lui, un comptable lisait tous les tickets de l'agence, annulait ou
 * supprimait ceux d'autrui, commentait au nom d'un tiers et déposait des pièces
 * sur n'importe quel ticket.
 *
 * La pile de routes est la vraie (routes/maintenance-routes.ts, middleware de
 * périmètre, contrôleurs, services) ; seules la session et les gardes de
 * plateforme sont simulées, et la base est la base en mémoire de
 * `helpers/fake-prisma.ts`, qui applique réellement les filtres `where` : « zéro
 * ticket d'autrui » se prouve par le contenu des réponses et de la base.
 *
 * Jeu de données (agence T1) :
 *   ticket A  (contact C1 — l'e-mail du comptable, créé par un autre) ;
 *   ticket B  (contact C2, IN_PROGRESS) ; ticket D (contact C2, DECLARED) ;
 *   ticket E  (créé par le comptable, sans contact) ;
 *   ticket F  (créé par l'utilisateur à deux fiches de même e-mail).
 */

import express from 'express';
import request from 'supertest';
import { createFakePrisma } from '../helpers/fake-prisma';

const mockPrisma = createFakePrisma();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

const mockPermissions: Record<string, string[]> = {};

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }
    req.user = { userId, email: `${userId}@test.local`, globalRole: 'USER' };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-middleware', () => ({
  ...jest.requireActual('../../src/middleware/tenant-middleware'),
  requireTenantAccess: (req: any, _res: any, next: any) => {
    req.tenantContext = {
      tenantId: req.params.tenantId,
      role: 'TENANT_ACCOUNTANT',
      isCollaborator: true,
      isClient: false
    };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-isolation-middleware', () => ({
  ...jest.requireActual('../../src/middleware/tenant-isolation-middleware'),
  enforceTenantIsolation: (_req: any, _res: any, next: any) => next()
}));

jest.mock('../../src/services/permission-service', () => ({
  ...jest.requireActual('../../src/services/permission-service'),
  hasPermission: jest.fn(async (userId: string, key: string) => (mockPermissions[userId] ?? []).includes(key)),
  hasAnyPermission: jest.fn(async (userId: string, keys: string[]) =>
    keys.some(key => (mockPermissions[userId] ?? []).includes(key))
  )
}));

jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: jest.fn(),
  flushAuditQueue: jest.fn()
}));

jest.mock('../../src/services/maintenance-notification-service', () => ({
  sendTicketCreatedNotification: jest.fn(async () => undefined),
  sendStatusChangeNotification: jest.fn(async () => undefined)
}));

// Le dépôt sur disque n'est pas l'objet du test : le service d'envoi est simulé.
const mockUploadAttachment = jest.fn(async (_t: string, ticketId: string) => ({ id: 'att-new', ticket_id: ticketId }));
jest.mock('../../src/services/maintenance-attachment-service', () => ({
  uploadAttachment: (...args: unknown[]) => (mockUploadAttachment as any)(...args)
}));

jest.mock('../../src/lib/maintenance/attachment-files', () => ({
  getMaintenanceAttachmentFileForTenant: jest.fn(async (_tenantId: string, attachmentId: string) => ({
    attachmentId
  })),
  getMaintenanceAttachmentFileForTenantPortal: jest.fn(),
  getMaintenanceAttachmentFileForOwnerPortal: jest.fn()
}));
jest.mock('../../src/lib/files/private-files', () => ({
  sendPrivateFile: (res: any) => res.status(200).send('CONTENU-DE-LA-PIECE')
}));

import maintenanceRoutes from '../../src/routes/maintenance-routes';
import { errorHandler } from '../../src/middleware/error-middleware';

const app = express();
app.use(express.json());
app.use('/api/tenants/:tenantId/maintenance', maintenanceRoutes);
app.use(errorHandler);

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const T1 = 'tenant-1';
const T2 = 'tenant-2';
const PROP = id(1);

const U_ACC = 'u-comptable';
const U_NOC = 'u-sans-fiche';
const U_DUP = 'u-doublon';
const U_OTHER = 'u-autre';
const U_ADMIN = 'u-gestionnaire';

const C1 = id(101); // e-mail du comptable (casse différente)
const C2 = id(102); // un tiers
const C3 = id(103); // doublon
const C4 = id(104); // doublon
const C_T2 = id(105); // même e-mail, mais dans une autre agence

const TK_A = id(201);
const TK_B = id(202);
const TK_D = id(203);
const TK_E = id(204);
const TK_F = id(205);
const TK_X = id(206); // agence T2

const ATT_A = id(301);
const ATT_B = id(302);

const base = (n: number, over: Record<string, any>) => ({
  tenant_id: T1,
  property_id: PROP,
  title: `Ticket ${n}`,
  category: 'OTHER',
  priority: 'MEDIUM',
  description: 'Description du ticket de test',
  status: 'DECLARED',
  tenant_contact_id: null,
  created_by_user_id: U_OTHER,
  declared_at: new Date(2026, 0, n),
  created_at: new Date(2026, 0, n),
  ...over
});

function seed() {
  mockPrisma.reset();
  for (const k of Object.keys(mockPermissions)) delete mockPermissions[k];
  mockPermissions[U_ACC] = ['MAINTENANCE_TENANT'];
  mockPermissions[U_NOC] = ['MAINTENANCE_TENANT'];
  mockPermissions[U_DUP] = ['MAINTENANCE_TENANT'];
  mockPermissions[U_ADMIN] = ['MAINTENANCE_TENANT', 'MAINTENANCE_ADMIN'];

  mockPrisma.user.rows.push(
    { id: U_ACC, email: 'comptable@agence.ci' },
    { id: U_NOC, email: 'personne@agence.ci' },
    { id: U_DUP, email: 'doublon@agence.ci' },
    { id: U_OTHER, email: 'autre@agence.ci' },
    { id: U_ADMIN, email: 'gestionnaire@agence.ci' }
  );
  mockPrisma.crmContact.rows.push(
    { id: C1, tenantId: T1, email: 'Comptable@Agence.CI', firstName: 'Co', lastName: 'Mptable' },
    { id: C2, tenantId: T1, email: 'tiers@agence.ci', firstName: 'Ti', lastName: 'Ers' },
    { id: C3, tenantId: T1, email: 'doublon@agence.ci', firstName: 'Do', lastName: 'Un' },
    { id: C4, tenantId: T1, email: 'DOUBLON@agence.ci', firstName: 'Do', lastName: 'Deux' },
    { id: C_T2, tenantId: T2, email: 'personne@agence.ci', firstName: 'Au', lastName: 'Tre' }
  );
  mockPrisma.property.rows.push({ id: PROP, tenantId: T1 });
  mockPrisma.maintenanceTicket.rows.push(
    base(1, { id: TK_A, tenant_contact_id: C1 }),
    base(2, { id: TK_B, tenant_contact_id: C2, status: 'IN_PROGRESS' }),
    base(3, { id: TK_D, tenant_contact_id: C2 }),
    base(4, { id: TK_E, created_by_user_id: U_ACC }),
    base(5, { id: TK_F, created_by_user_id: U_DUP }),
    base(6, { id: TK_X, tenant_id: T2 })
  );
  mockPrisma.maintenanceTicketAttachment.rows.push(
    { id: ATT_A, tenant_id: T1, ticket_id: TK_A },
    { id: ATT_B, tenant_id: T1, ticket_id: TK_B }
  );
}

const base_ = `/api/tenants/${T1}/maintenance`;
const ticketsUrl = `${base_}/tenant/tickets`;
const as = (userId: string) => ({ 'x-test-user': userId });
const ids = (res: request.Response) => (res.body.data as Array<{ id: string }>).map(t => t.id).sort();
const ticketRow = (ticketId: string): any => mockPrisma.maintenanceTicket.rows.find((r: any) => r.id === ticketId);

beforeEach(() => {
  seed();
  mockUploadAttachment.mockClear();
});

describe('A2-01 — liste « Mes demandes »', () => {
  it("(a) un comptable sans droit d'administration ne reçoit que ses tickets (contact par e-mail + créés par lui)", async () => {
    const res = await request(app).get(ticketsUrl).set(as(U_ACC));
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([TK_A, TK_E].sort());
    expect(res.body.pagination.total).toBe(2);
  });

  it("(a) un tenantContactId d'un tiers dans la query est ignoré", async () => {
    const res = await request(app).get(`${ticketsUrl}?tenantContactId=${C2}`).set(as(U_ACC));
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([TK_A, TK_E].sort());
  });

  it('(a) la recherche libre ne desserre pas le périmètre (AND de propriété à côté du OR de recherche)', async () => {
    // Le faux Prisma ne sait pas évaluer `contains` : on contrôle le `where` envoyé.
    await request(app).get(`${ticketsUrl}?search=Ticket`).set(as(U_ACC));
    const calls = mockPrisma.maintenanceTicket.findMany.mock.calls;
    const where = (calls[calls.length - 1][0] as any).where;
    expect(where.tenant_id).toBe(T1);
    expect(where.OR).toHaveLength(5);
    expect(where.AND).toEqual([{ OR: [{ created_by_user_id: U_ACC }, { tenant_contact_id: C1 }] }]);
  });

  it("(h) MAINTENANCE_ADMIN : liste complète de l'agence, filtre tenantContactId respecté", async () => {
    const all = await request(app).get(ticketsUrl).set(as(U_ADMIN));
    expect(ids(all)).toEqual([TK_A, TK_B, TK_D, TK_E, TK_F].sort());
    const filtered = await request(app).get(`${ticketsUrl}?tenantContactId=${C2}`).set(as(U_ADMIN));
    expect(ids(filtered)).toEqual([TK_B, TK_D].sort());
  });

  it("(i) deux fiches au même e-mail : contact non résolu, seulement les tickets créés par l'utilisateur", async () => {
    const res = await request(app).get(ticketsUrl).set(as(U_DUP));
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([TK_F]);
  });

  it("un utilisateur sans fiche dans CETTE agence (fiche seulement dans une autre) ne voit rien d'autrui", async () => {
    const res = await request(app).get(ticketsUrl).set(as(U_NOC));
    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([]);
  });
});

describe('A2-01 — détail, annulation, suppression', () => {
  it("(b) le détail d'un ticket d'autrui est un 404 ; le sien s'ouvre", async () => {
    const other = await request(app).get(`${ticketsUrl}/${TK_B}`).set(as(U_ACC));
    expect(other.status).toBe(404);
    const own = await request(app).get(`${ticketsUrl}/${TK_A}`).set(as(U_ACC));
    expect(own.status).toBe(200);
    expect(own.body.data.id).toBe(TK_A);
  });

  it("(b) même avec un tenantContactId d'un tiers en query, le ticket d'autrui reste un 404", async () => {
    const res = await request(app).get(`${ticketsUrl}/${TK_D}?tenantContactId=${C2}`).set(as(U_ACC));
    expect(res.status).toBe(404);
  });

  it("(c) annuler un ticket DECLARED d'autrui : 404 et rien n'est modifié", async () => {
    const res = await request(app).patch(`${ticketsUrl}/${TK_D}`).set(as(U_ACC)).send({ status: 'CANCELED' });
    expect(res.status).toBe(404);
    expect(ticketRow(TK_D).status).toBe('DECLARED');
    const withContact = await request(app)
      .patch(`${ticketsUrl}/${TK_D}`)
      .set(as(U_ACC))
      .send({ status: 'CANCELED', tenantContactId: C2 });
    expect(withContact.status).toBe(404);
    expect(ticketRow(TK_D).status).toBe('DECLARED');
  });

  it("(c) modifier un ticket d'autrui : 404 et rien n'est modifié", async () => {
    const res = await request(app).patch(`${ticketsUrl}/${TK_D}`).set(as(U_ACC)).send({ title: 'Titre piraté' });
    expect(res.status).toBe(404);
    expect(ticketRow(TK_D).title).toBe('Ticket 3');
  });

  it('annuler son propre ticket reste possible', async () => {
    const res = await request(app).patch(`${ticketsUrl}/${TK_E}`).set(as(U_ACC)).send({ status: 'CANCELED' });
    expect(res.status).toBe(200);
    expect(ticketRow(TK_E).status).toBe('CANCELED');
  });

  it("(d) supprimer un ticket d'autrui : 404 et rien n'est supprimé", async () => {
    const res = await request(app).delete(`${ticketsUrl}/${TK_D}`).set(as(U_ACC));
    expect(res.status).toBe(404);
    expect(ticketRow(TK_D)).toBeDefined();
    const withContact = await request(app).delete(`${ticketsUrl}/${TK_D}`).set(as(U_ACC)).send({ tenantContactId: C2 });
    expect(withContact.status).toBe(404);
    expect(ticketRow(TK_D)).toBeDefined();
  });

  it('supprimer son propre ticket DECLARED reste possible', async () => {
    const res = await request(app).delete(`${ticketsUrl}/${TK_E}`).set(as(U_ACC));
    expect(res.status).toBe(200);
    expect(ticketRow(TK_E)).toBeUndefined();
  });

  it("(h) un administrateur garde l'accès aux tickets de tous", async () => {
    const res = await request(app).get(`${ticketsUrl}/${TK_B}`).set(as(U_ADMIN));
    expect(res.status).toBe(200);
  });
});

describe('A2-01 — commentaires', () => {
  const commentsUrl = (ticketId: string) => `${ticketsUrl}/${ticketId}/comments`;

  it("(e) commenter un ticket d'autrui, avec le contact d'un tiers dans le corps : 404, aucun commentaire", async () => {
    const res = await request(app)
      .post(commentsUrl(TK_D))
      .set(as(U_ACC))
      .send({ content: 'Bonjour', tenantContactId: C2 });
    expect(res.status).toBe(404);
    expect(mockPrisma.maintenanceTicketComment.rows).toHaveLength(0);
  });

  it("(e) sur son ticket, le contact d'un tiers dans le corps est ignoré : auteur = contact résolu", async () => {
    const res = await request(app)
      .post(commentsUrl(TK_A))
      .set(as(U_ACC))
      .send({ content: 'Bonjour', tenantContactId: C2 });
    expect(res.status).toBe(201);
    expect(mockPrisma.maintenanceTicketComment.rows).toHaveLength(1);
    expect(mockPrisma.maintenanceTicketComment.rows[0].author_contact_id).toBe(C1);
  });

  it('(i) sans fiche contact résolue (deux fiches au même e-mail) : refus 403, même sur son ticket', async () => {
    const res = await request(app)
      .post(commentsUrl(TK_F))
      .set(as(U_DUP))
      .send({ content: 'Bonjour', tenantContactId: C2 });
    expect(res.status).toBe(403);
    expect(mockPrisma.maintenanceTicketComment.rows).toHaveLength(0);
  });

  it("(i) le ticket d'autrui reste un 404 avant le refus de fiche", async () => {
    const res = await request(app).post(commentsUrl(TK_D)).set(as(U_DUP)).send({ content: 'Bonjour' });
    expect(res.status).toBe(404);
  });

  it('(h) un administrateur commente toujours avec le contact du ticket', async () => {
    const res = await request(app).post(commentsUrl(TK_B)).set(as(U_ADMIN)).send({ content: 'Pris en charge' });
    expect(res.status).toBe(201);
    expect(mockPrisma.maintenanceTicketComment.rows[0].author_contact_id).toBe(C2);
  });
});

describe('A2-01 — pièces jointes', () => {
  const attachUrl = (ticketId: string) => `${ticketsUrl}/${ticketId}/attachments`;
  const png = Buffer.from('fausse-image');

  it("(f) déposer une pièce sur un ticket d'autrui : 404, rien n'est enregistré", async () => {
    const res = await request(app)
      .post(attachUrl(TK_D))
      .set(as(U_ACC))
      .field('tenantContactId', C2)
      .attach('file', png, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(404);
    expect(mockUploadAttachment).not.toHaveBeenCalled();
  });

  it('(f) sur son ticket, le contact du client est ignoré : contact résolu côté serveur', async () => {
    const res = await request(app)
      .post(attachUrl(TK_A))
      .set(as(U_ACC))
      .field('tenantContactId', C2)
      .attach('file', png, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(mockUploadAttachment).toHaveBeenCalledTimes(1);
    const args = mockUploadAttachment.mock.calls[0] as unknown as unknown[];
    expect(args[1]).toBe(TK_A);
    expect(args[3]).toBe(U_ACC);
    expect(args[4]).toBe(C1);
  });

  it("(g) télécharger la pièce d'un ticket d'autrui : 404 ; la sienne se télécharge", async () => {
    const other = await request(app).get(`${base_}/files/${ATT_B}`).set(as(U_ACC));
    expect(other.status).toBe(404);
    expect(other.text).not.toContain('CONTENU-DE-LA-PIECE');
    const unknown = await request(app)
      .get(`${base_}/files/${id(999)}`)
      .set(as(U_ACC));
    expect(unknown.status).toBe(404);
    const own = await request(app).get(`${base_}/files/${ATT_A}`).set(as(U_ACC));
    expect(own.status).toBe(200);
    expect(own.text).toBe('CONTENU-DE-LA-PIECE');
  });

  it("(h) un administrateur télécharge toujours toute pièce de l'agence", async () => {
    const res = await request(app).get(`${base_}/files/${ATT_B}`).set(as(U_ADMIN));
    expect(res.status).toBe(200);
  });
});

describe('A2-01 — création', () => {
  const body = (extra: Record<string, unknown> = {}) => ({
    title: 'Fuite sous évier',
    category: 'PLUMBING',
    priority: 'HIGH',
    description: 'Une fuite importante sous le lavabo',
    propertyId: PROP,
    ...extra
  });

  it('(j) le tenantContactId du corps est ignoré : le ticket porte le contact résolu', async () => {
    const res = await request(app)
      .post(ticketsUrl)
      .set(as(U_ACC))
      .send(body({ tenantContactId: C2 }));
    expect(res.status).toBe(201);
    const created = ticketRow(res.body.data.id);
    expect(created.tenant_contact_id).toBe(C1);
    expect(created.created_by_user_id).toBe(U_ACC);
  });

  it("(j) sans fiche résolue, le ticket n'a pas de contact (jamais celui du corps) et reste visible de son auteur", async () => {
    const res = await request(app)
      .post(ticketsUrl)
      .set(as(U_DUP))
      .send(body({ tenantContactId: C2 }));
    expect(res.status).toBe(201);
    const created = ticketRow(res.body.data.id);
    expect(created.tenant_contact_id).toBeNull();
    expect(created.created_by_user_id).toBe(U_DUP);
    const list = await request(app).get(ticketsUrl).set(as(U_DUP));
    expect(ids(list)).toEqual([TK_F, created.id].sort());
  });

  it('(h) un administrateur garde le contact fourni', async () => {
    // Contact fourni : le bail actif est exigé (comportement historique).
    mockPrisma.rentalLease.rows.push({
      id: id(401),
      tenant_id: T1,
      property_id: PROP,
      status: 'ACTIVE',
      start_date: new Date(2026, 0, 1),
      primary_renter_client_id: null
    });
    const res = await request(app)
      .post(ticketsUrl)
      .set(as(U_ADMIN))
      .send(body({ tenantContactId: C2 }));
    expect(res.status).toBe(201);
    const created = ticketRow(res.body.data.id);
    expect(created.tenant_contact_id).toBe(C2);
    expect(created.created_by_user_id).toBe(U_ADMIN);
  });
});

describe('A2-01 — fail-closed sans périmètre', () => {
  it('un handler appelé sans le middleware de périmètre répond 403 et ne renvoie aucune donnée', async () => {
    const { listTenantTicketsHandler } = jest.requireActual('../../src/controllers/maintenance-ticket-controller');
    const bare = express();
    bare.use(express.json());
    bare.use((req: any, _res: any, next: any) => {
      req.user = { userId: U_ACC };
      req.tenantContext = { tenantId: T1 };
      next();
    });
    bare.get('/tickets', listTenantTicketsHandler);
    bare.use(errorHandler);
    const res = await request(bare).get('/tickets');
    expect(res.status).toBe(403);
    expect(res.body.data).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain('Ticket ');
  });
});
