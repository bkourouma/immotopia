/**
 * Profils d'utilisateurs créés par l'agence (lot 0, défense en profondeur) :
 * un profil personnalisé (`Role.tenantId` renseigné) ne donne de permissions
 * que dans SON agence. Une ligne user_roles qui le rattache à une autre agence,
 * ou au contexte plateforme, n'en donne aucune. Les profils standards
 * (`tenantId` null) ne changent pas.
 */
const prismaMock: any = {
  user: { findUnique: jest.fn() },
  permission: { findMany: jest.fn() },
  membership: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));

import { MembershipStatus } from '@prisma/client';
import { clearPermissionCache, getUserPermissions } from '../../src/services/permission-service';

function userRole(key: string, scope: 'TENANT' | 'PLATFORM', tenantId: string | null, permissions: string[]) {
  return {
    role: { key, scope, tenantId, permissions: permissions.map(p => ({ permission: { key: p } })) }
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  clearPermissionCache();
  prismaMock.user.findUnique.mockResolvedValue({ globalRole: 'USER' });
  prismaMock.membership.findUnique.mockResolvedValue({ status: MembershipStatus.ACTIVE });
});

describe("getUserPermissions : périmètre d'un profil personnalisé", () => {
  it("profil personnalisé de l'agence du contexte : ses permissions s'ajoutent à celles des profils standards", async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('TENANT_AGENT', 'TENANT', null, ['PROPERTIES_VIEW']),
      userRole('TENANT_CUSTOM_AAA', 'TENANT', 't1', ['USERS_VIEW', 'PROPERTIES_VIEW'])
    ]);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual(['PROPERTIES_VIEW', 'USERS_VIEW']);
  });

  it("profil personnalisé d'une AUTRE agence rattaché au contexte : aucune permission de ce profil", async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('TENANT_AGENT', 'TENANT', null, ['PROPERTIES_VIEW']),
      userRole('TENANT_CUSTOM_BBB', 'TENANT', 't2', ['USERS_DISABLE', 'FINANCE_DOCUMENTS_VALIDATE'])
    ]);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual(['PROPERTIES_VIEW']);
  });

  it('seul un profil personnalisé étranger : aucune permission', async () => {
    prismaMock.userRole.findMany.mockResolvedValue([userRole('TENANT_CUSTOM_BBB', 'TENANT', 't2', ['USERS_EDIT'])]);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual([]);
  });

  it('contexte plateforme : un profil personnalisé ne donne rien, même mal rangé en scope PLATFORM', async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('PLATFORM_X', 'PLATFORM', null, ['PLATFORM_TENANTS_VIEW']),
      userRole('TENANT_CUSTOM_CCC', 'PLATFORM', 't1', ['PLATFORM_TENANTS_EDIT'])
    ]);
    await expect(getUserPermissions('u1')).resolves.toEqual(['PLATFORM_TENANTS_VIEW']);
  });

  it('profils standards seuls (tenantId null) : calcul inchangé', async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('TENANT_ADMIN', 'TENANT', null, ['USERS_EDIT', 'TENANT_ROLES_MANAGE'])
    ]);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual(['USERS_EDIT', 'TENANT_ROLES_MANAGE']);
    expect(prismaMock.userRole.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'u1', tenantId: 't1' } })
    );
  });
});

describe('getUserPermissions : droits non attribuables ignorés pour un profil personnalisé (H7)', () => {
  it('profil personnalisé portant TENANT_ROLES_MANAGE, USERS_EDIT ou PLATFORM_* en base : ignorés, les autres gardés', async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('TENANT_CUSTOM_AAA', 'TENANT', 't1', [
        'USERS_VIEW',
        'TENANT_ROLES_MANAGE',
        'USERS_EDIT',
        'USERS_CREATE',
        'USERS_DISABLE',
        'PLATFORM_TENANTS_VIEW',
        'PROPERTIES_VIEW'
      ])
    ]);
    await expect(getUserPermissions('u1', 't1', { fresh: true })).resolves.toEqual(['USERS_VIEW', 'PROPERTIES_VIEW']);
  });

  it('le filtrage est appliqué à la source : le cache ne contient que les droits filtrés', async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('TENANT_CUSTOM_AAA', 'TENANT', 't1', ['USERS_VIEW', 'USERS_EDIT'])
    ]);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual(['USERS_VIEW']);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual(['USERS_VIEW']);
    expect(prismaMock.userRole.findMany).toHaveBeenCalledTimes(1);
  });

  it('profil standard (tenantId null) portant USERS_EDIT : inchangé', async () => {
    prismaMock.userRole.findMany.mockResolvedValue([
      userRole('TENANT_MANAGER', 'TENANT', null, ['USERS_EDIT', 'USERS_CREATE', 'USERS_DISABLE'])
    ]);
    await expect(getUserPermissions('u1', 't1')).resolves.toEqual(['USERS_EDIT', 'USERS_CREATE', 'USERS_DISABLE']);
  });
});
