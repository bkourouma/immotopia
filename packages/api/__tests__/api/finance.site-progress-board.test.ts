import express from 'express';
import request from 'supertest';

/**
 * Avancement physique pour le Chef de chantier (droit dedie
 * `FINANCE_SITE_PROGRESS_RECORD`) : gardes elargies et route
 * `GET /finance/sites-progress`.
 *
 * Contrairement a `finance.pilotage.test.ts` (gardes remplaces par des
 * passe-plats), les VRAIS gardes (`finance-rbac-middleware`, `rbac-middleware`)
 * sont montes ; seul `permission-service` est simule, avec un ensemble de
 * droits par test, pour prouver ce que chaque porteur de droit obtient.
 */

let heldPermissions: string[] = [];

jest.mock('../../src/services/permission-service', () => ({
  hasPermission: jest.fn(async (_userId: string, key: string) => heldPermissions.includes(key)),
  hasAnyPermission: jest.fn(async (_userId: string, keys: string[]) => keys.some(key => heldPermissions.includes(key))),
  hasAllPermissions: jest.fn(async (_userId: string, keys: string[]) =>
    keys.every(key => heldPermissions.includes(key))
  )
}));

jest.mock('../../src/services/subscription-service', () => ({
  checkSubscriptionAccess: jest.fn(async () => ({ hasAccess: true, isReadOnly: false }))
}));

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { userId: 'user-chef', globalRole: 'USER' };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-middleware', () => ({
  requireTenantAccess: (req: any, _res: any, next: any) => {
    req.tenantContext = { tenantId: req.params.tenantId, isCollaborator: true, isClient: false };
    next();
  }
}));

const SITES = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    tenantId: 'tenant-A',
    name: 'Villa Kipé',
    zone: 'Cocody',
    status: 'IN_PROGRESS',
    progressPercent: 40,
    finalCost: 9999,
    budgetThresholdPercent: 80
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    tenantId: 'tenant-A',
    name: 'Atelier Abobo',
    zone: null,
    status: 'PLANNED',
    progressPercent: 0,
    finalCost: null,
    budgetThresholdPercent: null
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    tenantId: 'tenant-B',
    name: 'Chantier autre agence',
    zone: null,
    status: 'IN_PROGRESS',
    progressPercent: 90,
    finalCost: null,
    budgetThresholdPercent: null
  }
];
const ENTRIES = [
  { tenantId: 'tenant-A', siteId: SITES[0].id, entryDate: new Date('2026-09-01T00:00:00.000Z') },
  { tenantId: 'tenant-A', siteId: SITES[0].id, entryDate: new Date('2026-10-05T00:00:00.000Z') },
  { tenantId: 'tenant-B', siteId: SITES[2].id, entryDate: new Date('2026-11-01T00:00:00.000Z') }
];

const siteFindMany = jest.fn(async ({ where, select }: any) =>
  SITES.filter(site => site.tenantId === where.tenantId)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(site => Object.fromEntries(Object.keys(select).map(key => [key, (site as any)[key]])))
);
const entryGroupBy = jest.fn(async ({ where }: any) => {
  const latest = new Map<string, Date>();
  for (const entry of ENTRIES.filter(e => e.tenantId === where.tenantId)) {
    const current = latest.get(entry.siteId);
    if (!current || entry.entryDate > current) latest.set(entry.siteId, entry.entryDate);
  }
  return Array.from(latest, ([siteId, date]) => ({ siteId, _max: { entryDate: date } }));
});

jest.mock('../../src/utils/database', () => ({
  prisma: {
    constructionSite: { findMany: (...args: any[]) => siteFindMany(...(args as [any])) },
    siteProgressEntry: { groupBy: (...args: any[]) => entryGroupBy(...(args as [any])) },
    $transaction: async (callback: any) => callback({})
  }
}));

const recordSiteProgressTx = jest.fn();
const listSiteProgress = jest.fn();
jest.mock('../../src/lib/finance/site-progress', () => ({
  ...jest.requireActual('../../src/lib/finance/site-progress'),
  recordSiteProgressTx: (...args: any[]) => recordSiteProgressTx(...args),
  listSiteProgress: (...args: any[]) => listSiteProgress(...args)
}));

import { errorHandler } from '../../src/middleware/error-middleware';
import financePilotageRoutes from '../../src/routes/finance-pilotage-routes';

const app = express();
app.use(express.json());
app.use('/api', financePilotageRoutes);
app.use(errorHandler);

const SITE_ID = SITES[0].id;
const BOARD = '/api/tenants/tenant-A/finance/sites-progress';
const HISTORY = `/api/tenants/tenant-A/finance/sites/${SITE_ID}/progress`;
const ENTRY = {
  id: 'p1',
  siteId: SITE_ID,
  entryDate: new Date('2026-10-05'),
  percent: 50,
  note: null,
  createdByUserId: 'user-chef',
  createdByLabel: 'Chef',
  createdAt: new Date('2026-10-05T08:00:00.000Z')
};

beforeEach(() => {
  jest.clearAllMocks();
  heldPermissions = [];
  listSiteProgress.mockResolvedValue([ENTRY]);
  recordSiteProgressTx.mockResolvedValue(ENTRY);
});

