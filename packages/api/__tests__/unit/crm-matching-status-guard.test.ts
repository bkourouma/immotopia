/**
 * A2-02 : les routes qui ECRIVENT le statut d'un bien d'une affaire exigent
 * CRM_MATCHING_RUN ou CRM_DEALS_EDIT (role agent), pas la seule lecture CRM_MATCHING_VIEW.
 */
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';

const hasPermission = jest.fn();
const hasAnyPermission = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a),
  hasAnyPermission: (...a: unknown[]) => hasAnyPermission(...a),
  hasAllPermissions: jest.fn(),
  invalidateAllUserPermissionCache: jest.fn()
}));
jest.mock('../../src/services/subscription-service', () => ({ checkSubscriptionAccess: jest.fn() }));
jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: Request, _res: Response, next: NextFunction) => {
    (req as any).user = { userId: 'u1' };
    next();
  }
}));
jest.mock('../../src/middleware/tenant-middleware', () => ({
  requireTenantAccess: (req: Request, _res: Response, next: NextFunction) => {
    (req as any).tenantContext = { tenantId: 't1' };
    next();
  }
}));
jest.mock('../../src/middleware/tenant-isolation-middleware', () => ({
  enforceTenantIsolation: (_req: Request, _res: Response, next: NextFunction) => next()
}));
jest.mock('../../src/middleware/validation-middleware', () => ({
  validate: () => (_req: Request, _res: Response, next: NextFunction) => next()
}));

const okHandlers = (_req: Request, res: Response) => res.status(200).json({ ok: true });
const controllerMock = () =>
  new Proxy({ __esModule: true }, { get: (t: any, k: string) => (k in t ? t[k] : okHandlers) });
jest.mock('../../src/controllers/crm-controller', () => controllerMock());
jest.mock('../../src/controllers/crm-calendar-controller', () => controllerMock());
jest.mock('../../src/controllers/crm-matching-controller', () => controllerMock());
jest.mock('../../src/controllers/property-matching-controller', () => controllerMock());

import crmRoutes from '../../src/routes/crm-routes';

const app = express();
app.use(express.json());
app.use('/api/tenants', crmRoutes);

const STATUS = '/api/tenants/t1/crm/deals/d1/properties/p1/status';
const ROUTES = [STATUS, `${STATUS}/legacy`];

/** Simule un role qui n'a que les permissions listees. */
const grant = (...keys: string[]) => {
  hasPermission.mockImplementation(async (_u: string, key: string) => keys.includes(key));
  hasAnyPermission.mockImplementation(async (_u: string, wanted: string[]) => wanted.some(k => keys.includes(k)));
};

beforeEach(() => {
  hasPermission.mockReset();
  hasAnyPermission.mockReset();
});

describe('statut d un bien d une affaire : garde d ecriture', () => {
  it.each(ROUTES)('%s : lecture seule (CRM_MATCHING_VIEW) -> 403', async route => {
    grant('CRM_MATCHING_VIEW');
    const res = await request(app).post(route).send({ status: 'REJECTED' });
    expect(res.status).toBe(403);
  });

  it.each(ROUTES)('%s : CRM_MATCHING_RUN -> passe la garde', async route => {
    grant('CRM_MATCHING_RUN');
    const res = await request(app).post(route).send({ status: 'REJECTED' });
    expect(res.status).toBe(200);
    expect(hasAnyPermission).toHaveBeenCalledWith('u1', ['CRM_MATCHING_RUN', 'CRM_DEALS_EDIT'], 't1');
  });
});

describe('statut d un bien d une affaire : CRM_DEALS_EDIT', () => {
  it.each(ROUTES)('%s : CRM_DEALS_EDIT seul -> passe la garde', async route => {
    grant('CRM_DEALS_EDIT');
    const res = await request(app).post(route).send({ status: 'REJECTED' });
    expect(res.status).toBe(200);
  });
});
