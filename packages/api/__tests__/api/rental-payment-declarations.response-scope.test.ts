/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Liste et fiche des déclarations de paiement (RENTAL_PAYMENTS_VIEW) : ni chemin de la
 * preuve privée, ni fiche du locataire, ni contenu du bail. Contrôleur et service réels,
 * base simulée qui applique `select` : ce qui n'est pas demandé sortirait comme sur Postgres.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../src/utils/database', () => {
  const { createFakePrisma } = jest.requireActual('../helpers/fake-prisma');
  const prisma = createFakePrisma();
  // Aucun réglage enregistré : le service applique ses valeurs par défaut.
  prisma.rentalDeclaredPaymentSettings = { findFirst: async () => null };
  return { prisma };
});

import {
  getPaymentDeclarationHandler,
  listPaymentDeclarationsHandler
} from '../../src/controllers/rental-payment-declaration-controller';
import { errorHandler } from '../../src/middleware/error-middleware';
import { prisma } from '../../src/utils/database';

const db = prisma as any;

const app = express();
app.use('/:tenantId', (req: any, _res, next) => {
  req.user = { userId: 'compta' };
  req.tenantContext = { tenantId: req.params.tenantId };
  next();
});
app.get('/:tenantId/payment-declarations', listPaymentDeclarationsHandler);
app.get('/:tenantId/payment-declarations/:declarationId', getPaymentDeclarationHandler);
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

const DECLARATION_ID = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  db.reset();
  db.rentalPaymentDeclaration.rows.push({
    id: DECLARATION_ID,
    tenant_id: 'ag1',
    lease_id: 'bail-1',
    installment_id: 'ech1',
    declared_by: 'loc',
    declared_by_user_id: null,
    amount: 150000,
    accepted_amount: null,
    payment_date: new Date('2026-12-01'),
    payment_method: 'MOBILE_MONEY',
    mobile_operator: 'ORANGE',
    transaction_phone: '+2250700000000',
    receiving_number_id: null,
    receiving_phone: null,
    reference: 'MP123456',
    reference_normalized: 'MP123456',
    proof_file_url: '/uploads/portal/payments/ag1/SECRET-PREUVE.jpg',
    proof_read_id: null,
    status: 'PENDING',
    reviewed_by: null,
    reviewed_at: null,
    review_notes: null,
    reject_reason: null,
    correction_note: null,
    notes: 'Payé ce matin',
    ai_prefilled: false,
    ai_edited_fields: [],
    canceled_at: null,
    created_at: new Date('2026-12-01'),
    updated_at: new Date('2026-12-01'),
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
        ownerUserId: 'SECRET-PROPRIETAIRE'
      },
      primaryRenter: renter('principal')
    },
    installment: {
      id: 'ech1',
      period_year: 2026,
      period_month: 12,
      due_date: new Date('2026-12-05'),
      amount_rent: 150000,
      amount_service: 0,
      amount_other_fees: 0,
      penalty_amount: 0,
      amount_paid: 0,
      status: 'DUE'
    },
    declarer: renter('loc'),
    reviewer: null,
    receivingNumber: null,
    proofRead: null
  });
});

const lease = {
  id: 'bail-1',
  lease_number: 'BL-001',
  property: { id: 'bien-1', title: 'Villa', address: 'Rue 1', internalReference: 'REF-1' }
};

describe.each([
  [
    'fiche',
    `/ag1/payment-declarations/${DECLARATION_ID}`,
    (body: any) => body.data,
    { ...lease, primaryRenter: { id: 'principal', user: { fullName: 'Nom principal', email: 'principal@test' } } }
  ],
  ['liste', '/ag1/payment-declarations', (body: any) => body.data[0], lease]
])('déclaration de paiement : %s', (_label, url, pick, expectedLease) => {
  it('garde ce que les écrans affichent et signale la preuve', async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    const declaration = pick(res.body);
    expect(declaration).toMatchObject({
      id: DECLARATION_ID,
      status: 'PENDING',
      amount: 150000,
      payment_method: 'MOBILE_MONEY',
      reference: 'MP123456',
      notes: 'Payé ce matin',
      installment: { id: 'ech1', period_year: 2026, period_month: 12 },
      view: { id: DECLARATION_ID, hasProof: true, payerPhone: '+2250700000000', tenantName: 'Nom loc' }
    });
    expect(declaration.declarer).toEqual({ id: 'loc', user: { fullName: 'Nom loc', email: 'loc@test' } });
    expect(declaration.lease).toEqual(expectedLease);
  });

  it('tait le chemin de la preuve, la fiche du locataire et le contenu du bail', async () => {
    const res = await request(app).get(url);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('SECRET');
    expect(res.text).not.toContain('/uploads/');
    expect(pick(res.body)).not.toHaveProperty('proof_file_url');
  });
});

it('déclaration d’une autre agence : 404', async () => {
  expect((await request(app).get(`/ag2/payment-declarations/${DECLARATION_ID}`)).status).toBe(404);
});