describe("gardes de l'avancement physique", () => {
  it('refusent en 403 sans aucun des deux droits', async () => {
    heldPermissions = ['FINANCE_REPORTS_READ', 'FINANCE_DOCUMENTS_CREATE', 'STOCK_COUNT'];

    expect((await request(app).get(BOARD)).status).toBe(403);
    expect((await request(app).get(HISTORY)).status).toBe(403);
    const post = await request(app).post(HISTORY).send({ entryDate: '2026-10-05', percent: 50 });
    expect(post.status).toBe(403);
    expect(recordSiteProgressTx).not.toHaveBeenCalled();
  });

  it('ouvrent les deux GET et le POST au seul FINANCE_SITE_PROGRESS_RECORD', async () => {
    heldPermissions = ['FINANCE_SITE_PROGRESS_RECORD'];

    expect((await request(app).get(BOARD)).status).toBe(200);
    expect((await request(app).get(HISTORY)).status).toBe(200);
    const post = await request(app).post(HISTORY).send({ entryDate: '2026-10-05', percent: 50 });
    expect(post.status).toBe(201);
  });

  it('gardent leurs droits historiques : lecture des comptes pour les GET, gestion des chantiers pour le POST', async () => {
    heldPermissions = ['FINANCE_ACCOUNTS_READ'];
    expect((await request(app).get(BOARD)).status).toBe(200);
    expect((await request(app).get(HISTORY)).status).toBe(200);
    expect((await request(app).post(HISTORY).send({ entryDate: '2026-10-05', percent: 50 })).status).toBe(403);

    heldPermissions = ['FINANCE_SITES_MANAGE'];
    expect((await request(app).post(HISTORY).send({ entryDate: '2026-10-05', percent: 50 })).status).toBe(201);
  });

  it("n'ouvrent aucune autre route du pilotage au seul droit d'avancement", async () => {
    heldPermissions = ['FINANCE_SITE_PROGRESS_RECORD'];

    expect((await request(app).get('/api/tenants/tenant-A/finance/budget-alerts')).status).toBe(403);
    expect((await request(app).get('/api/tenants/tenant-A/finance/sites/dashboard')).status).toBe(403);
    expect(
      (await request(app).get(`/api/tenants/tenant-A/finance/sites/${SITE_ID}/budget-alert-threshold`)).status
    ).toBe(403);
  });
});

describe("e-mail de l'auteur d'un relevé (M1)", () => {
  it('ne le révèle pas au porteur du seul droit de saisie, le révèle à qui lit les comptes', async () => {
    heldPermissions = ['FINANCE_SITE_PROGRESS_RECORD'];
    await request(app).get(HISTORY);
    await request(app).post(HISTORY).send({ entryDate: '2026-10-05', percent: 50 });
    expect(listSiteProgress).toHaveBeenLastCalledWith('tenant-A', SITE_ID, { revealCreatorEmail: false });
    expect(recordSiteProgressTx.mock.calls[0][2].revealCreatorEmail).toBe(false);

    heldPermissions = ['FINANCE_SITE_PROGRESS_RECORD', 'FINANCE_ACCOUNTS_READ'];
    await request(app).get(HISTORY);
    expect(listSiteProgress).toHaveBeenLastCalledWith('tenant-A', SITE_ID, { revealCreatorEmail: true });
  });
});

describe('GET /tenants/:tenantId/finance/sites-progress', () => {
  it('ne renvoie que les six champs du contrat, triés par nom, sans montant', async () => {
    heldPermissions = ['FINANCE_SITE_PROGRESS_RECORD'];

    const response = await request(app).get(BOARD);

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(response.body.data).toEqual([
      {
        id: SITES[1].id,
        name: 'Atelier Abobo',
        zone: null,
        status: 'PLANNED',
        progressPercent: 0,
        closedAt: null,
        lastEntryDate: null
      },
      {
        id: SITE_ID,
        name: 'Villa Kipé',
        zone: 'Cocody',
        status: 'IN_PROGRESS',
        progressPercent: 40,
        closedAt: null,
        lastEntryDate: '2026-10-05T00:00:00.000Z'
      }
    ]);
    for (const row of response.body.data) {
      expect(Object.keys(row).sort()).toEqual([
        'closedAt',
        'id',
        'lastEntryDate',
        'name',
        'progressPercent',
        'status',
        'zone'
      ]);
    }
    expect(JSON.stringify(response.body)).not.toMatch(/finalCost|budget|9999/i);
  });

  it("filtre par agence et n'interroge la base qu'en deux requêtes (pas de N+1)", async () => {
    heldPermissions = ['FINANCE_SITE_PROGRESS_RECORD'];

    const other = await request(app).get('/api/tenants/tenant-B/finance/sites-progress');

    expect(other.body.data.map((row: any) => row.name)).toEqual(['Chantier autre agence']);
    expect(siteFindMany).toHaveBeenCalledTimes(1);
    expect(entryGroupBy).toHaveBeenCalledTimes(1);
    expect(siteFindMany.mock.calls[0][0].where).toEqual({ tenantId: 'tenant-B' });
    expect(entryGroupBy.mock.calls[0][0].where).toEqual({ tenantId: 'tenant-B' });
    const select = siteFindMany.mock.calls[0][0].select;
    expect(Object.keys(select).sort()).toEqual(['closedAt', 'id', 'name', 'progressPercent', 'status', 'zone']);
  });
});
