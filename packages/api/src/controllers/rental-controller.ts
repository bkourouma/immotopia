import { Request, Response } from 'express';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { z } from 'zod';
import {
  createLease,
  getLeaseById,
  updateLease,
  listLeases,
  updateLeaseStatus,
  addCoRenter,
  removeCoRenter,
  listCoRenters,
  deleteLease
} from '../services/rental-lease-service';
import { RentalLeaseStatus } from '@prisma/client';
import { asyncHandler, UnauthorizedError, NotFoundError, BadRequestError } from '../middleware/error-middleware';
import { parsePagination } from '../utils/pagination-helper';
import { parseEnumParam } from '../utils/query-params';
import { createLeaseSchema, updateLeaseSchema } from '../lib/rental/schemas';
import { parseLeaseListExtras } from '../lib/rental/lease-list-filters';
import { dayEnd, dayStart } from '../utils/list-query-schemas';
import { hasPermission } from '../services/permission-service';

const updateLeaseStatusSchema = z.object({
  status: z.enum(['DRAFT', 'ACTIVE', 'SUSPENDED', 'ENDED', 'CANCELED']),
  /** Remise des clés (H4) : libère le bien à la fin du bail. */
  keysReturnedAt: z.string().datetime().optional()
});

const addCoRenterSchema = z.object({
  renterClientId: z.string().min(1)
});

/** Pièces de contentieux (053) : visibles seulement avec RENTAL_LITIGATION_VIEW. */
async function canViewLitigation(req: Request, tenantId: string): Promise<boolean> {
  const userId = req.user?.userId;
  if (!userId) return false;
  return hasPermission(userId, 'RENTAL_LITIGATION_VIEW', tenantId);
}

function requireActorUserId(req: Request): string {
  const actorUserId = req.user?.userId;
  if (!actorUserId) {
    throw new UnauthorizedError('Non authentifié');
  }
  return actorUserId;
}

/**
 * Create a new lease
 * POST /tenants/:tenantId/rental/leases
 */
export const createLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActorUserId(req);

  // Validate request body
  const validatedData = createLeaseSchema.parse(req.body);

  // Convert date strings to Date objects with validation
  const leaseData = {
    ...validatedData,
    startDate: new Date(validatedData.startDate),
    endDate: validatedData.endDate ? new Date(validatedData.endDate) : undefined,
    moveInDate: validatedData.moveInDate ? new Date(validatedData.moveInDate) : undefined,
    moveOutDate: validatedData.moveOutDate ? new Date(validatedData.moveOutDate) : undefined
  };

  // Validate that dates are valid Date objects
  if (isNaN(leaseData.startDate.getTime())) {
    throw new BadRequestError('Date de début invalide');
  }
  if (leaseData.endDate && isNaN(leaseData.endDate.getTime())) {
    throw new BadRequestError('Date de fin invalide');
  }
  if (leaseData.moveInDate && isNaN(leaseData.moveInDate.getTime())) {
    throw new BadRequestError("Date d'emménagement invalide");
  }
  if (leaseData.moveOutDate && isNaN(leaseData.moveOutDate.getTime())) {
    throw new BadRequestError('Date de déménagement invalide');
  }

  const lease = await createLease(tenantId, leaseData, actorUserId, await canViewLitigation(req, tenantId));

  res.status(201).json({
    success: true,
    data: lease
  });
});

/**
 * Get lease by ID
 * GET /tenants/:tenantId/rental/leases/:leaseId
 */
export const getLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId } = req.params;

  const lease = await getLeaseById(tenantId, leaseId, await canViewLitigation(req, tenantId));

  if (!lease) {
    throw new NotFoundError('Bail non trouvé');
  }

  res.json({
    success: true,
    data: lease
  });
});

/**
 * List leases
 * GET /tenants/:tenantId/rental/leases
 */
export const listLeasesHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { status, propertyId, primaryRenterClientId } = req.query;

  const filters: any = {};
  const statusFilter = parseEnumParam(status, RentalLeaseStatus, 'status');
  if (statusFilter) {
    filters.status = statusFilter;
  }
  if (propertyId) {
    filters.propertyId = propertyId as string;
  }
  if (primaryRenterClientId) {
    filters.primaryRenterClientId = primaryRenterClientId as string;
  }
  // Paramètres de recherche, d'échéance, d'archivage et de tri : 400 si l'un est invalide.
  const extras = parseLeaseListExtras(req.query);
  if (extras.search) filters.search = extras.search;
  if (extras.endFrom) filters.endFrom = dayStart(extras.endFrom);
  if (extras.endTo) filters.endTo = dayEnd(extras.endTo);
  if (extras.archived) filters.archived = extras.archived;
  if (extras.sort) filters.sort = extras.sort;
  if (extras.order) filters.order = extras.order;

  const { page, limit } = parsePagination(req.query);

  const result = await listLeases(tenantId, filters, { page, limit });

  res.json({
    success: true,
    ...result
  });
});

