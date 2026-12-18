/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Correctifs de recette newsletter / communication :
 * NL-06 (aucun jeton en sortie), NL-02 (confirmation idempotente),
 * NL-07 (suppression d'une liste utilisée), COM-04 (personnalisation des e-mails).
 */
import './../helpers/app-shims';

const db: any = {
  newsletterList: { findFirst: jest.fn(), delete: jest.fn(async () => ({})) },
  newsletterSubscriber: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(async () => 1),
    create: jest.fn(),
    update: jest.fn(async () => ({}))
  },
  newsletterCampaign: { findFirst: jest.fn() },
  newsletterCampaignRecipient: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) }
};
jest.mock('../../src/utils/database', () => ({ prisma: new Proxy({}, { get: (_t, prop) => (db as any)[prop] }) }));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: jest.fn(async () => ({ sent: true })) },
  renderTemplateOverrides: jest.requireActual('../../src/services/email-service').renderTemplateOverrides
}));

import { addSubscriber, confirmSubscription, listSubscribers } from '../../src/services/newsletter-subscriber.service';
import { deleteList } from '../../src/services/newsletter-list.service';
import { getCampaignRecipients } from '../../src/services/newsletter-campaign.service';
import { renderTemplateOverrides } from '../../src/services/email-service';

beforeEach(() => {
  jest.clearAllMocks();
  db.newsletterList.findFirst.mockResolvedValue({ id: 'l1', tenantId: 't1', type: 'MANUAL' });
});

const withTokens = (extra: any = {}) => ({
  id: 's1',
  tenantId: 't1',
  listId: 'l1',
  email: 'a@b.com',
  status: 'ACTIVE',
  confirmationToken: 'SECRET-CONFIRM',
  confirmationTokenExpiresAt: new Date(),
  unsubscribeToken: 'SECRET-UNSUB',
  ...extra
});

describe('NL-06 : aucun jeton de confirmation en sortie', () => {
  it('listSubscribers', async () => {
    db.newsletterSubscriber.findMany.mockResolvedValue([withTokens()]);
    const result = await listSubscribers('t1', 'l1', {});
    expect(result.subscribers[0]).not.toHaveProperty('confirmationToken');
    expect(result.subscribers[0]).not.toHaveProperty('confirmationTokenExpiresAt');
    expect(JSON.stringify(result)).not.toContain('SECRET-CONFIRM');
  });

  it('addSubscriber', async () => {
    db.newsletterSubscriber.findUnique.mockResolvedValue(null);
    db.newsletterSubscriber.create.mockResolvedValue(withTokens());
    const created = await addSubscriber('t1', 'l1', { email: 'a@b.com' });
    expect(created).not.toHaveProperty('confirmationToken');
    expect(created).not.toHaveProperty('confirmationTokenExpiresAt');
  });

  it('getCampaignRecipients ne demande que des champs sans jeton', async () => {
    db.newsletterCampaign.findFirst.mockResolvedValue({ id: 'c1' });
    await getCampaignRecipients('t1', 'c1', {});
    const { select } = db.newsletterCampaignRecipient.findMany.mock.calls[0][0];
    expect(select).toBeDefined();
    expect(Object.keys(select).filter(key => /token/i.test(key))).toEqual([]);
  });
});

describe('NL-02 : confirmSubscription', () => {
  it('est idempotent pour un abonné déjà actif', async () => {
    db.newsletterSubscriber.findFirst.mockResolvedValue(withTokens({ status: 'ACTIVE' }));
    await expect(confirmSubscription('SECRET-CONFIRM')).resolves.toEqual({ success: true, alreadyActive: true });
    expect(db.newsletterSubscriber.update).not.toHaveBeenCalled();
  });

  it('refuse un abonné désinscrit', async () => {
    db.newsletterSubscriber.findFirst.mockResolvedValue(withTokens({ status: 'UNSUBSCRIBED' }));
    await expect(confirmSubscription('SECRET-CONFIRM')).resolves.toEqual({ success: false, alreadyActive: false });
    expect(db.newsletterSubscriber.update).not.toHaveBeenCalled();
  });

  it('active un abonné en attente dont le jeton est valide', async () => {
    db.newsletterSubscriber.findFirst.mockResolvedValue(
      withTokens({ status: 'PENDING_CONFIRMATION', confirmationTokenExpiresAt: new Date(Date.now() + 60_000) })
    );
    await expect(confirmSubscription('SECRET-CONFIRM')).resolves.toEqual({ success: true, alreadyActive: false });
    expect(db.newsletterSubscriber.update).toHaveBeenCalledTimes(1);
  });
});

describe('NL-07 : deleteList', () => {
  it.each(['SCHEDULED', 'SENDING'])('refuse (ConflictError) si une campagne est %s', async status => {
    db.newsletterCampaign.findFirst.mockResolvedValue({ id: 'c1' });
    await expect(deleteList('t1', 'l1')).rejects.toMatchObject({ name: 'ConflictError', statusCode: 409 });
    const where = db.newsletterCampaign.findFirst.mock.calls[0][0].where;
    expect(where.status.in).toContain(status);
    expect(db.newsletterList.delete).not.toHaveBeenCalled();
  });

  it('supprime la liste sans campagne en attente', async () => {
    db.newsletterCampaign.findFirst.mockResolvedValue(null);
    await expect(deleteList('t1', 'l1')).resolves.toEqual({ success: true });
    expect(db.newsletterList.delete).toHaveBeenCalledTimes(1);
  });
});

describe('COM-04 : renderTemplateOverrides', () => {
  it('échappe les valeurs HTML du corps, pas celles du sujet', () => {
    const out = renderTemplateOverrides(
      { subject: 'Bail {{leaseLabel}}', bodyHtml: '<p>Bonjour {{contactName}}</p>' },
      { contactName: '<script>alert("x")</script>', leaseLabel: 'A&B' }
    );
    expect(out.bodyHtml).toBe('<p>Bonjour &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</p>');
    expect(out.subject).toBe('Bail A&B');
  });

  it('renvoie null pour un champ vide', () => {
    expect(renderTemplateOverrides({ subject: '', bodyHtml: null }, {})).toEqual({ subject: null, bodyHtml: null });
  });
});
