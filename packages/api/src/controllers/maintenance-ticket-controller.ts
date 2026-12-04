import { Request, Response } from 'express';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { prisma } from '../utils/database';
import {
  createTicket,
  getTenantTickets,
  getTicketById,
  cancelTicket,
  deleteTicket,
  updateTenantTicket,
  getAllTickets,
  updateTicket,
  getPropertyMaintenanceHistory,
  assertTicketOwnedByRequester,
  type MaintenanceRequester
} from '../services/maintenance-ticket-service';
import { addComment, addManagerComment } from '../services/maintenance-comment-service';
import {
  createTicketSchema,
  createCommentSchema,
  updateTicketSchema,
  updateTenantTicketSchema
} from '../types/maintenance-types';
import {
  MaintenanceTicketCommentAuthorType,
  MaintenanceTicketStatus,
  MaintenanceTicketPriority,
  MaintenanceTicketCategory,
  type MaintenanceTicket
} from '@prisma/client';
import { parsePagination } from '../utils/pagination-helper';
import { parseEnumParam } from '../utils/query-params';
import { BadRequestError, ForbiddenError } from '../middleware/error-middleware';
import type { MaintenanceRequesterScope } from '../middleware/maintenance-requester-scope-middleware';
import { t } from '../i18n';
import { isOpenMaintenanceOverdue, startOfMaintenanceDay } from '../utils/maintenance-ticket-status';
import { dayEnd, dayStart, zDay, zSearch } from '../utils/list-query-schemas';
import { parseUuidQuery } from '../utils/maintenance-params';
import { visibleIssues } from '../lib/zod-compat';

/** Recherche libre (briques partagées) : rognée, 100 caractères au plus, vide = pas de filtre, sinon 400. */
function parseSearchQuery(raw: unknown): string | undefined {
  const parsed = zSearch(100).safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestError(t('Paramètre invalide : {{name}}.', { name: 'search' }), [
      { field: 'search', message: t('Texte trop long ou mal formé.') }
    ]);
  }
  return parsed.data;
}

/**
 * Date de filtre : `aaaa-mm-jj` réel (briques partagées ; la borne de fin couvre toute la journée, UTC)
 * ou, par compatibilité, une date-heure ISO. Une valeur illisible est un 400, jamais une `Invalid Date`.
 */
function parseDateQuery(raw: unknown, name: string, endOfDay: boolean): Date | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const invalid = () =>
    new BadRequestError(t('Paramètre invalide : {{name}}.', { name }), [
      { field: name, message: t('Date invalide (format aaaa-mm-jj).') }
    ]);
  if (typeof raw !== 'string' || raw.length > 40) throw invalid();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const day = zDay.safeParse(raw);
    if (!day.success || !day.data) throw invalid();
    return endOfDay ? dayEnd(day.data) : dayStart(day.data);
  }
  // Date-heure ISO (non couverte par zDay) : conservée telle quelle.
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) throw invalid();
  return date;
}

/**
 * Repond directement quand l'erreur porte deja son statut HTTP.
 *
 * Les `catch` de ce fichier classaient les erreurs au mot present dans leur
 * message (« introuvable », « invalide »). Un message reecrit changeait donc
 * son code HTTP : un refus metier devenait un 500 generique, et la raison du
 * refus n'atteignait plus l'ecran. Les erreurs de `lib/errors` disent
 * elles-memes leur statut ; c'est cette reponse-la qui prime.
 */
function repondreErreurPortee(res: Response, error: unknown): boolean {
  // Corps de requête illisible (Zod) : 400 avec le motif du premier champ en
  // cause. Sans cela, `createTicketSchema.parse` levait une ZodError dont le
  // message (un JSON) ne contient ni « invalide » ni « requis » : le `catch`
  // d'origine la rendait en 500 « Échec de la création du ticket ».
  if ((error as { name?: string } | null)?.name === 'ZodError') {
    const issues = visibleIssues(
      (error as { issues?: Array<{ code: string; path: Array<string | number>; message: string }> }).issues ?? []
    ).map(issue => ({ field: issue.path.join('.'), message: issue.message }));
    res.status(400).json({
      success: false,
      error: 'Validation Error',
      message: issues[0]?.message || t('Données invalides'),
      errors: issues,
      details: issues
    });
    return true;
  }

  const porteur = error as { status?: unknown; statusCode?: unknown };
  const statut = Number(porteur?.status ?? porteur?.statusCode);
  if (!Number.isInteger(statut) || statut < 400 || statut >= 600) {
    return false;
  }

  res.status(statut).json({
    success: false,
    message: (error as Error).message
  });
  return true;
}

