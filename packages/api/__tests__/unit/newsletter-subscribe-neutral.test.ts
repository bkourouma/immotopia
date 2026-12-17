/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * A3-01 : l'inscription publique ne doit pas révéler si une adresse est
 * déjà inscrite (ACTIVE), en attente ou inconnue : même réponse.
 */
import './../helpers/app-shims';

let existing: any = null;
const sendEmail = jest.fn(async () => ({ sent: true }));

jest.mock('../../src/utils/database', () => ({
  prisma: {
    newsletterList: {
      findFirst: jest.fn(async () => ({ id: 'l1', tenantId: 't1', type: 'MANUAL', publicSubscribeToken: 'tok' }))
    },
    newsletterSubscriber: {
      findUnique: jest.fn(async () => existing),
      create: jest.fn(async ({ data }: any) => ({ id: 's1', ...data })),
      update: jest.fn(async () => ({}))
    }
  }
}));
jest.mock('../../src/services/email-service', () => ({
  emailService: { sendEmail: (...a: any[]) => (sendEmail as any)(...a) }
}));

import { prisma } from '../../src/utils/database';
import { subscribePublic } from '../../src/services/newsletter-subscriber.service';

const call = () => subscribePublic({ listToken: 'tok', email: 'a@b.com' });
const NEUTRAL = 'Si cette adresse est valide, un e-mail de confirmation vous a été envoyé.';

beforeEach(() => sendEmail.mockClear());

describe('subscribePublic - réponse neutre', () => {
  it('même corps pour ACTIVE, PENDING_CONFIRMATION et adresse inconnue', async () => {
    existing = { id: 's1', status: 'ACTIVE', name: null };
    const active = await call();
    existing = {
      id: 's1',
      status: 'PENDING_CONFIRMATION',
      name: null,
      confirmationToken: 'tok-valide',
      confirmationTokenExpiresAt: new Date(Date.now() + 86_400_000)
    };
    const pending = await call();
    existing = null;
    const unknown = await call();
    expect(pending).toEqual(active);
    expect(unknown).toEqual(active);
    expect(active.message).toBe(NEUTRAL);
  });

  it("n'envoie la confirmation que pour une adresse inconnue ou désinscrite", async () => {
    existing = { id: 's1', status: 'ACTIVE', name: null };
    await call();
    existing = {
      id: 's1',
      status: 'PENDING_CONFIRMATION',
      name: null,
      confirmationToken: 'tok-valide',
      confirmationTokenExpiresAt: new Date(Date.now() + 86_400_000)
    };
    await call();
    expect(sendEmail).not.toHaveBeenCalled();
    existing = null;
    await call();
    existing = { id: 's1', status: 'UNSUBSCRIBED', name: null };
    const resub = await call();
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(resub.message).toBe(NEUTRAL);
  });
});

describe('subscribePublic - jeton de confirmation expiré ou absent (NL-08)', () => {
  it.each([
    ['expiré', { confirmationToken: 'vieux', confirmationTokenExpiresAt: new Date(Date.now() - 1000) }],
    ['absent', { confirmationToken: null, confirmationTokenExpiresAt: null }]
  ])('jeton %s : nouveau jeton, un e-mail, réponse neutre', async (_label, token) => {
    existing = { id: 's1', status: 'PENDING_CONFIRMATION', name: null, ...token };
    const result = await call();
    expect(result.message).toBe(NEUTRAL);
    expect(prisma.newsletterSubscriber.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING_CONFIRMATION',
          confirmationToken: expect.any(String),
          confirmationTokenExpiresAt: expect.any(Date)
        })
      })
    );
    const data = (prisma.newsletterSubscriber.update as jest.Mock).mock.calls.at(-1)[0].data;
    expect(data.confirmationToken).not.toBe('vieux');
    expect(data.confirmationTokenExpiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});

describe('subscribePublic - envoi détaché', () => {
  it("répond tout de suite même si l'envoi échoue", async () => {
    existing = null;
    sendEmail.mockRejectedValueOnce(new Error('smtp down a@b.com'));
    await expect(call()).resolves.toMatchObject({ success: true, message: NEUTRAL });
    await new Promise(resolve => setImmediate(resolve));
  });

  it('répond sans attendre un envoi qui tarde', async () => {
    existing = { id: 's1', status: 'UNSUBSCRIBED', name: null };
    sendEmail.mockImplementationOnce(() => new Promise(() => undefined) as any);
    const raced = await Promise.race([call(), new Promise(resolve => setTimeout(() => resolve('timeout'), 500))]);
    expect(raced).not.toBe('timeout');
    expect((raced as any).message).toBe(NEUTRAL);
  });
});
