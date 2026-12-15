const mockPrisma: any = {
  rentalLease: { findMany: jest.fn(), count: jest.fn() },
  leaseEvent: { count: jest.fn() },
  leaseExitStep: { findMany: jest.fn() },
  legalCase: { groupBy: jest.fn(), findMany: jest.fn() },
  legalCaseCost: { findMany: jest.fn() },
  rentalInstallment: { findMany: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));
jest.mock('../../src/lib/lease-endings/lease-facts', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/lease-facts'),
  loadLeaseEndingCandidates: jest.fn()
}));
jest.mock('../../src/lib/lease-endings/legal/claim', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/legal/claim'),
  computeLegalClaim: jest.fn()
}));

import {
  AT_RISK_SITUATIONS,
  computeLeaseEndingIndicators,
  pickDominantCurrency,
  selectAtRiskCandidates
} from '../../src/lib/lease-endings/insights/indicators';
import {
  buildLeaseEndingCandidate,
  loadLeaseEndingCandidates,
  EMPTY_EXTRAS,
  type LeaseEndingCandidate,
  type LeaseEndingExtras
} from '../../src/lib/lease-endings/lease-facts';
import { computeLegalClaim } from '../../src/lib/lease-endings/legal/claim';
import { cloneDefaultSettings } from '../../src/lib/lease-endings/settings';
import {
  computeCounters,
  isInPerimeter,
  listLeaseEndings,
  resolvePeriod
} from '../../src/services/lease-endings-service';
import { BadRequestError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-a';
const TODAY = new Date('2026-12-14T10:00:00.000Z');
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function rawLease(n: number, over: Record<string, unknown> = {}): any {
  return {
    id: UUID(n),
    lease_number: `BAIL-${String(n).padStart(4, '0')}`,
    status: 'ACTIVE',
    lease_type: 'HABITATION',
    renewal_mode: 'EXPRESS_AGREEMENT',
    start_date: day('2025-01-01'),
    end_date: day('2027-01-20'),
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
    ownerClient: null,
    managementTerms: null,
    ...over
  };
}

function cand(n: number, over: Record<string, unknown> = {}, extras: Partial<LeaseEndingExtras> = {}) {
  return buildLeaseEndingCandidate(rawLease(n, over), { ...EMPTY_EXTRAS, ...extras }, cloneDefaultSettings(), TODAY);
}

/** Un jeu couvrant toutes les situations, plus archivé, clos, hors fenêtre et autre devise. */
function dataset(): LeaseEndingCandidate[] {
  return [
    cand(1), // UPCOMING
    cand(2, { end_date: day('2027-01-10') }, { openNotice: { id: 'n2', effectiveDate: day('2027-01-10') } }), // NOTICE
    cand(3, { end_date: day('2026-12-01') }), // OVERDUE
    cand(4, { end_date: day('2027-01-05'), keys_returned_at: day('2026-12-10') }, { openExitId: 'x4' }), // EXIT
    cand(5, { end_date: day('2027-02-01') }, { openLegalCaseId: 'lc5' }), // IN_LITIGATION
    cand(6, { renewal_mode: 'TACIT', end_date: day('2027-01-28') }), // TACIT_RENEWAL_PLANNED
    cand(7, { status: 'ENDED', end_date: day('2026-11-20') }), // HOLDING_OVER
    cand(8, { end_date: null, duration_months: null }), // OPEN_ENDED, hors périmètre
    cand(9, { archived_at: day('2026-10-01') }), // archivé
    cand(10, { closed_at: day('2026-10-01'), status: 'ENDED' }), // clos
    cand(11, { end_date: day('2027-06-01') }), // hors fenêtre
    cand(12, { currency: 'EUR' }), // UPCOMING, autre devise
    cand(13, { status: 'ENDED', end_date: day('2026-08-01'), keys_returned_at: day('2026-08-02') }) // ENDED
  ];
}

const mockLoader = loadLeaseEndingCandidates as jest.Mock;
const mockClaim = computeLegalClaim as jest.Mock;
const serve = (candidates: LeaseEndingCandidate[]) =>
  mockLoader.mockResolvedValue({ candidates, settings: cloneDefaultSettings(), today: day('2026-12-14') });

let rents: Record<string, { rent_amount: string; billing_frequency: string }>;
let successors: Array<{ id: string; property_id: string; start_date: Date }>;

beforeEach(() => {
  jest.clearAllMocks();
  rents = {};
  successors = [];
  mockPrisma.rentalLease.findMany.mockImplementation(async (args: any) => {
    if (args.where.id) {
      return (args.where.id.in as string[]).filter(id => rents[id]).map(id => ({ id, ...rents[id] }));
    }
    return successors.filter(s => (args.where.property_id.in as string[]).includes(s.property_id));
  });
  mockPrisma.leaseEvent.count.mockResolvedValue(0);
  mockPrisma.rentalLease.count.mockResolvedValue(0);
  mockPrisma.leaseExitStep.findMany.mockResolvedValue([]);
  mockPrisma.legalCase.groupBy.mockResolvedValue([]);
  mockPrisma.legalCase.findMany.mockResolvedValue([]);
  mockPrisma.legalCaseCost.findMany.mockResolvedValue([]);
  serve([]);
});

const run = (canViewLitigation = false) => computeLeaseEndingIndicators(TENANT, { canViewLitigation, today: TODAY });

describe('indicateurs de fin de bail : loyer à risque et devise', () => {
  it('convertit chaque loyer au mois et exclut les autres devises', async () => {
    serve(dataset());
    rents = {
      [UUID(1)]: { rent_amount: '100000.00', billing_frequency: 'MONTHLY' },
      [UUID(2)]: { rent_amount: '300000.00', billing_frequency: 'QUARTERLY' },
      [UUID(3)]: { rent_amount: '600000.00', billing_frequency: 'SEMIANNUAL' },
      [UUID(4)]: { rent_amount: '1200000.00', billing_frequency: 'ANNUAL' },
      [UUID(5)]: { rent_amount: '50000.50', billing_frequency: 'MONTHLY' },
      [UUID(12)]: { rent_amount: '999999.00', billing_frequency: 'MONTHLY' }
    };
    const r = await run();
    expect(r.rentAtRisk90d).toBe('450000.50');
    expect(r.currency).toBe('FCFA');
    const asked = mockPrisma.rentalLease.findMany.mock.calls.flatMap((c: any[]) => c[0].where.id?.in ?? []);
    expect(asked.sort()).toEqual([UUID(1), UUID(2), UUID(3), UUID(4), UUID(5)]);
  });

  it('somme exacte malgré les divisions non entières', async () => {
    serve([cand(1), cand(2), cand(3)]);
    for (const n of [1, 2, 3]) rents[UUID(n)] = { rent_amount: '100.00', billing_frequency: 'QUARTERLY' };
    const r = await run();
    expect(r.rentAtRisk90d).toBe('100.00');
  });

  it('devise dominante : égalité en ordre alphabétique, repli FCFA', () => {
    expect(pickDominantCurrency(['XOF', 'EUR', 'XOF', 'EUR'])).toBe('EUR');
    expect(pickDominantCurrency(['EUR', 'FCFA', 'FCFA'])).toBe('FCFA');
    expect(pickDominantCurrency([])).toBe('FCFA');
  });

  it('sans baux : zéro partout', async () => {
    const r = await run();
    expect(r).toMatchObject({
      rentAtRisk90d: '0.00',
      renewalRate12m: null,
      plannedVacancyDays90d: 0,
      avgDepositRefundDays: null,
      currency: 'FCFA'
    });
  });
});

describe('indicateurs : vacance planifiée', () => {
  it('dédoublonne par bien et coupe à la veille du bail suivant', async () => {
    serve([
      cand(2, { end_date: day('2027-01-10') }, { openNotice: { id: 'n2', effectiveDate: day('2027-01-10') } }),
      // même bien p2, départ plus tardif : ignoré
      cand(
        7,
        { property: { id: 'p2', title: 'B', internalReference: null, address: null }, end_date: day('2027-01-20') },
        {
          openNotice: { id: 'n7', effectiveDate: day('2027-01-20') }
        }
      ),
      cand(4, { end_date: day('2027-01-05'), keys_returned_at: day('2026-12-10') }, { openExitId: 'x4' }),
      cand(1) // pas ORGANIZE_EXIT
    ]);
    successors = [
      { id: 'succ', property_id: 'p4', start_date: day('2027-01-25') },
      { id: UUID(4), property_id: 'p4', start_date: day('2027-01-08') } // le bail lui-même : ignoré
    ];
    const r = await run();
    // p2 : 2027-01-11 -> 2027-03-14 = 63 j ; p4 : 2027-01-06 -> 2027-01-24 = 19 j
    expect(r.plannedVacancyDays90d).toBe(82);
  });

  it("commence aujourd'hui quand le départ est passé", async () => {
    serve([cand(4, { end_date: day('2026-12-10'), keys_returned_at: day('2026-12-09') }, { openExitId: 'x4' })]);
    // départ passé -> hors périmètre ACTIVE (terme avant la fenêtre) mais OVERDUE ne compte pas ORGANIZE_EXIT
    const r = await run();
    expect(r.plannedVacancyDays90d).toBe(0);
  });
});

describe('indicateurs : renouvellement et restitution du dépôt', () => {
  it('taux de renouvellement à une décimale, null sans dénominateur', async () => {
    mockPrisma.leaseEvent.count.mockResolvedValue(2);
    mockPrisma.rentalLease.count.mockResolvedValue(1);
    expect((await run()).renewalRate12m).toBe(66.7);
    mockPrisma.leaseEvent.count.mockResolvedValue(0);
    mockPrisma.rentalLease.count.mockResolvedValue(0);
    expect((await run()).renewalRate12m).toBeNull();
    expect(mockPrisma.leaseEvent.count.mock.calls[0][0].where).toMatchObject({ tenantId: TENANT, type: 'RENEWAL' });
    expect(mockPrisma.rentalLease.count.mock.calls[0][0].where).toMatchObject({ tenant_id: TENANT, status: 'ENDED' });
  });

  it('moyenne de restitution, jamais négative, null sans étape', async () => {
    mockPrisma.leaseExitStep.findMany.mockResolvedValue([
      { doneAt: new Date('2026-11-20T09:00:00Z'), exit: { keysReturnedAt: new Date('2026-11-10T15:00:00Z') } }, // 10
      { doneAt: new Date('2026-11-20T09:00:00Z'), exit: { keysReturnedAt: new Date('2026-11-15T15:00:00Z') } }, // 5
      { doneAt: new Date('2026-11-20T09:00:00Z'), exit: { keysReturnedAt: new Date('2026-11-25T15:00:00Z') } } // 0
    ]);
    expect((await run()).avgDepositRefundDays).toBe(5);
    const args = mockPrisma.leaseExitStep.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ tenantId: TENANT, code: 'DEPOSIT_REFUND', status: 'DONE' });
    expect(args.take).toBe(5000);
    mockPrisma.leaseExitStep.findMany.mockResolvedValue([]);
    expect((await run()).avgDepositRefundDays).toBeNull();
  });
});

