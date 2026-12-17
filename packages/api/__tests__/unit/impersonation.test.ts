/**
 * Spec 050 : accès support du super-administrateur au compte d'un client.
 *
 * Service (refus, jeton, trace critique), middleware d'authentification (session
 * relue en base, lecture seule, liste blanche), contrôleurs (démarrage, fin avec
 * restauration de la session, `/me`) et audit (acteur super-admin, visibilité
 * plateforme seulement).
 */
const mockPrisma: any = {
  user: { findUnique: jest.fn(), findMany: jest.fn() },
  membership: { findFirst: jest.fn(), findMany: jest.fn() },
  tenantClient: { findFirst: jest.fn(), findMany: jest.fn() },
  tenant: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() },
  refreshToken: { findFirst: jest.fn() },
  impersonationSession: { create: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  $transaction: jest.fn(),
  $executeRaw: jest.fn().mockResolvedValue(1)
};
const logAuditEvent = jest.fn();
const recordAuditEvent = jest.fn();
const refreshAccessToken = jest.fn();
const logoutUser = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: (...a: unknown[]) => logAuditEvent(...a),
  recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a)
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/syndics/coowner-portal', () => ({
  readCoOwnerContactIds: (details: any) => details?.syndicCoOwnerContactIds ?? []
}));
jest.mock('../../src/services/auth-service', () => ({
  refreshAccessToken: (...a: unknown[]) => refreshAccessToken(...a),
  logoutUser: (...a: unknown[]) => logoutUser(...a),
  getCurrentUser: jest.fn()
}));

import { EventEmitter } from 'events';
import { authenticate, optionalAuthenticate } from '../../src/middleware/auth-middleware';
import { logger } from '../../src/utils/logger';
import { requireSuperAdmin } from '../../src/middleware/super-admin-middleware';
import { generateAccessToken, verifyToken } from '../../src/utils/jwt-utils';
import {
  IMPERSONATION_DURATION_MS,
  closeExpiredImpersonationSessions,
  getCurrentImpersonation,
  listImpersonationTargets,
  startImpersonation
} from '../../src/services/impersonation-service';
import { startImpersonationHandler, stopImpersonationHandler } from '../../src/controllers/impersonation-controller';
import { logout, refresh } from '../../src/controllers/auth-controller';
import { startImpersonationSchema } from '../../src/lib/impersonation/schemas';
import { buildAuditRow } from '../../src/services/audit-entry-builder';
import { getRequestContext, runWithRequestContext, setAuditActor } from '../../src/utils/request-context';
import { AUDIT_CATALOG } from '../../src/types/audit-catalog';
import { AuditActionKey, AuditLogEntry } from '../../src/types/audit-types';

const ADMIN = { id: '11111111-1111-4111-8111-111111111111', email: 'root@immotopia.test' };
const TARGET_ID = '22222222-2222-4222-8222-222222222222';
const TENANT_ID = '33333333-3333-4333-8333-333333333333';
const SESSION_ID = '44444444-4444-4444-8444-444444444444';

const targetUser = (over: Record<string, unknown> = {}) => ({
  id: TARGET_ID,
  email: 'client@agence.test',
  fullName: 'Awa Client',
  globalRole: 'USER',
  isActive: true,
  ...over
});

function startInput(over: Record<string, unknown> = {}) {
  return {
    actor: { userId: ADMIN.id, email: ADMIN.email },
    claims: { userId: ADMIN.id, email: ADMIN.email },
    targetUserId: TARGET_ID,
    tenantId: TENANT_ID,
    reason: 'Ticket 1234 : écran vide chez le client',
    meta: { ip: '10.0.0.1', userAgent: 'jest' },
    ...over
  } as any;
}

function supportToken(over: Record<string, unknown> = {}) {
  return generateAccessToken(
    {
      userId: TARGET_ID,
      email: 'client@agence.test',
      globalRole: 'USER',
      impersonatorId: ADMIN.id,
      impersonationSessionId: SESSION_ID,
      // A1-01 : le jeton porte l'agence de la session (`originTenantId` d'`openSession`).
      impersonationTenantId: TENANT_ID,
      readOnly: true,
      ...over
    } as any,
    { expiresInSeconds: 1800 }
  );
}

function openSession(over: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    impersonatorUserId: ADMIN.id,
    targetUserId: TARGET_ID,
    originTenantId: TENANT_ID,
    startedAt: new Date(Date.now() - 60_000),
    endedAt: null,
    expiresAt: new Date(Date.now() + 20 * 60_000),
    ...over
  };
}

function usersLookup(admin: Record<string, unknown> = {}, target: Record<string, unknown> = {}) {
  mockPrisma.user.findMany.mockResolvedValue([
    { id: ADMIN.id, email: ADMIN.email, globalRole: 'SUPER_ADMIN', isActive: true, ...admin },
    { id: TARGET_ID, email: 'client@agence.test', globalRole: 'USER', isActive: true, ...target }
  ]);
}

