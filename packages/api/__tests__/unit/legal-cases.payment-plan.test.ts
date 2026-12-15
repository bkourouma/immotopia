const mockTx: Record<string, any> = {
  rentalLease: { findFirst: jest.fn() },
  legalCase: { findFirst: jest.fn() },
  legalCaseJournalEntry: { create: jest.fn() },
  auditLog: { create: jest.fn() },
  rentalPaymentPlan: {
    create: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  },
  rentalPaymentPlanLine: { updateMany: jest.fn() }
};
const mockPrisma: Record<string, any> = {
  ...mockTx,
  rentalPayment: { aggregate: jest.fn() },
  role: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() },
  user: { findMany: jest.fn() },
  $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(mockTx))
};
const mockNotify = jest.fn();
const mockHasPermission = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => mockHasPermission(...a)
}));
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/notifications', () => ({ notify: (...a: unknown[]) => mockNotify(...a) }));

import { AppError, NotFoundError } from '../../src/middleware/error-middleware';
import { trackPaymentPlans } from '../../src/lib/lease-endings/legal/payment-plan-tracking';
import { createPaymentPlan, updatePaymentPlan } from '../../src/services/payment-plans-service';

const TENANT = 'tenant-a';
const LEASE = '33333333-3333-4333-8333-333333333333';
const CASE = '44444444-4444-4444-8444-444444444444';
const PLAN = '55555555-5555-4555-8555-555555555555';
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

function planRow(extra: Record<string, unknown> = {}) {
  return {
    id: PLAN,
    leaseId: LEASE,
    legalCaseId: CASE,
    status: 'ACTIVE',
    totalAmount: '150000.00',
    currency: 'FCFA',
    startDate: d('2026-01-01'),
    graceDays: 5,
    signedAt: null,
    brokenAt: null,
    notes: null,
    lines: [],
    ...extra
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTx.rentalLease.findFirst.mockResolvedValue({ id: LEASE, closed_at: null, currency: 'FCFA' });
  mockTx.legalCase.findFirst.mockResolvedValue({ id: CASE, status: 'OPEN' });
});

describe('createPaymentPlan', () => {
  const input = {
    legalCaseId: CASE,
    startDate: '2026-01-01',
    lines: [
      { dueDate: '2026-02-01', amount: '50000.10' },
      { dueDate: '2026-03-01', amount: '99999.90' }
    ]
  };

  it('somme les lignes en centimes, numérote, applique 5 jours de tolérance et écrit le journal', async () => {
    mockTx.rentalPaymentPlan.create.mockImplementation(async ({ data }: any) =>
      planRow({
        totalAmount: data.totalAmount,
        graceDays: data.graceDays,
        lines: data.lines.create.map((l: any) => ({ ...l, paidAmount: '0.00', status: 'PENDING' }))
      })
    );
    const view = await createPaymentPlan(TENANT, LEASE, input, { userId: 'u1' });
    const data = mockTx.rentalPaymentPlan.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      tenantId: TENANT,
      leaseId: LEASE,
      status: 'ACTIVE',
      totalAmount: '150000.00',
      graceDays: 5
    });
    expect(data.lines.create.map((l: any) => [l.sequence, l.tenantId])).toEqual([
      [1, TENANT],
      [2, TENANT]
    ]);
    expect(view.totalAmount).toBe('150000.00');
    expect(view.paidTotal).toBe('0.00');
    expect(view.remaining).toBe('150000.00');
    expect(view.lines.map(l => l.dueDate)).toEqual(['2026-02-01', '2026-03-01']);
    expect(mockTx.legalCase.findFirst.mock.calls[0][0].where).toEqual({ id: CASE, tenantId: TENANT, leaseId: LEASE });
    expect(mockTx.legalCaseJournalEntry.create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT,
      legalCaseId: CASE,
      kind: 'PLAN_CREATED',
      userId: 'u1'
    });
    // Audit : écrit dans la transaction (client tx), clé PAYMENT_PLAN_CREATED, sans donnée personnelle.
    expect(mockTx.auditLog.create).toHaveBeenCalledTimes(1);
    const row = mockTx.auditLog.create.mock.calls[0][0].data;
    expect(row).toMatchObject({
      actionKey: 'PAYMENT_PLAN_CREATED',
      tenantId: TENANT,
      actorUserId: 'u1',
      entityType: 'RENTAL_PAYMENT_PLAN',
      entityId: PLAN
    });
    expect(row.payload).toEqual({
      planId: PLAN,
      leaseId: LEASE,
      legalCaseId: CASE,
      status: 'ACTIVE',
      totalAmount: '150000.00',
      currency: 'FCFA',
      linesCount: 2,
      startDate: '2026-01-01',
      graceDays: 5
    });
  });

  it('bail clos : 409 LEASE_CLOSED, rien n’est écrit', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({ closed_at: new Date() });
    const error = await createPaymentPlan(TENANT, LEASE, input, { userId: 'u1' }).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(mockTx.rentalPaymentPlan.create).not.toHaveBeenCalled();
  });

  it('bail d’une autre agence : 404', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue(null);
    await expect(createPaymentPlan(TENANT, LEASE, input, { userId: 'u1' })).rejects.toBeInstanceOf(NotFoundError);
    expect(mockTx.rentalLease.findFirst.mock.calls[0][0].where).toEqual({ id: LEASE, tenant_id: TENANT });
  });

  it('dossier d’un autre bail ou d’une autre agence : 404', async () => {
    mockTx.legalCase.findFirst.mockResolvedValue(null);
    await expect(createPaymentPlan(TENANT, LEASE, input, { userId: 'u1' })).rejects.toBeInstanceOf(NotFoundError);
    expect(mockTx.rentalPaymentPlan.create).not.toHaveBeenCalled();
  });

  it('dossier clos : 409', async () => {
    mockTx.legalCase.findFirst.mockResolvedValue({ id: CASE, status: 'CLOSED' });
    const error = await createPaymentPlan(TENANT, LEASE, input, { userId: 'u1' }).catch(e => e);
    expect(error.statusCode).toBe(409);
  });
});

