import { Request, Response } from 'express';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import {
  matchPropertiesForDeal,
  addPropertyToShortlist,
  updatePropertyMatchStatus,
  getDealPropertyMatches
} from '../services/crm-matching-service';
import { UpdatePropertyMatchStatusRequest } from '../types/crm-types';
import { asyncHandler, BadRequestError } from '../middleware/error-middleware';
import { parseIntParam } from '../utils/query-params';
import { t } from '../i18n';

/**
 * Contrôleurs enveloppés dans `asyncHandler` : les erreurs typées des services
 * (`NotFoundError` pour une affaire, un bien ou un contact d'une autre agence
 * ou inexistant) sortent avec leur statut ; toute autre erreur est masquée par
 * `errorHandler`. Aucune déduction du statut à partir du message.
 */

/**
 * Match properties for a deal
 * POST /tenants/:tenantId/crm/deals/:dealId/match
 */
export const matchPropertiesHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { dealId } = req.params;
  const threshold = parseIntParam(req.body?.threshold, 'threshold', { min: 0 }) ?? 40;
  const limit = parseIntParam(req.body?.limit, 'limit', { min: 1 }) ?? 10;

  const matches = await matchPropertiesForDeal(tenantId, dealId as string, threshold, limit);

  res.status(200).json({ success: true, matches });
});

/**
 * Get property matches for a deal
 * GET /tenants/:tenantId/crm/deals/:dealId/matches
 */
export const getMatchesHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { dealId } = req.params;

  const matches = await getDealPropertyMatches(tenantId, dealId as string);

  res.status(200).json({ success: true, matches });
});

/**
 * Add property to shortlist
 * POST /tenants/:tenantId/crm/deals/:dealId/properties
 */
export const addPropertyToShortlistHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { dealId } = req.params;
  const { propertyId, matchScore, matchExplanation, sourceOwnerContactId } = req.body ?? {};

  if (!propertyId) {
    throw new BadRequestError(t('Le bien est obligatoire.'));
  }

  const dealProperty = await addPropertyToShortlist(
    tenantId,
    dealId as string,
    propertyId,
    matchScore || 0,
    matchExplanation || {},
    sourceOwnerContactId
  );

  res.status(200).json({ success: true, data: dealProperty });
});

/**
 * Update property match status
 * POST /tenants/:tenantId/crm/deals/:dealId/properties/:propertyId/status
 */
export const updatePropertyStatusHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { dealId, propertyId } = req.params;
  const { status } = (req.body ?? {}) as UpdatePropertyMatchStatusRequest;

  if (!status) {
    throw new BadRequestError(t('Le statut est obligatoire.'));
  }

  const updated = await updatePropertyMatchStatus(tenantId, dealId as string, propertyId as string, status);

  res.status(200).json({ success: true, data: updated });
});
