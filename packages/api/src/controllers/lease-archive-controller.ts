import { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, ForbiddenError, NotFoundError, UnauthorizedError } from '../middleware/error-middleware';
import { parsePagination } from '../utils/pagination-helper';
import {
  archiveLease,
  closeLease,
  getClosureCheck,
  listRetention,
  reopenLease,
  unarchiveLease
} from '../services/lease-archive-service';
import { prepareLeaseDossierExport } from '../lib/lease-endings/archive/dossier-export';

/**
 * Clôture, archivage, réouverture, export — spec 053, lot 6 (contrats : contracts.md §7).
 *
 * Corps et requêtes validés par des schémas zod stricts (`.parse()` en tête) ;
 * identifiant de chemin mal formé = 404. L'agence vient du contexte posé par
 * `requireTenantAccess`, l'acteur du jeton. Aucun `try/catch`.
 */
const leaseIdSchema = z.string().guid();

const closeBodySchema = z.strictObject({
  note: z.string().max(1000).nullable().optional(),
  archive: z.boolean().optional()
});

const reopenBodySchema = z.strictObject({
  reason: z.string().trim().min(10).max(1000)
});

const retentionQuerySchema = z.strictObject({
  status: z.enum(['expired', 'upcoming', 'all']).optional(),
  page: z.unknown().optional(),
  limit: z.unknown().optional()
});

function tenantIdOf(req: Request): string {
  // Jamais `req.params.tenantId` : seul le contexte posé par `requireTenantAccess` fait foi.
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

function actorIdOf(req: Request): string {
  const userId = req.user?.userId;
  if (!userId) throw new UnauthorizedError();
  return userId;
}

function leaseIdOf(req: Request): string {
  const parsed = leaseIdSchema.safeParse(req.params.leaseId);
  if (!parsed.success) throw new NotFoundError('Ressource introuvable.');
  return parsed.data;
}

export const listRetentionHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = retentionQuerySchema.parse(req.query ?? {});
  const { page, limit } = parsePagination(req.query, { defaultPage: 1, defaultLimit: 50 });
  const result = await listRetention(tenantIdOf(req), { status: query.status, page, limit });
  res.json({ success: true, data: result.items, pagination: result.pagination });
});

export const getClosureCheckHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await getClosureCheck(tenantIdOf(req), leaseIdOf(req));
  res.json({ success: true, data });
});

export const closeLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = closeBodySchema.parse(req.body ?? {});
  const data = await closeLease(tenantIdOf(req), actorIdOf(req), leaseIdOf(req), body);
  res.json({ success: true, data });
});

export const archiveLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await archiveLease(tenantIdOf(req), actorIdOf(req), leaseIdOf(req));
  res.json({ success: true, data });
});

export const unarchiveLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const data = await unarchiveLease(tenantIdOf(req), actorIdOf(req), leaseIdOf(req));
  res.json({ success: true, data });
});

export const reopenLeaseHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = reopenBodySchema.parse(req.body ?? {});
  const data = await reopenLease(tenantIdOf(req), actorIdOf(req), leaseIdOf(req), body);
  res.json({ success: true, data });
});

export const exportLeaseDossierHandler = asyncHandler(async (req: Request, res: Response) => {
  const leaseId = leaseIdOf(req);
  // Toutes les validations (404, 413) ont lieu avant le moindre octet.
  const prepared = await prepareLeaseDossierExport({
    tenantId: tenantIdOf(req),
    leaseId,
    actorUserId: actorIdOf(req)
  });
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${prepared.fileName}"; filename*=UTF-8''${encodeURIComponent(prepared.fileName)}`
  );
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  await prepared.pipeTo(res);
});
