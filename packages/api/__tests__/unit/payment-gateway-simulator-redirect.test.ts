/**
 * Lot C5 (spec 039) — redirection finale du simulateur PaySecureHub.
 *
 * Un checkout issu d'un lien de paiement (secureLinkId non nul) revient sur la
 * page publique de statut ; un checkout du portail locataire revient sur le
 * portail, comme avant.
 */

import type { Request, Response } from 'express';
import { env } from '../../src/config/env';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/services/rental-payment-service', () => ({
  updatePaymentStatusTx: jest.fn(),
  allocatePaymentTx: jest.fn()
}));
jest.mock('../../src/lib/treasury/accounts', () => ({ ensureChartAccountTx: jest.fn() }));
jest.mock('../../src/services/platform-payment-service', () => ({
  findPlatformSimulatorCheckout: jest.fn(),
  reconcilePlatformCheckoutPublic: jest.fn(),
  recordPlatformSimulatedOutcome: jest.fn()
}));
const platformReturnUrl = jest.fn();
jest.mock('../../src/lib/payment-gateway/platform-account', () => ({
  platformReturnUrl: (...a: any[]) => platformReturnUrl(...a)
}));
const findSyndicSimulatorCheckout = jest.fn();
const reconcileSyndicCheckoutPublic = jest.fn();
const recordSyndicSimulatedOutcome = jest.fn();
jest.mock('../../src/lib/syndics/online-payment/checkout-reconcile', () => ({
  findSyndicSimulatorCheckout: (...a: any[]) => findSyndicSimulatorCheckout(...a),
  reconcileSyndicCheckoutPublic: (...a: any[]) => reconcileSyndicCheckoutPublic(...a),
  recordSyndicSimulatedOutcome: (...a: any[]) => recordSyndicSimulatedOutcome(...a)
}));
const syndicCheckoutReturnUrl = jest.fn();
jest.mock('../../src/lib/syndics/online-payment/checkout-start', () => ({
  syndicCheckoutReturnUrl: (...a: any[]) => syndicCheckoutReturnUrl(...a)
}));

const findSimulatorCheckout = jest.fn();
const reconcileCheckoutPublic = jest.fn();
const recordSimulatedOutcome = jest.fn();
jest.mock('../../src/lib/payment-gateway/checkout', () => ({
  ...jest.requireActual('../../src/lib/payment-gateway/checkout'),
  findSimulatorCheckout: (...a: any[]) => findSimulatorCheckout(...a),
  reconcileCheckoutPublic: (...a: any[]) => reconcileCheckoutPublic(...a),
  recordSimulatedOutcome: (...a: any[]) => recordSimulatedOutcome(...a)
}));

import { simulatorActionHandler } from '../../src/controllers/payment-gateway-public-controller';
import * as platformService from '../../src/services/platform-payment-service';

const CODE = 'IMT-abcdefghij0123456789';
const PLATFORM_CODE = 'IMP-abcdefghij0123456789';
const SYNDIC_CODE = 'IMS-abcdefghij0123456789';
const base = env.FRONTEND_URL.replace(/\/$/, '');

