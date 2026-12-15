/**
 * Éléments communs des portails locataire et propriétaire pour la fin de bail
 * (spec 053, lot 7, contracts.md §10).
 *
 * Le contexte d'un portail vient de `req.tenantPortal` / `req.ownerPortal`
 * (middlewares d'accès), jamais d'un identifiant libre du client. Les liens de
 * téléchargement sont des chemins relatifs à `/api` vers les routes authentifiées
 * du lot : jamais un chemin disque ni un `/uploads/...`.
 */
import { t } from '../../../i18n';
import type { PrismaTransactionClient } from '../../../utils/database';
import { leaseDetailLink, resolveLeaseManagers } from '../notices/notify-managers';

/** Contexte du portail locataire (agence, locataire et bail du contexte d'accès). */
export interface TenantPortalCtx {
  tenantId: string;
  tenantClientId: string;
  leaseId: string;
  /** Compte connecté (`req.user.userId`). */
  userId: string;
  /** Bail terminé ou suspendu : consultation seule. */
  readOnly: boolean;
}

/** Contexte du portail propriétaire : biens du périmètre, dans l'agence résolue. */
export interface OwnerPortalCtx {
  tenantId: string;
  tenantClientId: string;
  propertyIds: string[];
  /** Compte connecté (`req.user.userId`). */
  userId: string;
}

export interface PortalDocumentLink {
  documentId: string;
  downloadPath: string;
}

export function tenantDocumentLink(documentId: string): PortalDocumentLink {
  return { documentId, downloadPath: `/portal/tenant/lease-ending/documents/${documentId}/download` };
}

export function ownerDocumentLink(documentId: string): PortalDocumentLink {
  return { documentId, downloadPath: `/portal/owner/lease-ending/documents/${documentId}/download` };
}

export type PortalManagerNotificationKey = 'TENANT_NOTICE_RECEIVED' | 'OWNER_INSTRUCTION_RECEIVED';

export interface PortalManagerNotification {
  tenantId: string;
  leaseId: string;
  key: PortalManagerNotificationKey;
  title: string;
  body: string;
  relatedEntityType: 'LeaseNotice' | 'RentalLease' | 'LegalCase';
  relatedEntityId: string;
}

/**
 * Notification IN_APP des gestionnaires du bail (même résolution des destinataires que
 * `notifyLeaseManagers`, dont le type de clé est figé à une seule valeur). Retourne le
 * nombre de notifications créées. À appeler APRÈS la validation de l'écriture : un échec
 * est journalisé par l'appelant, il n'annule jamais l'acte du portail.
 */
export async function notifyManagersFromPortal(
  client: PrismaTransactionClient,
  input: PortalManagerNotification
): Promise<number> {
  const recipients = await resolveLeaseManagers(client, input.tenantId, input.leaseId);
  const now = new Date();
  const link = leaseDetailLink(input.tenantId, input.leaseId);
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
        relatedEntityType: input.relatedEntityType,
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
