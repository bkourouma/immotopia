import { Request, Response } from 'express';
import { z } from 'zod';
import { asyncHandler, ForbiddenError, UnauthorizedError } from '../middleware/error-middleware';
import { toDocumentRef } from '../lib/lease-endings/attachments';
import { generateLeaseEndingDocumentsBulk } from '../lib/lease-endings/documents/bulk';
import { BULK_DOC_TYPES, listLeaseEndingDocTypes } from '../lib/lease-endings/documents/doc-type-registry';
import {
  generateLeaseEndingDocument,
  LEASE_ENDING_DOC_TYPES,
  type LeaseEndingDocType
} from '../lib/lease-endings/documents/generate';

/**
 * Génération des documents de fin de bail — spec 053, contracts.md §5.2.
 *
 * Schémas zod stricts appelés en tête (`.parse()`), erreurs typées des services remontées
 * telles quelles par `asyncHandler` : aucun `try/catch` ici. L'agence vient du contexte
 * posé par `requireTenantAccess`, l'utilisateur du jeton ; jamais du corps de la requête.
 * La réponse ne porte que la référence du document (`DocumentRef` : téléchargement par la
 * route authentifiée des pièces du bail), jamais un chemin disque.
 */

const uuid = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.');
const instant = z.string().refine(value => !Number.isNaN(Date.parse(value)), 'Date et heure invalides.');
const money = z.union([z.number().nonnegative().finite(), z.string().regex(/^\d+(\.\d{1,2})?$/, 'Montant invalide.')]);

const docTypeSchema = z.enum(LEASE_ENDING_DOC_TYPES as unknown as [LeaseEndingDocType, ...LeaseEndingDocType[]]);

const extraSchema = z
  .object({
    meetingAt: instant.optional(),
    meetingPlace: z.string().trim().max(500).optional(),
    documentsToBring: z.string().trim().max(2000).optional(),
    paymentDeadlineDays: z.number().int().min(1).max(365).optional(),
    attachmentIds: z.array(uuid).max(100).optional(),
    recipientPartnerId: uuid.optional(),
    proposedRent: money.optional(),
    proposedTermMonths: z.number().int().min(1).max(600).optional(),
    vacateBy: day.optional()
  })
  .strict();

export const generateLeaseEndingDocumentSchema = z
  .object({
    docType: docTypeSchema,
    leaseId: uuid,
    noticeId: uuid.nullish(),
    exitId: uuid.nullish(),
    legalCaseId: uuid.nullish(),
    paymentPlanId: uuid.nullish(),
    leaseEventId: uuid.nullish(),
    legalCaseStepId: uuid.nullish(),
    templateId: uuid.nullish(),
    extra: extraSchema.optional(),
    sendForSignature: z.boolean().optional()
  })
  .strict();

export const bulkLeaseEndingDocumentsSchema = z
  .object({
    docType: z.enum(BULK_DOC_TYPES),
    leaseIds: z.array(uuid).min(1).max(200)
  })
  .strict();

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

export const generateLeaseEndingDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = generateLeaseEndingDocumentSchema.parse(req.body ?? {});
  const tenantId = tenantIdOf(req);
  const result = await generateLeaseEndingDocument({
    ...body,
    tenantId,
    actorUserId: actorIdOf(req)
  });
  res.status(201).json({
    success: true,
    data: {
      document: toDocumentRef(result.document, tenantId, body.leaseId),
      signatureRequestId: result.signatureRequestId,
      ...(result.signatureError ? { signatureError: result.signatureError } : {})
    }
  });
});

export const generateLeaseEndingDocumentsBulkHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = bulkLeaseEndingDocumentsSchema.parse(req.body ?? {});
  const data = await generateLeaseEndingDocumentsBulk({
    tenantId: tenantIdOf(req),
    actorUserId: actorIdOf(req),
    docType: body.docType,
    leaseIds: body.leaseIds
  });
  res.json({ success: true, data });
});

export const listLeaseEndingDocumentTypesHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.json({ success: true, data: listLeaseEndingDocTypes() });
});
