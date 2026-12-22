import { Request, Response } from 'express';
import { z } from 'zod';
import { t } from '../i18n';
import { ensurePaymentReceipt, ensurePaymentReceiptsBatch } from '../lib/rental/payment-receipt';
import { asyncHandler, UnauthorizedError } from '../middleware/error-middleware';
import { getTenantIdFromRequest } from '../middleware/tenant-isolation-middleware';
import { toRentalDocumentDto } from '../services/rental-document-service';

/**
 * Quittance d'un paiement de loyer : `POST …/rental/payments/:paymentId/receipt` (idempotent) et
 * `POST …/rental/payments/receipts/batch`. Les erreurs typées des services remontent telles quelles.
 */

export const RECEIPT_BATCH_MAX = 50;

const paymentIdSchema = z.string().guid();
const emptyBodySchema = z.object({}).strict();

/** Liste d'identifiants : 1 à 50, sans doublon. */
export const guidListSchema = (key: string) =>
  z
    .object({
      [key]: z
        .array(z.string().guid())
        .min(1)
        .max(RECEIPT_BATCH_MAX)
        .refine(list => new Set(list).size === list.length, { error: () => t('Identifiants en double.') })
    })
    .strict();

const batchBodySchema = guidListSchema('paymentIds');

function requireActor(req: Request): string {
  const actorUserId = req.user?.userId;
  if (!actorUserId) throw new UnauthorizedError(t('Non authentifié'));
  return actorUserId;
}

/** POST /tenants/:tenantId/rental/payments/:paymentId/receipt */
export const ensurePaymentReceiptHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActor(req);
  const paymentId = paymentIdSchema.parse(req.params.paymentId);
  emptyBodySchema.parse(req.body ?? {});

  const { document, created } = await ensurePaymentReceipt(tenantId, paymentId, actorUserId);

  res.status(created ? 201 : 200).json({ success: true, data: toRentalDocumentDto(document), created });
});

/** POST /tenants/:tenantId/rental/payments/receipts/batch */
export const ensurePaymentReceiptsBatchHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = getTenantIdFromRequest(req);
  const actorUserId = requireActor(req);
  const { paymentIds } = batchBodySchema.parse(req.body ?? {}) as { paymentIds: string[] };

  // Client parti : on cesse de lancer des rendus. Jamais `req.destroyed` seul (vrai dès que le corps est lu).
  const results = await ensurePaymentReceiptsBatch(tenantId, paymentIds, actorUserId, {
    isAborted: () => res.destroyed || Boolean(req.socket?.destroyed)
  });

  res.json({ success: true, data: { results } });
});
