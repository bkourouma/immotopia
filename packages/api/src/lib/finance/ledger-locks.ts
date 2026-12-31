/**
 * Verrous du grand livre des comptes de tiers.
 *
 * Le solde d'un compte se lit puis se réécrit : deux transactions qui le lisent
 * en même temps calculent sur la même base, et la seconde efface le mouvement de
 * la première. Le compte se verrouille donc AVANT la lecture de son solde.
 * `appendThirdPartyMovementTx` (`ledger.ts`) le fait pour tout le monde.
 *
 * **Ordre commun**, à respecter par toute transaction qui prend plusieurs
 * verrous ; dans un autre ordre, deux gestes simultanés s'attendent l'un l'autre
 * et PostgreSQL annule l'un des deux (40P01) :
 *
 * 1. le paiement (`rental_payments`) ;
 * 2. le bail (`rental_leases`) ;
 * 3. ses échéances (`rental_installments`), par identifiant ;
 * 4. le compte du locataire ;
 * 5. les comptes des associés, par identifiant.
 *
 * Exception connue : la campagne de facturation impute les avances
 * (`applyAdvancesTx`, `billing-run.ts`) en désignant des paiements alors qu'elle
 * tient déjà le compte du locataire.
 *
 * Reprendre un verrou déjà tenu par la transaction est sans effet : un appelant
 * qui écrit sur plusieurs comptes les verrouille d'avance, dans cet ordre.
 */
import type { PrismaTransactionClient } from '../../utils/database';

/**
 * Verrouille des comptes de tiers jusqu'à la fin de la transaction, par ordre
 * d'identifiant. Renvoie le nombre de comptes trouvés dans l'agence.
 *
 * `FOR NO KEY UPDATE` et non `FOR UPDATE` : c'est le verrou que prend la mise à
 * jour du solde. Il sérialise les mouvements entre eux sans bloquer les écritures
 * qui ne font que désigner le compte par une clé étrangère (lignes de journal).
 */
export async function lockThirdPartyAccountsTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  accountIds: string[]
): Promise<number> {
  const ids = [...new Set(accountIds)];
  if (ids.length === 0) {
    return 0;
  }
  const rows = await tx.$queryRaw<
    Array<{ id: string }>
  >`SELECT id FROM third_party_accounts WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId} ORDER BY id FOR NO KEY UPDATE`;
  return rows.length;
}

/**
 * Verrouille un compte de lot (copropriété) jusqu'à la fin de la transaction.
 * `appendOwnerAccountTransactionTx` (`ledger.ts`) le fait avant de lire le solde :
 * les pénalités, les remises, les ajustements au crédit et le rapprochement ne
 * prennent pas le verrou consultatif du lot (`lockLotTx`, `syndics/charge-allocation.ts`)
 * qui sérialise les règlements, les appels de charges et les ajustements au débit.
 *
 * **Ordre en copropriété** : le lot (`lockLotTx`), le verrou du rapprochement
 * (`owner-account-ledger:`), le compte du lot, puis les fonds (`lockFundsTx`). Ne
 * jamais demander un lot en tenant son compte. Qui écrit sur plusieurs lots les
 * parcourt par identifiant (`compareLotIdsForLocking`) ; s'il crédite des fonds
 * entre deux lots, il les verrouille tous d'avance (validation d'une déclaration).
 */
export async function lockLotAccountTx(tx: PrismaTransactionClient, accountId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM owner_accounts WHERE id = ${accountId}::uuid FOR NO KEY UPDATE`;
}

/**
 * Verrouille un bail puis toutes ses échéances, avant de les lire pour les
 * recalculer, les annuler, les supprimer ou les régler. Même verrou et même ordre
 * sur les échéances que l'affectation d'un règlement (`allocatePaymentTx`) : un
 * règlement en cours finit d'abord, et l'échéance se relit réglée.
 */
export async function lockLeaseAndInstallmentsTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  leaseId: string
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR NO KEY UPDATE`;
  await tx.$queryRaw`SELECT id FROM rental_installments WHERE lease_id = ${leaseId}::uuid AND tenant_id = ${tenantId} ORDER BY id FOR UPDATE`;
}

/**
 * Verrouille un bail à supprimer, après ses échéances et avant tout compte.
 *
 * `FOR UPDATE` attend aussi les écritures qui ne font que désigner le bail, donc
 * un paiement en cours d'enregistrement : il devient visible, et la suppression
 * peut se refuser. Pris plus tard, par le `DELETE`, ce verrou s'interbloquerait
 * avec ce paiement, qui attend alors le compte du locataire.
 */
export async function lockLeaseForDeletionTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  leaseId: string
): Promise<void> {
  await lockLeaseAndInstallmentsTx(tx, tenantId, leaseId);
  await tx.$queryRaw`SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
}
