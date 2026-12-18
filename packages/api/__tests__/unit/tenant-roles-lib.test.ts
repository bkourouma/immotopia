/**
 * Profils d'utilisateurs créés par l'agence (lot 0) : `lib/rbac/tenant-roles.ts`.
 *
 * Aucune base : `utils/database` est remplacé par un client minimal. La brique
 * rejoue aussi en mémoire la règle de périmètre sur les lignes lues : un mock
 * qui renverrait un rôle hors périmètre (autre agence, réservé, plateforme)
 * doit donc quand même aboutir à un refus.
 */
const prismaMock: any = {
  role: { findMany: jest.fn(), findFirst: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));

import * as fs from 'fs';
import * as path from 'path';
import { RoleScope } from '@prisma/client';
import { PermissionKeys } from '../../src/types/rbac-types';
import {
  CUSTOM_ROLE_KEY_PREFIX,
  MAX_CUSTOM_ROLES_PER_TENANT,
  NON_ASSIGNABLE_PERMISSION_KEYS,
  SYSTEM_ROLE_WHERE,
  findAssignableRolesOrThrow,
  generateCustomRoleKey,
  getAssignablePermissionKeys,
  isCustomRoleKey,
  tenantRoleScopeWhere
} from '../../src/lib/rbac/tenant-roles';
import { AppError, NotFoundError } from '../../src/middleware/error-middleware';

function roleRow(
  id: string,
  over: Partial<{ key: string; name: string; scope: RoleScope; tenantId: string | null; perms: string[] }> = {}
) {
  return {
    id,
    key: over.key ?? `KEY_${id}`,
    name: over.name ?? `Nom ${id}`,
    scope: over.scope ?? RoleScope.TENANT,
    tenantId: over.tenantId === undefined ? null : over.tenantId,
    permissions: (over.perms ?? []).map(key => ({ permission: { key } }))
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('constantes et clés des profils personnalisés', () => {
  it('expose le préfixe, le plafond et les permissions jamais attribuables', () => {
    expect(CUSTOM_ROLE_KEY_PREFIX).toBe('TENANT_CUSTOM_');
    expect(MAX_CUSTOM_ROLES_PER_TENANT).toBe(50);
    expect([...NON_ASSIGNABLE_PERMISSION_KEYS].sort()).toEqual([
      'PATRIMOINE_PERSONAL_EDIT',
      'PATRIMOINE_PERSONAL_VIEW',
      'TENANT_ROLES_MANAGE',
      'USERS_CREATE',
      'USERS_DISABLE',
      'USERS_EDIT'
    ]);
    expect(Object.isFrozen(NON_ASSIGNABLE_PERMISSION_KEYS)).toBe(true);
    expect(SYSTEM_ROLE_WHERE).toEqual({ tenantId: null });
    expect(Object.isFrozen(SYSTEM_ROLE_WHERE)).toBe(true);
  });

  it('génère TENANT_CUSTOM_ + 32 hexadécimaux majuscules, différents à chaque appel', () => {
    const a = generateCustomRoleKey();
    const b = generateCustomRoleKey();
    expect(a).toMatch(/^TENANT_CUSTOM_[0-9A-F]{32}$/);
    expect(b).toMatch(/^TENANT_CUSTOM_[0-9A-F]{32}$/);
    expect(a).not.toBe(b);
    expect(isCustomRoleKey(a)).toBe(true);
  });

  it.each([
    ['TENANT_ADMIN', false],
    ['TENANT_STOREKEEPER', false],
    ['PLATFORM_SUPER_ADMIN', false],
    ['TENANT_CUSTOM_', true],
    ['TENANT_CUSTOM_ABC', true],
    ['tenant_custom_abc', false],
    ['', false]
  ])('isCustomRoleKey(%p) = %p', (key, expected) => {
    expect(isCustomRoleKey(key)).toBe(expected);
  });

  it('isCustomRoleKey refuse une valeur qui n’est pas une chaîne', () => {
    expect(isCustomRoleKey(undefined)).toBe(false);
    expect(isCustomRoleKey(null)).toBe(false);
    expect(isCustomRoleKey(42)).toBe(false);
  });
});

describe('tenantRoleScopeWhere', () => {
  it("profil standard d'agence OU profil personnalisé de CETTE agence, hors rôles réservés", () => {
    expect(tenantRoleScopeWhere('t1')).toEqual({
      scope: RoleScope.TENANT,
      key: { notIn: ['PERSONAL_SPACE_OWNER'] },
      OR: [{ tenantId: null }, { tenantId: 't1' }]
    });
  });

  it.each([[''], ['   '], [undefined], [null]])('lève sur un tenantId vide ou absent (%p)', tenantId => {
    expect(() => tenantRoleScopeWhere(tenantId as unknown as string)).toThrow(AppError);
    try {
      tenantRoleScopeWhere(tenantId as unknown as string);
    } catch (error) {
      expect((error as AppError).statusCode).toBe(500);
    }
  });
});

describe('getAssignablePermissionKeys', () => {
  it('reprend les permissions du profil standard TENANT_ADMIN, sans clés interdites ni PLATFORM_*, triées', async () => {
    prismaMock.role.findFirst.mockResolvedValue(
      roleRow('admin', {
        key: 'TENANT_ADMIN',
        perms: [
          'USERS_VIEW',
          'CRM_CONTACTS_VIEW',
          'TENANT_ROLES_MANAGE',
          'PATRIMOINE_PERSONAL_VIEW',
          'PATRIMOINE_PERSONAL_EDIT',
          'PLATFORM_TENANTS_VIEW',
          'BILLING_VIEW',
          'USERS_VIEW'
        ]
      })
    );

    await expect(getAssignablePermissionKeys()).resolves.toEqual(['BILLING_VIEW', 'CRM_CONTACTS_VIEW', 'USERS_VIEW']);
    expect(prismaMock.role.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { key: 'TENANT_ADMIN', tenantId: null } })
    );
  });

  it('catalogue vide si le profil standard TENANT_ADMIN est absent', async () => {
    prismaMock.role.findFirst.mockResolvedValue(null);
    await expect(getAssignablePermissionKeys()).resolves.toEqual([]);
  });

  it('utilise le client fourni (transaction) plutôt que le client global', async () => {
    const tx = { role: { findFirst: jest.fn().mockResolvedValue(roleRow('admin', { perms: ['USERS_VIEW'] })) } };
    await expect(getAssignablePermissionKeys(tx as any)).resolves.toEqual(['USERS_VIEW']);
    expect(tx.role.findFirst).toHaveBeenCalledTimes(1);
    expect(prismaMock.role.findFirst).not.toHaveBeenCalled();
  });

  it("H7 : n'inclut jamais la gestion des collaborateurs, des profils, le patrimoine personnel ni PLATFORM_*, mais garde USERS_VIEW", async () => {
    prismaMock.role.findFirst.mockResolvedValue(
      roleRow('admin', {
        perms: [
          'USERS_VIEW',
          'USERS_CREATE',
          'USERS_EDIT',
          'USERS_DISABLE',
          'TENANT_ROLES_MANAGE',
          'PATRIMOINE_PERSONAL_VIEW',
          'PATRIMOINE_PERSONAL_EDIT',
          'PLATFORM_TENANTS_VIEW'
        ]
      })
    );
    await expect(getAssignablePermissionKeys()).resolves.toEqual(['USERS_VIEW']);
  });
});

