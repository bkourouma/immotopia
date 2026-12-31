/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Réponses qui rendaient une ligne d'agence ou de client en entier :
 *
 * - PATCH /api/tenants/:tenantId : jamais les clés de signature et de cachet ;
 * - GET /api/tenants/:tenantId/clients : droit d'écriture d'un écran qui choisit
 *   un client, et quatre champs seulement ;
 * - /api/admin/tenants... : un délégué de plateforme ne reçoit que les blocs que
 *   ses permissions lui ouvrent par leur route dédiée ; super-admin inchangé.
 *
 * Pile réelle (routeurs, gardes, `permission-service`, contrôleurs, services).
 * Seules la session, la base et l'audit sont simulés. `responseSanitizer` n'est
 * volontairement PAS monté : la preuve porte sur ce que le service sélectionne,
 * pas sur le filet qui le rattrape.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../src/utils/database', () => {
  const { createFakePrisma } = jest.requireActual('../helpers/fake-prisma');
  return { prisma: createFakePrisma() };
});

jest.mock('../../src/middleware/auth-middleware', () => ({
  ...jest.requireActual('../../src/middleware/auth-middleware'),
  authenticate: (req: any, _res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    req.user = { userId, email: `${userId}@test`, globalRole: userId === 'root' ? 'SUPER_ADMIN' : 'USER' };
    next();
  }
}));

jest.mock('../../src/middleware/session-invalidation', () => ({
  ...jest.requireActual('../../src/middleware/session-invalidation'),
  revokeTenantSessions: jest.fn(async () => undefined)
}));

jest.mock('../../src/services/audit-service', () => ({
  ...jest.requireActual('../../src/services/audit-service'),
  logAuditEvent: jest.fn(),
  recordAuditEvent: jest.fn(async () => undefined)
}));

import adminRoutes from '../../src/routes/admin-routes';
import tenantRoutes from '../../src/routes/tenant-routes';
import { errorHandler } from '../../src/middleware/error-middleware';
import { clearPermissionCache } from '../../src/services/permission-service';
import { prisma } from '../../src/utils/database';
import { matchesWhere } from '../helpers/fake-prisma';
import { agency, delegatePlatform, joinAgency, person, read } from '../helpers/tenant-scope-fixtures';

const db = prisma as any;

const app = express();
app.use(express.json());
app.use('/api/admin', adminRoutes);
app.use('/api/tenants', tenantRoutes);
app.use(errorHandler);

const PRIVATE_KEYS = ['SIGNATURE', 'CACHET', 'documentSignaturePath', 'documentStampPath'];
const expectNoPrivateKey = (text: string) => {
  for (const key of PRIVATE_KEYS) expect(text).not.toContain(key);
};

const call = (method: 'get' | 'patch' | 'post', url: string, userId: string, body?: object) =>
  request(app)[method](url).set('x-test-user', userId).send(body);

const client = (id: string, tenantId: string, clientType: string, day: number) => ({
  id,
  userId: `u-${id}`,
  tenantId,
  clientType,
  details: { crmContactId: 'CONTACT', phone: '+225-SECRET' },
  ownerTaxStatus: 'STATUT-FISCAL',
  ownerPortalEnabled: true,
  newsletterConsent: true,
  createdAt: new Date(Date.UTC(2026, 10, day)),
  user: { ...person(`u-${id}`), avatarUrl: '/AVATAR.png' }
});

beforeEach(() => {
  clearPermissionCache();
  for (const model of ['tenant', 'user', 'membership', 'userRole', 'tenantClient']) db[model].rows.length = 0;
  db.tenant.rows.push(agency('ag1'), agency('ag2'));
  db.tenant.findUnique.mockImplementation(async (args: any) =>
    read(db.tenant.rows.find((row: any) => matchesWhere(row, args.where)) ?? null, args)
  );
  // Comme Prisma : un champ `undefined` n'est pas écrit, et sans `select` la ligne entière sort.
  db.tenant.update.mockImplementation(async (args: any) => {
    const row = db.tenant.rows.find((candidate: any) => matchesWhere(candidate, args.where));
    for (const [key, value] of Object.entries(args.data)) if (value !== undefined) row[key] = value;
    return read(row, { select: args.select });
  });
  for (const id of ['admin', 'lecteur', 'compta', 'voisin', 'locataire', 'delegue', 'redacteur']) {
    db.user.rows.push({ id, globalRole: 'USER', isActive: true });
  }
  db.user.rows.push({ id: 'root', globalRole: 'SUPER_ADMIN', isActive: true });
  db.permission.rows.length = 0;
  for (const key of [
    'PLATFORM_TENANTS_VIEW',
    'PLATFORM_TENANTS_EDIT',
    'PLATFORM_MODULES_VIEW',
    'PLATFORM_SUBSCRIPTIONS_VIEW',
    'PLATFORM_INVOICES_VIEW',
    'PROPERTIES_EDIT',
    'TENANT_SETTINGS_EDIT',
    'USERS_VIEW'
  ]) {
    db.permission.rows.push({ id: key, key });
  }
  joinAgency(db, 'admin', 'ag1', ['TENANT_SETTINGS_EDIT', 'PROPERTIES_EDIT']);
  joinAgency(db, 'lecteur', 'ag1', ['PROPERTIES_VIEW', 'CRM_DEALS_VIEW', 'CRM_CONTACTS_VIEW', 'RENTAL_LEASES_VIEW']);
  joinAgency(db, 'compta', 'ag1', ['BILLING_VIEW', 'RENTAL_LEASES_VIEW']);
  joinAgency(db, 'voisin', 'ag2', ['TENANT_SETTINGS_EDIT', 'PROPERTIES_EDIT']);
  db.tenantClient.rows.push(
    client('c1', 'ag1', 'OWNER', 1),
    client('c2', 'ag1', 'RENTER', 2),
    client('c3', 'ag2', 'OWNER', 3),
    {
      id: 'tc-loc',
      userId: 'locataire',
      tenantId: 'ag1',
      clientType: 'RENTER',
      createdAt: new Date(0),
      user: person('x')
    }
  );
});

