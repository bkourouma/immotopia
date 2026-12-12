import { randomUUID } from 'crypto';
import { Prisma, RoleScope } from '@prisma/client';
import { prisma, PrismaTransactionClient } from '../../utils/database';
import { AppError, ErrorCode, NotFoundError } from '../../middleware/error-middleware';
import { t } from '../../i18n';
import {
  RESERVED_ROLE_KEYS,
  PATRIMOINE_PERSONAL_EDIT,
  PATRIMOINE_PERSONAL_VIEW
} from '../patrimoine/personal-permissions';
import { TENANT_ADMIN_ROLE_KEY } from '../../services/tenant-admin-guard';

/**
 * Profils d'utilisateurs : périmètre des rôles qu'une agence voit et attribue.
 *
 * - Profil STANDARD : `roles.tenant_id` NULL, commun à toutes les agences
 *   (`TENANT_ADMIN`, `TENANT_MANAGER`…), jamais modifiable par une agence.
 * - Profil PERSONNALISÉ : `roles.tenant_id` = l'agence qui l'a créé, scope
 *   `TENANT`, clé générée par le serveur (`TENANT_CUSTOM_<32 hex>`). Visible et
 *   attribuable dans cette agence seulement.
 *
 * `Role` est exempté de la garde Prisma (`utils/prisma-tenant-guard-extension.ts`,
 * `EXEMPT_MODELS`) : c'est ICI que le périmètre d'agence est posé. Tout service
 * qui lit ou attribue un rôle pour le compte d'une agence passe par
 * `tenantRoleScopeWhere` ou `findAssignableRolesOrThrow`.
 */

/** Préfixe des clés de profils personnalisés. `TENANT_` : persona « collaborateur » côté menu. */
export const CUSTOM_ROLE_KEY_PREFIX = 'TENANT_CUSTOM_';

/** Plafond de profils personnalisés par agence (revérifié dans la transaction d'écriture). */
export const MAX_CUSTOM_ROLES_PER_TENANT = 50;

/**
 * Permissions qu'un profil personnalisé ne peut jamais porter : la gestion des
 * profils elle-même (pas d'auto-escalade), les données personnelles du
 * patrimoine (réservées au dirigeant et au propriétaire d'espace) et la gestion
 * des collaborateurs : inviter, modifier et désactiver des collaborateurs restent
 * aux profils standards Administrateur et Gestionnaire — hypothèse H7 du
 * 12/12/2026, à valider. `USERS_VIEW` reste attribuable.
 */
export const NON_ASSIGNABLE_PERMISSION_KEYS: readonly string[] = Object.freeze([
  'TENANT_ROLES_MANAGE',
  'USERS_CREATE',
  'USERS_EDIT',
  'USERS_DISABLE',
  PATRIMOINE_PERSONAL_VIEW,
  PATRIMOINE_PERSONAL_EDIT
]);

/** Filtre des profils standards (catalogue plateforme). */
export const SYSTEM_ROLE_WHERE: Readonly<{ tenantId: null }> = Object.freeze({ tenantId: null });

/** Client accepté : le client global ou celui d'une transaction. */
export type TenantRolesClient = Pick<PrismaTransactionClient, 'role'>;

/** Rôle chargé dans le périmètre d'une agence, prêt à être attribué. */
export interface AssignableRole {
  id: string;
  key: string;
  name: string;
  tenantId: string | null;
  /** Clés des permissions du rôle, triées. */
  permissionKeys: string[];
}

/** Nouvelle clé de profil personnalisé : `TENANT_CUSTOM_` + uuid sans tirets, en majuscules. */
export function generateCustomRoleKey(): string {
  return `${CUSTOM_ROLE_KEY_PREFIX}${randomUUID().replace(/-/g, '').toUpperCase()}`;
}

/**
 * Vrai pour toute clé qui commence par le préfixe des profils personnalisés.
 * Volontairement large (préfixe seul) : une clé de cette forme est toujours
 * traitée comme celle d'un profil d'agence, jamais comme un profil standard.
 */
export function isCustomRoleKey(key: unknown): boolean {
  return typeof key === 'string' && key.startsWith(CUSTOM_ROLE_KEY_PREFIX);
}

