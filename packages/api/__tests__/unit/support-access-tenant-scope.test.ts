/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Accès support (spec 050), constat A1-01 : la session est ouverte sur UNE agence
 * (`originTenantId`). Le jeton porte cette agence (`impersonationTenantId`), relue et
 * comparée à la base à chaque requête, et seules les données de cette agence
 * s'ouvrent — même quand la cible est aussi membre ou cliente d'une autre agence.
 *
 * Scénario de référence : la cible est membre de X et cliente de portail de Y (son
 * compte client de Y est le plus ancien), la session est ouverte sur X.
 *   - `/api/tenants/Y/...` : refus uniforme d'une agence étrangère ;
 *   - portails locataire et propriétaire : en-tête Y refusé comme une agence sans
 *     compte ; sans en-tête, toujours X, jamais Y ;
 *   - un jeton dont l'agence manque ou diffère de la base : 401 ;
 *   - X reste ouverte ; une session ordinaire ne change pas.
 * Le portail copropriétaire est couvert dans `coowner-portal-access.test.ts`.
 */

const X = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const Y = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const Z = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const TARGET_ID = '22222222-2222-4222-8222-222222222222';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';

const mockPrisma: any = {
  user: { findUnique: jest.fn(), findMany: jest.fn() },
  membership: { findUnique: jest.fn(), findFirst: jest.fn() },
  tenantClient: { findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn() },
  userRole: { findMany: jest.fn() },
  rentalLease: { findFirst: jest.fn(), findMany: jest.fn() },
  property: { findMany: jest.fn() },
  propertyMandate: { findMany: jest.fn() },
  impersonationSession: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  $transaction: jest.fn(),
  $executeRaw: jest.fn()
};
const mockGetTenantAccessInfo = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/tenant-access', () => ({
  getTenantAccessInfo: (...a: unknown[]) => mockGetTenantAccessInfo(...a)
}));
jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: jest.fn(),
  recordAuditEvent: jest.fn()
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/middleware/audit-access-middleware', () => ({ traceSupportRequest: jest.fn() }));

import { EventEmitter } from 'events';
import { requireTenantAccess } from '../../src/middleware/tenant-middleware';
import { requireTenantPortalAccess } from '../../src/middleware/tenant-portal-access';
import { requireOwnerPortalAccess } from '../../src/middleware/owner-portal-access';
import { authenticate } from '../../src/middleware/auth-middleware';
import { checkImpersonationAccess, startImpersonation } from '../../src/services/impersonation-service';
import { generateAccessToken, verifyToken } from '../../src/utils/jwt-utils';
import { supportAccessTenantScope } from '../../src/utils/support-access-scope';

type Row = Record<string, any>;

/** Identité posée par `authenticate` pour un accès support ouvert sur X. */
function supportUser(over: Row = {}): Row {
  return {
    userId: TARGET_ID,
    email: 'client@agence.test',
    globalRole: 'USER',
    impersonatorId: ADMIN_ID,
    impersonationSessionId: SESSION_ID,
    impersonationTenantId: X,
    readOnly: true,
    ...over
  };
}

const normalUser = (): Row => ({ userId: TARGET_ID, email: 'client@agence.test', globalRole: 'USER' });

