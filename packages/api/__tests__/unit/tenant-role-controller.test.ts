/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Profils d'utilisateurs d'agence : contrôleur et déclaration des routes.
 *
 * Le service est simulé (aucune base). Les handlers sont montés sur une petite
 * app Express avec un contexte d'agence et un utilisateur factices, et
 * `errorHandler` réel pour vérifier les statuts. Un second bloc lit la pile du
 * vrai routeur `tenant-routes` : ordre des chemins et gardes de permission.
 */

import '../helpers/app-shims';
import express, { NextFunction, Request, Response } from 'express';
import request from 'supertest';

const mockService = {
  listTenantRoles: jest.fn(),
  getTenantRoleCapabilities: jest.fn(),
  listAssignablePermissions: jest.fn(),
  getTenantRole: jest.fn(),
  createTenantRole: jest.fn(),
  updateTenantRole: jest.fn(),
  deleteTenantRole: jest.fn()
};

jest.mock('../../src/services/tenant-role-service', () => {
  const actual = jest.requireActual('../../src/services/tenant-role-service');
  return {
    ROLE_NAME_MIN: actual.ROLE_NAME_MIN,
    ROLE_NAME_MAX: actual.ROLE_NAME_MAX,
    ROLE_DESCRIPTION_MAX: actual.ROLE_DESCRIPTION_MAX,
    isValidRoleName: actual.isValidRoleName,
    cleanRoleName: actual.cleanRoleName,
    hasValidRoleNameCharacters: actual.hasValidRoleNameCharacters,
    listTenantRoles: (...a: unknown[]) => mockService.listTenantRoles(...a),
    getTenantRoleCapabilities: (...a: unknown[]) => mockService.getTenantRoleCapabilities(...a),
    listAssignablePermissions: (...a: unknown[]) => mockService.listAssignablePermissions(...a),
    getTenantRole: (...a: unknown[]) => mockService.getTenantRole(...a),
    createTenantRole: (...a: unknown[]) => mockService.createTenantRole(...a),
    updateTenantRole: (...a: unknown[]) => mockService.updateTenantRole(...a),
    deleteTenantRole: (...a: unknown[]) => mockService.deleteTenantRole(...a)
  };
});

import {
  listTenantRolesHandler,
  getTenantRoleCapabilitiesHandler,
  listAssignablePermissionsHandler,
  getTenantRoleHandler,
  createTenantRoleHandler,
  updateTenantRoleHandler,
  deleteTenantRoleHandler,
  roleIdParamSchema,
  createTenantRoleSchema,
  updateTenantRoleSchema
} from '../../src/controllers/tenant-role-controller';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  OptionNotIncludedError,
  errorHandler
} from '../../src/middleware/error-middleware';
import tenantRoutes from '../../src/routes/tenant-routes';
import { authenticate } from '../../src/middleware/auth-middleware';
import { requireTenantAccess, requireTenantCollaborator } from '../../src/middleware/tenant-middleware';

const TENANT_ID = 'tenant-1';
const ACTOR_ID = 'user-1';
const ROLE_ID = '3f2b8c1e-9a4d-4e6b-8c7a-1d2e3f4a5b6c';

const DETAIL = { id: ROLE_ID, name: 'Comptable junior', isCustom: true, permissionKeys: ['USERS_VIEW'] };

function buildApp(withContext = true) {
  const app = express();
  app.use(express.json());
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (withContext) {
      (req as any).tenantContext = { tenantId: TENANT_ID };
    }
    (req as any).user = { userId: ACTOR_ID };
    next();
  });
  const router = express.Router({ mergeParams: true });
  router.get('/roles', listTenantRolesHandler);
  router.get('/roles/permissions', listAssignablePermissionsHandler);
  router.get('/roles/capabilities', getTenantRoleCapabilitiesHandler);
  router.get('/roles/:roleId', getTenantRoleHandler);
  router.post('/roles', createTenantRoleHandler);
  router.patch('/roles/:roleId', updateTenantRoleHandler);
  router.delete('/roles/:roleId', deleteTenantRoleHandler);
  app.use('/api/tenants/:tenantId', router);
  app.use(errorHandler);
  return app;
}

const app = buildApp();
const base = '/api/tenants/autre-agence';
const validBody = { name: 'Comptable junior', description: 'Saisie', permissionKeys: ['USERS_VIEW', 'USERS_EDIT'] };

beforeEach(() => {
  jest.clearAllMocks();
});

