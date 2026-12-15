const mockPrisma: any = {
  rentalLease: {
    count: jest.fn(),
    findMany: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn()
  },
  leaseEvent: { findMany: jest.fn() },
  leaseNotice: { findMany: jest.fn() },
  leaseExit: { findMany: jest.fn() },
  legalCase: { findMany: jest.fn() },
  rentalInstallment: { findMany: jest.fn() },
  rentalLeaseEndingSettings: { findFirst: jest.fn(), upsert: jest.fn() },
  $transaction: jest.fn()
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
const mockRecordAudit = jest.fn();
jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: jest.fn(),
  recordAuditEvent: (...args: unknown[]) => mockRecordAudit(...args)
}));

import {
  bulkUpdateEndingTerms,
  getLeaseEndingCounters,
  listLeaseEndings,
  resolvePeriod,
  updateLeaseEndingSettings,
  updateLeaseEndingTerms
} from '../../src/services/lease-endings-service';
import { cloneDefaultSettings } from '../../src/lib/lease-endings/settings';
import { listLeaseEndingsQuerySchema } from '../../src/lib/lease-endings/lease-endings-schemas';
import { AppError, BadRequestError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-a';
const TODAY = new Date('2026-12-14T10:00:00.000Z');
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function lease(n: number, over: Record<string, unknown> = {}) {
  return {
    id: UUID(n),
    lease_number: `BAIL-${String(n).padStart(4, '0')}`,
    status: 'ACTIVE',
    lease_type: 'HABITATION',
    renewal_mode: 'TACIT',
    start_date: day('2025-01-01'),
    end_date: day('2027-01-28'),
    duration_months: 24,
    renewal_term_months: null,
    landlord_notice_months: null,
    tenant_notice_months: null,
    termination_clause: false,
    operation_start_date: null,
    currency: 'FCFA',
    closed_at: null,
    archived_at: null,
    keys_returned_at: null,
    owner_instruction: null,
    owner_instruction_end_date: null,
    owner_instruction_at: null,
    owner_instruction_note: null,
    auto_renewal_blocked_reason: null,
    property: { id: `p${n}`, title: `Bien ${n}`, internalReference: null, address: null },
    primaryRenter: { id: `c${n}`, user: { fullName: `Locataire ${n}` } },
    ownerClient: { id: 'o1', user: { fullName: 'Proprio' } },
    managementTerms: { agentUserId: 'u1', agent: { id: 'u1', fullName: 'Gestionnaire' } },
    ...over
  };
}

function setup(
  leases: any[],
  extra: { events?: any[]; notices?: any[]; exits?: any[]; cases?: any[]; inst?: any[] } = {}
) {
  mockPrisma.rentalLease.count.mockResolvedValue(leases.length);
  mockPrisma.rentalLease.findMany.mockResolvedValue(leases);
  mockPrisma.leaseEvent.findMany.mockResolvedValue(extra.events ?? []);
  mockPrisma.leaseNotice.findMany.mockResolvedValue(extra.notices ?? []);
  mockPrisma.leaseExit.findMany.mockResolvedValue(extra.exits ?? []);
  mockPrisma.legalCase.findMany.mockResolvedValue(extra.cases ?? []);
  mockPrisma.rentalInstallment.findMany.mockResolvedValue(extra.inst ?? []);
  mockPrisma.rentalLeaseEndingSettings.findFirst.mockResolvedValue(null);
}

const parse = (q: Record<string, string> = {}) => listLeaseEndingsQuerySchema.parse(q);
const PAGE = { page: 1, limit: 50 };

beforeEach(() => {
  jest.clearAllMocks();
});

describe('GET lease-endings : période et périmètre', () => {
  it('critère 1 : un bail finissant dans 45 jours apparaît sur 60d', async () => {
    setup([lease(1, { end_date: day('2027-01-28'), lease_type: 'HABITATION' })], {
      events: [{ leaseId: UUID(1), type: 'RENEWAL', effectiveDate: day('2026-01-01'), newEndDate: null }]
    });
    const r = await listLeaseEndings(TENANT, parse({ period: '60d' }), PAGE, { today: TODAY });
    expect(r.data).toHaveLength(1);
    const row = r.data[0];
    expect(row.daysRemaining).toBe(45);
    expect(row.renewalsCount).toBe(1);
    expect(row.noticeDeadline).toBe('2026-10-28'); // 3 mois avant le terme
    expect(row.situation).toBe('TACIT_RENEWAL_PLANNED');
    expect(r.period).toEqual({ from: '2026-12-14', to: '2027-02-12' });
    expect(r.pagination).toEqual({ page: 1, limit: 50, total: 1, totalPages: 1 });
  });

  it('hors période : un terme lointain est exclu, mais un échu et un maintien dans les lieux restent', async () => {
    setup([
      lease(1, { end_date: day('2027-09-01') }),
      lease(2, { end_date: day('2026-11-30'), renewal_mode: 'EXPRESS_AGREEMENT' }),
      lease(3, { status: 'ENDED', end_date: day('2026-10-31'), keys_returned_at: null }),
      lease(4, { status: 'ENDED', end_date: day('2026-10-31'), keys_returned_at: day('2026-11-02') })
    ]);
    const r = await listLeaseEndings(TENANT, parse({ period: '30d' }), PAGE, { today: TODAY });
    expect(r.data.map(x => x.lease.id)).toEqual([UUID(3), UUID(2)]);
    const bySituation = Object.fromEntries(r.data.map(x => [x.lease.id, x.situation]));
    expect(bySituation[UUID(2)]).toBe('OVERDUE');
    expect(bySituation[UUID(3)]).toBe('HOLDING_OVER');
  });

  it('critère 4 : un bail EXPRESS_AGREEMENT échu est en tête, REGULARIZE, sans aucune écriture', async () => {
    setup([
      lease(1, { end_date: day('2026-12-20') }),
      lease(2, { end_date: day('2026-06-30'), renewal_mode: 'EXPRESS_AGREEMENT' })
    ]);
    const r = await listLeaseEndings(TENANT, parse({ period: '30d' }), PAGE, { today: TODAY });
    expect(r.data[0].lease.id).toBe(UUID(2));
    expect(r.data[0].situation).toBe('OVERDUE');
    expect(r.data[0].expectedAction).toEqual({ code: 'REGULARIZE', deadline: '2026-06-30', overdue: true });
    expect(r.data[0].daysRemaining).toBeLessThan(0);
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
    expect(mockPrisma.rentalLease.updateMany).not.toHaveBeenCalled();
  });

  it('isolation : tenant_id et archived_at sont posés à la racine de chaque requête', async () => {
    setup([lease(1)]);
    await listLeaseEndings(TENANT, parse({ search: 'abc', ownerClientId: 'o1' }), PAGE, { today: TODAY });
    const where = mockPrisma.rentalLease.findMany.mock.calls[0][0].where;
    expect(where.tenant_id).toBe(TENANT);
    expect(where.archived_at).toBeNull();
    expect(mockPrisma.rentalLease.count.mock.calls[0][0].where.tenant_id).toBe(TENANT);
    expect(mockPrisma.leaseEvent.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(mockPrisma.leaseNotice.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(mockPrisma.leaseExit.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(mockPrisma.legalCase.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(mockPrisma.rentalInstallment.findMany.mock.calls[0][0].where.tenant_id).toBe(TENANT);
    expect(where.AND[0].owner_client_id).toBe('o1');
  });

  it('plafond de 5 000 candidats : 400', async () => {
    mockPrisma.rentalLease.count.mockResolvedValue(5001);
    const err = await listLeaseEndings(TENANT, parse(), PAGE, { today: TODAY }).catch(e => e);
    expect(err).toBeInstanceOf(BadRequestError);
    expect(err.message).toBe('Réduisez la période ou ajoutez un filtre.');
    expect(mockPrisma.rentalLease.findMany).not.toHaveBeenCalled();
  });

  it('solde dû : échéances non soldées en Money 2 décimales', async () => {
    setup([lease(1)], {
      inst: [
        {
          lease_id: UUID(1),
          amount_rent: '100000',
          amount_service: '5000.5',
          amount_other_fees: 0,
          penalty_amount: 0,
          amount_paid: '20000'
        },
        {
          lease_id: UUID(1),
          amount_rent: '100000',
          amount_service: 0,
          amount_other_fees: 0,
          penalty_amount: 1000,
          amount_paid: '150000'
        }
      ]
    });
    const r = await listLeaseEndings(TENANT, parse(), PAGE, { today: TODAY });
    expect(r.data[0].balanceDue).toBe('85000.50');
  });
});

describe('GET lease-endings : période custom', () => {
  it.each([
    [{ period: 'custom' }, 'obligatoires'],
    [{ period: 'custom', from: '2026-12-10' }, 'obligatoires'],
    [{ period: 'custom', from: '2026-12-10', to: '2026-12-01' }, 'postérieure'],
    [{ period: 'custom', from: '2026-01-01', to: '2029-01-02' }, 'trois ans']
  ])('%j => 400', async (q, fragment) => {
    setup([]);
    const err = await listLeaseEndings(TENANT, parse(q as any), PAGE, { today: TODAY }).catch(e => e);
    expect(err).toBeInstanceOf(BadRequestError);
    expect(err.message).toContain(fragment);
  });

  it('custom valide (3 ans pile) et trimestres / année', () => {
    expect(resolvePeriod({ period: 'custom', from: '2026-01-01', to: '2029-01-01' }, TODAY).to).toEqual(
      day('2029-01-01')
    );
    expect(resolvePeriod({ period: 'current_quarter' }, TODAY)).toEqual({
      from: day('2026-10-01'),
      to: day('2026-12-31')
    });
    expect(resolvePeriod({ period: 'next_quarter' }, TODAY)).toEqual({
      from: day('2027-01-01'),
      to: day('2027-03-31')
    });
    expect(resolvePeriod({ period: 'current_year' }, TODAY)).toEqual({
      from: day('2026-01-01'),
      to: day('2026-12-31')
    });
  });

  it('paramètre inconnu, identifiant mal formé : refus du schéma', () => {
    expect(() => parse({ foo: '1' })).toThrow();
    expect(() => parse({ managerUserId: 'pas-un-guid' })).toThrow();
    expect(() => parse({ period: '7d' })).toThrow();
  });
});

describe('GET lease-endings : filtres, compteurs, tri, pagination', () => {
  const fixture = () => [
    lease(1, { renewal_mode: 'EXPRESS_AGREEMENT', end_date: day('2026-12-30') }),
    lease(2, { renewal_mode: 'NON_RENEWABLE', end_date: day('2027-01-10') }),
    lease(3, { renewal_mode: 'TACIT', end_date: day('2027-01-20') }),
    lease(4, { renewal_mode: null, end_date: day('2027-02-01') }),
    lease(5, { renewal_mode: 'EXPRESS_AGREEMENT', end_date: day('2026-05-01') })
  ];

  it('critère 2 : filtre renewalMode ne ramène que ces baux ; les pages reconstituent la liste', async () => {
    setup(fixture());
    const q = parse({ period: '90d', renewalMode: 'EXPRESS_AGREEMENT,NON_RENEWABLE', limit: '2' });
    const all = await listLeaseEndings(TENANT, q, { page: 1, limit: 1000 }, { today: TODAY });
    expect(all.data.map(r => r.renewalMode).every(m => m === 'EXPRESS_AGREEMENT' || m === 'NON_RENEWABLE')).toBe(true);
    expect(all.data).toHaveLength(3);

    const ids: string[] = [];
    for (let page = 1; page <= 2; page++) {
      const p = await listLeaseEndings(TENANT, q, { page, limit: 2 }, { today: TODAY });
      expect(p.pagination.total).toBe(3);
      expect(p.pagination.totalPages).toBe(2);
      ids.push(...p.data.map(r => r.lease.id));
    }
    expect(ids).toEqual(all.data.map(r => r.lease.id));
  });

  it('UNSET ne ramène que les baux « à préciser »', async () => {
    setup(fixture());
    const r = await listLeaseEndings(TENANT, parse({ renewalMode: 'UNSET' }), PAGE, { today: TODAY });
    expect(r.data.map(x => x.lease.id)).toEqual([UUID(4)]);
  });

  it('les compteurs sont calculés avant les filtres counter / situation / renewalMode / leaseType', async () => {
    setup(fixture(), { exits: [{ id: 'x1', leaseId: UUID(3) }], cases: [{ id: 'c1', leaseId: UUID(2) }] });
    const unfiltered = await listLeaseEndings(TENANT, parse(), PAGE, { today: TODAY });
    const filtered = await listLeaseEndings(
      TENANT,
      parse({ renewalMode: 'TACIT', leaseType: 'HABITATION', situation: 'IN_LITIGATION', counter: 'overdue' }),
      PAGE,
      { today: TODAY }
    );
    expect(filtered.counters).toEqual(unfiltered.counters);
    expect(unfiltered.counters).toMatchObject({ overdue: 1, exitsInProgress: 1, inLitigation: 1 });
    const viaCounters = await getLeaseEndingCounters(
      TENANT,
      { period: undefined, from: undefined, to: undefined },
      { today: TODAY }
    );
    expect(viaCounters.counters).toEqual(unfiltered.counters);
    expect(viaCounters.period).toEqual({ from: '2026-12-14', to: '2027-03-14' });
  });

  it('le filtre counter ramène autant de lignes que le compteur', async () => {
    setup(fixture());
    const r = await listLeaseEndings(TENANT, parse({ counter: 'actionRequired' }), PAGE, { today: TODAY });
    expect(r.pagination.total).toBe(r.counters.actionRequired);
    expect(r.counters.actionRequired).toBeGreaterThan(0);
  });

  it('tri par défaut : échus d’abord ; tri desc ; valeurs nulles en dernier', async () => {
    setup(fixture());
    const def = await listLeaseEndings(TENANT, parse(), PAGE, { today: TODAY });
    expect(def.data[0].lease.id).toBe(UUID(5));
    const desc = await listLeaseEndings(TENANT, parse({ sort: 'endDate', order: 'desc' }), PAGE, { today: TODAY });
    expect(desc.data.map(r => r.endDate)).toEqual([...desc.data.map(r => r.endDate)].sort().reverse());
    const mode = await listLeaseEndings(TENANT, parse({ sort: 'renewalMode' }), PAGE, { today: TODAY });
    expect(mode.data[mode.data.length - 1].renewalMode).toBeNull();
  });
});

describe('PATCH ending-terms', () => {
  function setupPatch(closedAt: Date | null) {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
    mockPrisma.rentalLease.findFirst.mockImplementation(async (args: any) =>
      args.select.closed_at
        ? { closed_at: closedAt }
        : { lease_type: 'HABITATION', landlord_notice_months: 3, end_date: day('2027-01-28') }
    );
    mockPrisma.rentalLease.update.mockResolvedValue({});
    setup([lease(1, { landlord_notice_months: 1 })]);
  }

  it('délai sous le minimum légal : accepté et signalé (H5)', async () => {
    setupPatch(null);
    const r = await updateLeaseEndingTerms(TENANT, UUID(1), { landlordNoticeMonths: 1 }, 'u1', { today: TODAY });
    expect(mockPrisma.rentalLease.update).toHaveBeenCalledWith({
      where: { id: UUID(1), tenant_id: TENANT },
      data: { landlord_notice_months: 1 }
    });
    expect(r.warnings).toEqual([
      {
        code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
        legalRef: 'CCH art. 440',
        params: { leaseType: 'HABITATION', party: 'landlord', months: 1, minimumMonths: 3 }
      }
    ]);
    expect(r.referenceVersion).toBe('2026-12-14');
  });

  it('journalise sous la clé dédiée, dans la transaction, sans texte libre', async () => {
    setupPatch(null);
    await updateLeaseEndingTerms(
      TENANT,
      UUID(1),
      {
        renewalMode: 'TACIT',
        renewalTermMonths: 12,
        ownerInstruction: { value: 'REPOSSESS', note: 'vente à Mme Dupont' }
      },
      'u1',
      { today: TODAY }
    );
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    const [client, entry] = mockRecordAudit.mock.calls[0];
    expect(client).toBe(mockPrisma);
    expect(entry).toMatchObject({
      actorUserId: 'u1',
      tenantId: TENANT,
      actionKey: 'RENTAL_LEASE_ENDING_TERMS_UPDATED',
      entityType: 'RENTAL_LEASE',
      entityId: UUID(1),
      payload: {
        fields: ['renewalMode', 'renewalTermMonths', 'ownerInstruction'],
        renewalMode: 'TACIT',
        renewalTermMonths: 12,
        ownerInstruction: 'REPOSSESS'
      }
    });
    expect(JSON.stringify(entry)).not.toContain('Dupont');
    expect(entry.changes).not.toHaveProperty('owner_instruction_note');
  });

  it("l'instruction du propriétaire est rattachée au terme du bail ; durationMonths ne touche pas end_date", async () => {
    setupPatch(null);
    await updateLeaseEndingTerms(
      TENANT,
      UUID(1),
      { durationMonths: 12, ownerInstruction: { value: 'REPOSSESS', note: 'vente' } },
      'u1',
      { today: TODAY }
    );
    const data = mockPrisma.rentalLease.update.mock.calls[0][0].data;
    expect(data).toMatchObject({
      duration_months: 12,
      owner_instruction: 'REPOSSESS',
      owner_instruction_end_date: day('2027-01-28'),
      owner_instruction_note: 'vente'
    });
    expect(data.owner_instruction_at).toBeInstanceOf(Date);
    expect(data).not.toHaveProperty('end_date');
  });

  it('bail clos : 409 LEASE_CLOSED, aucune écriture', async () => {
    setupPatch(new Date());
    const err = await updateLeaseEndingTerms(TENANT, UUID(1), { renewalMode: null }, 'u1').catch(e => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.statusCode).toBe(409);
    expect(err.code).toBe('LEASE_CLOSED');
    expect(mockPrisma.rentalLease.update).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it("GET d'un bail d'une autre agence ou inconnu : NotFoundError", async () => {
    setup([]);
    const { getLeaseEndingTerms } = await import('../../src/services/lease-endings-service');
    await expect(getLeaseEndingTerms('tenant-b', UUID(1), { today: TODAY })).rejects.toMatchObject({ statusCode: 404 });
    expect(mockPrisma.rentalLease.count.mock.calls[0][0].where.tenant_id).toBe('tenant-b');
  });
});

describe('POST ending-terms/bulk', () => {
  beforeEach(() => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
  });

  it('range en skipped les inconnus, clos et non actifs ; une seule mise à jour filtrée par agence', async () => {
    mockPrisma.rentalLease.findMany.mockResolvedValue([
      { id: UUID(1), status: 'ACTIVE', closed_at: null },
      { id: UUID(2), status: 'ACTIVE', closed_at: new Date() },
      { id: UUID(3), status: 'ENDED', closed_at: null },
      { id: UUID(4), status: 'SUSPENDED', closed_at: null }
    ]);
    mockPrisma.rentalLease.updateMany.mockResolvedValue({ count: 2 });
    const r = await bulkUpdateEndingTerms(
      TENANT,
      { leaseIds: [UUID(1), UUID(2), UUID(3), UUID(4), UUID(5)], renewalMode: 'TACIT', renewalTermMonths: 12 },
      'u1'
    );
    expect(r).toEqual({
      updated: 2,
      skipped: [
        { leaseId: UUID(2), reason: 'LEASE_CLOSED' },
        { leaseId: UUID(3), reason: 'NOT_ACTIVE' },
        { leaseId: UUID(5), reason: 'NOT_FOUND' }
      ]
    });
    expect(mockPrisma.rentalLease.findMany.mock.calls[0][0].where.tenant_id).toBe(TENANT);
    expect(mockPrisma.rentalLease.updateMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.rentalLease.updateMany.mock.calls[0][0]).toMatchObject({
      where: { tenant_id: TENANT, id: { in: [UUID(1), UUID(4)] }, closed_at: null },
      data: { renewal_mode: 'TACIT', renewal_term_months: 12 }
    });
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    expect(mockRecordAudit.mock.calls[0][1]).toMatchObject({
      actionKey: 'RENTAL_LEASE_ENDING_TERMS_UPDATED',
      tenantId: TENANT,
      payload: { bulk: true, leaseIds: [UUID(1), UUID(4)], renewalMode: 'TACIT', renewalTermMonths: 12 }
    });
  });

  it('bail clos de la sélection : refusé ligne par ligne (LEASE_CLOSED), les autres sont écrits', async () => {
    mockPrisma.rentalLease.findMany.mockResolvedValue([
      { id: UUID(1), status: 'ACTIVE', closed_at: new Date() },
      { id: UUID(2), status: 'ACTIVE', closed_at: null }
    ]);
    mockPrisma.rentalLease.updateMany.mockResolvedValue({ count: 1 });
    const r = await bulkUpdateEndingTerms(TENANT, { leaseIds: [UUID(1), UUID(2)], renewalMode: 'TACIT' }, 'u1');
    expect(r).toEqual({ updated: 1, skipped: [{ leaseId: UUID(1), reason: 'LEASE_CLOSED' }] });
    expect(mockPrisma.rentalLease.updateMany.mock.calls[0][0].where.id).toEqual({ in: [UUID(2)] });
  });

  it('sélection entièrement close : rien n’est écrit ni journalisé, sans erreur', async () => {
    mockPrisma.rentalLease.findMany.mockResolvedValue([{ id: UUID(1), status: 'ACTIVE', closed_at: new Date() }]);
    const r = await bulkUpdateEndingTerms(TENANT, { leaseIds: [UUID(1)], renewalMode: 'TACIT' }, 'u1');
    expect(r).toEqual({ updated: 0, skipped: [{ leaseId: UUID(1), reason: 'LEASE_CLOSED' }] });
    expect(mockPrisma.rentalLease.updateMany).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it('rien d’éligible : aucune mise à jour', async () => {
    mockPrisma.rentalLease.findMany.mockResolvedValue([]);
    const r = await bulkUpdateEndingTerms(TENANT, { leaseIds: [UUID(9)], renewalMode: 'NON_RENEWABLE' }, 'u1');
    expect(r).toEqual({ updated: 0, skipped: [{ leaseId: UUID(9), reason: 'NOT_FOUND' }] });
    expect(mockPrisma.rentalLease.updateMany).not.toHaveBeenCalled();
  });
});

describe("réglages d'agence : journal", () => {
  it("journalise sous la clé dédiée dans la transaction de l'écriture", async () => {
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(mockPrisma));
    const settings = cloneDefaultSettings();
    mockPrisma.rentalLeaseEndingSettings.upsert.mockImplementation(async (args: any) => ({
      id: 'set-1',
      updatedAt: TODAY,
      ...args.create
    }));
    await updateLeaseEndingSettings(TENANT, settings, 'u1');
    expect(mockPrisma.rentalLeaseEndingSettings.upsert.mock.calls[0][0].where).toEqual({ tenantId: TENANT });
    const [client, entry] = mockRecordAudit.mock.calls[0];
    expect(client).toBe(mockPrisma);
    expect(entry).toMatchObject({
      actorUserId: 'u1',
      tenantId: TENANT,
      actionKey: 'RENTAL_LEASE_ENDING_SETTINGS_UPDATED',
      entityType: 'RENTAL_LEASE_ENDING_SETTINGS',
      entityId: 'set-1',
      payload: { settings: { retentionYears: settings.retentionYears } }
    });
  });
});

describe('E.3 : openLegalCaseId selon RENTAL_LITIGATION_VIEW', () => {
  const CASE_ID = '99999999-9999-4999-8999-999999999999';
  const withCase = () =>
    setup([lease(1, { end_date: day('2027-01-28') })], {
      cases: [{ leaseId: UUID(1), id: CASE_ID }]
    });

  it("avec le droit : l'identifiant est servi", async () => {
    withCase();
    const r = await listLeaseEndings(TENANT, parse({ period: '60d' }), PAGE, { today: TODAY, canViewLitigation: true });
    expect(r.data[0].openLegalCaseId).toBe(CASE_ID);
    expect(r.counters.inLitigation).toBe(1);
  });

  it('sans le droit : identifiant à null, situation et compteur conservés', async () => {
    withCase();
    const r = await listLeaseEndings(TENANT, parse({ period: '60d' }), PAGE, {
      today: TODAY,
      canViewLitigation: false
    });
    expect(r.data[0].openLegalCaseId).toBeNull();
    expect(r.data[0].situation).toBe('IN_LITIGATION');
    expect(r.counters.inLitigation).toBe(1);
    expect(JSON.stringify(r)).not.toContain(CASE_ID);
  });

  it('compteurs seuls : aucun identifiant de dossier dans la sortie', async () => {
    withCase();
    const r = await getLeaseEndingCounters(TENANT, { period: '60d' } as any, { today: TODAY });
    expect(JSON.stringify(r)).not.toContain(CASE_ID);
    expect(r.counters.inLitigation).toBe(1);
  });
});
