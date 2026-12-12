import apiClient from '../utils/api-client';

/**
 * Profils d'utilisateurs d'une agence (contrat `contrat-api.md` §3).
 * Profils standards (plateforme) + profils personnalisés de l'agence.
 */
export interface TenantRoleSummary {
  id: string;
  /** Clé technique ; jamais affichée pour un profil personnalisé. */
  key: string;
  name: string;
  description: string | null;
  /** `true` = créé par l'agence. */
  isCustom: boolean;
  permissionCount: number;
  /** Collaborateurs de CETTE agence qui portent le profil. */
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TenantRoleDetail extends TenantRoleSummary {
  /** Triées. */
  permissionKeys: string[];
}

export interface AssignablePermission {
  key: string;
  description: string | null;
}

export interface TenantRoleInput {
  /** 2 à 60 caractères après trim. */
  name: string;
  /** 500 caractères au plus. */
  description?: string | null;
  /** Au moins une, sans doublon, toutes dans le catalogue attribuable. */
  permissionKeys: string[];
}

export type TenantRoleUpdate = Partial<TenantRoleInput>;

/** Profils standards puis personnalisés, tels que l'API les ordonne. */
export async function listTenantRoles(tenantId: string): Promise<TenantRoleSummary[]> {
  const response = await apiClient.get(`/tenants/${encodeURIComponent(tenantId)}/roles`);
  return response.data.data;
}

/** Catalogue des droits attribuables par l'agence (`TENANT_ROLES_MANAGE`). */
export async function listAssignablePermissions(tenantId: string): Promise<AssignablePermission[]> {
  const response = await apiClient.get(`/tenants/${encodeURIComponent(tenantId)}/roles/permissions`);
  return response.data.data;
}

export async function getTenantRole(tenantId: string, roleId: string): Promise<TenantRoleDetail> {
  const response = await apiClient.get(`/tenants/${encodeURIComponent(tenantId)}/roles/${encodeURIComponent(roleId)}`);
  return response.data.data;
}

export async function createTenantRole(tenantId: string, input: TenantRoleInput): Promise<TenantRoleDetail> {
  const response = await apiClient.post(`/tenants/${encodeURIComponent(tenantId)}/roles`, input);
  return response.data.data;
}

/** `permissionKeys` REMPLACE la liste ; au moins un champ présent. */
export async function updateTenantRole(
  tenantId: string,
  roleId: string,
  input: TenantRoleUpdate
): Promise<TenantRoleDetail> {
  const response = await apiClient.patch(
    `/tenants/${encodeURIComponent(tenantId)}/roles/${encodeURIComponent(roleId)}`,
    input
  );
  return response.data.data;
}

/** Refusé (409) tant que le profil est porté par un membre ou cité par une invitation en attente. */
export async function deleteTenantRole(tenantId: string, roleId: string): Promise<void> {
  await apiClient.delete(`/tenants/${encodeURIComponent(tenantId)}/roles/${encodeURIComponent(roleId)}`);
}

/** Réserve de packs pour les profils personnalisés (contrat §3 bis). */
export interface TenantRoleCapabilities {
  /** `false` = le pack de l'agence ne comprend pas les profils personnalisés. */
  customRolesAvailable: boolean;
  /** Noms affichables des packs qui les comprennent. */
  includedInPacks: string[];
  customRoleCount: number;
  maxCustomRoles: number;
}

export async function getTenantRoleCapabilities(tenantId: string): Promise<TenantRoleCapabilities> {
  const response = await apiClient.get(`/tenants/${encodeURIComponent(tenantId)}/roles/capabilities`);
  return response.data.data;
}
