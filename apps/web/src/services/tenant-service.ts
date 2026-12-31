import apiClient from '../utils/api-client';
import { isImpersonationActive } from '../utils/impersonation-state';

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  /** Type de l'espace, renvoyé par le serveur (`PARTICULIER` : espace personnel en libre-service). */
  type?: 'AGENCY' | 'OPERATOR' | 'PARTICULIER';
  legalName?: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  contactEmail?: string;
  contactPhone?: string;
  country?: string;
  city?: string;
  timeZone?: string;
  address?: string;
  brandingPrimaryColor?: string;
  subdomain?: string;
  customDomain?: string;
  website?: string;
  lastActivityAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TenantFilters {
  status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  type?: string;
  plan?: string;
  module?: string;
  search?: string;
  /** Seulement les agences dont une capacité atteint 80 % de sa limite (calculé par l'API, avant la pagination). */
  nearLimit?: boolean;
  page?: number;
  limit?: number;
}

/**
 * Contrat exact de `GET /api/admin/tenants/:id/stats`
 * (packages/api/src/services/tenant-service.ts, `getTenantStats`) : cette
 * interface décrivait un contrat imaginé (totalProperties/totalClients/…) qui
 * ne correspondait à aucun champ réellement renvoyé — l'onglet Statistiques
 * de la fiche agence affichait quatre valeurs vides (BUG-2026-09-28-001).
 */
export interface TenantStats {
  collaboratorCount: number;
  activeCollaborators: number;
  disabledCollaborators: number;
  /** Codes bruts (`MODULE_AGENCY`, …) : passer par un libellé métier à l'affichage. */
  enabledModules?: TenantModuleKey[];
  /** Absent, comme `enabledModules`, si l'appelant n'a pas le droit de le lire. */
  subscription?: {
    /** `null` pour une agence créée avec des packs (planKey déprécié). */
    plan: TenantPlanKey | null;
    status: string;
    billingCycle: TenantBillingCycle;
  } | null;
  lastLoginAt: string | null;
}

/** Offre d'abonnement proposée à la création d'une agence. */
export type TenantPlanKey = 'BASIC' | 'PRO' | 'ELITE';
export type TenantBillingCycle = 'MONTHLY' | 'ANNUAL';
export type TenantModuleKey = 'MODULE_AGENCY' | 'MODULE_SYNDIC' | 'MODULE_PROMOTER' | 'MODULE_PATRIMOINE';

/**
 * Élément souscrit à la création (abonnements par packs, vague 2) : code du
 * catalogue (`AGENCE`, `SYNDIC`, `PROMOTEUR`, `INTEGRE`, `EXT_LOTS_10`,
 * `EXT_COPRO`, `EXT_CHANTIER`, `SETUP_<PACK>`) et quantité (1 par défaut côté API).
 */
export interface ProvisionTenantItem {
  code: string;
  quantity?: number;
}

/** Corps de `POST /api/admin/tenants` — création d'agence en un clic (lot F, puis packs en vague 2). */
export interface ProvisionTenantPayload {
  name: string;
  adminFullName: string;
  adminEmail: string;
  /**
   * Format de référence (docs/architecture/PLAN-ABONNEMENTS.md §9) : packs et
   * extensions du catalogue. Prioritaire sur `planKey`/`modules` quand fourni.
   */
  items?: ProvisionTenantItem[];
  planKey?: TenantPlanKey;
  billingCycle?: TenantBillingCycle;
  type?: 'AGENCY' | 'OPERATOR' | 'PARTICULIER';
  modules?: TenantModuleKey[];
  legalName?: string;
  contactEmail?: string;
  contactPhone?: string;
  country?: string;
  city?: string;
  address?: string;
  website?: string;
  /** Couleur `#RRGGBB`. */
  brandingPrimaryColor?: string;
}

export interface ProvisionTenantResult {
  tenant: {
    id: string;
    name: string;
    slug: string;
    type: string;
    status: string;
  };
  modules: string[];
  subscription: {
    planKey: string | null;
    billingCycle: string;
    status: string;
    currentPeriodEnd: string;
    /** Fin de l'essai d'un mois (D8), nul hors essai. */
    trialEndsAt?: string | null;
    /** Packs et extensions effectivement souscrits (vague 2). */
    items?: ProvisionTenantItem[];
  };
  admin: {
    userId: string;
    email: string;
    fullName: string;
    /** `true` si l'e-mail correspondait déjà à un compte (rattaché à cette agence en plus des autres). */
    existingUser: boolean;
  };
  invitation: {
    id: string;
    expiresAt: string;
    acceptUrl: string;
  };
  emailSent: boolean;
  /** Rejeu : l'agence existait déjà, l'invitation n'a pas été régénérée (`acceptUrl` vide). */
  alreadyExisted?: boolean;
}

export interface ProvisionTenantResponse {
  success: boolean;
  data: ProvisionTenantResult;
  message?: string;
  errors?: Array<{ field?: string; message?: string }>;
}

export interface ResendInvitationResult {
  acceptUrl?: string;
  emailSent?: boolean;
}

export interface ResendInvitationResponse {
  success: boolean;
  data: ResendInvitationResult;
  message?: string;
}

export interface UpdateTenantRequest {
  name?: string;
  legalName?: string;
  contactEmail?: string;
  contactPhone?: string;
  country?: string;
  city?: string;
  timeZone?: string;
  address?: string;
  brandingPrimaryColor?: string;
  subdomain?: string;
  customDomain?: string;
  website?: string;
  status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
}

