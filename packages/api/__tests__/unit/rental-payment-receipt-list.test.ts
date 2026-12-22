/** Liste et fiche d'un paiement : `receipt` joint, UNE requête pour la page. */
import express from 'express';
import request from 'supertest';

const listPayments = jest.fn();
const getPaymentById = jest.fn();
jest.mock('../../src/services/rental-payment-service', () => ({
  createPayment: jest.fn(),
  allocatePayment: jest.fn(),
  updatePaymentStatus: jest.fn(),
  getPaymentById: (...a: any[]) => getPaymentById(...a),
  listPayments: (...a: any[]) => listPayments(...a)
}));
const loadLatestReceipts = jest.fn();
jest.mock('../../src/lib/rental/payment-receipt', () => ({
  loadLatestReceipts: (...a: any[]) => loadLatestReceipts(...a)
}));
jest.mock('../../src/lib/payment-gateway/checkout', () => ({
  getCheckoutForPayment: jest.fn(),
  reconcileCheckout: jest.fn(),
  toOnlineCheckoutSummaryDto: (c: any) => ({ id: c.id })
}));

import { getPaymentHandler, listPaymentsHandler } from '../../src/controllers/rental-payment-controller';
import { errorHandler } from '../../src/middleware/error-middleware';

const TENANT = 'ctx-tenant';
const receipt = { id: 'd1', document_number: 'Q-1', issued_at: '2026-01-02T00:00:00.000Z' };

function buildApp() {
  const app = express();
  app.use((req, _res, next) => {
    (req as any).tenantContext = { tenantId: TENANT };
    next();
  });
  app.get('/tenants/:tenantId/rental/payments', listPaymentsHandler);
  app.get('/tenants/:tenantId/rental/payments/:paymentId', getPaymentHandler);
  app.use(errorHandler);
  return app;
}

beforeEach(() => jest.resetAllMocks());

it('liste : receipt objet ou null, un seul appel pour la page', async () => {
  listPayments.mockResolvedValue({
    data: [
      { id: 'p1', onlineCheckout: { id: 'c1' } },
      { id: 'p2', onlineCheckout: null }
    ],
    pagination: { page: 1 }
  });
  loadLatestReceipts.mockResolvedValue(new Map([['p1', receipt]]));

  const res = await request(buildApp()).get('/tenants/T/rental/payments');

  expect(res.status).toBe(200);
  expect(res.body.data[0]).toEqual({ id: 'p1', onlineCheckout: { id: 'c1' }, receipt });
  expect(res.body.data[1]).toEqual({ id: 'p2', onlineCheckout: null, receipt: null });
  expect(loadLatestReceipts).toHaveBeenCalledTimes(1);
  expect(loadLatestReceipts).toHaveBeenCalledWith(TENANT, ['p1', 'p2']);
});

it('fiche : receipt joint', async () => {
  getPaymentById.mockResolvedValue({ id: 'p1', onlineCheckout: null });
  loadLatestReceipts.mockResolvedValue(new Map([['p1', receipt]]));
  const res = await request(buildApp()).get('/tenants/T/rental/payments/p1');
  expect(res.body.data.receipt).toEqual(receipt);
  expect(loadLatestReceipts).toHaveBeenCalledWith(TENANT, ['p1']);
});

it('fiche : receipt null si absent ; 404 sans lecture des quittances', async () => {
  getPaymentById.mockResolvedValueOnce({ id: 'p1' });
  loadLatestReceipts.mockResolvedValue(new Map());
  const ok = await request(buildApp()).get('/tenants/T/rental/payments/p1');
  expect(ok.body.data.receipt).toBeNull();

  loadLatestReceipts.mockClear();
  getPaymentById.mockResolvedValueOnce(null);
  const ko = await request(buildApp()).get('/tenants/T/rental/payments/p9');
  expect(ko.status).toBe(404);
  expect(loadLatestReceipts).not.toHaveBeenCalled();
});
