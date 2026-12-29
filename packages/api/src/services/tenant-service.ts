import { escapeLike } from '../utils/like-escape';
import { prisma, type PrismaTransactionClient } from '../utils/database';
import { ClientType, InvoiceKind, InvoiceStatus, Prisma, TenantStatus, TenantType } from '@prisma/client';
import { logger } from '../utils/logger';
import { UpdateTenantRequest, TenantFilters, TenantStats } from '../types/tenant-types';
import { revokeTenantSessions } from '../middleware/session-invalidation';
import { logAuditEvent, recordAuditEvent, AuditActionKey } from './audit-service';
import { BadRequestError, ConflictError, NotFoundError, ValidationError } from '../middleware/error-middleware';
import { isValidUemoaPhone, normalizeUemoaPhone } from './personal-space/schemas';
import { getUploadsRoot } from '../utils/project-root';
import { env, frontendUrl } from '../config/env';
import * as path from 'path';
import * as fs from 'fs/promises';
import crypto from 'crypto';
import { t } from '../i18n';
import { assertUploadMatchesDeclaredType } from '../utils/file-signature';
import { selectNearLimitTenantIds } from './subscription-admin-extras-service';

/** Champs d'une agence exposables sans authentification. */
const PUBLIC_TENANT_SELECT = {
  id: true,
  name: true,
  slug: true,
  type: true,
  logoUrl: true,
  website: true,
  brandingPrimaryColor: true,
  city: true,
  country: true
} satisfies Prisma.TenantSelect;

/**
 * Fiche reduite d'une agence pour un utilisateur authentifie rattache a elle
 * (client de portail compris) : la vitrine plus les coordonnees de contact.
 * Distinct de PUBLIC_TENANT_SELECT, utilise sans authentification.
 */
const TENANT_PUBLIC_PROFILE_SELECT = {
  ...PUBLIC_TENANT_SELECT,
  contactEmail: true,
  contactPhone: true
} satisfies Prisma.TenantSelect;

/**
 * Fiche publique reduite d'une agence (ni clients, ni collaborateurs, ni
 * abonnement, ni factures).
 */
export async function getTenantPublicProfile(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: TENANT_PUBLIC_PROFILE_SELECT
  });
  if (!tenant) {
    throw new NotFoundError(t('Agence introuvable.'));
  }
  return tenant;
}

/**
 * Ligne `Tenant` telle qu'une reponse d'API peut la rendre : identite, contact
 * et reglages, sans relation. Liste explicite : `documentSignaturePath` /
 * `documentStampPath` (cles de stockage privees) et tout champ futur restent en
 * dehors. `responseSanitizer` retire deja ces deux cles : second filet, pas une
 * raison de les lire.
 */
const TENANT_RECORD_SELECT = {
  ...TENANT_PUBLIC_PROFILE_SELECT,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  legalName: true,
  status: true,
  timeZone: true,
  address: true,
  subdomain: true,
  customDomain: true,
  lastActivityAt: true
} satisfies Prisma.TenantSelect;

const TENANT_MODULES_SELECT = {
  select: { id: true, moduleKey: true, enabled: true, enabledAt: true, expiresAt: true, disabledAt: true }
} satisfies Prisma.Tenant$modulesArgs;

/**
 * Client de l'agence pour une liste de choix : de quoi l'identifier et le
 * designer. Jamais `details` (JSON libre : telephone, origine, contact CRM), ni
 * le statut fiscal, ni l'etat du portail.
 */
const TENANT_CLIENT_OPTION_SELECT = {
  id: true,
  userId: true,
  clientType: true,
  user: { select: { id: true, email: true, fullName: true } }
} satisfies Prisma.TenantClientSelect;

/** Fiche d'une agence vue par ses propres collaborateurs. */
const TENANT_COLLABORATOR_SELECT = {
  ...TENANT_RECORD_SELECT,
  // Memes lecteurs que GET /:tenantId/entitlements (tout collaborateur).
  modules: TENANT_MODULES_SELECT
} satisfies Prisma.TenantSelect;

/** Collaborateurs de l'agence : memes lecteurs que GET /:tenantId/users (USERS_VIEW). */
const TENANT_MEMBERS_SELECT = {
  select: {
    id: true,
    userId: true,
    status: true,
    invitedAt: true,
    acceptedAt: true,
    createdAt: true,
    user: { select: { id: true, email: true, fullName: true, lastLoginAt: true } }
  }
} satisfies Prisma.Tenant$membershipsArgs;

