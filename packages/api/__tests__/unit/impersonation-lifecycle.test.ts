/**
 * Accès support : cycle de vie des sessions (A1-03) et comptes de plateforme (A1-V1).
 *
 * - A1-03 : ouvrir un accès ferme (REVOKED) et trace les accès encore ouverts du
 *   même initiateur ; l'ancien jeton est alors refusé ; les autres initiateurs
 *   ne sont pas touchés.
 * - A1-V1 : un compte `USER` porteur d'un rôle de portée PLATEFORME n'est jamais
 *   une cible, ni proposé, ni conservé s'il est promu pendant l'accès.
 */
type Row = Record<string, any>;

const sessions: Row[] = [];
const platformRoleRows: Row[] = [];
let sequence = 0;

const mockPrisma: any = {
  user: { findUnique: jest.fn(), findMany: jest.fn() },
  membership: { findFirst: jest.fn(), findMany: jest.fn() },
  tenantClient: { findFirst: jest.fn(), findMany: jest.fn() },
  tenant: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() },
  auditLog: { create: jest.fn() },
  impersonationSession: {
    create: jest.fn(async ({ data }: any) => {
      const row = { id: `sess-${++sequence}`, startedAt: new Date(), endedAt: null, endReason: null, ...data };
      sessions.push(row);
      return row;
    }),
    findUnique: jest.fn(async ({ where }: any) => sessions.find(s => s.id === where.id) ?? null),
    findMany: jest.fn(async ({ where }: any) =>
      sessions.filter(
        s =>
          (where.impersonatorUserId === undefined || s.impersonatorUserId === where.impersonatorUserId) &&
          (where.endedAt === null ? s.endedAt === null : true) &&
          (where.expiresAt?.lte ? s.expiresAt <= where.expiresAt.lte : true)
      )
    ),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const hit = sessions.filter(
        s =>
          (where.id?.in ? where.id.in.includes(s.id) : s.id === where.id) &&
          (where.endedAt === null ? !s.endedAt : true)
      );
      hit.forEach(s => Object.assign(s, data));
      return { count: hit.length };
    })
  },
  $transaction: jest.fn(),
  $executeRaw: jest.fn(async () => 1)
};
const logAuditEvent = jest.fn();
const recordAuditEvent = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: (...a: unknown[]) => logAuditEvent(...a),
  recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a)
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/syndics/coowner-portal', () => ({ readCoOwnerContactIds: () => [] }));

import { generateAccessToken, verifyToken } from '../../src/utils/jwt-utils';
import {
  checkImpersonationAccess,
  guardRefreshAgainstImpersonation,
  listImpersonationTargets,
  startImpersonation
} from '../../src/services/impersonation-service';

const ADMIN_A = { id: 'admin-a', email: 'a@immotopia.test' };
const ADMIN_B = { id: 'admin-b', email: 'b@immotopia.test' };
const TENANT_X = 'tenant-x';
const TENANT_Y = 'tenant-y';
const TARGET_1 = 'user-1';
const TARGET_2 = 'user-2';
const EMAILS: Record<string, string> = {
  [ADMIN_A.id]: ADMIN_A.email,
  [ADMIN_B.id]: ADMIN_B.email,
  [TARGET_1]: 'one@agence.test',
  [TARGET_2]: 'two@agence.test'
};

const userRow = (id: string, over: Row = {}) => ({
  id,
  email: EMAILS[id],
  fullName: null,
  globalRole: 'USER',
  isActive: true,
  ...over
});

function start(actor = ADMIN_A, targetUserId = TARGET_1, tenantId = TENANT_X) {
  return startImpersonation({
    actor: { userId: actor.id, email: actor.email },
    claims: { userId: actor.id, email: actor.email },
    targetUserId,
    tenantId,
    reason: 'Ticket 1234 : écran vide chez le client',
    meta: { ip: '10.0.0.1', userAgent: 'jest' }
  });
}

const claimsOf = (accessToken: string) => verifyToken(accessToken) as any;
const traces = (key: string) => recordAuditEvent.mock.calls.map(c => c[1]).filter(e => e.actionKey === key);
const denied = () => logAuditEvent.mock.calls.map(c => c[0]).filter(e => e.actionKey === 'IMPERSONATION_DENIED');