function http(method: string, url: string, token?: string) {
  const req: any = { method, originalUrl: url, url, headers: {}, cookies: token ? { accessToken: token } : {} };
  // Vrai émetteur : la trace d'un accès support s'écrit sur `finish`.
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

/** Fin de réponse comme Node : complète, `finish` puis `close` ; interrompue, `close` seul. */
function endResponse(res: EventEmitter & { writableFinished?: boolean }, complete = true) {
  if (complete) {
    res.writableFinished = true;
    res.emit('finish');
  }
  res.emit('close');
}

async function runAuth(fn: typeof authenticate, req: any, res: any) {
  return new Promise<{ next: jest.Mock }>(resolve => {
    const next: jest.Mock = jest.fn(() => resolve({ next }));
    const respond = res.json;
    res.json = jest.fn((...a: unknown[]) => {
      respond(...a);
      resolve({ next });
    });
    fn(req, res, next);
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  mockPrisma.impersonationSession.create.mockResolvedValue({
    id: SESSION_ID,
    expiresAt: new Date(Date.now() + IMPERSONATION_DURATION_MS)
  });
  mockPrisma.impersonationSession.findMany.mockResolvedValue([]);
  mockPrisma.impersonationSession.updateMany.mockResolvedValue({ count: 1 });
  // A1-V1 : aucun rôle de plateforme par défaut (lecture de la cible).
  mockPrisma.userRole.findMany.mockResolvedValue([]);
  mockPrisma.membership.findFirst.mockResolvedValue({ id: 'm1' });
  mockPrisma.tenantClient.findFirst.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(targetUser());
});

describe('démarrage : refus', () => {
  const denied = () => logAuditEvent.mock.calls.map(c => c[0]).filter(e => e.actionKey === 'IMPERSONATION_DENIED');

  it.each([
    ['cible SUPER_ADMIN', { globalRole: 'SUPER_ADMIN' }, 'TARGET_PLATFORM_ACCOUNT', 403],
    ['cible inactive', { isActive: false }, 'TARGET_INACTIVE', 400]
  ])('refuse une %s et le trace', async (_label, over, code, status) => {
    mockPrisma.user.findUnique.mockResolvedValue(targetUser(over));
    await expect(startImpersonation(startInput())).rejects.toMatchObject({ statusCode: status });
    expect(denied()[0]).toMatchObject({ outcome: 'DENIED', visibility: 'PLATFORM_ONLY', scope: 'PLATFORM' });
    expect(denied()[0].payload.code).toBe(code);
    expect(mockPrisma.impersonationSession.create).not.toHaveBeenCalled();
  });

  it('refuse une cible inexistante (404)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);
    await expect(startImpersonation(startInput())).rejects.toMatchObject({ statusCode: 404 });
    expect(denied()[0].payload.code).toBe('TARGET_NOT_FOUND');
  });

  it('refuse sa propre identité', async () => {
    await expect(startImpersonation(startInput({ targetUserId: ADMIN.id }))).rejects.toMatchObject({ statusCode: 400 });
    expect(denied()[0].payload.code).toBe('SELF');
  });

  it('refuse un accès support imbriqué', async () => {
    const claims = { userId: TARGET_ID, email: 'x', impersonatorId: ADMIN.id, impersonationSessionId: SESSION_ID };
    await expect(startImpersonation(startInput({ claims }))).rejects.toMatchObject({ statusCode: 403 });
    expect(denied()[0].payload.code).toBe('NESTED');
  });

  it("refuse une cible sans lien avec l'agence, comme un inconnu (404)", async () => {
    mockPrisma.membership.findFirst.mockResolvedValue(null);
    mockPrisma.tenantClient.findFirst.mockResolvedValue(null);
    await expect(startImpersonation(startInput())).rejects.toMatchObject({ statusCode: 404 });
    expect(denied()[0].payload.code).toBe('TARGET_NOT_IN_TENANT');
    expect(mockPrisma.impersonationSession.create).not.toHaveBeenCalled();
  });

  it("n'accepte que le corps strict, motif de 10 à 500 caractères", () => {
    const ok = { targetUserId: TARGET_ID, tenantId: TENANT_ID, reason: '  Un vrai motif ici  ' };
    expect(startImpersonationSchema.parse(ok).reason).toBe('Un vrai motif ici');
    expect(() => startImpersonationSchema.parse({ ...ok, reason: 'court' })).toThrow();
    expect(() => startImpersonationSchema.parse({ ...ok, reason: 'x'.repeat(501) })).toThrow();
    expect(() => startImpersonationSchema.parse({ ...ok, extra: 1 })).toThrow();
  });
});

describe('démarrage : succès', () => {
  it('émet un jeton de 30 minutes en lecture seule et trace dans la transaction', async () => {
    const started = await startImpersonation(startInput());
    const claims = verifyToken(started.accessToken)!;
    expect(claims).toMatchObject({
      userId: TARGET_ID,
      email: 'client@agence.test',
      globalRole: 'USER',
      impersonatorId: ADMIN.id,
      impersonationSessionId: SESSION_ID,
      impersonationTenantId: TENANT_ID,
      readOnly: true
    });
    expect(claims.exp! - claims.iat!).toBe(1800);
    expect(started.target).toEqual({
      id: TARGET_ID,
      email: 'client@agence.test',
      fullName: 'Awa Client',
      kind: 'MEMBER'
    });

    const audit = recordAuditEvent.mock.calls[0];
    expect(audit[0]).toBe(mockPrisma);
    expect(audit[1]).toMatchObject({
      actionKey: 'IMPERSONATION_STARTED',
      scope: 'PLATFORM',
      visibility: 'PLATFORM_ONLY',
      category: 'SECURITY',
      actorType: 'SUPER_ADMIN',
      tenantId: null,
      payload: {
        targetUserId: TARGET_ID,
        targetEmail: 'client@agence.test',
        tenantId: TENANT_ID,
        reason: 'Ticket 1234 : écran vide chez le client',
        sessionId: SESSION_ID
      }
    });
    // Ni jeton de rafraîchissement pour la cible, ni dernière connexion mise à jour.
    expect(mockPrisma.user).not.toHaveProperty('update');
  });

  it('classe un client de portail copropriétaire', async () => {
    mockPrisma.membership.findFirst.mockResolvedValue(null);
    mockPrisma.tenantClient.findFirst.mockResolvedValue({
      clientType: 'OWNER',
      details: { syndicCoOwnerContactIds: ['c1'] }
    });
    const started = await startImpersonation(startInput());
    expect(started.target.kind).toBe('COOWNER');
  });
});

describe('cibles proposées', () => {
  it('liste membres et clients de portail, sans jamais lire passwordHash', async () => {
    mockPrisma.tenant.findUnique.mockResolvedValue({ id: TENANT_ID });
    const user = (id: string, over: Record<string, unknown> = {}) => ({
      id,
      email: `${id}@t.test`,
      fullName: null,
      globalRole: 'USER',
      isActive: true,
      ...over
    });
    mockPrisma.membership.findMany.mockResolvedValue([
      { status: 'ACTIVE', user: user('m1') },
      { status: 'DISABLED', user: user('m2') },
      { status: 'ACTIVE', user: user('boss', { globalRole: 'SUPER_ADMIN' }) }
    ]);
    mockPrisma.tenantClient.findMany.mockResolvedValue([
      { clientType: 'RENTER', details: null, user: user('r1') },
      { clientType: 'OWNER', details: null, user: user('o1', { isActive: false }) },
      { clientType: 'CO_OWNER', details: null, user: user('c1') },
      { clientType: 'BUYER', details: null, user: user('b1') },
      { clientType: 'RENTER', details: null, user: user('m1') }
    ]);
    mockPrisma.userRole.findMany.mockResolvedValue([{ userId: 'm1', role: { name: 'Gestionnaire' } }]);

    const rows = await listImpersonationTargets(TENANT_ID);
    const byId = Object.fromEntries(rows.map(r => [r.userId, r]));
    expect(byId.m1).toMatchObject({ kind: 'MEMBER', roleLabel: 'Gestionnaire', canImpersonate: true });
    expect(byId.m2.canImpersonate).toBe(false);
    // P6-07 : accès à l'agence désactivé => statut inactif, même si le compte est actif.
    expect(byId.m2.isActive).toBe(false);
    expect(byId.m1.isActive).toBe(true);
    expect(byId.boss.canImpersonate).toBe(false);
    expect(byId.r1.kind).toBe('TENANT_CLIENT');
    expect(byId.o1).toMatchObject({ kind: 'OWNER', canImpersonate: false, isActive: false });
    expect(byId.c1.kind).toBe('COOWNER');
    expect(byId.b1).toBeUndefined();
    expect(rows.filter(r => r.userId === 'm1')).toHaveLength(1);
    for (const call of [...mockPrisma.membership.findMany.mock.calls, ...mockPrisma.tenantClient.findMany.mock.calls]) {
      expect(call[0].select.user.select).not.toHaveProperty('passwordHash');
    }
  });
});

describe('authenticate sous accès support', () => {
  beforeEach(() => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    usersLookup();
  });

  it('laisse passer une lecture et pose le contexte du super-admin', async () => {
    const { req, res } = http('GET', '/api/auth/me', supportToken());
    await runWithRequestContext({ ip: null, userAgent: null }, async () => {
      const { next } = await runAuth(authenticate, req, res);
      expect(next).toHaveBeenCalledWith();
      expect(req.user).toMatchObject({ userId: TARGET_ID, impersonationSessionId: SESSION_ID, readOnly: true });
      expect(getRequestContext()?.actor).toMatchObject({
        userId: ADMIN.id,
        type: 'SUPER_ADMIN',
        label: `${ADMIN.email} (accès support : client@agence.test)`,
        supportAccess: true,
        impersonationSessionId: SESSION_ID
      });
    });
  });

  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('refuse %s avec IMPERSONATION_READ_ONLY (403)', async method => {
    const { req, res } = http(method, '/api/tenants/t/crm/contacts', supportToken());
    const { next } = await runAuth(authenticate, req, res);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, code: 'IMPERSONATION_READ_ONLY' }));
  });

  it('applique la même règle sur optionalAuthenticate (route ouverte aux anonymes)', async () => {
    const { req, res } = http('POST', '/api/auth/invitations/accept', supportToken());
    const { next } = await runAuth(optionalAuthenticate, req, res);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('autorise exactement stop et logout, pas leurs voisins', async () => {
    for (const url of ['/api/auth/impersonation/stop', '/api/auth/impersonation/stop?x=1', '/api/auth/logout']) {
      const { req, res } = http('POST', url, supportToken());
      const { next } = await runAuth(authenticate, req, res);
      expect(next).toHaveBeenCalled();
    }
    for (const url of ['/api/auth/refresh', '/api/admin/impersonation', '/api/auth/logout-all']) {
      const { req, res } = http('POST', url, supportToken());
      const { next } = await runAuth(authenticate, req, res);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    }
  });

  it.each([
    ['session introuvable', () => mockPrisma.impersonationSession.findUnique.mockResolvedValue(null)],
    [
      'session close',
      () => mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession({ endedAt: new Date() }))
    ],
    [
      'session d’un autre couple',
      () => mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession({ targetUserId: 'autre' }))
    ]
  ])('répond 401 : %s', async (_label, arrange) => {
    arrange();
    const { req, res } = http('GET', '/api/auth/me', supportToken());
    const { next } = await runAuth(authenticate, req, res);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('répond 401 et clôt en EXPIRED une session échue (jeton encore valide)', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(
      openSession({ expiresAt: new Date(Date.now() - 1000) })
    );
    const { req, res } = http('GET', '/api/auth/me', supportToken());
    await runAuth(authenticate, req, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mockPrisma.impersonationSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ endReason: 'EXPIRED' }) })
    );
    expect(logAuditEvent.mock.calls[0][0]).toMatchObject({
      actionKey: 'IMPERSONATION_ENDED',
      visibility: 'PLATFORM_ONLY'
    });
  });

  it.each([
    ['super-admin rétrogradé', { globalRole: 'USER' }, {}],
    ['super-admin désactivé', { isActive: false }, {}],
    ['cible désactivée', {}, { isActive: false }],
    // Audit F5 (C) : le rôle de la cible est relu à chaque requête.
    ['cible promue super-admin pendant l’accès', {}, { globalRole: 'SUPER_ADMIN' }]
  ])('répond 401 et clôt en REVOKED : %s', async (_label, admin, target) => {
    usersLookup(admin, target);
    const { req, res } = http('GET', '/api/auth/me', supportToken());
    await runAuth(authenticate, req, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(mockPrisma.impersonationSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ endReason: 'REVOKED' }) })
    );
  });
});

