import { NextFunction, Request, Response } from 'express';
import {
  getTenantPublicProfile,
  getTenantById,
  getTenantForCollaborator,
  getTenantForPlatformDelegate,
  getTenantBySlug,
  getTenantClients,
  getUserTenantMemberships,
  listActiveTenants,
  removeTenantClient,
  updateTenant,
  listTenants as listTenantsService,
  getTenantStats,
  suspendTenant,
  activateTenant,
  uploadTenantLogo
} from '../services/tenant-service';
import { TenantStatus, TenantType } from '@prisma/client';
import {
  UpdateTenantRequest,
  TenantFilters,
  UpdateTenantModulesRequest,
  ProvisionTenantRequest
} from '../types/tenant-types';
import { z } from 'zod';
import { getUserPermissions } from '../services/permission-service';
import { getPlatformBlockAccess } from '../services/platform-block-access';
import { TENANT_CLIENTS_READ_PERMISSIONS } from '../lib/rbac/tenant-clients-access';
import { getTenantModules, updateTenantModules } from '../services/module-service';
import { provisionTenant } from '../services/tenant-provisioning-service';
import { IDEMPOTENCY_KEY_MAX_LENGTH } from '../utils/idempotency';
import { timeZoneSchema } from '../utils/time-zone';
import { restrictToSupportTenant } from '../utils/support-access-scope';
import {
  AppError,
  asyncHandler,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../middleware/error-middleware';
import { regenerateInvitationLinkForPlatform } from '../services/invitation-service';
import { t } from '../i18n';
import { httpUrl } from '../lib/safe-url';
import { parsePagination } from '../utils/pagination-helper';
import { syncOwnerClients } from '../services/owner-client-service';
import { visibleIssues } from '../lib/zod-compat';

/**
 * Fiche publique reduite d'une agence (vitrine + contact), pour tout
 * utilisateur rattache a l'agence, client de portail compris.
 * GET /api/tenants/:tenantId/public-profile
 */
export const getTenantPublicProfileHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenant = await getTenantPublicProfile(req.params.tenantId);
  res.status(200).json({ success: true, data: tenant });
});

/**
 * Fiche d'une agence. GET /api/tenants/:tenantId
 * Super-admin : fiche complete. Collaborateur : identite de l'agence, plus les
 * blocs que ses permissions lui ouvrent deja par leur route dediee
 * (collaborateurs : USERS_VIEW ; abonnement et factures : TENANT_SETTINGS_VIEW ;
 * clients : TENANT_CLIENTS_READ_PERMISSIONS).
 *
 * Fonction nommee plutot qu'`asyncHandler` (meme effet : l'erreur part a
 * `errorHandler`) : le catalogue de la passerelle IA tire son resume du nom.
 */
export async function getTenant(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { tenantId } = req.params;

    if (req.tenantContext?.isSuperAdmin) {
      const tenant = await getTenantById(tenantId);
      if (!tenant) throw new NotFoundError(t('Agence introuvable.'));
      res.status(200).json({ success: true, data: tenant });
      return;
    }

    if (!req.user?.userId) throw new UnauthorizedError();
    const permissions = await getUserPermissions(req.user.userId, tenantId);
    const tenant = await getTenantForCollaborator(tenantId, {
      canViewMembers: permissions.includes('USERS_VIEW'),
      canViewBilling: permissions.includes('TENANT_SETTINGS_VIEW'),
      canViewClients: TENANT_CLIENTS_READ_PERMISSIONS.some(key => permissions.includes(key))
    });
    res.status(200).json({ success: true, data: tenant });
  } catch (error) {
    next(error);
  }
}

/**
 * Get tenant by slug
 * GET /api/tenants/slug/:slug
 */
export const getTenantBySlugHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  // Route publique : agence inconnue, suspendue ou inactive -> meme 404, et
  // jamais de message technique (erreurs typees via asyncHandler).
  const tenant = await getTenantBySlug(req.params.slug);
  if (!tenant) throw new NotFoundError(t('Agence introuvable.'));
  res.status(200).json({ success: true, data: tenant });
});

