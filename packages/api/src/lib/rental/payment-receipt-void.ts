import { RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import type { PrismaTransactionClient } from '../../utils/database';

/** Le minimum du client de transaction dont dépend l'annulation : le prélèvement passe un client simulé en test. */
type ReceiptVoidClient = Pick<PrismaTransactionClient, 'rentalDocument'>;

/**
 * Une quittance n'a de valeur que tant que son paiement est réussi : quand le paiement le quitte (annulé,
 * échoué, remboursé), ses quittances FINAL passent VOID. À appeler dans la transaction qui change le statut.
 * Idempotent (aucune quittance FINAL : rien à écrire). Si le paiement redevient réussi, une nouvelle quittance
 * se génère ; l'ancienne reste VOID.
 *
 * Module volontairement sans dépendance lourde : importé par le service des paiements, il ne doit pas tirer
 * la génération de documents (cycle d'import).
 */
export async function voidReceiptsOfPaymentTx(
  tx: ReceiptVoidClient,
  tenantId: string,
  paymentId: string
): Promise<number> {
  const result = await tx.rentalDocument.updateMany({
    where: {
      tenant_id: tenantId,
      payment_id: paymentId,
      type: RentalDocumentType.RENT_RECEIPT,
      status: RentalDocumentStatus.FINAL
    },
    data: { status: RentalDocumentStatus.VOID }
  });
  return result.count;
}
