/**
 * Quittance idempotente d'un paiement de loyer : une seule par paiement, sous verrou, paiement de l'agence
 * uniquement. Prisma, le verrou et la génération de documents sont simulés.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const mockState: { payments: Row[]; documents: Row[] } = { payments: [], documents: [] };
const mockGenerate = jest.fn();
const mockCalls: string[] = [];
const mockSections = { entered: 0, exited: 0, open: 0, maxOpen: 0 };

const matches = (row: Row, where: Row = {}) =>
  Object.entries(where).every(([key, expected]) => expected === undefined || row[key] === expected);

const mockPrisma = {
  rentalPayment: {
    findFirst: jest.fn(async ({ where }: Row) => mockState.payments.find(row => matches(row, where)) ?? null)
  },
  rentalDocument: {
    updateMany: jest.fn(async ({ where, data }: Row) => {
      const rows = mockState.documents.filter(row => matches(row, where));
      rows.forEach(row => Object.assign(row, data));
      return { count: rows.length };
    }),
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
    mockSections.entered += 1;
    mockSections.open += 1;
    mockSections.maxOpen = Math.max(mockSections.maxOpen, mockSections.open);
    try {
      return await fn();
    } finally {
      mockSections.open -= 1;
      mockSections.exited += 1;
    }
  })
}));

import { RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import { withExclusiveSection } from '../../src/lib/ai/advisory-lock';
import {
  ensurePaymentReceipt,
  ensurePaymentReceiptsBatch,
  loadLatestReceipts,
  RECEIPT_BATCH_TIME_BUDGET_MS,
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
  Object.assign(mockSections, { entered: 0, exited: 0, open: 0, maxOpen: 0 });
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

  it('paiement toujours SUCCESS après le rendu : quittance renvoyée, aucune annulation', async () => {
    const result = await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1');
    expect(result.created).toBe(true);
    expect(mockPrisma.rentalDocument.updateMany).not.toHaveBeenCalled();
    // Garde + relecture après l'insertion, toutes deux filtrées par tenant_id.
    expect(mockPrisma.rentalPayment.findFirst).toHaveBeenCalledTimes(2);
    for (const [args] of mockPrisma.rentalPayment.findFirst.mock.calls) {
      expect(args.where.tenant_id).toBe(TENANT);
    }
  });

  it('statut changé PENDANT le rendu : document passé VOID, NOT_SUCCESS levée, created jamais renvoyé', async () => {
    mockGenerate.mockImplementationOnce(async (_tenant: string, _type: string, paymentId: string) => {
      const document = {
        id: `doc-${paymentId}`,
        tenant_id: TENANT,
        type: RentalDocumentType.RENT_RECEIPT,
        status: RentalDocumentStatus.FINAL,
        payment_id: paymentId
      };
      mockState.documents.push(document);
      // Annulation validée pendant le rendu : son VOID ne voyait pas encore le document.
      mockState.payments.find(row => row.id === paymentId)!.status = 'FAILED';
      return document;
    });

    const error = await ensurePaymentReceipt(TENANT, 'pay-1', 'user-1').catch(e => e);

    expect(error).toBeInstanceOf(ReceiptNotEligibleError);
    expect(error.reason).toBe('NOT_SUCCESS');
    expect(mockPrisma.rentalDocument.updateMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.rentalDocument.updateMany).toHaveBeenCalledWith({
      where: { id: 'doc-pay-1', tenant_id: TENANT },
      data: { status: RentalDocumentStatus.VOID }
    });
    expect(mockState.documents[0].status).toBe(RentalDocumentStatus.VOID);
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

  it('chaque paiement prend et relâche SA section : jamais une section tenue sur tout le lot', async () => {
    const openBetween: number[] = [];
    await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2', 'pay-pending'], 'user-1', {
      // Appelé entre deux paiements, avant le suivant.
      isAborted: () => {
        openBetween.push(mockSections.open);
        return false;
      }
    });

    expect(mockSections.entered).toBe(3);
    expect(mockSections.exited).toBe(3);
    expect(mockSections.maxOpen).toBe(1);
    expect(openBetween).toEqual([0, 0, 0]);
    expect(mockCalls).toEqual([
      'lock:direct-debit-receipt:tenant-a:pay-1',
      'lock:direct-debit-receipt:tenant-a:pay-2',
      'lock:direct-debit-receipt:tenant-a:pay-pending'
    ]);
  });

  it('abandon entre deux paiements : les suivants ne démarrent jamais, les résultats obtenus sont renvoyés', async () => {
    let calls = 0;
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2', 'pay-pending'], 'user-1', {
      isAborted: () => ++calls > 1
    });

    expect(results.map(r => [r.paymentId, r.outcome])).toEqual([['pay-1', 'CREATED']]);
    expect(mockSections.entered).toBe(1);
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('abandon dès le départ : aucun travail', async () => {
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1'], 'user-1', { isAborted: () => true });
    expect(results).toEqual([]);
    expect(mockSections.entered).toBe(0);
  });

  it('budget dépassé : le paiement et tous les suivants sont SKIPPED/FAILED, ordre et résultats faits conservés', async () => {
    let clock = 1_000;
    // now() : 1 appel au départ, puis 1 avant chaque paiement ; le 2e paiement dépasse le budget.
    const ticks = [1_000, 1_000, 1_000 + 5_001, 1_000 + 6_000];
    const now = jest.fn(() => ticks.shift() ?? (clock += 1));

    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2', 'pay-pending'], 'user-1', {
      timeBudgetMs: 5_000,
      now
    });

    const message = 'Temps imparti dépassé : relancez la génération pour ce paiement.';
    expect(results).toEqual([
      expect.objectContaining({ paymentId: 'pay-1', outcome: 'CREATED' }),
      { paymentId: 'pay-2', outcome: 'SKIPPED', reason: 'FAILED', message },
      { paymentId: 'pay-pending', outcome: 'SKIPPED', reason: 'FAILED', message }
    ]);
    expect(mockSections.entered).toBe(1);
    expect(mockGenerate).toHaveBeenCalledTimes(1);
  });

  it('le budget par défaut est de 90 secondes', () => {
    expect(RECEIPT_BATCH_TIME_BUDGET_MS).toBe(90_000);
  });

  it("un échec n'interrompt pas les suivants, même avec les options", async () => {
    mockGenerate.mockRejectedValueOnce(new ValidationError('Aucun modèle de quittance'));
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2'], 'user-1', {
      isAborted: () => false,
      now: () => 0
    });
    expect(results.map(r => r.outcome)).toEqual(['SKIPPED', 'CREATED']);
  });

  it('paiement qui quitte SUCCESS pendant le rendu : SKIPPED/NOT_SUCCESS dans le lot', async () => {
    mockGenerate.mockImplementationOnce(async (_t: string, _ty: string, paymentId: string) => {
      const document = { id: `doc-${paymentId}`, tenant_id: TENANT, status: 'FINAL', payment_id: paymentId };
      mockState.documents.push(document);
      mockState.payments.find(row => row.id === paymentId)!.status = 'FAILED';
      return document;
    });
    const results = await ensurePaymentReceiptsBatch(TENANT, ['pay-1', 'pay-2'], 'user-1');
    expect(results[0]).toMatchObject({ paymentId: 'pay-1', outcome: 'SKIPPED', reason: 'NOT_SUCCESS' });
    expect(results[0].document).toBeUndefined();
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
