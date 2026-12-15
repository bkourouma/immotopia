/**
 * Gestionnaire d'un bail et notification IN_APP de ce gestionnaire (spec 053,
 * data-model.md §2 « Gestionnaire d'un bail », contracts.md §6).
 *
 * Module UNIQUE : la passe des termes, les alertes, la synthèse hebdomadaire, les
 * congés devenus effectifs, les alertes de restitution du dépôt et les portails
 * l'appellent ; aucune autre résolution du gestionnaire n'existe.
 *
 *   resolveLeaseManagerRecipients(tenantId, leaseId, client = prisma): Promise<LeaseManager[]>
 *     Gestionnaire du bail, dans cet ordre (le premier niveau qui donne quelqu'un gagne) :
 *       1. `LeaseManagementTerms.agentUserId`, s'il est un compte actif ET membre ACTIF
 *          de l'agence ;
 *       2. à défaut, le créateur du bail (`created_by_user_id`), mêmes conditions ;
 *       3. à défaut, les administrateurs de l'agence (rôle `TENANT_ADMIN` dans l'agence,
 *          compte actif, membre ACTIF), au plus 10, triés par id.
 *     Liste vide quand personne ne remplit ces conditions. Jamais un membre d'une
 *     autre agence : chaque lecture est bornée à l'agence, et l'appartenance ACTIVE
 *     est exigée à chaque niveau. `select` explicite sur `User` (jamais l'objet complet,
 *     qui porte `passwordHash`). Peut lever (lecture base) : `notifyLeaseManagers` rattrape.
 *
 *   notifyLeaseManagers(input, client = prisma): Promise<{ recipients: number; notified: number }>
 *     Envoie une notification IN_APP par destinataire avec `notify`
 *     (`lib/notifications/notify`). Clés admises : `LEASE_ENDING_MANAGER_ALERT` (défaut),
 *     `TENANT_NOTICE_RECEIVED`, `OWNER_INSTRUCTION_RECEIVED`. `relatedEntity` : le bail
 *     (`RentalLease`) par défaut, ou l'objet fourni (congé, dossier de contentieux).
 *     `title` et `body` sont déjà rédigés (et passés par `t()`) par l'appelant. `link` :
 *     chemin relatif ; par défaut la fiche du bail (`leaseDetailLink`). Ne lève JAMAIS :
 *     une erreur est journalisée et le résultat vaut `{ recipients: 0, notified: 0 }`.
 *     `notified` = nombre de notifications écrites : l'appelant ne pose sa marque
 *     anti-doublon (`lib/notification-markers.ts`) que si `notified > 0`, sinon il
 *     réessaie au passage suivant. `client` ne sert qu'à la résolution des destinataires
 *     (`notify` écrit avec le client racine).
 *
 *   leaseDetailLink(tenantId, leaseId): string
 *     Lien relatif vers la fiche du bail, route web
 *     `/tenant/:tenantId/rental/leases/:leaseId` (App.tsx). Aucune route web
 *     `/rental/leases/:id` sans agence n'existe : ce lien serait mort.
 *
 * L'anti-doublon (une fois par palier, par raison, par terme) reste à la charge
 * de l'appelant : ce module envoie à chaque appel.
 */
import { prisma, type PrismaTransactionClient } from '../../utils/database';
import { logger } from '../../utils/logger';
import { notify } from '../notifications/notify';

/** Clés de notification, déclarées dans `constants/notification-key-features.ts` (RENTAL). */
export const LEASE_ENDING_MANAGER_ALERT_KEY = 'LEASE_ENDING_MANAGER_ALERT';
export type LeaseManagerNotificationKey =
  typeof LEASE_ENDING_MANAGER_ALERT_KEY | 'TENANT_NOTICE_RECEIVED' | 'OWNER_INSTRUCTION_RECEIVED';

/** Plafond de destinataires quand on se replie sur les administrateurs. */
export const MAX_ADMIN_RECIPIENTS = 10;

