import { MembershipStatus } from '@prisma/client';
import { prisma } from '../utils/database';
import { NON_ASSIGNABLE_PERMISSION_KEYS } from '../lib/rbac/tenant-roles';

// In-memory permission cache
const permissionCache = new Map<
  string,
  {
    permissions: string[];
    expiresAt: Date;
  }
>();

// Cache TTL: 5 minutes (balance between performance and freshness)
const CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Get user permissions (cached)
 * @param userId - User ID
 * @param tenantId - Optional tenant ID (required for tenant-scoped permissions)
 * @returns Array of permission keys
 */
export async function getUserPermissions(
  userId: string,
  tenantId?: string,
  options: { fresh?: boolean } = {}
): Promise<string[]> {
  const cacheKey = `${userId}:${tenantId || 'platform'}`;
  const cached = permissionCache.get(cacheKey);

  // Check if cache is valid
  if (!options.fresh && cached && cached.expiresAt > new Date()) {
    return cached.permissions;
  }

  // Fetch from database
  const permissions = await fetchPermissionsFromDB(userId, tenantId);

  // Cache with TTL
  permissionCache.set(cacheKey, {
    permissions,
    expiresAt: new Date(Date.now() + CACHE_TTL_MS)
  });

  return permissions;
}

/**
 * Fetch permissions from database
 * @param userId - User ID
 * @param tenantId - Optional tenant ID
 * @returns Array of permission keys
 */
async function fetchPermissionsFromDB(userId: string, tenantId?: string): Promise<string[]> {
  // Check if user is SUPER_ADMIN - grant all permissions
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { globalRole: true }
  });

  if (user?.globalRole === 'SUPER_ADMIN') {
    // SUPER_ADMIN has all permissions - return all permission keys
    const allPermissions = await prisma.permission.findMany({
      select: { key: true }
    });
    return allPermissions.map(p => p.key);
  }

  // Rôles d'AGENCE : seulement pour un membre ACTIF de cette agence. Un membre
  // désactivé (ou dont l'invitation est en attente) garde ses lignes
  // user_roles, mais n'en exerce plus aucune permission, même s'il reste
  // client de l'agence (le cache est invalidé à la désactivation).
  if (tenantId) {
    const membership = await prisma.membership.findUnique({
      where: { userId_tenantId: { userId, tenantId }, tenantId },
      select: { status: true }
    });
    if (membership?.status !== MembershipStatus.ACTIVE) {
      return [];
    }
  }

  // Get all user roles
  const userRoles = await prisma.userRole.findMany({
    where: {
      userId,
      ...(tenantId ? { tenantId } : { tenantId: null }) // Platform roles have null tenantId
    },
    include: {
      role: {
        include: {
          permissions: {
            include: {
              permission: true
            }
          }
        }
      }
    }
  });

  // Extract unique permissions from all roles
  const permissionSet = new Set<string>();

  for (const userRole of userRoles) {
    // Check role scope matches tenant context
    if (userRole.role.scope === 'PLATFORM' && tenantId) {
      // Platform roles don't apply in tenant context
      continue;
    }
    if (userRole.role.scope === 'TENANT' && !tenantId) {
      // Tenant roles require tenant context
      continue;
    }
    // Profil personnalisé (Role.tenantId renseigné) : il n'agit que dans SON
    // agence, jamais dans une autre ni en contexte plateforme, même si une
    // ligne user_roles le rattache ailleurs (défense en profondeur).
    if (userRole.role.tenantId && userRole.role.tenantId !== tenantId) {
      continue;
    }

    // Profil personnalisé : jamais de droit non attribuable ni de droit plateforme,
    // même posé après coup en base (défense en profondeur, appliquée à la source).
    const isCustomRole = Boolean(userRole.role.tenantId);

    // Add all permissions from this role
    for (const rolePermission of userRole.role.permissions) {
      const key = rolePermission.permission.key;
      if (isCustomRole && (NON_ASSIGNABLE_PERMISSION_KEYS.includes(key) || key.startsWith('PLATFORM_'))) {
        continue;
      }
      permissionSet.add(key);
    }
  }

  return Array.from(permissionSet);
}

/**
 * Check if user has a specific permission
 * @param userId - User ID
 * @param permissionKey - Permission key to check
 * @param tenantId - Optional tenant ID
 * @returns True if user has permission
 */
export async function hasPermission(userId: string, permissionKey: string, tenantId?: string): Promise<boolean> {
  const permissions = await getUserPermissions(userId, tenantId);
  return permissions.includes(permissionKey);
}

/**
 * Check if user has any of the specified permissions
 * @param userId - User ID
 * @param permissionKeys - Array of permission keys
 * @param tenantId - Optional tenant ID
 * @returns True if user has at least one permission
 */
export async function hasAnyPermission(userId: string, permissionKeys: string[], tenantId?: string): Promise<boolean> {
  const permissions = await getUserPermissions(userId, tenantId);
  return permissionKeys.some(key => permissions.includes(key));
}

/**
 * Check if user has all of the specified permissions
 * @param userId - User ID
 * @param permissionKeys - Array of permission keys
 * @param tenantId - Optional tenant ID
 * @returns True if user has all permissions
 */
export async function hasAllPermissions(userId: string, permissionKeys: string[], tenantId?: string): Promise<boolean> {
  const permissions = await getUserPermissions(userId, tenantId);
  return permissionKeys.every(key => permissions.includes(key));
}

/**
 * Invalidate permission cache for a user
 * @param userId - User ID
 * @param tenantId - Optional tenant ID
 */
export function invalidatePermissionCache(userId: string, tenantId?: string): void {
  const cacheKey = `${userId}:${tenantId || 'platform'}`;
  permissionCache.delete(cacheKey);
}

/**
 * Invalidate all permission caches for a user (all tenants)
 * @param userId - User ID
 */
export function invalidateAllUserPermissionCache(userId: string): void {
  const keysToDelete: string[] = [];
  for (const key of permissionCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    permissionCache.delete(key);
  }
}

/**
 * Clear entire permission cache (use with caution)
 */
export function clearPermissionCache(): void {
  permissionCache.clear();
}