describe('journal des requêtes sous accès support (IMPERSONATION_REQUEST)', () => {
  const rows: any[] = [];
  const requestRows = () => rows.filter(row => row.actionKey === 'IMPERSONATION_REQUEST');

  beforeEach(() => {
    rows.length = 0;
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    usersLookup();
    // Ligne construite comme dans la vraie file : au moment de l'appel, dans le contexte courant.
    logAuditEvent.mockImplementation((entry: any) => rows.push(buildAuditRow(entry)));
  });
  afterEach(() => logAuditEvent.mockReset());

  /** Requête du super-admin, puis fin de la réponse HORS du contexte de requête (comme dans Express). */
  async function serve(fn: typeof authenticate, method: string, url: string, complete = true) {
    const { req, res } = http(method, url, supportToken());
    const { next } = await runWithRequestContext(
      { ip: '10.9.9.9', userAgent: 'navigateur-admin', requestId: 'req-admin' },
      () => runAuth(fn, req, res)
    );
    expect(getRequestContext()).toBeUndefined();
    expect(requestRows()).toHaveLength(0); // Rien avant la fin de la réponse.
    endResponse(res, complete);
    return { req, res, next };
  }

  const traced = {
    actionKey: 'IMPERSONATION_REQUEST',
    entityType: 'ImpersonationSession',
    entityId: SESSION_ID,
    actorUserId: ADMIN.id,
    actorType: 'SUPER_ADMIN',
    actorLabel: `${ADMIN.email} (accès support : client@agence.test)`,
    tenantId: null,
    scope: 'PLATFORM',
    visibility: 'PLATFORM_ONLY',
    category: 'SECURITY',
    ipAddress: '10.9.9.9',
    userAgent: 'navigateur-admin',
    requestId: 'req-admin'
  };

  it('trace une lecture : session, super-admin, plateforme seulement, sans chaîne de requête', async () => {
    const { next } = await serve(authenticate, 'GET', `/api/tenants/${TENANT_ID}/crm/contacts?search=secret@x.test`);
    expect(next).toHaveBeenCalledWith();
    expect(requestRows()).toHaveLength(1);
    expect(requestRows()[0]).toMatchObject({ ...traced, outcome: 'SUCCESS' });
    expect(requestRows()[0].payload).toEqual({
      method: 'GET',
      path: '/api/tenants/:id/crm/contacts',
      ids: [TENANT_ID],
      status: 200,
      impersonationSessionId: SESSION_ID
    });
    expect(JSON.stringify(requestRows()[0])).not.toContain('secret');
  });

  it('trace une écriture refusée en lecture seule (403), sans son corps', async () => {
    const { req, res } = http('POST', `/api/tenants/${TENANT_ID}/crm/contacts`, supportToken());
    req.body = { email: 'secret@x.test' };
    const { next } = await runWithRequestContext(
      { ip: '10.9.9.9', userAgent: 'navigateur-admin', requestId: 'req-admin' },
      () => runAuth(authenticate, req, res)
    );
    endResponse(res);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(requestRows()).toHaveLength(1);
    expect(requestRows()[0]).toMatchObject({ ...traced, outcome: 'DENIED' });
    expect(requestRows()[0].payload).toEqual({
      method: 'POST',
      path: '/api/tenants/:id/crm/contacts',
      ids: [TENANT_ID],
      status: 403,
      impersonationSessionId: SESSION_ID
    });
    expect(JSON.stringify(requestRows()[0])).not.toContain('secret');
  });

  it('une seule ligne quand la requête passe deux fois par l’authentification', async () => {
    const { req, res } = http('GET', '/api/auth/me', supportToken());
    await runWithRequestContext({ ip: null, userAgent: null }, async () => {
      await runAuth(authenticate, req, res);
      await runAuth(optionalAuthenticate, req, res);
    });
    endResponse(res);
    expect(requestRows()).toHaveLength(1);
  });

  it('une réponse interrompue (close sans finish) est tracée une seule fois, avec aborted', async () => {
    const { res } = await serve(authenticate, 'GET', `/api/tenants/${TENANT_ID}/crm/contacts`, false);
    res.emit('close'); // Un second `close` n'écrit rien de plus.
    expect(requestRows()).toHaveLength(1);
    expect(requestRows()[0]).toMatchObject({ ...traced, outcome: 'SUCCESS' });
    expect(requestRows()[0].payload).toEqual({
      method: 'GET',
      path: '/api/tenants/:id/crm/contacts',
      ids: [TENANT_ID],
      status: 200,
      aborted: true,
      impersonationSessionId: SESSION_ID
    });
  });

  it('une réponse complète (finish puis close) n’écrit qu’une ligne, sans aborted', async () => {
    const { res } = await serve(authenticate, 'GET', '/api/auth/me');
    endResponse(res);
    expect(requestRows()).toHaveLength(1);
    expect(requestRows()[0].payload).not.toHaveProperty('aborted');
  });

  it('masque un chemin sensible avant de le normaliser : le jeton ne sort ni dans path ni dans ids', async () => {
    // Jeton de signature à la forme d'un UUID : le masque passe avant l'extraction des identifiants.
    const token = '99999999-9999-4999-8999-999999999999';
    await serve(authenticate, 'GET', `/api/public/signatures/${token}/file?token=${token}`);
    expect(requestRows()).toHaveLength(1);
    expect(requestRows()[0].payload).toMatchObject({ path: '/api/public/signatures/[masqué]/file', ids: [] });
    expect(JSON.stringify(requestRows()[0])).not.toContain(token);
  });

  it('ids : les UUID du chemin dans l’ordre, cinq au plus, jamais un autre segment ni la chaîne de requête', async () => {
    const id = (c: string) => `${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(12)}`;
    const [b, c, d, e, f, g] = ['b', 'c', 'd', 'e', 'f', '7'].map(id);
    const upper = id('a').toUpperCase();
    // Segment collé (`<uuid>x`), référence métier (`IMT-0001`), mot (`abc`) : aucun n'est un UUID.
    const url = `/api/tenants/${TENANT_ID}/x/${upper}/IMT-0001/${b}x/${c}/abc/${d}/${e}/${f}?contactId=${g}`;
    await serve(authenticate, 'GET', url);
    const payload = requestRows()[0].payload;
    expect(payload.ids).toEqual([TENANT_ID, id('a'), c, d, e]);
    expect(payload.path).toBe('/api/tenants/:id/x/:id/IMT-0001/:idx/:id/abc/:id/:id/:id');
    const json = JSON.stringify(requestRows()[0]);
    for (const absent of [b, f, g, 'contactId']) expect(json).not.toContain(absent);
  });

  it('ne trace pas les compteurs de badges relus en boucle (unread-count)', async () => {
    await serve(authenticate, 'GET', '/api/portal/tenant/notifications/unread-count');
    await serve(authenticate, 'GET', `/api/tenants/${TENANT_ID}/messages/unread-count`);
    expect(requestRows()).toHaveLength(0);
    // La liste elle-même reste tracée.
    await serve(authenticate, 'GET', '/api/portal/tenant/notifications');
    expect(requestRows()).toHaveLength(1);
  });

  it('une panne du journal ne casse ni la requête ni la fin de réponse', async () => {
    logAuditEvent.mockImplementation(() => {
      throw new Error('file du journal indisponible');
    });
    const { next, res } = await serve(authenticate, 'GET', '/api/auth/me');
    expect(next).toHaveBeenCalledWith();
    expect(res.status).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith('Accès support : requête non tracée', expect.any(Object));
  });

  it('hors accès support, rien n’est tracé', async () => {
    const { req, res } = http(
      'GET',
      '/api/auth/me',
      generateAccessToken({ userId: ADMIN.id, email: ADMIN.email, globalRole: 'SUPER_ADMIN' })
    );
    await runWithRequestContext({ ip: null, userAgent: null }, () => runAuth(authenticate, req, res));
    endResponse(res);
    expect(requestRows()).toHaveLength(0);
  });
});

