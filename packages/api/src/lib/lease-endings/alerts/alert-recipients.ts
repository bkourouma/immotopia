/**
 * Destinataires et envois des alertes de fin de bail (spec 053, lot 1).
 *
 *  - locataire (H12) : contact CRM relié au locataire principal par
 *    `TenantClient.details.crmContactId`, avec ses consentements (`consentEmail`,
 *    `consentWhatsapp`) ; sans contact, sans consentement ni canal : rien ne part ;
 *  - gestionnaires : comptes internes avec adresse e-mail, dans leur langue,
 *    pour les gabarits e-mail réservés aux gestionnaires (récapitulatif,
 *    date limite de congé). Modèle d'envoi : `rental/declared-payment/notifications.ts`.
 */
import { EMAIL_NOTIFICATION_DEFAULT_TEMPLATES } from '../../../constants/email-notification-default-templates';
import type { EmailNotificationKey } from '../../../constants/email-notification-keys';
import { DEFAULT_LANGUAGE, isLanguage, runWithLanguage, type Language } from '../../../i18n';
import { getEmailNotificationConfig } from '../../../services/email-notification-config-service';
import { emailService } from '../../../services/email-service';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import {
  CHANNEL_RECIPIENT_SELECT,
  applyTemplate,
  escapeHtml,
  type ChannelRecipient
} from '../../patrimoine/notification-channels';

export interface TenantContactRecipient extends ChannelRecipient {
  name: string;
}

/**
 * Contacts CRM des locataires principaux, une lecture pour tous les baux. Un
 * locataire sans lien CRM n'a pas d'entrée dans la carte : aucun consentement
 * n'est jamais supposé.
 */
export async function loadRenterContacts(
  tenantId: string,
  renterClientIds: string[]
): Promise<Map<string, TenantContactRecipient>> {
  const result = new Map<string, TenantContactRecipient>();
  const ids = [...new Set(renterClientIds)];
  if (ids.length === 0) return result;

  const clients = await prisma.tenantClient.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, details: true }
  });
  const contactIdByClient = new Map<string, string>();
  for (const client of clients) {
    const contactId = (client.details as { crmContactId?: string } | null)?.crmContactId;
    if (contactId) contactIdByClient.set(client.id, contactId);
  }
  if (contactIdByClient.size === 0) return result;

  const contacts = await prisma.crmContact.findMany({
    where: { tenantId, id: { in: [...new Set(contactIdByClient.values())] } },
    select: { ...CHANNEL_RECIPIENT_SELECT, firstName: true, lastName: true }
  });
  const byContact = new Map(contacts.map(contact => [contact.id, contact]));
  for (const [clientId, contactId] of contactIdByClient) {
    const contact = byContact.get(contactId);
    if (!contact) continue;
    result.set(clientId, {
      contactId: contact.id,
      email: contact.email?.trim() || null,
      consentEmail: contact.consentEmail ?? null,
      whatsappNumber: contact.whatsappNumber ?? null,
      phonePrimary: contact.phonePrimary ?? null,
      consentWhatsapp: contact.consentWhatsapp ?? null,
      preferredContactChannel: contact.preferredContactChannel ?? null,
      name: [contact.firstName, contact.lastName].filter(Boolean).join(' ')
    });
  }
  return result;
}

/** `Property.ownerUserId` des biens donnés (propriétaire direct, comme `alertExpiringLeases`). */
export async function loadPropertyOwnerUserIds(
  tenantId: string,
  propertyIds: string[]
): Promise<Map<string, string | null>> {
  const ids = [...new Set(propertyIds)];
  const result = new Map<string, string | null>();
  if (ids.length === 0) return result;
  const properties = await prisma.property.findMany({
    where: { tenantId, id: { in: ids } },
    select: { id: true, ownerUserId: true }
  });
  for (const property of properties) result.set(property.id, property.ownerUserId ?? null);
  return result;
}

export interface ManagerEmailRecipient {
  userId: string;
  email: string;
  name: string;
  language: Language;
}

/** Gestionnaires avec adresse e-mail, dans leur langue (comptes actifs, membres ACTIFS de l'agence). */
export async function loadManagerEmailRecipients(
  tenantId: string,
  userIds: string[]
): Promise<ManagerEmailRecipient[]> {
  const ids = [...new Set(userIds)];
  if (ids.length === 0) return [];
  const users = await prisma.user.findMany({
    where: { id: { in: ids }, isActive: true, memberships: { some: { tenantId, status: 'ACTIVE' } } },
    select: { id: true, email: true, fullName: true, preferredLanguage: true }
  });
  const recipients: ManagerEmailRecipient[] = [];
  for (const user of users) {
    const email = user.email?.trim();
    if (!email) continue;
    recipients.push({
      userId: user.id,
      email,
      name: user.fullName?.trim() || '',
      language: isLanguage(user.preferredLanguage) ? user.preferredLanguage : DEFAULT_LANGUAGE
    });
  }
  return recipients;
}

/**
 * Envoie un gabarit e-mail à un gestionnaire, dans sa langue. Les variables sont
 * échappées pour le corps HTML (saisies utilisateur : titres, noms, lignes) ; le
 * sujet reste en texte brut sans variable d'URL. Renvoie `false` sans lever.
 */
export async function sendManagerEmail(params: {
  tenantId: string;
  key: EmailNotificationKey;
  recipient: ManagerEmailRecipient;
  /** Reçoit la langue du destinataire (appelé dans `runWithLanguage`). */
  variablesFor: () => Record<string, string>;
  relatedEntity?: { type: string; id: string };
}): Promise<boolean> {
  const { tenantId, key, recipient, variablesFor, relatedEntity } = params;
  try {
    const config = await getEmailNotificationConfig(tenantId, key);
    if (!config.enabled) return false;
    const defaults = EMAIL_NOTIFICATION_DEFAULT_TEMPLATES[key];
    await runWithLanguage(recipient.language, () => {
      const variables = variablesFor();
      const subjectVariables = Object.fromEntries(Object.entries(variables).filter(([name]) => !/Url$/.test(name)));
      const bodyVariables = Object.fromEntries(
        Object.entries(variables).map(([name, value]) => [name, escapeHtml(value)])
      );
      return emailService.sendEmail({
        to: recipient.email,
        tenantId,
        subject: applyTemplate(config.subjectOverride || defaults.subject, subjectVariables),
        html: applyTemplate(config.bodyHtmlOverride || defaults.bodyHtml, bodyVariables),
        journal: {
          key,
          recipient: { userId: recipient.userId, email: recipient.email },
          relatedEntity: relatedEntity ?? { type: 'Tenant', id: tenantId }
        }
      });
    });
    return true;
  } catch (error) {
    logger.warn('Lease endings: e-mail gestionnaire non envoyé', {
      tenantId,
      key,
      error: error instanceof Error ? error.message : String(error)
    });
    return false;
  }
}

/** Nom de l'agence (pour `{{agencyName}}`). */
export async function agencyNameOf(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findFirst({ where: { id: tenantId }, select: { name: true } });
  return tenant?.name ?? '';
}
