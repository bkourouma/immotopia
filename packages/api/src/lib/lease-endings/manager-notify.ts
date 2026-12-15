/**
 * Alerte « gestionnaire du bail » de la fin de bail (spec 053, contracts.md §6,
 * clé `LEASE_ENDING_MANAGER_ALERT`, canal IN_APP seul).
 *
 * Module PARTAGÉ : la passe des termes (`terms/process-lease-terms.ts`) et le
 * module d'alertes (`alerts/*`) l'appellent. API stable :
 *
 *   resolveLeaseManagerRecipients(tenantId, leaseId): Promise<LeaseManagerRecipient[]>
 *     Destinataires, dans cet ordre :
 *       1. le gestionnaire du bail (`LeaseManagementTerms.agentUserId`), s'il est
 *          un compte actif ET membre ACTIF de l'agence ;
 *       2. à défaut, les administrateurs de l'agence (rôle `TENANT_ADMIN` dans
 *          l'agence, compte actif, membre ACTIF), au plus 10, triés par id.
 *     Liste vide quand personne ne remplit ces conditions. Toutes les lectures
 *     sont filtrées par l'agence. Peut lever (lecture base) : l'appelant direct
 *     décide ; `notifyLeaseManagers` rattrape.
 *
 *   notifyLeaseManagers({ tenantId, leaseId, title, body, link?, metadata? })
 *     : Promise<{ recipients: number; notified: number }>
 *     Envoie une notification IN_APP par destinataire avec `notify`
 *     (`lib/notifications/notify`), rattachée au bail (`relatedEntity`
 *     `RentalLease`). `title` et `body` sont déjà rédigés (et passés par `t()`)
 *     par l'appelant. `link` : chemin relatif ; par défaut la fiche du bail
 *     (`leaseDetailLink`). Ne lève JAMAIS : une erreur est journalisée et le
 *     résultat vaut `{ recipients: 0, notified: 0 }`. `notified` = nombre de
 *     notifications écrites : l'appelant ne pose sa marque anti-doublon
 *     (`lib/notification-markers.ts`) que si `notified > 0`, sinon il réessaie
 *     au passage suivant.
 *
 *   leaseDetailLink(tenantId, leaseId): string
 *     Lien relatif vers la fiche du bail, route web
 *     `/tenant/:tenantId/rental/leases/:leaseId` (App.tsx). Aucune route web
 *     `/rental/leases/:id` sans agence n'existe : ce lien serait mort.
 *
 * L'anti-doublon (une fois par palier, par raison, par terme) reste à la charge
 * de l'appelant : ce module envoie à chaque appel.
 */
import { prisma } from '../../utils/database';
import { logger } from '../../utils/logger';
import { notify } from '../notifications/notify';

/** Clé de notification, déclarée dans `constants/notification-key-features.ts` (RENTAL). */
export const LEASE_ENDING_MANAGER_ALERT_KEY = 'LEASE_ENDING_MANAGER_ALERT';

/** Plafond de destinataires quand on se replie sur les administrateurs. */
export const MAX_ADMIN_RECIPIENTS = 10;

/** Rôle des administrateurs d'agence (même règle que `lib/patrimoine/land-alerts.ts`). */
const TENANT_ADMIN_ROLE_KEY = 'TENANT_ADMIN';

export interface LeaseManagerRecipient {
  userId: string;
}

export interface NotifyLeaseManagersInput {
  tenantId: string;
  leaseId: string;
  title: string;
  body: string;
  /** Chemin relatif ; défaut : la fiche du bail. */
  link?: string;
  metadata?: Record<string, unknown>;
}

export interface NotifyLeaseManagersResult {
  /** Destinataires résolus. */
  recipients: number;
  /** Notifications effectivement écrites. */
  notified: number;
}

export function leaseDetailLink(tenantId: string, leaseId: string): string {
  return `/tenant/${encodeURIComponent(tenantId)}/rental/leases/${encodeURIComponent(leaseId)}`;
}

/** Compte actif et membre ACTIF de l'agence. */
const activeMemberOf = (tenantId: string) => ({
  isActive: true,
  memberships: { some: { tenantId, status: 'ACTIVE' as const } }
});

export async function resolveLeaseManagerRecipients(
  tenantId: string,
  leaseId: string
): Promise<LeaseManagerRecipient[]> {
  const terms = await prisma.leaseManagementTerms.findFirst({
    where: { tenantId, leaseId },
    select: { agentUserId: true }
  });
  if (terms?.agentUserId) {
    const agent = await prisma.user.findFirst({
      where: { id: terms.agentUserId, ...activeMemberOf(tenantId) },
      select: { id: true }
    });
    if (agent) return [{ userId: agent.id }];
  }

  const role = await prisma.role.findUnique({ where: { key: TENANT_ADMIN_ROLE_KEY }, select: { id: true } });
  if (!role) return [];
  const links = await prisma.userRole.findMany({
    where: { tenantId, roleId: role.id },
    select: { userId: true }
  });
  const ids = [...new Set(links.map(link => link.userId))];
  if (ids.length === 0) return [];
  const admins = await prisma.user.findMany({
    where: { id: { in: ids }, ...activeMemberOf(tenantId) },
    select: { id: true },
    orderBy: { id: 'asc' },
    take: MAX_ADMIN_RECIPIENTS
  });
  return admins.map(admin => ({ userId: admin.id }));
}

export async function notifyLeaseManagers(input: NotifyLeaseManagersInput): Promise<NotifyLeaseManagersResult> {
  try {
    const recipients = await resolveLeaseManagerRecipients(input.tenantId, input.leaseId);
    if (recipients.length === 0) {
      logger.warn('Lease endings: no manager to notify', { tenantId: input.tenantId, leaseId: input.leaseId });
      return { recipients: 0, notified: 0 };
    }
    const result = await notify({
      tenantId: input.tenantId,
      recipients,
      key: LEASE_ENDING_MANAGER_ALERT_KEY,
      title: input.title,
      body: input.body,
      link: input.link ?? leaseDetailLink(input.tenantId, input.leaseId),
      channels: ['IN_APP'],
      relatedEntity: { type: 'RentalLease', id: input.leaseId },
      ...(input.metadata ? { metadata: input.metadata } : {})
    });
    return { recipients: recipients.length, notified: result.notifications.length };
  } catch (error) {
    logger.error('Lease endings: manager notification failed', {
      tenantId: input.tenantId,
      leaseId: input.leaseId,
      error: error instanceof Error ? error.message : String(error)
    });
    return { recipients: 0, notified: 0 };
  }
}
