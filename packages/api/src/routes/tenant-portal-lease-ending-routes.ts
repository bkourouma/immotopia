import { Router } from 'express';
import multer from 'multer';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantPortalAccess } from '../middleware/tenant-portal-access';
import { tenantPortalNoticeLimiter } from '../middleware/rate-limit-middleware';
import {
  getTenantLeaseEndingHandler,
  submitTenantNoticeHandler,
  downloadTenantLeaseEndingDocumentHandler
} from '../controllers/portal-lease-ending-controller';

/**
 * Portail locataire, fin de bail — spec 053, contracts.md §10.1 (contrôleur : lot 7).
 *
 * Monté sur `/api/portal/tenant` : le `router.use` est donc permis ici, comme
 * dans `tenant-portal-routes.ts`. Routes FIGÉES au lot 0.
 */
const router = Router();

// Dépôt du préavis : un fichier facultatif `file`, 5 Mo, en mémoire (comme le reste du portail).
const noticeUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, fieldSize: 100 * 1024 }
});

router.use(authenticate);
router.use(requireTenantPortalAccess);

router.get('/lease-ending', getTenantLeaseEndingHandler);
router.post('/lease-ending/notice', tenantPortalNoticeLimiter, noticeUpload.single('file'), submitTenantNoticeHandler);
router.get('/lease-ending/documents/:documentId/download', downloadTenantLeaseEndingDocumentHandler);

export default router;
