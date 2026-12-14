import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Congés et préavis, registre — spec 053, lot 2 (contrats : contracts.md §2).
 *
 * SQUELETTE du lot 0 : chaque handler répond 501. Le lot 2 remplit les
 * corps ; les noms exportés sont figés (le routeur les importe tels quels).
 */
const notImplemented = (): never => {
  throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
};

export const listNoticesHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const listLeaseNoticesHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const createLeaseNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const checkLeaseNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const getNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const updateNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const notifyNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const contestNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const withdrawNoticeHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});

export const makeNoticeEffectiveHandler = asyncHandler(async (_req, _res) => {
  notImplemented();
});