describe('updatePaymentPlan', () => {
  it('annule un plan ACTIVE et écrit PLAN_CANCELED', async () => {
    mockTx.rentalPaymentPlan.findFirst.mockResolvedValue(planRow());
    mockTx.rentalPaymentPlan.update.mockResolvedValue(planRow({ status: 'CANCELED' }));
    const view = await updatePaymentPlan(TENANT, PLAN, { status: 'CANCELED' }, { userId: 'u1' });
    expect(view.status).toBe('CANCELED');
    expect(mockTx.rentalPaymentPlan.update.mock.calls[0][0].where).toEqual({ id: PLAN, tenantId: TENANT });
    expect(mockTx.legalCaseJournalEntry.create.mock.calls[0][0].data.kind).toBe('PLAN_CANCELED');
  });

  it('refuse d’annuler un plan non ACTIVE : 409', async () => {
    mockTx.rentalPaymentPlan.findFirst.mockResolvedValue(planRow({ status: 'BROKEN' }));
    const error = await updatePaymentPlan(TENANT, PLAN, { status: 'CANCELED' }, { userId: 'u1' }).catch(e => e);
    expect(error.statusCode).toBe(409);
    expect(mockTx.rentalPaymentPlan.update).not.toHaveBeenCalled();
  });

  it('plan d’une autre agence : 404', async () => {
    mockTx.rentalPaymentPlan.findFirst.mockResolvedValue(null);
    await expect(updatePaymentPlan(TENANT, PLAN, { notes: 'x' }, { userId: 'u1' })).rejects.toBeInstanceOf(
      NotFoundError
    );
  });
});

