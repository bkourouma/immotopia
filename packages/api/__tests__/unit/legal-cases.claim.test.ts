/**
 * Spec 053, lot 3 : créance courante (`claim.ts`), référence de dossier
 * (`case-reference.ts`) et rappels d'échéances (`legal-reminders.ts`), à
 * dépendances simulées.
 */
const prismaMock = {
  legalCase: { findMany: jest.fn() },
  legalCaseHearing: { updateMany: jest.fn() },
  user: { findMany: jest.fn() },
  role: { findUnique: jest.fn() },
  userRole: { findMany: jest.fn() },
  tenant: { findUnique: jest.fn() }
};
const notify = jest.fn();
const markNotified = jest.fn();
const alreadyMarkedEntityIds = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
const hasPermission = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...a: unknown[]) => hasPermission(...a)
}));
jest.mock('../../src/config/env', () => ({ env: { FRONTEND_URL: 'https://app.example.test' } }));
jest.mock('../../src/services/email-service', () => ({ emailService: { sendEmail: jest.fn() } }));
jest.mock('../../src/services/email-notification-config-service', () => ({
  getEmailNotificationConfig: jest.fn().mockResolvedValue({ enabled: false })
}));
jest.mock('../../src/lib/patrimoine/notification-channels', () => ({
  escapeHtml: (v: string) => v,
  applyTemplate: (tpl: string) => tpl
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), debug: jest.fn(), error: jest.fn() }
}));
jest.mock('../../src/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));
jest.mock('../../src/lib/notification-markers', () => ({
  MARKER_KIND: { legalDeadline: 'LEGAL_CASE_DEADLINE_REMINDER_SENT' },
  markNotified: (...a: unknown[]) => markNotified(...a),
  alreadyMarkedEntityIds: (...a: unknown[]) => alreadyMarkedEntityIds(...a)
}));

import { centsToMoney, computeLegalClaim, toCents } from '../../src/lib/lease-endings/legal/claim';
import { allocateCaseReference, parseCaseReferenceSequence } from '../../src/lib/lease-endings/legal/case-reference';
import { remindLegalDeadlines } from '../../src/lib/lease-endings/legal/legal-reminders';

const TENANT = 'tenant-1';
const LEASE = 'lease-1';

function inst(p: Partial<Record<string, unknown>> = {}) {
  return {
    kind: 'RENT',
    amount_rent: '100000',
    amount_service: '0',
    amount_other_fees: '0',
    penalty_amount: '0',
    amount_paid: '0',
    ...p
  };
}

function claimClient(installments: unknown[], costs: unknown[] = []) {
  return {
    rentalInstallment: { findMany: jest.fn().mockResolvedValue(installments) },
    legalCaseCost: { findMany: jest.fn().mockResolvedValue(costs) }
  };
}

describe('claim : montants', () => {
  it('centimes entiers et chaînes à 2 décimales', () => {
    expect(toCents('150000.10')).toBe(15000010);
    expect(toCents(null)).toBe(0);
    expect(centsToMoney(15000000)).toBe('150000.00');
    expect(centsToMoney(5)).toBe('0.05');
    expect(toCents('0.1') + toCents('0.2')).toBe(30);
  });
});

describe('claim : computeLegalClaim', () => {
  it('filtre par agence ET bail, non annulées, un seul accès échéances', async () => {
    const client = claimClient([]);
    await computeLegalClaim(client as any, TENANT, LEASE, { asOf: new Date('2026-12-14T10:30:00.000Z') });
    expect(client.rentalInstallment.findMany).toHaveBeenCalledTimes(1);
    expect(client.rentalInstallment.findMany.mock.calls[0][0].where).toEqual({
      tenant_id: TENANT,
      lease_id: LEASE,
      status: { not: 'CANCELED' },
      due_date: { lte: new Date('2026-12-14T23:59:59.999Z') }
    });
    expect(client.rentalInstallment.findMany.mock.calls[0][0].select).toBeDefined();
    expect(client.legalCaseCost.findMany).not.toHaveBeenCalled();
  });

  it('échéance future ignorée (bornée en base), indemnité future comprise ; échéance du jour comptée', async () => {
    // Le filtre est en base : on vérifie la borne, puis le calcul sur ce que la base renvoie.
    const asOf = new Date('2026-12-14T00:00:00.000Z');
    const client = claimClient([inst({ due_date: new Date('2026-12-14T00:00:00.000Z') })]);
    const res = await computeLegalClaim(client as any, TENANT, LEASE, { asOf });
    const dueFilter = client.rentalInstallment.findMany.mock.calls[0][0].where.due_date;
    // Jour courant inclus : une échéance du 14 à minuit ou en fin de journée passe.
    expect(new Date('2026-12-14T00:00:00.000Z') <= dueFilter.lte).toBe(true);
    expect(new Date('2026-12-14T23:59:59.000Z') <= dueFilter.lte).toBe(true);
    // Lendemain (échéance future, loyer ou indemnité d'occupation) : exclue.
    expect(new Date('2026-12-15T00:00:00.000Z') <= dueFilter.lte).toBe(false);
    expect(res.total).toBe('100000.00');
  });

  it('sans asOf, la borne est la fin du jour courant UTC', async () => {
    const client = claimClient([]);
    await computeLegalClaim(client as any, TENANT, LEASE);
    const lte: Date = client.rentalInstallment.findMany.mock.calls[0][0].where.due_date.lte;
    expect(lte.getUTCHours()).toBe(23);
    expect(lte.getTime()).toBeGreaterThanOrEqual(Date.now() - 1);
    expect(lte.getTime() - Date.now()).toBeLessThan(24 * 3600 * 1000);
  });

  it('aucune échéance : tout à zéro', async () => {
    const res = await computeLegalClaim(claimClient([]) as any, TENANT, LEASE);
    expect(res).toEqual({
      rent: '0.00',
      charges: '0.00',
      penalties: '0.00',
      occupancyIndemnities: '0.00',
      costs: '0.00',
      total: '0.00'
    });
  });

  it('ventile loyer, charges (service + autres frais) et pénalités', async () => {
    const client = claimClient([
      inst({ amount_rent: '100000', amount_service: '10000', amount_other_fees: '5000.50', penalty_amount: '2000' })
    ]);
    const res = await computeLegalClaim(client as any, TENANT, LEASE);
    expect(res).toMatchObject({ rent: '100000.00', charges: '15000.50', penalties: '2000.00', total: '117000.50' });
  });

  it("un règlement s'impute d'abord sur le loyer, puis charges, puis pénalités", async () => {
    const full = { amount_rent: '100000', amount_service: '10000', penalty_amount: '2000' };
    let res = await computeLegalClaim(claimClient([inst({ ...full, amount_paid: '105000' })]) as any, TENANT, LEASE);
    expect(res).toMatchObject({ rent: '0.00', charges: '5000.00', penalties: '2000.00', total: '7000.00' });
    res = await computeLegalClaim(claimClient([inst({ ...full, amount_paid: '111000' })]) as any, TENANT, LEASE);
    expect(res).toMatchObject({ rent: '0.00', charges: '0.00', penalties: '1000.00', total: '1000.00' });
  });

  it('échéance soldée ou trop payée : ignorée (pas de reste négatif)', async () => {
    const res = await computeLegalClaim(
      claimClient([inst({ amount_paid: '100000' }), inst({ amount_paid: '120000' }), inst()]) as any,
      TENANT,
      LEASE
    );
    expect(res.total).toBe('100000.00');
    expect(res.rent).toBe('100000.00');
  });

  it("indemnités d'occupation : tout le reste dans occupancyIndemnities", async () => {
    const res = await computeLegalClaim(
      claimClient([
        inst(),
        inst({ kind: 'OCCUPANCY_INDEMNITY', amount_rent: '80000', amount_service: '5000', amount_paid: '30000' })
      ]) as any,
      TENANT,
      LEASE
    );
    expect(res).toMatchObject({
      rent: '100000.00',
      charges: '0.00',
      occupancyIndemnities: '55000.00',
      total: '155000.00'
    });
  });

  it('frais à récupérer du dossier, moins le récupéré, jamais négatif', async () => {
    const client = claimClient(
      [inst()],
      [
        { amount: '20000', recoveredAmount: '5000' },
        { amount: '10000', recoveredAmount: '12000' },
        { amount: '1000.25', recoveredAmount: '0' }
      ]
    );
    const res = await computeLegalClaim(client as any, TENANT, LEASE, { legalCaseId: 'case-1' });
    expect(client.legalCaseCost.findMany).toHaveBeenCalledTimes(1);
    expect(client.legalCaseCost.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      legalCaseId: 'case-1',
      recoverableFromTenant: true
    });
    expect(res.costs).toBe('16000.25');
    expect(res.total).toBe('116000.25');
  });

  it('pas de dérive de flottants sur de petits montants', async () => {
    const res = await computeLegalClaim(
      claimClient([inst({ amount_rent: '0.10' }), inst({ amount_rent: '0.20' })]) as any,
      TENANT,
      LEASE
    );
    expect(res.total).toBe('0.30');
  });
});

