/**
 * Profils personnalisés et membres : un id de profil d'une autre agence est
 * introuvable (404), la non-escalade s'applique aux profils personnalisés
 * (hors transaction ET sous verrou), `isCustom` est exposé sans fuite.
 */
const tx: any = {
  $executeRaw: jest.fn(),
  membership: { update: jest.fn(), count: jest.fn() },
  invitation: { updateMany: jest.fn() },
  user: { findUnique: jest.fn() },
  tenantClient: { count: jest.fn() },
  refreshToken: { updateMany: jest.fn() },
  role: { findMany: jest.fn() },
  userRole: { deleteMany: jest.fn(), createMany: jest.fn(), count: jest.fn() }
};
const prismaMock: any = {
  membership: { findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  role: { findMany: jest.fn() },
  userRole: { count: jest.fn() },
  user: { findUnique: jest.fn() },
  $transaction: jest.fn(async (cb: (client: unknown) => Promise<unknown>) => cb(tx))
};
const mockGetUserPermissions = jest.fn();
jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => {
  const actual = jest.requireActual('../../src/services/audit-service');
  return { ...actual, recordAuditEvent: jest.fn().mockResolvedValue(undefined) };
});
jest.mock('../../src/services/permission-service', () => ({
  invalidateAllUserPermissionCache: jest.fn(),
  getUserPermissions: (...args: unknown[]) => mockGetUserPermissions(...args)
}));
jest.mock('../../src/services/email-service', () => ({ emailService: {} }));

import { MembershipStatus } from '@prisma/client';
import { getMemberById, listMembers, updateMemberRoles } from '../../src/services/membership-service';

const T = 't1';
const row = (id: string, key: string, tenantId: string | null, permissions: string[] = []) => ({
  id,
  key,
  name: key,
  scope: 'TENANT',
  tenantId,
  permissions: permissions.map(k => ({ permission: { key: k } }))
});
const CUSTOM = row('r-custom', 'TENANT_CUSTOM_AAA', T, ['PROPERTIES_VIEW', 'USERS_EDIT']);
const FOREIGN = row('r-foreign', 'TENANT_CUSTOM_BBB', 'autre-agence', ['PROPERTIES_VIEW']);
const AGENT = row('r-agent', 'TENANT_AGENT', null);
const ADMIN = row('r-admin', 'TENANT_ADMIN', null);

