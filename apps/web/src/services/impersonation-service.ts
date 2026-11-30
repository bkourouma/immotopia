import apiClient from '../utils/api-client';

/**
 * Accès support du super-administrateur (`/admin/impersonation`) : se
 * connecter, en lecture seule et pour 30 minutes, au compte d'un utilisateur
 * d'agence ou d'un client de portail.
 */

export type ImpersonationTargetKind = 'MEMBER' | 'TENANT_CLIENT' | 'OWNER' | 'COOWNER';

export interface ImpersonationTarget {
  userId: string;
  email: string;
  fullName: string | null;
  kind: ImpersonationTargetKind;
  roleLabel: string | null;
  isActive: boolean;
  canImpersonate: boolean;
  reason?: string;
}

export interface StartImpersonationResult {
  sessionId: string;
  expiresAt: string;
  target: { id: string; email: string; fullName: string | null; kind: ImpersonationTargetKind };
}

/** Longueur du motif, alignée sur l'API. */
export const IMPERSONATION_REASON_MIN = 10;
export const IMPERSONATION_REASON_MAX = 500;

export async function listImpersonationTargets(tenantId: string): Promise<ImpersonationTarget[]> {
  const response = await apiClient.get('/admin/impersonation/targets', { params: { tenantId } });
  return Array.isArray(response.data?.data) ? response.data.data : [];
}

export async function startImpersonation(input: {
  targetUserId: string;
  tenantId: string;
  reason: string;
}): Promise<StartImpersonationResult> {
  const response = await apiClient.post('/admin/impersonation', input);
  return response.data.data;
}

/** Page d'accueil que l'application donne à ce type de compte. */
export function homePathForKind(kind: ImpersonationTargetKind): string {
  switch (kind) {
    case 'TENANT_CLIENT':
      return '/tenant';
    case 'OWNER':
      return '/owner';
    case 'COOWNER':
      return '/copropriete';
    default:
      // Membre d'agence : le tableau de bord, qui résout l'agence active
      // (posée par AuthContext depuis `impersonation.tenantId`).
      return '/dashboard';
  }
}