/**
 * List all active tenants
 * GET /api/tenants
 */
export async function listTenants(_req: Request, res: Response): Promise<void> {
  try {
    const tenants = await listActiveTenants();
    res.status(200).json({ success: true, data: tenants });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

// Validation schemas
// `#RRGGBB` : la meme regle vaut pour l'auto-edition et l'admin (lot G3).
const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'Couleur au format #RRGGBB');
// logoUrl/brandingPrimaryColor acceptent explicitement `null` (lot G) pour
// effacer une valeur — un simple `.optional()` ne peut que les omettre.
const nullableLogoUrl = z.union([httpUrl(), z.null()]).optional();
const nullableBrandingColor = z.union([hexColor, z.null()]).optional();
// Site web de l'agence : http(s) seulement. `z.string().url()` acceptait aussi
// `javascript:`, `data:` et `file:`, et la valeur sort sans authentification
// (GET /api/tenants, GET /api/tenants/slug/:slug) : tout consommateur qui la
// poserait dans un `href` en ferait un lien piégé. Absent reste accepté ; une
// chaîne vide était déjà refusée par `.url()`.
const websiteUrl = httpUrl();

const updateTenantSchema = z.object({
  name: z.string().min(1).optional(),
  legalName: z.string().optional(),
  status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']).optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().optional(),
  country: z.string().optional(),
  city: z.string().optional(),
  timeZone: timeZoneSchema.optional(),
  address: z.string().optional(),
  brandingPrimaryColor: nullableBrandingColor,
  subdomain: z.string().optional(),
  customDomain: z.string().optional(),
  logoUrl: nullableLogoUrl,
  website: websiteUrl.optional()
});

// Schema for tenant self-update (without status)
const updateTenantSelfSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  legalName: z.string().max(200).optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().optional(),
  country: z.string().max(200).optional(),
  city: z.string().max(200).optional(),
  timeZone: timeZoneSchema.optional(),
  address: z.string().max(500).optional(),
  brandingPrimaryColor: nullableBrandingColor,
  logoUrl: nullableLogoUrl,
  website: websiteUrl.optional()
});

// --- Lot F2 : creation d'agence en un clic ---------------------------------

const provisionTenantSchema = z.object({
  name: z.string().trim().min(2).max(120),
  adminFullName: z.string().trim().min(2).max(120),
  adminEmail: z.string().trim().email(),
  // Packs et extensions (codes du catalogue) : format de reference depuis les
  // abonnements par packs. Sans `items`, l'ancien format modules/planKey est
  // converti en packs (services/tenant-provisioning-service.ts).
  items: z
    .array(
      z.object({
        code: z.string().trim().min(1).max(40),
        quantity: z.number().int().min(1).max(1000).optional()
      })
    )
    .min(1)
    .max(20)
    .optional(),
  planKey: z.enum(['BASIC', 'PRO', 'ELITE']).optional(),
  billingCycle: z.enum(['MONTHLY', 'ANNUAL']).optional(),
  type: z.nativeEnum(TenantType).optional(),
  modules: z
    .array(z.enum(['MODULE_AGENCY', 'MODULE_SYNDIC', 'MODULE_PROMOTER', 'MODULE_PATRIMOINE']))
    .min(1)
    .optional(),
  legalName: z.string().trim().max(160).optional(),
  contactEmail: z.string().trim().email().optional(),
  contactPhone: z.string().trim().max(30).optional(),
  country: z.string().trim().max(80).optional(),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(200).optional(),
  website: z.string().trim().pipe(websiteUrl).optional(),
  brandingPrimaryColor: hexColor.optional()
});

/**
 * Cree une agence prete a l'emploi en un clic (Platform Admin only).
 * POST /api/admin/tenants
 *
 * Modele : property-media-controller.ts — `asyncHandler` + erreurs typees,
 * la validation zod renvoie directement le format d'erreur du projet.
 */
