import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission } from '../middleware/rbac-middleware';
import {
  generateLeaseEndingDocumentHandler,
  generateLeaseEndingDocumentsBulkHandler,
  listLeaseEndingDocumentTypesHandler
} from '../controllers/lease-ending-documents-controller';

/**
 * Génération des documents de fin de bail — spec 053, contracts.md §5.2 (contrôleur : lot 5).
 *
 * Routes FIGÉES au lot 0 : le lot 5 ne remplit que les handlers de
 * `controllers/lease-ending-documents-controller.ts`. Gardes posés avec leur chemin, jamais en
 * `router.use` nu : ce routeur est monté sur `/api` tout entier.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const R = '/tenants/:tenantId/rental';

router.post(`${R}/lease-ending-documents`, ...guard('RENTAL_DOCUMENTS_GENERATE'), generateLeaseEndingDocumentHandler);
router.post(
  `${R}/lease-ending-documents/bulk`,
  ...guard('RENTAL_DOCUMENTS_GENERATE'),
  generateLeaseEndingDocumentsBulkHandler
);
router.get(`${R}/lease-ending-documents/types`, ...guard('RENTAL_DOCUMENTS_VIEW'), listLeaseEndingDocumentTypesHandler);

export default router;
