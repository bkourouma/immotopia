import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Spec 053 (fin de bail, congés, sortie et expulsion) — contracts.md §10 (portails locataire et propriétaire).
 *
 * Squelette du lot 0 : chaque handler répond 501 `NOT_IMPLEMENTED`. Le lot 7
 * remplit ces handlers sans changer leurs noms ni rouvrir `routes/tenant-portal-lease-ending-routes.ts et owner-portal-lease-ending-routes.ts`.
 */
const notImplemented = () =>
  asyncHandler(async (_req, _res) => {
    throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
  });

export const getTenantLeaseEndingHandler = notImplemented();
export const submitTenantNoticeHandler = notImplemented();
export const downloadTenantLeaseEndingDocumentHandler = notImplemented();
export const listOwnerLeaseEndingsHandler = notImplemented();
export const submitOwnerInstructionHandler = notImplemented();
export const listOwnerLegalCasesHandler = notImplemented();
export const getOwnerLegalCaseHandler = notImplemented();
export const submitOwnerConsentHandler = notImplemented();
export const downloadOwnerLeaseEndingDocumentHandler = notImplemented();