describe('PATCH /api/tenants/:tenantId', () => {
  it('administrateur d’agence : la fiche à jour, sans clé de signature ni de cachet', async () => {
    const res = await call('patch', '/api/tenants/ag1', 'admin', { name: 'Nouveau nom', city: 'Bouaké' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: 'ag1',
      name: 'Nouveau nom',
      city: 'Bouaké',
      legalName: 'ag1 SARL',
      logoUrl: '/uploads/logos/x.png',
      status: 'ACTIVE'
    });
    expectNoPrivateKey(res.text);
    // La base garde les deux clés : seule la réponse les tait.
    expect(db.tenant.rows[0].documentSignaturePath).toBe('branding/SIGNATURE');
  });

  it.each(['lecteur', 'compta', 'voisin', 'locataire'])('%s : 403, rien n’est écrit', async userId => {
    const res = await call('patch', '/api/tenants/ag1', userId, { name: 'Pirate' });
    expect(res.status).toBe(403);
    expect(db.tenant.rows[0].name).toBe('Agence ag1');
  });
});

describe('GET /api/tenants/:tenantId/clients', () => {
  const url = '/api/tenants/ag1/clients';

  it.each(['PROPERTIES_CREATE', 'PROPERTIES_EDIT', 'CRM_DEALS_EDIT', 'RENTAL_LEASES_EDIT'])(
    '%s seul : la liste de l’agence, quatre champs par client',
    async permission => {
      joinAgency(db, 'redacteur', 'ag1', [permission]);
      const res = await call('get', url, 'redacteur');
      expect(res.status).toBe(200);
      expect(res.body.data.map((row: any) => row.id)).toEqual(['c2', 'c1', 'tc-loc']);
      expect(res.body.data[1]).toEqual({
        id: 'c1',
        userId: 'u-c1',
        clientType: 'OWNER',
        user: { id: 'u-c1', email: 'u-c1@agence.test', fullName: 'Nom u-c1' }
      });
      for (const secret of ['SECRET', 'CONTACT', 'STATUT-FISCAL', 'AVATAR', 'EMPREINTE']) {
        expect(res.text).not.toContain(secret);
      }
    }
  );

  it.each([
    ['droits de lecture seulement', 'lecteur'],
    ['comptable', 'compta'],
    ['collaborateur d’une autre agence', 'voisin'],
    ['client de portail', 'locataire']
  ])('%s : 403, aucun client', async (_label, userId) => {
    const res = await call('get', url, userId);
    expect(res.status).toBe(403);
    expect(res.body).not.toHaveProperty('data');
    expect(res.text).not.toContain('@agence.test');
  });

  it('super-admin : la liste, même réduite', async () => {
    const res = await call('get', url, 'root');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(3);
    expect(res.text).not.toContain('SECRET');
  });
});