describe('case-reference : allocateCaseReference', () => {
  function txWith(existing: string[]) {
    const order: string[] = [];
    const tx = {
      $executeRaw: jest.fn(async (..._args: unknown[]) => {
        order.push('lock');
        return 1;
      }),
      legalCase: {
        findMany: jest.fn(async (..._args: unknown[]) => {
          order.push('read');
          return existing.map(reference => ({ reference }));
        })
      }
    };
    return { tx, order };
  }
  const NOW = new Date('2026-12-14T10:00:00.000Z');

  it('prend le verrou avant la lecture, puis +1 sur 4 chiffres', async () => {
    const { tx, order } = txWith(['CTX-2026-0001', 'CTX-2026-0007']);
    expect(await allocateCaseReference(tx as any, TENANT, NOW)).toBe('CTX-2026-0008');
    expect(order).toEqual(['lock', 'read']);
    const arg = tx.legalCase.findMany.mock.calls[0][0] as any;
    expect(arg.where).toEqual({ tenantId: TENANT, reference: { startsWith: 'CTX-2026-' } });
  });

  it("clé de verrou propre à l'agence, par gabarit étiqueté", async () => {
    const { tx } = txWith([]);
    await allocateCaseReference(tx as any, TENANT, NOW);
    const call = tx.$executeRaw.mock.calls[0] as unknown[];
    expect(call.slice(1)).toEqual([`legal-case-ref:${TENANT}`]);
    expect((call[0] as string[]).join('?')).toContain('pg_advisory_xact_lock');
  });

  it("première référence de l'année : 0001 ; une autre année est ignorée", async () => {
    expect(await allocateCaseReference(txWith([]).tx as any, TENANT, NOW)).toBe('CTX-2026-0001');
    expect(await allocateCaseReference(txWith(['CTX-2025-0042']).tx as any, TENANT, NOW)).toBe('CTX-2026-0001');
    expect(
      await allocateCaseReference(txWith(['CTX-2026-0003']).tx as any, TENANT, new Date('2027-01-02T00:00:00Z'))
    ).toBe('CTX-2027-0001');
  });

  it("passage 9999 -> 10000 sans troncature, malgré l'ordre texte", async () => {
    expect(await allocateCaseReference(txWith(['CTX-2026-9999', 'CTX-2026-0001']).tx as any, TENANT, NOW)).toBe(
      'CTX-2026-10000'
    );
    expect(await allocateCaseReference(txWith(['CTX-2026-10000', 'CTX-2026-9999']).tx as any, TENANT, NOW)).toBe(
      'CTX-2026-10001'
    );
  });

  it('parseCaseReferenceSequence', () => {
    expect(parseCaseReferenceSequence('CTX-2026-0012', 2026)).toBe(12);
    expect(parseCaseReferenceSequence('CTX-2026-10000', 2026)).toBe(10000);
    expect(parseCaseReferenceSequence('CTX-2025-0012', 2026)).toBeNull();
    expect(parseCaseReferenceSequence('XYZ-2026-0012', 2026)).toBeNull();
  });
});