describe('ménage des sessions échues (EXPIRED)', () => {
  it('écrit la fermeture sans l’IP, le navigateur ni le requestId de la requête du tiers en cours', async () => {
    mockPrisma.impersonationSession.findMany.mockResolvedValue([{ id: SESSION_ID }]);
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(
      openSession({ expiresAt: new Date(Date.now() - 1000) })
    );
    usersLookup();
    const rows: any[] = [];
    logAuditEvent.mockImplementation((entry: any) => rows.push(buildAuditRow(entry)));
    try {
      // `/auth/refresh` d'un utilisateur quelconque : c'est son contexte qui est ambiant.
      await runWithRequestContext({ ip: '203.0.113.7', userAgent: 'navigateur-tiers', requestId: 'req-tiers' }, () =>
        closeExpiredImpersonationSessions()
      );
    } finally {
      logAuditEvent.mockReset();
    }
    expect(mockPrisma.impersonationSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ endReason: 'EXPIRED' }) })
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actionKey: 'IMPERSONATION_ENDED',
      actorUserId: ADMIN.id,
      ipAddress: null,
      userAgent: null,
      requestId: null,
      payload: expect.objectContaining({ endReason: 'EXPIRED', sessionId: SESSION_ID })
    });
  });
});

describe('déconnexion pendant un accès support', () => {
  const reply = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn(), clearCookie: jest.fn() }) as any;
  const logoutReq = (): any => ({
    cookies: { accessToken: supportToken(), refreshToken: 'rt-admin' },
    ip: '10.0.0.1',
    get: () => 'jest'
  });

  it('clôt la session en LOGOUT puis révoque le jeton du super-admin', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    usersLookup();
    const res = reply();
    await logout(logoutReq(), res);
    expect(mockPrisma.impersonationSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ endReason: 'LOGOUT' }) })
    );
    expect(logoutUser).toHaveBeenCalledWith('rt-admin');
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('une panne de la clôture n’empêche pas la révocation du jeton de rafraîchissement', async () => {
    mockPrisma.impersonationSession.findUnique.mockRejectedValue(new Error('base indisponible'));
    const res = reply();
    await logout(logoutReq(), res);
    expect(logoutUser).toHaveBeenCalledWith('rt-admin');
    expect(res.clearCookie).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(logger.warn).toHaveBeenCalledWith(
      'Déconnexion : clôture de l’accès support impossible',
      expect.objectContaining({ sessionId: SESSION_ID, error: 'base indisponible' })
    );
  });
});