/**
 * Abonnement et dix dernieres factures : memes lecteurs que
 * GET /:tenantId/subscription/invoices (TENANT_SETTINGS_VIEW). Comme la route
 * dediee : factures PLATFORM seulement, jamais de brouillon. Remise,
 * `metadata` et prochaine facturation restent au super-admin.
 */
const TENANT_BILLING_SELECT = {
  select: {
    id: true,
    status: true,
    billingCycle: true,
    startAt: true,
    currentPeriodStart: true,
    currentPeriodEnd: true,
    trialEndsAt: true,
    pastDueAt: true,
    graceDays: true,
    cancelAt: true,
    canceledAt: true,
    quotaPolicy: true,
    manualReadOnlyAt: true,
    manualReadOnlyReason: true,
    invoices: {
      where: { kind: InvoiceKind.PLATFORM, status: { not: InvoiceStatus.DRAFT } },
      orderBy: { issueDate: 'desc' },
      take: 10,
      select: {
        id: true,
        invoiceNumber: true,
        billingNature: true,
        status: true,
        issueDate: true,
        dueDate: true,
        periodStart: true,
        periodEnd: true,
        currency: true,
        amountExclTax: true,
        taxRate: true,
        taxAmount: true,
        amountTotal: true,
        paidAt: true
      }
    }
  }
} satisfies Prisma.Tenant$subscriptionArgs;

/**
 * Fiche d'une agence pour un de ses collaborateurs. Un bloc auquel l'appelant
 * n'a pas droit est ABSENT de la reponse (ni `null` ni liste vide, qui se
 * liraient « pas d'abonnement » ou « aucun collaborateur »).
 */
export async function getTenantForCollaborator(
  tenantId: string,
  access: { canViewMembers: boolean; canViewBilling: boolean; canViewClients: boolean }
) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      ...TENANT_COLLABORATOR_SELECT,
      ...(access.canViewClients ? { clients: { select: TENANT_CLIENT_OPTION_SELECT } } : {}),
      ...(access.canViewMembers ? { memberships: TENANT_MEMBERS_SELECT } : {}),
      ...(access.canViewBilling ? { subscription: TENANT_BILLING_SELECT } : {})
    }
  });
  if (!tenant) {
    throw new NotFoundError(t('Agence introuvable.'));
  }
  return tenant;
}

/** Abonnement vu par un delegue de plateforme : memes champs que sa route dediee, factures a part. */
const PLATFORM_SUBSCRIPTION_SELECT = {
  id: true,
  tenantId: true,
  planKey: true,
  billingCycle: true,
  status: true,
  startAt: true,
  currentPeriodStart: true,
  currentPeriodEnd: true,
  cancelAt: true,
  canceledAt: true,
  trialEndsAt: true,
  pastDueAt: true,
  graceDays: true,
  quotaPolicy: true,
  comboDiscountPercent: true,
  nextBillingAt: true,
  manualReadOnlyAt: true,
  manualReadOnlyReason: true,
  metadata: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.SubscriptionSelect;

/**
 * Dix dernieres factures, memes lecteurs et memes lignes que
 * GET /api/admin/tenants/:tenantId/invoices : factures PLATFORM, brouillons et
 * `notes` compris, jamais une facture de loyer de l'agence.
 */
const PLATFORM_INVOICES_ARGS = {
  where: { kind: InvoiceKind.PLATFORM },
  orderBy: { issueDate: 'desc' },
  take: 10
} satisfies Prisma.Subscription$invoicesArgs;

/**
 * Fiche d'une agence pour un delegue de plateforme (role PLATFORM, non
 * super-admin) : identite, puis chaque bloc selon la permission de sa route
 * dediee. Un bloc sans droit est ABSENT. Clients et collaborateurs n'y figurent
 * jamais : leurs routes exigent d'appartenir a l'agence ou d'etre super-admin.
 */
export async function getTenantForPlatformDelegate(
  tenantId: string,
  access: { canViewModules: boolean; canViewSubscription: boolean; canViewInvoices: boolean }
) {
  const subscriptionSelect = {
    ...(access.canViewSubscription ? PLATFORM_SUBSCRIPTION_SELECT : { id: true }),
    ...(access.canViewInvoices ? { invoices: PLATFORM_INVOICES_ARGS } : {})
  } satisfies Prisma.SubscriptionSelect;

  return prisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      ...TENANT_RECORD_SELECT,
      ...(access.canViewModules ? { modules: TENANT_MODULES_SELECT } : {}),
      ...(access.canViewSubscription || access.canViewInvoices ? { subscription: { select: subscriptionSelect } } : {})
    }
  });
}

