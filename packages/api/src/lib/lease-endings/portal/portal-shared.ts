/**
 * Éléments communs des portails locataire et propriétaire pour la fin de bail
 * (spec 053, lot 7, contracts.md §10).
 *
 * Le contexte d'un portail vient de `req.tenantPortal` / `req.ownerPortal`
 * (middlewares d'accès), jamais d'un identifiant libre du client. Les liens de
 * téléchargement sont des chemins relatifs à `/api` vers les routes authentifiées
 * du lot : jamais un chemin disque ni un `/uploads/...`.
 */

/** Contexte du portail locataire (agence, locataire et bail du contexte d'accès). */
export interface TenantPortalCtx {
  tenantId: string;
  tenantClientId: string;
  leaseId: string;
  /** Compte connecté (`req.user.userId`). */
  userId: string;
  /** Bail terminé ou suspendu : consultation seule. */
  readOnly: boolean;
}

/** Contexte du portail propriétaire : biens du périmètre, dans l'agence résolue. */
export interface OwnerPortalCtx {
  tenantId: string;
  tenantClientId: string;
  propertyIds: string[];
  /** Compte connecté (`req.user.userId`). */
  userId: string;
}

export interface PortalDocumentLink {
  documentId: string;
  downloadPath: string;
}

export function tenantDocumentLink(documentId: string): PortalDocumentLink {
  return { documentId, downloadPath: `/portal/tenant/lease-ending/documents/${documentId}/download` };
}

export function ownerDocumentLink(documentId: string): PortalDocumentLink {
  return { documentId, downloadPath: `/portal/owner/lease-ending/documents/${documentId}/download` };
}
