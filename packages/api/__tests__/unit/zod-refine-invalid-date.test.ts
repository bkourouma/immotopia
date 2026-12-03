/**
 * Migration zod 3 -> zod 4 : un raffinement d'objet ne doit pas s'exécuter sur
 * la valeur brute d'un champ date dont la transformation a échoué. Sans la
 * condition `when` (`unlessFieldsFailed`), zod 4 appelait `value.from.getTime()`
 * sur le texte « x » : exception, donc 500 au lieu de 400.
 */
import '../../src/lib/zod-error-map';
import { visibleIssues } from '../../src/lib/zod-compat';
import { createChargeScheduleSchema } from '../../src/lib/syndics/charge-schedule-schemas';
import { coOwnerReceiptsQuerySchema, coOwnerStatementQuerySchema } from '../../src/lib/syndics/coowner-portal-schemas';
import {
  createChargeCallBatchSchema,
  createChargeCallSchema,
  generateBudgetChargeCallsSchema
} from '../../src/lib/syndics/schemas';
import type { z } from 'zod';

const ID = '00000000-0000-0000-0000-00000000000a';
const FORMAT = 'Date attendue au format AAAA-MM-JJ';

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
    const result = coOwnerStatementQuerySchema.safeParse({ from: '2026-02-01', to: '2026-01-01' });
    expect(result.success).toBe(false);
    expect(coOwnerStatementQuerySchema.safeParse({ from: '2026-01-01', to: '2026-02-01' }).success).toBe(true);
  });
});
