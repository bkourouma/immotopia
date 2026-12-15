import { Request, Response } from 'express';
import { asyncHandler, ForbiddenError, UnauthorizedError } from '../middleware/error-middleware';
import { sendPrivateFile } from '../lib/files/private-files';
import {
  getLeaseAttachmentFile,
  listLeaseAttachments,
  listLeaseAttachmentsQuerySchema,
  parseUploadPayload,
  updateLeaseAttachment,
  updateLeaseAttachmentSchema,
  uploadLeaseAttachment,
  type AttachmentActor
} from '../lib/lease-endings/attachments';

/**
 * Pièces déposées d'un bail — spec 053, contracts.md §5.1.
 *
 * Schémas zod stricts appelés en tête (`.parse()`), erreurs typées du service
 * remontées telles quelles par `asyncHandler` : aucun `try/catch` ici.
 * L'agence vient du contexte posé par `requireTenantAccess`, l'utilisateur du jeton.
 */

function tenantIdOf(req: Request): string {
  // Jamais `req.params.tenantId` : seul le contexte posé par `requireTenantAccess` fait foi.
  const tenantId = req.tenantContext?.tenantId;
  if (!tenantId) throw new ForbiddenError();
  return tenantId;
}

function actorOf(req: Request): AttachmentActor {
  const userId = req.user?.userId;
  if (!userId) throw new UnauthorizedError();
  return { userId };
}

export const listLeaseAttachmentsHandler = asyncHandler(async (req: Request, res: Response) => {
  const query = listLeaseAttachmentsQuerySchema.parse(req.query ?? {});
  const result = await listLeaseAttachments(tenantIdOf(req), req.params.leaseId, query, actorOf(req));
  res.json({ success: true, data: result.items, pagination: result.pagination });
});

export const uploadLeaseAttachmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const payload = parseUploadPayload(req.body?.payload);
  const data = await uploadLeaseAttachment(tenantIdOf(req), req.params.leaseId, payload, req.file, actorOf(req));
  res.status(201).json({ success: true, data });
});

export const downloadLeaseAttachmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const file = await getLeaseAttachmentFile(tenantIdOf(req), req.params.leaseId, req.params.documentId, actorOf(req));
  // Téléchargement (`attachment`) : le type ne doit jamais être deviné par le navigateur.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  sendPrivateFile(res, file);
});

export const updateLeaseAttachmentHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = updateLeaseAttachmentSchema.parse(req.body ?? {});
  const data = await updateLeaseAttachment(
    tenantIdOf(req),
    req.params.leaseId,
    req.params.documentId,
    body,
    actorOf(req)
  );
  res.json({ success: true, data });
});