/** Acteur 'actor' (admin, super-admin ou gestionnaire), cible 'target' non administrateur. */
function scene(kind: 'admin' | 'super' | 'manager') {
  const count = async ({ where }: any) => {
    if (typeof where.userId === 'object') return 1;
    return where.userId === 'actor' && kind === 'admin' ? 1 : 0;
  };
  prismaMock.userRole.count.mockImplementation(count);
  tx.userRole.count.mockImplementation(count);
  prismaMock.user.findUnique.mockResolvedValue({ globalRole: kind === 'super' ? 'SUPER_ADMIN' : 'USER' });
  prismaMock.membership.findUnique.mockResolvedValue({
    id: 'm1',
    status: MembershipStatus.ACTIVE,
    user: { id: 'target', globalRole: 'USER', userRoles: [] }
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  prismaMock.$transaction.mockImplementation(async (cb: (client: unknown) => Promise<unknown>) => cb(tx));
  tx.$executeRaw.mockResolvedValue(1);
  tx.userRole.count.mockResolvedValue(0);
  tx.tenantClient.count.mockResolvedValue(0);
  mockGetUserPermissions.mockResolvedValue([]);
});

function expectNoWrite() {
  expect(tx.userRole.deleteMany).not.toHaveBeenCalled();
  expect(tx.userRole.createMany).not.toHaveBeenCalled();
}

describe('updateMemberRoles : profils personnalisés', () => {
  it("(a) profil d'une autre agence passé par id : 404 Profil introuvable, aucune écriture", async () => {
    scene('admin');
    prismaMock.role.findMany.mockResolvedValue([FOREIGN]);
    await expect(updateMemberRoles('target', T, { roleIds: ['r-foreign'] }, 'actor')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Profil introuvable.'
    });
    expectNoWrite();
  });

  it('(a) la lecture est bornée à l’agence (filtre tenantId null ou agence)', async () => {
    scene('admin');
    prismaMock.role.findMany.mockResolvedValue([]);
    await expect(updateMemberRoles('target', T, { roleIds: ['r-foreign'] }, 'actor')).rejects.toMatchObject({
      statusCode: 404
    });
    const where = prismaMock.role.findMany.mock.calls[0][0].where;
    expect(JSON.stringify(where)).toContain(JSON.stringify({ OR: [{ tenantId: null }, { tenantId: T }] }).slice(1, -1));
  });

  it('(b) administrateur actif : profil de la bonne agence accepté', async () => {
    scene('admin');
    prismaMock.role.findMany.mockResolvedValue([CUSTOM]);
    tx.role.findMany.mockResolvedValue([CUSTOM]);
    await updateMemberRoles('target', T, { roleIds: ['r-custom'] }, 'actor');
    expect(tx.userRole.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'target', roleId: 'r-custom', tenantId: T }]
    });
  });

  it('(b) super-admin : accepté', async () => {
    scene('super');
    prismaMock.role.findMany.mockResolvedValue([CUSTOM]);
    tx.role.findMany.mockResolvedValue([CUSTOM]);
    await updateMemberRoles('target', T, { roleIds: ['r-custom'] }, 'actor');
    expect(tx.userRole.createMany).toHaveBeenCalledTimes(1);
  });

  it('(b) gestionnaire qui détient toutes les permissions du profil : accepté', async () => {
    scene('manager');
    mockGetUserPermissions.mockResolvedValue(['PROPERTIES_VIEW', 'USERS_EDIT', 'AUTRE']);
    prismaMock.role.findMany.mockResolvedValue([CUSTOM]);
    tx.role.findMany.mockResolvedValue([CUSTOM]);
    await updateMemberRoles('target', T, { roleIds: ['r-custom'] }, 'actor');
    expect(tx.userRole.createMany).toHaveBeenCalledTimes(1);
    expect(mockGetUserPermissions).toHaveBeenCalledWith('actor', T, { fresh: true });
  });

  it('(b) gestionnaire à qui il manque une permission : 403, aucune écriture', async () => {
    scene('manager');
    mockGetUserPermissions.mockResolvedValue(['PROPERTIES_VIEW']);
    prismaMock.role.findMany.mockResolvedValue([CUSTOM]);
    tx.role.findMany.mockResolvedValue([CUSTOM]);
    await expect(updateMemberRoles('target', T, { roleIds: ['r-custom'] }, 'actor')).rejects.toMatchObject({
      statusCode: 403,
      message: 'Vous ne pouvez pas attribuer un profil qui donne plus de droits que les vôtres.'
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expectNoWrite();
  });

  it('(c) profil standard attribué par un gestionnaire : non-escalade non déclenchée', async () => {
    scene('manager');
    prismaMock.role.findMany.mockResolvedValue([AGENT]);
    tx.role.findMany.mockResolvedValue([AGENT]);
    await updateMemberRoles('target', T, { roleIds: ['r-agent'] }, 'actor');
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
    expect(tx.userRole.createMany).toHaveBeenCalledTimes(1);
  });

  it('(c) TENANT_ADMIN par un gestionnaire : toujours refusé par la garde administrateur', async () => {
    scene('manager');
    prismaMock.role.findMany.mockResolvedValue([ADMIN]);
    await expect(updateMemberRoles('target', T, { roleIds: ['r-admin'] }, 'actor')).rejects.toMatchObject({
      statusCode: 403,
      message: expect.stringContaining("Seul un administrateur de l'agence")
    });
    expectNoWrite();
  });

  it('(e) profil disparu entre-temps (re-résolution sous verrou) : 404, aucune écriture', async () => {
    scene('admin');
    prismaMock.role.findMany.mockResolvedValue([CUSTOM]);
    tx.role.findMany.mockResolvedValue([]);
    await expect(updateMemberRoles('target', T, { roleIds: ['r-custom'] }, 'actor')).rejects.toMatchObject({
      statusCode: 404,
      message: 'Profil introuvable.'
    });
    expect(tx.role.findMany).toHaveBeenCalledTimes(1);
    expectNoWrite();
  });

  it('(e) acteur rétrogradé entre-temps (permissions relues sous verrou) : 403, aucune écriture', async () => {
    scene('manager');
    mockGetUserPermissions.mockResolvedValueOnce(['PROPERTIES_VIEW', 'USERS_EDIT']).mockResolvedValueOnce([]);
    prismaMock.role.findMany.mockResolvedValue([CUSTOM]);
    tx.role.findMany.mockResolvedValue([CUSTOM]);
    await expect(updateMemberRoles('target', T, { roleIds: ['r-custom'] }, 'actor')).rejects.toMatchObject({
      statusCode: 403
    });
    expect(mockGetUserPermissions).toHaveBeenCalledTimes(2);
    expectNoWrite();
  });

  it('écrit uniquement les ids validés, dédupliqués', async () => {
    scene('admin');
    prismaMock.role.findMany.mockResolvedValue([AGENT]);
    tx.role.findMany.mockResolvedValue([AGENT]);
    await updateMemberRoles('target', T, { roleIds: ['r-agent', 'r-agent'] }, 'actor');
    expect(tx.userRole.createMany).toHaveBeenCalledWith({
      data: [{ userId: 'target', roleId: 'r-agent', tenantId: T }]
    });
  });
});