function fakeRes() {
  const out: { status?: number; body?: unknown } = {};
  const res: Row = {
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

async function tenantGuard(user: Row, input: { params?: Row; query?: Row; tenantContext?: Row } = {}) {
  const req: Row = {
    user,
    params: input.params ?? {},
    body: {},
    query: input.query ?? {},
    originalUrl: '',
    url: '',
    ...(input.tenantContext ? { tenantContext: input.tenantContext } : {})
  };
  const { res, out } = fakeRes();
  const next = jest.fn();
  await requireTenantAccess(req as any, res as any, next);
  return { req, out, next };
}

async function portal(guard: typeof requireTenantPortalAccess, user: Row, header?: string) {
  const req: Row = { user, method: 'GET', path: '/dashboard', headers: header ? { 'x-portal-tenant-id': header } : {} };
  const { res, out } = fakeRes();
  const next = jest.fn();
  await guard(req as any, res as any, next);
  return { req, out, next };
}

beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.user.findUnique.mockResolvedValue({ isActive: true, globalRole: 'USER' });
  // Cible : membre ACTIF de X, cliente de portail de Y.
  mockPrisma.membership.findUnique.mockImplementation(async ({ where }: any) =>
    where.userId_tenantId.tenantId === X ? { id: 'm-x', status: 'ACTIVE' } : null
  );
  mockPrisma.tenantClient.findUnique.mockImplementation(async ({ where }: any) =>
    where.userId_tenantId.tenantId === Y ? { id: 'tc-y', clientType: 'RENTER' } : null
  );
  mockPrisma.userRole.findMany.mockResolvedValue([{ role: { scope: 'TENANT' } }]);
  mockGetTenantAccessInfo.mockResolvedValue({ status: 'ACTIVE', type: 'AGENCY' });
  mockPrisma.rentalLease.findFirst.mockResolvedValue({ id: 'lease-1' });
  mockPrisma.rentalLease.findMany.mockResolvedValue([]);
  mockPrisma.property.findMany.mockResolvedValue([]);
  mockPrisma.propertyMandate.findMany.mockResolvedValue([]);
  mockPrisma.$executeRaw.mockResolvedValue(undefined);
});

describe('supportAccessTenantScope', () => {
  it('hors accès support : aucune restriction ; accès support : son agence, ou null si elle manque', () => {
    expect(supportAccessTenantScope(undefined)).toBeUndefined();
    expect(supportAccessTenantScope({})).toBeUndefined();
    expect(supportAccessTenantScope({ impersonationSessionId: SESSION_ID, impersonationTenantId: X })).toBe(X);
    expect(supportAccessTenantScope({ impersonationSessionId: SESSION_ID })).toBeNull();
    expect(supportAccessTenantScope({ impersonationSessionId: SESSION_ID, impersonationTenantId: '' })).toBeNull();
  });
});

