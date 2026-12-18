import { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, UnauthorizedError, ValidationError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { visibleIssues } from '../lib/zod-compat';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import {
  searchContacts,
  getFieldSuggestions,
  saveSearch,
  getSavedSearches,
  useSavedSearch,
  deleteSavedSearch,
  exportSearchResultsCsv,
  type ContactSearchFilters
} from '../services/contact-search.service';

/**
 * Contrôleurs enveloppés dans `asyncHandler` : les erreurs typées des services
 * sortent avec leur statut, toute autre erreur est masquée par `errorHandler`
 * (jamais de `e.message` brut vers le client).
 */

const msg = (text: string) => () => t(text);
const text = z
  .string({ error: msg('Texte attendu') })
  .max(200, { error: msg('Texte trop long (200 caractères maximum)') });
const num = z.number({ error: msg('Nombre attendu') });
const bool = z.boolean({ error: msg('Valeur vrai ou faux attendue') });
const date = z.coerce.date({ error: msg('Date invalide') });
const list = <T extends z.ZodType>(item: T) =>
  z.array(item, { error: msg('Liste attendue') }).max(200, { error: msg('Liste trop longue (200 valeurs maximum)') });
const choice = <const V extends readonly [string, ...string[]]>(values: V) =>
  z.enum(values, { error: msg('Valeur non autorisée') });

/**
 * Schéma des filtres de la recherche avancée. `page` et `limit` n'y figurent
 * pas : le service les borne (jamais d'erreur).
 * Les clés inconnues sont ignorées.
 */
const contactSearchFiltersSchema = z.object({
  searchQuery: text.optional(),
  firstName: text.optional(),
  lastName: text.optional(),
  email: text.optional(),
  phone: text.optional(),
  whatsappNumber: text.optional(),
  city: text.optional(),
  district: text.optional(),
  communeIds: list(text).optional(),
  locationZones: list(text).optional(),
  country: text.optional(),
  contactTypes: list(choice(['PERSON', 'COMPANY'])).optional(),
  statuses: list(choice(['LEAD', 'ACTIVE_CLIENT', 'ARCHIVED'])).optional(),
  maturityLevels: list(choice(['COLD', 'WARM', 'HOT'])).optional(),
  scoreMin: num.optional(),
  scoreMax: num.optional(),
  leadSources: list(text).optional(),
  assignedToUserIds: list(text).optional(),
  unassigned: bool.optional(),
  priorityLevels: list(choice(['LOW', 'NORMAL', 'HIGH'])).optional(),
  preferredContactChannels: list(choice(['CALL', 'WHATSAPP', 'EMAIL', 'SMS'])).optional(),
  professions: list(text).optional(),
  sectorsOfActivity: list(text).optional(),
  jobStabilities: list(text).optional(),
  incomeMin: num.optional(),
  incomeMax: num.optional(),
  borrowingCapacities: list(choice(['YES', 'NO', 'UNKNOWN'])).optional(),
  balanceMin: num.optional(),
  balanceMax: num.optional(),
  hasPaymentIncidents: bool.optional(),
  paymentIncidentsCountMin: num.optional(),
  paymentIncidentsCountMax: num.optional(),
  dealTypes: list(choice(['ACHAT', 'LOCATION', 'VENTE', 'GESTION', 'MANDAT'])).optional(),
  dealStages: list(choice(['NEW', 'QUALIFIED', 'VISIT', 'NEGOTIATION', 'WON', 'LOST'])).optional(),
  budgetMin: num.optional(),
  budgetMax: num.optional(),
  propertyTypes: list(text).optional(),
  roomsMin: num.optional(),
  roomsMax: num.optional(),
  surfaceMin: num.optional(),
  surfaceMax: num.optional(),
  hasGarden: bool.optional(),
  hasParking: bool.optional(),
  hasPool: bool.optional(),
  targetCommuneIds: list(text).optional(),
  tagIds: list(text).optional(),
  hasAnyTag: bool.optional(),
  hasAllTags: bool.optional(),
  roles: list(choice(['PROPRIETAIRE', 'LOCATAIRE', 'COPROPRIETAIRE', 'ACQUEREUR'])).optional(),
  hasActiveRole: bool.optional(),
  consentMarketing: bool.optional(),
  consentWhatsapp: bool.optional(),
  consentEmail: bool.optional(),
  createdAfter: date.optional(),
  createdBefore: date.optional(),
  lastInteractionAfter: date.optional(),
  lastInteractionBefore: date.optional(),
  nextActionAfter: date.optional(),
  nextActionBefore: date.optional(),
  hasNextAction: bool.optional(),
  hasActivityInLastDays: num.optional(),
  activityTypes: list(text).optional(),
  sortBy: choice(['name', 'score', 'lastInteraction', 'createdAt', 'nextAction']).optional(),
  sortOrder: choice(['asc', 'desc']).optional()
});

/**
 * Valide le corps d'une recherche (hors `page`/`limit`, bornés par le service) : `ValidationError` (422, `VALIDATION_ERROR`)
 * avec la liste des champs fautifs, ou les filtres typés (dates converties).
 */
export function parseContactSearchFilters(body: unknown): ContactSearchFilters {
  const raw = body === undefined || body === null ? {} : body;
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ValidationError(t('Les données fournies sont invalides.'), [
      { field: 'filters', message: t('Les filtres doivent être un objet') }
    ]);
  }
  const record = raw as Record<string, unknown>;
  const parsed = contactSearchFiltersSchema.safeParse(record);
  if (!parsed.success) {
    throw new ValidationError(
      t('Les données fournies sont invalides.'),
      visibleIssues(parsed.error.issues).map(issue => ({ field: issue.path.join('.'), message: issue.message }))
    );
  }
  // page/limit ne sont pas rejetés : le service les borne (`normalizePage` / `normalizeLimit`).
  return {
    ...(parsed.data as ContactSearchFilters),
    page: record.page as number | undefined,
    limit: record.limit as number | undefined
  };
}

