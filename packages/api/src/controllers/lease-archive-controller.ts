import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Clôture, archivage, réouverture, export — spec 053, lot 6 (contrats : contracts.md §7).
 *
 * SQUELETTE du lot 0 : chaque handler répond 501. Le lot 6 remplit les
 * corps ; les noms exportés sont figés (le routeur les importe tels quels).
 */
const notImplemented = (): never => {
  throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
};

export const listRetentionHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const getClosureCheckHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const closeLeaseHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const archiveLeaseHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const unarchiveLeaseHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const reopenLeaseHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const exportLeaseDossierHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});
