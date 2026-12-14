import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Dossier de sortie — spec 053, lot 4 (contrats : contracts.md §3).
 *
 * SQUELETTE du lot 0 : chaque handler répond 501. Le lot 4 remplit les
 * corps ; les noms exportés sont figés (le routeur les importe tels quels).
 */
const notImplemented = (): never => {
  throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
};

export const listExitsHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const getLeaseExitHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const openLeaseExitHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const updateExitHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const updateExitStepHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const recordKeysHandoverHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const lockFinalStatementHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const refundDepositHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const completeExitHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const cancelExitHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});