/** Rôle des administrateurs d'agence (même règle que `lib/patrimoine/land-alerts.ts`). */
const TENANT_ADMIN_ROLE_KEY = 'TENANT_ADMIN';

/** Champs lus sur `User` : jamais l'objet complet. */
const MANAGER_USER_SELECT = { id: true, fullName: true, email: true, preferredLanguage: true } as const;

export interface LeaseManager {
  userId: string;
  fullName: string | null;
  email: string | null;
  preferredLanguage: string | null;
}

export interface NotifyLeaseManagersInput {
  tenantId: string;
  leaseId: string;
  title: string;
  body: string;
  /** Défaut : `LEASE_ENDING_MANAGER_ALERT`. */
  key?: LeaseManagerNotificationKey;
  /** Chemin relatif ; défaut : la fiche du bail. */
  link?: string;
  /** Défaut : le bail (`RentalLease`). */
  relatedEntity?: { type: string; id: string };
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

function toManager(user: {
  id: string;
  fullName: string | null;
  email: string | null;
  preferredLanguage: string | null;
}): LeaseManager {
  return {
    userId: user.id,
    fullName: user.fullName,
    email: user.email,
    preferredLanguage: user.preferredLanguage
  };
}

async function activeMember(
  client: PrismaTransactionClient,
  tenantId: string,
  userId: string | null | undefined
): Promise<LeaseManager | null> {
  if (!userId) return null;
  const user = await client.user.findFirst({
    where: { id: userId, ...activeMemberOf(tenantId) },
    select: MANAGER_USER_SELECT
  });
  return user ? toManager(user) : null;
}

export async function resolveLeaseManagerRecipients(
  tenantId: string,
  leaseId: string,
  client: PrismaTransactionClient = prisma
): Promise<LeaseManager[]> {
  // 1. gestionnaire désigné (module « Gestionnaires et commissions »)
  const terms = await client.leaseManagementTerms.findFirst({
    where: { tenantId, leaseId },
    select: { agentUserId: true }
  });
  const agent = await activeMember(client, tenantId, terms?.agentUserId);
  if (agent) return [agent];

  // 2. créateur du bail
  const lease = await client.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { created_by_user_id: true }
  });
  const creator = await activeMember(client, tenantId, lease?.created_by_user_id);
  if (creator) return [creator];

  // 3. administrateurs de l'agence
  const role = await client.role.findUnique({ where: { key: TENANT_ADMIN_ROLE_KEY }, select: { id: true } });
  if (!role) return [];
  const links = await client.userRole.findMany({
    where: { tenantId, roleId: role.id },
    select: { userId: true }
  });
  const ids = [...new Set(links.map(link => link.userId))];
  if (ids.length === 0) return [];
  const admins = await client.user.findMany({
    where: { id: { in: ids }, ...activeMemberOf(tenantId) },
    select: MANAGER_USER_SELECT,
    orderBy: { id: 'asc' },
    take: MAX_ADMIN_RECIPIENTS
  });
  return admins.map(toManager);
}

export async function notifyLeaseManagers(
  input: NotifyLeaseManagersInput,
  client: PrismaTransactionClient = prisma
): Promise<NotifyLeaseManagersResult> {
  try {
    const managers = await resolveLeaseManagerRecipients(input.tenantId, input.leaseId, client);
    const recipients = managers.map(manager => ({ userId: manager.userId }));
    if (recipients.length === 0) {
      logger.warn('Lease endings: no manager to notify', { tenantId: input.tenantId, leaseId: input.leaseId });
      return { recipients: 0, notified: 0 };
    }
    const result = await notify({
      tenantId: input.tenantId,
      recipients,
      key: input.key ?? LEASE_ENDING_MANAGER_ALERT_KEY,
      title: input.title,
      body: input.body,
      link: input.link ?? leaseDetailLink(input.tenantId, input.leaseId),
      channels: ['IN_APP'],
      relatedEntity: input.relatedEntity ?? { type: 'RentalLease', id: input.leaseId },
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
