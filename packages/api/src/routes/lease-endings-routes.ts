import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission } from '../middleware/rbac-middleware';
import {
  bulkUpdateEndingTermsHandler,
  getLeaseEndingCountersHandler,
  getLeaseEndingSettingsHandler,
  getLeaseEndingTermsHandler,
  listLeaseEndingsHandler,
  updateLeaseEndingSettingsHandler,
  updateLeaseEndingTermsHandler
} from '../controllers/lease-endings-controller';

/**
 * Fins de bail — spec 053, lot 0 (câblage) ; contrôleur propriété du lot 1.
 * Contrat : specs/053-fin-de-bail-expulsion/contracts.md §1.
 *
 * Routes FIGÉES au lot 0 : les lots suivants ne rouvrent pas ce fichier, ils
 * remplissent `controllers/lease-endings-controller.ts`. Gardes posés avec leur chemin, jamais
 * en `router.use` nu : ce routeur est monté sur `/api` tout entier. Chemins
 * statiques déclarés AVANT les chemins paramétrés qui pourraient les masquer.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const R = '/tenants/:tenantId/rental';

router.get(`${R}/lease-endings`, ...guard('RENTAL_LEASES_VIEW'), listLeaseEndingsHandler);
router.get(`${R}/lease-endings/counters`, ...guard('RENTAL_LEASES_VIEW'), getLeaseEndingCountersHandler);
router.post(`${R}/leases/ending-terms/bulk`, ...guard('RENTAL_LEASES_EDIT'), bulkUpdateEndingTermsHandler);
router.get(`${R}/leases/:leaseId/ending-terms`, ...guard('RENTAL_LEASES_VIEW'), getLeaseEndingTermsHandler);
router.patch(`${R}/leases/:leaseId/ending-terms`, ...guard('RENTAL_LEASES_EDIT'), updateLeaseEndingTermsHandler);
router.get(`${R}/settings/lease-endings`, ...guard('RENTAL_LEASES_VIEW'), getLeaseEndingSettingsHandler);
router.put(`${R}/settings/lease-endings`, ...guard('RENTAL_LEASES_ARCHIVE'), updateLeaseEndingSettingsHandler);

export default router;