/**
 * Périmètre du demandeur posé par `resolveMaintenanceRequesterScope`. Absent :
 * refus, jamais de repli permissif (le routeur aurait perdu sa garde).
 */
function requesterScopeOf(req: Request): MaintenanceRequesterScope {
  const scope = req.maintenanceRequester;
  if (!scope) {
    throw new ForbiddenError(t("Vous n'avez pas les droits nécessaires pour effectuer cette action."));
  }
  return scope;
}

/** Demandeur à imposer aux services : seulement pour un non-administrateur. */
function serviceRequester(scope: MaintenanceRequesterScope): MaintenanceRequester | undefined {
  return scope.isAdmin ? undefined : { userId: scope.userId, contactId: scope.contactId };
}

/**
 * Contact annoncé par le client (corps ou query) : lu pour un administrateur
 * seulement. Un non-administrateur n'a que le contact résolu côté serveur.
 */
function clientContactId(req: Request, scope: MaintenanceRequesterScope): string | undefined {
  return scope.isAdmin ? req.body?.tenantContactId || (req.query.tenantContactId as string | undefined) : undefined;
}

/**
 * Create a new maintenance ticket
 * POST /tenants/:tenantId/maintenance/tenant/tickets
 */
export async function createTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const scope = requesterScopeOf(req);
    const actorUserId = req.user?.userId;

    // Get tenant contact ID from request (could be from body, params, or user context)
    // Cast ciblé : `tenantContext` n'existe pas sur le type de `req.user` (il est
    // sur `req.tenantContext`). Lecture conservée à l'identique pour ne pas
    // changer le comportement ; à revoir séparément.
    const utilisateurAvecContexte = req.user as { userId: string; tenantContext?: { isClient?: boolean } } | undefined;
    // Non-administrateur : le contact vient du serveur (fiche résolue par
    // e-mail), jamais du client ; pas de bail exigé (écran web sans contact).
    const actorContactId = scope.isAdmin
      ? req.body.tenantContactId ||
        req.params.tenantContactId ||
        (utilisateurAvecContexte?.tenantContext?.isClient ? utilisateurAvecContexte.userId : undefined)
      : (scope.contactId ?? undefined);

    // Validate request body
    const validatedData = createTicketSchema.parse(req.body);

    const ticket = await createTicket(tenantId, validatedData, actorUserId, actorContactId, {
      requireActiveLease: scope.isAdmin ? Boolean(actorContactId) : false
    });

    res.status(201).json({
      success: true,
      data: transformWriteResult(ticket)
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error creating maintenance ticket:', error);
    if (error instanceof Error) {
      if (error.message.includes('Bail actif introuvable')) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
      if (error.message.includes('invalide') || error.message.includes('requis')) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la création du ticket de maintenance'
    });
  }
}

/**
 * List tenant tickets with filters
 * GET /tenants/:tenantId/maintenance/tenant/tickets
 */
export async function listTenantTicketsHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const scope = requesterScopeOf(req);
    const actorContactId = scope.isAdmin ? (req.query.tenantContactId as string | undefined) : undefined;

    const filters: any = {};
    const status = parseEnumParam(req.query.status, MaintenanceTicketStatus, 'status');
    if (status) {
      filters.status = status;
    }
    if (req.query.propertyId) {
      filters.propertyId = req.query.propertyId as string;
    }
    if (actorContactId) {
      filters.tenantContactId = actorContactId;
    }
    const tenantLeaseId = parseUuidQuery(req.query.leaseId, 'leaseId');
    if (tenantLeaseId) {
      filters.leaseId = tenantLeaseId;
    }
    const tenantSearch = parseSearchQuery(req.query.search);
    if (tenantSearch) {
      filters.search = tenantSearch;
    }
    const tenantPriority = parseEnumParam(req.query.priority, MaintenanceTicketPriority, 'priority');
    if (tenantPriority) {
      filters.priority = tenantPriority;
    }
    const tenantCategory = parseEnumParam(req.query.category, MaintenanceTicketCategory, 'category');
    if (tenantCategory) {
      filters.category = tenantCategory;
    }
    const tenantDateFrom = parseDateQuery(req.query.dateFrom, 'dateFrom', false);
    if (tenantDateFrom) {
      filters.dateFrom = tenantDateFrom;
    }
    const tenantDateTo = parseDateQuery(req.query.dateTo, 'dateTo', true);
    if (tenantDateTo) {
      filters.dateTo = tenantDateTo;
    }

    const { page, limit } = parsePagination(req.query, { defaultPage: 1, defaultLimit: 20 });

    const result = await getTenantTickets(tenantId, filters, { page, limit }, serviceRequester(scope));

    // Transform tickets from snake_case to camelCase
    const transformedTickets = result.tickets.map(transformTicketFields);

    res.status(200).json({
      success: true,
      data: transformedTickets,
      pagination: result.pagination
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error listing tenant tickets:', error);
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la récupération de la liste des tickets'
    });
  }
}

