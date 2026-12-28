/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Réponses de plateforme qui résument une agence : PLATFORM_TENANTS_VIEW n'ouvre
 * que l'identité ; modules, abonnement et factures ont chacun leur permission.
 *
 * - GET /api/admin/tenants (liste, et ses filtres qui trahiraient un bloc) ;
 * - GET /api/admin/tenants/:tenantId/stats et /activity ;
 * - GET /api/admin/tenants/:tenantId/subscription (factures).
 *
 * Pile réelle (routeur, gardes, `permission-service`, contrôleurs, services).
 * Seules la session, la base et l'audit sont simulés.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../src/utils/database', () => {
  const { createFakePrisma } = jest.requireActual('../helpers/fake-prisma');
  return {
    prisma: Object.assign(createFakePrisma(), {
      subscription: { findUnique: jest.fn() },
      tenantModule: { findMany: jest.fn() }
    })
  };
});

jest.mock('../../src/middleware/auth-middleware', () => ({
  ...jest.requireActual('../../src/middleware/auth-middleware'),
  authenticate: (req: any, _res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    req.user = { userId, email: `${userId}@test`, globalRole: userId === 'root' ? 'SUPER_ADMIN' : 'USER' };
    next();
  }
}));

jest.mock('../../src/services/subscription-admin-extras-service', () => ({
  ...jest.requireActual('../../src/services/subscription-admin-extras-service'),
  selectNearLimitTenantIds: jest.fn(async (ids: string[]) => ids.slice(0, 1))
}));

import adminRoutes from '../../src/routes/admin-routes';
import { errorHandler } from '../../src/middleware/error-middleware';
import { clearPermissionCache } from '../../src/services/permission-service';
import { prisma } from '../../src/utils/database';
import { agency, delegatePlatform, joinAgency, read } from '../helpers/tenant-scope-fixtures';

const db = prisma as any;

const app = express();
app.use(express.json());
app.use('/api/admin', adminRoutes);
app.use(errorHandler);

const get = (path: string, userId: string) => request(app).get(`/api/admin/tenants${path}`).set('x-test-user', userId);
const asDelegate = (path: string, ...permissions: string[]) => {
  delegatePlatform(db, 'delegue', ['PLATFORM_TENANTS_VIEW', ...permissions]);
  return get(path, 'delegue');
};

const PLATFORM_KEYS = [
  'PLATFORM_TENANTS_VIEW',
  'PLATFORM_MODULES_VIEW',
  'PLATFORM_SUBSCRIPTIONS_VIEW',
  'PLATFORM_INVOICES_VIEW'
];

beforeEach(() => {
  jest.clearAllMocks();
  clearPermissionCache();
  for (const model of ['tenant', 'user', 'membership', 'userRole', 'permission']) db[model].rows.length = 0;
  db.tenant.rows.push(agency('ag1'), agency('ag2'));
  for (const id of ['admin', 'delegue']) db.user.rows.push({ id, globalRole: 'USER', isActive: true });
  db.user.rows.push({ id: 'root', globalRole: 'SUPER_ADMIN', isActive: true });
  for (const key of PLATFORM_KEYS) db.permission.rows.push({ id: key, key });
  joinAgency(db, 'admin', 'ag1', ['TENANT_SETTINGS_EDIT']);

  const agencyRow = (id: string) => db.tenant.rows.find((row: any) => row.id === id);
  db.subscription.findUnique.mockImplementation(async (args: any) => {
    const row = agencyRow(args.where.tenantId)?.subscription;
    return row ? read({ ...row, currentPeriodEnd: new Date('2027-01-31') }, args) : null;
  });
  db.tenantModule.findMany.mockImplementation(async (args: any) =>
    read(agencyRow(args.where.tenantId)?.modules ?? [], { select: args.select })
  );
});

describe('GET /api/admin/tenants', () => {
  it('PLATFORM_TENANTS_VIEW seul : identité, ni abonnement ni modules', async () => {
    const res = await asDelegate('');
    expect(res.status).toBe(200);
    expect(res.body.data.tenants).toHaveLength(2);
    for (const row of res.body.data.tenants) {
      expect(row).toMatchObject({ legalName: expect.any(String), status: 'ACTIVE' });
      expect(row).not.toHaveProperty('subscription');
      expect(row).not.toHaveProperty('modules');
    }
    expect(res.text).not.toContain('MODULE_AGENCY');
  });

  it('chaque droit ouvre son bloc, et lui seul', async () => {
    const [withSubscription] = (await asDelegate('', 'PLATFORM_SUBSCRIPTIONS_VIEW')).body.data.tenants;
    expect(withSubscription.subscription).toEqual({ status: 'ACTIVE' });
    expect(withSubscription).not.toHaveProperty('modules');

    db.userRole.rows.length = 0;
    const [withModules] = (await asDelegate('', 'PLATFORM_MODULES_VIEW')).body.data.tenants;
    expect(withModules.modules).toEqual([{ moduleKey: 'MODULE_AGENCY' }]);
    expect(withModules).not.toHaveProperty('subscription');
  });

  it.each(['?plan=PRO', '?nearLimit=true', '?module=MODULE_AGENCY'])(
    'filtre %s sans le droit du bloc : 403, aucune agence',
    async query => {
      const res = await asDelegate(query);
      expect(res.status).toBe(403);
      expect(res.body).not.toHaveProperty('data');
      expect(db.tenant.findMany).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['?nearLimit=true', 'PLATFORM_SUBSCRIPTIONS_VIEW'],
    ['?nearLimit=false', undefined]
  ])('filtre %s avec %s : 200', async (query, permission) => {
    expect((await asDelegate(query, ...(permission ? [permission] : []))).status).toBe(200);
  });

  it('super-admin : abonnement et modules, filtres ouverts', async () => {
    const res = await get('?nearLimit=true', 'root');
    expect(res.status).toBe(200);
    expect(res.body.data.tenants[0]).toMatchObject({
      subscription: { status: 'ACTIVE' },
      modules: [{ moduleKey: 'MODULE_AGENCY' }]
    });
  });
});

