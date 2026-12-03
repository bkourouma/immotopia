/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A5-03 : la désinscription par jeton d'un destinataire de liste dérivée
 * (CRM, propriétaires, locataires) répondait « succès » sans rien changer ;
 * la campagne suivante repartait. Le consentement est retiré à la source,
 * dans l'agence du destinataire seulement.
 */
import './../helpers/app-shims';

let crmContacts: any[] = [];
let tenantClients: any[] = [];
let recipient: any = null;
const list: any = { id: 'l1', tenantId: 't1', type: 'FROM_CRM_CONTACTS' };

const eq = (value: any, f: any): boolean => {
  if (f === undefined) return true;
  if (f && typeof f === 'object') {
    if ('in' in f) return f.in.includes(String(value).toLowerCase());
    if ('equals' in f) {
      return f.mode === 'insensitive'
        ? String(value).toLowerCase() === String(f.equals).toLowerCase()
        : value === f.equals;
    }
  }
  return value === f;
};
const crmMatch = (c: any, w: any) =>
  eq(c.tenantId, w.tenantId) &&
  eq(c.email, w.email) &&
  (w.consentEmail === undefined || c.consentEmail === w.consentEmail) &&
  (w.consentWhatsapp === undefined || c.consentWhatsapp === w.consentWhatsapp);
const clientMatch = (c: any, w: any) =>
  eq(c.tenantId, w.tenantId) &&
  eq(c.clientType, w.clientType) &&
  eq(c.user.email, w.user?.email) &&
  (w.newsletterConsent === undefined || c.newsletterConsent === w.newsletterConsent);

const prismaMock: any = {
  newsletterCampaignRecipient: { findFirst: jest.fn(async () => recipient) },
  newsletterList: { findFirst: jest.fn(async ({ where }: any) => (where.id === list.id ? list : null)) },
  crmContact: {
    findMany: jest.fn(async ({ where }: any) => crmContacts.filter(c => crmMatch(c, where))),
    count: jest.fn(async ({ where }: any) => crmContacts.filter(c => crmMatch(c, where)).length),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const rows = crmContacts.filter(c => crmMatch(c, where));
      rows.forEach(r => Object.assign(r, data));
      return { count: rows.length };
    })
  },
  tenantClient: {
    findMany: jest.fn(async ({ where }: any) => tenantClients.filter(c => clientMatch(c, where))),
    count: jest.fn(async ({ where }: any) => tenantClients.filter(c => clientMatch(c, where)).length),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const rows = tenantClients.filter(c => clientMatch(c, where));
      rows.forEach(r => Object.assign(r, data));
      return { count: rows.length };
    })
  },
  $transaction: jest.fn(async (fn: any) => fn(prismaMock))
};
jest.mock('../../src/utils/database', () => ({
  get prisma() {
    return prismaMock;
  }
}));
jest.mock('../../src/services/email-service', () => ({ emailService: { sendEmail: jest.fn() } }));

import { unsubscribeByToken } from '../../src/services/newsletter-subscriber.service';
import { resolveRecipients } from '../../src/services/newsletter-campaign.service';
import { NotFoundError } from '../../src/middleware/error-middleware';

const contact = (over: any = {}) => ({
  tenantId: 't1',
  email: 'Awa@Example.com',
  firstName: 'Awa',
  lastName: 'K',
  consentEmail: true,
  consentWhatsapp: false,
  ...over
});

beforeEach(() => {
  list.type = 'FROM_CRM_CONTACTS';
  recipient = {
    tenantId: 't1',
    email: 'awa@example.com',
    subscriberId: null,
    subscriber: null,
    campaign: { list: { type: 'FROM_CRM_CONTACTS' } }
  };
  crmContacts = [contact()];
  tenantClients = [];
});

