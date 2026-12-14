import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Fins de bail — spec 053, lot 1 (contrats : contracts.md §1).
 *
 * SQUELETTE du lot 0 : chaque handler répond 501. Le lot 1 remplit les
 * corps ; les noms exportés sont figés (le routeur les importe tels quels).
 */
const notImplemented = (): never => {
  throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
};

export const listLeaseEndingsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const getLeaseEndingCountersHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const bulkUpdateEndingTermsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const getLeaseEndingTermsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const updateLeaseEndingTermsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const getLeaseEndingSettingsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const updateLeaseEndingSettingsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});
