import type { Request } from 'express';
import { asyncHandler, NotFoundError, UnauthorizedError } from '../middleware/error-middleware';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { hasPermission } from '../services/permission-service';
import { dayStart } from '../utils/list-query-schemas';
import { leaseIdParamSchema } from '../lib/lease-endings/lease-endings-schemas';
import {
  calendarQuerySchema,
  earlyRelistingBodySchema,
  indicatorsQuerySchema
} from '../lib/lease-endings/insights/insights-schemas';
import { clearEarlyRelisting, setEarlyRelisting } from '../lib/lease-endings/insights/early-relisting';
import {
  buildLeaseEndingsIcsFile,
  getLeaseEndingCalendar,
  getLeaseEndingIndicators
} from '../services/lease-endings-insights-service';

/**
 * Calendrier, indicateurs et remise en location anticipée — spec 053, lot 8 (contracts.md §8).
 * Les noms exportés sont figés (le routeur les importe tels quels).
 */

function requireActorUserId(req: Request): string {
  const actorUserId = req.user?.userId;
  if (!actorUserId) throw new UnauthorizedError('Non authentifié');
  return actorUserId;
}

/** Le droit de contentieux est lu ici ; le service reçoit seulement le booléen. */
async function readCanViewLitigation(req: Request, tenantId: string): Promise<boolean> {
  return hasPermission(requireActorUserId(req), 'RENTAL_LITIGATION_VIEW', tenantId);
}

/** Id de chemin non GUID = 404, comme un bail d'une autre agence. */
function parseLeaseId(req: Request): string {
  const parsed = leaseIdParamSchema.safeParse(req.params.leaseId);
  if (!parsed.success) throw new NotFoundError('Bail introuvable.');
  return parsed.data;
}

export const getLeaseEndingsCalendarHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const query = calendarQuerySchema.parse(req.query);
  const canViewLitigation = await readCanViewLitigation(req, tenantId);
  res.json({ success: true, data: await getLeaseEndingCalendar(tenantId, query, { canViewLitigation }) });
});

export const getLeaseEndingsCalendarIcsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const query = calendarQuerySchema.parse(req.query);
  const canViewLitigation = await readCanViewLitigation(req, tenantId);
  const file = await buildLeaseEndingsIcsFile(tenantId, query, { canViewLitigation });
  res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="fins-de-bail.ics"');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.status(200).send(file);
});

export const getLeaseEndingsIndicatorsHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  indicatorsQuerySchema.parse(req.query ?? {});
  const canViewLitigation = await readCanViewLitigation(req, tenantId);
  res.json({ success: true, data: await getLeaseEndingIndicators(tenantId, { canViewLitigation }) });
});

export const setEarlyRelistingHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActorUserId(req);
  const leaseId = parseLeaseId(req);
  const body = earlyRelistingBodySchema.parse(req.body ?? {});
  const data = await setEarlyRelisting(tenantId, actorUserId, leaseId, dayStart(body.availableFrom));
  res.json({ success: true, data });
});

export const clearEarlyRelistingHandler = asyncHandler(async (req, res) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActorUserId(req);
  const leaseId = parseLeaseId(req);
  res.json({ success: true, data: await clearEarlyRelisting(tenantId, actorUserId, leaseId) });
});