describe('GET /api/admin/tenants/:tenantId', () => {
  const url = '/api/admin/tenants/ag1';
  const asDelegate = (...permissions: string[]) => {
    delegatePlatform(db, 'delegue', ['PLATFORM_TENANTS_VIEW', ...permissions]);
    return call('get', url, 'delegue');
  };

  it('PLATFORM_TENANTS_VIEW seul : identité, aucun autre bloc', async () => {
    const res = await asDelegate();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 'ag1', name: 'Agence ag1', legalName: 'ag1 SARL', status: 'ACTIVE' });
    for (const block of ['subscription', 'modules', 'clients', 'memberships']) {
      expect(res.body.data).not.toHaveProperty(block);
    }
    for (const secret of ['FA-', 'NOTE-INTERNE', 'META-INTERNE', 'SECRET', '@agence.test', 'ACTIVEUR']) {
      expect(res.text).not.toContain(secret);
    }
    expectNoPrivateKey(res.text);
  });

  it('avec PLATFORM_SUBSCRIPTIONS_VIEW : l’abonnement, sans facture', async () => {
    const res = await asDelegate('PLATFORM_SUBSCRIPTIONS_VIEW');
    expect(res.body.data.subscription).toMatchObject({ id: 'sub1', billingCycle: 'MONTHLY' });
    expect(res.body.data.subscription).not.toHaveProperty('invoices');
    expect(res.text).not.toContain('FA-');
    expect(res.text).not.toContain('NOTE-INTERNE');
  });

  it('avec PLATFORM_INVOICES_VIEW : dix factures PLATFORM, brouillon compris, pas l’abonnement', async () => {
    const { data } = (await asDelegate('PLATFORM_INVOICES_VIEW')).body;
    expect(Object.keys(data.subscription).sort()).toEqual(['id', 'invoices']);
    expect(data.subscription.invoices).toHaveLength(10);
    expect(data.subscription.invoices[0]).toMatchObject({ id: 'FA-BROUILLON', status: 'DRAFT' });
    expect(data.subscription.invoices.map((i: any) => i.id)).not.toContain('FA-LOYER');
  });

  it('avec PLATFORM_MODULES_VIEW : les modules seulement', async () => {
    const res = await asDelegate('PLATFORM_MODULES_VIEW');
    expect(res.body.data.modules[0]).toMatchObject({ moduleKey: 'MODULE_AGENCY', enabled: true });
    expect(res.body.data).not.toHaveProperty('subscription');
  });

  it('délégué, agence inconnue : 404', async () => {
    delegatePlatform(db, 'delegue', ['PLATFORM_TENANTS_VIEW']);
    expect((await call('get', '/api/admin/tenants/inconnue', 'delegue')).status).toBe(404);
  });

  it('administrateur d’agence sans droit de plateforme : 403', async () => {
    const res = await call('get', url, 'admin');
    expect(res.status).toBe(403);
    expect(res.body).not.toHaveProperty('data');
  });

  it('super-admin : fiche complète inchangée', async () => {
    const res = await call('get', url, 'root');
    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.memberships).toHaveLength(1);
    expect(data.clients[0].details).toEqual({ note: 'SECRET' });
    expect(data.modules).toHaveLength(1);
    expect(data.subscription.metadata).toEqual({ interne: 'META-INTERNE' });
    expect(data.subscription.invoices).toHaveLength(10);
    expect(data.subscription.invoices[0]).toMatchObject({ id: 'FA-BROUILLON', notes: 'NOTE-INTERNE' });
  });

  it('super-admin rétrogradé (jeton encore valable), devenu délégué : blocs selon ses droits, sans attendre le cache', async () => {
    // Remplit le cache avec toutes les permissions du super-admin.
    expect((await call('get', url, 'root')).status).toBe(200);
    db.user.rows.find((row: any) => row.id === 'root').globalRole = 'USER';
    delegatePlatform(db, 'root', ['PLATFORM_TENANTS_VIEW']);
    const res = await call('get', url, 'root');
    expect(res.status).toBe(200);
    for (const block of ['subscription', 'modules', 'clients', 'memberships']) {
      expect(res.body.data).not.toHaveProperty(block);
    }
  });
});

describe('Autres réponses de plateforme qui rendent une agence', () => {
  beforeEach(() => delegatePlatform(db, 'delegue', ['PLATFORM_TENANTS_VIEW', 'PLATFORM_TENANTS_EDIT']));

  it.each([
    ['modification', 'patch', '', { name: 'Renommée' }, { name: 'Renommée' }],
    ['suspension', 'post', '/suspend', {}, { status: 'SUSPENDED', isActive: false }],
    ['activation', 'post', '/activate', {}, { status: 'ACTIVE', isActive: true }]
  ] as const)('%s : fiche à jour, sans clé privée', async (_label, method, path, body, expected) => {
    const res = await call(method, `/api/admin/tenants/ag1${path}`, 'delegue', body);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 'ag1', legalName: 'ag1 SARL', ...expected });
    expectNoPrivateKey(res.text);
  });

  it('liste des agences : sans clé privée, abonnement et modules résumés', async () => {
    delegatePlatform(db, 'delegue', ['PLATFORM_SUBSCRIPTIONS_VIEW', 'PLATFORM_MODULES_VIEW']);
    const res = await call('get', '/api/admin/tenants', 'delegue');
    expect(res.status).toBe(200);
    expect(res.body.data.tenants).toHaveLength(2);
    expect(res.body.data.tenants[0]).toMatchObject({
      legalName: expect.any(String),
      subscription: { status: 'ACTIVE' },
      modules: [{ moduleKey: 'MODULE_AGENCY' }]
    });
    expectNoPrivateKey(res.text);
    expect(res.text).not.toContain('META-INTERNE');
  });
});