/** Erreur de programmation : un périmètre d'agence sans agence ne doit jamais s'exécuter. */
function assertTenantId(tenantId: unknown): asserts tenantId is string {
  if (typeof tenantId !== 'string' || tenantId.trim() === '') {
    throw new AppError(t('Erreur interne du serveur.'), 500, ErrorCode.INTERNAL);
  }
}

/**
 * Filtre Prisma « profil standard d'agence attribuable OU profil personnalisé
 * de CETTE agence » : scope `TENANT`, clé hors `RESERVED_ROLE_KEYS`, `tenantId`
 * null ou égal à l'agence. Lève si `tenantId` est absent ou vide.
 *
 * Le filtre occupe `scope`, `key` et `OR` : pour y ajouter une condition, le
 * composer avec `AND` (`{ AND: [tenantRoleScopeWhere(tenantId), { id }] }`)
 * plutôt que de l'étaler.
 */
export function tenantRoleScopeWhere(tenantId: string): Prisma.RoleWhereInput {
  assertTenantId(tenantId);
  return {
    scope: RoleScope.TENANT,
    key: { notIn: [...RESERVED_ROLE_KEYS] },
    OR: [{ tenantId: null }, { tenantId }]
  };
}

/** Même règle que `tenantRoleScopeWhere`, rejouée sur une ligne lue (défense en profondeur). */
function isInTenantScope(role: { scope: RoleScope; key: string; tenantId: string | null }, tenantId: string): boolean {
  return (
    role.scope === RoleScope.TENANT &&
    !RESERVED_ROLE_KEYS.includes(role.key) &&
    (role.tenantId === null || role.tenantId === tenantId)
  );
}

/**
 * Catalogue des permissions qu'une agence peut mettre dans un profil
 * personnalisé : celles du profil standard `TENANT_ADMIN`, moins
 * `NON_ASSIGNABLE_PERMISSION_KEYS` et toute clé `PLATFORM_*`. Triées.
 */
export async function getAssignablePermissionKeys(client: TenantRolesClient = prisma): Promise<string[]> {
  const admin = await client.role.findFirst({
    where: { key: TENANT_ADMIN_ROLE_KEY, ...SYSTEM_ROLE_WHERE },
    select: { permissions: { select: { permission: { select: { key: true } } } } }
  });
  const keys = new Set((admin?.permissions ?? []).map(rp => rp.permission.key));
  return [...keys].filter(key => !NON_ASSIGNABLE_PERMISSION_KEYS.includes(key) && !key.startsWith('PLATFORM_')).sort();
}

/**
 * Charge les rôles `roleIds` DANS le périmètre de l'agence `tenantId`
 * (`tenantRoleScopeWhere`). Un id inexistant, d'une autre agence, réservé ou
 * de scope plateforme lève la même `NotFoundError` (« Profil introuvable. ») :
 * l'existence d'un profil d'une autre agence n'est jamais révélée.
 * Les doublons sont ignorés ; l'ordre de `roleIds` est conservé.
 */
export async function findAssignableRolesOrThrow(
  roleIds: readonly string[],
  tenantId: string,
  client: TenantRolesClient = prisma
): Promise<AssignableRole[]> {
  const where = tenantRoleScopeWhere(tenantId);
  const ids = [...new Set(roleIds)];
  if (ids.length === 0) return [];
  if (ids.some(id => typeof id !== 'string' || id.trim() === '')) {
    throw new NotFoundError(t('Profil introuvable.'));
  }

  const rows = await client.role.findMany({
    where: { AND: [{ id: { in: ids } }, where] },
    select: {
      id: true,
      key: true,
      name: true,
      scope: true,
      tenantId: true,
      permissions: { select: { permission: { select: { key: true } } } }
    }
  });

  const byId = new Map(rows.filter(row => isInTenantScope(row, tenantId)).map(row => [row.id, row]));
  const ordered = ids.map(id => byId.get(id));
  if (ordered.some(row => row === undefined)) {
    throw new NotFoundError(t('Profil introuvable.'));
  }

  return (ordered as Array<(typeof rows)[number]>).map(row => {
    return {
      id: row.id,
      key: row.key,
      name: row.name,
      tenantId: row.tenantId,
      permissionKeys: [...new Set(row.permissions.map(rp => rp.permission.key))].sort()
    };
  });
}