function requireUserId(req: Request): string {
  const userId = req.user?.userId;
  if (!userId) {
    throw new UnauthorizedError('Non authentifié');
  }
  return userId;
}

/**
 * POST /tenants/:tenantId/crm/contacts-search/search
 * Body: { filters: ContactSearchFilters }
 */
export const advancedSearchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const filters = parseContactSearchFilters(req.body?.filters ?? req.body);
  const result = await searchContacts(tenantId, filters);
  res.json(result);
});

/**
 * GET /tenants/:tenantId/crm/contacts-search/suggestions/:field?query=
 */
export const getSuggestionsHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const field = req.params.field as string;
  const query = (req.query.query as string) || undefined;
  const suggestions = await getFieldSuggestions(tenantId, field, query);
  res.json(suggestions);
});

/**
 * GET /tenants/:tenantId/crm/contacts-search/saved
 */
export const listSavedSearchesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const list = await getSavedSearches(tenantId, requireUserId(req));
  res.json(list);
});

/**
 * POST /tenants/:tenantId/crm/contacts-search/saved
 * Body: { name, description?, filters, scope? }
 */
export const createSavedSearchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const saved = await saveSearch(tenantId, requireUserId(req), req.body);
  res.status(201).json(saved);
});

/**
 * POST /tenants/:tenantId/crm/contacts-search/saved/:searchId/use
 */
export const useSavedSearchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const result = await useSavedSearch(req.params.searchId as string, tenantId);
  res.json(result);
});

/**
 * DELETE /tenants/:tenantId/crm/contacts-search/saved/:searchId
 */
export const deleteSavedSearchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  await deleteSavedSearch(req.params.searchId as string, tenantId, requireUserId(req));
  res.status(204).send();
});

/**
 * POST /tenants/:tenantId/crm/contacts-search/export
 * Body: { filters: ContactSearchFilters }
 */
export const exportSearchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const filters = parseContactSearchFilters(req.body?.filters ?? req.body);
  const csv = await exportSearchResultsCsv(tenantId, filters);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="contacts-${Date.now()}.csv"`);
  res.send(csv);
});
