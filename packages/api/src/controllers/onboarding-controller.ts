import type { Request, Response } from 'express';
import { z } from 'zod';
import { t } from '../i18n';
import { asyncHandler, BadRequestError, ForbiddenError } from '../middleware/error-middleware';
import { getOnboardingProgress, setObjectiveSkipped } from '../services/onboarding-service';

/**
 * Assistant de démarrage (spec 051). L'agence vient TOUJOURS de `req.tenantContext`,
 * posé par `requireTenantAccess` ; aucun identifiant de base n'est reçu.
 */

export const setObjectiveSkippedSchema = z.object({ skipped: z.boolean() }).strict();

export const objectiveKeySchema = z
  .string()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)*$/);

/**
 * Agence vérifiée par `requireTenantAccess`, jamais lue dans le chemin : sans contexte
 * posé par la garde, la requête est refusée.
 */
function tenantIdOf(req: Request): string {
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

function userIdOf(req: Request): string {
  const userId = req.user?.userId;
  if (!userId) throw new BadRequestError(t('Contexte agence requis.'));
  return userId;
}

export const getOnboardingHandler = asyncHandler(async (req: Request, res: Response) => {
  const fresh = req.query.fresh === '1' || req.query.fresh === 'true';
  const data = await getOnboardingProgress(tenantIdOf(req), userIdOf(req), { fresh });
  res.json({ success: true, data });
});

export const setObjectiveSkippedHandler = asyncHandler(async (req: Request, res: Response) => {
  const objectiveKey = objectiveKeySchema.parse(req.params.objectiveKey);
  const { skipped } = setObjectiveSkippedSchema.parse(req.body);
  const data = await setObjectiveSkipped(tenantIdOf(req), userIdOf(req), objectiveKey, skipped);
  res.json({ success: true, data });
});
