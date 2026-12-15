import express from 'express';
import request from 'supertest';

/**
 * RBAC des routes du générateur de documents (`routes/document-generator-routes.ts`) : chaque
 * route répond 401 sans authentification, 403 sans `DOCUMENT_GENERATOR_USE` et atteint le
 * contrôleur avec elle. Auth, tenant et isolation sont des passe-plats (l'auth refuse sans
 * en-tête, pour le cas 401) ; le service de permissions est simulé.
 */

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, res: any, next: any) => {
    if (!req.headers.authorization) {
      res.status(401).json({ success: false, message: 'Unauthorized' });
      return;
    }
    req.user = { userId: 'user-1', email: 'u@example.com', globalRole: 'USER' };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-middleware', () => ({
  requireTenantAccess: (req: any, _res: any, next: any) => {
    req.tenantContext = { tenantId: req.path.split('/')[1], isCollaborator: true, isClient: false };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-isolation-middleware', () => ({
  enforceTenantIsolation: (_req: any, _res: any, next: any) => next()
}));

jest.mock('../../src/services/permission-service', () => ({
  hasPermission: jest.fn(),
  hasAnyPermission: jest.fn(),
  hasAllPermissions: jest.fn(),
  getUserPermissions: jest.fn()
}));

jest.mock('../../src/services/subscription-service', () => ({
  checkSubscriptionAccess: jest.fn()
}));

jest.mock('../../src/controllers/document-generator-controller', () => {
  const reached = (_req: any, res: any) => res.status(200).json({ reached: true });
  return {
    getCatalogHandler: reached,
    listEntitiesHandler: reached,
    prefillHandler: reached,
    generateHandler: reached,
    listHistoryHandler: reached,
    downloadHistoryHandler: reached,
    voidHistoryHandler: reached
  };
});

import { hasPermission } from '../../src/services/permission-service';
import documentGeneratorRoutes from '../../src/routes/document-generator-routes';

const mockHas = hasPermission as jest.Mock;

const app = express();
app.use(express.json());
app.use('/api/tenants', documentGeneratorRoutes);

const T = 'tenant-A';
const BASE = `/api/tenants/${T}/document-generator`;

type Case = { name: string; method: 'get' | 'post' | 'delete'; path: string };

const cases: Case[] = [
  { name: 'GET catalog', method: 'get', path: `${BASE}/catalog` },
  { name: 'GET entities', method: 'get', path: `${BASE}/entities/property` },
  { name: 'POST prefill', method: 'post', path: `${BASE}/prefill` },
  { name: 'POST generate', method: 'post', path: `${BASE}/generate` },
  { name: 'GET history', method: 'get', path: `${BASE}/history` },
  { name: 'GET history download', method: 'get', path: `${BASE}/history/d1/download` },
  { name: 'DELETE history', method: 'delete', path: `${BASE}/history/d1` }
];

describe('RBAC des routes du générateur de documents', () => {
  beforeEach(() => {
    mockHas.mockReset();
  });

  it.each(cases)('$name : 401 sans authentification', async c => {
    const res = await request(app)[c.method](c.path);
    expect(res.status).toBe(401);
    expect(res.body.reached).toBeUndefined();
    expect(mockHas).not.toHaveBeenCalled();
  });

  it.each(cases)('$name : 403 sans DOCUMENT_GENERATOR_USE', async c => {
    mockHas.mockResolvedValue(false);
    const res = await request(app)[c.method](c.path).set('Authorization', 'Bearer x');
    expect(res.status).toBe(403);
    expect(res.body.reached).toBeUndefined();
  });

  it.each(cases)('$name : atteint le contrôleur avec la permission', async c => {
    mockHas.mockResolvedValue(true);
    const res = await request(app)[c.method](c.path).set('Authorization', 'Bearer x');
    expect(res.status).toBe(200);
    expect(res.body.reached).toBe(true);
    expect(mockHas).toHaveBeenCalledWith('user-1', 'DOCUMENT_GENERATOR_USE', T);
  });
});

describe('limiteur de POST /generate (30 par minute, par utilisateur et par agence)', () => {
  beforeEach(() => {
    mockHas.mockReset();
    mockHas.mockResolvedValue(true);
  });

  it('refuse la 31e requête de la minute en 429 { success: false, code }, sans atteindre le contrôleur', async () => {
    // Agence dédiée : le compteur est propre à ce test.
    const url = '/api/tenants/tenant-limite/document-generator/generate';
    for (let i = 0; i < 30; i++) {
      const res = await request(app).post(url).set('Authorization', 'Bearer x');
      expect(res.status).toBe(200);
    }
    const blocked = await request(app).post(url).set('Authorization', 'Bearer x');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ success: false, code: 'RATE_LIMITED' });
    expect(blocked.body.reached).toBeUndefined();
  });

  it('la clé est propre à l’agence : une autre agence garde son budget, et les autres routes ne comptent pas', async () => {
    const other = await request(app)
      .post('/api/tenants/tenant-autre/document-generator/generate')
      .set('Authorization', 'Bearer x');
    expect(other.status).toBe(200);
    const read = await request(app)
      .get('/api/tenants/tenant-limite/document-generator/history')
      .set('Authorization', 'Bearer x');
    expect(read.status).toBe(200);
  });

  it('le limiteur suit le motif userId + tenantId et passe après authenticate / requireTenantAccess', () => {
    const fs = require('fs');
    const path = require('path');
    const rl = fs.readFileSync(path.resolve(__dirname, '../../src/middleware/rate-limit-middleware.ts'), 'utf8');
    expect(rl).toMatch(
      /documentGenerateRateLimiter = rateLimit\(\{[\s\S]*?keyGenerator: req => `document-generate:\$\{userTenantKey\(req\)\}`/
    );
    const routes = fs.readFileSync(path.resolve(__dirname, '../../src/routes/document-generator-routes.ts'), 'utf8');
    expect(routes.indexOf('router.use(requireTenantAccess)')).toBeLessThan(
      routes.search(/documentGenerateRateLimiter,\s+generateHandler/)
    );
  });
});