async function runAction(outcome: string, code = CODE): Promise<{ status: number; url: string }> {
  return new Promise((resolve, reject) => {
    const req = { params: { codePaiement: code, outcome } } as unknown as Request;
    const res = { redirect: (status: number, url: string) => resolve({ status, url }) } as unknown as Response;
    simulatorActionHandler(req, res, (error?: unknown) => (error ? reject(error) : undefined));
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  reconcileCheckoutPublic.mockResolvedValue(null);
  recordSimulatedOutcome.mockResolvedValue(undefined);
});

describe('simulatorActionHandler — redirection finale', () => {
  it('checkout issu d’un lien : 303 vers /payer/statut?paiement=<code>', async () => {
    findSimulatorCheckout.mockResolvedValue({ codePaiement: CODE, tenantId: 'tenant-a', secureLinkId: 'link-1' });

    const result = await runAction('success');

    expect(result).toEqual({ status: 303, url: `${base}/payer/statut?paiement=${CODE}` });
    expect(result.url).not.toContain('#');
    expect(recordSimulatedOutcome).toHaveBeenCalledWith(expect.objectContaining({ secureLinkId: 'link-1' }), 'SUCCESS');
    expect(reconcileCheckoutPublic).toHaveBeenCalledWith(CODE);
  });

  it('checkout du portail : 303 vers /tenant/payments?paiement=<code>', async () => {
    findSimulatorCheckout.mockResolvedValue({ codePaiement: CODE, tenantId: 'tenant-a', secureLinkId: null });

    const result = await runAction('canceled');

    expect(result).toEqual({ status: 303, url: `${base}/tenant/payments?paiement=${CODE}` });
  });

  it('un échec de rapprochement n’empêche pas la redirection', async () => {
    findSimulatorCheckout.mockResolvedValue({ codePaiement: CODE, tenantId: 'tenant-a', secureLinkId: 'link-1' });
    reconcileCheckoutPublic.mockRejectedValue(new Error('réseau'));

    await expect(runAction('failed')).resolves.toMatchObject({ status: 303 });
  });

  it('un paiement déjà SUCCESS n’est pas réécrit : /success puis /failed reste idempotent', async () => {
    findSimulatorCheckout.mockResolvedValue({
      codePaiement: CODE,
      tenantId: 'tenant-a',
      secureLinkId: null,
      status: 'SUCCESS'
    });

    const result = await runAction('failed');

    expect(result).toEqual({ status: 303, url: `${base}/tenant/payments?paiement=${CODE}` });
    expect(recordSimulatedOutcome).not.toHaveBeenCalled();
    expect(reconcileCheckoutPublic).not.toHaveBeenCalled();
  });

  it('un paiement encore PENDING enregistre bien l’issue choisie', async () => {
    findSimulatorCheckout.mockResolvedValue({
      codePaiement: CODE,
      tenantId: 'tenant-a',
      secureLinkId: null,
      status: 'PENDING'
    });

    await runAction('success');

    expect(recordSimulatedOutcome).toHaveBeenCalledTimes(1);
  });
});

const findPlatformSimulatorCheckout = platformService.findPlatformSimulatorCheckout as jest.Mock;
const reconcilePlatformCheckoutPublic = platformService.reconcilePlatformCheckoutPublic as jest.Mock;
const recordPlatformSimulatedOutcome = platformService.recordPlatformSimulatedOutcome as jest.Mock;

describe('simulatorActionHandler — paiement déjà SUCCESS (abonnement et charges)', () => {
  it('abonnement : /success puis /failed ne réécrit pas l’issue', async () => {
    findPlatformSimulatorCheckout.mockResolvedValue({ tenantId: 'tenant-a', status: 'SUCCESS' });
    platformReturnUrl.mockReturnValue('https://app.test/retour-abonnement');

    const result = await runAction('failed', PLATFORM_CODE);

    expect(result).toEqual({ status: 303, url: 'https://app.test/retour-abonnement' });
    expect(recordPlatformSimulatedOutcome).not.toHaveBeenCalled();
    expect(reconcilePlatformCheckoutPublic).not.toHaveBeenCalled();
  });

  it('abonnement encore PENDING : l’issue est enregistrée', async () => {
    findPlatformSimulatorCheckout.mockResolvedValue({ tenantId: 'tenant-a', status: 'PENDING' });
    platformReturnUrl.mockReturnValue('https://app.test/retour-abonnement');
    reconcilePlatformCheckoutPublic.mockResolvedValue(null);

    await runAction('success', PLATFORM_CODE);

    expect(recordPlatformSimulatedOutcome).toHaveBeenCalledTimes(1);
    expect(reconcilePlatformCheckoutPublic).toHaveBeenCalledWith(PLATFORM_CODE);
  });

  it('charges de copropriété : /success puis /failed ne réécrit pas l’issue', async () => {
    findSyndicSimulatorCheckout.mockResolvedValue({ id: 's1', tenantId: 'tenant-a', status: 'SUCCESS' });
    syndicCheckoutReturnUrl.mockReturnValue('https://app.test/retour-charges');

    const result = await runAction('failed', SYNDIC_CODE);

    expect(result).toEqual({ status: 303, url: 'https://app.test/retour-charges' });
    expect(recordSyndicSimulatedOutcome).not.toHaveBeenCalled();
    expect(reconcileSyndicCheckoutPublic).not.toHaveBeenCalled();
  });

  it('charges de copropriété encore PENDING : l’issue est enregistrée', async () => {
    findSyndicSimulatorCheckout.mockResolvedValue({ id: 's1', tenantId: 'tenant-a', status: 'PENDING' });
    syndicCheckoutReturnUrl.mockReturnValue('https://app.test/retour-charges');
    reconcileSyndicCheckoutPublic.mockResolvedValue(null);

    await runAction('failed', SYNDIC_CODE);

    expect(recordSyndicSimulatedOutcome).toHaveBeenCalledTimes(1);
  });
});