describe('requireSuperAdmin (démarrage)', () => {
  it('refuse un compte qui n’est pas super-admin', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ globalRole: 'USER', isActive: true });
    const next = jest.fn();
    await requireSuperAdmin({ user: { userId: 'u' } } as any, {} as any, next);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 403 });
  });
});

describe('contrôleurs', () => {
  function reply() {
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn(), cookie: jest.fn(), clearCookie: jest.fn() };
    return res;
  }
  const call = (handler: any, req: any, res: any) =>
    new Promise<unknown>(resolve => {
      const done = (error?: unknown) => resolve(error);
      const original = res.json;
      res.json = jest.fn((...a: unknown[]) => {
        original(...a);
        done();
      });
      handler(req, res, done);
    });

  it('démarrage : remplace le cookie accessToken sans toucher au refreshToken', async () => {
    const res = reply();
    const req: any = {
      body: { targetUserId: TARGET_ID, tenantId: TENANT_ID, reason: 'Reproduire le bug du client' },
      user: { userId: ADMIN.id, email: ADMIN.email, globalRole: 'SUPER_ADMIN' },
      ip: '10.0.0.1',
      get: () => 'jest'
    };
    await call(startImpersonationHandler, req, res);
    const names = res.cookie.mock.calls.map((c: unknown[]) => c[0]);
    expect(names).toEqual(['accessToken']);
    expect(res.cookie.mock.calls[0][2].maxAge).toBe(IMPERSONATION_DURATION_MS);
    expect(res.clearCookie).not.toHaveBeenCalled();
    const body = res.json.mock.calls[0][0];
    expect(body).toMatchObject({
      success: true,
      data: { sessionId: SESSION_ID, target: { id: TARGET_ID, kind: 'MEMBER' } }
    });
    expect(JSON.stringify(body)).not.toContain('accessToken');
  });

  it('démarrage : corps invalide ou non strict → erreur de validation', async () => {
    const res = reply();
    const error: any = await call(
      startImpersonationHandler,
      { body: { targetUserId: 'x', tenantId: TENANT_ID, reason: 'court' }, user: { userId: ADMIN.id, email: 'a' } },
      res
    );
    expect(error?.name).toBe('ZodError');
  });

  const supportReq = (cookies: Record<string, string> = { refreshToken: 'rt-admin' }): any => ({
    user: {
      userId: TARGET_ID,
      email: 'client@agence.test',
      impersonatorId: ADMIN.id,
      impersonationSessionId: SESSION_ID,
      readOnly: true
    },
    cookies,
    ip: '10.0.0.1',
    headers: { 'user-agent': 'jest' },
    get: () => 'jest'
  });

  it('stop : clôt STOPPED, restaure la session du super-admin et indique où revenir', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    usersLookup();
    refreshAccessToken.mockResolvedValue({
      accessToken: generateAccessToken({ userId: ADMIN.id, email: ADMIN.email, globalRole: 'SUPER_ADMIN' }),
      refreshToken: 'rt-nouveau'
    });
    const res = reply();
    await call(stopImpersonationHandler, supportReq(), res);
    expect(refreshAccessToken).toHaveBeenCalledWith('rt-admin', 'jest', { expectedUserId: ADMIN.id });
    expect(mockPrisma.impersonationSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ endReason: 'STOPPED' }) })
    );
    expect(logAuditEvent.mock.calls[0][0]).toMatchObject({
      actionKey: 'IMPERSONATION_ENDED',
      visibility: 'PLATFORM_ONLY',
      payload: expect.objectContaining({ endReason: 'STOPPED', sessionId: SESSION_ID, tenantId: TENANT_ID })
    });
    expect(res.cookie.mock.calls.map((c: unknown[]) => c[0]).sort()).toEqual(['accessToken', 'refreshToken']);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { returnTo: `/admin/tenants/${TENANT_ID}` } });
  });

  it('stop : sans tenantId d’origine, retour à la liste des agences', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession({ originTenantId: null }));
    usersLookup();
    refreshAccessToken.mockResolvedValue({
      accessToken: generateAccessToken({ userId: ADMIN.id, email: ADMIN.email, globalRole: 'SUPER_ADMIN' }),
      refreshToken: null
    });
    const res = reply();
    await call(stopImpersonationHandler, supportReq(), res);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { returnTo: '/admin/tenants' } });
  });

  it('stop : échec de la restauration → cookies effacés et 401', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    usersLookup();
    const { UnauthorizedError } = jest.requireActual('../../src/middleware/error-middleware');
    refreshAccessToken.mockRejectedValue(new UnauthorizedError('Session invalide.'));
    const res = reply();
    await call(stopImpersonationHandler, supportReq(), res);
    expect(res.clearCookie).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('stop : refuse un jeton qui n’est pas un accès support (400)', async () => {
    const res = reply();
    const error: any = await call(
      stopImpersonationHandler,
      { user: { userId: ADMIN.id, email: ADMIN.email }, cookies: {}, headers: {}, get: () => '' },
      res
    );
    expect(error).toMatchObject({ statusCode: 400 });
  });

  it('stop : un cookie de rafraîchissement d’un tiers est refusé (401) avant toute rotation', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    usersLookup();
    const { UnauthorizedError } = jest.requireActual('../../src/middleware/error-middleware');
    // Le service (réel) lève avant d'écrire quand le propriétaire ne correspond pas.
    refreshAccessToken.mockImplementation(async (_t: string, _d: string, opts?: { expectedUserId?: string }) => {
      if (opts?.expectedUserId !== 'tiers') throw new UnauthorizedError('Session invalide.');
      return {};
    });
    const res = reply();
    await call(stopImpersonationHandler, supportReq(), res);
    expect(refreshAccessToken).toHaveBeenCalledWith('rt-admin', 'jest', { expectedUserId: ADMIN.id });
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.cookie).not.toHaveBeenCalled();
  });
});