/**
 * Update lease
 * PATCH /tenants/:tenantId/rental/leases/:leaseId
 */
export const updateLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId } = req.params;
  const actorUserId = requireActorUserId(req);

  // Validate request body
  const validatedData = updateLeaseSchema.parse(req.body);

  // Convert date strings to Date objects with validation
  const updateData: any = { ...validatedData };
  // Le schéma tolère une date vide : « absent » (inchangée), jamais une chaîne vide envoyée à Prisma (500).
  // Retirer une date se fait avec `null`.
  for (const key of ['endDate', 'moveInDate', 'moveOutDate'] as const) {
    const value = validatedData[key];
    if (typeof value === 'string' && value.trim() === '') {
      delete updateData[key];
      delete (validatedData as Record<string, unknown>)[key];
    }
  }
  if (validatedData.endDate) {
    updateData.endDate = new Date(validatedData.endDate);
    if (isNaN(updateData.endDate.getTime())) {
      throw new BadRequestError('Date de fin invalide');
    }
  }
  if (validatedData.moveInDate) {
    updateData.moveInDate = new Date(validatedData.moveInDate);
    if (isNaN(updateData.moveInDate.getTime())) {
      throw new BadRequestError("Date d'emménagement invalide");
    }
  }
  if (validatedData.moveOutDate) {
    updateData.moveOutDate = new Date(validatedData.moveOutDate);
    if (isNaN(updateData.moveOutDate.getTime())) {
      throw new BadRequestError('Date de déménagement invalide');
    }
  }

  const lease = await updateLease(tenantId, leaseId, updateData, actorUserId, await canViewLitigation(req, tenantId));

  res.json({
    success: true,
    data: lease,
    // Échéances non commencées recalculées au nouveau loyer (BUG-2026-11-03-018).
    installmentsRepriced: lease.installmentsRepriced
  });
});

/**
 * Update lease status
 * PATCH /tenants/:tenantId/rental/leases/:leaseId/status
 */
export const updateLeaseStatusHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId } = req.params;
  const actorUserId = requireActorUserId(req);

  // Validate request body
  const validatedData = updateLeaseStatusSchema.parse(req.body);

  const lease = await updateLeaseStatus(
    tenantId,
    leaseId,
    validatedData.status as RentalLeaseStatus,
    actorUserId,
    await canViewLitigation(req, tenantId),
    { keysReturnedAt: validatedData.keysReturnedAt }
  );

  res.json({
    success: true,
    data: lease
  });
});

/**
 * Add co-renter to lease
 * POST /tenants/:tenantId/rental/leases/:leaseId/co-renters
 */
export const addCoRenterHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId } = req.params;
  const actorUserId = requireActorUserId(req);

  // Validate request body
  const validatedData = addCoRenterSchema.parse(req.body);

  const lease = await addCoRenter(tenantId, leaseId, validatedData.renterClientId, actorUserId);

  res.status(201).json({
    success: true,
    data: lease
  });
});

/**
 * Remove co-renter from lease
 * DELETE /tenants/:tenantId/rental/leases/:leaseId/co-renters/:renterClientId
 */
export const removeCoRenterHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId, renterClientId } = req.params;
  const actorUserId = requireActorUserId(req);

  await removeCoRenter(tenantId, leaseId, renterClientId, actorUserId);

  res.json({
    success: true,
    message: 'Co-locataire retiré avec succès'
  });
});

/**
 * List co-renters for a lease
 * GET /tenants/:tenantId/rental/leases/:leaseId/co-renters
 */
export const listCoRentersHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId } = req.params;

  const coRenters = await listCoRenters(tenantId, leaseId);

  res.json({
    success: true,
    data: coRenters
  });
});

/**
 * Delete a lease
 * DELETE /tenants/:tenantId/rental/leases/:leaseId
 */
export const deleteLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { leaseId } = req.params;
  const actorUserId = requireActorUserId(req);

  await deleteLease(tenantId, leaseId, actorUserId);

  res.json({
    success: true,
    message: 'Bail supprimé avec succès'
  });
});