describe('requireTenantAccess sous accès support', () => {
  const UNIFORM_DENIAL = { success: false, message: "Vous n'avez pas accès à ce tenant." };

  it("(a) agence Y où la cible est cliente : refus identique à celui d'une agence étrangère", async () => {
    const support = await tenantGuard(supportUser(), { params: { tenantId: Y } });
    expect(support.next).not.toHaveBeenCalled();
    expect(support.out).toEqual({ status: 403, body: UNIFORM_DENIAL });

    // Référence : une agence où la cible n'a aucun lien, en session ordinaire.
    const foreign = await tenantGuard(normalUser(), { params: { tenantId: Z } });
    expect(JSON.stringify(support.out)).toBe(JSON.stringify(foreign.out));
  });

  it('(a) refus prononcé avant toute lecture d’adhésion ou de compte client', async () => {
    await tenantGuard(supportUser(), { params: { tenantId: Y } });
    expect(mockPrisma.membership.findUnique).not.toHaveBeenCalled();
    expect(mockPrisma.tenantClient.findUnique).not.toHaveBeenCalled();
    expect(mockGetTenantAccessInfo).not.toHaveBeenCalled();
  });

  it('(a) le raccourci « contexte déjà résolu » ne contourne pas le contrôle', async () => {
    const { next, out } = await tenantGuard(supportUser(), {
      params: { tenantId: Y },
      tenantContext: { tenantId: Y, role: null, isCollaborator: false, isClient: true }
    });
    expect(next).not.toHaveBeenCalled();
    expect(out).toEqual({ status: 403, body: UNIFORM_DENIAL });
  });

  it('(a) agence lue dans l’URL ou la query : même refus', async () => {
    const fromUrl: Row = {
      user: supportUser(),
      params: {},
      body: {},
      query: {},
      originalUrl: `/api/tenants/${Y}/crm/contacts`,
      url: ''
    };
    const { res, out } = fakeRes();
    const next = jest.fn();
    await requireTenantAccess(fromUrl as any, res as any, next);
    expect(next).not.toHaveBeenCalled();
    expect(out).toEqual({ status: 403, body: UNIFORM_DENIAL });

    const fromQuery = await tenantGuard(supportUser(), { query: { tenantId: Y } });
    expect(fromQuery.next).not.toHaveBeenCalled();
    expect(fromQuery.out).toEqual({ status: 403, body: UNIFORM_DENIAL });
  });

  it('identifiant non textuel (tableau contenant X) : refus uniforme, sans lecture en base', async () => {
    const { next, out } = await tenantGuard(supportUser(), { query: { tenantId: [X] } });
    expect(next).not.toHaveBeenCalled();
    expect(out).toEqual({ status: 403, body: UNIFORM_DENIAL });
    expect(mockPrisma.membership.findUnique).not.toHaveBeenCalled();
  });

  it('accès support sans agence sur l’identité : tout est refusé, X compris (fail-closed)', async () => {
    const { next, out } = await tenantGuard(supportUser({ impersonationTenantId: undefined }), {
      params: { tenantId: X }
    });
    expect(next).not.toHaveBeenCalled();
    expect(out).toEqual({ status: 403, body: UNIFORM_DENIAL });
  });

  it('(f) agence X de la session : autorisée, contexte X', async () => {
    const { next, req } = await tenantGuard(supportUser(), { params: { tenantId: X } });
    expect(next).toHaveBeenCalledWith();
    expect(req.tenantContext).toMatchObject({ tenantId: X, isCollaborator: true });
  });

  it('(g) session ordinaire : Y (compte client) reste ouverte, comme avant', async () => {
    const { next, req } = await tenantGuard(normalUser(), { params: { tenantId: Y } });
    expect(next).toHaveBeenCalledWith();
    expect(req.tenantContext).toMatchObject({ tenantId: Y, isClient: true, clientType: 'RENTER' });
  });
});

describe('portail locataire sous accès support', () => {
  // Le compte client de Y est le PLUS ANCIEN : c'est lui que le portail prenait par défaut.
  const clientY = { id: 'tc-y', tenantId: Y, createdAt: new Date('2024-01-01'), tenant: { status: 'ACTIVE' } };
  const clientX = { id: 'tc-x', tenantId: X, createdAt: new Date('2025-01-01'), tenant: { status: 'ACTIVE' } };
  const REFUSAL = { success: false, message: 'Accès portail locataire refusé.' };

  beforeEach(() => {
    mockPrisma.tenantClient.findMany.mockResolvedValue([clientY, clientX]);
  });

  it('(b) en-tête de Y : refus identique à celui d’une agence où le compte n’est pas client', async () => {
    const support = await portal(requireTenantPortalAccess, supportUser(), Y);
    expect(support.next).not.toHaveBeenCalled();
    expect(support.out).toEqual({ status: 403, body: REFUSAL });

    const notClient = await portal(requireTenantPortalAccess, normalUser(), Z);
    expect(JSON.stringify(support.out)).toBe(JSON.stringify(notClient.out));
  });

  it('(c) sans en-tête : agence X, jamais Y, même si le compte de Y est le plus ancien', async () => {
    const { next, req } = await portal(requireTenantPortalAccess, supportUser());
    expect(next).toHaveBeenCalled();
    expect(req.tenantPortal).toMatchObject({ tenantId: X, tenantClientId: 'tc-x', availableTenantIds: [X] });
    expect(mockPrisma.rentalLease.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ tenant_id: X }) })
    );
  });

  it('(f) en-tête de X : autorisé', async () => {
    const { next, req } = await portal(requireTenantPortalAccess, supportUser(), X);
    expect(next).toHaveBeenCalled();
    expect(req.tenantPortal.tenantId).toBe(X);
  });

  it('cible cliente de Y seulement : même refus qu’un compte sans aucun client', async () => {
    mockPrisma.tenantClient.findMany.mockResolvedValue([clientY]);
    const support = await portal(requireTenantPortalAccess, supportUser());
    expect(support.next).not.toHaveBeenCalled();
    expect(support.out).toEqual({ status: 403, body: REFUSAL });
  });

  it('(g) session ordinaire inchangée : sans en-tête Y (le plus ancien), en-tête de Y accepté', async () => {
    const byDefault = await portal(requireTenantPortalAccess, normalUser());
    expect(byDefault.req.tenantPortal).toMatchObject({ tenantId: Y, availableTenantIds: [Y, X] });
    const withHeader = await portal(requireTenantPortalAccess, normalUser(), Y);
    expect(withHeader.req.tenantPortal.tenantId).toBe(Y);
  });
});

