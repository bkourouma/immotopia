/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Liste et fiche des paiements de loyer (RENTAL_PAYMENTS_VIEW) : le locataire, le
 * bail et le bien n'y sont que nommés. Contrôleur et service réels, base simulée
 * qui applique `select` : ce qui n'est pas demandé sortirait comme sur Postgres.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../src/utils/database', () => {
  const { createFakePrisma } = jest.requireActual('../helpers/fake-prisma');
  return { prisma: createFakePrisma() };
});

import { getPaymentHandler, listPaymentsHandler } from '../../src/controllers/rental-payment-controller';
import { errorHandler } from '../../src/middleware/error-middleware';
import { prisma } from '../../src/utils/database';

const db = prisma as any;

const app = express();
app.use('/:tenantId', (req: any, _res, next) => {
  req.user = { userId: 'compta' };
  req.tenantContext = { tenantId: req.params.tenantId };
  next();
});
app.get('/:tenantId/payments', listPaymentsHandler);
app.get('/:tenantId/payments/:paymentId', getPaymentHandler);
app.use(errorHandler);

const renter = (id: string) => ({
  id,
  userId: `u-${id}`,
  tenantId: 'ag1',
  clientType: 'RENTER',
  details: { phone: 'SECRET-TELEPHONE', crmContactId: 'SECRET-CONTACT' },
  ownerTaxStatus: 'SECRET-FISCAL',
  user: { id: `u-${id}`, fullName: `Nom ${id}`, email: `${id}@test`, passwordHash: 'SECRET-EMPREINTE' }
});

const PAYMENT_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  db.reset();
  db.rentalPayment.rows.push({
    id: PAYMENT_ID,
    tenant_id: 'ag1',
    lease_id: 'bail-1',
    renter_client_id: 'loc',
    method: 'MOBILE_MONEY',
    status: 'SUCCESS',
    currency: 'FCFA',
    amount: 150000,
    mm_phone: '+2250700000000',
    idempotency_key: 'cle',
    raw_event_payload: { signature: 'SECRET-PRESTATAIRE' },
    initiated_at: new Date('2026-12-01'),
    created_at: new Date('2026-12-01'),
    allocations: [
      {
        id: 'al1',
        installment_id: 'ech1',
        amount: 150000,
        installment: { id: 'ech1', period_month: 12, period_year: 2026 }
      }
    ],
    depositMovements: [
      { id: 'dep1', amount: 5, type: 'COLLECT', created_at: new Date('2026-12-01'), notes: 'SECRET-DEPOT' }
    ],
    lease: {
      id: 'bail-1',
      lease_number: 'BL-001',
      notes: 'SECRET-NOTES',
      terms_json: { clause: 'SECRET-CONDITIONS' },
      rent_amount: 150000,
      property: {
        id: 'bien-1',
        title: 'Villa',
        address: 'Rue 1',
        internalReference: 'REF-1',
        price: 99,
        ownerUserId: 'SECRET-PROPRIETAIRE',
        typeSpecificData: { note: 'SECRET-BIEN' }
      },
      primaryRenter: renter('principal')
    },
    renterClient: renter('loc'),
    onlineCheckout: null
  });
});

const expected = {
  id: PAYMENT_ID,
  status: 'SUCCESS',
  amount: 150000,
  mm_phone: '+2250700000000',
  onlineCheckout: null,
  receipt: null,
  allocations: [{ id: 'al1', amount: 150000, installment: { period_month: 12, period_year: 2026 } }],
  depositMovements: [{ id: 'dep1', amount: 5, type: 'COLLECT' }]
};

describe.each([
  ['fiche', `/ag1/payments/${PAYMENT_ID}`, (body: any) => body.data],
  ['liste', '/ag1/payments', (body: any) => body.data[0]]
])('paiement de loyer : %s', (_label, url, pick) => {
  it('garde ce que les écrans affichent', async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    const payment = pick(res.body);
    expect(payment).toMatchObject(expected);
    expect(payment.renterClient).toEqual({ id: 'loc', user: { fullName: 'Nom loc', email: 'loc@test' } });
    expect(payment.lease).toEqual({
      id: 'bail-1',
      lease_number: 'BL-001',
      property: { id: 'bien-1', title: 'Villa', address: 'Rue 1', internalReference: 'REF-1' },
      primaryRenter: { id: 'principal', user: { fullName: 'Nom principal', email: 'principal@test' } }
    });
  });

  it('tait la fiche du locataire, le contenu du bail et du bien, et la charge du prestataire', async () => {
    const res = await request(app).get(url);
    expect(res.text).not.toContain('SECRET');
    expect(pick(res.body)).not.toHaveProperty('raw_event_payload');
  });
});

it('paiement d’une autre agence : 404', async () => {
  expect((await request(app).get(`/ag2/payments/${PAYMENT_ID}`)).status).toBe(404);
});