/**
 * Transform Prisma attachment to frontend format (snake_case to camelCase)
 */
function transformAttachment(attachment: any): any {
  return {
    id: attachment.id,
    ticketId: attachment.ticket_id,
    fileUrl: attachment.file_url,
    fileName: attachment.file_name,
    mimeType: attachment.mime_type,
    fileSize: attachment.file_size,
    uploadedByUserId: attachment.uploaded_by_user_id || undefined,
    uploadedByContactId: attachment.uploaded_by_contact_id || undefined,
    createdAt: attachment.created_at
  };
}

/**
 * Transform Prisma ticket basic fields from snake_case to camelCase
 */
function transformTicketFields(ticket: any): any {
  const transformed = {
    id: ticket.id,
    tenantId: ticket.tenant_id,
    propertyId: ticket.property_id,
    leaseId: ticket.lease_id || undefined,
    tenantContactId: ticket.tenant_contact_id || undefined,
    title: ticket.title,
    category: ticket.category,
    priority: ticket.priority,
    description: ticket.description,
    locationDetails: ticket.location_details || undefined,
    status: ticket.status,
    assignedVendorId: ticket.assigned_vendor_id || undefined,
    assignedToUserId: ticket.assigned_to_user_id || undefined,
    resolutionNotes: ticket.resolution_notes || undefined,
    declaredAt: ticket.declared_at,
    inProgressAt: ticket.in_progress_at || undefined,
    assignedAt: ticket.assigned_at || undefined,
    resolvedAt: ticket.resolved_at || undefined,
    canceledAt: ticket.canceled_at || undefined,
    createdAt: ticket.created_at,
    updatedAt: ticket.updated_at,
    // Include relations if they exist
    property: ticket.property
      ? {
          id: ticket.property.id,
          internalReference: ticket.property.internalReference,
          address: ticket.property.address,
          title: ticket.property.title
        }
      : undefined,
    lease: ticket.lease
      ? {
          id: ticket.lease.id,
          leaseNumber: ticket.lease.lease_number
        }
      : undefined,
    tenantContact: ticket.tenantContact
      ? {
          id: ticket.tenantContact.id,
          firstName: ticket.tenantContact.firstName,
          lastName: ticket.tenantContact.lastName,
          email: ticket.tenantContact.email
        }
      : undefined,
    assignedVendor:
      ticket.assignedVendor && ticket.assignedVendor.id
        ? {
            id: ticket.assignedVendor.id,
            name: ticket.assignedVendor.name || '',
            phone: ticket.assignedVendor.phone || undefined,
            email: ticket.assignedVendor.email || undefined,
            specialties: ticket.assignedVendor.specialties || undefined
          }
        : undefined,
    assignedToUser: ticket.assignedToUser
      ? {
          id: ticket.assignedToUser.id,
          email: ticket.assignedToUser.email,
          fullName: ticket.assignedToUser.fullName || undefined
        }
      : undefined
  };

  return transformed;
}

/**
 * Réponse d'une écriture (création, modification, annulation) : le ticket Prisma
 * brut (snake_case) enrichi des champs camelCase que décrit `TicketResponse`
 * côté web. Les clés d'origine sont conservées : aucun appelant existant ne casse.
 */
function transformWriteResult(ticket: any): any {
  return { ...ticket, ...transformTicketFields(ticket) };
}