describe('portail propriétaire sous accès support', () => {
  const ownerY = {
    id: 'own-y',
    userId: TARGET_ID,
    tenantId: Y,
    createdAt: new Date('2024-01-01'),
    tenant: { status: 'ACTIVE' }
  };
  const ownerX = {
    id: 'own-x',
    userId: TARGET_ID,
    tenantId: X,
    createdAt: new Date('2025-01-01'),
    tenant: { status: 'ACTIVE' }
  };
  const REFUSAL = { success: false, message: 'Accès portail propriétaire refusé.' };

  beforeEach(() => {
    mockPrisma.tenantClient.findMany.mockResolvedValue([ownerY, ownerX]);
  });

  it('(d) en-tête de Y : refus identique à celui d’une agence où le compte n’est pas propriétaire', async () => {
    const support = await portal(requireOwnerPortalAccess, supportUser(), Y);
    expect(support.next).not.toHaveBeenCalled();
    expect(support.out).toEqual({ status: 403, body: REFUSAL });

    const notOwner = await portal(requireOwnerPortalAccess, normalUser(), Z);
    expect(JSON.stringify(support.out)).toBe(JSON.stringify(notOwner.out));
  });

  it('(d) sans en-tête : agence X, jamais Y, et les biens sont cherchés dans X', async () => {
    const { next, req } = await portal(requireOwnerPortalAccess, supportUser());
    expect(next).toHaveBeenCalled();
    expect(req.ownerPortal).toMatchObject({ tenantId: X, tenantClientId: 'own-x', availableTenantIds: [X] });
    for (const [args] of mockPrisma.property.findMany.mock.calls) {
      expect(JSON.stringify(args)).not.toContain(Y);
    }
  });

  it('(f) en-tête de X : autorisé', async () => {
    const { next, req } = await portal(requireOwnerPortalAccess, supportUser(), X);
    expect(next).toHaveBeenCalled();
    expect(req.ownerPortal.tenantId).toBe(X);
  });

  it('cible propriétaire dans Y seulement : même refus qu’un compte sans aucun bien', async () => {
    mockPrisma.tenantClient.findMany.mockResolvedValue([ownerY]);
    const support = await portal(requireOwnerPortalAccess, supportUser());
    mockPrisma.tenantClient.findMany.mockResolvedValue([]);
    const none = await portal(requireOwnerPortalAccess, normalUser());
    expect(support.next).not.toHaveBeenCalled();
    expect(support.out.status).toBe(403);
    expect(JSON.stringify(support.out)).toBe(JSON.stringify(none.out));
  });

  it('(g) session ordinaire inchangée : sans en-tête Y (le plus ancien)', async () => {
    const { req } = await portal(requireOwnerPortalAccess, normalUser());
    expect(req.ownerPortal).toMatchObject({ tenantId: Y, availableTenantIds: [Y, X] });
  });
});

