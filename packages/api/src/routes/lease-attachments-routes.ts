import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { requirePermission } from '../middleware/rbac-middleware';
import { uploadDocument } from '../middleware/upload-middleware';
import {
  downloadLeaseAttachmentHandler,
  listLeaseAttachmentsHandler,
  updateLeaseAttachmentHandler,
  uploadLeaseAttachmentHandler
} from '../controllers/lease-attachments-controller';

/**
 * Pièces déposées d'un bail — spec 053, contracts.md §5.1.
 *
 * Monté par `app.use('/api', router)` : gardes posées avec leur chemin, jamais
 * en `router.use` nu. Multer (`uploadDocument`, mémoire, 10 Mo) passe APRÈS les
 * gardes : aucun fichier n'est lu pour un appelant sans droit.
 * Droits complémentaires (contentieux, congé, sortie) : vérifiés au service.
 */
const router = Router();

const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];
const ATTACHMENTS = '/tenants/:tenantId/rental/leases/:leaseId/attachments';

router.get(ATTACHMENTS, ...guard('RENTAL_DOCUMENTS_VIEW'), listLeaseAttachmentsHandler);
router.post(
  ATTACHMENTS,
  ...guard('RENTAL_DOCUMENTS_EDIT'),
  uploadDocument.single('file'),
  uploadLeaseAttachmentHandler
);
router.get(`${ATTACHMENTS}/:documentId/download`, ...guard('RENTAL_DOCUMENTS_VIEW'), downloadLeaseAttachmentHandler);
router.patch(`${ATTACHMENTS}/:documentId`, ...guard('RENTAL_DOCUMENTS_EDIT'), updateLeaseAttachmentHandler);

export default router;