function contractTiming(ticket: Pick<MaintenanceTicket, 'contract_due_date' | 'status'>) {
  const date = ticket.contract_due_date ?? null;
  return {
    contractDueDate: date?.toISOString().slice(0, 10) ?? null,
    contractOverdue: isOpenMaintenanceOverdue(ticket.status, date, startOfMaintenanceDay(new Date()))
  };
}

/**
 * Transform Prisma ticket to frontend format
 */
function transformTicket(ticket: any): any {
  return {
    ...transformTicketFields(ticket),
    attachments: (ticket.attachments || []).map(transformAttachment),
    comments: (ticket.comments || []).map((comment: any) => ({
      id: comment.id,
      ticketId: comment.ticket_id,
      authorType: comment.author_type,
      content: comment.content,
      authorUserId: comment.author_user_id || undefined,
      authorContactId: comment.author_contact_id || undefined,
      createdAt: comment.created_at,
      authorUser: comment.authorUser,
      authorContact: comment.authorContact
    })),
    statusHistory: (ticket.statusHistory || []).map((history: any) => ({
      id: history.id,
      ticketId: history.ticket_id,
      fromStatus: history.from_status || undefined,
      toStatus: history.to_status,
      note: history.note || undefined,
      changedByUserId: history.changed_by_user_id || undefined,
      changedAt: history.changed_at,
      changedByUser: history.changedByUser
    }))
  };
}

/**
 * Get ticket by ID with full details
 * GET /tenants/:tenantId/maintenance/tenant/tickets/:ticketId
 */
export async function getTenantTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const scope = requesterScopeOf(req);
    const actorContactId = scope.isAdmin ? (req.query.tenantContactId as string | undefined) : undefined;

    const ticket = await getTicketById(tenantId, ticketId, actorContactId, serviceRequester(scope));
    const transformedTicket = transformTicket(ticket);

    res.status(200).json({
      success: true,
      data: transformedTicket
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error getting ticket:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la récupération du ticket'
    });
  }
}

/**
 * Cancel or update a ticket
 * PATCH /tenants/:tenantId/maintenance/tenant/tickets/:ticketId
 * Routes to cancelTicketHandler if status: CANCELED, otherwise to updateTenantTicketHandler
 */
export async function cancelTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const scope = requesterScopeOf(req);
    const actorUserId = req.user?.userId;
    const actorContactId = clientContactId(req, scope);

    // If only status: CANCELED is provided, handle as cancellation
    if (req.body.status === 'CANCELED' && Object.keys(req.body).length === 1 + (req.body.tenantContactId ? 1 : 0)) {
      const ticket = await cancelTicket(tenantId, ticketId, actorContactId, actorUserId, serviceRequester(scope));

      res.status(200).json({
        success: true,
        data: transformWriteResult(ticket)
      });
      return;
    }

    // Otherwise, handle as update (will validate that status is DECLARED)
    // Remove status from body if present (tenants can't change status except to CANCELED)
    const updateData = { ...req.body };
    if (updateData.status && updateData.status !== 'CANCELED') {
      delete updateData.status;
    }

    // Validate request body
    const validatedData = updateTenantTicketSchema.parse(updateData);

    const ticket = await updateTenantTicket(
      tenantId,
      ticketId,
      validatedData,
      actorContactId,
      actorUserId,
      serviceRequester(scope)
    );

    res.status(200).json({
      success: true,
      data: transformWriteResult(ticket)
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error updating/canceling ticket:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
      if (
        error.message.includes('déjà annulé') ||
        error.message.includes('résolu') ||
        error.message.includes('Déclaré') ||
        error.message.includes('modifiés') ||
        error.message.includes('modification')
      ) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: "Échec de l'opération sur le ticket"
    });
  }
}

/**
 * Update ticket by tenant (title, description, category, priority, locationDetails)
 * PATCH /tenants/:tenantId/maintenance/tenant/tickets/:ticketId
 * Only allowed if ticket status is DECLARED
 */
export async function updateTenantTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const scope = requesterScopeOf(req);
    const actorUserId = req.user?.userId;
    const actorContactId = clientContactId(req, scope);

    // Validate request body
    const validatedData = updateTenantTicketSchema.parse(req.body);

    const ticket = await updateTenantTicket(
      tenantId,
      ticketId,
      validatedData,
      actorContactId,
      actorUserId,
      serviceRequester(scope)
    );

    res.status(200).json({
      success: true,
      data: transformWriteResult(ticket)
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error updating ticket:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
      if (
        error.message.includes('Déclaré') ||
        error.message.includes('modifiés') ||
        error.message.includes('modification')
      ) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la mise à jour du ticket'
    });
  }
}

