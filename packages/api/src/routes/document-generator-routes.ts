import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess } from '../middleware/tenant-middleware';
import { enforceTenantIsolation } from '../middleware/tenant-isolation-middleware';
import { requirePermission } from '../middleware/rbac-middleware';
import { documentGenerateRateLimiter } from '../middleware/rate-limit-middleware';
import {
  getCatalogHandler,
  listEntitiesHandler,
  prefillHandler,
  generateHandler,
  listHistoryHandler,
  downloadHistoryHandler,
  voidHistoryHandler
} from '../controllers/document-generator-controller';

const router = Router({ mergeParams: true });

// Routes d'agence : /api/tenants/:tenantId/document-generator/*
// `DOCUMENT_GENERATOR_USE` ouvre le module ; chaque type de document re-vérifie sa propre
// permission (`requiredPermission`) dans le contrôleur et le service.
router.use(authenticate);
router.use(requireTenantAccess);
router.use(enforceTenantIsolation);

const requireGeneratorUse = requirePermission('DOCUMENT_GENERATOR_USE');

router.get('/:tenantId/document-generator/catalog', requireGeneratorUse, getCatalogHandler);
router.get('/:tenantId/document-generator/entities/:entity', requireGeneratorUse, listEntitiesHandler);
router.post('/:tenantId/document-generator/prefill', requireGeneratorUse, prefillHandler);
router.post(
  '/:tenantId/document-generator/generate',
  requireGeneratorUse,
  documentGenerateRateLimiter,
  generateHandler
);
router.get('/:tenantId/document-generator/history', requireGeneratorUse, listHistoryHandler);
router.get('/:tenantId/document-generator/history/:id/download', requireGeneratorUse, downloadHistoryHandler);
router.delete('/:tenantId/document-generator/history/:id', requireGeneratorUse, voidHistoryHandler);

export default router;
