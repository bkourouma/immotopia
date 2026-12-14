import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireOwnerPortalAccess } from '../middleware/owner-portal-access';
import {
  listOwnerLeaseEndingsHandler,
  submitOwnerInstructionHandler,
  listOwnerLegalCasesHandler,
  getOwnerLegalCaseHandler,
  submitOwnerConsentHandler,
  downloadOwnerLeaseEndingDocumentHandler
} from '../controllers/portal-lease-ending-controller';

/**
 * Portail propriétaire, fin de bail et contentieux — spec 053, contracts.md §10.2
 * (contrôleur : lot 7).
 *
 * Monté sur `/api/portal/owner` : le `router.use` est donc permis ici, comme dans
 * `owner-portal-routes.ts`. Routes FIGÉES au lot 0.
 */
const router = Router();

router.use(authenticate);
router.use(requireOwnerPortalAccess);

router.get('/lease-endings', listOwnerLeaseEndingsHandler);
router.post('/leases/:leaseId/instruction', submitOwnerInstructionHandler);
router.get('/legal-cases', listOwnerLegalCasesHandler);
router.get('/legal-cases/:caseId', getOwnerLegalCaseHandler);
router.post('/legal-cases/:caseId/consent', submitOwnerConsentHandler);
router.get('/lease-ending/documents/:documentId/download', downloadOwnerLeaseEndingDocumentHandler);

export default router;