/**
 * Delete ticket permanently
 * DELETE /tenants/:tenantId/maintenance/tenant/tickets/:ticketId
 */
export async function deleteTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const scope = requesterScopeOf(req);
    const actorUserId = req.user?.userId;
    const actorContactId = clientContactId(req, scope);

    await deleteTicket(tenantId, ticketId, actorContactId, actorUserId, serviceRequester(scope));

    res.status(200).json({
      success: true,
      message: 'Ticket supprimé définitivement'
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error deleting ticket:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
      if (
        error.message.includes('Déclaré') ||
        error.message.includes('Annulé') ||
        error.message.includes('supprimés')
      ) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la suppression du ticket'
    });
  }
}

/**
 * Add a comment to a ticket
 * POST /tenants/:tenantId/maintenance/tenant/tickets/:ticketId/comments
 */
export async function addCommentHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const scope = requesterScopeOf(req);
    const actorUserId = req.user?.userId;
    let actorContactId: string | undefined;

    if (!scope.isAdmin) {
      // Non-administrateur : seulement ses propres tickets (404 sinon), et
      // auteur = son contact résolu côté serveur, jamais celui du client.
      await assertTicketOwnedByRequester(tenantId, ticketId, scope);
      if (!scope.contactId) {
        throw new ForbiddenError(t('Votre fiche contact est introuvable : impossible de commenter.'));
      }
      actorContactId = scope.contactId;
    } else {
      actorContactId = clientContactId(req, scope);
    }

    // Administrateur : sans contact fourni, le reprendre du ticket ou de l'utilisateur
    if (scope.isAdmin && !actorContactId) {
      // Get ticket directly from Prisma to access tenant_contact_id
      const ticket = await prisma.maintenanceTicket.findFirst({
        where: {
          id: ticketId,
          tenant_id: tenantId
        },
        select: {
          tenant_contact_id: true
        }
      });

      if (ticket?.tenant_contact_id) {
        actorContactId = ticket.tenant_contact_id;
      } else if (actorUserId) {
        // If ticket doesn't have tenant_contact_id, try to find contact by user email
        const user = await prisma.user.findUnique({
          where: { id: actorUserId },
          select: { email: true }
        });

        if (user?.email) {
          const contact = await prisma.crmContact.findFirst({
            where: {
              tenantId: tenantId,
              email: user.email
            },
            select: { id: true }
          });

          if (contact) {
            actorContactId = contact.id;
          }
        }
      }
    }

    // Validate request body
    const validatedData = createCommentSchema.parse(req.body);

    // For tenant comments, use TENANT author type
    const comment = await addComment(
      tenantId,
      ticketId,
      validatedData,
      MaintenanceTicketCommentAuthorType.TENANT,
      undefined, // No user for tenant comments
      actorContactId
    );

    res.status(201).json({
      success: true,
      data: comment
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error adding comment:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
      if (error.message.includes('requis')) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: "Échec de l'ajout du commentaire"
    });
  }
}

/**
 * List all tickets for property managers (with advanced filters)
 * GET /tenants/:tenantId/maintenance/admin/tickets
 */
export async function listAllTicketsHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);

    const filters: any = {};
    if (req.query.propertyId) {
      filters.propertyId = req.query.propertyId as string;
    }
    const status = parseEnumParam(req.query.status, MaintenanceTicketStatus, 'status');
    if (status) {
      filters.status = status;
    }
    const priority = parseEnumParam(req.query.priority, MaintenanceTicketPriority, 'priority');
    if (priority) {
      filters.priority = priority;
    }
    const assignedVendorId = parseUuidQuery(req.query.assignedVendorId, 'assignedVendorId');
    if (assignedVendorId) {
      filters.assignedVendorId = assignedVendorId;
    }
    const category = parseEnumParam(req.query.category, MaintenanceTicketCategory, 'category');
    if (category) {
      filters.category = category;
    }
    const search = parseSearchQuery(req.query.search);
    if (search) {
      filters.search = search;
    }
    const dateFrom = parseDateQuery(req.query.dateFrom, 'dateFrom', false);
    if (dateFrom) {
      filters.dateFrom = dateFrom;
    }
    const dateTo = parseDateQuery(req.query.dateTo, 'dateTo', true);
    if (dateTo) {
      filters.dateTo = dateTo;
    }

    const { page, limit } = parsePagination(req.query, { defaultPage: 1, defaultLimit: 20 });

    const result = await getAllTickets(tenantId, filters, { page, limit });

    // Transform tickets from snake_case to camelCase
    const transformedTickets = result.tickets.map(transformTicketFields);

    res.status(200).json({
      success: true,
      data: transformedTickets,
      pagination: result.pagination
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error listing all tickets:', error);
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la récupération de la liste des tickets'
    });
  }
}

