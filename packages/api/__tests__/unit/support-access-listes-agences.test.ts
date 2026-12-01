/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Accès support (spec 050), constat A1-01, suite : les routes « mon compte » ne
 * doivent plus énumérer les autres agences de la cible.
 *
 * Scénario : la cible est membre ACTIVE de X et de Y, et cliente de portail de Y ;
 * la session d'accès support est ouverte sur X.
 *   - `GET /api/tenants/my-memberships` et `GET /api/auth/me` : X seulement ;
 *   - hors accès support : X et Y restent listées ;
 *   - `GET /api/roles/menu-access/me?tenantId=Y` : refusé pendant l'accès support ;
 *   - le portail propriétaire n'écrit pas `updated_at` pendant l'accès support ;
 *   - la résolution d'agence des signatures retient l'agence de la session.
 */

const X = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const Y = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';

const mockPrisma: any = {
  user: { findUnique: jest.fn() },
  membership: { findMany: jest.fn() },
  tenantClient: { findMany: jest.fn() },
  userRole: { findMany: jest.fn() },
  impersonationSession: { findUnique: jest.fn() },
  rentalLease: { findMany: jest.fn() },
  property: { findMany: jest.fn() },
  propertyMandate: { findMany: jest.fn() },
  propertyOwnershipShare: { findMany: jest.fn() },
  $executeRaw: jest.fn()
};
const getUserPermissions = jest.fn();
const userHasTenantAccess = jest.fn();
const getMenuDecisionsForUser = jest.fn();
const getMenuPermissionKeysForUser = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/services/permission-service', () => ({
  getUserPermissions: (...a: unknown[]) => getUserPermissions(...a)
}));
jest.mock('../../src/utils/tenant-access', () => ({
  userHasTenantAccess: (...a: unknown[]) => userHasTenantAccess(...a)
}));
jest.mock('../../src/services/role-menu-service', () => ({
  getMenuDecisionsForUser: (...a: unknown[]) => getMenuDecisionsForUser(...a),
  getMenuPermissionKeysForUser: (...a: unknown[]) => getMenuPermissionKeysForUser(...a)
}));
jest.mock('../../src/services/audit-auth-events', () => ({ logAuthEvent: jest.fn(), recordAuthEvent: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/email-service', () => ({ emailService: {}, isEmailDeliveryConfigured: () => true }));
jest.mock('../../src/middleware/session-invalidation', () => ({ revokeTenantSessions: jest.fn() }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

import { getMe } from '../../src/controllers/auth-controller';
import { getMyMemberships } from '../../src/controllers/tenant-controller';
import { getMyMenuAccessHandler } from '../../src/controllers/role-controller';
import { requireOwnerPortalAccess } from '../../src/middleware/owner-portal-access';
import { resolveSignatureTenant } from '../../src/middleware/signature-tenant-middleware';

const supportUser = (over: Record<string, unknown> = {}) => ({
  userId: TARGET_ID,
  email: 'client@agence.test',
  globalRole: 'USER',
  impersonatorId: ADMIN_ID,
  impersonationSessionId: SESSION_ID,
  impersonationTenantId: X,
  readOnly: true,
  ...over
});
const normalUser = () => ({ userId: TARGET_ID, email: 'client@agence.test', globalRole: 'USER' });

function fakeRes() {
  const out: { status?: number; body?: any } = {};
  const res: any = {
    status: jest.fn((code: number) => {
      out.status = code;
      return res;
    }),
    json: jest.fn((body: unknown) => {
      out.body = body;
      return res;
    })
  };
  return { res, out };
}

const tenantRef = (id: string) => ({
  id,
  name: `Agence ${id.slice(0, 1)}`,
  slug: `agence-${id.slice(0, 1)}`,
  type: 'AGENCY'
});

beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.user.findUnique.mockResolvedValue({
    id: TARGET_ID,
    email: 'client@agence.test',
    globalRole: 'USER',
    isActive: true
  });
  mockPrisma.impersonationSession.findUnique.mockResolvedValue(null);
  mockPrisma.$executeRaw.mockResolvedValue(undefined);
  mockPrisma.userRole.findMany.mockResolvedValue([]);
  getUserPermissions.mockImplementation(async (_u: string, tenantId: string) => [`PERM_${tenantId.slice(0, 1)}`]);
  // Cible : membre de X et de Y, cliente de Y.
  mockPrisma.membership.findMany.mockImplementation(async (args: any) => {
    const rows = [
      { id: 'm-x', tenantId: X, status: 'ACTIVE', tenant: tenantRef(X) },
      { id: 'm-y', tenantId: Y, status: 'ACTIVE', tenant: tenantRef(Y) }
    ];
    const wanted = args?.where?.tenantId;
    return typeof wanted === 'string' ? rows.filter(r => r.tenantId === wanted) : rows;
  });
  mockPrisma.tenantClient.findMany.mockResolvedValue([{ id: 'tc-y', clientType: 'RENTER', tenant: tenantRef(Y) }]);
});

describe('GET /api/tenants/my-memberships', () => {
  it('accès support sur X : ni nom ni compte client de Y', async () => {
    const { res, out } = fakeRes();
    await getMyMemberships({ user: supportUser() } as any, res);
    expect(out.status).toBe(200);
    expect(out.body.data.asMember.map((m: any) => m.tenant.id)).toEqual([X]);
    expect(out.body.data.asClient).toEqual([]);
    expect(JSON.stringify(out.body)).not.toContain(Y);
  });

  it('accès support sans agence valide : listes vides', async () => {
    const { res, out } = fakeRes();
    await getMyMemberships({ user: supportUser({ impersonationTenantId: undefined }) } as any, res);
    expect(out.body.data).toEqual({ asClient: [], asMember: [] });
  });

  it('hors accès support : X et Y restent listées', async () => {
    const { res, out } = fakeRes();
    await getMyMemberships({ user: normalUser() } as any, res);
    expect(out.body.data.asMember.map((m: any) => m.tenant.id)).toEqual([X, Y]);
    expect(out.body.data.asClient.map((c: any) => c.tenant.id)).toEqual([Y]);
  });
});

describe('GET /api/auth/me', () => {
  it('accès support sur X : seule X dans memberships, permissions de Y non calculées', async () => {
    const { res, out } = fakeRes();
    await getMe({ user: supportUser() } as any, res);
    expect(out.status).toBe(200);
    expect(out.body.user.memberships.map((m: any) => m.tenantId)).toEqual([X]);
    expect(JSON.stringify(out.body)).not.toContain(Y);
    expect(getUserPermissions).not.toHaveBeenCalledWith(TARGET_ID, Y);
  });

  it('accès support sans agence valide : aucune appartenance', async () => {
    const { res, out } = fakeRes();
    await getMe({ user: supportUser({ impersonationTenantId: undefined }) } as any, res);
    expect(out.body.user.memberships).toEqual([]);
  });

  it('hors accès support : X et Y restent listées', async () => {
    const { res, out } = fakeRes();
    await getMe({ user: normalUser() } as any, res);
    expect(out.body.user.memberships.map((m: any) => m.tenantId)).toEqual([X, Y]);
  });
});

describe('GET /api/roles/menu-access/me?tenantId=', () => {
  async function run(user: any, tenantId: string) {
    const next = jest.fn();
    const { res, out } = fakeRes();
    await getMyMenuAccessHandler({ user, query: { tenantId } } as any, res, next);
    return { error: next.mock.calls[0]?.[0], out };
  }

  beforeEach(() => {
    userHasTenantAccess.mockResolvedValue(true);
    getMenuDecisionsForUser.mockResolvedValue({ disabledMenuKeys: [], enabledMenuKeys: [] });
    getMenuPermissionKeysForUser.mockResolvedValue(null);
  });

  it('accès support sur X : Y est refusée comme une agence étrangère, X acceptée', async () => {
    const refused = await run(supportUser(), Y);
    expect(refused.error).toMatchObject({
      name: 'ForbiddenError',
      statusCode: 403,
      message: 'Accès refusé à cette agence.'
    });
    expect(getMenuDecisionsForUser).not.toHaveBeenCalled();

    const allowed = await run(supportUser(), X);
    expect(allowed.error).toBeUndefined();
    expect(allowed.out.status).toBe(200);
  });

  it('hors accès support : Y acceptée quand le compte y a accès', async () => {
    const { error, out } = await run(normalUser(), Y);
    expect(error).toBeUndefined();
    expect(out.status).toBe(200);
    expect(getMenuDecisionsForUser).toHaveBeenCalledWith(TARGET_ID, Y);
  });

  it('accès support sur X, sans ?tenantId= : les menus sont calculés pour X, pas pour toutes les agences', async () => {
    const next = jest.fn();
    const { res, out } = fakeRes();
    await getMyMenuAccessHandler({ user: supportUser(), query: {} } as any, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(out.status).toBe(200);
    expect(getMenuDecisionsForUser).toHaveBeenCalledWith(TARGET_ID, X);
    expect(getMenuDecisionsForUser).not.toHaveBeenCalledWith(TARGET_ID, undefined);
  });

  it('hors accès support, sans ?tenantId= : comportement d origine (agence du contexte, ou undefined)', async () => {
    const next = jest.fn();
    const { res, out } = fakeRes();
    await getMyMenuAccessHandler({ user: normalUser(), query: {} } as any, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(out.status).toBe(200);
    expect(getMenuDecisionsForUser).toHaveBeenCalledWith(TARGET_ID, undefined);
  });
});

describe('portail propriétaire : écriture de updated_at', () => {
  const owner = (tenantId: string, id: string) => ({
    id,
    userId: TARGET_ID,
    tenantId,
    createdAt: new Date('2025-01-01'),
    tenant: { status: 'ACTIVE' }
  });

  async function portal(user: any) {
    const req: any = { user, method: 'GET', path: '/dashboard', headers: {} };
    const { res } = fakeRes();
    const next = jest.fn();
    await requireOwnerPortalAccess(req, res, next);
    return { next, req };
  }

  beforeEach(() => {
    mockPrisma.tenantClient.findMany.mockResolvedValue([owner(X, 'own-x'), owner(Y, 'own-y')]);
    mockPrisma.rentalLease.findMany.mockResolvedValue([]);
    mockPrisma.property.findMany.mockResolvedValue([]);
    mockPrisma.propertyMandate.findMany.mockResolvedValue([]);
    mockPrisma.propertyOwnershipShare.findMany.mockResolvedValue([]);
  });

  it('accès support : aucune écriture, l accès est ouvert', async () => {
    const { next } = await portal(supportUser());
    expect(next).toHaveBeenCalled();
    expect(mockPrisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('session ordinaire : updated_at est toujours mis à jour', async () => {
    const { next } = await portal(normalUser());
    expect(next).toHaveBeenCalled();
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
  });
});

describe('résolution de l agence des signatures', () => {
  async function resolve(user: any) {
    const req: any = { user, query: {}, body: {} };
    const next = jest.fn();
    await resolveSignatureTenant(req, {} as any, next);
    return { req, next };
  }

  it('accès support sur X : agence X retenue, sans chercher les adhésions', async () => {
    const { req, next } = await resolve(supportUser());
    expect(req.query.tenantId).toBe(X);
    expect(mockPrisma.membership.findMany).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it('session ordinaire de plusieurs agences : aucune agence devinée', async () => {
    const { req } = await resolve(normalUser());
    expect(req.query.tenantId).toBeUndefined();
  });
});