export const provisionTenantHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.userId) {
    throw new BadRequestError('Authentification requise.');
  }

  const validationResult = provisionTenantSchema.safeParse(req.body);
  if (!validationResult.success) {
    throw new BadRequestError(
      'Données invalides',
      visibleIssues(validationResult.error.issues).map(e => ({
        field: e.path.join('.') || '(racine)',
        message: e.message
      }))
    );
  }

  const idempotencyKeyHeader = req.header('Idempotency-Key');
  if (idempotencyKeyHeader && idempotencyKeyHeader.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    throw new BadRequestError(
      `L'en-tête Idempotency-Key ne doit pas dépasser ${IDEMPOTENCY_KEY_MAX_LENGTH} caractères.`
    );
  }

  const { result, replay } = await provisionTenant(
    validationResult.data as ProvisionTenantRequest,
    req.user.userId,
    idempotencyKeyHeader || undefined
  );

  res.status(replay ? 200 : 201).json({ success: true, data: result });
});

const invitationLinkBodySchema = z.object({ invitationId: z.string().guid().optional() }).strict();

/**
 * Regenere le lien d'invitation en attente d'une agence (super-admin) : aucun
 * e-mail ni WhatsApp n'est envoye. Le lien porte le jeton en clair : reponse
 * jamais mise en cache.
 * POST /api/admin/tenants/:tenantId/invitation-link
 */
export const regenerateInvitationLinkHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!req.user?.userId) {
    throw new UnauthorizedError();
  }
  const body = invitationLinkBodySchema.parse(req.body ?? {});
  const data = await regenerateInvitationLinkForPlatform(req.params.tenantId, req.user.userId, body.invitationId);

  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ success: true, data });
});

// --- Lot G : logo d'agence --------------------------------------------------

/**
 * Depose le logo d'une agence.
 * POST /api/tenants/:tenantId/logo
 */
export const uploadTenantLogoHandler = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId } = req.params;
  if (!req.file) {
    throw new BadRequestError('Un fichier logo est requis (champ "logo").');
  }

  const { logoUrl } = await uploadTenantLogo(tenantId, req.file, req.user?.userId);

  res.status(200).json({ success: true, data: { logoUrl } });
});

/**
 * Update tenant (Platform Admin only)
 * PATCH /api/admin/tenants/:tenantId
 */
export async function updateTenantHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;

    // Validate request body
    const validationResult = updateTenantSchema.safeParse(req.body);
    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: 'Données invalides',
        errors: visibleIssues(validationResult.error.issues)
      });
      return;
    }

    const data = validationResult.data as UpdateTenantRequest;
    const tenant = await updateTenant(tenantId, data, req.user.userId);

    res.status(200).json({
      success: true,
      message: 'Tenant mis à jour avec succès.',
      data: tenant
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    if (errorMessage.includes('introuvable')) {
      res.status(404).json({ success: false, message: errorMessage });
    } else {
      res.status(400).json({ success: false, message: errorMessage });
    }
  }
}

/**
 * Update tenant (Self - Tenant members can update their own tenant info)
 * PATCH /api/tenants/:tenantId
 * Note: Cannot update status, subdomain, or customDomain
 */
export async function updateTenantSelfHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;

    // Validate request body (without status, subdomain, customDomain)
    const validationResult = updateTenantSelfSchema.safeParse(req.body);
    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: 'Données invalides',
        errors: visibleIssues(validationResult.error.issues)
      });
      return;
    }

    const data = validationResult.data as Omit<UpdateTenantRequest, 'status' | 'subdomain' | 'customDomain'>;
    const tenant = await updateTenant(tenantId, data, req.user.userId);

    res.status(200).json({
      success: true,
      message: 'Informations mises à jour avec succès.',
      data: tenant
    });
  } catch (error) {
    // Erreur typée (ex. téléphone invalide d'un espace personnel : 422 avec le champ) : statut et code conservés.
    if (error instanceof AppError) {
      res.status(error.statusCode).json({
        success: false,
        message: t(error.message),
        ...(error.code ? { code: error.code } : {}),
        ...(error.errors ? { errors: error.errors.map(entry => ({ ...entry, message: t(entry.message) })) } : {})
      });
      return;
    }
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    if (errorMessage.includes('introuvable')) {
      res.status(404).json({ success: false, message: errorMessage });
    } else {
      res.status(400).json({ success: false, message: errorMessage });
    }
  }
}