/**
 * Fiche complete d'une agence (tous les clients, collaborateurs, abonnement et
 * factures, brouillons compris). RESERVEE au super-admin et aux usages internes
 * du serveur : une reponse destinee a un collaborateur passe par
 * `getTenantForCollaborator`, a un delegue de plateforme par
 * `getTenantForPlatformDelegate`.
 * @param tenantId - Tenant ID
 * @returns Tenant or null
 */
export async function getTenantById(tenantId: string) {
  return prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      // Jamais `user: true` : l'objet User complet porte `passwordHash`.
      clients: {
        include: { user: { select: { id: true, email: true, fullName: true } } }
      },
      modules: true,
      memberships: {
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              lastLoginAt: true
            }
          }
        }
      },
      subscription: {
        include: {
          invoices: {
            orderBy: { issueDate: 'desc' },
            take: 10
          }
        }
      }
    }
  });
}

/**
 * Get tenant by slug
 * @param slug - Tenant slug (unique identifier for URLs)
 * @returns Tenant or null
 */
export async function getTenantBySlug(slug: string) {
  // Route publique (vitrine, inscription d'un client) : uniquement ce qu'une
  // agence affiche d'elle-meme. Ni membres, ni clients, ni abonnement.
  // Une agence suspendue, en attente ou desactivee repond comme un slug
  // inconnu : la route ne doit pas reveler son existence.
  return prisma.tenant.findFirst({
    where: { slug, isActive: true, status: 'ACTIVE' },
    select: PUBLIC_TENANT_SELECT
  });
}

// La creation d'une agence passe par `provisionTenant`
// (services/tenant-provisioning-service.ts) : agence, modules, abonnement,
// socle comptable et administrateur en une seule transaction.

/**
 * Generate slug from name
 */
export function generateSlugFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Remove accents
    .replace(/[^a-z0-9]+/g, '-') // Replace non-alphanumeric with hyphens
    .replace(/^-+|-+$/g, ''); // Remove leading/trailing hyphens
}

/**
 * Update tenant
 * @param tenantId - Tenant ID
 * @param data - Update data
 * @param actorUserId - User ID performing the update (for audit log)
 * @returns Updated tenant
 */
export async function updateTenant(tenantId: string, data: UpdateTenantRequest, actorUserId?: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId }
  });

  if (!tenant) {
    throw new Error('Tenant introuvable.');
  }

  // Espace personnel : le téléphone sert au paiement mobile money, il est validé (format international
  // UEMOA, mêmes règles que la création d'espace) et normalisé avant écriture. Les autres types : inchangés.
  let contactPhone = data.contactPhone;
  if (tenant.type === TenantType.PARTICULIER && typeof contactPhone === 'string' && contactPhone.trim() !== '') {
    const normalized = normalizeUemoaPhone(contactPhone);
    if (!isValidUemoaPhone(normalized)) {
      const message = 'Numéro de téléphone invalide (format international, ex. +2250712345678).';
      throw new ValidationError(message, [{ field: 'contactPhone', message }]);
    }
    contactPhone = normalized;
  }

  // If status is being changed to SUSPENDED, revoke all sessions
  if (data.status === TenantStatus.SUSPENDED && tenant.status !== TenantStatus.SUSPENDED) {
    await revokeTenantSessions(tenantId);
  }

  const auditActionKey =
    data.status === TenantStatus.SUSPENDED
      ? AuditActionKey.TENANT_SUSPENDED
      : data.status === TenantStatus.ACTIVE
        ? AuditActionKey.TENANT_ACTIVATED
        : AuditActionKey.TENANT_UPDATED;
  const isCriticalAudit = auditActionKey !== AuditActionKey.TENANT_UPDATED;

  // TENANT_SUSPENDED / TENANT_ACTIVATED are critical: their audit trace is
  // written in the same transaction as the status change. TENANT_UPDATED stays
  // on the asynchronous queue.
  const updated = await prisma.$transaction(async tx => {
    const result = await tx.tenant.update({
      where: { id: tenantId },
      data: {
        name: data.name,
        legalName: data.legalName,
        status: data.status,
        contactEmail: data.contactEmail,
        contactPhone,
        country: data.country,
        city: data.city,
        timeZone: data.timeZone,
        address: data.address,
        brandingPrimaryColor: data.brandingPrimaryColor,
        subdomain: data.subdomain,
        customDomain: data.customDomain,
        logoUrl: data.logoUrl,
        website: data.website
      },
      select: TENANT_RECORD_SELECT
    });

    if (actorUserId && isCriticalAudit) {
      await recordAuditEvent(tx, {
        actorUserId,
        tenantId,
        actionKey: auditActionKey,
        entityType: 'Tenant',
        entityId: tenantId
      });
    }

    return result;
  });

  logger.info('Tenant updated', { tenantId, changes: Object.keys(data) });

  // Audit log (non-critical)
  if (actorUserId && !isCriticalAudit) {
    logAuditEvent({
      actorUserId,
      tenantId,
      actionKey: auditActionKey,
      entityType: 'Tenant',
      entityId: tenantId
    });
  }

  return updated;
}

