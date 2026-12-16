import { Request, Response } from 'express';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { getCalendarEvents, CalendarFilters } from '../services/crm-calendar-service';
import { rescheduleFollowUp, markFollowUpDone } from '../services/crm-activity-service';
import { z } from 'zod';
import { asyncHandler, BadRequestError, UnauthorizedError, ValidationError } from '../middleware/error-middleware';
import { t } from '../i18n';

// Validation schemas
const calendarQuerySchema = z.object({
  scope: z.enum(['GLOBAL', 'MINE']).optional(),
  types: z.string().optional() // Comma-separated: "followups,propertyVisits"
});

/**
 * Corps de PATCH …/next-action : `nextActionAt` obligatoire, date valide.
 * Erreur au format standard (422, `code: 'VALIDATION_ERROR'`, `errors:[{field,message}]`).
 */
function parseNextActionAt(body: unknown): Date {
  const raw = (body as { nextActionAt?: unknown } | undefined | null)?.nextActionAt;
  if (raw === undefined || raw === null || raw === '') {
    throw new ValidationError(t('Les données fournies sont invalides.'), [
      { field: 'nextActionAt', message: t('La date de prochaine action est obligatoire') }
    ]);
  }
  const date = typeof raw === 'string' || typeof raw === 'number' ? new Date(raw) : new Date(Number.NaN);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(t('Les données fournies sont invalides.'), [
      { field: 'nextActionAt', message: t('Date invalide') }
    ]);
  }
  return date;
}

/** Plafond de l'intervalle demandé : le calendrier affiche au plus quelques mois. */
export const CALENDAR_MAX_RANGE_DAYS = 366;

const CALENDAR_TYPES = ['followups', 'propertyVisits'] as const;

function parseCalendarDate(value: unknown, label: 'from' | 'to'): Date {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new BadRequestError(t('Le paramètre « {{label}} » est obligatoire (date ISO, ex. 2026-09-01).', { label }));
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new BadRequestError(
      t("Le paramètre « {{label}} » n'est pas une date valide (attendu : date ISO).", { label })
    );
  }
  return date;
}

/**
 * Get calendar events
 * GET /tenants/:tenantId/crm/calendar
 *
 * `from` et `to` sont obligatoires et bornés : toute erreur de paramètre
 * répond immédiatement en 400 via `errorHandler` (pas de requête pendante).
 */
export const getCalendarHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const userId = req.user?.userId;

  const from = parseCalendarDate(req.query.from, 'from');
  const to = parseCalendarDate(req.query.to, 'to');
  if (to.getTime() < from.getTime()) {
    throw new BadRequestError('La date de fin « to » doit être postérieure à la date de début « from ».');
  }
  if (to.getTime() - from.getTime() > CALENDAR_MAX_RANGE_DAYS * 24 * 3600 * 1000) {
    throw new BadRequestError('La période demandée est trop longue (maximum 366 jours).');
  }

  const parsed = calendarQuerySchema.safeParse({ scope: req.query.scope, types: req.query.types });
  if (!parsed.success) {
    throw new BadRequestError('Le paramètre « scope » est invalide (valeurs : GLOBAL, MINE).');
  }
  const scope = parsed.data.scope || 'GLOBAL';

  let types: ('followups' | 'propertyVisits')[] | undefined;
  if (parsed.data.types) {
    const requested = parsed.data.types.split(',').map(v => v.trim());
    if (requested.some(v => !(CALENDAR_TYPES as readonly string[]).includes(v))) {
      throw new BadRequestError('Le paramètre « types » est invalide (valeurs : followups, propertyVisits).');
    }
    types = requested as ('followups' | 'propertyVisits')[];
  }

  const filters: CalendarFilters = {
    from,
    to,
    scope,
    types,
    userId: scope === 'MINE' ? userId : undefined
  };

  const events = await getCalendarEvents(tenantId, filters);

  res.status(200).json({ success: true, events });
});

/**
 * Reschedule a follow-up
 * PATCH /tenants/:tenantId/crm/activities/:id/next-action
 *
 * Une activité d'une autre agence, inexistante ou à identifiant mal formé
 * répond la même `NotFoundError` (404) : le service la cherche avec `tenantId`.
 */
export const rescheduleFollowUpHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    throw new UnauthorizedError('Non authentifié');
  }

  const nextActionAt = parseNextActionAt(req.body);
  const activity = await rescheduleFollowUp(tenantId, req.params.id as string, nextActionAt, actorUserId);

  res.status(200).json({ success: true, data: activity });
});

/**
 * Mark follow-up as done
 * PATCH /tenants/:tenantId/crm/activities/:id/mark-done
 */
export const markFollowUpDoneHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    throw new UnauthorizedError('Non authentifié');
  }

  const activity = await markFollowUpDone(tenantId, req.params.id as string, actorUserId);

  res.status(200).json({ success: true, data: activity });
});
