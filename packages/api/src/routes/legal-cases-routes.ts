import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission, requireAllPermissions } from '../middleware/rbac-middleware';
import {
  listLegalCasesHandler,
  openLegalCaseHandler,
  getLegalCaseHandler,
  updateLegalCaseHandler,
  updateLegalCaseStepHandler,
  recordOwnerConsentHandler,
  createLegalHearingHandler,
  updateLegalHearingHandler,
  createLegalCostHandler,
  updateLegalCostHandler,
  deleteLegalCostHandler,
  closeLegalCaseHandler,
  getLegalCaseJournalHandler,
  getLegalProcedureReferenceHandler,
  createPaymentPlanHandler,
  listPaymentPlansHandler,
  updatePaymentPlanHandler,
  listLegalPartnersHandler,
  createLegalPartnerHandler,
  updateLegalPartnerHandler,
  startOccupancyIndemnityHandler,
  stopOccupancyIndemnityHandler
} from '../controllers/legal-cases-controller';

/**
 * Contentieux, intervenants, échéancier et indemnité d'occupation — spec 053, contracts.md §4 (contrôleur : lot 3).
 *
 * Routes FIGÉES au lot 0 : le lot 3 ne remplit que les handlers de
 * `controllers/legal-cases-controller.ts`. Gardes posés avec leur chemin, jamais en
 * `router.use` nu : ce routeur est monté sur `/api` tout entier.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const guardAll = (permissions: string[]) => [authenticate, requireTenantAccess, requireAllPermissions(permissions)];
const R = '/tenants/:tenantId/rental';

router.get(`${R}/legal-cases`, ...guard('RENTAL_LITIGATION_VIEW'), listLegalCasesHandler);
router.post(`${R}/leases/:leaseId/legal-cases`, ...guard('RENTAL_LITIGATION_MANAGE'), openLegalCaseHandler);
router.get(`${R}/legal-cases/:caseId`, ...guard('RENTAL_LITIGATION_VIEW'), getLegalCaseHandler);
router.patch(`${R}/legal-cases/:caseId`, ...guard('RENTAL_LITIGATION_MANAGE'), updateLegalCaseHandler);
router.patch(
  `${R}/legal-cases/:caseId/steps/:stepCode`,
  ...guard('RENTAL_LITIGATION_MANAGE'),
  updateLegalCaseStepHandler
);
router.post(`${R}/legal-cases/:caseId/owner-consent`, ...guard('RENTAL_LITIGATION_MANAGE'), recordOwnerConsentHandler);
router.post(`${R}/legal-cases/:caseId/hearings`, ...guard('RENTAL_LITIGATION_MANAGE'), createLegalHearingHandler);
router.patch(
  `${R}/legal-cases/:caseId/hearings/:hearingId`,
  ...guard('RENTAL_LITIGATION_MANAGE'),
  updateLegalHearingHandler
);
router.post(`${R}/legal-cases/:caseId/costs`, ...guard('RENTAL_LITIGATION_MANAGE'), createLegalCostHandler);
router.patch(`${R}/legal-cases/:caseId/costs/:costId`, ...guard('RENTAL_LITIGATION_MANAGE'), updateLegalCostHandler);
router.delete(`${R}/legal-cases/:caseId/costs/:costId`, ...guard('RENTAL_LITIGATION_MANAGE'), deleteLegalCostHandler);
router.post(`${R}/legal-cases/:caseId/close`, ...guard('RENTAL_LITIGATION_MANAGE'), closeLegalCaseHandler);
router.get(`${R}/legal-cases/:caseId/journal`, ...guard('RENTAL_LITIGATION_VIEW'), getLegalCaseJournalHandler);
router.get(`${R}/legal-procedure-reference`, ...guard('RENTAL_LITIGATION_VIEW'), getLegalProcedureReferenceHandler);
router.post(`${R}/leases/:leaseId/payment-plans`, ...guard('RENTAL_LITIGATION_MANAGE'), createPaymentPlanHandler);
router.get(`${R}/leases/:leaseId/payment-plans`, ...guard('RENTAL_LITIGATION_VIEW'), listPaymentPlansHandler);
router.patch(`${R}/payment-plans/:planId`, ...guard('RENTAL_LITIGATION_MANAGE'), updatePaymentPlanHandler);
router.get(`${R}/legal-partners`, ...guard('RENTAL_LITIGATION_VIEW'), listLegalPartnersHandler);
router.post(`${R}/legal-partners`, ...guard('RENTAL_LITIGATION_MANAGE'), createLegalPartnerHandler);
router.patch(`${R}/legal-partners/:partnerId`, ...guard('RENTAL_LITIGATION_MANAGE'), updateLegalPartnerHandler);
router.post(
  `${R}/leases/:leaseId/occupancy-indemnity`,
  ...guardAll(['RENTAL_LEASES_EDIT', 'RENTAL_INSTALLMENTS_GENERATE']),
  startOccupancyIndemnityHandler
);
router.delete(
  `${R}/leases/:leaseId/occupancy-indemnity`,
  ...guardAll(['RENTAL_LEASES_EDIT', 'RENTAL_INSTALLMENTS_GENERATE']),
  stopOccupancyIndemnityHandler
);

export default router;
