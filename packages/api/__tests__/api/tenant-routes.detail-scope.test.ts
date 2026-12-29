/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * GET /api/tenants/:tenantId : chaque bloc n'est rendu qu'à qui y a déjà droit
 * par sa route dédiée (collaborateurs : USERS_VIEW ; abonnement et factures :
 * TENANT_SETTINGS_VIEW ; clients : droits d'écriture des biens, ventes et baux),
 * les factures en brouillon restent au super-admin.
 *
 * Pile réelle : routeur, `requireTenantAccess`, `requireTenantCollaborator`,
 * `permission-service`, contrôleur et service. Seules la session et la base
 * sont simulées ; la base applique `select`, `where`, `orderBy` et `take`.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../src/utils/database', () => {
  const { createFakePrisma } = jest.requireActual('../helpers/fake-prisma');
  return { prisma: createFakePrisma() };
});

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    req.user = { userId, email: `${userId}@test`, globalRole: userId === 'root' ? 'SUPER_ADMIN' : 'USER' };
    next();
  }
}));

import tenantRoutes from '../../src/routes/tenant-routes';
import { errorHandler } from '../../src/middleware/error-middleware';
import { clearPermissionCache } from '../../src/services/permission-service';
import { prisma } from '../../src/utils/database';
import { matchesWhere } from '../helpers/fake-prisma';
import { agency, joinAgency, read } from '../helpers/tenant-scope-fixtures';

const db = prisma as any;

const app = express();
app.use(express.json());
app.use('/api/tenants', tenantRoutes);
app.use(errorHandler);

const join = (userId: string, tenantId: string, permissions: string[]) => joinAgency(db, userId, tenantId, permissions);

const get = (userId: string, tenantId = 'ag1') =>
  request(app).get(`/api/tenants/${tenantId}`).set('x-test-user', userId);

beforeEach(() => {
  clearPermissionCache();
  for (const model of ['tenant', 'user', 'membership', 'userRole', 'tenantClient']) db[model].rows.length = 0;
  db.tenant.rows.push(agency('ag1'), agency('ag2'));
  db.tenant.findUnique.mockImplementation(async (args: any) =>
    read(db.tenant.rows.find((row: any) => matchesWhere(row, args.where)) ?? null, args)
  );
  db.tenant.findUnique.mockClear();
  for (const id of ['simple', 'rh', 'compta', 'admin', 'voisin', 'locataire', 'redacteur']) {
    db.user.rows.push({ id, globalRole: 'USER', isActive: true });
  }
  db.user.rows.push({ id: 'root', globalRole: 'SUPER_ADMIN', isActive: true });
  join('simple', 'ag1', ['PROPERTIES_VIEW']);
  join('rh', 'ag1', ['USERS_VIEW']);
  join('compta', 'ag1', ['TENANT_SETTINGS_VIEW']);
  join('admin', 'ag1', ['USERS_VIEW', 'TENANT_SETTINGS_VIEW']);
  join('voisin', 'ag2', ['USERS_VIEW', 'TENANT_SETTINGS_VIEW']);
  db.tenantClient.rows.push({ id: 'tc1', userId: 'locataire', tenantId: 'ag1', clientType: 'RENTER' });
});