beforeEach(() => {
  jest.clearAllMocks();
  sessions.length = 0;
  platformRoleRows.length = 0;
  sequence = 0;
  mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  mockPrisma.$executeRaw.mockResolvedValue(1);
  mockPrisma.membership.findFirst.mockResolvedValue({ id: 'm1' });
  mockPrisma.tenantClient.findFirst.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => userRow(where.id));
  mockPrisma.user.findMany.mockImplementation(async ({ where }: any) =>
    where.id.in.map((id: string) => userRow(id, id.startsWith('admin') ? { globalRole: 'SUPER_ADMIN' } : {}))
  );
  // Rôles de plateforme : repris de `platformRoleRows` pour la requête filtrée par portée ;
  // la lecture des rôles d'agence de la liste ne renvoie rien.
  mockPrisma.userRole.findMany.mockImplementation(async ({ where }: any) =>
    where?.role?.scope === 'PLATFORM' ? platformRoleRows.filter(row => where.userId.in.includes(row.userId)) : []
  );
});

describe('A1-03 : un seul accès support ouvert par initiateur', () => {
  it('ferme la première session (REVOKED), la trace, et son jeton est refusé', async () => {
    const first = await start(ADMIN_A, TARGET_1);
    expect(await checkImpersonationAccess(claimsOf(first.accessToken))).toMatchObject({ ok: true });

    // Le premier démarrage a laissé son IMPERSONATION_STARTED dans le mock : on repart de zéro.
    recordAuditEvent.mockClear();
    const second = await start(ADMIN_A, TARGET_2);

    const firstRow = sessions.find(s => s.id === first.sessionId)!;
    expect(firstRow.endedAt).toBeInstanceOf(Date);
    expect(firstRow.endReason).toBe('REVOKED');
    const secondRow = sessions.find(s => s.id === second.sessionId)!;
    expect(secondRow.endedAt).toBeNull();

    // Trace de fermeture : journal de plateforme, même forme que `endImpersonationSession`.
    const ended = traces('IMPERSONATION_ENDED');
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({
      actorUserId: ADMIN_A.id,
      tenantId: null,
      scope: 'PLATFORM',
      visibility: 'PLATFORM_ONLY',
      entityType: 'ImpersonationSession',
      entityId: first.sessionId,
      payload: {
        targetUserId: TARGET_1,
        targetEmail: EMAILS[TARGET_1],
        tenantId: TENANT_X,
        sessionId: first.sessionId,
        endReason: 'REVOKED'
      }
    });
    expect(typeof ended[0].payload.durationSeconds).toBe('number');
    // La fermeture est écrite DANS la transaction (même client `tx`), avant l'ouverture.
    expect(recordAuditEvent.mock.calls.map(c => c[1].actionKey)).toEqual([
      'IMPERSONATION_ENDED',
      'IMPERSONATION_STARTED'
    ]);

    // Ancien jeton : refusé (donc 401 via authenticate) ; nouveau jeton : valable.
    expect(await checkImpersonationAccess(claimsOf(first.accessToken))).toEqual({ ok: false });
    expect(await checkImpersonationAccess(claimsOf(second.accessToken))).toMatchObject({ ok: true });
  });

  it("ne ferme pas les sessions d'un autre initiateur", async () => {
    const other = await start(ADMIN_B, TARGET_1, TENANT_Y);
    recordAuditEvent.mockClear();

    await start(ADMIN_A, TARGET_2);

    expect(sessions.find(s => s.id === other.sessionId)!.endedAt).toBeNull();
    expect(traces('IMPERSONATION_ENDED')).toHaveLength(0);
    expect(await checkImpersonationAccess(claimsOf(other.accessToken))).toMatchObject({ ok: true });
  });

  it("n'écrit aucune fermeture quand aucune session n'est ouverte", async () => {
    await start(ADMIN_A, TARGET_1);
    expect(traces('IMPERSONATION_ENDED')).toHaveLength(0);
  });
});

describe('R3 : démarrages simultanés du même initiateur', () => {
  it("prend le verrou consultatif de l'initiateur avant de lire ses sessions ouvertes", async () => {
    await start(ADMIN_A, TARGET_1);

    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
    const [strings, ...values] = mockPrisma.$executeRaw.mock.calls[0] as unknown as [string[], ...unknown[]];
    expect(strings.join('?')).toContain('pg_advisory_xact_lock');
    expect(values).toEqual([`impersonation:start:${ADMIN_A.id}`]);

    const lockOrder = mockPrisma.$executeRaw.mock.invocationCallOrder[0];
    const findMany = mockPrisma.impersonationSession.findMany;
    const openReads = findMany.mock.calls
      .map((call: any[], i: number) => ({ where: call[0].where, order: findMany.mock.invocationCallOrder[i] }))
      .filter((c: any) => c.where.impersonatorUserId === ADMIN_A.id);
    expect(openReads.length).toBeGreaterThan(0);
    for (const read of openReads) expect(lockOrder).toBeLessThan(read.order);
    expect(lockOrder).toBeLessThan(mockPrisma.impersonationSession.create.mock.invocationCallOrder[0]);
  });
});