describe('findAssignableRolesOrThrow', () => {
  it("charge un profil standard et un profil personnalisé de l'agence, dans l'ordre demandé", async () => {
    prismaMock.role.findMany.mockResolvedValue([
      roleRow('custom', {
        key: 'TENANT_CUSTOM_AAA',
        name: 'Stagiaire',
        tenantId: 't1',
        perms: ['USERS_VIEW', 'CRM_DEALS_VIEW']
      }),
      roleRow('agent', { key: 'TENANT_AGENT', name: 'Tenant Agent', perms: ['PROPERTIES_VIEW'] })
    ]);

    await expect(findAssignableRolesOrThrow(['agent', 'custom', 'agent'], 't1')).resolves.toEqual([
      { id: 'agent', key: 'TENANT_AGENT', name: 'Tenant Agent', tenantId: null, permissionKeys: ['PROPERTIES_VIEW'] },
      {
        id: 'custom',
        key: 'TENANT_CUSTOM_AAA',
        name: 'Stagiaire',
        tenantId: 't1',
        permissionKeys: ['CRM_DEALS_VIEW', 'USERS_VIEW']
      }
    ]);

    const args = prismaMock.role.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ AND: [{ id: { in: ['agent', 'custom'] } }, tenantRoleScopeWhere('t1')] });
  });

  it('liste vide : aucun accès à la base', async () => {
    await expect(findAssignableRolesOrThrow([], 't1')).resolves.toEqual([]);
    expect(prismaMock.role.findMany).not.toHaveBeenCalled();
  });

  it('id inexistant : NotFoundError « Profil introuvable. »', async () => {
    prismaMock.role.findMany.mockResolvedValue([roleRow('agent', { key: 'TENANT_AGENT' })]);
    const promise = findAssignableRolesOrThrow(['agent', 'inconnu'], 't1');
    await expect(promise).rejects.toBeInstanceOf(NotFoundError);
    await expect(promise).rejects.toMatchObject({ statusCode: 404, message: 'Profil introuvable.' });
  });

  it("profil personnalisé d'une AUTRE agence : la même NotFoundError qu'un id inexistant", async () => {
    prismaMock.role.findMany.mockResolvedValue([roleRow('autre', { key: 'TENANT_CUSTOM_BBB', tenantId: 't2' })]);
    await expect(findAssignableRolesOrThrow(['autre'], 't1')).rejects.toMatchObject({
      name: 'NotFoundError',
      statusCode: 404,
      message: 'Profil introuvable.'
    });
  });

  it('rôle réservé (PERSONAL_SPACE_OWNER) : NotFoundError', async () => {
    prismaMock.role.findMany.mockResolvedValue([roleRow('owner', { key: 'PERSONAL_SPACE_OWNER' })]);
    await expect(findAssignableRolesOrThrow(['owner'], 't1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rôle de scope PLATFORM : NotFoundError', async () => {
    prismaMock.role.findMany.mockResolvedValue([
      roleRow('sa', { key: 'PLATFORM_SUPER_ADMIN', scope: RoleScope.PLATFORM })
    ]);
    await expect(findAssignableRolesOrThrow(['sa'], 't1')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('id vide dans la liste : NotFoundError sans lecture', async () => {
    await expect(findAssignableRolesOrThrow(['agent', ''], 't1')).rejects.toBeInstanceOf(NotFoundError);
    expect(prismaMock.role.findMany).not.toHaveBeenCalled();
  });

  it.each([[''], ['  '], [undefined]])('tenantId vide ou absent (%p) : refus, aucune lecture', async tenantId => {
    await expect(findAssignableRolesOrThrow(['agent'], tenantId as unknown as string)).rejects.toBeInstanceOf(AppError);
    await expect(findAssignableRolesOrThrow(['agent'], tenantId as unknown as string)).rejects.not.toBeInstanceOf(
      NotFoundError
    );
    expect(prismaMock.role.findMany).not.toHaveBeenCalled();
  });

  it('utilise le client de transaction fourni', async () => {
    const tx = { role: { findMany: jest.fn().mockResolvedValue([roleRow('agent', { key: 'TENANT_AGENT' })]) } };
    await expect(findAssignableRolesOrThrow(['agent'], 't1', tx as any)).resolves.toHaveLength(1);
    expect(tx.role.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.role.findMany).not.toHaveBeenCalled();
  });
});

describe('permission TENANT_ROLES_MANAGE : migration et seed disent la même chose', () => {
  const migration = fs.readFileSync(
    path.resolve(__dirname, '../../prisma/migrations/20261212090000_tenant_custom_roles/migration.sql'),
    'utf8'
  );

  it('est une permission connue du code', () => {
    expect(PermissionKeys.TENANT_ROLES_MANAGE).toBe('TENANT_ROLES_MANAGE');
  });

  it('la migration ajoute roles.tenant_id (nullable), son index et la clé étrangère en cascade, sans rien casser', () => {
    expect(migration).toMatch(/ALTER TABLE "roles" ADD COLUMN IF NOT EXISTS "tenant_id" TEXT;/);
    expect(migration).toMatch(/CREATE INDEX IF NOT EXISTS "roles_tenant_id_idx" ON "roles"\("tenant_id"\)/);
    expect(migration).toMatch(
      /"roles_tenant_id_fkey"\s+FOREIGN KEY \("tenant_id"\) REFERENCES "tenants"\("id"\) ON DELETE CASCADE/
    );
    expect(migration).not.toMatch(/DROP |NOT NULL|UPDATE "roles"|DELETE FROM/);
  });

  it('la migration accorde la permission à TENANT_ADMIN et PLATFORM_SUPER_ADMIN seulement, de façon idempotente', () => {
    const roles = /r\."key" IN \(([^)]*)\)/
      .exec(migration)?.[1]
      .match(/'([A-Z_]+)'/g)
      ?.map(k => k.replace(/'/g, ''));
    expect((roles ?? []).sort()).toEqual(['PLATFORM_SUPER_ADMIN', 'TENANT_ADMIN']);
    expect(migration).toMatch(/'TENANT_ROLES_MANAGE'/);
    expect(migration).toMatch(/ON CONFLICT \("key"\) DO NOTHING/);
    expect(migration).toMatch(/ON CONFLICT \("role_id", "permission_id"\) DO NOTHING/);
  });

  it('rbac-seed la crée avant d’attribuer les droits TENANT_* à l’administrateur (et tout au super-admin)', () => {
    const seed = fs.readFileSync(path.resolve(__dirname, '../../prisma/seeds/rbac-seed.ts'), 'utf8');
    const created = seed.indexOf("key: 'TENANT_ROLES_MANAGE'");
    const assigned = seed.indexOf("startsWith: 'TENANT_'");
    expect(created).toBeGreaterThan(-1);
    expect(assigned).toBeGreaterThan(created);
  });
});