describe('/api/auth/me', () => {
  it('expose l’accès support en cours, et null sinon', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    mockPrisma.user.findUnique.mockResolvedValue({ id: ADMIN.id, email: ADMIN.email, fullName: 'Root' });
    const claims = { userId: TARGET_ID, email: 'c', impersonatorId: ADMIN.id, impersonationSessionId: SESSION_ID };
    const current = await getCurrentImpersonation(claims);
    expect(current).toMatchObject({
      sessionId: SESSION_ID,
      readOnly: true,
      tenantId: TENANT_ID,
      impersonator: { id: ADMIN.id, email: ADMIN.email, fullName: 'Root' }
    });
    expect(typeof current?.expiresAt).toBe('string');
    expect(await getCurrentImpersonation({ userId: ADMIN.id, email: ADMIN.email })).toBeNull();
  });
});

describe('audit pendant un accès support', () => {
  const supportActor = () => {
    setAuditActor({ userId: TARGET_ID, label: 'client@agence.test', type: 'USER' });
    // Posé comme le fait `authenticate` pour un accès support.
    const { setSupportAuditActor } = jest.requireActual('../../src/utils/request-context');
    setSupportAuditActor({ userId: ADMIN.id, email: ADMIN.email }, 'client@agence.test', SESSION_ID);
  };

  it('force PLATFORM_ONLY et désigne le super-admin, même sur un événement visible de l’agence', () => {
    runWithRequestContext({ ip: '1.1.1.1', userAgent: 'ua' }, () => {
      supportActor();
      setAuditActor({ tenantId: TENANT_ID });
      // Un portail pose `type: 'PORTAL'` : il ne doit ni masquer le super-admin ni lever la restriction.
      setAuditActor({ type: 'PORTAL', userId: TARGET_ID });
      const row = buildAuditRow({
        actionKey: AuditActionKey.DOCUMENT_DOWNLOADED,
        entityType: 'Document',
        entityId: 'd1',
        visibility: 'TENANT'
      });
      expect(AUDIT_CATALOG[AuditActionKey.DOCUMENT_DOWNLOADED].visibility).toBe('TENANT');
      expect(row).toMatchObject({
        tenantId: TENANT_ID,
        visibility: 'PLATFORM_ONLY',
        actorUserId: ADMIN.id,
        actorType: 'SUPER_ADMIN',
        actorLabel: `${ADMIN.email} (accès support : client@agence.test)`
      });
    });
  });

  it('un actorUserId explicite (la cible) ne remplace pas le super-admin ; la cible va dans le payload', () => {
    runWithRequestContext({ ip: null, userAgent: null }, () => {
      supportActor();
      const row = buildAuditRow({
        actionKey: AuditActionKey.DOCUMENT_DOWNLOADED,
        entityType: 'Document',
        entityId: 'd1',
        actorUserId: TARGET_ID,
        actorLabel: 'client@agence.test',
        actorType: 'USER',
        payload: { a: 1 }
      });
      expect(row).toMatchObject({
        actorUserId: ADMIN.id,
        actorType: 'SUPER_ADMIN',
        actorLabel: `${ADMIN.email} (accès support : client@agence.test)`
      });
      expect(row.payload).toEqual({ a: 1, supportTargetUserId: TARGET_ID, impersonationSessionId: SESSION_ID });
    });
  });

  it('toute ligne écrite pendant l’accès porte l’identifiant de la session, payload vide compris', () => {
    runWithRequestContext({ ip: null, userAgent: null }, () => {
      supportActor();
      const row = buildAuditRow({ actionKey: AuditActionKey.AUDIT_VIEWED, entityType: 'AuditLog', entityId: 'x' });
      expect(row.payload).toEqual({ impersonationSessionId: SESSION_ID });
    });
  });

  it('hors accès support, aucun identifiant de session n’est ajouté', () => {
    runWithRequestContext({ ip: null, userAgent: null }, () => {
      setAuditActor({ userId: TARGET_ID, type: 'USER', tenantId: TENANT_ID });
      const row = buildAuditRow({
        actionKey: AuditActionKey.DOCUMENT_DOWNLOADED,
        entityType: 'Document',
        entityId: 'd1',
        payload: { a: 1 }
      });
      expect(row.payload).toEqual({ a: 1 });
    });
  });

  describe('évènement système (actorUserId: null explicite) écrit pendant un accès support', () => {
    // Forme exacte de `auditReview` (lib/payment-gateway/checkout.ts) : rapprochement déclenché par une lecture.
    const reviewEntry = (over: Partial<AuditLogEntry> = {}): AuditLogEntry => ({
      actorUserId: null,
      tenantId: TENANT_ID,
      actionKey: AuditActionKey.RENTAL_ONLINE_PAYMENT_REVIEW,
      entityType: 'OnlinePaymentCheckout',
      entityId: 'ck-1',
      payload: { checkoutId: 'ck-1', reviewKind: 'AMOUNT_MISMATCH' },
      ...over
    });
    const supportCtx = { ip: '10.9.9.9', userAgent: 'navigateur-admin', requestId: 'req-admin' };

    it('reste un évènement système, sans trace de l’accès, avec la visibilité qu’il aurait hors accès', () => {
      const outside = runWithRequestContext({ ...supportCtx }, () => {
        setAuditActor({ userId: TARGET_ID, label: 'client@agence.test', type: 'PORTAL', tenantId: TENANT_ID });
        return buildAuditRow(reviewEntry());
      });
      runWithRequestContext({ ...supportCtx }, () => {
        supportActor();
        setAuditActor({ tenantId: TENANT_ID });
        const row = buildAuditRow(reviewEntry());
        expect(row).toMatchObject({
          actorUserId: null,
          actorType: 'SYSTEM',
          actorLabel: null,
          ipAddress: null,
          userAgent: null,
          tenantId: TENANT_ID,
          scope: 'TENANT',
          visibility: 'TENANT'
        });
        expect(row.visibility).toBe(outside.visibility);
        expect(row.payload).toEqual({ checkoutId: 'ck-1', reviewKind: 'AMOUNT_MISMATCH' });
        expect(JSON.stringify(row)).not.toMatch(
          new RegExp(`${ADMIN.id}|${SESSION_ID}|${ADMIN.email}|accès support|10\\.9\\.9\\.9|navigateur-admin`)
        );
      });
    });

    it('une IP ou un navigateur passés par l’appelant ne sortent pas non plus (ce sont ceux du super-admin)', () => {
      runWithRequestContext({ ...supportCtx }, () => {
        supportActor();
        const row = buildAuditRow(reviewEntry({ ipAddress: '10.9.9.9', userAgent: 'navigateur-admin' }));
        expect(row).toMatchObject({ ipAddress: null, userAgent: null, actorType: 'SYSTEM' });
      });
    });

    it('garde PLATFORM_ONLY pour une action que le catalogue réserve à la plateforme', () => {
      runWithRequestContext({ ...supportCtx }, () => {
        supportActor();
        const row = buildAuditRow(reviewEntry({ actionKey: AuditActionKey.LOT_REGISTRY_RECONCILED }));
        expect(row).toMatchObject({ actorType: 'SYSTEM', actorUserId: null, visibility: 'PLATFORM_ONLY' });
      });
    });

    it('un acteur ABSENT, ou un null déclaré PORTAL (action d’une personne), reste attribué au super-admin', () => {
      runWithRequestContext({ ...supportCtx }, () => {
        supportActor();
        for (const entry of [
          reviewEntry({ actorUserId: undefined }),
          reviewEntry({ actionKey: AuditActionKey.RENTAL_PAYMENT_DECLARATION_CANCELED, actorType: 'PORTAL' })
        ]) {
          const row = buildAuditRow(entry);
          expect(row).toMatchObject({
            actorUserId: ADMIN.id,
            actorType: 'SUPER_ADMIN',
            actorLabel: `${ADMIN.email} (accès support : client@agence.test)`,
            visibility: 'PLATFORM_ONLY',
            ipAddress: '10.9.9.9'
          });
          expect(row.payload).toMatchObject({ impersonationSessionId: SESSION_ID });
        }
      });
    });
  });

  it('hors accès support, la visibilité du catalogue est inchangée', () => {
    runWithRequestContext({ ip: null, userAgent: null }, () => {
      setAuditActor({ userId: TARGET_ID, type: 'USER', tenantId: TENANT_ID });
      const row = buildAuditRow({
        actionKey: AuditActionKey.DOCUMENT_DOWNLOADED,
        entityType: 'Document',
        entityId: 'd1'
      });
      expect(row.visibility).toBe('TENANT');
    });
  });

  it('les quatre actions sont réservées à la plateforme (catégorie SECURITY)', () => {
    for (const key of [
      AuditActionKey.IMPERSONATION_STARTED,
      AuditActionKey.IMPERSONATION_ENDED,
      AuditActionKey.IMPERSONATION_DENIED,
      AuditActionKey.IMPERSONATION_REQUEST
    ]) {
      expect(AUDIT_CATALOG[key]).toMatchObject({ visibility: 'PLATFORM_ONLY', category: 'SECURITY' });
    }
    expect(AUDIT_CATALOG[AuditActionKey.IMPERSONATION_STARTED].critical).toBe(true);
  });
});

