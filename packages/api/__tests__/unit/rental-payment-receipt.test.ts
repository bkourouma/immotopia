/**
 * Quittance idempotente d'un paiement de loyer : une seule par paiement, sous verrou, paiement de l'agence
 * uniquement. Prisma, le verrou et la génération de documents sont simulés.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const mockState: { payments: Row[]; documents: Row[] } = { payments: [], documents: [] };
const mockGenerate = jest.fn();
const mockCalls: string[] = [];

const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, expected]) => expected === undefined || row[key] === expected);

const mockPrisma = {
  rentalPayment: {
    findFirst: jest.fn(async ({ where }: Row) => mockState.payments.find(row => matches(row, where)) ?? null)
  },
  rentalDocument: {
    findFirst: jest.fn(async ({ where }: Row) => mockState.documents.find(row => matches(row, where)) ?? null),
    findMany: jest.fn(async ({ where }: Row) =>
      mockState.documents.filter(
        row => matches(row, { ...where, payment_id: undefined }) && where.payment_id.in.includes(row.payment_id)
      )
    )
  }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/document-generation-service', () => ({
  generateDocument: (...args: unknown[]) => mockGenerate(...args)
}));
jest.mock('../../src/lib/ai/advisory-lock', () => ({
  withExclusiveSection: jest.fn(async (key: string, fn: () => Promise<unknown>) => {
    mockCalls.push(`lock:${key}`);
    return fn();
  })
}));

import { RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import { withExclusiveSection } from '../../src/lib/ai/advisory-lock';
import {
  ensurePaymentReceipt,
  ensurePaymentReceiptsBatch,
  loadLatestReceipts,
  receiptLockKey,
  ReceiptNotEligibleError
} from '../../src/lib/rental/payment-receipt';
import { BadRequestError, NotFoundError, ValidationError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-a';

const payment = (id: string, over: Row = {}): Row => ({
  id,
  tenant_id: TENANT,
  status: 'SUCCESS',
  lease_id: 'lease-1',
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  mockCalls.length = 0;
  mockState.payments = [
    payment('pay-1'),
    payment('pay-2'),
    payment('pay-pending', { status: 'PENDING' }),
    payment('pay-nolease', { lease_id: null }),
    payment('pay-other', { tenant_id: 'tenant-b' })
  ];
  mockState.documents = [];
  mockGenerate.mockImplementation(async (_tenant: string, _type: string, paymentId: string) => {
    const document = {
      id: `doc-${paymentId}`,
      document_number: `QUI-${paymentId}`,
      issued_at: new Date('2026-12-01T00:00:00Z'),
      tenant_id: TENANT,
      type: RentalDocumentType.RENT_RECEIPT,
      status: RentalDocumentStatus.FINAL,
      payment_id: paymentId
    };
    mockState.documents.push(document);
    return document;
  });
});

describe('ensurePaymentReceipt', () => {
  it('est idempotente : un seul appel à generateDocument, created true puis false', async () => {
    const first = await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1');
    const second = await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1');

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.document.id).toBe(first.document.id);
    expect(mockGenerate).toHaveBeenCalledTimes(1);
    expect(mockGenerate).toHaveBeenCalledWith(TENANT, 'RENT_RECEIPT', 'pay-1', undefined, undefined, 'user-1');
  });

  it("transmet l'échéance au générateur quand elle est fournie", async () => {
    await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1', { installmentId: 'inst-1' });
    expect(mockGenerate).toHaveBeenCalledWith(
      TENANT,
      'RENT_RECEIPT',
      'pay-1',
      undefined,
      { installmentId: 'inst-1' },
      'user-1'
    );
  });

  it('la recherche de la quittance existante est triée de façon déterministe', async () => {
    await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1');
    const args = mockPrisma.rentalDocument.findFirst.mock.calls[0][0];
    expect(args.orderBy).toEqual([{ issued_at: { sort: 'desc', nulls: 'last' } }, { created_at: 'desc' }]);
  });

  it('prend le verrou receiptLockKey avant toute lecture', async () => {
    await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1');
    expect(receiptLockKey(TENANT, 'pay-1')).toBe('direct-debit-receipt:tenant-a:pay-1');
    expect(withExclusiveSection).toHaveBeenCalledTimes(1);
    expect((withExclusiveSection as jest.Mock).mock.calls[0][0]).toBe(receiptLockKey(TENANT, 'pay-1'));
    expect(mockCalls).toEqual(['lock:direct-debit-receipt:tenant-a:pay-1']);
  });

  it("paiement d'une autre agence ou inexistant : même NotFoundError, requêtes filtrées par tenant_id", async () => {
    const other = await ensurePaymentReceipt(TENANT, 'pay-other', 'user-1').catch(e => e);
    const missing = await ensurePaymentReceipt(TENANT, 'pay-unknown', 'user-1').catch(e => e);

    expect(other).toBeInstanceOf(NotFoundError);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(other.message).toBe(missing.message);
    for (const [args] of mockPrisma.rentalPayment.findFirst.mock.calls) {
      expect(args.where.tenant_id).toBe(TENANT);
    }
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('paiement non SUCCESS : 400 NOT_SUCCESS', async () => {
    const error = await ensurePaymentReceipt(TENANT, 'pay-pending', 'user-1').catch(e => e);
    expect(error).toBeInstanceOf(ReceiptNotEligibleError);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.reason).toBe('NOT_SUCCESS');
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('paiement sans bail : 400 NO_LEASE', async () => {
    const error = await ensurePaymentReceipt(TENANT, 'pay-nolease', 'user-1').catch(e => e);
    expect(error).toBeInstanceOf(ReceiptNotEligibleError);
    expect(error.reason).toBe('NO_LEASE');
    expect(mockGenerate).not.toHaveBeenCalled();
  });

  it('la recherche de la quittance existante est filtrée par tenant_id et statut FINAL', async () => {
    await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1');
    expect(mockPrisma.rentalDocument.findFirst.mock.calls[0][0].where).toEqual({
      tenant_id: TENANT,
      type: RentalDocumentType.RENT_RECEIPT,
      status: RentalDocumentStatus.FINAL,
      payment_id: 'pay-1'
    });
  });
});

describe('ensurePaymentReceiptsBatch', () => {
  it("conserve l'ordre reçu et distingue créée / existante", async () => {
    await ensurePaymentReceipt(TENANT, 'pay-2', 'user-1');
    mockGenerate.mockClear();

    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2'], 'user-1');

    expect(results.map(r => [r.paymentId, r.outcome])).toEqual([
      ['pay-1', 'CREATED'],
      ['pay-2', 'EXISTING']
    ]);
    expect(results[0].document).toEqual({
      id: 'doc-pay-1',
      document_number: 'QUI-pay-1',
      issued_at: new Date('2026-12-01T00:00:00Z')
    });
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('autre agence et inexistant : SKIPPED/NOT_FOUND identiques, sans message', async () => {
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-other', 'pay-unknown'], 'user-1');
    expect(results).toEqual([
      { paymentId: 'pay-other', outcome: 'SKIPPED', reason: 'NOT_FOUND' },
      { paymentId: 'pay-unknown', outcome: 'SKIPPED', reason: 'NOT_FOUND' }
    ]);
  });

  it('paiements non éligibles : SKIPPED avec la raison et le message', async () => {
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-pending', 'pay-nolease'], 'user-1');
    expect(results.map(r => [r.outcome, r.reason])).toEqual([
      ['SKIPPED', 'NOT_SUCCESS'],
      ['SKIPPED', 'NO_LEASE']
    ]);
    expect(results.every(r => typeof r.message === 'string' && r.message.length > 0)).toBe(true);
  });

  it('une erreur typée donne FAILED avec son message, sans interrompre les suivants', async () => {
    mockGenerate.mockRejectedValueOnce(new ValidationError('Aucun modèle de quittance'));
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2'], 'user-1');

    expect(results[0]).toEqual({
      paymentId: 'pay-1',
      outcome: 'SKIPPED',
      reason: 'FAILED',
      message: 'Aucun modèle de quittance'
    });
    expect(results[1].outcome).toBe('CREATED');
  });

  it('une erreur non typée donne un message générique, jamais son texte', async () => {
    mockGenerate.mockRejectedValueOnce(new Error('ECONNRESET /var/secret/path'));
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2'], 'user-1');

    expect(results[0].reason).toBe('FAILED');
    expect(results[0].message).toBeTruthy();
    expect(results[0].message).not.toContain('ECONNRESET');
    expect(results[1].outcome).toBe('CREATED');
  });
});

describe('loadLatestReceipts', () => {
  it('une seule requête findMany filtrée par tenant_id, la plus récente par paiement', async () => {
    mockState.documents = [
      {
        id: 'new',
        tenant_id: TENANT,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        payment_id: 'pay-1',
        document_number: 'N2',
        issued_at: new Date('2026-12-02T00:00:00Z')
      },
      {
        id: 'old',
        tenant_id: TENANT,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        payment_id: 'pay-1',
        document_number: 'N1',
        issued_at: new Date('2026-11-02T00:00:00Z')
      },
      {
        id: 'two',
        tenant_id: TENANT,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        payment_id: 'pay-2',
        document_number: 'N3',
        issued_at: null
      }
    ];

    const map = await loadLatestReceipts(TENANT, ['pay-1', 'pay-2', 'pay-3']);

    expect(mockPrisma.rentalDocument.findMany).toHaveBeenCalledTimes(1);
    const args = mockPrisma.rentalDocument.findMany.mock.calls[0][0];
    expect(args.where.tenant_id).toBe(TENANT);
    expect(args.where.status).toBe(RentalDocumentStatus.FINAL);
    expect(map.get('pay-1')).toEqual({ id: 'new', document_number: 'N2', issued_at: '2026-12-02T00:00:00.000Z' });
    expect(map.get('pay-2')).toEqual({ id: 'two', document_number: 'N3', issued_at: null });
    expect(map.has('pay-3')).toBe(false);
  });

  it('transmet à Prisma le filtre (agence, type, statut, paiements) et le tri déterministe', async () => {
    await loadLatestReceipts(TENANT, ['pay-1', 'pay-2']);
    const args = mockPrisma.rentalDocument.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      tenant_id: TENANT,
      type: RentalDocumentType.RENT_RECEIPT,
      status: RentalDocumentStatus.FINAL,
      payment_id: { in: ['pay-1', 'pay-2'] }
    });
    expect(args.orderBy).toEqual([{ issued_at: { sort: 'desc', nulls: 'last' } }, { created_at: 'desc' }]);
  });

  it("deux quittances FINAL du même paiement, lignes dans l'ordre de Prisma : la plus récente sort", async () => {
    // Ordre déjà celui que renverrait Prisma (issued_at décroissant, dates absentes en dernier).
    mockState.documents = [
      {
        id: 'recent',
        tenant_id: TENANT,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        payment_id: 'pay-1',
        document_number: 'N9',
        issued_at: new Date('2026-12-10T00:00:00Z')
      },
      {
        id: 'older',
        tenant_id: TENANT,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        payment_id: 'pay-1',
        document_number: 'N8',
        issued_at: new Date('2026-12-01T00:00:00Z')
      },
      {
        id: 'undated',
        tenant_id: TENANT,
        type: 'RENT_RECEIPT',
        status: 'FINAL',
        payment_id: 'pay-1',
        document_number: null,
        issued_at: null
      }
    ];
    const map = await loadLatestReceipts(TENANT, ['pay-1']);
    expect(map.get('pay-1')?.id).toBe('recent');
  });

  it('sans identifiant : aucune requête', async () => {
    const map = await loadLatestReceipts(TENANT, []);
    expect(map.size).toBe(0);
    expect(mockPrisma.rentalDocument.findMany).not.toHaveBeenCalled();
  });
});
