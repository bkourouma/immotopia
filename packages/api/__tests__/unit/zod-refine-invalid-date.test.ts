/**
 * Migration zod 3 -> zod 4 : un raffinement d'objet ne doit pas s'exécuter sur
 * la valeur brute d'un champ date dont la transformation a échoué. Sans la
 * condition `when` (`unlessFieldsFailed`), zod 4 appelait `value.from.getTime()`
 * sur le texte « x » : exception, donc 500 au lieu de 400.
 */
import '../../src/lib/zod-error-map';
import { visibleIssues } from '../../src/lib/zod-compat';
import { auditIntegrityQuerySchema } from '../../src/lib/audit/integrity-schemas';
import { accessLogQuerySchema, grantsQuerySchema } from '../../src/lib/external-access/schemas';
import { receiptListQuerySchema, receiptPrintQuerySchema } from '../../src/lib/syndics/charge-receipt-schemas';
import { createChargeScheduleSchema } from '../../src/lib/syndics/charge-schedule-schemas';
import { syndicRemittancesListQuerySchema } from '../../src/lib/syndics/direct-debit-lists';
import { coOwnerReceiptsQuerySchema, coOwnerStatementQuerySchema } from '../../src/lib/syndics/coowner-portal-schemas';
import {
  createChargeCallBatchSchema,
  createChargeCallSchema,
  generateBudgetChargeCallsSchema,
  ownerAccountTransactionListQuerySchema,
  paymentReminderListQuerySchema
} from '../../src/lib/syndics/schemas';
import { accountingEntriesPageQuerySchema, trialBalanceQuerySchema } from '../../src/lib/syndics/accounting-reads';
import type { z } from 'zod';

const ID = '00000000-0000-0000-0000-00000000000a';
const FORMAT = 'Date attendue au format AAAA-MM-JJ';
const DAY_FORMAT = 'Date invalide (format attendu : aaaa-mm-jj).';
const ORDER = 'La date de début doit être antérieure ou égale à la date de fin.';

function refus(schema: z.ZodType, input: unknown): Array<{ path: string; message: string }> {
  // `safeParse` ne doit jamais lever : c'est tout l'objet de ces tests.
  const result = schema.safeParse(input);
  expect(result.success).toBe(false);
  return result.success
    ? []
    : visibleIssues(result.error.issues).map(issue => ({ path: issue.path.join('.'), message: issue.message }));
}