describe('/auth/refresh pendant un accès support', () => {
  const reply = () =>
    ({ status: jest.fn().mockReturnThis(), json: jest.fn(), cookie: jest.fn(), clearCookie: jest.fn() }) as any;
  const call = (handler: any, req: any, res: any) =>
    new Promise<unknown>(resolve => {
      const original = res.json;
      res.json = jest.fn((...a: unknown[]) => {
        original(...a);
        resolve(undefined);
      });
      handler(req, res, resolve);
    });
  const supportToken = (expiresIn?: string) =>
    expiresIn
      ? jest
          .requireActual('jsonwebtoken')
          .sign(
            { userId: TARGET_ID, email: 'c@a.test', impersonatorId: ADMIN.id, impersonationSessionId: SESSION_ID },
            process.env.JWT_SECRET as string,
            { algorithm: 'HS256', issuer: 'immobillier-api', audience: 'immobillier-web', expiresIn } as any
          )
      : generateAccessToken({
          userId: TARGET_ID,
          email: 'c@a.test',
          globalRole: 'USER',
          impersonatorId: ADMIN.id,
          impersonationSessionId: SESSION_ID
        } as any);
  const refreshReq = (accessToken?: string): any => ({
    cookies: { refreshToken: 'rt-admin', accessToken },
    headers: { 'user-agent': 'jest' }
  });
  const rotated = () => ({
    accessToken: generateAccessToken({ userId: ADMIN.id, email: ADMIN.email, globalRole: 'SUPER_ADMIN' }),
    refreshToken: 'rt2'
  });

  it('jeton support valide et session ouverte : 409 IMPERSONATION_ACTIVE, aucune rotation ni cookie', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue({ endedAt: null });
    const res = reply();
    await call(refresh, refreshReq(supportToken()), res);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, code: 'IMPERSONATION_ACTIVE' }));
    expect(refreshAccessToken).not.toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
    expect(res.clearCookie).not.toHaveBeenCalled();
  });

  it('jeton support expiré : la session est close EXPIRED puis un nouveau jeton est émis', async () => {
    const expired = supportToken('-10s');
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    mockPrisma.refreshToken.findFirst.mockResolvedValue({ userId: ADMIN.id });
    usersLookup();
    refreshAccessToken.mockResolvedValue(rotated());
    const res = reply();
    await call(refresh, refreshReq(expired), res);
    expect(mockPrisma.impersonationSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ endReason: 'EXPIRED' }) })
    );
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('jeton support expiré d’un autre initiateur : la session n’est pas close', async () => {
    mockPrisma.impersonationSession.findUnique.mockResolvedValue(openSession());
    mockPrisma.refreshToken.findFirst.mockResolvedValue({ userId: 'un-autre-admin' });
    refreshAccessToken.mockResolvedValue(rotated());
    const res = reply();
    await call(refresh, refreshReq(supportToken('-10s')), res);
    expect(mockPrisma.impersonationSession.updateMany).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('une panne du ménage ne fait pas échouer le rafraîchissement', async () => {
    mockPrisma.impersonationSession.findUnique.mockRejectedValue(new Error('db'));
    refreshAccessToken.mockResolvedValue(rotated());
    const res = reply();
    await call(refresh, refreshReq(supportToken('-10s')), res);
    expect(res.status).toHaveBeenCalledWith(200);
  });
});