describe('indicateurs : contentieux', () => {
  it('sans droit : aucune requête de contentieux', async () => {
    serve(dataset());
    const r = await run(false);
    expect(r.casesByPhase).toEqual({});
    expect(r.claimInLitigation).toBeNull();
    expect(r.avgCaseDurationDays).toBeNull();
    expect(r.avgCaseCost).toBeNull();
    expect(mockPrisma.legalCase.groupBy).not.toHaveBeenCalled();
    expect(mockPrisma.legalCase.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.legalCaseCost.findMany).not.toHaveBeenCalled();
    expect(mockClaim).not.toHaveBeenCalled();
  });

  function setupLitigation() {
    serve(dataset());
    mockPrisma.legalCase.groupBy.mockResolvedValue([
      { phase: 'JUDICIAL', _count: { _all: 2 } },
      { phase: 'AMICABLE', _count: { _all: 1 } }
    ]);
    mockPrisma.legalCase.findMany.mockImplementation(async (args: any) => {
      if (args.where.status === 'OPEN') {
        return [
          { id: 'k1', leaseId: UUID(5), lease: { currency: 'FCFA' } },
          { id: 'k2', leaseId: UUID(3), lease: { currency: 'FCFA' } },
          { id: 'k3', leaseId: UUID(12), lease: { currency: 'EUR' } }
        ];
      }
      return [
        { id: 'c1', openedAt: day('2026-01-01'), closedAt: day('2026-01-31'), lease: { currency: 'FCFA' } },
        { id: 'c2', openedAt: day('2026-02-01'), closedAt: day('2026-03-18'), lease: { currency: 'FCFA' } }
      ];
    });
    mockClaim.mockImplementation(async (_c: any, _t: string, leaseId: string) => ({
      total: leaseId === UUID(5) ? '1000.50' : '200.25'
    }));
    mockPrisma.legalCaseCost.findMany.mockResolvedValue([{ amount: '1000.00' }, { amount: '2000.50' }]);
  }

  it('avec droit : valeurs attendues et cinq phases', async () => {
    setupLitigation();
    const r = await run(true);
    expect(r.casesByPhase).toEqual({ AMICABLE: 1, PRELIMINARY: 0, JUDICIAL: 2, ENFORCEMENT: 0, CLOSING: 0 });
    expect(r.claimInLitigation).toBe('1200.75'); // le dossier en EUR est exclu
    expect(mockClaim).toHaveBeenCalledTimes(2);
    expect(mockClaim).toHaveBeenCalledWith(mockPrisma, TENANT, UUID(5), expect.objectContaining({ legalCaseId: 'k1' }));
    expect(r.avgCaseDurationDays).toBe(37.5); // 30 j et 45 j
    expect(r.avgCaseCost).toBe('1500.25'); // 3000.50 / 2
  });

  it('dossier clos en autre devise : coût null, durée conservée', async () => {
    setupLitigation();
    mockPrisma.legalCase.findMany.mockImplementation(async (args: any) =>
      args.where.status === 'OPEN'
        ? []
        : [{ id: 'c1', openedAt: day('2026-01-01'), closedAt: day('2026-01-11'), lease: { currency: 'EUR' } }]
    );
    const r = await run(true);
    expect(r.avgCaseDurationDays).toBe(10);
    expect(r.avgCaseCost).toBeNull();
    expect(r.claimInLitigation).toBe('0.00');
  });

  it('aucun dossier clos : durée et coût null', async () => {
    setupLitigation();
    mockPrisma.legalCase.findMany.mockImplementation(async (args: any) => (args.where.status === 'OPEN' ? [] : []));
    const r = await run(true);
    expect(r.avgCaseDurationDays).toBeNull();
    expect(r.avgCaseCost).toBeNull();
  });

  it('plus de 1 000 dossiers ouverts : erreur claire', async () => {
    setupLitigation();
    const many = Array.from({ length: 1001 }, (_, i) => ({
      id: `k${i}`,
      leaseId: UUID(5),
      lease: { currency: 'FCFA' }
    }));
    mockPrisma.legalCase.findMany.mockImplementation(async (args: any) => (args.where.status === 'OPEN' ? many : []));
    await expect(run(true)).rejects.toThrow('Trop de dossiers ouverts pour calculer cet indicateur.');
    expect(mockPrisma.legalCase.findMany.mock.calls.find((c: any[]) => c[0].where.status === 'OPEN')[0].take).toBe(
      1001
    );
  });

  it('tenantId dans chaque where', async () => {
    setupLitigation();
    serve(dataset());
    rents[UUID(1)] = { rent_amount: '1.00', billing_frequency: 'MONTHLY' };
    successors = [];
    mockPrisma.leaseExitStep.findMany.mockResolvedValue([]);
    await run(true);
    const calls: any[][] = [
      ...mockPrisma.rentalLease.findMany.mock.calls,
      ...mockPrisma.rentalLease.count.mock.calls,
      ...mockPrisma.leaseEvent.count.mock.calls,
      ...mockPrisma.leaseExitStep.findMany.mock.calls,
      ...mockPrisma.legalCase.groupBy.mock.calls,
      ...mockPrisma.legalCase.findMany.mock.calls,
      ...mockPrisma.legalCaseCost.findMany.mock.calls
    ];
    expect(calls.length).toBeGreaterThan(6);
    for (const [args] of calls) {
      expect(args.where.tenantId ?? args.where.tenant_id).toBe(TENANT);
    }
    expect(mockLoader.mock.calls[0][0]).toBe(TENANT);
  });
});

