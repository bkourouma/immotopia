import { PropertyAvailability, RentalLeaseStatus } from '@prisma/client';
import { NotFoundError } from '../../middleware/error-middleware';
import type { PrismaTransactionClient } from '../../utils/database';
import { assertLeaseWritable } from './lease-guards';
import { getPropertyForTenant } from '../../utils/property-tenant-guard';

export interface RelistingAvailabilityResult {
  leaseId: string;
  propertyId: string;
  availableFrom: Date | null;
  availability: PropertyAvailability;
}

/**
 * SEULE écriture de `RentalLease.relisting_available_from` et de
 * `Property.availability` pour la spec 053 (remise en location anticipée).
 *
 * - date non nulle : pose la colonne et passe le bien `SOON_AVAILABLE` ;
 * - null : remet la colonne à null et le bien à `UNAVAILABLE` tant que le bail
 *   l'occupe (ACTIVE, SUSPENDED, ou ENDED sans remise des clés) ; sinon la
 *   disponibilité du bien n'est pas modifiée.
 */
export async function setRelistingAvailability(
  tx: PrismaTransactionClient,
  tenantId: string,
  leaseId: string,
  availableFrom: Date | null
): Promise<RelistingAvailabilityResult> {
  await assertLeaseWritable(tx, tenantId, leaseId);

  const lease = await tx.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { id: true, property_id: true, status: true, keys_returned_at: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');

  const property = await getPropertyForTenant(lease.property_id, tenantId);

  let availability: PropertyAvailability = property.availability;
  if (availableFrom) {
    availability = PropertyAvailability.SOON_AVAILABLE;
  } else {
    const occupies =
      lease.status === RentalLeaseStatus.ACTIVE ||
      lease.status === RentalLeaseStatus.SUSPENDED ||
      (lease.status === RentalLeaseStatus.ENDED && !lease.keys_returned_at);
    if (occupies) availability = PropertyAvailability.UNAVAILABLE;
  }

  await tx.rentalLease.update({
    where: { id: lease.id, tenant_id: tenantId },
    data: { relisting_available_from: availableFrom }
  });
  if (availability !== property.availability) {
    await tx.property.update({ where: { id: property.id, tenantId }, data: { availability } });
  }

  return { leaseId: lease.id, propertyId: property.id, availableFrom, availability };
}