/**
 * Filtres de GET /api/admin/tenants (la pagination est lue par `parsePagination`).
 * Une valeur hors liste est refusee en 400 ; un parametre vide est ignore.
 */
const emptyToUndefined = (value: unknown) => (value === '' ? undefined : value);
export const listTenantsQuerySchema = z.object({
  status: z.preprocess(emptyToUndefined, z.nativeEnum(TenantStatus).optional()),
  type: z.preprocess(emptyToUndefined, z.nativeEnum(TenantType).optional()),
  plan: z.preprocess(emptyToUndefined, z.string().max(50).optional()),
  module: z.preprocess(emptyToUndefined, z.string().max(50).optional()),
  search: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  nearLimit: z.preprocess(emptyToUndefined, z.enum(['true', 'false']).optional()).transform(value => value === 'true')
});

/**
 * List tenants with filtering (Platform Admin only)
 * GET /api/admin/tenants
 */
export async function listTenantsHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const parsed = listTenantsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        success: false,
        message: t('Données invalides'),
        errors: visibleIssues(parsed.error.issues).map(entry => ({
          field: entry.path.join('.') || '(racine)',
          message: entry.message
        }))
      });
      return;
    }

    const filters: TenantFilters = {
      ...parsed.data,
      // L'enum Prisma (PENDING, ACTIVE, SUSPENDED) et celui de `tenant-types` ne se recouvrent que partiellement.
      status: parsed.data.status as TenantFilters['status'],
      ...parsePagination(req.query, { defaultPage: 1, defaultLimit: 20 })
    };

    // Un filtre trahit ce qu'il trie : meme droit que le bloc correspondant.
    const access = await getPlatformBlockAccess(req.user.userId);
    if (
      (filters.module && !access.canViewModules) ||
      ((filters.plan || filters.nearLimit) && !access.canViewSubscription)
    ) {
      const refusal = new ForbiddenError(t("Vous n'avez pas accès à cette ressource."));
      res.status(refusal.statusCode).json({ success: false, message: refusal.message });
      return;
    }

    const result = await listTenantsService(filters, access);

    res.status(200).json({
      success: true,
      data: {
        tenants: result.tenants,
        pagination: result.pagination
      }
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Fiche rendue a un compte de plateforme. Super-admin : fiche complete. Delegue :
 * les blocs que ses permissions PLATFORM_* lui ouvrent par leur route dediee.
 */
async function readTenantForPlatformUser(tenantId: string, userId: string) {
  const access = await getPlatformBlockAccess(userId);
  return access.isSuperAdmin ? getTenantById(tenantId) : getTenantForPlatformDelegate(tenantId, access);
}

/**
 * Get tenant details (Platform Admin only)
 * GET /api/admin/tenants/:tenantId
 */
export async function getTenantDetailHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;
    const tenant = await readTenantForPlatformUser(tenantId, req.user.userId);

    if (!tenant) {
      res.status(404).json({ success: false, message: 'Tenant introuvable.' });
      return;
    }

    res.status(200).json({
      success: true,
      data: tenant
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Get tenant statistics (Platform Admin only)
 * GET /api/admin/tenants/:tenantId/stats
 */
export async function getTenantStatsHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;
    const stats = await getTenantStats(tenantId, await getPlatformBlockAccess(req.user.userId));

    res.status(200).json({
      success: true,
      data: stats
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Suspend tenant (Platform Admin only)
 * POST /api/admin/tenants/:tenantId/suspend
 */
export async function suspendTenantHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;
    const tenant = await suspendTenant(tenantId, req.user.userId);

    res.status(200).json({
      success: true,
      message: 'Tenant suspendu avec succès.',
      data: tenant
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    if (errorMessage.includes('introuvable')) {
      res.status(404).json({ success: false, message: errorMessage });
    } else {
      res.status(400).json({ success: false, message: errorMessage });
    }
  }
}

/**
 * Activate tenant (Platform Admin only)
 * POST /api/admin/tenants/:tenantId/activate
 */
export async function activateTenantHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;
    const tenant = await activateTenant(tenantId, req.user.userId);

    res.status(200).json({
      success: true,
      message: 'Tenant active avec succes.',
      data: tenant
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    if (errorMessage.includes('introuvable')) {
      res.status(404).json({ success: false, message: errorMessage });
    } else {
      res.status(400).json({ success: false, message: errorMessage });
    }
  }
}

// Module management validation schema
const updateTenantModulesSchema = z.object({
  modules: z
    .array(
      z.object({
        moduleKey: z.enum(['MODULE_AGENCY', 'MODULE_SYNDIC', 'MODULE_PROMOTER', 'MODULE_PATRIMOINE']),
        enabled: z.boolean()
      })
    )
    .min(1)
});

/**
 * Get tenant modules (Platform Admin only)
 * GET /api/admin/tenants/:tenantId/modules
 */
export async function getTenantModulesHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;
    const modules = await getTenantModules(tenantId);

    res.status(200).json({
      success: true,
      data: {
        modules: modules
      }
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    if (errorMessage.includes('introuvable')) {
      res.status(404).json({ success: false, message: errorMessage });
    } else {
      res.status(400).json({ success: false, message: errorMessage });
    }
  }
}

/**
 * Update tenant modules (Platform Admin only)
 * PATCH /api/admin/tenants/:tenantId/modules
 */
export async function updateTenantModulesHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const { tenantId } = req.params;

    // Validate request body
    const validationResult = updateTenantModulesSchema.safeParse(req.body);
    if (!validationResult.success) {
      res.status(400).json({
        success: false,
        message: 'Données invalides',
        errors: visibleIssues(validationResult.error.issues)
      });
      return;
    }

    const data = validationResult.data as UpdateTenantModulesRequest;
    const modules = await updateTenantModules(tenantId, data, req.user.userId);

    res.status(200).json({
      success: true,
      message: 'Modules mis à jour avec succès.',
      data: modules
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    if (errorMessage.includes('introuvable')) {
      res.status(404).json({ success: false, message: errorMessage });
    } else {
      res.status(400).json({ success: false, message: errorMessage });
    }
  }
}

/**
 * Get clients of a tenant
 * GET /api/tenants/:tenantId/clients
 */
export async function getTenantClientsHandler(req: Request, res: Response): Promise<void> {
  try {
    const { tenantId } = req.params;
    const clients = await getTenantClients(tenantId);

    res.status(200).json({ success: true, data: clients });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Rattrapage des propriétaires clients : crée le TenantClient OWNER de chaque
 * contact CRM au rôle Propriétaire qui n'en a pas encore (idempotent).
 * POST /api/tenants/:tenantId/clients/sync-owners
 */
export const syncOwnerClientsHandler = asyncHandler(async (req: Request, res: Response) => {
  const result = await syncOwnerClients(req.params.tenantId);
  res.status(200).json({ success: true, data: result });
});

/**
 * Get user's tenant memberships
 * GET /api/tenants/my-memberships
 */
export async function getMyMemberships(req: Request, res: Response): Promise<void> {
  try {
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    const memberships = await getUserTenantMemberships(req.user.userId);
    // Accès support : seule l'agence de la session est visible (ni nom, ni slug des autres).
    res.status(200).json({
      success: true,
      data: {
        asClient: restrictToSupportTenant(memberships.asClient, req.user, m => m.tenant?.id),
        asMember: restrictToSupportTenant(memberships.asMember, req.user, m => m.tenant?.id)
      }
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Une erreur est survenue.';
    res.status(400).json({ success: false, message: errorMessage });
  }
}

/**
 * Unregister from a tenant
 * DELETE /api/tenants/:tenantId/unregister
 */
export const unregisterFromTenant = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  if (!req.user?.userId) {
    res.status(401).json({ success: false, message: 'Authentification requise.' });
    return;
  }

  const { tenantId } = req.params;
  await removeTenantClient(req.user.userId, tenantId);

  res.status(200).json({ success: true, message: 'Désinscription réussie.' });
});
