/**
 * `jobs/lease-endings-job.ts` (spec 053, contracts.md §9) : ordre des passes,
 * synthèse hebdomadaire appelée chaque jour (c'est elle qui filtre sur le jour réglé), isolation des erreurs par passe et par agence, filtre
 * d'abonnement RENTAL, verrou, `today` en début de journée UTC.
 */

const calls: string[] = [];
const contexts: string[] = [];
const tenantFindMany = jest.fn();
const getEntitlements = jest.fn();
const evaluateFeatureAccess = jest.fn();
const withJobLock = jest.fn();
let enforcement = 'enforce';
const loggerError = jest.fn();
const scheduled: Array<{ expr: string; options: unknown }> = [];

jest.mock('node-cron', () => ({
  schedule: (expr: string, _fn: unknown, options: unknown) => {
    scheduled.push({ expr, options });
    return { stop: jest.fn() };
  }
}));
jest.mock('../../src/utils/database', () => ({
  prisma: { tenant: { findMany: (...a: unknown[]) => tenantFindMany(...a) } }
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: (...a: unknown[]) => loggerError(...a) }
}));
jest.mock('../../src/utils/job-lock', () => ({
  withJobLock: (...a: unknown[]) => withJobLock(...a)
}));
jest.mock('../../src/utils/tenant-context', () => ({
  runWithTenantContext: (ctx: { tenantId: string }, fn: () => unknown) => {
    contexts.push(ctx.tenantId);
    return fn();
  }
}));
jest.mock('../../src/lib/subscription/enforcement', () => ({
  getSubscriptionEnforcement: () => enforcement
}));
jest.mock('../../src/lib/subscription/feature-access', () => ({
  evaluateFeatureAccess: (...a: unknown[]) => evaluateFeatureAccess(...a)
}));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...a: unknown[]) => getEntitlements(...a)
}));

type PassInput = { tenantId: string; today: Date };
const passImpl: Record<string, (input: PassInput) => Promise<Record<string, number>>> = {};
const inputs: Array<{ pass: string; input: PassInput }> = [];
function passMock(name: string) {
  return async (input: PassInput) => {
    calls.push(`${input.tenantId}:${name}`);
    inputs.push({ pass: name, input });
    return passImpl[name] ? passImpl[name](input) : { count: 0 };
  };
}
jest.mock('../../src/lib/lease-endings/notices/apply-effective-notices', () => ({
  applyEffectiveNotices: (i: PassInput) => passMock('applyEffectiveNotices')(i).then(r => ({ blocked: 0, ...r }))
}));
jest.mock('../../src/lib/lease-endings/terms/process-lease-terms', () => ({
  processLeaseTerms: (i: PassInput) =>
    passMock('processLeaseTerms')(i).then(r => ({ renewed: 0, ended: 0, blocked: 0, ...r }))
}));
jest.mock('../../src/lib/lease-endings/legal/occupancy-indemnity', () => ({
  generateDueOccupancyIndemnities: (i: PassInput) => passMock('generateDueOccupancyIndemnities')(i)
}));
jest.mock('../../src/lib/lease-endings/legal/payment-plan-tracking', () => ({
  trackPaymentPlans: (i: PassInput) => passMock('trackPaymentPlans')(i)
}));
jest.mock('../../src/lib/lease-endings/legal/legal-reminders', () => ({
  remindLegalDeadlines: (i: PassInput) => passMock('remindLegalDeadlines')(i)
}));
jest.mock('../../src/lib/lease-endings/exit/deposit-refund-alerts', () => ({
  alertDepositRefundDeadlines: (i: PassInput) => passMock('alertDepositRefundDeadlines')(i)
}));
jest.mock('../../src/lib/lease-endings/alerts/send-lease-ending-alerts', () => ({
  sendLeaseEndingAlerts: (i: PassInput) => passMock('sendLeaseEndingAlerts')(i)
}));
jest.mock('../../src/lib/lease-endings/alerts/weekly-digest', () => ({
  sendWeeklyDigest: (i: PassInput) => passMock('sendWeeklyDigest')(i)
}));
jest.mock('../../src/lib/lease-endings/archive/retention', () => ({
  flagRetentionExpired: (i: PassInput) => passMock('flagRetentionExpired')(i)
}));

import { runLeaseEndingsJob, startLeaseEndingsJob, stopLeaseEndingsJob } from '../../src/jobs/lease-endings-job';

const TUESDAY = new Date('2026-12-15T13:45:30.000Z');
const MONDAY = new Date('2026-12-14T23:59:59.000Z');
const DAILY_ORDER = [
  'applyEffectiveNotices',
  'processLeaseTerms',
  'generateDueOccupancyIndemnities',
  'trackPaymentPlans',
  'remindLegalDeadlines',
  'alertDepositRefundDeadlines',
  'sendLeaseEndingAlerts',
  'flagRetentionExpired',
  'sendWeeklyDigest'
];

beforeEach(() => {
  calls.length = 0;
  contexts.length = 0;
  inputs.length = 0;
  scheduled.length = 0;
  for (const key of Object.keys(passImpl)) delete passImpl[key];
  jest.clearAllMocks();
  enforcement = 'enforce';
  tenantFindMany.mockResolvedValue([{ id: 'A' }]);
  getEntitlements.mockResolvedValue({});
  evaluateFeatureAccess.mockReturnValue({ allowed: true });
  withJobLock.mockImplementation((_n: string, _t: number, fn: () => unknown) => fn());
});