/**
 * Suspend tenant and revoke all sessions
 * @param tenantId - Tenant ID
 * @param actorUserId - User ID performing the suspension (for audit log)
 * @returns Updated tenant
 */
export async function suspendTenant(tenantId: string, actorUserId?: string) {
  // Revoke all sessions first
  await revokeTenantSessions(tenantId);

  // Update tenant status
  const tenant = await prisma.$transaction(async tx => {
    const result = await tx.tenant.update({
      where: { id: tenantId },
      data: {
        status: TenantStatus.SUSPENDED,
        isActive: false
      },
      select: TENANT_RECORD_SELECT
    });

    if (actorUserId) {
      await recordAuditEvent(tx, {
        actorUserId,
        tenantId,
        actionKey: AuditActionKey.TENANT_SUSPENDED,
        entityType: 'Tenant',
        entityId: tenantId
      });
    }

    return result;
  });

  logger.info('Tenant suspended', { tenantId });

  return tenant;
}

/**
 * Activate tenant
 * @param tenantId - Tenant ID
 * @param actorUserId - User ID performing the activation (for audit log)
 * @returns Updated tenant
 */
export async function activateTenant(tenantId: string, actorUserId?: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId }
  });

  if (!tenant) {
    throw new Error('Tenant introuvable.');
  }

  // Update tenant status
  const updated = await prisma.$transaction(async tx => {
    const result = await tx.tenant.update({
      where: { id: tenantId },
      data: {
        status: TenantStatus.ACTIVE,
        isActive: true
      },
      select: TENANT_RECORD_SELECT
    });

    if (actorUserId) {
      await recordAuditEvent(tx, {
        actorUserId,
        tenantId,
        actionKey: AuditActionKey.TENANT_ACTIVATED,
        entityType: 'Tenant',
        entityId: tenantId
      });
    }

    return result;
  });

  logger.info('Tenant activated', { tenantId });

  return updated;
}

/**
 * List tenants with filtering and pagination
 * @param filters - Filter criteria
 * @returns List of tenants with pagination
 */
export async function listTenants(filters: TenantFilters = {}) {
  const page = filters.page || 1;
  const limit = filters.limit || 20;
  const skip = (page - 1) * limit;

  const where: Prisma.TenantWhereInput = {};

  if (filters.status) {
    where.status = filters.status as TenantStatus;
  }
  if (filters.type) {
    where.type = filters.type;
  }
  if (filters.search) {
    where.OR = [
      { name: { contains: escapeLike(filters.search), mode: 'insensitive' } },
      { slug: { contains: escapeLike(filters.search), mode: 'insensitive' } },
      { legalName: { contains: escapeLike(filters.search), mode: 'insensitive' } },
      { contactEmail: { contains: escapeLike(filters.search), mode: 'insensitive' } },
      { city: { contains: escapeLike(filters.search), mode: 'insensitive' } }
    ];
  }

  // Filter by subscription plan (if subscription exists)
  if (filters.plan) {
    where.subscription = {
      planKey: filters.plan as any
    };
  }

  // Filter by module (if module is enabled)
  if (filters.module) {
    where.modules = {
      some: {
        moduleKey: filters.module as any,
        enabled: true
      }
    };
  }

  // « Proches de la limite » : la regle (une capacite a 80 % de sa limite) se
  // calcule sur les resumes d'abonnement, pas en SQL. On l'applique donc sur
  // TOUTES les agences qui correspondent aux autres filtres (identifiants
  // seulement, par lots de 100), puis on pagine : le total reste exact.
  if (filters.nearLimit) {
    const candidates = await prisma.tenant.findMany({ where, select: { id: true }, orderBy: { createdAt: 'desc' } });
    const nearIds = await selectNearLimitTenantIds(candidates.map(candidate => candidate.id));
    where.AND = [{ id: { in: nearIds } }];
  }

  const [tenants, total] = await Promise.all([
    prisma.tenant.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        ...TENANT_RECORD_SELECT,
        subscription: {
          select: {
            planKey: true,
            status: true
          }
        },
        modules: {
          where: { enabled: true },
          select: {
            moduleKey: true
          }
        }
      }
    }),
    prisma.tenant.count({ where })
  ]);

  return {
    tenants,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
}