describe('listMembers / getMemberById : isCustom', () => {
  const dbMember = () => ({
    id: 'm1',
    userId: 'target',
    tenantId: T,
    status: MembershipStatus.ACTIVE,
    user: {
      id: 'target',
      email: 'a@b.c',
      fullName: 'A B',
      avatarUrl: null,
      isActive: true,
      emailVerified: true,
      lastLoginAt: null,
      createdAt: new Date(0),
      passwordHash: 'secret',
      userRoles: [
        {
          roleId: 'r-custom',
          role: { id: 'r-custom', key: 'TENANT_CUSTOM_AAA', name: 'Compta', scope: 'TENANT', tenantId: T }
        },
        {
          roleId: 'r-agent',
          role: { id: 'r-agent', key: 'TENANT_AGENT', name: 'Agent', scope: 'TENANT', tenantId: null }
        }
      ]
    }
  });

  function expectRoles(roles: any[]) {
    expect(roles.map(r => [r.id, r.isCustom])).toEqual([
      ['r-custom', true],
      ['r-agent', false]
    ]);
    for (const r of roles) expect(r).not.toHaveProperty('tenantId');
  }

  it('(d) listMembers : isCustom, sans tenantId de rôle ni passwordHash', async () => {
    prismaMock.membership.findMany.mockResolvedValue([dbMember()]);
    prismaMock.membership.count.mockResolvedValue(1);
    const result = await listMembers({ tenantId: T });
    expectRoles(result.members[0].roles);
    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('secret');
    const select = prismaMock.membership.findMany.mock.calls[0][0].include.user.select;
    expect(select.userRoles.where).toEqual({ tenantId: T });
    expect(select.userRoles.include.role.select.tenantId).toBe(true);
  });

  it('(d) getMemberById : isCustom, sans tenantId de rôle ni passwordHash', async () => {
    prismaMock.membership.findUnique.mockResolvedValue(dbMember());
    const result: any = await getMemberById('target', T);
    expectRoles(result.roles);
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('listMembers : le filtre roleId reste borné à l’agence', async () => {
    prismaMock.membership.findMany.mockResolvedValue([]);
    prismaMock.membership.count.mockResolvedValue(0);
    await listMembers({ tenantId: T, roleId: 'r-foreign' });
    expect(prismaMock.membership.findMany.mock.calls[0][0].where).toMatchObject({
      tenantId: T,
      user: { userRoles: { some: { roleId: 'r-foreign', tenantId: T } } }
    });
  });
});