describe.each([
  ['/ag1/stats', 'enabledModules', ['MODULE_AGENCY']],
  ['/ag1/activity', 'modules', { enabled: 1, modules: [{ key: 'MODULE_AGENCY' }] }]
])('GET /api/admin/tenants%s', (path, modulesKey, modulesValue) => {
  it('PLATFORM_TENANTS_VIEW seul : ni modules ni abonnement, non lus en base', async () => {
    const res = await asDelegate(path);
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty(modulesKey);
    expect(res.body.data).not.toHaveProperty('subscription');
    expect(res.text).toMatch(/"(collaboratorCount|total)":1/);
    expect(db.subscription.findUnique).not.toHaveBeenCalled();
    expect(db.tenantModule.findMany).not.toHaveBeenCalled();
  });

  it('avec PLATFORM_MODULES_VIEW : les modules seulement', async () => {
    const { data } = (await asDelegate(path, 'PLATFORM_MODULES_VIEW')).body;
    expect(data[modulesKey]).toEqual(modulesValue);
    expect(data).not.toHaveProperty('subscription');
  });

  it('avec PLATFORM_SUBSCRIPTIONS_VIEW : l’abonnement seulement', async () => {
    const { data } = (await asDelegate(path, 'PLATFORM_SUBSCRIPTIONS_VIEW')).body;
    expect(data.subscription).toMatchObject({ status: 'ACTIVE', billingCycle: 'MONTHLY' });
    expect(data).not.toHaveProperty(modulesKey);
  });

  it('avec le droit, agence sans abonnement : `null`, distinct d’un bloc absent', async () => {
    db.tenant.rows[0].subscription = null;
    const { data } = (await asDelegate(path, 'PLATFORM_SUBSCRIPTIONS_VIEW')).body;
    expect(data).toHaveProperty('subscription', null);
  });

  it('super-admin : les deux blocs', async () => {
    const { data } = (await get(path, 'root')).body;
    expect(data[modulesKey]).toEqual(modulesValue);
    expect(data.subscription).toMatchObject({ status: 'ACTIVE' });
  });

  it('administrateur d’agence sans droit de plateforme : 403', async () => {
    expect((await get(path, 'admin')).status).toBe(403);
  });
});

describe('GET /api/admin/tenants/:tenantId/subscription', () => {
  const path = '/ag1/subscription';

  it('PLATFORM_SUBSCRIPTIONS_VIEW seul : l’abonnement, sans facture', async () => {
    const res = await asDelegate(path, 'PLATFORM_SUBSCRIPTIONS_VIEW');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 'sub1', status: 'ACTIVE', billingCycle: 'MONTHLY' });
    expect(res.body.data).not.toHaveProperty('invoices');
    for (const secret of ['FA-', 'NOTE-INTERNE']) expect(res.text).not.toContain(secret);
  });

  it('avec PLATFORM_INVOICES_VIEW : dix factures PLATFORM, brouillon compris, aucune facture de loyer', async () => {
    const { data } = (await asDelegate(path, 'PLATFORM_SUBSCRIPTIONS_VIEW', 'PLATFORM_INVOICES_VIEW')).body;
    expect(data.invoices).toHaveLength(10);
    expect(data.invoices[0]).toMatchObject({ id: 'FA-BROUILLON', status: 'DRAFT' });
    expect(data.invoices.map((row: any) => row.id)).not.toContain('FA-LOYER');
  });

  it('PLATFORM_INVOICES_VIEW sans PLATFORM_SUBSCRIPTIONS_VIEW : 403', async () => {
    expect((await asDelegate(path, 'PLATFORM_INVOICES_VIEW')).status).toBe(403);
  });

  it('super-admin : réponse inchangée, dix dernières factures et notes', async () => {
    const { data } = (await get(path, 'root')).body;
    expect(data.invoices).toHaveLength(10);
    expect(data.invoices[0]).toMatchObject({ id: 'FA-BROUILLON', notes: 'NOTE-INTERNE' });
    expect(data.metadata).toEqual({ interne: 'META-INTERNE' });
  });

  it('agence sans abonnement : 404', async () => {
    db.tenant.rows[0].subscription = null;
    expect((await asDelegate(path, 'PLATFORM_SUBSCRIPTIONS_VIEW')).status).toBe(404);
  });
});
