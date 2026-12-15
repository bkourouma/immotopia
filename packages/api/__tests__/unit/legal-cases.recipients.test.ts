/**
 * Spec 053 : `lib/lease-endings/recipients.ts`, membres actifs de l'agence titulaires d'un droit.
 * Dépendances simulées, aucune base.
 */
const prismaMock = {
  user: { findMany: jest.fn() },
  role: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() }
};
const hasPermission = jest.fn();
const loggerWarn = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a)
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), debug: jest.fn(), error: jest.fn(), warn: (...a: unknown[]) => loggerWarn(...a) }
}));

import { createRecipientCache, resolveManagersWithPermission } from '../../src/lib/lease-endings/recipients';

const TENANT = 'tenant-1';
const PERM = 'RENTAL_LITIGATION_VIEW';
const user = (id: string) => ({ id, email: `${id}@agence.test`, fullName: id, preferredLanguage: 'fr' });

type Where = { id?: string | { in: string[] }; memberships?: { some: { tenantId: string; status: string } } };

/** Annuaire : creator, admin-1, admin-2, member-3 ; le « where » décide de ce qui est renvoyé. */
function setupDirectory(opts: { creatorActive?: boolean } = {}) {
  const { creatorActive = true } = opts;
  prismaMock.role.findUnique.mockResolvedValue({ id: 'role-admin' });
  prismaMock.userRole.findMany.mockResolvedValue([{ userId: 'admin-1' }, { userId: 'admin-2' }, { userId: 'admin-1' }]);
  prismaMock.user.findMany.mockImplementation(async ({ where }: { where: Where }) => {
    if (typeof where.id === 'string') return where.id === 'creator' && creatorActive ? [user('creator')] : [];
    if (where.id && 'in' in where.id) return where.id.in.map(user);
    return [user('creator'), user('admin-1'), user('member-3')];
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  hasPermission.mockResolvedValue(true);
});

describe('resolveManagersWithPermission', () => {
  it('le créateur seul quand il est actif, membre et titulaire du droit', async () => {
    setupDirectory();
    const result = await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator'
    });
    expect(result.map(r => r.id)).toEqual(['creator']);
    expect(result[0]).toEqual({
      id: 'creator',
      email: 'creator@agence.test',
      fullName: 'creator',
      preferredLanguage: 'fr'
    });
    expect(prismaMock.role.findUnique).not.toHaveBeenCalled();
    expect(hasPermission).toHaveBeenCalledWith('creator', PERM, TENANT);
  });

  it("créateur inactif ou non membre : les administrateurs (dédoublonnés), dans l'ordre", async () => {
    setupDirectory({ creatorActive: false });
    const result = await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator'
    });
    expect(result.map(r => r.id)).toEqual(['admin-1', 'admin-2']);
    expect(prismaMock.role.findUnique).toHaveBeenCalledWith({ where: { key: 'TENANT_ADMIN' }, select: { id: true } });
    expect(prismaMock.userRole.findMany.mock.calls[0][0].where).toEqual({ tenantId: TENANT, roleId: 'role-admin' });
  });

  it("sans gestionnaire désigné : les administrateurs ; sans rôle d'administrateur : personne", async () => {
    setupDirectory();
    expect((await resolveManagersWithPermission({ tenantId: TENANT, permission: PERM })).map(r => r.id)).toEqual([
      'admin-1',
      'admin-2'
    ]);
    prismaMock.role.findUnique.mockResolvedValue(null);
    expect(await resolveManagersWithPermission({ tenantId: TENANT, permission: PERM })).toEqual([]);
  });

  it('un candidat sans le droit est écarté', async () => {
    setupDirectory({ creatorActive: false });
    hasPermission.mockImplementation(async (id: string) => id === 'admin-2');
    const result = await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator'
    });
    expect(result.map(r => r.id)).toEqual(['admin-2']);
  });

  it('inactif ou non membre : écarté par les where envoyés (isActive, membre ACTIF de CETTE agence)', async () => {
    setupDirectory({ creatorActive: false });
    hasPermission.mockResolvedValue(false);
    await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator',
      allowAnyMemberFallback: true
    });
    const wheres = prismaMock.user.findMany.mock.calls.map(c => c[0].where as Where & { isActive: boolean });
    expect(wheres).toHaveLength(3);
    for (const where of wheres) {
      expect(where.isActive).toBe(true);
      expect(where.memberships).toEqual({ some: { tenantId: TENANT, status: 'ACTIVE' } });
    }
    expect(wheres[0]!.id).toBe('creator');
    expect(wheres[1]!.id).toEqual({ in: ['admin-1', 'admin-2'] });
    expect(wheres[2]!.id).toBeUndefined();
    expect(prismaMock.userRole.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
  });

  it("jamais l'objet User complet : select minimal, aucun include", async () => {
    setupDirectory({ creatorActive: false });
    await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator',
      allowAnyMemberFallback: true
    });
    for (const [arg] of prismaMock.user.findMany.mock.calls) {
      expect(arg.include).toBeUndefined();
      expect(arg.select).toEqual({ id: true, email: true, fullName: true, preferredLanguage: true });
    }
    expect(JSON.stringify(prismaMock.user.findMany.mock.calls)).not.toContain('"include"');
  });

  it("repli sur les autres membres actifs titulaires du droit, hors candidats déjà essayés (si l'option est active)", async () => {
    setupDirectory();
    hasPermission.mockImplementation(async (id: string) => id === 'member-3');
    const without = await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator'
    });
    expect(without).toEqual([]);

    hasPermission.mockClear();
    const result = await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator',
      allowAnyMemberFallback: true
    });
    expect(result.map(r => r.id)).toEqual(['member-3']);
    // Le créateur, déjà essayé, n'est pas réinterrogé.
    expect(hasPermission.mock.calls.filter(c => c[0] === 'creator')).toHaveLength(1);
  });

  it("aucun destinataire : liste vide et journal d'avertissement si demandé", async () => {
    setupDirectory();
    hasPermission.mockResolvedValue(false);
    expect(
      await resolveManagersWithPermission({
        tenantId: TENANT,
        permission: PERM,
        preferredUserId: 'creator',
        allowAnyMemberFallback: true,
        warnWhenEmpty: 'personne'
      })
    ).toEqual([]);
    expect(loggerWarn).toHaveBeenCalledWith('personne', { tenantId: TENANT, permission: PERM });
  });

  it("option administrateurs : un créateur sans le droit laisse la place aux administrateurs qui l'ont", async () => {
    setupDirectory();
    hasPermission.mockImplementation(async (id: string) => id === 'admin-2');
    const result = await resolveManagersWithPermission({
      tenantId: TENANT,
      permission: PERM,
      preferredUserId: 'creator',
      adminsWhenPreferredLacksPermission: true
    });
    expect(result.map(r => r.id)).toEqual(['admin-2']);
    // Sans l'option, le créateur sans droit ne mène à aucun administrateur.
    prismaMock.role.findUnique.mockClear();
    expect(
      await resolveManagersWithPermission({ tenantId: TENANT, permission: PERM, preferredUserId: 'creator' })
    ).toEqual([]);
    expect(prismaMock.role.findUnique).not.toHaveBeenCalled();
  });

  it('cache : une seule lecture des administrateurs, du créateur et du droit par utilisateur', async () => {
    setupDirectory({ creatorActive: false });
    const cache = createRecipientCache();
    const input = { tenantId: TENANT, permission: PERM, preferredUserId: 'creator', cache };
    await resolveManagersWithPermission(input);
    const reads = prismaMock.user.findMany.mock.calls.length;
    const checks = hasPermission.mock.calls.length;
    await resolveManagersWithPermission(input);
    await resolveManagersWithPermission({ ...input, preferredUserId: null });
    expect(prismaMock.user.findMany).toHaveBeenCalledTimes(reads);
    expect(prismaMock.role.findUnique).toHaveBeenCalledTimes(1);
    expect(prismaMock.userRole.findMany).toHaveBeenCalledTimes(1);
    expect(hasPermission).toHaveBeenCalledTimes(checks);
  });

  it('le cache distingue les droits', async () => {
    setupDirectory();
    const cache = createRecipientCache();
    await resolveManagersWithPermission({ tenantId: TENANT, permission: 'A', preferredUserId: 'creator', cache });
    await resolveManagersWithPermission({ tenantId: TENANT, permission: 'B', preferredUserId: 'creator', cache });
    expect(hasPermission).toHaveBeenCalledTimes(2);
  });
});
