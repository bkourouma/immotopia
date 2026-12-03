/**
 * Le champ `website` d'une agence n'accepte que http(s) : `javascript:`,
 * `data:`, `file:` et `ftp:` sont refusés (400) à la création et aux deux
 * modifications, sans appeler le service. Protège aussi le `.trim()` de la
 * création, l'absence du champ, et les messages de succès des PATCH.
 */

const provisionTenantMock = jest.fn();
jest.mock('../../src/services/tenant-provisioning-service', () => ({
  provisionTenant: (...args: any[]) => provisionTenantMock(...args)
}));

const updateTenantMock = jest.fn();
jest.mock('../../src/services/tenant-service', () => ({
  getTenantById: jest.fn(),
  getTenantBySlug: jest.fn(),
  getTenantClients: jest.fn(),
  getUserTenantMemberships: jest.fn(),
  listActiveTenants: jest.fn(),
  removeTenantClient: jest.fn(),
  updateTenant: (...args: any[]) => updateTenantMock(...args),
  listTenants: jest.fn(),
  getTenantStats: jest.fn(),
  suspendTenant: jest.fn(),
  activateTenant: jest.fn(),
  uploadTenantLogo: jest.fn(),
  getTenantPublicProfile: jest.fn()
}));

import express from 'express';
import request from 'supertest';
import { errorHandler } from '../../src/middleware/error-middleware';
import {
  provisionTenantHandler,
  updateTenantHandler,
  updateTenantSelfHandler
} from '../../src/controllers/tenant-controller';

const app = express();
app.use(express.json());
app.use((req: any, _res: any, next: any) => {
  req.user = { userId: 'user-1', globalRole: 'SUPER_ADMIN' };
  next();
});
app.post('/api/admin/tenants', provisionTenantHandler);
app.patch('/api/admin/tenants/:tenantId', updateTenantHandler);
app.patch('/api/tenants/:tenantId', updateTenantSelfHandler);
app.use(errorHandler);

const createBody = {
  name: 'Agence Kipe',
  adminFullName: 'Awa Diallo',
  adminEmail: 'admin@example.com',
  modules: ['MODULE_AGENCY']
};

type Route = {
  label: string;
  method: 'post' | 'patch';
  url: string;
  base: Record<string, unknown>;
  okStatus: number;
  service: jest.Mock;
  websiteSent: (call: any[]) => unknown;
};

const routes: Route[] = [
  {
    label: 'POST /api/admin/tenants',
    method: 'post',
    url: '/api/admin/tenants',
    base: createBody,
    okStatus: 201,
    service: provisionTenantMock,
    websiteSent: call => call[0].website
  },
  {
    label: 'PATCH /api/admin/tenants/:tenantId',
    method: 'patch',
    url: '/api/admin/tenants/tenant-1',
    base: {},
    okStatus: 200,
    service: updateTenantMock,
    websiteSent: call => call[1].website
  },
  {
    label: 'PATCH /api/tenants/:tenantId',
    method: 'patch',
    url: '/api/tenants/tenant-1',
    base: {},
    okStatus: 200,
    service: updateTenantMock,
    websiteSent: call => call[1].website
  }
];

beforeEach(() => {
  provisionTenantMock.mockReset();
  provisionTenantMock.mockResolvedValue({ result: { tenant: { id: 'tenant-1' } }, replay: false });
  updateTenantMock.mockReset();
  updateTenantMock.mockResolvedValue({ id: 'tenant-1' });
});

describe.each(routes)('$label — website', route => {
  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'file:///etc/passwd',
    'ftp://exemple.test/a'
  ])('refuse %s (400, service non appelé)', async website => {
    const res = await request(app)
      [route.method](route.url)
      .send({ ...route.base, website });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(route.service).not.toHaveBeenCalled();
  });

  it.each(['https://exemple.test', 'http://exemple.test/accueil?x=1'])('accepte %s', async website => {
    const res = await request(app)
      [route.method](route.url)
      .send({ ...route.base, website });
    expect(res.status).toBe(route.okStatus);
    expect(route.service).toHaveBeenCalledTimes(1);
    expect(route.websiteSent(route.service.mock.calls[0])).toBe(website);
  });

  it('accepte un website absent', async () => {
    const res = await request(app)
      [route.method](route.url)
      .send({ ...route.base });
    expect(res.status).toBe(route.okStatus);
    expect(route.service).toHaveBeenCalledTimes(1);
  });
});

describe('POST /api/admin/tenants — trim du website', () => {
  it("retire les espaces autour de l'URL", async () => {
    const res = await request(app)
      .post('/api/admin/tenants')
      .send({ ...createBody, website: '  https://exemple.test  ' });
    expect(res.status).toBe(201);
    expect(provisionTenantMock.mock.calls[0][0].website).toBe('https://exemple.test');
  });
});

describe('messages de succès des modifications', () => {
  it('admin : « Tenant mis à jour avec succès. »', async () => {
    const res = await request(app).patch('/api/admin/tenants/tenant-1').send({ name: 'Agence Kipe' });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Tenant mis à jour avec succès.');
  });

  it('auto-édition : « Informations mises à jour avec succès. »', async () => {
    const res = await request(app).patch('/api/tenants/tenant-1').send({ name: 'Agence Kipe' });
    expect(res.status).toBe(200);
    expect(res.body.message).toBe('Informations mises à jour avec succès.');
  });
});
