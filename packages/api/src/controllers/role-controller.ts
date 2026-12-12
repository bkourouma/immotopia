import { RESERVED_ROLE_KEYS } from '../lib/patrimoine/personal-permissions';
import { Request, Response } from 'express';
import { prisma } from '../utils/database';
import { RoleScope } from '@prisma/client';
import { userHasTenantAccess } from '../utils/tenant-access';
import { z } from 'zod';
import { supportAccessTenantScope } from '../utils/support-access-scope';
import {
  asyncHandler,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../middleware/error-middleware';
import { typeErrors, visibleIssues } from '../lib/zod-compat';
import { SYSTEM_ROLE_WHERE, CUSTOM_ROLE_KEY_PREFIX, isCustomRoleKey } from '../lib/rbac/tenant-roles';

/**
 * List roles
 * GET /api/roles
 */
export async function listRolesHandler(req: Request, res: Response): Promise<void> {
  try {
    const rawScope = Array.isArray(req.query.scope) ? req.query.scope[0] : req.query.scope;
    const scope =
      typeof rawScope === 'string' && rawScope.trim().length > 0 ? rawScope.trim().toUpperCase() : undefined;

    if (scope && scope !== RoleScope.PLATFORM && scope !== RoleScope.TENANT) {
      res.status(400).json({
        success: false,
        message: `Scope invalide: ${scope}. Valeurs attendues: PLATFORM, TENANT.`
      });
      return;
    }

    // Catalogue plateforme : jamais un profil personnalisé d'une agence, super-admin compris.
    const where: any = { ...SYSTEM_ROLE_WHERE };
    if (scope) {
      where.scope = scope;
    }
    // Rôles réservés : visibles du seul super-admin.
    if (req.user?.globalRole !== 'SUPER_ADMIN') {
      where.key = { notIn: RESERVED_ROLE_KEYS };
    }

    let roles;
    try {
      roles = await prisma.role.findMany({
        where,
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          scope: true
        },
        orderBy: { name: 'asc' }
      });
    } catch (filteredQueryError) {
      // Fallback defensif: en cas d'erreur liée au filtre scope en base,
      // on renvoie les rôles et on filtre côté applicatif.
      const allRoles = await prisma.role.findMany({
        where: { ...SYSTEM_ROLE_WHERE },
        select: {
          id: true,
          key: true,
          name: true,
          description: true,
          scope: true,
          tenantId: true
        },
        orderBy: { name: 'asc' }
      });

      // Filtre applicatif défensif : jamais de profil personnalisé, même si la base le renvoyait.
      const isSuperAdmin = req.user?.globalRole === 'SUPER_ADMIN';
      roles = allRoles
        .filter(r => r.tenantId === null)
        .filter(r => isSuperAdmin || !RESERVED_ROLE_KEYS.includes(r.key))
        .filter(r => !scope || String(r.scope).toUpperCase() === scope)
        .map(({ tenantId: _tenantId, ...rest }) => rest);

      console.warn('[roles] filtered query failed, fallback applied:', filteredQueryError);
    }

    res.status(200).json({
      success: true,
      data: roles
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Get role with permissions
 * GET /api/roles/:id
 */
export async function getRoleHandler(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;

    // Profils standards seulement : un profil d'agence répond comme un rôle inexistant.
    const role = await prisma.role.findFirst({
      where: { id, ...SYSTEM_ROLE_WHERE },
      include: {
        permissions: {
          include: {
            permission: {
              select: {
                id: true,
                key: true,
                description: true
              }
            }
          }
        }
      }
    });

    if (!role) {
      res.status(404).json({
        success: false,
        message: 'Rôle non trouvé.'
      });
      return;
    }

    // Format response
    const formattedRole = {
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      scope: role.scope,
      permissions: role.permissions.map(rp => ({
        id: rp.permission.id,
        key: rp.permission.key,
        description: rp.permission.description
      }))
    };

    res.status(200).json({
      success: true,
      data: formattedRole
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * List all permissions
 * GET /api/roles/permissions
 */
export async function listPermissionsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const permissions = await prisma.permission.findMany({
      select: {
        id: true,
        key: true,
        description: true
      },
      orderBy: { key: 'asc' }
    });

    res.status(200).json({
      success: true,
      data: permissions
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Update role permissions
 * PATCH /api/roles/:id/permissions
 */
export async function updateRolePermissionsHandler(req: Request, res: Response): Promise<void> {
  try {
    const { id } = req.params;
    const { permissionIds } = req.body;

    if (!Array.isArray(permissionIds)) {
      res.status(400).json({
        success: false,
        message: 'permissionIds doit être un tableau.'
      });
      return;
    }

    // Verify role exists
    // Profils standards seulement : un profil d'agence répond comme un rôle inexistant.
    const role = await prisma.role.findFirst({
      where: { id, ...SYSTEM_ROLE_WHERE }
    });

    if (!role) {
      res.status(404).json({
        success: false,
        message: 'Rôle non trouvé.'
      });
      return;
    }

    // Verify all permissions exist
    const permissions = await prisma.permission.findMany({
      where: {
        id: {
          in: permissionIds
        }
      }
    });

    if (permissions.length !== permissionIds.length) {
      res.status(400).json({
        success: false,
        message: 'Une ou plusieurs permissions sont invalides.'
      });
      return;
    }

    // Update role permissions using transaction
    await prisma.$transaction(async tx => {
      // Delete existing role permissions
      await tx.rolePermission.deleteMany({
        where: { roleId: id }
      });

      // Create new role permissions
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId: string) => ({
            roleId: id,
            permissionId
          }))
        });
      }
    });

    // Invalidate permission cache for all users with this role
    const { invalidateAllUserPermissionCache } = await import('../services/permission-service');
    const usersWithRole = await prisma.userRole.findMany({
      where: { roleId: id },
      select: { userId: true }
    });

    for (const userRole of usersWithRole) {
      invalidateAllUserPermissionCache(userRole.userId);
    }

    // Return updated role with permissions
    const updatedRole = await prisma.role.findFirst({
      where: { id, ...SYSTEM_ROLE_WHERE },
      include: {
        permissions: {
          include: {
            permission: {
              select: {
                id: true,
                key: true,
                description: true
              }
            }
          }
        }
      }
    });

    const formattedRole = {
      id: updatedRole!.id,
      key: updatedRole!.key,
      name: updatedRole!.name,
      description: updatedRole!.description,
      scope: updatedRole!.scope,
      permissions: updatedRole!.permissions.map(rp => ({
        id: rp.permission.id,
        key: rp.permission.key,
        description: rp.permission.description
      }))
    };

    res.status(200).json({
      success: true,
      data: formattedRole,
      message: 'Permissions mises à jour avec succès.'
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Périmètre demandé en query (`?tenantId=`) : absent ou vide = plateforme.
 * Le contrôle de forme passe par zod ; l'existence de l'agence est vérifiée
 * par l'appelant, qui lève `NotFoundError` sinon.
 */
const menuAccessQuerySchema = z.object({
  tenantId: z.string().trim().min(1).max(100).optional()
});

function readScopeTenantId(req: Request): string | null {
  const raw = Array.isArray(req.query.tenantId) ? req.query.tenantId[0] : req.query.tenantId;
  const value = typeof raw === 'string' && raw.trim().length > 0 ? raw : undefined;
  const parsed = menuAccessQuerySchema.safeParse({ tenantId: value });
  if (!parsed.success) {
    throw new BadRequestError('tenantId invalide.');
  }
  return parsed.data.tenantId ?? null;
}

async function assertTenantExists(tenantId: string): Promise<void> {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) {
    throw new NotFoundError('Agence introuvable.');
  }
}

/**
 * Accès aux menus par rôle, pour une agence (ou pour la plateforme)
 * GET /api/roles/menu-access?tenantId=<id>
 *
 * Sans `tenantId` : lignes null (défauts des rôles d'agence et de portail,
 * plus rôles plateforme). Avec : surcharges de l'agence, qui doit exister.
 */
export const listMenuAccessHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = readScopeTenantId(req);
  if (tenantId) {
    await assertTenantExists(tenantId);
  }

  const { getMenuAccess } = await import('../services/role-menu-service');
  const all = await getMenuAccess(tenantId);

  // Jamais d'entrée d'un profil personnalisé d'une autre agence (ni, sans agence, d'aucun profil personnalisé).
  const customKeys = Object.keys(all).filter(isCustomRoleKey);
  let data = all;
  if (customKeys.length > 0) {
    const ownKeys = new Set<string>();
    if (tenantId) {
      const own = await prisma.role.findMany({
        where: { tenantId, key: { startsWith: CUSTOM_ROLE_KEY_PREFIX } },
        select: { key: true }
      });
      for (const r of own) ownKeys.add(r.key);
    }
    data = Object.fromEntries(Object.entries(all).filter(([key]) => !isCustomRoleKey(key) || ownKeys.has(key)));
  }
  res.status(200).json({ success: true, data });
});

/**
 * Menus coupés pour l'utilisateur courant
 * GET /api/roles/menu-access/me
 *
 * L'interface n'a pas besoin de connaître les rôles de la personne connectée
 * pour masquer une entrée : elle a besoin de savoir quelles entrées masquer.
 * On renvoie donc ces clés (`disabledMenuKeys`), les clés ouvertes
 * explicitement par l'agence (`enabledMenuKeys`) et les permissions effectives
 * dans l'agence (`permissionKeys`, `null` si pas de filtrage). L'interface
 * masque aussi les entrées que le rôle ne peut pas ouvrir, SAUF celles que
 * l'agence a ouvertes explicitement : le choix de l'agence prime.
 * Les surcharges de l'agence demandée l'emportent sur les défauts (lignes null).
 */
export const getMyMenuAccessHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.userId) {
    throw new UnauthorizedError('Authentification requise.');
  }

  const rawTenantId = Array.isArray(req.query.tenantId) ? req.query.tenantId[0] : req.query.tenantId;
  const queryTenantId =
    typeof rawTenantId === 'string' && rawTenantId.trim().length > 0 ? rawTenantId.trim() : undefined;

  // Un tenantId fourni en query n'est pas garanti par un middleware de route
  // (cette route est accessible sans agence, pour un utilisateur plateforme) :
  // s'il en fournit un, on vérifie ici qu'il y appartient réellement, sinon
  // n'importe quel utilisateur authentifié pourrait lire les menus coupés
  // d'une autre agence.
  // Accès support : `undefined` hors accès support, l'agence de la session sinon,
  // `null` si l'accès support n'a pas d'agence valide.
  const supportTenantId = supportAccessTenantScope(req.user);

  if (queryTenantId) {
    // Accès support : la session n'a droit qu'à l'agence qu'elle a ouverte ; une autre
    // reçoit le même refus qu'une agence étrangère.
    const hasAccess =
      (supportTenantId === undefined || supportTenantId === queryTenantId) &&
      (await userHasTenantAccess(req.user.userId, queryTenantId, req.user.globalRole));
    if (!hasAccess) {
      throw new ForbiddenError('Accès refusé à cette agence.');
    }
  } else if (supportTenantId === null) {
    // Accès support sans agence valide : pas de repli sur les agences de la cible.
    throw new ForbiddenError('Accès refusé à cette agence.');
  }

  // Pendant un accès support, l'agence par défaut est celle de la session.
  const tenantId = queryTenantId ?? supportTenantId ?? req.tenantContext?.tenantId;

  const { getMenuDecisionsForUser, getMenuPermissionKeysForUser } = await import('../services/role-menu-service');
  const { disabledMenuKeys, enabledMenuKeys } = await getMenuDecisionsForUser(req.user.userId, tenantId);
  // `null` : ne pas filtrer par permission (admin d'agence, super-admin, hors
  // agence). Sinon, les permissions effectives dans l'agence : l'interface en
  // déduit les entrées que le rôle ne peut de toute façon pas ouvrir
  // (BUG-2026-10-02-010), sauf celles que l'agence a ouvertes explicitement.
  const permissionKeys = await getMenuPermissionKeysForUser(req.user.userId, tenantId, req.user.globalRole);

  res.status(200).json({
    success: true,
    data: { disabledMenuKeys, enabledMenuKeys, permissionKeys }
  });
});

/** Bornes de la carte de menus : le catalogue en compte une centaine par persona. */
const MAX_MENU_ENTRIES = 500;
const MAX_MENU_KEY_LENGTH = 200;

const updateMenuAccessBodySchema = z.object({
  menus: z
    .record(z.string().min(1).max(MAX_MENU_KEY_LENGTH), z.boolean(), {
      error: typeErrors({
        invalid: 'menus doit être un objet { clé de menu: booléen }.',
        required: 'menus doit être un objet { clé de menu: booléen }.'
      })
    })
    .refine(menus => Object.keys(menus).length <= MAX_MENU_ENTRIES, {
      message: `menus ne peut pas dépasser ${MAX_MENU_ENTRIES} entrées.`
    })
});

/**
 * Remplace les accès aux menus d'un rôle, pour UN périmètre
 * PUT /api/roles/menu-access/:roleKey?tenantId=<id>
 *
 * `roleKey` et non `id` : deux des personas de l'interface — propriétaire et
 * locataire — n'ont pas de ligne dans `roles`, donc pas d'identifiant. Les
 * pseudo-clés `PORTAL_OWNER` / `PORTAL_RENTER` les désignent.
 *
 * Périmètre : sans `tenantId`, un rôle d'agence ou de portail écrit le DÉFAUT
 * valable pour toutes les agences (ligne null) ; avec `tenantId`, il écrit la
 * SURCHARGE de cette agence (une carte `{}` l'efface : l'agence retombe sur le
 * défaut). Un rôle plateforme interdit `tenantId` (périmètre plateforme, null).
 */
export const updateMenuAccessHandler = asyncHandler(async (req: Request, res: Response) => {
  const roleKey = (req.params.roleKey ?? '').trim();
  if (roleKey.length === 0) {
    throw new BadRequestError('Clé de rôle manquante.');
  }

  const body = updateMenuAccessBodySchema.safeParse(req.body ?? {});
  if (!body.success) {
    throw new BadRequestError(
      visibleIssues(body.error.issues)[0]?.message ?? 'menus doit être un objet { clé de menu: booléen }.',
      visibleIssues(body.error.issues).map(issue => ({
        field: issue.path.join('.') || 'menus',
        message: issue.message
      }))
    );
  }
  const { menus } = body.data;

  const tenantId = readScopeTenantId(req);

  const { PORTAL_OWNER_ROLE_KEY, PORTAL_RENTER_ROLE_KEY, replaceMenuAccessForRole } =
    await import('../services/role-menu-service');

  // Un rôle inexistant n'est accepté que s'il s'agit d'un pseudo-rôle connu :
  // sinon une faute de frappe créerait silencieusement des lignes orphelines.
  const isPortalRole = roleKey === PORTAL_OWNER_ROLE_KEY || roleKey === PORTAL_RENTER_ROLE_KEY;
  let isPlatformRole = false;
  if (!isPortalRole) {
    const role = await prisma.role.findUnique({ where: { key: roleKey }, select: { scope: true, tenantId: true } });
    if (!role) {
      throw new NotFoundError(`Rôle inconnu: ${roleKey}.`);
    }
    // Profil personnalisé : seulement avec le tenantId de SON agence, sinon même réponse que « inconnu ».
    // Clé non préfixée portée par une ligne d'agence : refusée de même (défense en profondeur).
    if (isCustomRoleKey(roleKey) ? !tenantId || role.tenantId !== tenantId : role.tenantId != null) {
      throw new NotFoundError(`Rôle inconnu: ${roleKey}.`);
    }
    isPlatformRole = role.scope === RoleScope.PLATFORM;
  }

  if (isPlatformRole && tenantId) {
    throw new BadRequestError('Un rôle plateforme ne se règle pas par agence : retirez tenantId.');
  }
  if (tenantId) {
    await assertTenantExists(tenantId);
  }

  const data = await replaceMenuAccessForRole(roleKey, menus, tenantId);

  res.status(200).json({
    success: true,
    data,
    message: 'Menus mis à jour avec succès.'
  });
});