export interface TenantListResponse {
  success: boolean;
  data: {
    tenants: Tenant[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  };
}

export interface TenantResponse {
  success: boolean;
  data: Tenant;
}

export interface TenantStatsResponse {
  success: boolean;
  data: TenantStats;
}

// List all tenants (admin only)
export async function listTenants(filters?: TenantFilters): Promise<TenantListResponse> {
  const response = await apiClient.get('/admin/tenants', { params: filters });
  return response.data;
}

// Get tenant by ID (public endpoint, no admin required)
export async function getTenant(tenantId: string): Promise<TenantResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}`);
  return response.data;
}

// Get tenant by ID (admin only)
export async function getTenantAdmin(tenantId: string): Promise<TenantResponse> {
  const response = await apiClient.get(`/admin/tenants/${tenantId}`);
  return response.data;
}

/**
 * Crée une agence prête à l'emploi en une seule opération : agence active,
 * modules, abonnement, socle comptable et administrateur invité (lot F,
 * `POST /api/admin/tenants`).
 *
 * `idempotencyKey` doit être générée UNE FOIS par ouverture du formulaire de
 * création (pas à chaque envoi) : un double clic pendant que la première
 * requête est en vol renvoie alors le même résultat au lieu de créer une
 * seconde agence.
 */
export async function provisionTenant(
  payload: ProvisionTenantPayload,
  idempotencyKey: string
): Promise<ProvisionTenantResponse> {
  const response = await apiClient.post('/admin/tenants', payload, {
    headers: { 'Idempotency-Key': idempotencyKey }
  });
  return response.data;
}

/** Renvoie l'invitation de l'administrateur d'une agence tout juste créée. */
export async function resendInvitation(tenantId: string, invitationId: string): Promise<ResendInvitationResponse> {
  const response = await apiClient.post(`/tenants/${tenantId}/users/invitations/${invitationId}/resend`);
  return response.data;
}

// Update tenant (admin only)
export async function updateTenant(tenantId: string, data: UpdateTenantRequest): Promise<TenantResponse> {
  const response = await apiClient.patch(`/admin/tenants/${tenantId}`, data);
  return response.data;
}

// Update tenant (self - for tenant members)
export async function updateTenantSelf(
  tenantId: string,
  data: Omit<UpdateTenantRequest, 'status' | 'subdomain' | 'customDomain'>
): Promise<TenantResponse> {
  const response = await apiClient.patch(`/tenants/${tenantId}`, data);
  return response.data;
}

// Suspend tenant (admin only)
export async function suspendTenant(tenantId: string): Promise<TenantResponse> {
  const response = await apiClient.post(`/admin/tenants/${tenantId}/suspend`);
  return response.data;
}

// Activate tenant (admin only)
export async function activateTenant(tenantId: string): Promise<TenantResponse> {
  const response = await apiClient.post(`/admin/tenants/${tenantId}/activate`);
  return response.data;
}

export interface TenantInvitationLink {
  acceptUrl: string;
  email: string;
  expiresAt: string;
  invitationId: string;
}

// Regenere le lien d'invitation en attente de l'agence (super-admin, aucun e-mail envoye).
export async function getTenantInvitationLink(tenantId: string): Promise<TenantInvitationLink> {
  const response = await apiClient.post(`/admin/tenants/${tenantId}/invitation-link`, {});
  return response.data.data;
}

// Get tenant statistics
export async function getTenantStats(tenantId: string): Promise<TenantStatsResponse> {
  const response = await apiClient.get(`/admin/tenants/${tenantId}/stats`);
  return response.data;
}

/** Client de l'agence, tel que `GET /tenants/:id/clients` le rend pour une liste de choix. */
export interface TenantClient {
  id: string;
  userId: string;
  clientType: 'OWNER' | 'RENTER' | 'BUYER' | 'CO_OWNER';
  user: {
    id: string;
    email: string;
    fullName: string | null;
  };
}

export interface TenantClientsResponse {
  success: boolean;
  data: TenantClient[];
}

// Clients de l'agence. Refusé (403) sans droit d'écriture sur un bien, une vente ou un bail.
export async function getTenantClients(tenantId: string): Promise<TenantClientsResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/clients`);
  return response.data;
}

/**
 * Rattrape les propriétaires : crée le client Propriétaire de chaque contact
 * CRM au rôle Propriétaire qui n'en a pas encore (idempotent). Écriture, donc
 * POST explicite — jamais dans la lecture de la liste.
 */
export async function syncOwnerClients(tenantId: string): Promise<{ examined: number; created: number }> {
  const response = await apiClient.post(`/tenants/${tenantId}/clients/sync-owners`);
  return response.data.data;
}

/**
 * Propriétaires de l'agence (clients de type OWNER), rattrapage compris : une
 * seule source pour le vendeur d'un mandat, le propriétaire d'un bien (création
 * et modification) et l'indivision. Un échec du rattrapage ne masque pas la
 * liste : on lit alors ce qui existe.
 *
 * Pendant un accès support (lecture seule), le rattrapage n'est pas envoyé :
 * c'est une écriture que personne n'a demandée, refusée en 403 avec une
 * notification et une ligne « Refusée » au journal (BUG-2026-11-30-001).
 */
export async function getOwnerClients(tenantId: string): Promise<TenantClient[]> {
  if (!isImpersonationActive()) {
    try {
      await syncOwnerClients(tenantId);
    } catch (error) {
      console.error('Owner clients sync failed:', error);
    }
  }
  const response = await getTenantClients(tenantId);
  return (response.data ?? []).filter(client => client.clientType === 'OWNER');
}