describe('handlers : formes de réponse et appel du service', () => {
  it('GET /roles', async () => {
    mockService.listTenantRoles.mockResolvedValue([DETAIL]);
    const res = await request(app).get(`${base}/roles`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [DETAIL] });
    expect(mockService.listTenantRoles).toHaveBeenCalledWith(TENANT_ID);
  });

  it('GET /roles/capabilities', async () => {
    const caps = { customRolesAvailable: true, includedInPacks: ['Agence'], customRoleCount: 2, maxCustomRoles: 50 };
    mockService.getTenantRoleCapabilities.mockResolvedValue(caps);
    const res = await request(app).get(`${base}/roles/capabilities`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: caps });
    expect(mockService.getTenantRoleCapabilities).toHaveBeenCalledWith(TENANT_ID);
    expect(mockService.getTenantRole).not.toHaveBeenCalled();
  });

  it('GET /roles/permissions', async () => {
    const perms = [{ key: 'USERS_VIEW', description: null }];
    mockService.listAssignablePermissions.mockResolvedValue(perms);
    const res = await request(app).get(`${base}/roles/permissions`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: perms });
    expect(mockService.getTenantRole).not.toHaveBeenCalled();
  });

  it('GET /roles/:roleId', async () => {
    mockService.getTenantRole.mockResolvedValue(DETAIL);
    const res = await request(app).get(`${base}/roles/${ROLE_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: DETAIL });
    expect(mockService.getTenantRole).toHaveBeenCalledWith(TENANT_ID, ROLE_ID);
  });

  it('POST /roles répond 201 et passe le tenant du contexte et l acteur', async () => {
    mockService.createTenantRole.mockResolvedValue(DETAIL);
    const res = await request(app).post(`${base}/roles`).send(validBody);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: DETAIL });
    expect(mockService.createTenantRole).toHaveBeenCalledWith(TENANT_ID, ACTOR_ID, validBody);
  });

  it('PATCH /roles/:roleId', async () => {
    mockService.updateTenantRole.mockResolvedValue(DETAIL);
    const res = await request(app)
      .patch(`${base}/roles/${ROLE_ID}`)
      .send({ permissionKeys: ['USERS_VIEW'] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: DETAIL });
    expect(mockService.updateTenantRole).toHaveBeenCalledWith(TENANT_ID, ROLE_ID, ACTOR_ID, {
      permissionKeys: ['USERS_VIEW']
    });
  });

  it('DELETE /roles/:roleId répond { success: true }', async () => {
    mockService.deleteTenantRole.mockResolvedValue(undefined);
    const res = await request(app).delete(`${base}/roles/${ROLE_ID}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(mockService.deleteTenantRole).toHaveBeenCalledWith(TENANT_ID, ROLE_ID, ACTOR_ID);
  });

  it('refuse (400) sans contexte d agence, sans lire le tenant de l URL', async () => {
    const res = await request(buildApp(false)).get(`${base}/roles`);
    expect(res.status).toBe(400);
    expect(mockService.listTenantRoles).not.toHaveBeenCalled();
  });
});

