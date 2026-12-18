import { Request, Response } from 'express';
import { z } from 'zod';
import {
  CrmActivityDirection,
  CrmActivityType,
  CrmContactStatus,
  CrmContactType,
  CrmContactRoleType,
  CrmDealStage,
  CrmDealType,
  LeadSource,
  MaturityLevel
} from '@prisma/client';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import {
  createContactSchema,
  updateContactSchema,
  createDealSchema,
  updateDealSchema,
  createActivitySchema,
  convertContactSchema,
  createTagSchema,
  parseCrm
} from '../types/crm-types';
import {
  createContact,
  getContactById,
  listContacts,
  updateContact,
  deleteContact,
  convertLeadToClient,
  deactivateContactRole,
  updateContactRoles
} from '../services/crm-contact-service';
import {
  assignTagToContact,
  removeTagFromContact,
  getContactTags,
  listTags,
  createTag
} from '../services/crm-tag-service';
import { createDeal, getDealById, listDeals, updateDeal } from '../services/crm-deal-service';
import { createActivity, listActivities } from '../services/crm-activity-service';
import { getDashboard } from '../services/crm-dashboard-service';
import { t } from '../i18n';
import { asyncHandler, BadRequestError, NotFoundError, ValidationError } from '../middleware/error-middleware';
import { parsePagination } from '../utils/pagination-helper';
import { parseBooleanParam } from '../utils/query-params';
import {
  parseAmountParam,
  parseDateParam,
  parseEnumListParam,
  parseIdListParam,
  parseIdParam,
  parseSearchParam
} from '../utils/crm-query-params';

/**
 * Validation d'un corps de requête : une ZodError devient une `ValidationError`
 * typée (422, champs nommés, messages en français), que `errorHandler` rend
 * telle quelle. Les autres erreurs (typées, Prisma, inattendues) sont laissées
 * à `errorHandler` via `asyncHandler`.
 */
function parseCrmBody<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  try {
    return parseCrm(schema, data);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new ValidationError(
        t('Les données fournies sont invalides.'),
        error.issues.map(issue => ({ field: issue.path.join('.'), message: issue.message }))
      );
    }
    throw error;
  }
}

/**
 * Create a new contact
 * POST /tenants/:tenantId/crm/contacts
 */
export const createContactHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(createContactSchema, req.body);

  const contact = await createContact(tenantId, validatedData, actorUserId);

  res.status(201).json({
    success: true,
    data: contact
  });
});

/**
 * Get contact by ID
 * GET /tenants/:tenantId/crm/contacts/:contactId
 */
export const getContactHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;

  const contact = await getContactById(tenantId, contactId);

  if (!contact) {
    throw new NotFoundError(t('Contact introuvable'));
  }

  res.status(200).json({
    success: true,
    data: contact
  });
});

/**
 * List contacts with filtering
 * GET /tenants/:tenantId/crm/contacts
 */
export const listContactsHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);

  const filters = {
    status: parseEnumListParam(req.query.status, CrmContactStatus, 'status'),
    contactType: parseEnumListParam(req.query.contactType, CrmContactType, 'contactType'),
    role: parseEnumListParam(req.query.role, CrmContactRoleType, 'role'),
    maturityLevel: parseEnumListParam(req.query.maturityLevel, MaturityLevel, 'maturityLevel'),
    leadSource: parseEnumListParam(req.query.leadSource, LeadSource, 'leadSource'),
    source: parseSearchParam(req.query.source, 'source'),
    assignedTo: parseIdParam(req.query.assignedTo, 'assignedTo'),
    tag: parseSearchParam(req.query.tag, 'tag'),
    tagIds: parseIdListParam(req.query.tagIds, 'tagIds'),
    search: parseSearchParam(req.query.search),
    startDate: parseDateParam(req.query.startDate, 'startDate'),
    endDate: parseDateParam(req.query.endDate, 'endDate'),
    hasActiveDeal: parseBooleanParam(req.query.hasActiveDeal, 'hasActiveDeal'),
    hasUpcomingActivity: parseBooleanParam(req.query.hasUpcomingActivity, 'hasUpcomingActivity'),
    ...parsePagination(req.query)
  };

  const result = await listContacts(tenantId, filters);

  res.status(200).json({
    success: true,
    contacts: result.contacts,
    pagination: result.pagination
  });
});

/**
 * Update contact
 * PATCH /tenants/:tenantId/crm/contacts/:contactId
 */
export const updateContactHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(updateContactSchema, req.body);

  const contact = await updateContact(tenantId, contactId, validatedData, actorUserId);

  res.status(200).json({
    success: true,
    data: contact
  });
});

/**
 * Delete contact
 * DELETE /tenants/:tenantId/crm/contacts/:contactId
 */
export const deleteContactHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;
  const actorUserId = req.user?.userId;

  await deleteContact(tenantId, contactId, actorUserId);

  res.status(200).json({
    success: true,
    message: t('Contact supprimé')
  });
});

/**
 * Get contact tags
 * GET /tenants/:tenantId/crm/contacts/:contactId/tags
 */
export const getContactTagsHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;

  const tags = await getContactTags(tenantId, contactId);

  res.status(200).json({
    success: true,
    data: tags
  });
});

/**
 * Assign tag to contact
 * POST /tenants/:tenantId/crm/contacts/:contactId/tags
 */
export const assignTagHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;
  const { tagId } = req.body;

  if (!tagId) {
    throw new BadRequestError(t("L'identifiant du tag est requis"));
  }

  await assignTagToContact(tenantId, contactId, tagId);

  res.status(200).json({
    success: true,
    message: t('Tag ajouté au contact')
  });
});

/**
 * Remove tag from contact
 * DELETE /tenants/:tenantId/crm/contacts/:contactId/tags/:tagId
 */