describe('jeton : agence de la session', () => {
  function openSession(over: Row = {}) {
    return {
      id: SESSION_ID,
      impersonatorUserId: ADMIN_ID,
      targetUserId: TARGET_ID,
      originTenantId: X,
      startedAt: new Date(Date.now() - 60_000),
      endedAt: null,
      expiresAt: new Date(Date.now() + 20 * 60_000),
      ...over
    };
  }

  beforeEach(() => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    mockPrisma.impersonationSession.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.user.findMany.mockResolvedValue([
      { id: ADMIN_ID, email: 'root@immotopia.test', globalRole: 'SUPER_ADMIN', isActive: true },
      { id: TARGET_ID, email: 'client@agence.test', globalRole: 'USER', isActive: true }
    ]);
  });

  it('le jeton émis au démarrage porte l’agence de la session', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: TARGET_ID,
      email: 'client@agence.test',
      fullName: null,
      globalRole: 'USER',
      isActive: true
    });
    mockPrisma.membership.findFirst.mockResolvedValue({ id: 'm-x' });
    mockPrisma.impersonationSession.findMany.mockResolvedValue([]);
    mockPrisma.impersonationSession.create.mockResolvedValue({ id: SESSION_ID, expiresAt: new Date() });
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));

    const started = await startImpersonation({
      actor: { userId: ADMIN_ID, email: 'root@immotopia.test' },
      claims: { userId: ADMIN_ID, email: 'root@immotopia.test' },
      targetUserId: TARGET_ID,
      tenantId: X,
      reason: 'Ticket 1234 : écran vide chez le client',
      meta: { ip: null, userAgent: null }
    });
    expect(verifyToken(started.accessToken)).toMatchObject({
      impersonationSessionId: SESSION_ID,
      impersonationTenantId: X
    });
    expect(mockPrisma.impersonationSession.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ originTenantId: X }) })
    );
  });

  it('(f) agence du jeton égale à la base : accepté, agence renvoyée', async () => {
    const check = await checkImpersonationAccess(supportUser() as any);
    expect(check).toMatchObject({ ok: true, tenantId: X });
  });

  it.each([
    ['revendication absente', { impersonationTenantId: undefined }, {}],
    ['revendication différente de la base', { impersonationTenantId: Y }, {}],
    ['revendication vide', { impersonationTenantId: '' }, {}],
    ['session sans agence en base', {}, { originTenantId: null }],
    ['session sans agence en base, jeton sans agence', { impersonationTenantId: undefined }, { originTenantId: null }]
  ])('(e) %s : ok:false', async (_label, claims, session) => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession(session));
    const check = await checkImpersonationAccess(supportUser(claims) as any);
    expect(check.ok).toBe(false);
  });

  function http(token: string) {
    const req: any = {
      method: 'GET',
      originalUrl: '/api/auth/me',
      url: '/api/auth/me',
      headers: {},
      cookies: { accessToken: token }
    };
    const res: any = Object.assign(new EventEmitter(), {
      statusCode: 200,
      status: jest.fn(function (this: any, code: number) {
        this.statusCode = code;
        return this;
      }),
      json: jest.fn()
    });
    return { req, res };
  }

  async function runAuth(req: any, res: any) {
    return new Promise<jest.Mock>(resolve => {
      const next: jest.Mock = jest.fn(() => resolve(next));
      res.json = jest.fn(() => resolve(next));
      authenticate(req, res, next);
    });
  }

  const token = (over: Row = {}) => generateAccessToken(supportUser(over) as any, { expiresInSeconds: 1800 });

  it('(e) authenticate : jeton sans agence ou d’une autre agence → 401', async () => {
    for (const over of [{ impersonationTenantId: undefined }, { impersonationTenantId: Y }]) {
      const { req, res } = http(token(over));
      const next = await runAuth(req, res);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(req.user).toBeUndefined();
    }
  });

  it('(f) authenticate : l’agence relue en base reste sur l’identité de la requête', async () => {
    const { req, res } = http(token());
    const next = await runAuth(req, res);
    expect(next).toHaveBeenCalledWith();
    expect(req.user).toMatchObject({ userId: TARGET_ID, impersonationSessionId: SESSION_ID, impersonationTenantId: X });
  });
});