describe('unsubscribeByToken - listes dérivées', () => {
  it('retire consentEmail et le contact sort des destinataires', async () => {
    expect((await resolveRecipients('t1', 'l1')).map(r => r.email)).toEqual(['Awa@Example.com']);
    await expect(unsubscribeByToken('tok')).resolves.toEqual({ success: true });
    expect(crmContacts[0].consentEmail).toBe(false);
    expect(await resolveRecipients('t1', 'l1')).toEqual([]);
  });

  it("retire aussi le consentement quand la casse de l'e-mail diffère", async () => {
    recipient.email = 'AWA@EXAMPLE.COM';
    await unsubscribeByToken('tok');
    expect(crmContacts[0].consentEmail).toBe(false);
  });

  it("ne touche pas un homonyme d'une autre agence", async () => {
    crmContacts.push(contact({ tenantId: 't2' }));
    await unsubscribeByToken('tok');
    expect(crmContacts[0].consentEmail).toBe(false);
    expect(crmContacts[1].consentEmail).toBe(true);
  });

  it('succès si le consentement était déjà retiré', async () => {
    crmContacts[0].consentEmail = false;
    await expect(unsubscribeByToken('tok')).resolves.toEqual({ success: true });
  });

  it("refuse (NotFoundError) quand rien n'est trouvé, sans répondre succès", async () => {
    crmContacts = [contact({ tenantId: 't2' })];
    await expect(unsubscribeByToken('tok')).rejects.toBeInstanceOf(NotFoundError);
    expect(crmContacts[0].consentEmail).toBe(true);
  });

  it('propriétaires : retire newsletterConsent du client de la bonne agence', async () => {
    recipient.campaign.list.type = 'FROM_OWNERS';
    tenantClients = [
      { tenantId: 't1', clientType: 'OWNER', newsletterConsent: true, user: { email: 'Awa@Example.com' } },
      { tenantId: 't2', clientType: 'OWNER', newsletterConsent: true, user: { email: 'awa@example.com' } }
    ];
    await unsubscribeByToken('tok');
    expect(tenantClients.map(c => c.newsletterConsent)).toEqual([false, true]);
    expect(crmContacts[0].consentEmail).toBe(true);
  });

  it('locataires : retire newsletterConsent du client locataire de la bonne agence seulement', async () => {
    recipient.campaign.list.type = 'FROM_RENTERS';
    tenantClients = [
      { tenantId: 't1', clientType: 'RENTER', newsletterConsent: true, user: { email: 'Awa@Example.com' } },
      { tenantId: 't2', clientType: 'RENTER', newsletterConsent: true, user: { email: 'awa@example.com' } },
      { tenantId: 't1', clientType: 'OWNER', newsletterConsent: true, user: { email: 'awa@example.com' } }
    ];
    await unsubscribeByToken('tok');
    expect(tenantClients.map(c => c.newsletterConsent)).toEqual([false, true, true]);
    expect(crmContacts[0].consentEmail).toBe(true);
  });

  it("unsubscribeAll sur une liste dérivée : les trois sources de l'agence, aucune autre agence", async () => {
    recipient.campaign.list.type = 'FROM_RENTERS';
    crmContacts = [contact(), contact({ tenantId: 't2' })];
    tenantClients = [
      { tenantId: 't1', clientType: 'OWNER', newsletterConsent: true, user: { email: 'awa@example.com' } },
      { tenantId: 't1', clientType: 'RENTER', newsletterConsent: true, user: { email: 'awa@example.com' } },
      { tenantId: 't2', clientType: 'OWNER', newsletterConsent: true, user: { email: 'awa@example.com' } },
      { tenantId: 't2', clientType: 'RENTER', newsletterConsent: true, user: { email: 'awa@example.com' } }
    ];
    await expect(unsubscribeByToken('tok', true)).resolves.toEqual({ success: true });
    expect(crmContacts.map(c => c.consentEmail)).toEqual([false, true]);
    expect(tenantClients.map(c => c.newsletterConsent)).toEqual([false, false, true, true]);
  });
});