/**
 * Get tenant statistics
 * @param tenantId - Tenant ID
 * @returns Tenant statistics
 */
export async function getTenantStats(tenantId: string): Promise<TenantStats> {
  const [memberships, modules, subscription, lastLogin] = await Promise.all([
    // Get collaborator counts
    prisma.membership.groupBy({
      by: ['status'],
      where: { tenantId },
      _count: true
    }),
    // Get enabled modules
    prisma.tenantModule.findMany({
      where: {
        tenantId,
        enabled: true
      },
      select: {
        moduleKey: true
      }
    }),
    // Get subscription
    prisma.subscription.findUnique({
      where: { tenantId },
      select: {
        planKey: true,
        status: true,
        billingCycle: true
      }
    }),
    // Get most recent login
    prisma.user.findFirst({
      where: {
        memberships: {
          some: { tenantId }
        },
        lastLoginAt: { not: null }
      },
      orderBy: {
        lastLoginAt: 'desc'
      },
      select: {
        lastLoginAt: true
      }
    })
  ]);

  const activeCount = memberships.find(m => m.status === 'ACTIVE')?._count || 0;
  const disabledCount = memberships.find(m => m.status === 'DISABLED')?._count || 0;
  const totalCount = memberships.reduce((sum, m) => sum + m._count, 0);

  return {
    collaboratorCount: totalCount,
    activeCollaborators: activeCount,
    disabledCollaborators: disabledCount,
    enabledModules: modules.map(m => m.moduleKey),
    subscription: subscription
      ? {
          plan: subscription.planKey,
          status: subscription.status,
          billingCycle: subscription.billingCycle
        }
      : null,
    lastLoginAt: lastLogin?.lastLoginAt || null
  };
}

/**
 * Clients de l'agence, pour les listes de choix (proprietaire d'un bien, vendeur
 * d'un mandat, co-locataire d'un bail).
 */
export async function getTenantClients(tenantId: string) {
  return prisma.tenantClient.findMany({
    where: { tenantId },
    select: TENANT_CLIENT_OPTION_SELECT,
    orderBy: { createdAt: 'desc' }
  });
}

/**
 * Get all tenants a user is a client of
 * @param userId - User ID
 * @returns List of tenants with client type
 */
export async function getUserTenantMemberships(userId: string) {
  // NOTE: In some local/dev databases, tenant_clients or memberships can be out of sync with Prisma metadata.
  // Keep endpoint resilient so role/profile resolution still works (collaborator/owner/renter/public).
  let clientMemberships: any[] = [];
  try {
    clientMemberships = await prisma.tenantClient.findMany({
      where: { userId },
      orderBy: {
        createdAt: 'desc'
      },
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            type: true
          }
        }
      }
    });
  } catch (error: any) {
    logger.warn('tenantClient lookup failed, using SQL fallback for membership resolution', {
      userId,
      code: error?.code,
      message: error?.message
    });

    try {
      const fallbackClientMemberships = await prisma.$queryRaw<
        Array<{
          id: string;
          client_type: string;
          tenant_id: string;
          tenant_name: string;
          tenant_slug: string | null;
          tenant_type: string;
        }>
      >`
        SELECT
          tc.id,
          tc.client_type,
          t.id AS tenant_id,
          t.name AS tenant_name,
          t.slug AS tenant_slug,
          t.type::text AS tenant_type
        FROM tenant_clients tc
        JOIN tenants t ON t.id = tc.tenant_id
        WHERE tc.user_id = ${userId}
        ORDER BY tc.created_at DESC
      `;

      clientMemberships = fallbackClientMemberships.map(row => ({
        id: row.id,
        clientType: row.client_type,
        tenant: {
          id: row.tenant_id,
          name: row.tenant_name,
          slug: row.tenant_slug,
          type: row.tenant_type
        }
      }));
    } catch (fallbackError: any) {
      logger.warn('tenantClient SQL fallback failed', {
        userId,
        code: fallbackError?.code,
        message: fallbackError?.message
      });
      clientMemberships = [];
    }
  }

  let memberships: any[] = [];
  try {
    memberships = await prisma.membership.findMany({
      where: { userId },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: {
        tenant: {
          select: {
            id: true,
            name: true,
            slug: true,
            type: true
          }
        }
      }
    });
  } catch (error: any) {
    logger.warn('membership lookup failed, using SQL fallback for membership resolution', {
      userId,
      code: error?.code,
      message: error?.message
    });

    try {
      const fallbackMemberships = await prisma.$queryRaw<
        Array<{
          id: string;
          status: string;
          tenant_id: string;
          tenant_name: string;
          tenant_slug: string | null;
          tenant_type: string;
        }>
      >`
        SELECT
          m.id,
          m.status::text AS status,
          t.id AS tenant_id,
          t.name AS tenant_name,
          t.slug AS tenant_slug,
          t.type::text AS tenant_type
        FROM memberships m
        JOIN tenants t ON t.id = m.tenant_id
        WHERE m.user_id = ${userId}
        ORDER BY
          CASE WHEN m.status = 'ACTIVE' THEN 0 ELSE 1 END,
          m.created_at DESC
      `;

      memberships = fallbackMemberships.map(row => ({
        id: row.id,
        status: row.status,
        tenant: {
          id: row.tenant_id,
          name: row.tenant_name,
          slug: row.tenant_slug,
          type: row.tenant_type
        }
      }));
    } catch (fallbackError: any) {
      logger.warn('membership SQL fallback failed', {
        userId,
        code: fallbackError?.code,
        message: fallbackError?.message
      });
      memberships = [];
    }
  }

  return {
    asClient: clientMemberships,
    asMember: memberships
  };
}

