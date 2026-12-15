/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 8 : calendrier des fins de bail (service), ICS, schémas et contrôleur.
 * Aucune base : `lease-facts` et `utils/database` sont simulés.
 */
const mockPrisma: any = {
  rentalLease: { findMany: jest.fn() },
  leaseExit: { findMany: jest.fn() },
  leaseInspection: { findMany: jest.fn() },
  legalCaseHearing: { findMany: jest.fn() },
  legalCaseStep: { findMany: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/lib/lease-endings/lease-facts', () => ({ loadLeaseEndingCandidates: jest.fn() }));
jest.mock('../../src/lib/lease-endings/insights/indicators', () => ({ computeLeaseEndingIndicators: jest.fn() }));
jest.mock('../../src/lib/lease-endings/insights/early-relisting', () => ({
  setEarlyRelisting: jest.fn(),
  clearEarlyRelisting: jest.fn()
}));
jest.mock('../../src/services/permission-service', () => ({ hasPermission: jest.fn() }));

import { loadLeaseEndingCandidates } from '../../src/lib/lease-endings/lease-facts';
import { computeLeaseEndingIndicators } from '../../src/lib/lease-endings/insights/indicators';
import { clearEarlyRelisting, setEarlyRelisting } from '../../src/lib/lease-endings/insights/early-relisting';
import { hasPermission } from '../../src/services/permission-service';
import { errorHandler, BadRequestError } from '../../src/middleware/error-middleware';
import { calendarQuerySchema } from '../../src/lib/lease-endings/insights/insights-schemas';
import {
  buildLeaseEndingsIcsFile,
  getLeaseEndingCalendar,
  getLeaseEndingIndicators
} from '../../src/services/lease-endings-insights-service';
import {
  clearEarlyRelistingHandler,
  getLeaseEndingsCalendarHandler,
  getLeaseEndingsCalendarIcsHandler,
  getLeaseEndingsIndicatorsHandler,
  setEarlyRelistingHandler
} from '../../src/controllers/lease-endings-insights-controller';

const TENANT = 'tenant-a';
const TODAY = new Date('2026-12-14T10:00:00.000Z');
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const UUID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ALL_OPTS = { canViewLitigation: true, today: TODAY };
const QUERY = { from: '2026-12-01', to: '2027-01-31' };

const loadMock = loadLeaseEndingCandidates as unknown as jest.Mock;
const hasPermissionMock = hasPermission as unknown as jest.Mock;

function candidate(n: number, over: Record<string, any> = {}): any {
  return {
    leaseId: UUID(n),
    leaseNumber: `BAIL-${n}`,
    status: 'ACTIVE',
    leaseType: 'HABITATION',
    endDate: day('2028-01-01'),
    closedAt: null,
    archivedAt: null,
    property: { id: `p${n}`, title: `Villa ${n}`, internalReference: null, address: null },
    renter: { clientId: 'c', name: 'Awa Traoré' },
    owner: { clientId: 'o', name: 'Moussa Diallo' },
    openNotice: null,
    renewalRequestReceived: false,
    situation: 'UPCOMING',
    termDates: { noticeDeadline: null, renewalRequestDeadline: null, landlordResponseDeadline: null },
    ...over
  };
}

const CANDIDATES = [
  candidate(1, {
    endDate: day('2027-01-15'),
    termDates: { noticeDeadline: day('2026-12-15'), renewalRequestDeadline: null, landlordResponseDeadline: null }
  }),
  candidate(2, {
    leaseType: 'PROFESSIONAL',
    termDates: {
      noticeDeadline: day('2027-03-01'),
      renewalRequestDeadline: day('2026-12-30'),
      landlordResponseDeadline: day('2027-05-30')
    }
  }),
  candidate(3, {
    leaseType: 'PROFESSIONAL',
    situation: 'TACIT_RENEWAL_PLANNED',
    renewalRequestReceived: true,
    termDates: {
      noticeDeadline: null,
      renewalRequestDeadline: day('2026-12-30'),
      landlordResponseDeadline: day('2027-01-10')
    }
  }),
  // Congé en cours : pas de date limite de congé, mais l'effet du congé et le terme.
  candidate(4, {
    situation: 'NOTICE_IN_PROGRESS',
    endDate: day('2027-01-20'),
    openNotice: { id: 'notice-1', effectiveDate: day('2026-12-20') },
    termDates: { noticeDeadline: day('2026-12-18'), renewalRequestDeadline: null, landlordResponseDeadline: null }
  }),
  // Bail clos : jamais d'événement.
  candidate(5, { endDate: day('2026-12-10'), closedAt: day('2026-11-01') })
];

function setupPrisma() {
  loadMock.mockResolvedValue({ candidates: CANDIDATES, settings: {}, today: TODAY });
  mockPrisma.leaseExit.findMany.mockImplementation(async (args: any) =>
    args.where.plannedDepartureDate
      ? [{ id: 'exit-1', leaseId: UUID(6), plannedDepartureDate: day('2026-12-31') }]
      : [{ id: 'exit-1', leaseId: UUID(6), depositRefundDeadline: day('2027-01-31') }]
  );
  mockPrisma.leaseInspection.findMany.mockResolvedValue([
    { id: 'insp-1', leaseId: UUID(6), inspectionDate: new Date('2026-12-29T09:30:00.000Z') }
  ]);
  mockPrisma.legalCaseHearing.findMany.mockResolvedValue([
    {
      id: 'hear-1',
      scheduledAt: new Date('2027-01-05T08:00:00.000Z'),
      legalCaseId: UUID(90),
      legalCase: { leaseId: UUID(7) }
    }
  ]);
  mockPrisma.legalCaseStep.findMany.mockResolvedValue([
    {
      id: 'step-1',
      code: 'UNKNOWN_CODE',
      dueDate: day('2026-12-22'),
      legalCaseId: UUID(90),
      legalCase: { leaseId: UUID(7), track: 'HABITATION', procedureVersion: 'CI-2026-12-14' }
    }
  ]);
  mockPrisma.rentalLease.findMany.mockImplementation(async (args: any) => {
    const known: Record<string, any> = {
      [UUID(6)]: { id: UUID(6), lease_number: 'BAIL-6', property: { title: 'Résidence 6' } },
      [UUID(7)]: { id: UUID(7), lease_number: 'BAIL-7', property: { title: 'Immeuble 7' } }
    };
    return args.where.id.in.map((id: string) => known[id]).filter(Boolean);
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  setupPrisma();
});

const byId = (events: any[]) => Object.fromEntries(events.map(e => [e.id, e]));

describe('calendrier : événements', () => {
  it('produit un événement de chaque type, avec la bonne date, le bon id et le bon lien', async () => {
    const events = await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    const map = byId(events);

    expect(map[`term:${UUID(1)}:2027-01-15`]).toMatchObject({
      type: 'TERM',
      date: '2027-01-15',
      at: null,
      leaseId: UUID(1),
      legalCaseId: null,
      link: `/tenant/${TENANT}/rental/leases/${UUID(1)}?onglet=ending`
    });
    expect(map[`notice-deadline:${UUID(1)}:2026-12-15`]).toMatchObject({
      type: 'NOTICE_DEADLINE',
      date: '2026-12-15',
      link: `/tenant/${TENANT}/rental/leases/${UUID(1)}?onglet=notices`
    });
    expect(map[`renewal-request:${UUID(2)}:2026-12-30`]).toMatchObject({ type: 'RENEWAL_REQUEST_DEADLINE' });
    expect(map[`renewal-response:${UUID(3)}:2027-01-10`]).toMatchObject({ type: 'RENEWAL_REQUEST_DEADLINE' });
    expect(map['notice-effect:notice-1']).toMatchObject({
      type: 'TERM',
      date: '2026-12-20',
      link: `/tenant/${TENANT}/rental/leases/${UUID(4)}?onglet=notices`
    });
    expect(map[`term:${UUID(4)}:2027-01-20`]).toBeDefined();
    expect(map['keys:exit-1']).toMatchObject({
      type: 'EXIT_INSPECTION',
      date: '2026-12-31',
      at: null,
      leaseId: UUID(6),
      link: `/tenant/${TENANT}/rental/leases/${UUID(6)}?onglet=exit`
    });
    expect(map['inspection:insp-1']).toMatchObject({
      type: 'EXIT_INSPECTION',
      date: '2026-12-29',
      at: '2026-12-29T09:30:00.000Z'
    });
    expect(map['deposit:exit-1']).toMatchObject({ type: 'DEPOSIT_REFUND_DEADLINE', date: '2027-01-31' });
    expect(map['hearing:hear-1']).toMatchObject({
      type: 'HEARING',
      date: '2027-01-05',
      at: '2027-01-05T08:00:00.000Z',
      legalCaseId: UUID(90),
      leaseId: UUID(7),
      link: `/tenant/${TENANT}/rental/legal-cases/${UUID(90)}`
    });
    expect(map['legal-step:step-1']).toMatchObject({
      type: 'LEGAL_DEADLINE',
      date: '2026-12-22',
      legalCaseId: UUID(90),
      link: `/tenant/${TENANT}/rental/legal-cases/${UUID(90)}`
    });
    // Repli sur le code quand l'étape est inconnue du référentiel.
    expect(map['legal-step:step-1'].title).toContain('UNKNOWN_CODE');
    expect(map[`term:${UUID(1)}:2027-01-15`].title).toContain('BAIL-1');
    expect(map[`term:${UUID(1)}:2027-01-15`].title).toContain('Villa 1');
  });

  it("n'émet pas de NOTICE_DEADLINE quand un congé est en cours, ni rien pour un bail clos", async () => {
    const events = await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    expect(events.some(e => e.type === 'NOTICE_DEADLINE' && e.leaseId === UUID(4))).toBe(false);
    expect(events.some(e => e.leaseId === UUID(5))).toBe(false);
  });

  it('inclut les deux bornes de la fenêtre et exclut ce qui est hors fenêtre', async () => {
    loadMock.mockResolvedValue({
      candidates: [
        candidate(1, { endDate: day('2026-12-01') }),
        candidate(2, { endDate: day('2027-01-31') }),
        candidate(3, { endDate: day('2026-11-30') }),
        candidate(4, { endDate: day('2027-02-01') })
      ],
      settings: {},
      today: TODAY
    });
    const events = await getLeaseEndingCalendar(TENANT, QUERY, { ...ALL_OPTS, canViewLitigation: false });
    const terms = events.filter(e => e.type === 'TERM').map(e => e.leaseId);
    expect(terms).toEqual([UUID(1), UUID(2)]);
  });

  it('requêtes directes bornées : instant sur [from, to + 1 jour[, jour sur [from, to]', async () => {
    await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    const hearingWhere = mockPrisma.legalCaseHearing.findMany.mock.calls[0][0].where;
    expect(hearingWhere.scheduledAt).toEqual({ gte: day('2026-12-01'), lt: day('2027-02-01') });
    expect(hearingWhere.result).toBe('PENDING');
    expect(hearingWhere.legalCase.status).toBe('OPEN');
    const inspectionWhere = mockPrisma.leaseInspection.findMany.mock.calls[0][0].where;
    expect(inspectionWhere.inspectionDate).toEqual({ gte: day('2026-12-01'), lt: day('2027-02-01') });
    expect(inspectionWhere.type).toBe('EXIT');
    expect(inspectionWhere.status).toBe('DRAFT');
    const stepWhere = mockPrisma.legalCaseStep.findMany.mock.calls[0][0].where;
    expect(stepWhere.dueDate).toEqual({ gte: day('2026-12-01'), lte: day('2027-01-31') });
    expect(stepWhere.status).toEqual({ in: ['TODO', 'IN_PROGRESS'] });
    const exitCalls = mockPrisma.leaseExit.findMany.mock.calls.map((c: any[]) => c[0]);
    expect(exitCalls).toHaveLength(2);
    for (const call of exitCalls) {
      expect(call.where.status).toBe('OPEN');
      expect(call.take).toBe(5001);
    }
  });

  it('trie par date, puis instant (null en premier), puis type, puis id', async () => {
    loadMock.mockResolvedValue({
      candidates: [candidate(2, { endDate: day('2026-12-29') }), candidate(1, { endDate: day('2026-12-29') })],
      settings: {},
      today: TODAY
    });
    const events = await getLeaseEndingCalendar(TENANT, QUERY, { ...ALL_OPTS, canViewLitigation: false });
    const dates = events.map(e => e.date);
    expect([...dates].sort()).toEqual(dates);
    const sameDay = events.filter(e => e.date === '2026-12-29');
    expect(sameDay.map(e => e.id)).toEqual([
      `term:${UUID(1)}:2026-12-29`,
      `term:${UUID(2)}:2026-12-29`,
      'inspection:insp-1'
    ]);
    expect(sameDay[0].at).toBeNull();
    expect(sameDay[2].at).toBe('2026-12-29T09:30:00.000Z');
  });

  it('à date égale, les types suivent leur ordre (TERM avant NOTICE_DEADLINE avant EXIT_INSPECTION)', async () => {
    loadMock.mockResolvedValue({
      candidates: [
        candidate(1, {
          endDate: day('2026-12-31'),
          termDates: { noticeDeadline: day('2026-12-31'), renewalRequestDeadline: null, landlordResponseDeadline: null }
        })
      ],
      settings: {},
      today: TODAY
    });
    const events = await getLeaseEndingCalendar(TENANT, QUERY, { ...ALL_OPTS, canViewLitigation: false });
    expect(events.filter(e => e.date === '2026-12-31').map(e => e.type)).toEqual([
      'TERM',
      'NOTICE_DEADLINE',
      'EXIT_INSPECTION'
    ]);
  });

  it('un événement dont le bail est clos ou introuvable est écarté', async () => {
    mockPrisma.rentalLease.findMany.mockResolvedValue([]);
    const events = await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    expect(events.every(e => ['TERM', 'NOTICE_DEADLINE', 'RENEWAL_REQUEST_DEADLINE'].includes(e.type))).toBe(true);
    const where = mockPrisma.rentalLease.findMany.mock.calls[0][0].where;
    expect(where.closed_at).toBeNull();
  });

  it('dépasser 5 000 lignes lève « Réduisez la période ou ajoutez un filtre. »', async () => {
    mockPrisma.leaseInspection.findMany.mockResolvedValue(
      Array.from({ length: 5001 }, (_, i) => ({ id: `i${i}`, leaseId: UUID(6), inspectionDate: day('2026-12-29') }))
    );
    const failure = await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS).catch(e => e);
    expect(failure).toBeInstanceOf(BadRequestError);
    expect(failure.message).toBe('Réduisez la période ou ajoutez un filtre.');
  });
});

describe('calendrier : contentieux et filtre de types', () => {
  it('sans canViewLitigation : HEARING et LEGAL_DEADLINE absents ET leurs requêtes jamais lancées', async () => {
    const events = await getLeaseEndingCalendar(TENANT, QUERY, { canViewLitigation: false, today: TODAY });
    expect(events.some(e => e.type === 'HEARING' || e.type === 'LEGAL_DEADLINE')).toBe(false);
    expect(mockPrisma.legalCaseHearing.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.legalCaseStep.findMany).not.toHaveBeenCalled();
  });

  it('sans canViewLitigation, demander seulement des types de contentieux ne lance aucune requête', async () => {
    const events = await getLeaseEndingCalendar(
      TENANT,
      { ...QUERY, types: ['HEARING', 'LEGAL_DEADLINE'] },
      { canViewLitigation: false, today: TODAY }
    );
    expect(events).toEqual([]);
    expect(loadMock).not.toHaveBeenCalled();
    for (const model of ['leaseExit', 'leaseInspection', 'legalCaseHearing', 'legalCaseStep', 'rentalLease']) {
      expect(mockPrisma[model].findMany).not.toHaveBeenCalled();
    }
  });

  it('avec canViewLitigation : audiences et échéances de procédure présentes', async () => {
    const events = await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    expect(events.filter(e => e.type === 'HEARING')).toHaveLength(1);
    expect(events.filter(e => e.type === 'LEGAL_DEADLINE')).toHaveLength(1);
  });

  it('le filtre `types` ne calcule que les types demandés (et ne lance que les requêtes utiles)', async () => {
    const events = await getLeaseEndingCalendar(TENANT, { ...QUERY, types: ['HEARING'] }, ALL_OPTS);
    expect(events.map(e => e.type)).toEqual(['HEARING']);
    expect(loadMock).not.toHaveBeenCalled();
    expect(mockPrisma.leaseExit.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.leaseInspection.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.legalCaseStep.findMany).not.toHaveBeenCalled();

    jest.resetAllMocks();
    setupPrisma();
    const deposits = await getLeaseEndingCalendar(TENANT, { ...QUERY, types: ['DEPOSIT_REFUND_DEADLINE'] }, ALL_OPTS);
    expect(deposits.map(e => e.type)).toEqual(['DEPOSIT_REFUND_DEADLINE']);
    expect(mockPrisma.leaseExit.findMany).toHaveBeenCalledTimes(1);
    expect(mockPrisma.leaseInspection.findMany).not.toHaveBeenCalled();
    expect(loadMock).not.toHaveBeenCalled();
  });

  it("le superset de baux chargé est borné (non clos, ACTIVE/SUSPENDED, terme jusqu'à to + 60 mois)", async () => {
    await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    expect(loadMock).toHaveBeenCalledTimes(1);
    const [tenantId, options] = loadMock.mock.calls[0];
    expect(tenantId).toBe(TENANT);
    expect(options.leaseWhere.closed_at).toBeNull();
    expect(options.leaseWhere.status).toEqual({ in: ['ACTIVE', 'SUSPENDED'] });
    expect(options.leaseWhere.OR[0].end_date).toEqual({ gte: day('2026-12-01'), lte: day('2032-01-31') });
    expect(options.leaseWhere.OR[1].notices.some.tenantId).toBe(TENANT);
  });
});

describe('calendrier : isolation et confidentialité', () => {
  it('tenantId figure dans tous les where (et dans les relations filtrées)', async () => {
    await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS);
    const wheres = ['leaseExit', 'leaseInspection', 'legalCaseHearing', 'legalCaseStep', 'rentalLease'].flatMap(model =>
      mockPrisma[model].findMany.mock.calls.map((c: any[]) => c[0].where)
    );
    expect(wheres.length).toBeGreaterThanOrEqual(6);
    for (const w of wheres) expect(w.tenantId ?? w.tenant_id).toBe(TENANT);
    expect(mockPrisma.legalCaseHearing.findMany.mock.calls[0][0].where.legalCase.tenantId).toBe(TENANT);
    expect(mockPrisma.legalCaseStep.findMany.mock.calls[0][0].where.legalCase.tenantId).toBe(TENANT);
    expect(loadMock.mock.calls[0][0]).toBe(TENANT);
  });

  it('aucun nom de locataire ni de propriétaire dans la réponse JSON', async () => {
    const json = JSON.stringify(await getLeaseEndingCalendar(TENANT, QUERY, ALL_OPTS));
    for (const forbidden of ['Awa', 'Traoré', 'Moussa', 'Diallo']) expect(json).not.toContain(forbidden);
    expect(json).toContain('BAIL-1');
  });
});

describe('ICS', () => {
  it("n'a aucun nom de locataire ni de propriétaire", async () => {
    const ics = await buildLeaseEndingsIcsFile(TENANT, QUERY, { canViewLitigation: true, now: TODAY });
    expect(ics).toContain('BEGIN:VCALENDAR');
    for (const forbidden of ['Awa', 'Traoré', 'Moussa', 'Diallo']) expect(ics).not.toContain(forbidden);
    expect(ics).toContain('BAIL-1');
    expect(ics).toContain(`term:${UUID(1)}:2027-01-15@immotopia`);
  });

  it("n'a jamais d'audience ni d'échéance de procédure, même avec le droit", async () => {
    const ics = await buildLeaseEndingsIcsFile(TENANT, QUERY, { canViewLitigation: true, now: TODAY });
    expect(ics).not.toContain('hearing:');
    expect(ics).not.toContain('legal-step:');
    expect(ics).not.toContain('Audience');
    expect(ics).not.toContain('procédure');
    expect(ics).not.toContain('BAIL-7');
    expect(mockPrisma.legalCaseHearing.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.legalCaseStep.findMany).not.toHaveBeenCalled();
  });

  it('demander uniquement des types de contentieux donne un calendrier sans événement', async () => {
    const ics = await buildLeaseEndingsIcsFile(
      TENANT,
      { ...QUERY, types: ['HEARING'] },
      { canViewLitigation: true, now: TODAY }
    );
    expect(ics).not.toContain('BEGIN:VEVENT');
  });
});

describe('schéma calendarQuerySchema', () => {
  const parse = (q: any) => calendarQuerySchema.safeParse(q);
  it('from et to obligatoires', () => {
    expect(parse({ to: '2027-01-31' }).success).toBe(false);
    expect(parse({ from: '2026-12-01' }).success).toBe(false);
    expect(parse({}).success).toBe(false);
  });
  it('from <= to', () => {
    expect(parse({ from: '2027-01-02', to: '2027-01-01' }).success).toBe(false);
    expect(parse({ from: '2027-01-01', to: '2027-01-01' }).success).toBe(true);
  });
  it('écart de 366 jours accepté, de 367 refusé', () => {
    expect(parse({ from: '2026-01-01', to: '2027-01-02' }).success).toBe(true);
    expect(parse({ from: '2026-01-01', to: '2027-01-03' }).success).toBe(false);
  });
  it('refuse un paramètre inconnu et un type inconnu, accepte une liste CSV', () => {
    expect(parse({ ...QUERY, foo: '1' }).success).toBe(false);
    expect(parse({ ...QUERY, types: 'NOPE' }).success).toBe(false);
    const parsed = parse({ ...QUERY, types: 'TERM,HEARING' });
    expect(parsed.success && parsed.data.types).toEqual(['TERM', 'HEARING']);
  });
  it('refuse un jour impossible', () => {
    expect(parse({ from: '2026-02-31', to: '2026-03-05' }).success).toBe(false);
  });
});

/* ---------------------------------------------------------------------------------------- */
/* Contrôleur : appel direct des handlers avec req/res minimaux.                             */

function makeReq(over: Record<string, any> = {}): any {
  return {
    params: {},
    query: {},
    body: {},
    method: 'GET',
    originalUrl: '/x',
    url: '/x',
    path: '/x',
    headers: {},
    tenantContext: { tenantId: TENANT },
    user: { userId: 'user-1' },
    ...over
  };
}

function makeRes(): any {
  const res: any = { headers: {} as Record<string, string>, statusCode: 200, body: undefined };
  res.setHeader = jest.fn((k: string, v: string) => {
    res.headers[k] = v;
    return res;
  });
  res.status = jest.fn((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.json = jest.fn((b: any) => {
    res.body = b;
    return res;
  });
  res.send = jest.fn((b: any) => {
    res.body = b;
    return res;
  });
  return res;
}

/** Appelle un handler ; une erreur passe par le vrai `errorHandler` (statut et corps réels). */
async function run(handler: any, req: any) {
  const res = makeRes();
  let error: any;
  const next = jest.fn((e: any) => {
    error = e;
  });
  await handler(req, res, next);
  if (error) {
    const errRes = makeRes();
    errorHandler(error, req, errRes, jest.fn());
    return { status: errRes.statusCode as number, body: errRes.body, res: errRes };
  }
  return { status: res.statusCode as number, body: res.body, res };
}

describe('contrôleur : calendrier', () => {
  beforeEach(() => hasPermissionMock.mockResolvedValue(true));

  it('fenêtre sans from ou sans to → 400', async () => {
    expect((await run(getLeaseEndingsCalendarHandler, makeReq({ query: { to: '2027-01-31' } }))).status).toBe(400);
    expect((await run(getLeaseEndingsCalendarHandler, makeReq({ query: { from: '2026-12-01' } }))).status).toBe(400);
  });

  it('to < from → 400', async () => {
    const r = await run(getLeaseEndingsCalendarHandler, makeReq({ query: { from: '2027-01-02', to: '2027-01-01' } }));
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toContain('postérieure');
  });

  it('écart de 367 jours → 400 avec message clair, 366 jours → accepté', async () => {
    const tooLong = await run(
      getLeaseEndingsCalendarHandler,
      makeReq({ query: { from: '2026-01-01', to: '2027-01-03' } })
    );
    expect(tooLong.status).toBe(400);
    expect(JSON.stringify(tooLong.body)).toContain('366');

    const fine = await run(
      getLeaseEndingsCalendarHandler,
      makeReq({ query: { from: '2026-01-01', to: '2027-01-02' } })
    );
    expect(fine.status).toBe(200);
    expect(fine.body.success).toBe(true);
    expect(Array.isArray(fine.body.data)).toBe(true);
  });

  it('paramètre inconnu → 400', async () => {
    expect((await run(getLeaseEndingsCalendarHandler, makeReq({ query: { ...QUERY, token: 'x' } }))).status).toBe(400);
  });

  it("lit le droit RENTAL_LITIGATION_VIEW de l'agence et le transmet au service", async () => {
    hasPermissionMock.mockResolvedValue(false);
    const without = await run(getLeaseEndingsCalendarHandler, makeReq({ query: QUERY }));
    expect(without.status).toBe(200);
    expect(hasPermissionMock).toHaveBeenCalledWith('user-1', 'RENTAL_LITIGATION_VIEW', TENANT);
    expect(mockPrisma.legalCaseHearing.findMany).not.toHaveBeenCalled();

    hasPermissionMock.mockResolvedValue(true);
    const withRight = await run(getLeaseEndingsCalendarHandler, makeReq({ query: QUERY }));
    expect(mockPrisma.legalCaseHearing.findMany).toHaveBeenCalledTimes(1);
    expect(withRight.body.data.some((e: any) => e.type === 'HEARING')).toBe(true);
  });

  it('utilisateur absent → 401', async () => {
    expect((await run(getLeaseEndingsCalendarHandler, makeReq({ query: QUERY, user: undefined }))).status).toBe(401);
  });

  it('ICS : en-têtes, corps de calendrier, aucun nom, aucun contentieux', async () => {
    const r = await run(getLeaseEndingsCalendarIcsHandler, makeReq({ query: QUERY }));
    expect(r.status).toBe(200);
    expect(r.res.headers).toMatchObject({
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="fins-de-bail.ics"',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    expect(typeof r.body).toBe('string');
    expect(r.body).toContain('BEGIN:VCALENDAR');
    expect(r.body).not.toContain('Awa');
    expect(r.body).not.toContain('hearing:');
  });

  it('ICS : mêmes validations (fenêtre obligatoire, paramètre inconnu refusé)', async () => {
    expect((await run(getLeaseEndingsCalendarIcsHandler, makeReq({ query: {} }))).status).toBe(400);
    expect((await run(getLeaseEndingsCalendarIcsHandler, makeReq({ query: { ...QUERY, token: 'x' } }))).status).toBe(
      400
    );
  });
});

describe('contrôleur : indicateurs', () => {
  it('aucun paramètre accepté ; transmet le droit de contentieux', async () => {
    hasPermissionMock.mockResolvedValue(true);
    (computeLeaseEndingIndicators as jest.Mock).mockResolvedValue({ currency: 'FCFA' });
    expect(getLeaseEndingIndicators).toBe(computeLeaseEndingIndicators);

    expect((await run(getLeaseEndingsIndicatorsHandler, makeReq({ query: { period: '30d' } }))).status).toBe(400);

    const ok = await run(getLeaseEndingsIndicatorsHandler, makeReq());
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true, data: { currency: 'FCFA' } });
    expect(computeLeaseEndingIndicators).toHaveBeenCalledWith(TENANT, { canViewLitigation: true });
  });
});

describe('contrôleur : remise en location anticipée', () => {
  const result = { leaseId: UUID(1), propertyId: 'p1', availableFrom: '2027-02-01', availability: 'SOON_AVAILABLE' };

  it('corps inconnu → 400', async () => {
    const r = await run(
      setEarlyRelistingHandler,
      makeReq({ method: 'POST', params: { leaseId: UUID(1) }, body: { availableFrom: '2027-02-01', extra: 1 } })
    );
    expect(r.status).toBe(400);
    expect(setEarlyRelisting).not.toHaveBeenCalled();
  });

  it('jour impossible, absent ou mal formé → 400', async () => {
    for (const body of [{ availableFrom: '2027-02-30' }, {}, { availableFrom: '01/02/2027' }]) {
      const r = await run(setEarlyRelistingHandler, makeReq({ method: 'POST', params: { leaseId: UUID(1) }, body }));
      expect(r.status).toBe(400);
    }
    expect(setEarlyRelisting).not.toHaveBeenCalled();
  });

  it('id de bail non GUID → 404 (POST et DELETE)', async () => {
    const post = await run(
      setEarlyRelistingHandler,
      makeReq({ method: 'POST', params: { leaseId: 'abc' }, body: { availableFrom: '2027-02-01' } })
    );
    expect(post.status).toBe(404);
    const del = await run(clearEarlyRelistingHandler, makeReq({ method: 'DELETE', params: { leaseId: 'abc' } }));
    expect(del.status).toBe(404);
    expect(setEarlyRelisting).not.toHaveBeenCalled();
    expect(clearEarlyRelisting).not.toHaveBeenCalled();
  });

  it('POST transmet agence, acteur, bail et jour UTC', async () => {
    (setEarlyRelisting as jest.Mock).mockResolvedValue(result);
    const r = await run(
      setEarlyRelistingHandler,
      makeReq({ method: 'POST', params: { leaseId: UUID(1) }, body: { availableFrom: '2027-02-01' } })
    );
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, data: result });
    expect(setEarlyRelisting).toHaveBeenCalledWith(TENANT, 'user-1', UUID(1), day('2027-02-01'));
  });

  it('DELETE appelle clearEarlyRelisting ; sans utilisateur → 401', async () => {
    (clearEarlyRelisting as jest.Mock).mockResolvedValue({ ...result, availableFrom: null });
    const r = await run(clearEarlyRelistingHandler, makeReq({ method: 'DELETE', params: { leaseId: UUID(1) } }));
    expect(r.status).toBe(200);
    expect(clearEarlyRelisting).toHaveBeenCalledWith(TENANT, 'user-1', UUID(1));

    const noUser = await run(
      clearEarlyRelistingHandler,
      makeReq({ method: 'DELETE', params: { leaseId: UUID(1) }, user: undefined })
    );
    expect(noUser.status).toBe(401);
  });
});
