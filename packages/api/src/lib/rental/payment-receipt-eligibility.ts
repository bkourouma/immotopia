import { RentalPaymentStatus } from '@prisma/client';
import { t } from '../../i18n';
import { BadRequestError, NotFoundError } from '../../middleware/error-middleware';
import { prisma } from '../../utils/database';

/**
 * Éligibilité d'un paiement à une quittance : UNE seule définition, partagée par la génération de documents
 * (`document-generation-service`) et la quittance idempotente (`payment-receipt`).
 *
 * Module volontairement léger : il n'importe ni l'un ni l'autre (pas de cycle d'import).
 */

export type ReceiptIneligibleReason = 'NOT_SUCCESS' | 'NO_LEASE';

/** Le paiement existe mais ne donne pas droit à une quittance (400). */
export class ReceiptNotEligibleError extends BadRequestError {
  constructor(
    readonly reason: ReceiptIneligibleReason,
    message: string
  ) {
    super(message);
    this.name = 'ReceiptNotEligibleError';
  }
}

/**
 * Une quittance exige un paiement réussi, rattaché à un bail. Paiement inconnu ou d'une autre agence :
 * `NotFoundError` (même réponse). Sinon `ReceiptNotEligibleError` (NOT_SUCCESS / NO_LEASE).
 */
export async function assertReceiptPaymentEligible(tenantId: string, paymentId: string): Promise<void> {
  const payment = await prisma.rentalPayment.findFirst({
    where: { id: paymentId, tenant_id: tenantId },
    select: { id: true, status: true, lease_id: true }
  });
  if (!payment) throw new NotFoundError(t('Paiement introuvable'));
  if (payment.status !== RentalPaymentStatus.SUCCESS) {
    throw new ReceiptNotEligibleError('NOT_SUCCESS', t('Seul un paiement réussi donne droit à une quittance.'));
  }
  if (!payment.lease_id) {
    throw new ReceiptNotEligibleError('NO_LEASE', t("Ce paiement n'est lié à aucun bail : aucune quittance possible."));
  }
}