/**
 * Remove a client from a tenant
 * @param userId - User ID
 * @param tenantId - Tenant ID
 */
export async function removeTenantClient(userId: string, tenantId: string) {
  const client = await prisma.tenantClient.findUnique({
    where: { userId_tenantId: { userId, tenantId } },
    select: {
      id: true,
      _count: {
        select: {
          primaryLeases: true,
          ownerLeases: true,
          coRenterLeases: true,
          directDebitMandates: true,
          rentalPayments: true,
          paymentDeclarations: true,
          thirdPartyAccounts: true,
          ownerPayouts: true,
          ownershipShares: true,
          saleMandatesAsSeller: true
        }
      },
      managementTerms: { select: { id: true } }
    }
  });

  if (!client) {
    throw new NotFoundError(t('Compte client introuvable pour cette agence.'));
  }

  // Le retrait supprime la ligne TenantClient et, en cascade, son historique
  // (baux, paiements, comptes tiers, reversements...) : refus des qu'il existe.
  const hasHistory = Object.values(client._count).some(count => count > 0) || client.managementTerms !== null;
  if (hasHistory) {
    throw new ConflictError(
      t(
        "Impossible de vous retirer de cette agence : un historique financier ou locatif est rattaché à votre compte client. Contactez l'agence."
      )
    );
  }

  await prisma.tenantClient.delete({
    where: { userId_tenantId: { userId, tenantId } }
  });

  logger.info('Tenant client removed', { userId, tenantId });
}

/**
 * List all active tenants
 * @returns List of active tenants
 */
export async function listActiveTenants() {
  return prisma.tenant.findMany({
    where: { isActive: true, status: TenantStatus.ACTIVE },
    select: PUBLIC_TENANT_SELECT,
    orderBy: { name: 'asc' }
  });
}

/**
 * Nom d'un contact CRM : raison sociale pour une entreprise, sinon « prénom
 * nom ». `null` si le contact n'a aucun nom exploitable.
 */
function nomAffichageContact(contact: {
  contactType?: string | null;
  legalName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
}): string | null {
  const personne = `${contact.firstName ?? ''} ${contact.lastName ?? ''}`.trim();
  const legal = contact.legalName?.trim() || '';
  return (contact.contactType === 'COMPANY' ? legal || personne : personne || legal) || null;
}

/**
 * Get or create a TenantClient from a CRM Contact
 * This function handles the automatic conversion of CRM contacts to tenant clients
 * when creating leases or other client-related records.
 *
 * @param tenantId - Tenant ID
 * @param contactId - CRM Contact ID
 * @param clientType - Type of client (RENTER, OWNER, etc.)
 * @returns Object containing TenantClient, user info, and whether a new user was created with optional password reset token
 */