describe('legal-reminders : remindLegalDeadlines', () => {
  const TODAY = new Date('2026-12-14T00:00:00.000Z');

  function legalCase(over: Record<string, unknown> = {}) {
    return {
      id: 'case-1',
      reference: 'CTX-2026-0001',
      track: 'HABITATION',
      procedureVersion: 'CI-2026-12-14',
      lease: { lease_number: 'B-001', created_by_user_id: 'manager-1', property: { title: 'Villa Cocody' } },
      steps: [],
      hearings: [],
      ...over
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();
    prismaMock.user.findMany.mockResolvedValue([{ id: 'manager-1' }]);
    alreadyMarkedEntityIds.mockResolvedValue(new Set());
    notify.mockResolvedValue({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'SENT' }] });
    prismaMock.legalCaseHearing.updateMany.mockResolvedValue({ count: 1 });
    hasPermission.mockResolvedValue(true);
  });

  it("dossiers OPEN de l'agence seulement ; aucun dossier : 0", async () => {
    prismaMock.legalCase.findMany.mockResolvedValue([]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(prismaMock.legalCase.findMany.mock.calls[0][0].where).toEqual({ tenantId: TENANT, status: 'OPEN' });
  });

  it("une échéance d'étape : une notification, marque posée ; au passage suivant rien", async () => {
    const step = { id: 'step-1', code: 'COMMAND_TO_VACATE', dueDate: new Date('2026-12-16T00:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step] })]);

    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      tenantId: TENANT,
      key: 'LEGAL_CASE_DEADLINE_REMINDER',
      recipients: [{ userId: 'manager-1' }]
    });
    expect(markNotified).toHaveBeenCalledWith(
      TENANT,
      'LEGAL_CASE_DEADLINE_REMINDER_SENT',
      'LegalCaseStep',
      'step-1::2026-12-16',
      expect.any(Object)
    );

    alreadyMarkedEntityIds.mockResolvedValue(new Set(['step-1::2026-12-16']));
    notify.mockClear();
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it('étape dépassée et fin de délai de grâce : rappelées, message propre à la grâce', async () => {
    const overdue = { id: 's-over', code: 'FORMAL_NOTICE', dueDate: new Date('2026-12-01T00:00:00.000Z') };
    const grace = { id: 's-grace', code: 'GRACE_PERIOD', dueDate: new Date('2026-12-17T00:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [overdue, grace] })]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 2 });
    const bodies = notify.mock.calls.map(c => (c[0] as any).body as string);
    expect(bodies[0]).not.toEqual(bodies[1]);
    expect((notify.mock.calls[1][0] as any).metadata.kind).toBe('GRACE_END');
  });

  it('audience à J-3 : rappel puis reminderSentAt posé ; hors fenêtre : rien', async () => {
    const inWindow = { id: 'h-1', scheduledAt: new Date('2026-12-17T09:00:00.000Z') };
    const farAway = { id: 'h-2', scheduledAt: new Date('2026-12-22T09:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ hearings: [inWindow, farAway] })]);

    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(prismaMock.legalCaseHearing.updateMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.legalCaseHearing.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'h-1', tenantId: TENANT, reminderSentAt: null }
    });
    // La marque est posée après l'envoi.
    expect(notify.mock.invocationCallOrder[0]).toBeLessThan(
      prismaMock.legalCaseHearing.updateMany.mock.invocationCallOrder[0]
    );
  });

  it("audience : si l'envoi échoue, reminderSentAt n'est pas posé (rappel retenté au passage suivant)", async () => {
    const hearing = { id: 'h-1', scheduledAt: new Date('2026-12-17T09:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ hearings: [hearing] })]);

    notify.mockResolvedValue({ notifications: [] });
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(prismaMock.legalCaseHearing.updateMany).not.toHaveBeenCalled();

    notify.mockRejectedValue(new Error('smtp down'));
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(prismaMock.legalCaseHearing.updateMany).not.toHaveBeenCalled();
  });

  it('destinataire sans RENTAL_LITIGATION_VIEW exclu ; sans aucun droit : rien envoyé', async () => {
    const step = { id: 'step-1', code: 'FORMAL_NOTICE', dueDate: new Date('2026-12-15T00:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step] })]);
    hasPermission.mockImplementation(async (userId: string) => userId === 'member-2');
    // 1er appel : créateur ; 2e appel : repli sur les membres actifs.
    prismaMock.user.findMany
      .mockResolvedValueOnce([{ id: 'manager-1' }])
      .mockResolvedValueOnce([{ id: 'manager-1' }, { id: 'member-2' }, { id: 'member-3' }]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
    expect(hasPermission).toHaveBeenCalledWith('manager-1', 'RENTAL_LITIGATION_VIEW', TENANT);
    expect((notify.mock.calls[0][0] as any).recipients).toEqual([{ userId: 'member-2' }]);

    notify.mockClear();
    markNotified.mockClear();
    hasPermission.mockResolvedValue(false);
    prismaMock.user.findMany.mockReset();
    prismaMock.user.findMany.mockResolvedValue([{ id: 'manager-1' }]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(markNotified).not.toHaveBeenCalled();
  });

  it('gestionnaire avec le droit : seul destinataire, pas de repli sur les autres membres', async () => {
    const step = { id: 'step-1', code: 'FORMAL_NOTICE', dueDate: new Date('2026-12-15T00:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step] })]);
    await remindLegalDeadlines({ tenantId: TENANT, today: TODAY });
    expect((notify.mock.calls[0][0] as any).recipients).toEqual([{ userId: 'manager-1' }]);
    expect(prismaMock.user.findMany).toHaveBeenCalledTimes(1);
  });

  it('sans gestionnaire : repli sur les administrateurs ; sans personne : aucun rappel, aucune marque', async () => {
    const step = { id: 'step-1', code: 'FORMAL_NOTICE', dueDate: new Date('2026-12-15T00:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step] })]);
    prismaMock.user.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'admin-1' }]);
    prismaMock.role.findUnique.mockResolvedValue({ id: 'role-admin' });
    prismaMock.userRole.findMany.mockResolvedValue([{ userId: 'admin-1' }]);
    await remindLegalDeadlines({ tenantId: TENANT, today: TODAY });
    expect((notify.mock.calls[0][0] as any).recipients).toEqual([{ userId: 'admin-1' }]);

    notify.mockClear();
    markNotified.mockClear();
    prismaMock.user.findMany.mockReset();
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.userRole.findMany.mockResolvedValue([]);
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 0 });
    expect(notify).not.toHaveBeenCalled();
    expect(markNotified).not.toHaveBeenCalled();
  });

  it("aucune donnée d'intervenant dans la notification", async () => {
    const step = { id: 'step-1', code: 'FORMAL_NOTICE', dueDate: new Date('2026-12-15T00:00:00.000Z') };
    prismaMock.legalCase.findMany.mockResolvedValue([legalCase({ steps: [step] })]);
    await remindLegalDeadlines({ tenantId: TENANT, today: TODAY });
    const select = prismaMock.legalCase.findMany.mock.calls[0][0].select;
    expect(select.bailiff).toBeUndefined();
    expect(select.lawyer).toBeUndefined();
    expect(JSON.stringify(notify.mock.calls[0][0])).not.toMatch(/phone|email|bailiff|lawyer/i);
  });

  it("tolérante : l'erreur d'un dossier n'arrête pas les autres", async () => {
    const dueDate = new Date('2026-12-15T00:00:00.000Z');
    prismaMock.legalCase.findMany.mockResolvedValue([
      legalCase({ id: 'bad', steps: [{ id: 'step-1', code: 'X', dueDate }] }),
      legalCase({ id: 'good', steps: [{ id: 'step-2', code: 'FORMAL_NOTICE', dueDate }] })
    ]);
    alreadyMarkedEntityIds.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(new Set());
    expect(await remindLegalDeadlines({ tenantId: TENANT, today: TODAY })).toEqual({ count: 1 });
  });
});
