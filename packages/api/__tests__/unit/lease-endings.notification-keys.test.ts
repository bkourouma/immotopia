import { EMAIL_NOTIFICATION_KEYS, EMAIL_NOTIFICATION_META } from '../../src/constants/email-notification-keys';
import { EMAIL_NOTIFICATION_DEFAULT_TEMPLATES } from '../../src/constants/email-notification-default-templates';
import { WHATSAPP_NOTIFICATION_KEYS } from '../../src/constants/whatsapp-notification-keys';
import { WHATSAPP_NOTIFICATION_DEFAULT_TEMPLATES } from '../../src/constants/whatsapp-notification-default-templates';
import { featureOfNotificationKey } from '../../src/constants/notification-key-features';
import { MARKER_KIND } from '../../src/lib/notification-markers';
import { defaultWhatsappEnabled } from '../../src/services/whatsapp-notification-config-service';

/** Clés de la spec 053 (contracts.md §6) portées par un canal e-mail. */
const EMAIL_KEYS = [
  'LEASE_ENDING_SOON',
  'LEASE_ENDING_WEEKLY_DIGEST',
  'LEASE_ENDING_TENANT_NOTICE',
  'LEASE_NOTICE_DEADLINE_ALERT',
  'LEASE_DEPOSIT_REFUND_DUE',
  'LEGAL_CASE_DEADLINE_REMINDER'
] as const;

/** Clés IN_APP seules : aucun registre e-mail ou WhatsApp, mais rattachées à la location. */
const IN_APP_ONLY_KEYS = [
  'LEASE_ENDING_MANAGER_ALERT',
  'LEGAL_PAYMENT_PLAN_BROKEN',
  'TENANT_NOTICE_RECEIVED',
  'OWNER_INSTRUCTION_RECEIVED'
] as const;

describe('clés de notification de la spec 053 (fin de bail)', () => {
  it.each(EMAIL_KEYS)('%s : déclarée une fois, avec méta, gabarit français et fonctionnalité RENTAL', key => {
    expect(EMAIL_NOTIFICATION_KEYS.filter(k => k === key)).toHaveLength(1);
    expect(EMAIL_NOTIFICATION_META[key].key).toBe(key);
    const template = EMAIL_NOTIFICATION_DEFAULT_TEMPLATES[key];
    expect(template.subject.trim()).not.toBe('');
    expect(template.bodyHtml).toContain('Bonjour');
    expect(template.bodyHtml).toMatch(/\{\{\w+\}\}/);
    expect(featureOfNotificationKey(key)).toBe('RENTAL');
  });

  it.each(IN_APP_ONLY_KEYS)('%s : IN_APP seule, rattachée à RENTAL, absente des registres e-mail et WhatsApp', key => {
    expect(featureOfNotificationKey(key)).toBe('RENTAL');
    expect((EMAIL_NOTIFICATION_KEYS as readonly string[]).includes(key)).toBe(false);
    expect((WHATSAPP_NOTIFICATION_KEYS as readonly string[]).includes(key)).toBe(false);
  });

  it('LEASE_ENDING_SOON (e-mail) s’adresse au propriétaire, plus au locataire', () => {
    const { bodyHtml } = EMAIL_NOTIFICATION_DEFAULT_TEMPLATES.LEASE_ENDING_SOON;
    expect(bodyHtml).toContain('{{ownerName}}');
    expect(bodyHtml).not.toContain('{{contactName}}');
    expect(bodyHtml).not.toMatch(/Votre bail/);
    expect(bodyHtml).toContain('{{tenantName}}');
    expect(bodyHtml).toContain('{{nextStep}}');
    expect(EMAIL_NOTIFICATION_META.LEASE_ENDING_SOON.recipientLabel).toBe('Propriétaire');
  });

  it('LEASE_ENDING_TENANT_NOTICE s’adresse au locataire', () => {
    const { bodyHtml } = EMAIL_NOTIFICATION_DEFAULT_TEMPLATES.LEASE_ENDING_TENANT_NOTICE;
    expect(bodyHtml).toContain('{{tenantName}}');
    expect(bodyHtml).toContain('{{nextStep}}');
    expect(EMAIL_NOTIFICATION_META.LEASE_ENDING_TENANT_NOTICE.recipientLabel).toBe('Locataire');
  });

  it('WhatsApp : le gabarit locataire (clé existante) porte {{nextStep}}, le gabarit propriétaire existe', () => {
    expect(WHATSAPP_NOTIFICATION_KEYS).toContain('LEASE_ENDING_SOON');
    expect(WHATSAPP_NOTIFICATION_KEYS).toContain('OWNER_LEASE_ENDING_SOON');
    expect(WHATSAPP_NOTIFICATION_DEFAULT_TEMPLATES.LEASE_ENDING_SOON).toContain('{{nextStep}}');
    expect(WHATSAPP_NOTIFICATION_DEFAULT_TEMPLATES.LEASE_ENDING_SOON).toContain('{{tenantName}}');
    expect(WHATSAPP_NOTIFICATION_DEFAULT_TEMPLATES.OWNER_LEASE_ENDING_SOON).toContain('{{ownerName}}');
  });

  it('WhatsApp reste opt-in pour les deux clés de fin de bail', () => {
    expect(defaultWhatsappEnabled('LEASE_ENDING_SOON')).toBe(false);
    expect(defaultWhatsappEnabled('OWNER_LEASE_ENDING_SOON')).toBe(false);
  });

  it('les six marques anti-doublon existent, avec des valeurs distinctes', () => {
    const kinds = [
      MARKER_KIND.leaseEndingThreshold,
      MARKER_KIND.leaseEndingOverdueWeekly,
      MARKER_KIND.leaseNoticeDeadline,
      MARKER_KIND.depositRefundDue,
      MARKER_KIND.legalDeadline,
      MARKER_KIND.leaseEndingDigest
    ];
    kinds.forEach(kind => expect(typeof kind).toBe('string'));
    expect(new Set(Object.values(MARKER_KIND)).size).toBe(Object.values(MARKER_KIND).length);
  });
});
