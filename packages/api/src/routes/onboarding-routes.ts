import { Router } from 'express';
import { authenticate } from '../middleware/auth-middleware';
import { requireTenantAccess, requireTenantCollaborator } from '../middleware/tenant-middleware';
import { requirePermission } from '../middleware/rbac-middleware';
import { getOnboardingHandler, setObjectiveSkippedHandler } from '../controllers/onboarding-controller';

/**
 * Assistant de démarrage (spec 051), côté agence. Monté sur `/api` : gardes
 * posées avec leur chemin, jamais en `router.use` nu. La lecture est ouverte à
 * tout collaborateur ; écarter un objectif exige de pouvoir régler l'agence.
 */
const router = Router();

const ONBOARDING = '/tenants/:tenantId/onboarding';

router.get(ONBOARDING, authenticate, requireTenantAccess, requireTenantCollaborator, getOnboardingHandler);
router.put(
  `${ONBOARDING}/objectives/:objectiveKey`,
  authenticate,
  requireTenantAccess,
  requireTenantCollaborator,
  requirePermission('TENANT_SETTINGS_EDIT'),
  setObjectiveSkippedHandler
);

export default router;
