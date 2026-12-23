import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/error-middleware';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { sendDocumentsArchive } from '../services/rental-document-archive-service';
import { guidListSchema } from './rental-payment-receipt-controller';

const archiveBodySchema = guidListSchema('documentIds');

/**
 * POST /tenants/:tenantId/rental/documents/archive : archive ZIP des documents choisis (1 à 50).
 * Même permission que le téléchargement unitaire ; rien n'est écrit avant que tous les fichiers soient lus.
 */
export const downloadDocumentsArchiveHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const { documentIds } = archiveBodySchema.parse(req.body ?? {}) as { documentIds: string[] };

  await sendDocumentsArchive(tenantId, documentIds, res);
});