describe('trackPaymentPlans', () => {
  const line = (sequence: number, due: string, amount: string, paid = '0.00', status = 'PENDING') => ({
    id: `line-${sequence}`,
    sequence,
    dueDate: d(due),
    amount,
    paidAmount: paid,
    status
  });
  const plan = (lines: ReturnType<typeof line>[], extra: Record<string, unknown> = {}) => ({
    id: PLAN,
    leaseId: LEASE,
    legalCaseId: CASE,
    startDate: d('2026-01-01'),
    graceDays: 5,
    createdByUserId: 'manager-1',
    lease: { lease_number: 'B-001', created_by_user_id: 'manager-0' },
    lines,
    ...extra
  });
  const received = (amount: string | null) =>
    mockPrisma.rentalPayment.aggregate.mockResolvedValue({ _sum: { amount } });
  const lineUpdates = () =>
    Object.fromEntries(mockTx.rentalPaymentPlanLine.updateMany.mock.calls.map((c: any) => [c[0].where.id, c[0].data]));

  beforeEach(() => {
    mockTx.rentalPaymentPlanLine.updateMany.mockResolvedValue({ count: 1 });
    mockTx.rentalPaymentPlan.updateMany.mockResolvedValue({ count: 1 });
    mockHasPermission.mockResolvedValue(true);
    mockPrisma.role.findUnique.mockResolvedValue({ id: 'role-admin' });
    mockPrisma.userRole.findMany.mockResolvedValue([{ userId: 'admin-1' }, { userId: 'admin-2' }]);
    // Créateur (where.id = chaîne) : actif et membre ; administrateurs (where.id.in) : admin-1 et admin-2.
    mockPrisma.user.findMany.mockImplementation(async ({ where }: { where: { id: string | { in: string[] } } }) =>
      typeof where.id === 'string' ? [{ id: where.id }] : [{ id: 'admin-1' }, { id: 'admin-2' }]
    );
  });

  it('impute les paiements dans l’ordre : PAID, PARTIAL (avant échéance), PENDING', async () => {
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([
      plan([line(1, '2026-02-01', '50000'), line(2, '2026-03-01', '50000'), line(3, '2026-04-01', '50000')])
    ]);
    received('70000.00');
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-10') });
    expect(result.count).toBe(1);
    const updates = lineUpdates();
    expect(updates['line-1']).toEqual({ paidAmount: '50000.00', status: 'PAID' });
    expect(updates['line-2']).toEqual({ paidAmount: '20000.00', status: 'PARTIAL' });
    expect(updates['line-3']).toBeUndefined();
    expect(mockTx.rentalPaymentPlan.updateMany).not.toHaveBeenCalled();
    expect(mockNotify).not.toHaveBeenCalled();
    const where = mockPrisma.rentalPayment.aggregate.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenant_id: TENANT, lease_id: LEASE, status: 'SUCCESS' });
  });

  it('ne passe pas en retard pendant la tolérance (le dernier jour inclus)', async () => {
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([plan([line(1, '2026-02-01', '50000')])]);
    received(null);
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-06') });
    expect(result.count).toBe(0);
    expect(mockTx.rentalPaymentPlan.updateMany).not.toHaveBeenCalled();
  });

  it('rupture : ligne en retard au-delà de la tolérance, journal et notification une seule fois', async () => {
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([
      plan([line(1, '2026-02-01', '50000'), line(2, '2026-03-01', '50000')])
    ]);
    received('10000');
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-07') });
    expect(result.count).toBe(1);
    expect(lineUpdates()['line-1']).toEqual({ paidAmount: '10000.00', status: 'LATE' });
    const move = mockTx.rentalPaymentPlan.updateMany.mock.calls[0][0];
    expect(move.where).toEqual({ id: PLAN, tenantId: TENANT, status: 'ACTIVE' });
    expect(move.data.status).toBe('BROKEN');
    expect(move.data.brokenAt).toBeInstanceOf(Date);
    expect(mockTx.legalCaseJournalEntry.create.mock.calls[0][0].data.kind).toBe('PLAN_BROKEN');
    // Audit : un événement système (sans utilisateur) écrit par le client de la transaction de la mise à jour.
    expect(mockTx.auditLog.create).toHaveBeenCalledTimes(1);
    const audit = mockTx.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({
      actionKey: 'PAYMENT_PLAN_DEFAULTED',
      tenantId: TENANT,
      actorUserId: null,
      actorType: 'SYSTEM',
      entityType: 'RENTAL_PAYMENT_PLAN',
      entityId: PLAN
    });
    expect(audit.payload).toEqual({
      planId: PLAN,
      leaseId: LEASE,
      legalCaseId: CASE,
      status: 'BROKEN',
      brokenAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      linesCount: 2,
      lateLinesCount: 1
    });
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0]).toMatchObject({
      tenantId: TENANT,
      key: 'LEGAL_PAYMENT_PLAN_BROKEN',
      recipients: [{ userId: 'manager-1' }],
      channels: ['IN_APP']
    });

    // Un second passage ne relit plus le plan (BROKEN) ; et si une autre instance a déjà basculé, rien ne repart.
    mockNotify.mockClear();
    mockTx.legalCaseJournalEntry.create.mockClear();
    mockTx.rentalPaymentPlan.updateMany.mockResolvedValue({ count: 0 });
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([
      plan([line(1, '2026-02-01', '50000', '10000.00', 'LATE'), line(2, '2026-03-01', '50000')])
    ]);
    const again = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-08') });
    expect(again.count).toBe(0);
    // Un autre passage a déjà basculé le plan : aucun second événement d'audit.
    expect(mockTx.auditLog.create).toHaveBeenCalledTimes(1);
    expect(mockNotify).not.toHaveBeenCalled();
    expect(mockTx.legalCaseJournalEntry.create).not.toHaveBeenCalled();
    expect(mockPrisma.rentalPaymentPlan.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      status: 'ACTIVE'
    });
  });

  const brokenPlan = () =>
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([plan([line(1, '2026-02-01', '50000')])]);

  it('rupture : un créateur sans droit contentieux est remplacé par les administrateurs qui l’ont', async () => {
    brokenPlan();
    received('0');
    mockHasPermission.mockImplementation(async (userId: string) => userId === 'admin-2');
    await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-07') });
    expect(mockHasPermission).toHaveBeenCalledWith('manager-1', 'RENTAL_LITIGATION_VIEW', TENANT);
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify.mock.calls[0][0].recipients).toEqual([{ userId: 'admin-2' }]);
  });

  it('rupture : personne n’a le droit, aucune notification mais le plan est bien rompu et journalisé', async () => {
    brokenPlan();
    received('0');
    mockHasPermission.mockResolvedValue(false);
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-07') });
    expect(result.count).toBe(1);
    expect(mockTx.rentalPaymentPlan.updateMany.mock.calls[0][0].data.status).toBe('BROKEN');
    expect(mockTx.legalCaseJournalEntry.create.mock.calls[0][0].data.kind).toBe('PLAN_BROKEN');
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('toutes les lignes soldées : COMPLETED et journal PLAN_COMPLETED, sans notification', async () => {
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([
      plan([line(1, '2026-02-01', '50000'), line(2, '2026-03-01', '50000')])
    ]);
    received('100000');
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-03-02') });
    expect(result.count).toBe(1);
    expect(mockTx.rentalPaymentPlan.updateMany.mock.calls[0][0].data).toEqual({ status: 'COMPLETED' });
    expect(mockTx.legalCaseJournalEntry.create.mock.calls[0][0].data.kind).toBe('PLAN_COMPLETED');
    expect(mockTx.auditLog.create).toHaveBeenCalledTimes(1);
    const audit = mockTx.auditLog.create.mock.calls[0][0].data;
    expect(audit).toMatchObject({ actionKey: 'PAYMENT_PLAN_COMPLETED', actorUserId: null, actorType: 'SYSTEM' });
    expect(audit.payload).toEqual({
      planId: PLAN,
      leaseId: LEASE,
      legalCaseId: CASE,
      status: 'COMPLETED',
      linesCount: 2,
      lateLinesCount: 0
    });
    expect(mockNotify).not.toHaveBeenCalled();
  });

  it('idempotent : un état déjà à jour ne produit aucune écriture', async () => {
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([
      plan([line(1, '2026-02-01', '50000', '50000.00', 'PAID'), line(2, '2026-03-01', '50000', '20000.00', 'PARTIAL')])
    ]);
    received('70000');
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-03-02') });
    expect(result.count).toBe(0);
    expect(mockTx.rentalPaymentPlanLine.updateMany).not.toHaveBeenCalled();
  });

  it('un plan en échec n’empêche pas les suivants', async () => {
    mockPrisma.rentalPaymentPlan.findMany.mockResolvedValue([
      plan([line(1, '2026-02-01', '50000')], { id: 'plan-bad' }),
      plan([line(1, '2026-02-01', '50000')], { id: 'plan-ok' })
    ]);
    mockPrisma.rentalPayment.aggregate
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ _sum: { amount: '50000' } });
    const result = await trackPaymentPlans({ tenantId: TENANT, today: d('2026-02-02') });
    expect(result.count).toBe(1);
  });
});
