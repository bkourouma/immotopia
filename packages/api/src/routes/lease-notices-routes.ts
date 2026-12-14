import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission } from '../middleware/rbac-middleware';
import {
  checkLeaseNoticeHandler,
  contestNoticeHandler,
  createLeaseNoticeHandler,
  getNoticeHandler,
  listLeaseNoticesHandler,
  listNoticesHandler,
  makeNoticeEffectiveHandler,
  notifyNoticeHandler,
  updateNoticeHandler,
  withdrawNoticeHandler
} from '../controllers/lease-notices-controller';

/**
 * Congés et préavis, registre — spec 053, lot 0 (câblage) ; contrôleur propriété du lot 2.
 * Contrat : specs/053-fin-de-bail-expulsion/contracts.md §2.
 *
 * Routes FIGÉES au lot 0 : les lots suivants ne rouvrent pas ce fichier, ils
 * remplissent `controllers/lease-notices-controller.ts`. Gardes posés avec leur chemin, jamais
 * en `router.use` nu : ce routeur est monté sur `/api` tout entier. Chemins
 * statiques déclarés AVANT les chemins paramétrés qui pourraient les masquer.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const R = '/tenants/:tenantId/rental';

router.get(`${R}/notices`, ...guard('RENTAL_LEASES_VIEW'), listNoticesHandler);
router.get(`${R}/leases/:leaseId/notices`, ...guard('RENTAL_LEASES_VIEW'), listLeaseNoticesHandler);
router.post(`${R}/leases/:leaseId/notices`, ...guard('RENTAL_LEASES_EDIT'), createLeaseNoticeHandler);
router.post(`${R}/leases/:leaseId/notices/check`, ...guard('RENTAL_LEASES_VIEW'), checkLeaseNoticeHandler);
router.get(`${R}/notices/:noticeId`, ...guard('RENTAL_LEASES_VIEW'), getNoticeHandler);
router.patch(`${R}/notices/:noticeId`, ...guard('RENTAL_LEASES_EDIT'), updateNoticeHandler);
router.post(`${R}/notices/:noticeId/notify`, ...guard('RENTAL_LEASES_EDIT'), notifyNoticeHandler);
router.post(`${R}/notices/:noticeId/contest`, ...guard('RENTAL_LEASES_EDIT'), contestNoticeHandler);
router.post(`${R}/notices/:noticeId/withdraw`, ...guard('RENTAL_LEASES_EDIT'), withdrawNoticeHandler);
router.post(`${R}/notices/:noticeId/make-effective`, ...guard('RENTAL_LEASES_EDIT'), makeNoticeEffectiveHandler);

export default router;
