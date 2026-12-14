import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission, requireAllPermissions } from '../middleware/rbac-middleware';
import {
  archiveLeaseHandler,
  closeLeaseHandler,
  exportLeaseDossierHandler,
  getClosureCheckHandler,
  listRetentionHandler,
  reopenLeaseHandler,
  unarchiveLeaseHandler
} from '../controllers/lease-archive-controller';

/**
 * Clôture, archivage, réouverture, export — spec 053, lot 0 (câblage) ; contrôleur propriété du lot 6.
 * Contrat : specs/053-fin-de-bail-expulsion/contracts.md §7.
 *
 * Routes FIGÉES au lot 0 : les lots suivants ne rouvrent pas ce fichier, ils
 * remplissent `controllers/lease-archive-controller.ts`. Gardes posés avec leur chemin, jamais
 * en `router.use` nu : ce routeur est monté sur `/api` tout entier. Chemins
 * statiques déclarés AVANT les chemins paramétrés qui pourraient les masquer.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const guardAll = (permissions: string[]) => [authenticate, requireTenantAccess, requireAllPermissions(permissions)];
const R = '/tenants/:tenantId/rental';

router.get(`${R}/leases/retention`, ...guard('RENTAL_LEASES_ARCHIVE'), listRetentionHandler);
router.get(`${R}/leases/:leaseId/closure-check`, ...guard('RENTAL_LEASES_VIEW'), getClosureCheckHandler);
router.post(`${R}/leases/:leaseId/close`, ...guard('RENTAL_LEASES_ARCHIVE'), closeLeaseHandler);
router.post(`${R}/leases/:leaseId/archive`, ...guard('RENTAL_LEASES_ARCHIVE'), archiveLeaseHandler);
router.post(`${R}/leases/:leaseId/unarchive`, ...guard('RENTAL_LEASES_ARCHIVE'), unarchiveLeaseHandler);
router.post(
  `${R}/leases/:leaseId/reopen`,
  ...guardAll(['RENTAL_LEASES_ARCHIVE', 'TENANT_SETTINGS_EDIT']),
  reopenLeaseHandler
);
router.get(
  `${R}/leases/:leaseId/dossier-export`,
  ...guardAll(['RENTAL_LEASES_VIEW', 'RENTAL_DOCUMENTS_VIEW']),
  exportLeaseDossierHandler
);

export default router;
