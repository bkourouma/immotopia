import { Request, Response } from 'express';
import { z } from 'zod';
import {
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  ROLE_NAME_MIN,
  createTenantRole,
  deleteTenantRole,
  getTenantRole,
  getTenantRoleCapabilities,
  isValidRoleName,
  listAssignablePermissions,
  listTenantRoles,
  updateTenantRole
} from '../services/tenant-role-service';
import { asyncHandler, BadRequestError, UnauthorizedError } from '../middleware/error-middleware';

/**
 * Profils d'utilisateurs propres à une agence.
 * Routes : /api/tenants/:tenantId/roles (voir routes/tenant-routes.ts).
 *
 * Le `tenantId` vient TOUJOURS du contexte posé par `requireTenantAccess`,
 * jamais du corps de la requête. Les schémas sont `.strict()` : un champ
 * inconnu (`key`, `scope`, `tenantId`, `id`…) est refusé en 400, pas ignoré.
 */

const PERMISSION_KEY_MAX_LENGTH = 100;
const PERMISSION_KEYS_MAX_COUNT = 500;

export const roleIdParamSchema = z.object({
  roleId: z.string().guid('Identifiant de profil invalide.')
});

const roleNameSchema = z
  .string()
  .trim()
  .min(ROLE_NAME_MIN, 'Le nom du profil doit contenir au moins 2 caractères.')
  .max(ROLE_NAME_MAX, 'Le nom du profil ne doit pas dépasser 60 caractères.')
  .refine(
    isValidRoleName,
    'Le nom du profil ne doit contenir ni virgule, ni « < », ni « > », ni caractère de contrôle.'
  );

const roleDescriptionSchema = z
  .string()
  .trim()
  .max(ROLE_DESCRIPTION_MAX, 'La description ne doit pas dépasser 500 caractères.')
  .nullable()
  .optional();

const permissionKeysSchema = z
  .array(
    z
      .string()
      .trim()
      .min(1, 'Clé de permission invalide.')
      .max(PERMISSION_KEY_MAX_LENGTH, 'Clé de permission invalide.')
  )
  .max(PERMISSION_KEYS_MAX_COUNT, 'Trop de permissions.')
  .refine(keys => new Set(keys).size === keys.length, 'La liste des permissions contient des doublons.');

export const createTenantRoleSchema = z
  .object({
    name: roleNameSchema,
    description: roleDescriptionSchema,
    permissionKeys: permissionKeysSchema.min(1, 'Sélectionnez au moins une permission.')
  })
  .strict();

export const updateTenantRoleSchema = z
  .object({
    name: roleNameSchema.optional(),
    description: roleDescriptionSchema,
    permissionKeys: permissionKeysSchema.min(1, 'Sélectionnez au moins une permission.').optional()
  })
  .strict()
  .refine(body => Object.values(body).some(value => value !== undefined), 'Aucune modification à enregistrer.');

/** Agence autorisée pour l'appelant, posée par `requireTenantAccess`. */
function requireTenantId(req: Request): string {
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) {
    throw new BadRequestError("Contexte d'agence requis pour gérer les profils.");
  }
  return tenantId;
}

function requireActorId(req: Request): string {
  const userId = req.user?.userId;
  if (!userId) {
    throw new UnauthorizedError();
  }
  return userId;
}

function parseRoleId(req: Request): string {
  return roleIdParamSchema.parse({ roleId: req.params.roleId }).roleId;
}

export const listTenantRolesHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await listTenantRoles(requireTenantId(req));
  res.json({ success: true, data });
});

export const getTenantRoleCapabilitiesHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await getTenantRoleCapabilities(requireTenantId(req));
  res.json({ success: true, data });
});

export const listAssignablePermissionsHandler = asyncHandler(async (_req: Request, res: Response) => {
  const data = await listAssignablePermissions();
  res.json({ success: true, data });
});

export const getTenantRoleHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await getTenantRole(requireTenantId(req), parseRoleId(req));
  res.json({ success: true, data });
});

export const createTenantRoleHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = requireTenantId(req);
  const actorId = requireActorId(req);
  const body = createTenantRoleSchema.parse(req.body ?? {});
  const data = await createTenantRole(tenantId, actorId, body);
  res.status(201).json({ success: true, data });
});

export const updateTenantRoleHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = requireTenantId(req);
  const actorId = requireActorId(req);
  const roleId = parseRoleId(req);
  const body = updateTenantRoleSchema.parse(req.body ?? {});
  const data = await updateTenantRole(tenantId, roleId, actorId, body);
  res.json({ success: true, data });
});

export const deleteTenantRoleHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = requireTenantId(req);
  const actorId = requireActorId(req);
  await deleteTenantRole(tenantId, parseRoleId(req), actorId);
  res.json({ success: true });
});
