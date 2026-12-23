/**
 * Quittance d'un paiement : POST /payments/:paymentId/receipt et /payments/receipts/batch.
 * Handlers réels, vrai errorHandler, lib mockée à la frontière.
 */
import express from 'express';
import request from 'supertest';

const ensurePaymentReceipt = jest.fn();
const ensurePaymentReceiptsBatch = jest.fn();
jest.mock('../../src/lib/rental/payment-receipt', () => ({
  ensurePaymentReceipt: (...a: any[]) => ensurePaymentReceipt(...a),
  ensurePaymentReceiptsBatch: (...a: any[]) => ensurePaymentReceiptsBatch(...a)
}));

import {
  ensurePaymentReceiptHandler,
  ensurePaymentReceiptsBatchHandler
} from '../../src/controllers/rental-payment-receipt-controller';
import { BadRequestError, NotFoundError, errorHandler } from '../../src/middleware/error-middleware';

const TENANT = 'ctx-tenant';
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const BASE = '/tenants/URL-TENANT/rental/payments';

function buildApp(user: any = { userId: 'user-1' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).tenantContext = { tenantId: TENANT };
    (req as any).user = user;
    next();
  });
  app.post('/tenants/:tenantId/rental/payments/receipts/batch', ensurePaymentReceiptsBatchHandler);
  app.post('/tenants/:tenantId/rental/payments/:paymentId/receipt', ensurePaymentReceiptHandler);
  app.use(errorHandler);
  return app;
}

type Row = Record<string, any>;

const doc = { id: 'd1', tenant_id: TENANT, document_number: 'Q-1', file_path: '/x/y.docx', status: 'FINAL' };

beforeEach(() => jest.resetAllMocks());

describe('POST /payments/:paymentId/receipt', () => {
  it('201 created:true à la génération, sans chemin disque', async () => {
    ensurePaymentReceipt.mockResolvedValue({ document: doc, created: true });
    const res = await request(buildApp()).post(`${BASE}/${P1}/receipt`).send({});
    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.created).toBe(true);
    expect(res.body.data.id).toBe('d1');
    expect(res.body.data.file_path).toBeUndefined();
    expect(ensurePaymentReceipt).toHaveBeenCalledWith(TENANT, P1, 'user-1');
  });

  it('200 created:false si la quittance existe', async () => {
    ensurePaymentReceipt.mockResolvedValue({ document: doc, created: false });
    const res = await request(buildApp()).post(`${BASE}/${P1}/receipt`);
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(false);
  });

  it('400 : corps non vide', async () => {
    const res = await request(buildApp()).post(`${BASE}/${P1}/receipt`).send({ x: 1 });
    expect(res.status).toBe(400);
    expect(ensurePaymentReceipt).not.toHaveBeenCalled();
  });

  it('400 : paymentId non guid', async () => {
    const res = await request(buildApp()).post(`${BASE}/abc/receipt`).send({});
    expect(res.status).toBe(400);
    expect(ensurePaymentReceipt).not.toHaveBeenCalled();
  });

  it('401 sans utilisateur', async () => {
    const res = await request(buildApp(null)).post(`${BASE}/${P1}/receipt`).send({});
    expect(res.status).toBe(401);
  });

  it.each([
    ['404', new NotFoundError('Paiement introuvable'), 404],
    ['400', new BadRequestError('Seul un paiement réussi donne droit à une quittance.'), 400]
  ])('erreur typée %s remontée', async (_n, error, status) => {
    ensurePaymentReceipt.mockRejectedValue(error);
    const res = await request(buildApp()).post(`${BASE}/${P1}/receipt`).send({});
    expect(res.status).toBe(status);
  });
});