describe('runLeaseEndingsJob', () => {
  it('enchaîne les passes dans l’ordre du contrat, synthèse hebdomadaire comprise', async () => {
    const report = await runLeaseEndingsJob({ now: TUESDAY });
    expect(calls).toEqual(DAILY_ORDER.map(p => `A:${p}`));
    expect(contexts).toEqual(['A']);
    expect(report).toEqual({
      tenants: 1,
      renewed: 0,
      ended: 0,
      blocked: 0,
      alerts: 0,
      indemnities: 0,
      reminders: 0,
      errors: 0
    });
  });

  it('appelle la synthèse hebdomadaire en dernier, quel que soit le jour (elle filtre sur le jour réglé par l’agence)', async () => {
    for (const now of [MONDAY, TUESDAY]) {
      calls.length = 0;
      await runLeaseEndingsJob({ now });
      expect(calls).toEqual(DAILY_ORDER.map(p => `A:${p}`));
      expect(calls[calls.length - 1]).toBe('A:sendWeeklyDigest');
    }
  });

  it('passe today en début de journée UTC', async () => {
    await runLeaseEndingsJob({ now: TUESDAY });
    expect(inputs.length).toBeGreaterThan(0);
    for (const { input } of inputs) {
      expect(input.today.toISOString()).toBe('2026-12-15T00:00:00.000Z');
      expect(input.tenantId).toBe('A');
    }
  });

  it('une passe qui lève n’arrête ni les suivantes ni l’agence suivante, et compte une erreur', async () => {
    tenantFindMany.mockResolvedValue([{ id: 'A' }, { id: 'B' }]);
    passImpl.processLeaseTerms = async ({ tenantId }) => {
      if (tenantId === 'A') throw new Error('boom');
      return { count: 0, renewed: 0, ended: 0, blocked: 0 };
    };
    const report = await runLeaseEndingsJob({ now: TUESDAY });
    expect(report.errors).toBe(1);
    expect(report.tenants).toBe(2);
    expect(calls).toEqual([...DAILY_ORDER.map(p => `A:${p}`), ...DAILY_ORDER.map(p => `B:${p}`)]);
    expect(contexts).toEqual(['A', 'B']);
    expect(loggerError).toHaveBeenCalledTimes(1);
  });

  it('ignore une agence dont l’abonnement n’ouvre pas RENTAL (mode enforce)', async () => {
    tenantFindMany.mockResolvedValue([{ id: 'A' }, { id: 'B' }]);
    getEntitlements.mockImplementation(async (tenantId: string) => ({ tenantId }));
    evaluateFeatureAccess.mockImplementation((e: { tenantId: string }) => ({ allowed: e.tenantId === 'B' }));
    const report = await runLeaseEndingsJob({ now: TUESDAY });
    expect(report.tenants).toBe(1);
    expect(calls.every(c => c.startsWith('B:'))).toBe(true);
    expect(contexts).toEqual(['B']);
    expect(evaluateFeatureAccess).toHaveBeenCalledWith(expect.anything(), 'RENTAL', false);
  });

  it('une vérification d’abonnement en échec est comptée et n’arrête pas les agences suivantes', async () => {
    tenantFindMany.mockResolvedValue([{ id: 'A' }, { id: 'B' }]);
    getEntitlements.mockImplementation(async (tenantId: string) => {
      if (tenantId === 'A') throw new Error('db');
      return {};
    });
    const report = await runLeaseEndingsJob({ now: TUESDAY });
    expect(report.errors).toBe(1);
    expect(report.tenants).toBe(1);
    expect(contexts).toEqual(['B']);
  });

  it('hors mode enforce, toutes les agences actives sont traitées sans lire les droits', async () => {
    enforcement = 'warn';
    await runLeaseEndingsJob({ now: TUESDAY });
    expect(getEntitlements).not.toHaveBeenCalled();
    expect(contexts).toEqual(['A']);
  });

  it('agrège renewed, ended (baux terminés par un congé compris), blocked (congés bloqués compris), alertes, indemnités et rappels sur les agences', async () => {
    tenantFindMany.mockResolvedValue([{ id: 'A' }, { id: 'B' }]);
    passImpl.processLeaseTerms = async ({ tenantId }) =>
      tenantId === 'A'
        ? { count: 5, renewed: 2, ended: 1, blocked: 1 }
        : { count: 3, renewed: 1, ended: 0, blocked: 2 };
    passImpl.applyEffectiveNotices = async ({ tenantId }) =>
      tenantId === 'A' ? { count: 2, blocked: 1 } : { count: 0, blocked: 3 };
    passImpl.generateDueOccupancyIndemnities = async () => ({ count: 4 });
    passImpl.remindLegalDeadlines = async () => ({ count: 3 });
    passImpl.alertDepositRefundDeadlines = async () => ({ count: 1 });
    passImpl.sendLeaseEndingAlerts = async () => ({ count: 2 });
    const report = await runLeaseEndingsJob({ now: TUESDAY });
    expect(report).toEqual({
      tenants: 2,
      renewed: 3,
      ended: 3,
      blocked: 7,
      alerts: 6,
      indemnities: 8,
      reminders: 6,
      errors: 0
    });
  });
});

describe('startLeaseEndingsJob', () => {
  it('planifie à 6 h UTC et passe par le verrou « lease-endings »', async () => {
    const cron = jest.requireMock('node-cron') as { schedule: (...a: unknown[]) => unknown };
    const spy = jest.spyOn(cron, 'schedule').mockImplementation(((
      expr: string,
      fn: () => Promise<void>,
      options: unknown
    ) => {
      scheduled.push({ expr, options });
      void fn();
      return { stop: jest.fn() };
    }) as never);
    startLeaseEndingsJob();
    await new Promise(resolve => setImmediate(resolve));
    expect(scheduled[0]).toEqual({ expr: '0 6 * * *', options: { timezone: 'UTC' } });
    expect(withJobLock).toHaveBeenCalledWith('lease-endings', expect.any(Number), expect.any(Function));
    stopLeaseEndingsJob();
    spy.mockRestore();
  });
});
