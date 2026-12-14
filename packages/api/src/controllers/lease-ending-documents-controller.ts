import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Spec 053 (fin de bail, congés, sortie et expulsion) — contracts.md §5.2.
 *
 * Squelette du lot 0 : chaque handler répond 501 `NOT_IMPLEMENTED`. Le lot 5
 * remplit ces handlers sans changer leurs noms ni rouvrir `routes/lease-ending-documents-routes.ts`.
 */
const notImplemented = () =>
  asyncHandler(async (_req, _res) => {
    throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
  });

export const generateLeaseEndingDocumentHandler = notImplemented();
export const generateLeaseEndingDocumentsBulkHandler = notImplemented();
export const listLeaseEndingDocumentTypesHandler = notImplemented();