export async function getOrCreateTenantClientFromContact(
  tenantId: string,
  contactId: string,
  clientType: ClientType,
  options: { db?: PrismaTransactionClient; notify?: boolean } = {}
): Promise<{
  tenantClient: Prisma.TenantClientGetPayload<{
    include: {
      user: {
        select: {
          id: true;
          email: true;
          fullName: true;
          avatarUrl: true;
        };
      };
    };
  }>;
  isNewUser: boolean;
  passwordResetToken?: string;
  user: {
    id: string;
    email: string;
    fullName: string | null;
    avatarUrl: string | null;
  };
}> {
  // Avec `options.db` (transaction de l'appelant), tout est ecrit dans cette
  // transaction et la notification WhatsApp est laissee a l'appelant : un echec
  // ulterieur n'y laisse ni compte ni client. `notify: false` (rattrapage en
  // masse) crée le compte sans aucun message : l'envoi est une décision humaine.
  const db: PrismaTransactionClient = options.db ?? prisma;
  // Get the CRM contact
  const contact = await db.crmContact.findFirst({
    where: {
      id: contactId,
      tenantId: tenantId
    }
  });

  if (!contact) {
    throw new NotFoundError(t("Contact introuvable ou n'appartenant pas à cette agence"));
  }

  // Check if contact has an associated user account
  // We'll try to find a user by email
  let user = await db.user.findUnique({
    where: { email: contact.email }
  });

  let isNewUser = false;
  let passwordResetToken: string | undefined;

  // Compte déjà créé sans nom (ex. propriétaire créé depuis l'e-mail d'un
  // contact à l'enregistrement d'un bien) : il reprend le nom du contact, sinon
  // les listes affichent « null (e-mail) ». Le nom d'un contact CRM ne s'écrit
  // que sur un compte déjà client de CETTE agence : le compte est global, le
  // contact d'une autre agence ne doit pas le renommer.
  if (user && !user.fullName?.trim()) {
    const nom = nomAffichageContact(contact);
    const dejaClient = nom
      ? await db.tenantClient.findFirst({ where: { tenantId, userId: user.id }, select: { id: true } })
      : null;
    if (nom && dejaClient) {
      user = await db.user.update({ where: { id: user.id }, data: { fullName: nom } });
    }
  }

  // If no user exists, create one
  if (!user) {
    isNewUser = true;

    // Random password the user never learns: access is regained through the
    // reset token created below. crypto.randomBytes, not Math.random.
    const throwawayPassword = crypto.randomBytes(32).toString('base64url');
    const passwordHash = await import('bcrypt').then(bcrypt => bcrypt.hash(throwawayPassword, 10));

    const resetToken = crypto.randomUUID();
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7); // 7 days expiry

    // The account and the token that makes it usable are one unit of work:
    // creating the user without the token left an account nobody could access.
    const createUserWithToken = async (tx: PrismaTransactionClient) => {
      const createdUser = await tx.user.create({
        data: {
          email: contact.email,
          fullName: nomAffichageContact(contact),
          globalRole: 'USER',
          passwordHash,
          emailVerified: false
        }
      });

      await tx.passwordResetToken.create({
        data: {
          token: resetToken,
          userId: createdUser.id,
          expiresAt: expiresAt
        }
      });

      return createdUser;
    };
    user = options.db ? await createUserWithToken(options.db) : await prisma.$transaction(createUserWithToken);

    logger.info('User account created from CRM contact', {
      userId: user.id,
      contactId: contact.id,
      email: contact.email
    });

    passwordResetToken = resetToken;

    logger.info('Password reset token created for new user', {
      userId: user.id,
      email: contact.email
    });

    // Notify user on WhatsApp (if consent + number) with reset-password link
    if (!options.db && options.notify !== false) {
      try {
        const baseUrl = (frontendUrl || '').replace(/\/$/, '');
        const resetUrl = baseUrl ? `${baseUrl}/reset-password?token=${resetToken}` : '';
        const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } });
        const { sendWhatsappNotification } = await import('./whatsapp-notification-send-service');
        await sendWhatsappNotification({
          tenantId,
          notificationKey: 'PORTAL_ACCOUNT_CREATED',
          variables: {
            userName:
              user.fullName?.trim() ||
              [contact.firstName, contact.lastName].filter(Boolean).join(' ').trim() ||
              contact.email,
            tenantName: tenant?.name || '',
            resetUrl
          },
          contactId: contact.id
        });
      } catch (err) {
        logger.warn('WhatsApp portal account created notification failed', {
          tenantId,
          contactId: contact.id,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }

  // Check if TenantClient already exists
  let tenantClient = await db.tenantClient.findUnique({
    where: {
      userId_tenantId: {
        userId: user.id,
        tenantId: tenantId
      }
    },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          avatarUrl: true
        }
      }
    }
  });

  // If TenantClient exists, update it to include crmContactId if not present
  if (tenantClient) {
    const currentDetails = (tenantClient.details as any) || {};
    if (!currentDetails.crmContactId) {
      tenantClient = await db.tenantClient.update({
        where: {
          id: tenantClient.id
        },
        data: {
          details: {
            ...currentDetails,
            crmContactId: contact.id,
            phone: contact.phonePrimary || currentDetails.phone
          }
        },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              avatarUrl: true
            }
          }
        }
      });

      logger.info('TenantClient updated with crmContactId', {
        tenantClientId: tenantClient.id,
        contactId: contact.id
      });
    }
  }

  // If TenantClient doesn't exist, create it
  if (!tenantClient) {
    tenantClient = await db.tenantClient.create({
      data: {
        userId: user.id,
        tenantId: tenantId,
        clientType: clientType,
        details: {
          crmContactId: contact.id,
          phone: contact.phonePrimary,
          source: 'crm_contact',
          autoCreated: true,
          createdFromLeaseForm: true
        }
      },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            avatarUrl: true
          }
        }
      }
    });

    logger.info('TenantClient created from CRM contact', {
      tenantClientId: tenantClient.id,
      userId: user.id,
      contactId: contact.id,
      clientType: clientType
    });
  }

  return {
    tenantClient,
    isNewUser,
    passwordResetToken,
    user: tenantClient.user
  };
}