describe('raffinement d’objet et date invalide : refus propre, pas d’exception', () => {
  it('createChargeScheduleSchema : startDate invalide', () => {
    const base = {
      label: 'Appel trimestriel',
      frequency: 'QUARTERLY',
      issueDay: 5,
      dueOffsetDays: 15,
      amountSource: 'FIXED',
      fixedAmount: 1000
    };
    expect(refus(createChargeScheduleSchema, { ...base, startDate: '' })).toEqual([
      { path: 'startDate', message: FORMAT }
    ]);
    expect(refus(createChargeScheduleSchema, { ...base, startDate: '2026-01-01', endDate: 'x' })).toEqual([
      { path: 'endDate', message: FORMAT }
    ]);
  });

  it('coOwnerStatementQuerySchema : from et to invalides', () => {
    expect(refus(coOwnerStatementQuerySchema, { from: 'x', to: 'x' })).toEqual([
      { path: 'from', message: FORMAT },
      { path: 'to', message: FORMAT }
    ]);
  });

  it('coOwnerReceiptsQuerySchema (même raffinement) : from et to invalides', () => {
    expect(refus(coOwnerReceiptsQuerySchema, { from: 'x', to: '2026-01-01' })).toEqual([
      { path: 'from', message: FORMAT }
    ]);
  });

  it('createChargeCallSchema : borne invalide, sans anomalie parasite sur les bornes', () => {
    const input = {
      syndicateId: ID,
      applyToAllLots: true,
      period: '2026-T1',
      periodStart: 'x',
      periodEnd: 'y',
      amount: 100,
      dueDate: '2026-02-01'
    };
    expect(refus(createChargeCallSchema, input)).toEqual([
      { path: 'periodStart', message: FORMAT },
      { path: 'periodEnd', message: FORMAT }
    ]);
  });

  it('createChargeCallBatchSchema : borne invalide, sans anomalie parasite', () => {
    const input = {
      syndicateId: ID,
      label: 'Lot',
      period: '2026-T1',
      periodStart: 'x',
      dueDate: '2026-02-01',
      batchType: 'REGULAR',
      totalAmount: 100
    };
    expect(refus(createChargeCallBatchSchema, input)).toEqual([{ path: 'periodStart', message: FORMAT }]);
  });

  it('generateBudgetChargeCallsSchema : borne invalide, sans anomalie parasite', () => {
    const input = {
      label: 'Lot',
      period: '2026',
      periodEnd: 'y',
      dueDate: '2026-02-01',
      batchType: 'REGULAR'
    };
    expect(refus(generateBudgetChargeCallsSchema, input)).toEqual([{ path: 'periodEnd', message: FORMAT }]);
  });

  it('les raffinements s’appliquent toujours quand les dates sont valides', () => {
    expect(refus(coOwnerStatementQuerySchema, { from: '2026-02-01', to: '2026-01-01' })).toEqual([
      { path: 'to', message: 'La date de debut doit preceder la date de fin' }
    ]);
    expect(coOwnerStatementQuerySchema.safeParse({ from: '2026-01-01', to: '2026-02-01' }).success).toBe(true);
  });

  describe('une borne refusée ne laisse qu’une anomalie, à son chemin (ni exception, ni anomalie parasite)', () => {
    it('receiptListQuerySchema', () => {
      expect(refus(receiptListQuerySchema, { from: 'x', to: '2026-01-01' })).toEqual([
        { path: 'from', message: FORMAT }
      ]);
      expect(refus(receiptListQuerySchema, { from: '2026-01-01', to: 'x' })).toEqual([{ path: 'to', message: FORMAT }]);
      expect(refus(receiptListQuerySchema, { from: '2026-02-01', to: '2026-01-01' })).toEqual([
        { path: 'to', message: 'La date de debut doit preceder la date de fin' }
      ]);
    });

    it('receiptPrintQuerySchema', () => {
      expect(refus(receiptPrintQuerySchema, { from: 'x', to: '2026-01-01' })).toEqual([
        { path: 'from', message: FORMAT }
      ]);
      expect(refus(receiptPrintQuerySchema, { from: '2026-01-01', to: 'x' })).toEqual([
        { path: 'to', message: FORMAT }
      ]);
    });

    it('syndicRemittancesListQuerySchema', () => {
      expect(refus(syndicRemittancesListQuerySchema, { from: 'x', to: '2026-01-01' })).toEqual([
        { path: 'from', message: FORMAT }
      ]);
      expect(refus(syndicRemittancesListQuerySchema, { from: '2026-01-01', to: 'x' })).toEqual([
        { path: 'to', message: FORMAT }
      ]);
    });

    it('auditIntegrityQuerySchema', () => {
      expect(refus(auditIntegrityQuerySchema, { from: '2026-01-01', to: 'x' })).toEqual([
        { path: 'to', message: FORMAT }
      ]);
      expect(refus(auditIntegrityQuerySchema, { from: 'x', to: '2026-01-01' })).toEqual([
        { path: 'from', message: FORMAT }
      ]);
      expect(refus(auditIntegrityQuerySchema, { from: '2026-02-01', to: '2026-01-01' })).toEqual([
        { path: 'from', message: 'from doit précéder to' }
      ]);
    });

    it('grantsQuerySchema et accessLogQuerySchema', () => {
      expect(refus(grantsQuerySchema, { expirationFrom: 'x', expirationTo: '2026-01-01' })).toEqual([
        { path: 'expirationFrom', message: FORMAT }
      ]);
      expect(refus(grantsQuerySchema, { expirationFrom: '2026-01-01', expirationTo: 'x' })).toEqual([
        { path: 'expirationTo', message: FORMAT }
      ]);
      expect(refus(accessLogQuerySchema, { dateFrom: 'x', dateTo: '2026-01-01' })).toEqual([
        { path: 'dateFrom', message: FORMAT }
      ]);
      expect(refus(accessLogQuerySchema, { dateFrom: '2026-01-01', dateTo: 'x' })).toEqual([
        { path: 'dateTo', message: FORMAT }
      ]);
    });

    it('paymentReminderListQuerySchema et ownerAccountTransactionListQuerySchema (zDay + dateStart/dateEnd)', () => {
      for (const schema of [paymentReminderListQuerySchema, ownerAccountTransactionListQuerySchema]) {
        expect(refus(schema, { from: 'x', to: '2026-01-01' })).toEqual([{ path: 'from', message: DAY_FORMAT }]);
        expect(refus(schema, { from: '2026-01-01', to: 'x' })).toEqual([{ path: 'to', message: DAY_FORMAT }]);
        expect(refus(schema, { from: '2026-02-01', to: '2026-01-01' })).toEqual([{ path: '', message: ORDER }]);
      }
    });

    it('accountingEntriesPageQuerySchema et trialBalanceQuerySchema', () => {
      for (const schema of [accountingEntriesPageQuerySchema, trialBalanceQuerySchema]) {
        expect(refus(schema, { from: '2026-01-01', to: 'x' })).toEqual([{ path: 'to', message: DAY_FORMAT }]);
        expect(refus(schema, { from: 'x', to: '2026-01-01' })).toEqual([{ path: 'from', message: DAY_FORMAT }]);
        expect(refus(schema, { from: '2026-02-01', to: '2026-01-01' })).toEqual([{ path: 'from', message: ORDER }]);
      }
    });
  });
});