describe("R4 : jeton sans revendication d'agence", () => {
  it('est refusé, ferme la session en REVOKED, et la garde de refresh ne bloque plus', async () => {
    const started = await start(ADMIN_A, TARGET_1);
    const legacyToken = generateAccessToken(
      {
        userId: TARGET_1,
        email: EMAILS[TARGET_1],
        globalRole: 'USER',
        impersonatorId: ADMIN_A.id,
        impersonationSessionId: started.sessionId,
        readOnly: true
      } as any,
      { expiresInSeconds: 600 }
    );
    const row = sessions.find(s => s.id === started.sessionId)!;
    expect(await guardRefreshAgainstImpersonation(legacyToken, 'refresh')).toBe('ACTIVE');

    expect(await checkImpersonationAccess(claimsOf(legacyToken))).toEqual({ ok: false });

    expect(row.endedAt).toBeInstanceOf(Date);
    expect(row.endReason).toBe('REVOKED');
    const ended = logAuditEvent.mock.calls.map(c => c[0]).filter(e => e.actionKey === 'IMPERSONATION_ENDED');
    expect(ended).toHaveLength(1);
    expect(ended[0].payload.endReason).toBe('REVOKED');
    expect(await guardRefreshAgainstImpersonation(legacyToken, 'refresh')).toBe('CLEAR');
  });
});

describe("A1-V1 : compte USER porteur d'un rôle de plateforme", () => {
  const platformRole = (userId: string) => ({ userId, role: { scope: 'PLATFORM' } });

  it('refuse la cible comme un SUPER_ADMIN : même code, même message', async () => {
    platformRoleRows.push(platformRole(TARGET_1));
    const viaRole = await start(ADMIN_A, TARGET_1).catch(e => e);
    const roleTrace = denied()[0];

    logAuditEvent.mockClear();
    mockPrisma.user.findUnique.mockResolvedValue(userRow(TARGET_1, { globalRole: 'SUPER_ADMIN' }));
    const viaGlobalRole = await start(ADMIN_A, TARGET_1).catch(e => e);

    expect(viaRole).toMatchObject({ statusCode: 403, message: viaGlobalRole.message });
    expect(roleTrace.payload.code).toBe('TARGET_PLATFORM_ACCOUNT');
    expect(denied()[0].payload.code).toBe('TARGET_PLATFORM_ACCOUNT');
    expect(mockPrisma.impersonationSession.create).not.toHaveBeenCalled();
  });

  it("autorise une cible dont les seuls rôles sont d'agence", async () => {
    // Ligne d'un rôle d'agence : ne doit jamais compter comme un rôle de plateforme.
    platformRoleRows.push({ userId: TARGET_1, role: { scope: 'TENANT' } });
    await expect(start(ADMIN_A, TARGET_1)).resolves.toMatchObject({ target: { id: TARGET_1 } });
  });

  it('listImpersonationTargets marque le compte non impersonnable', async () => {
    mockPrisma.tenant.findUnique.mockResolvedValue({ id: TENANT_X });
    mockPrisma.membership.findMany.mockResolvedValue([
      { status: 'ACTIVE', user: userRow(TARGET_1) },
      { status: 'ACTIVE', user: userRow(TARGET_2) }
    ]);
    mockPrisma.tenantClient.findMany.mockResolvedValue([]);
    platformRoleRows.push(platformRole(TARGET_1));

    const rows = await listImpersonationTargets(TENANT_X);
    const byId = Object.fromEntries(rows.map(r => [r.userId, r]));
    expect(byId[TARGET_1]).toMatchObject({
      canImpersonate: false,
      reason: 'Compte de la plateforme : accès support impossible.'
    });
    expect(byId[TARGET_2].canImpersonate).toBe(true);
  });

  it("révoque la session si la cible est promue sur la plateforme pendant l'accès", async () => {
    const started = await start(ADMIN_A, TARGET_1);
    expect(await checkImpersonationAccess(claimsOf(started.accessToken))).toMatchObject({ ok: true });

    platformRoleRows.push(platformRole(TARGET_1));

    expect(await checkImpersonationAccess(claimsOf(started.accessToken))).toEqual({ ok: false });
    const row = sessions.find(s => s.id === started.sessionId)!;
    expect(row.endReason).toBe('REVOKED');
  });
});
