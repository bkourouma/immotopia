import { t } from '../../../i18n';
import type { PrismaTransactionClient } from '../../../utils/database';

/**
 * Notification IN_APP des gestionnaires d'un bail (spec 053, lot 2).
 *
 * Gestionnaire = `created_by_user_id` du bail s'il est utilisateur actif ET membre
 * ACTIF de l'agence ; sinon les administrateurs actifs de l'agence (rôle
 * TENANT_ADMIN, même requête que `patrimoine/insurance-alerts.ts`).
 * Aucun `include: { user: true }` : seuls `id` et `fullName` sont lus.
 */
export interface NotifyLeaseManagersInput {
  tenantId: string;
  leaseId: string;
  key: 'LEASE_ENDING_MANAGER_ALERT';
  title: string;
  body: string;
  link?: string;
  relatedEntityId: string;
}

interface ManagerRecipient {
  id: string;
  fullName: string | null;
}

/** Lien de la fiche du bail dans l'application. */
export function leaseDetailLink(tenantId: string, leaseId: string): string {
  return `/tenant/${tenantId}/rental/leases/${leaseId}`;
}

export async function resolveLeaseManagers(
  client: PrismaTransactionClient,
  tenantId: string,
  leaseId: string
): Promise<ManagerRecipient[]> {
  const lease = await client.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { created_by_user_id: true }
  });

  if (lease?.created_by_user_id) {
    const owner = await client.user.findFirst({
      where: {
        id: lease.created_by_user_id,
        isActive: true,
        memberships: { some: { tenantId, status: 'ACTIVE' } }
      },
      select: { id: true, fullName: true }
    });
    if (owner) return [owner];
  }

  const role = await client.role.findUnique({ where: { key: 'TENANT_ADMIN' }, select: { id: true } });
  if (!role) return [];
  const links = await client.userRole.findMany({ where: { tenantId, roleId: role.id }, select: { userId: true } });
  const ids = [...new Set(links.map(link => link.userId))];
  if (ids.length === 0) return [];
  return client.user.findMany({
    where: { id: { in: ids }, isActive: true },
    select: { id: true, fullName: true }
  });
}

/** Crée une notification IN_APP par gestionnaire ; retourne le nombre de notifications créées. */
export async function notifyLeaseManagers(
  client: PrismaTransactionClient,
  input: NotifyLeaseManagersInput
): Promise<number> {
  const recipients = await resolveLeaseManagers(client, input.tenantId, input.leaseId);
  const now = new Date();
  const link = input.link ?? leaseDetailLink(input.tenantId, input.leaseId);

  for (const recipient of recipients) {
    await client.userNotification.create({
      data: {
        tenantId: input.tenantId,
        senderUserId: null,
        recipientUserId: recipient.id,
        recipientLabel: recipient.fullName || t('Collaborateur'),
        key: input.key,
        title: input.title,
        body: input.body,
        link,
        relatedEntityType: 'LeaseNotice',
        relatedEntityId: input.relatedEntityId,
        status: 'SENT',
        sentAt: now,
        deliveries: {
          create: {
            tenantId: input.tenantId,
            channel: 'IN_APP',
            status: 'SENT',
            attempts: 1,
            sentAt: now,
            lastAttemptAt: now
          }
        }
      },
      select: { id: true }
    });
  }
  return recipients.length;
}