describe('GET /api/tenants/:tenantId : blocs selon les droits', () => {
  it('collaborateur sans droit : identité de l’agence, ni collaborateurs, ni abonnement, ni factures', async () => {
    const res = await get('simple');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: 'ag1',
      type: 'AGENCY',
      status: 'ACTIVE',
      legalName: 'ag1 SARL',
      contactPhone: '+2250102030405',
      timeZone: 'Africa/Abidjan',
      logoUrl: '/uploads/logos/x.png'
    });
    expect(res.body.data).not.toHaveProperty('memberships');
    expect(res.body.data).not.toHaveProperty('subscription');
    expect(res.text).not.toContain('admin@agence.test');
    expect(res.text).not.toContain('lastLoginAt');
    expect(res.text).not.toContain('FA-');
    expect(res.body.data).not.toHaveProperty('clients');
    expect(res.text).not.toContain('client1@agence.test');
  });

  it.each(['PROPERTIES_CREATE', 'PROPERTIES_EDIT', 'CRM_DEALS_EDIT', 'RENTAL_LEASES_EDIT'])(
    '%s : les clients, réduits à leur identité',
    async permission => {
      join('redacteur', 'ag1', [permission]);
      const res = await get('redacteur');
      expect(res.body.data.clients).toEqual([
        {
          id: 'cl1',
          userId: 'client1',
          clientType: 'OWNER',
          user: { id: 'client1', email: 'client1@agence.test', fullName: 'Nom client1' }
        }
      ]);
      expect(res.body.data).not.toHaveProperty('memberships');
      expect(res.body.data).not.toHaveProperty('subscription');
    }
  );

  it('USERS_VIEW seul : les collaborateurs, pas l’abonnement', async () => {
    const { data } = (await get('rh')).body;
    expect(data.memberships[0].user).toMatchObject({ email: 'admin@agence.test', fullName: 'Nom admin' });
    expect(data).not.toHaveProperty('subscription');
  });

  it('TENANT_SETTINGS_VIEW seul : abonnement et factures, pas les collaborateurs', async () => {
    const { data } = (await get('compta')).body;
    expect(data.subscription).toMatchObject({ id: 'sub1', status: 'ACTIVE' });
    expect(data).not.toHaveProperty('memberships');
  });

  it('administrateur d’agence : tous les blocs, dix factures PLATFORM émises, aucun brouillon', async () => {
    const res = await get('admin');
    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.memberships).toHaveLength(1);
    expect(data.subscription.invoices.map((i: any) => i.id)).toEqual(
      [12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map(n => `FA-${n}`)
    );
  });

  it('jamais de champ interne pour l’agence, même administrateur', async () => {
    const { text } = await get('admin');
    for (const secret of [
      'EMPREINTE',
      'SIGNATURE',
      'CACHET',
      'SECRET',
      'META-INTERNE',
      'NOTE-INTERNE',
      'comboDiscount',
      'nextBillingAt',
      'ACTIVEUR'
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it('super-admin : fiche complète inchangée, brouillons compris', async () => {
    const res = await get('root');
    expect(res.status).toBe(200);
    const { data } = res.body;
    expect(data.memberships).toHaveLength(1);
    expect(data.clients[0].details).toEqual({ note: 'SECRET' });
    expect(data.subscription.metadata).toEqual({ interne: 'META-INTERNE' });
    expect(data.subscription.invoices).toHaveLength(10);
    expect(data.subscription.invoices[0]).toMatchObject({ id: 'FA-BROUILLON', status: 'DRAFT' });
    expect(res.text).not.toContain('EMPREINTE');
  });

  it('super-admin, agence inconnue : 404', async () => {
    expect((await get('root', 'inconnue')).status).toBe(404);
  });

  it('super-admin rétrogradé (jeton encore valable) : traité comme un simple membre', async () => {
    db.user.rows.find((row: any) => row.id === 'root').globalRole = 'USER';
    expect((await get('root')).status).toBe(403);
    join('root', 'ag1', []);
    const res = await get('root');
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty('subscription');
    expect(res.body.data).not.toHaveProperty('memberships');
  });

  it('administrateur désactivé resté client de l’agence : 403', async () => {
    db.membership.rows.find((row: any) => row.userId === 'admin').status = 'DISABLED';
    db.tenantClient.rows.push({ id: 'tc2', userId: 'admin', tenantId: 'ag1', clientType: 'OWNER' });
    const res = await get('admin');
    expect(res.status).toBe(403);
    expect(res.body).not.toHaveProperty('data');
  });

  it.each([
    ['administrateur d’une autre agence', 'voisin'],
    ['client de portail de l’agence', 'locataire']
  ])('%s : 403, sans donnée de l’agence', async (_label, userId) => {
    const res = await get(userId);
    expect(res.status).toBe(403);
    expect(res.body).not.toHaveProperty('data');
    expect(res.text).not.toContain('Agence ag1');
  });
});
