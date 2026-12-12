/**
 * Profils personnalisés d'agence : role-controller n'expose que le catalogue
 * standard (roles.tenant_id NULL) et n'accepte une clé TENANT_CUSTOM_* en
 * menu-access qu'avec le tenantId de son agence.
 */
const KEY_A = 'TENANT_CUSTOM_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const KEY_B = 'TENANT_CUSTOM_BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

type RoleRow = { id: string; key: string; name: string; scope: string; tenantId: string | null; permissions?: any[] };
let rows: RoleRow[] = [];

/** Applique les conditions simples du where utilisées par le contrôleur. */
function matchRole(r: RoleRow, where: any): boolean {
  if (!where) return true;
  if ('id' in where && r.id !== where.id) return false;
  if ('key' in where && typeof where.key === 'string' && r.key !== where.key) return false;
  if ('tenantId' in where && r.tenantId !== where.tenantId) return false;
  if (where.scope && r.scope !== where.scope) return false;
  if (where.key && typeof where.key === 'object') {
    if (where.key.notIn?.includes(r.key)) return false;
    if (where.key.startsWith && !r.key.startsWith(where.key.startsWith)) return false;
  }
  return true;
}

const mockPrisma: any = {
  role: {
    findMany: jest.fn(async ({ where }: any = {}) => rows.filter(r => matchRole(r, where)).map(r => ({ ...r }))),
    findFirst: jest.fn(async ({ where }: any) => {
      const r = rows.find(x => matchRole(x, where));
      return r ? { ...r, permissions: r.permissions ?? [] } : null;
    }),
    findUnique: jest.fn(async ({ where }: any) => {
      const r = rows.find(x => matchRole(x, where));
      return r ? { ...r } : null;
    })
  },
  permission: { findMany: jest.fn(async () => []) },
  rolePermission: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
  userRole: { findMany: jest.fn(async () => []) },
  tenant: { findUnique: jest.fn(async ({ where }: any) => ({ id: where.id })) },
  $transaction: jest.fn(async (cb: any) => cb(mockPrisma))
};
const menuStore: { current: Record<string, Record<string, boolean>> } = { current: {} };
const replaceMenuAccessForRole = jest.fn(async (_k: string, menus: any) => menus);

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/tenant-access', () => ({ userHasTenantAccess: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/services/permission-service', () => ({
  invalidateAllUserPermissionCache: jest.fn()
}));
jest.mock('../../src/services/role-menu-service', () => ({
  PORTAL_OWNER_ROLE_KEY: 'PORTAL_OWNER',
  PORTAL_RENTER_ROLE_KEY: 'PORTAL_RENTER',
  getMenuAccess: jest.fn(async () => menuStore.current),
  replaceMenuAccessForRole: (...args: any[]) => (replaceMenuAccessForRole as any)(...args)
}));

import {
  listRolesHandler,
  getRoleHandler,
  updateRolePermissionsHandler,
  listMenuAccessHandler,
  updateMenuAccessHandler
} from '../../src/controllers/role-controller';
import { RESERVED_ROLE_KEYS } from '../../src/lib/patrimoine/personal-permissions';

function mockRes() {
  const res: any = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}
async function run(handler: any, req: any) {
  const res = mockRes();
  const next = jest.fn();
  await handler(req, res, next);
  return { res, error: next.mock.calls[0]?.[0] };
}

beforeEach(() => {
  jest.clearAllMocks();
  menuStore.current = {};
  rows = [
    { id: 'r-std', key: 'TENANT_AGENT', name: 'Agent', scope: 'TENANT', tenantId: null },
    { id: 'r-a', key: KEY_A, name: 'Profil A', scope: 'TENANT', tenantId: 'tenant-A' },
    { id: 'r-b', key: KEY_B, name: 'Profil B', scope: 'TENANT', tenantId: 'tenant-B' }
  ];
});

describe('GET /api/roles', () => {
  it.each(['SUPER_ADMIN', 'USER'])('%s : le where porte tenantId null', async globalRole => {
    const res = mockRes();
    await listRolesHandler({ query: {}, user: { userId: 'u', globalRole } } as any, res);
    expect(mockPrisma.role.findMany.mock.calls[0][0].where.tenantId).toBeNull();
    const ids = res.json.mock.calls[0][0].data.map((r: any) => r.id);
    expect(ids).toEqual(['r-std']);
  });

  it('repli : aucun profil personnalisé, second appel filtré sur tenantId null', async () => {
    mockPrisma.role.findMany.mockRejectedValueOnce(new Error('boom'));
    // Le second appel renvoie (à tort) un mélange, y compris un rôle réservé.
    mockPrisma.role.findMany.mockResolvedValueOnce([
      ...rows,
      { id: 'r-res', key: RESERVED_ROLE_KEYS[0], name: 'Réservé', scope: 'TENANT', tenantId: null }
    ]);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = mockRes();
    await listRolesHandler({ query: {}, user: { userId: 'u', globalRole: 'USER' } } as any, res);
    warn.mockRestore();
    expect(mockPrisma.role.findMany.mock.calls[1][0].where).toMatchObject({ tenantId: null });
    const out = res.json.mock.calls[0][0].data;
    expect(out.map((r: any) => r.id)).toEqual(['r-std']);
    expect(out[0]).not.toHaveProperty('tenantId');
  });
});