describe('POST /payments/receipts/batch', () => {
  it("200 : résultats dans l'ordre", async () => {
    const results = [
      { paymentId: P2, outcome: 'CREATED' },
      { paymentId: P1, outcome: 'SKIPPED', reason: 'NOT_FOUND' }
    ];
    ensurePaymentReceiptsBatch.mockResolvedValue(results);
    const res = await request(buildApp())
      .post(`${BASE}/receipts/batch`)
      .send({ paymentIds: [P2, P1] });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { results } });
    expect(ensurePaymentReceiptsBatch).toHaveBeenCalledWith(TENANT, [P2, P1], 'user-1', {
      isAborted: expect.any(Function)
    });
  });

  it('isAborted reflète res.destroyed et le socket, jamais req.destroyed', async () => {
    const seen: boolean[] = [];
    ensurePaymentReceiptsBatch.mockImplementation(async (...args: any[]) => {
      seen.push(args[3].isAborted());
      return [];
    });
    await request(buildApp())
      .post(`${BASE}/receipts/batch`)
      .send({ paymentIds: [P1] });
    expect(seen).toEqual([false]);

    // Appel direct du handler avec de faux req/res : marquer le vrai socket « détruit » empêcherait la réponse HTTP.
    const callDirect = async (reqOver: Row, resOver: Row) => {
      const req: Row = {
        params: { tenantId: 'URL-TENANT' },
        body: { paymentIds: [P1] },
        tenantContext: { tenantId: TENANT },
        user: { userId: 'user-1' },
        socket: { destroyed: false },
        destroyed: false,
        ...reqOver
      };
      const res: Row = { destroyed: false, json: jest.fn(), status: jest.fn().mockReturnThis(), ...resOver };
      await new Promise<void>(resolve => {
        ensurePaymentReceiptsBatchHandler(req as any, res as any, () => resolve());
        // Le handler asynchrone répond via res.json : on attend un tour de boucle.
        setImmediate(resolve);
      });
    };

    // Réponse détruite : le prédicat devient vrai.
    await callDirect({}, { destroyed: true });
    expect(seen).toEqual([false, true]);

    // Socket détruit : idem.
    await callDirect({ socket: { destroyed: true } }, {});
    expect(seen).toEqual([false, true, true]);
  });

  it("req.destroyed seul n'abandonne pas : le prédicat reste faux", async () => {
    const seen: boolean[] = [];
    ensurePaymentReceiptsBatch.mockImplementation(async (...args: any[]) => {
      seen.push(args[3].isAborted());
      return [];
    });
    const req: Row = {
      params: { tenantId: 'URL-TENANT' },
      body: { paymentIds: [P1] },
      tenantContext: { tenantId: TENANT },
      user: { userId: 'user-1' },
      socket: { destroyed: false },
      destroyed: true // corps lu : vrai en Node récent, sans que le client soit parti
    };
    const res: Row = { destroyed: false, json: jest.fn(), status: jest.fn().mockReturnThis() };
    await new Promise<void>(resolve => {
      ensurePaymentReceiptsBatchHandler(req as any, res as any, () => resolve());
      setImmediate(resolve);
    });
    expect(seen).toEqual([false]);
  });

  const many = Array.from({ length: 51 }, (_v, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  it.each([
    ['liste vide', { paymentIds: [] }],
    ['plus de 50', { paymentIds: many }],
    ['doublon', { paymentIds: [P1, P1] }],
    ['non guid', { paymentIds: [P1, 'x'] }],
    ['clé inconnue', { paymentIds: [P1], extra: 1 }],
    ['corps vide', {}]
  ])('400 : %s', async (_n, body) => {
    const res = await request(buildApp()).post(`${BASE}/receipts/batch`).send(body);
    expect(res.status).toBe(400);
    expect(ensurePaymentReceiptsBatch).not.toHaveBeenCalled();
  });

  it('accepte exactement 50 identifiants', async () => {
    ensurePaymentReceiptsBatch.mockResolvedValue([]);
    const res = await request(buildApp())
      .post(`${BASE}/receipts/batch`)
      .send({ paymentIds: many.slice(0, 50) });
    expect(res.status).toBe(200);
  });
});