// --- Lot G : logo d'agence -------------------------------------------------

const LOGO_ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_SIZE_BYTES = 2 * 1024 * 1024;

/**
 * Enregistre le logo d'une agence et met a jour `Tenant.logoUrl`.
 *
 * Chemin de stockage : `uploads/properties/agency-logos/<tenantId>/<fichier>`.
 * Un logo doit etre PUBLIC (affiche sans authentification sur la vitrine, le
 * portail, l'e-mail...). `middleware/uploads-access-middleware.ts` (hors
 * territoire de cet agent, lecture seule) classe `properties/<X>/<...>` comme
 * public tant que le second segment n'est pas `documents` — c'est le cas ici
 * (`agency-logos`), donc AUCUNE modification de ce middleware n'est
 * necessaire. Une racine dediee (`tenants/<tenantId>/logo/...`) serait plus
 * lisible mais demanderait d'y ajouter un cas ; voir le rapport de l'agent
 * pour le detail exact du changement si ce choix est reconsidere.
 */
export async function uploadTenantLogo(tenantId: string, file: Express.Multer.File, actorUserId?: string) {
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) {
    throw new NotFoundError('Agence introuvable.');
  }

  if (!file.mimetype || !LOGO_ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    throw new BadRequestError('Logo invalide : formats acceptés PNG, JPEG ou WebP (SVG refusé).');
  }
  if (file.size > LOGO_MAX_SIZE_BYTES) {
    throw new BadRequestError('Logo trop volumineux : 2 Mo maximum.');
  }

  // Le contenu doit être une vraie image du type déclaré (un HTML ou un SVG
  // déclaré image/png est refusé) ; l'extension vient du type réel détecté,
  // jamais de `originalname`. Contrôle avant toute écriture disque.
  const { extension: fileExtension } = assertUploadMatchesDeclaredType(file, {
    allowedKinds: ['png', 'jpg', 'webp'],
    message: 'Logo invalide : le contenu du fichier ne correspond pas à son type (PNG, JPEG ou WebP).'
  });

  const uploadDir = path.join(getUploadsRoot(env.UPLOADS_DIR), 'properties', 'agency-logos', tenantId);
  await fs.mkdir(uploadDir, { recursive: true });
  const fileName = `${crypto.randomUUID()}${fileExtension}`;

  await fs.writeFile(path.join(uploadDir, fileName), file.buffer);

  const logoUrl = `/uploads/properties/agency-logos/${tenantId}/${fileName}`;

  await prisma.tenant.update({ where: { id: tenantId }, data: { logoUrl } });

  logger.info('Tenant logo uploaded', { tenantId, fileName });

  if (actorUserId) {
    logAuditEvent({
      actorUserId,
      tenantId,
      actionKey: AuditActionKey.TENANT_UPDATED,
      entityType: 'Tenant',
      entityId: tenantId,
      payload: { logoUploaded: true }
    });
  }

  return { logoUrl };
}