describe('GET /api/roles/:id', () => {
  const notFound = { success: false, message: 'Rôle non trouvé.' };

  it('profil standard : 200', async () => {
    const res = mockRes();
    await getRoleHandler({ params: { id: 'r-std' } } as any, res);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('profil personnalisé : 404 identique à un rôle inexistant', async () => {
    const custom = mockRes();
    await getRoleHandler({ params: { id: 'r-a' } } as any, custom);
    const missing = mockRes();
    await getRoleHandler({ params: { id: 'nope' } } as any, missing);
    expect(custom.status).toHaveBeenCalledWith(404);
    expect(custom.json).toHaveBeenCalledWith(notFound);
    expect(missing.json).toHaveBeenCalledWith(notFound);
  });
});

describe('PATCH /api/roles/:id/permissions', () => {
  it('profil personnalisé : 404, aucune écriture', async () => {
    const res = mockRes();
    await updateRolePermissionsHandler({ params: { id: 'r-a' }, body: { permissionIds: [] } } as any, res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Rôle non trouvé.' });
    expect(mockPrisma.rolePermission.deleteMany).not.toHaveBeenCalled();
    expect(mockPrisma.rolePermission.createMany).not.toHaveBeenCalled();
  });

  it('profil standard : écrit comme avant', async () => {
    mockPrisma.permission.findMany.mockResolvedValueOnce([{ id: 'p1' }]);
    const res = mockRes();
    await updateRolePermissionsHandler({ params: { id: 'r-std' }, body: { permissionIds: ['p1'] } } as any, res);
    expect(mockPrisma.rolePermission.deleteMany).toHaveBeenCalledWith({ where: { roleId: 'r-std' } });
    expect(mockPrisma.rolePermission.createMany).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

describe('PUT /api/roles/menu-access/:roleKey', () => {
  const put = (roleKey: string, query: any) =>
    run(updateMenuAccessHandler, { params: { roleKey }, query, body: { menus: { finance: false } } });

  it('clé personnalisée sans tenantId : rôle inconnu', async () => {
    const { error } = await put(KEY_A, {});
    expect(error).toMatchObject({ statusCode: 404, message: `Rôle inconnu: ${KEY_A}.` });
    expect(replaceMenuAccessForRole).not.toHaveBeenCalled();
  });

  it("clé personnalisée avec le tenantId d'une autre agence : même réponse", async () => {
    const { error } = await put(KEY_A, { tenantId: 'tenant-B' });
    expect(error).toMatchObject({ statusCode: 404, message: `Rôle inconnu: ${KEY_A}.` });
    expect(replaceMenuAccessForRole).not.toHaveBeenCalled();
  });

  it('clé personnalisée avec le bon tenantId : acceptée', async () => {
    const { res, error } = await put(KEY_A, { tenantId: 'tenant-A' });
    expect(error).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(replaceMenuAccessForRole).toHaveBeenCalledWith(KEY_A, { finance: false }, 'tenant-A');
  });

  it("clé non préfixée portée par une ligne d'agence : refusée", async () => {
    rows.push({ id: 'r-x', key: 'WEIRD', name: 'x', scope: 'TENANT', tenantId: 'tenant-A' });
    const { error } = await put('WEIRD', { tenantId: 'tenant-A' });
    expect(error).toMatchObject({ statusCode: 404, message: 'Rôle inconnu: WEIRD.' });
    expect(replaceMenuAccessForRole).not.toHaveBeenCalled();
  });

  it('profil standard : comportement inchangé', async () => {
    const { res, error } = await put('TENANT_AGENT', {});
    expect(error).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(200);
  });
});

describe('GET /api/roles/menu-access', () => {
  beforeEach(() => {
    menuStore.current = { TENANT_AGENT: { m: true }, [KEY_A]: { m: false }, [KEY_B]: { m: false } };
  });

  it("avec tenantId : seules les entrées des profils de cette agence s'ajoutent aux standards", async () => {
    const { res } = await run(listMenuAccessHandler, { query: { tenantId: 'tenant-A' } });
    expect(Object.keys(res.json.mock.calls[0][0].data).sort()).toEqual(['TENANT_AGENT', KEY_A].sort());
  });

  it('sans tenantId : aucune entrée de profil personnalisé', async () => {
    const { res } = await run(listMenuAccessHandler, { query: {} });
    expect(Object.keys(res.json.mock.calls[0][0].data)).toEqual(['TENANT_AGENT']);
  });
});