describe('validation des corps et des paramètres', () => {
  const invalidCreates: Array<[string, Record<string, unknown>]> = [
    ['nom trop court', { ...validBody, name: 'A' }],
    ['nom trop long', { ...validBody, name: 'x'.repeat(61) }],
    ['nom avec virgule', { ...validBody, name: 'Compta, junior' }],
    ['nom avec chevron ouvrant', { ...validBody, name: 'Compta <b>' }],
    ['nom avec chevron fermant', { ...validBody, name: 'Compta >' }],
    ['nom avec caractère de contrôle', { ...validBody, name: 'Compta\u0001junior' }],
    ['nom avec Hangul filler U+3164', { ...validBody, name: 'Compta\u3164junior' }],
    ['nom avec Braille vide U+2800', { ...validBody, name: 'Compta\u2800junior' }],
    ['permissions vides', { ...validBody, permissionKeys: [] }],
    ['permissions absentes', { name: 'Comptable junior' }],
    ['permissions en double', { ...validBody, permissionKeys: ['USERS_VIEW', 'USERS_VIEW'] }],
    ['clé de permission vide', { ...validBody, permissionKeys: [''] }],
    ['description trop longue', { ...validBody, description: 'd'.repeat(501) }],
    ['champ inconnu key', { ...validBody, key: 'TENANT_ADMIN' }],
    ['champ inconnu scope', { ...validBody, scope: 'PLATFORM' }],
    ['champ inconnu tenantId', { ...validBody, tenantId: 'autre' }],
    ['champ inconnu id', { ...validBody, id: ROLE_ID }]
  ];

  it('le message d’un nom à caractère invisible cite les caractères invisibles', async () => {
    const res = await request(app)
      .post(`${base}/roles`)
      .send({ ...validBody, name: 'Compta\u3164junior' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('ni caractère invisible.');
    expect(JSON.stringify(res.body)).not.toContain('caractère de contrôle');
  });

  it.each(invalidCreates)('POST refuse : %s', async (_label, body) => {
    const res = await request(app).post(`${base}/roles`).send(body);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(mockService.createTenantRole).not.toHaveBeenCalled();
  });

  it('POST accepte une description nulle et rogne les espaces du nom', async () => {
    mockService.createTenantRole.mockResolvedValue(DETAIL);
    const res = await request(app)
      .post(`${base}/roles`)
      .send({ name: '  Comptable junior  ', description: null, permissionKeys: ['USERS_VIEW'] });
    expect(res.status).toBe(201);
    expect(mockService.createTenantRole).toHaveBeenCalledWith(TENANT_ID, ACTOR_ID, {
      name: 'Comptable junior',
      description: null,
      permissionKeys: ['USERS_VIEW']
    });
  });

  it('PATCH vide refusé', async () => {
    const res = await request(app).patch(`${base}/roles/${ROLE_ID}`).send({});
    expect(res.status).toBe(400);
    expect(mockService.updateTenantRole).not.toHaveBeenCalled();
  });

  it.each([
    ['key', { key: 'TENANT_ADMIN' }],
    ['scope', { scope: 'PLATFORM' }],
    ['tenantId', { tenantId: 'autre' }],
    ['permissions vides', { permissionKeys: [] }],
    ['nom avec virgule', { name: 'a,b' }]
  ])('PATCH refuse : %s', async (_label, body) => {
    const res = await request(app).patch(`${base}/roles/${ROLE_ID}`).send(body);
    expect(res.status).toBe(400);
    expect(mockService.updateTenantRole).not.toHaveBeenCalled();
  });

  it('PATCH accepte une description nulle seule', async () => {
    mockService.updateTenantRole.mockResolvedValue(DETAIL);
    const res = await request(app).patch(`${base}/roles/${ROLE_ID}`).send({ description: null });
    expect(res.status).toBe(200);
  });

  it('roleId non guid : 400 sur GET, PATCH et DELETE', async () => {
    expect((await request(app).get(`${base}/roles/pas-un-guid`)).status).toBe(400);
    expect((await request(app).patch(`${base}/roles/pas-un-guid`).send({ name: 'Valide' })).status).toBe(400);
    expect((await request(app).delete(`${base}/roles/pas-un-guid`)).status).toBe(400);
    expect(mockService.getTenantRole).not.toHaveBeenCalled();
    expect(mockService.updateTenantRole).not.toHaveBeenCalled();
    expect(mockService.deleteTenantRole).not.toHaveBeenCalled();
  });

  it('schémas exportés', () => {
    expect(roleIdParamSchema.safeParse({ roleId: ROLE_ID }).success).toBe(true);
    expect(roleIdParamSchema.safeParse({ roleId: 'x' }).success).toBe(false);
    expect(createTenantRoleSchema.safeParse(validBody).success).toBe(true);
    expect(updateTenantRoleSchema.safeParse({ name: 'Valide' }).success).toBe(true);
    expect(updateTenantRoleSchema.safeParse({}).success).toBe(false);
  });
});

describe('erreurs typées du service', () => {
  it.each([
    ['NotFoundError', new NotFoundError('Profil introuvable.'), 404],
    ['ForbiddenError', new ForbiddenError('Les profils standards ne sont pas modifiables.'), 403],
    ['ConflictError', new ConflictError('Un profil porte déjà ce nom.'), 409]
  ])('%s est traduite en statut HTTP', async (_label, error, status) => {
    mockService.updateTenantRole.mockRejectedValue(error);
    const res = await request(app).patch(`${base}/roles/${ROLE_ID}`).send({ name: 'Valide' });
    expect(res.status).toBe(status);
    expect(res.body.success).toBe(false);
  });

  it('OptionNotIncludedError -> 403 OPTION_NOT_INCLUDED avec l option CUSTOM_ROLES', async () => {
    mockService.createTenantRole.mockRejectedValue(new OptionNotIncludedError('CUSTOM_ROLES', null));
    const res = await request(app).post(`${base}/roles`).send(validBody);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('OPTION_NOT_INCLUDED');
    expect(res.body.data).toEqual({ option: 'CUSTOM_ROLES', extensionCode: null });
  });

  it('une erreur du service sur DELETE est propagée', async () => {
    mockService.deleteTenantRole.mockRejectedValue(new ConflictError('Profil porté par 2 membres.'));
    const res = await request(app).delete(`${base}/roles/${ROLE_ID}`);
    expect(res.status).toBe(409);
  });
});

describe('routeur tenant-routes : ordre et gardes', () => {
  interface RouteInfo {
    path: string;
    method: string;
    handles: any[];
  }

  const routes: RouteInfo[] = (tenantRoutes as any).stack
    .filter((layer: any) => layer.route && layer.route.path.startsWith('/:tenantId/roles'))
    .map((layer: any) => ({
      path: layer.route.path,
      method: Object.keys(layer.route.methods)[0],
      handles: layer.route.stack.map((s: any) => s.handle)
    }));

  const find = (method: string, path: string) => routes.find(r => r.method === method && r.path === path);
  const getPaths = routes.filter(r => r.method === 'get').map(r => r.path);

  it('déclare les 7 routes', () => {
    expect(routes).toHaveLength(7);
    for (const [method, path] of [
      ['get', '/:tenantId/roles'],
      ['get', '/:tenantId/roles/permissions'],
      ['get', '/:tenantId/roles/capabilities'],
      ['get', '/:tenantId/roles/:roleId'],
      ['post', '/:tenantId/roles'],
      ['patch', '/:tenantId/roles/:roleId'],
      ['delete', '/:tenantId/roles/:roleId']
    ]) {
      expect(find(method, path)).toBeDefined();
    }
  });

  it('/roles/permissions et /roles/capabilities précèdent /roles/:roleId (GET)', () => {
    const param = getPaths.indexOf('/:tenantId/roles/:roleId');
    expect(getPaths.indexOf('/:tenantId/roles/permissions')).toBeLessThan(param);
    expect(getPaths.indexOf('/:tenantId/roles/capabilities')).toBeLessThan(param);
  });

  const readKeys = ['USERS_VIEW', 'USERS_CREATE', 'USERS_EDIT', 'TENANT_ROLES_MANAGE'];

  type Guard = { kind: 'any'; keys: string[] } | { kind: 'one'; key: string };
  const READ: Guard = { kind: 'any', keys: readKeys };
  const MANAGE: Guard = { kind: 'one', key: 'TENANT_ROLES_MANAGE' };

  // Contrat §3 : la chaîne exacte, dans l'ordre, de chaque route.
  const expected: [string, string, Guard, unknown][] = [
    ['get', '/:tenantId/roles', READ, listTenantRolesHandler],
    ['get', '/:tenantId/roles/permissions', MANAGE, listAssignablePermissionsHandler],
    ['get', '/:tenantId/roles/capabilities', READ, getTenantRoleCapabilitiesHandler],
    ['get', '/:tenantId/roles/:roleId', READ, getTenantRoleHandler],
    ['post', '/:tenantId/roles', MANAGE, createTenantRoleHandler],
    ['patch', '/:tenantId/roles/:roleId', MANAGE, updateTenantRoleHandler],
    ['delete', '/:tenantId/roles/:roleId', MANAGE, deleteTenantRoleHandler]
  ];

  it.each(expected)(
    '%s %s : authenticate, accès agence, collaborateur, permission, handler (dans cet ordre)',
    (method, path, guard, handler) => {
      const route = find(method, path);
      expect(route).toBeDefined();
      const handles = route?.handles ?? [];
      expect(handles).toHaveLength(5);
      expect(handles[0]).toBe(authenticate);
      expect(handles[1]).toBe(requireTenantAccess);
      expect(handles[2]).toBe(requireTenantCollaborator);
      if (guard.kind === 'any') {
        expect(handles[3].anyPermissionKeys).toEqual(guard.keys);
        expect(handles[3].permissionKey).toBeUndefined();
      } else {
        expect(handles[3].permissionKey).toBe(guard.key);
        expect(handles[3].anyPermissionKeys).toBeUndefined();
      }
      expect(handles[4]).toBe(handler);
    }
  );
});
