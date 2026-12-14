import { AppError, NotFoundError } from '../../middleware/error-middleware';
import type { PrismaTransactionClient } from '../../utils/database';

/**
 * Garde « bail clos » (spec 053, data-model §8, contracts §0).
 *
 * À appeler en tête de toute écriture liée à un bail. Un bail clos
 * (`closed_at` posé) est en lecture seule ; la seule exception est la
 * réouverture (lot 6), qui n'appelle simplement pas cette garde.
 *
 * `client` est le client Prisma ou un client de transaction (`PrismaTransactionClient`
 * accepte les deux ; l'union `PrismaClient | TransactionClient` fait échouer tsc sur
 * le client étendu de l'application).
 *
 * @throws NotFoundError bail introuvable ou d'une autre agence (même erreur)
 * @throws AppError 409 `LEASE_CLOSED` bail clos
 */
export async function assertLeaseWritable(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string
): Promise<void> {
  const lease = await client.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { closed_at: true }
  });

  if (!lease) {
    throw new NotFoundError('Bail introuvable.');
  }

  if (lease.closed_at) {
    throw new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED');
  }
}
