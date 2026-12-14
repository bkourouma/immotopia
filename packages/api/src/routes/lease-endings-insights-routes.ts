import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission, requireAllPermissions } from '../middleware/rbac-middleware';
import {
  getLeaseEndingsCalendarHandler,
  getLeaseEndingsCalendarIcsHandler,
  getLeaseEndingsIndicatorsHandler,
  setEarlyRelistingHandler,
  clearEarlyRelistingHandler
} from '../controllers/lease-endings-insights-controller';

/**
 * Calendrier, indicateurs et remise en location anticipée — spec 053, contracts.md §8 (contrôleur : lot 8).
 *
 * Routes FIGÉES au lot 0 : le lot 8 ne remplit que les handlers de
 * `controllers/lease-endings-insights-controller.ts`. Gardes posés avec leur chemin, jamais en
 * `router.use` nu : ce routeur est monté sur `/api` tout entier.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const guardAll = (permissions: string[]) => [authenticate, requireTenantAccess, requireAllPermissions(permissions)];
const R = '/tenants/:tenantId/rental';

router.get(`${R}/lease-endings/calendar`, ...guard('RENTAL_LEASES_VIEW'), getLeaseEndingsCalendarHandler);
router.get(`${R}/lease-endings/calendar.ics`, ...guard('RENTAL_LEASES_VIEW'), getLeaseEndingsCalendarIcsHandler);
router.get(`${R}/lease-endings/indicators`, ...guard('RENTAL_LEASES_VIEW'), getLeaseEndingsIndicatorsHandler);
router.post(
  `${R}/leases/:leaseId/early-relisting`,
  ...guardAll(['RENTAL_LEASES_EDIT', 'PROPERTIES_EDIT']),
  setEarlyRelistingHandler
);
router.delete(
  `${R}/leases/:leaseId/early-relisting`,
  ...guardAll(['RENTAL_LEASES_EDIT', 'PROPERTIES_EDIT']),
  clearEarlyRelistingHandler
);

export default router;