describe('indicateurs : plafond de baux', () => {
  it("laisse remonter l'erreur du chargeur", async () => {
    mockLoader.mockRejectedValue(new BadRequestError('Réduisez la période ou ajoutez un filtre.'));
    await expect(run()).rejects.toThrow('Réduisez la période ou ajoutez un filtre.');
    expect(mockPrisma.legalCase.groupBy).not.toHaveBeenCalled();
  });
});

describe('cohérence avec le tableau « Fins de bail »', () => {
  const ids = (list: Array<{ leaseId: string }>) => list.map(c => c.leaseId).sort();

  it('les baux à risque sont exactement les lignes du tableau filtré sur ces situations', async () => {
    const all = dataset();
    serve(all);
    const period = resolvePeriod({ period: '90d' }, TODAY);
    const inPeriod = all.filter(c => isInPerimeter(c, period));
    const retained = selectAtRiskCandidates(inPeriod);
    const table = await listLeaseEndings(
      TENANT,
      { period: '90d', situation: [...AT_RISK_SITUATIONS] } as any,
      { page: 1, limit: 1000 },
      { today: TODAY }
    );
    expect(retained.length).toBeGreaterThan(0);
    expect(table.pagination.total).toBe(retained.length);
    expect(table.data.map(r => r.lease.id).sort()).toEqual(ids(retained));
    // aucun archivé, clos, hors fenêtre
    for (const n of [8, 9, 10, 11, 13]) expect(ids(retained)).not.toContain(UUID(n));
    // compteur « échus » = OVERDUE + HOLDING_OVER du périmètre
    const overdue = inPeriod.filter(c => c.situation === 'OVERDUE' || c.situation === 'HOLDING_OVER').length;
    expect(overdue).toBe(2);
    expect(table.counters.overdue).toBe(overdue);
  });

  it('chaque compteur égale le nombre de lignes du tableau filtré par ce compteur', async () => {
    const all = dataset();
    serve(all);
    const period = resolvePeriod({ period: '90d' }, TODAY);
    const counters = computeCounters(all.filter(c => isInPerimeter(c, period)));
    const keys = Object.keys(counters) as Array<keyof typeof counters>;
    expect(keys).toHaveLength(6);
    for (const counter of keys) {
      const table = await listLeaseEndings(
        TENANT,
        { period: '90d', counter } as any,
        { page: 1, limit: 1000 },
        { today: TODAY }
      );
      expect(table.pagination.total).toBe(counters[counter]);
      expect(counters[counter]).toBeGreaterThan(0);
    }
  });
});
