import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Spec 053 (fin de bail, congés, sortie et expulsion) — contracts.md §8.
 *
 * Squelette du lot 0 : chaque handler répond 501 `NOT_IMPLEMENTED`. Le lot 8
 * remplit ces handlers sans changer leurs noms ni rouvrir `routes/lease-endings-insights-routes.ts`.
 */
const notImplemented = () =>
  asyncHandler(async (_req, _res) => {
    throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
  });

export const getLeaseEndingsCalendarHandler = notImplemented();
export const getLeaseEndingsCalendarIcsHandler = notImplemented();
export const getLeaseEndingsIndicatorsHandler = notImplemented();
export const setEarlyRelistingHandler = notImplemented();
export const clearEarlyRelistingHandler = notImplemented();
