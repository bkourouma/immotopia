import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission, requireAllPermissions } from '../middleware/rbac-middleware';
import {
  cancelExitHandler,
  completeExitHandler,
  getLeaseExitHandler,
  listExitsHandler,
  lockFinalStatementHandler,
  openLeaseExitHandler,
  recordKeysHandoverHandler,
  refundDepositHandler,
  updateExitHandler,
  updateExitStepHandler
} from '../controllers/lease-exit-controller';

/**
 * Dossier de sortie — spec 053, lot 0 (câblage) ; contrôleur propriété du lot 4.
 * Contrat : specs/053-fin-de-bail-expulsion/contracts.md §3.
 *
 * Routes FIGÉES au lot 0 : les lots suivants ne rouvrent pas ce fichier, ils
 * remplissent `controllers/lease-exit-controller.ts`. Gardes posés avec leur chemin, jamais
 * en `router.use` nu : ce routeur est monté sur `/api` tout entier. Chemins
 * statiques déclarés AVANT les chemins paramétrés qui pourraient les masquer.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const guardAll = (permissions: string[]) => [authenticate, requireTenantAccess, requireAllPermissions(permissions)];
const R = '/tenants/:tenantId/rental';

router.get(`${R}/exits`, ...guard('RENTAL_LEASES_VIEW'), listExitsHandler);
router.get(`${R}/leases/:leaseId/exit`, ...guard('RENTAL_LEASES_VIEW'), getLeaseExitHandler);
router.post(`${R}/leases/:leaseId/exit`, ...guard('RENTAL_LEASES_EDIT'), openLeaseExitHandler);
router.patch(`${R}/exits/:exitId`, ...guard('RENTAL_LEASES_EDIT'), updateExitHandler);
router.patch(`${R}/exits/:exitId/steps/:stepCode`, ...guard('RENTAL_LEASES_EDIT'), updateExitStepHandler);
router.post(`${R}/exits/:exitId/keys-handover`, ...guard('RENTAL_LEASES_EDIT'), recordKeysHandoverHandler);
router.post(`${R}/exits/:exitId/final-statement/lock`, ...guard('RENTAL_LEASES_EDIT'), lockFinalStatementHandler);
router.post(
  `${R}/exits/:exitId/deposit-refund`,
  ...guardAll(['RENTAL_LEASES_EDIT', 'RENTAL_DEPOSITS_EDIT']),
  refundDepositHandler
);
router.post(`${R}/exits/:exitId/complete`, ...guard('RENTAL_LEASES_EDIT'), completeExitHandler);
router.post(`${R}/exits/:exitId/cancel`, ...guard('RENTAL_LEASES_EDIT'), cancelExitHandler);

export default router;
