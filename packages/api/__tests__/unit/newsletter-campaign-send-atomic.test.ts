/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A5-04 : deux POST /send simultanes ne doivent pas envoyer la liste deux fois.
 * La bascule DRAFT/SCHEDULED -> SENDING est atomique (updateMany conditionnel).
 */
jest.mock('jsdom', () => ({
  JSDOM: class {
    window: any;
    constructor(html: string) {
      this.window = {
        document: { querySelectorAll: () => [], body: { textContent: String(html).replace(/<[^>]*>/g, '') } }
      };
    }
  }
}));
jest.mock('dompurify', () => require('./../helpers/dompurify-jest-shim.js'));

let claimsLeft = 1;
const updateMany = jest.fn(async (..._a: any[]) => {
  if (claimsLeft > 0) {
    claimsLeft -= 1;
    return { count: 1 };
  }
  return { count: 0 };
});
const campaign: any = {
  id: 'c1',
  tenantId: 't1',
  listId: 'l1',
  status: 'DRAFT',
  subject: 'Bonjour',
  bodyHtml: '<html><body><p>Salut</p><a href="{{lien_desinscription}}">Se desabonner</a></body></html>',
  list: { id: 'l1' },
  template: null
};
const subscribers = [
  { id: 's1', email: 'a@b.com', name: 'A', status: 'ACTIVE' },
  { id: 's2', email: 'c@d.com', name: 'C', status: 'ACTIVE' }
];

jest.mock('../../src/utils/database', () => ({
  prisma: {
    newsletterCampaign: {
      findFirst: jest.fn(async () => campaign),
      update: jest.fn(async () => ({})),
      updateMany: (...a: any[]) => (updateMany as any)(...a)
    },
    newsletterList: { findFirst: jest.fn(async () => ({ id: 'l1', tenantId: 't1', type: 'MANUAL' })) },
    newsletterSubscriber: { findMany: jest.fn(async () => subscribers) },
    crmContact: { findMany: jest.fn(async () => []) },
    newsletterCampaignRecipient: { create: jest.fn(async () => ({})) }
  }
}));

const sendEmailMock = jest.fn(async (..._a: any[]): Promise<any> => ({ sent: true }));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: (...a: any[]) => sendEmailMock(...a) }
}));
jest.mock('../../src/services/providers/whatsapp.provider', () => ({
  configureWhatsAppProvider: () => false,
  getConfiguredWhatsAppProvider: () => null,
  sendText: jest.fn()
}));

import { sendCampaign } from '../../src/services/newsletter-campaign.service';
import { ConflictError } from '../../src/middleware/error-middleware';

describe('sendCampaign : bascule atomique en SENDING (A5-04)', () => {
  beforeEach(() => {
    claimsLeft = 1;
    updateMany.mockClear();
    sendEmailMock.mockClear();
  });

  it("deux envois simultanes : une seule boucle, l'autre appel rejete en 409", async () => {
    const results = await Promise.allSettled([sendCampaign('t1', 'c1'), sendCampaign('t1', 'c1')]);

    const fulfilled = results.filter(r => r.status === 'fulfilled');
    const rejected = results.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(ConflictError);
    expect(rejected[0].reason.statusCode).toBe(409);
    expect(sendEmailMock).toHaveBeenCalledTimes(subscribers.length);
  });

  it('la bascule est filtree par agence et par statuts de depart', async () => {
    await sendCampaign('t1', 'c1');
    expect(updateMany).toHaveBeenCalledTimes(1);
    const arg = updateMany.mock.calls[0][0] as any;
    expect(arg.where.id).toBe('c1');
    expect(arg.where.tenantId).toBe('t1');
    expect(arg.where.status.in).toEqual(['DRAFT', 'SCHEDULED']);
    expect(arg.data).toEqual({ status: 'SENDING' });
  });
});
