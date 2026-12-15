import type { Request } from 'express';
import { asyncHandler, NotFoundError, UnauthorizedError } from '../middleware/error-middleware';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { hasPermission } from '../services/permission-service';
import { parsePagination } from '../utils/pagination-helper';
import {
  bulkEndingTermsBodySchema,
  leaseEndingCountersQuerySchema,
  leaseIdParamSchema,
  leaseEndingSettingsSchema,
  listLeaseEndingsQuerySchema,
  updateEndingTermsBodySchema
} from '../lib/lease-endings/lease-endings-schemas';
import {
  bulkUpdateEndingTerms,
  getLeaseEndingCounters,
  getLeaseEndingSettingsData,
  getLeaseEndingTerms,
  listLeaseEndings,
  updateLeaseEndingSettings,
  updateLeaseEndingTerms
} from '../services/lease-endings-service';

/**
 * Fins de bail — spec 053, lot 1 (contrats : contracts.md §1).
 * Les noms exportés sont figés (le routeur les importe tels quels).
 */

function requireActorUserId(req: Request): string {
  const actorUserId = req.user?.userId;
  if (!actorUserId) throw new UnauthorizedError('Non authentifié');
  return actorUserId;
}

/** Id de chemin non GUID = 404, comme un bail d'une autre agence. */
function parseLeaseId(req: Request): string {
  const parsed = leaseIdParamSchema.safeParse(req.params.leaseId);
  if (!parsed.success) throw new NotFoundError('Bail introuvable.');
  return parsed.data;
}

export const listLeaseEndingsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const query = listLeaseEndingsQuerySchema.parse(req.query);
  const pagination = parsePagination(query, { defaultPage: 1, defaultLimit: 50 });
  // L'identifiant du dossier de contentieux n'est servi qu'avec le droit de contentieux.
  const canViewLitigation = await hasPermission(requireActorUserId(req), 'RENTAL_LITIGATION_VIEW', tenantId);
  const result = await listLeaseEndings(tenantId, query, pagination, { canViewLitigation });
  res.json({ success: true, ...result });
});

export const getLeaseEndingCountersHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const query = leaseEndingCountersQuerySchema.parse(req.query);
  res.json({ success: true, data: await getLeaseEndingCounters(tenantId, query) });
});

export const bulkUpdateEndingTermsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActorUserId(req);
  const body = bulkEndingTermsBodySchema.parse(req.body ?? {});
  res.json({ success: true, data: await bulkUpdateEndingTerms(tenantId, body, actorUserId) });
});

export const getLeaseEndingTermsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const leaseId = parseLeaseId(req);
  res.json({ success: true, data: await getLeaseEndingTerms(tenantId, leaseId) });
});

export const updateLeaseEndingTermsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActorUserId(req);
  const leaseId = parseLeaseId(req);
  const body = updateEndingTermsBodySchema.parse(req.body ?? {});
  res.json({ success: true, data: await updateLeaseEndingTerms(tenantId, leaseId, body, actorUserId) });
});

export const getLeaseEndingSettingsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  res.json({ success: true, data: await getLeaseEndingSettingsData(tenantId) });
});

export const updateLeaseEndingSettingsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActorUserId(req);
  const settings = leaseEndingSettingsSchema.parse(req.body ?? {});
  res.json({ success: true, data: await updateLeaseEndingSettings(tenantId, settings, actorUserId) });
});