export const removeTagHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId, tagId } = req.params;

  await removeTagFromContact(tenantId, contactId, tagId);

  res.status(200).json({
    success: true,
    message: t('Tag retiré du contact')
  });
});

/**
 * List all tags for a tenant
 * GET /tenants/:tenantId/crm/tags
 */
export const listTagsHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);

  const tags = await listTags(tenantId);

  res.status(200).json({
    success: true,
    data: tags
  });
});

/**
 * Create a new tag
 * POST /tenants/:tenantId/crm/tags
 */
export const createTagHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { name, color } = parseCrmBody(createTagSchema, req.body);

  const tag = await createTag(tenantId, name, color);

  res.status(201).json({
    success: true,
    data: tag
  });
});

/**
 * Create a new deal
 * POST /tenants/:tenantId/crm/deals
 */
export const createDealHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(createDealSchema, req.body);

  const deal = await createDeal(tenantId, validatedData, actorUserId);

  res.status(201).json({
    success: true,
    data: deal
  });
});

/**
 * Get deal by ID
 * GET /tenants/:tenantId/crm/deals/:dealId
 */
export const getDealHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { dealId } = req.params;

  const deal = await getDealById(tenantId, dealId);

  if (!deal) {
    throw new NotFoundError(t('Affaire introuvable'));
  }

  res.status(200).json({
    success: true,
    data: deal
  });
});

/**
 * List deals with filtering
 * GET /tenants/:tenantId/crm/deals
 */
export const listDealsHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);

  const filters = {
    type: parseEnumListParam(req.query.type, CrmDealType, 'type'),
    stage: parseEnumListParam(req.query.stage, CrmDealStage, 'stage'),
    assignedTo: parseIdParam(req.query.assignedTo, 'assignedTo'),
    contactId: parseIdParam(req.query.contactId, 'contactId'),
    search: parseSearchParam(req.query.search),
    budgetMin: parseAmountParam(req.query.budgetMin, 'budgetMin'),
    budgetMax: parseAmountParam(req.query.budgetMax, 'budgetMax'),
    startDate: parseDateParam(req.query.startDate, 'startDate'),
    endDate: parseDateParam(req.query.endDate, 'endDate'),
    ...parsePagination(req.query)
  };

  const result = await listDeals(tenantId, filters);

  res.status(200).json({
    success: true,
    deals: result.deals,
    pagination: result.pagination
  });
});

/**
 * Update deal
 * PATCH /tenants/:tenantId/crm/deals/:dealId
 */
export const updateDealHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { dealId } = req.params;
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(updateDealSchema, req.body);

  const deal = await updateDeal(tenantId, dealId, validatedData, actorUserId);

  res.status(200).json({
    success: true,
    data: deal
  });
});

/**
 * Create a new activity
 * POST /tenants/:tenantId/crm/activities
 */
export const createActivityHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(createActivitySchema, req.body);

  // Route authentifiée : req.user est posé par le middleware d'authentification.
  const activity = await createActivity(tenantId, validatedData, actorUserId as string);

  res.status(201).json({
    success: true,
    data: activity
  });
});

/**
 * List activities with filtering
 * GET /tenants/:tenantId/crm/activities
 */
export const listActivitiesHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);

  const filters = {
    contactId: parseIdParam(req.query.contactId, 'contactId'),
    dealId: parseIdParam(req.query.dealId, 'dealId'),
    type: parseEnumListParam(req.query.type, CrmActivityType, 'type'),
    direction: parseEnumListParam(req.query.direction, CrmActivityDirection, 'direction'),
    createdBy: parseIdParam(req.query.createdBy, 'createdBy'),
    hasNextAction: parseBooleanParam(req.query.hasNextAction, 'hasNextAction'),
    search: parseSearchParam(req.query.search),
    startDate: parseDateParam(req.query.startDate, 'startDate'),
    endDate: parseDateParam(req.query.endDate, 'endDate'),
    ...parsePagination(req.query)
  };

  const result = await listActivities(tenantId, filters);

  res.status(200).json({
    success: true,
    activities: result.activities,
    pagination: result.pagination
  });
});

/**
 * Convert lead to client
 * POST /tenants/:tenantId/crm/contacts/:contactId/convert
 */
export const convertContactHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(convertContactSchema, req.body);

  const contact = await convertLeadToClient(tenantId, contactId, validatedData.roles, actorUserId);

  res.status(200).json({
    success: true,
    data: contact
  });
});

/**
 * Delete a contact role
 * DELETE /tenants/:tenantId/crm/contacts/:contactId/roles/:roleId
 */
export const deactivateRoleHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId, roleId } = req.params;
  const actorUserId = req.user?.userId;

  const role = await deactivateContactRole(tenantId, contactId, roleId, actorUserId);

  res.status(200).json({
    success: true,
    data: role,
    message: t('Rôle supprimé')
  });
});

/**
 * Update contact roles
 * PATCH /tenants/:tenantId/crm/contacts/:contactId/roles
 */
export const updateRolesHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);
  const { contactId } = req.params;
  const actorUserId = req.user?.userId;

  // Validate request body
  const validatedData = parseCrmBody(convertContactSchema, req.body);

  const contact = await updateContactRoles(tenantId, contactId, validatedData.roles, actorUserId);

  res.status(200).json({
    success: true,
    data: contact
  });
});

/**
 * Get CRM dashboard data
 * GET /tenants/:tenantId/crm/dashboard
 */
export const getDashboardHandler = asyncHandler(async (req: Request, res: Response): Promise<void> => {
  const tenantId = getTenantIdFromRequest(req);

  const dashboard = await getDashboard(tenantId);

  res.status(200).json({
    success: true,
    data: dashboard
  });
});
