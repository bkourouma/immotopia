import type { Request, Response } from 'express';
import { asyncHandler, BadRequestError, ForbiddenError, UnauthorizedError } from '../middleware/error-middleware';
import { sendPrivateFile } from '../lib/files/private-files';
import {
  getOwnerLegalCase,
  getOwnerPortalDocumentFile,
  getTenantLeaseEnding,
  getTenantPortalDocumentFile,
  listOwnerLeaseEndings,
  listOwnerLegalCases,
  submitOwnerConsent,
  submitOwnerInstruction,
  submitTenantNotice,
  type OwnerPortalCtx,
  type TenantPortalCtx
} from '../services/portal-lease-ending-service';

/**
 * Portails locataire et propriétaire, fin de bail — contrôleur (spec 053, lot 7, contracts.md §10).
 *
 * Le contexte vient exclusivement de `req.tenantPortal` / `req.ownerPortal` (middlewares d'accès) :
 * aucun identifiant d'agence ni de bail du locataire n'est lu dans la requête. Les corps sont
 * validés en `.strict()` par le service (une ZodError remonte en 400) ; les erreurs typées du
 * service remontent par `asyncHandler`, sans `try/catch`.
 */

function userIdOf(req: Request): string {
  const userId = req.user?.userId;
  if (!userId) throw new UnauthorizedError();
  return userId;
}

function tenantCtx(req: Request): TenantPortalCtx {
  const portal = req.tenantPortal;
  if (!portal) throw new ForbiddenError('Accès portail locataire refusé.');
  return {
    tenantId: portal.tenantId,
    tenantClientId: portal.tenantClientId,
    leaseId: portal.leaseId,
    userId: userIdOf(req),
    readOnly: Boolean(portal.readOnly)
  };
}

function ownerCtx(req: Request): OwnerPortalCtx {
  const portal = req.ownerPortal;
  if (!portal) throw new ForbiddenError('Accès portail propriétaire refusé.');
  return {
    tenantId: portal.tenantId,
    tenantClientId: portal.tenantClientId,
    propertyIds: portal.propertyIds,
    userId: userIdOf(req)
  };
}

// ==================== Portail locataire (§10.1) ====================

export const getTenantLeaseEndingHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await getTenantLeaseEnding(tenantCtx(req)) });
});

export const submitTenantNoticeHandler = asyncHandler(async (req: Request, res: Response) => {
  const file = req.file
    ? { buffer: req.file.buffer, mimetype: req.file.mimetype, originalname: req.file.originalname }
    : undefined;
  if (req.file && !req.file.buffer?.length) {
    throw new BadRequestError('Le fichier est vide.', [{ field: 'file', message: 'Fichier vide.' }]);
  }
  const data = await submitTenantNotice(tenantCtx(req), req.body?.payload, file);
  res.status(201).json({ success: true, data });
});

export const downloadTenantLeaseEndingDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const file = await getTenantPortalDocumentFile(tenantCtx(req), req.params.documentId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  sendPrivateFile(res, file);
});

// ==================== Portail propriétaire (§10.2) ====================

export const listOwnerLeaseEndingsHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await listOwnerLeaseEndings(ownerCtx(req)) });
});

export const submitOwnerInstructionHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({
    success: true,
    data: await submitOwnerInstruction(ownerCtx(req), req.params.leaseId, req.body ?? {})
  });
});

export const listOwnerLegalCasesHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await listOwnerLegalCases(ownerCtx(req)) });
});

export const getOwnerLegalCaseHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({ success: true, data: await getOwnerLegalCase(ownerCtx(req), req.params.caseId) });
});

export const submitOwnerConsentHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json({
    success: true,
    data: await submitOwnerConsent(ownerCtx(req), req.params.caseId, req.body ?? {})
  });
});

export const downloadOwnerLeaseEndingDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const file = await getOwnerPortalDocumentFile(ownerCtx(req), req.params.documentId);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  sendPrivateFile(res, file);
});