/**
 * Get ticket by ID for managers (full details)
 * GET /tenants/:tenantId/maintenance/admin/tickets/:ticketId
 */
export async function getTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;

    const ticket = await getTicketById(tenantId, ticketId);
    const transformedTicket = transformTicket(ticket);

    res.status(200).json({
      success: true,
      data: { ...transformedTicket, ...contractTiming(ticket) }
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error getting ticket:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la récupération du ticket'
    });
  }
}

/**
 * Update ticket (status, priority, vendor assignment, resolution notes)
 * PATCH /tenants/:tenantId/maintenance/admin/tickets/:ticketId
 */
export async function updateTicketHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const actorUserId = req.user?.userId;

    if (!actorUserId) {
      res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Authentification requise'
      });
      return;
    }

    // Validate request body
    const validatedData = updateTicketSchema.parse(req.body);

    const ticket = await updateTicket(tenantId, ticketId, validatedData, actorUserId);

    res.status(200).json({
      success: true,
      data: { ...transformWriteResult(ticket), ...contractTiming(ticket) }
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    // Safe error logging
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Error updating ticket:', errorMessage);

    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
      if (error.message.includes('invalide') || error.message.includes('inactif')) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }

    // Handle Zod validation errors
    if (error && typeof error === 'object' && 'issues' in error) {
      res.status(400).json({
        success: false,
        error: 'Validation Error',
        message: 'Données invalides',
        details: visibleIssues((error as any).issues)
      });
      return;
    }

    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: 'Échec de la mise à jour du ticket'
    });
  }
}

/**
 * Add a manager comment to a ticket
 * POST /tenants/:tenantId/maintenance/admin/tickets/:ticketId/comments
 */
export async function addManagerCommentHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { ticketId } = req.params;
    const actorUserId = req.user?.userId;

    if (!actorUserId) {
      res.status(401).json({
        success: false,
        error: 'Unauthorized',
        message: 'Authentification requise'
      });
      return;
    }

    // Validate request body
    const validatedData = createCommentSchema.parse(req.body);

    const comment = await addManagerComment(tenantId, ticketId, validatedData, actorUserId);

    res.status(201).json({
      success: true,
      data: comment
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error adding manager comment:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
      if (error.message.includes('requis')) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: "Échec de l'ajout du commentaire"
    });
  }
}

/**
 * Get maintenance history for a property
 * GET /tenants/:tenantId/maintenance/admin/properties/:propertyId/maintenance
 */
export async function getPropertyMaintenanceHistoryHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = getTenantIdFromRequest(req);
    const { propertyId } = req.params;

    const filters: any = {};
    const status = parseEnumParam(req.query.status, MaintenanceTicketStatus, 'status');
    if (status) {
      filters.status = status;
    }
    const category = parseEnumParam(req.query.category, MaintenanceTicketCategory, 'category');
    if (category) {
      filters.category = category;
    }

    const tickets = await getPropertyMaintenanceHistory(tenantId, propertyId, filters);

    // Transform tickets from snake_case to camelCase
    const transformedTickets = tickets.map(transformTicketFields);

    res.status(200).json({
      success: true,
      data: transformedTickets
    });
  } catch (error) {
    if (repondreErreurPortee(res, error)) {
      return;
    }
    console.error('Error getting property maintenance history:', error);
    if (error instanceof Error) {
      if (error.message.includes('introuvable')) {
        res.status(404).json({
          success: false,
          error: 'Not Found',
          message: error.message
        });
        return;
      }
    }
    res.status(500).json({
      success: false,
      error: 'Internal Server Error',
      message: "Échec de la récupération de l'historique de maintenance"
    });
  }
}
