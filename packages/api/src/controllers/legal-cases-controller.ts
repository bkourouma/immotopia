import { asyncHandler, AppError } from '../middleware/error-middleware';

/**
 * Spec 053 (fin de bail, congés, sortie et expulsion) — contracts.md §4.
 *
 * Squelette du lot 0 : chaque handler répond 501 `NOT_IMPLEMENTED`. Le lot 3
 * remplit ces handlers sans changer leurs noms ni rouvrir `routes/legal-cases-routes.ts`.
 */
const notImplemented = () =>
  asyncHandler(async (_req, _res) => {
    throw new AppError('Fonction non disponible.', 501, 'NOT_IMPLEMENTED');
  });

export const listLegalCasesHandler = notImplemented();
export const openLegalCaseHandler = notImplemented();
export const getLegalCaseHandler = notImplemented();
export const updateLegalCaseHandler = notImplemented();
export const updateLegalCaseStepHandler = notImplemented();
export const recordOwnerConsentHandler = notImplemented();
export const createLegalHearingHandler = notImplemented();
export const updateLegalHearingHandler = notImplemented();
export const createLegalCostHandler = notImplemented();
export const updateLegalCostHandler = notImplemented();
export const deleteLegalCostHandler = notImplemented();
export const closeLegalCaseHandler = notImplemented();
export const getLegalCaseJournalHandler = notImplemented();
export const getLegalProcedureReferenceHandler = notImplemented();
export const createPaymentPlanHandler = notImplemented();
export const listPaymentPlansHandler = notImplemented();
export const updatePaymentPlanHandler = notImplemented();
export const listLegalPartnersHandler = notImplemented();
export const createLegalPartnerHandler = notImplemented();
export const updateLegalPartnerHandler = notImplemented();
export const startOccupancyIndemnityHandler = notImplemented();
export const stopOccupancyIndemnityHandler = notImplemented();
