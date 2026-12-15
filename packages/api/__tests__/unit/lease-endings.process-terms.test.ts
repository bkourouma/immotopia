/**
 * Passe quotidienne des termes des baux (spec 053, lot 1, contracts.md §9 passe 2) :
 * reconduction tacite H1 sans contourner H39, bail échu non reconductible H3,
 * fin effective d'un bail résilié (correction 1, H4), idempotence, isolation.
 *
 * Prisma est remplacé par une petite base en mémoire qui interprète les `where`
 * utilisés par la passe ; `renewLease` (testé ailleurs), `notify`, les marques
 * anti-doublon, l'audit et la synchronisation des lots sont simulés.
 */
import { ConflictError, AppError } from '../../src/middleware/error-middleware';
import { conflict } from '../../src/lib/errors';
import { computeTacitRenewal, toIsoDay } from '../../src/lib/lease-endings/term-dates';

type Row = Record<string, any>;

const T = 'tenant-a';
const OTHER = 'tenant-b';
const TODAY = new Date('2026-12-14T00:00:00Z');

const db: { leases: Row[]; events: Row[]; notices: Row[] } = { leases: [], events: [], notices: [] };
const wheres: Array<{ model: string; where: Row }> = [];
const markers = new Set<string>();

// --------------------------------------------------------------------------
// Interprète minimal des filtres Prisma employés par la passe
// --------------------------------------------------------------------------
function matchValue(value: any, cond: any): boolean {
  if (cond === null) return value === null || value === undefined;
  if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
  if (typeof cond === 'object' && !Array.isArray(cond)) {
    if ('in' in cond && !cond.in.includes(value)) return false;
    if ('not' in cond) {
      if (cond.not === null) {
        if (value === null || value === undefined) return false;
      } else if (value === null || value === undefined || value === cond.not) {
        return false; // Prisma : `not` écarte aussi les NULL
      }
    }
    if ('lt' in cond && !(value != null && value < cond.lt)) return false;
    if ('gt' in cond && !(value != null && value > cond.gt)) return false;
    if ('gte' in cond && !(value != null && value >= cond.gte)) return false;
    return true;
  }
  return value === cond;
}

function matches(row: Row, where: Row = {}): boolean {
  for (const [key, cond] of Object.entries(where)) {
    if (key === 'OR') {
      if (!(cond as Row[]).some(w => matches(row, w))) return false;
    } else if (key === 'events') {
      const own = db.events.filter(e => e.leaseId === row.id);
      if (cond.some && !own.some(e => matches(e, cond.some))) return false;
      if (cond.none && own.some(e => matches(e, cond.none))) return false;
    } else if (!matchValue(row[key], cond)) {
      return false;
    }
  }
  return true;
}

const leaseDelegate = {
  findMany: jest.fn(async (args: Row) => {
    wheres.push({ model: 'rentalLease.findMany', where: args.where });
    return db.leases
      .filter(l => matches(l, args.where))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .slice(0, args.take ?? Infinity)
      .map(l => ({ ...l }));
  }),
  findFirst: jest.fn(async (args: Row) => {
    wheres.push({ model: 'rentalLease.findFirst', where: args.where });
    const found = db.leases.find(l => matches(l, args.where));
    return found ? { ...found } : null;
  }),
  updateMany: jest.fn(async (args: Row) => {
    wheres.push({ model: 'rentalLease.updateMany', where: args.where });
    const rows = db.leases.filter(l => matches(l, args.where));
    rows.forEach(l => Object.assign(l, args.data));
    return { count: rows.length };
  })
};

const prismaMock: any = {
  rentalLease: leaseDelegate,
  leaseNotice: {
    findFirst: jest.fn(async (args: Row) => {
      wheres.push({ model: 'leaseNotice.findFirst', where: args.where });
      return db.notices.find(n => matches(n, args.where)) ?? null;
    })
  },
  $transaction: jest.fn(async (cb: (tx: unknown) => unknown) => cb({ rentalLease: leaseDelegate }))
};

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
const loggerError = jest.fn();
const loggerWarn = jest.fn();
jest.mock('../../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: (...a: unknown[]) => loggerWarn(...a),
    error: (...a: unknown[]) => loggerError(...a)
  }
}));
const logAuditEvent = jest.fn();
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: (...a: unknown[]) => logAuditEvent(...a) }));
const syncLotActivationsTx = jest.fn();
jest.mock('../../src/services/lot-registry-service', () => ({
  syncLotActivationsTx: (...a: unknown[]) => syncLotActivationsTx(...a)
}));
const updatePropertyStatus = jest.fn();
jest.mock('../../src/services/property-status-service', () => ({
  updatePropertyStatus: (...a: unknown[]) => updatePropertyStatus(...a)
}));
const renewLease = jest.fn();
jest.mock('../../src/lib/lease-lifecycle/service', () => ({ renewLease: (...a: unknown[]) => renewLease(...a) }));
const assertLeaseWritable = jest.fn();
jest.mock('../../src/lib/lease-endings/lease-guards', () => ({
  assertLeaseWritable: (...a: unknown[]) => assertLeaseWritable(...a)
}));
let autoTacitRenewal = true;
jest.mock('../../src/lib/lease-endings/settings', () => ({
  getLeaseEndingSettings: async () => ({ settings: { autoTacitRenewal }, isDefault: true, updatedAt: null })
}));
const notifyLeaseManagers = jest.fn();
jest.mock('../../src/lib/lease-endings/manager-notify', () => ({
  notifyLeaseManagers: (...a: unknown[]) => notifyLeaseManagers(...a)
}));
jest.mock('../../src/lib/notification-markers', () => ({
  MARKER_KIND: { leaseEndingThreshold: 'LEASE_ENDING_THRESHOLD_SENT' },
  alreadyMarkedEntityIds: jest.fn(async (_t: string, _k: string, _e: string, ids: string[]) => {
    return new Set(ids.filter(id => markers.has(id)));
  }),
  markNotified: jest.fn(async (_t: string, _k: string, _e: string, id: string) => {
    markers.add(id);
  })
}));
const notify = jest.fn();
jest.mock('../../src/lib/notifications/notify', () => ({ notify: (...a: unknown[]) => notify(...a) }));

import {
  processLeaseTerms,
  isLeaseOverlapConflict,
  MAX_RENEWALS_PER_PASS
} from '../../src/lib/lease-endings/terms/process-lease-terms';

// --------------------------------------------------------------------------
// Jeux de données
// --------------------------------------------------------------------------
let seq = 0;
function lease(overrides: Row = {}): Row {
  seq += 1;
  const row: Row = {
    id: `lease-${String(seq).padStart(3, '0')}`,
    tenant_id: T,
    property_id: `prop-${seq}`,
    lease_number: `B-${seq}`,
    status: 'ACTIVE',
    closed_at: null,
    renewal_mode: 'TACIT',
    lease_type: 'HABITATION',
    start_date: new Date('2025-12-14T00:00:00Z'),
    end_date: new Date('2026-12-13T00:00:00Z'),
    duration_months: 12,
    renewal_term_months: null,
    landlord_notice_months: null,
    tenant_notice_months: null,
    auto_renewal_blocked_reason: null,
    auto_renewal_blocked_at: null,
    ...overrides
  };
  db.leases.push(row);
  return row;
}

const run = () => processLeaseTerms({ tenantId: T, today: TODAY });
const leaseWrites = () => leaseDelegate.updateMany.mock.calls.length;
const overlapError = () => new ConflictError('Ce bien a déjà un bail en cours sur cette période.');

beforeEach(() => {
  jest.clearAllMocks();
  db.leases = [];
  db.events = [];
  db.notices = [];
  wheres.length = 0;
  markers.clear();
  seq = 0;
  autoTacitRenewal = true;
  notifyLeaseManagers.mockResolvedValue({ recipients: 1, notified: 1 });
  // Comportement simulé de renewLease : repousse le terme (stocké à midi UTC, comme parseDay).
  renewLease.mockImplementation(async (tenantId: string, leaseId: string, body: { newEndDate: string }) => {
    const row = db.leases.find(l => l.id === leaseId && l.tenant_id === tenantId)!;
    row.end_date = new Date(`${body.newEndDate}T12:00:00Z`);
    return { id: `event-${leaseId}` };
  });
});

// --------------------------------------------------------------------------
// H1 : reconduction tacite
// --------------------------------------------------------------------------
describe('reconduction tacite (H1, critère 3)', () => {
  it('reconduit le lendemain du terme avec la fin calculée par computeTacitRenewal et le mode TACIT', async () => {
    const l = lease();
    const expected = computeTacitRenewal({ ...(l as any), renewalsCount: 0 })!;

    const result = await run();

    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(renewLease).toHaveBeenCalledWith(
      T,
      l.id,
      { newEndDate: toIsoDay(expected.newEnd), summary: 'Reconduction tacite', mode: 'TACIT' },
      undefined
    );
    expect(toIsoDay(expected.newEnd)).toBe('2027-12-13');
    expect(result).toEqual({ count: 1, renewed: 1, ended: 0, blocked: 0 });
    expect(l.status).toBe('ACTIVE');
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
    expect(notifyLeaseManagers.mock.calls[0][0]).toMatchObject({
      tenantId: T,
      leaseId: l.id,
      title: 'Bail reconduit tacitement',
      metadata: { kind: 'TACIT_RENEWAL', periods: 1, previousEndDate: '2026-12-13', newEndDate: '2027-12-13' }
    });
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: T, actorType: 'SYSTEM', entityId: l.id, actionKey: 'RENTAL_LEASE_UPDATED' })
    );
  });

  it('ne reconduit pas un bail dont le terme est aujourd’hui (terme non dépassé)', async () => {
    lease({ end_date: new Date('2026-12-14T12:00:00Z') });
    expect(await run()).toEqual({ count: 0, renewed: 0, ended: 0, blocked: 0 });
    expect(renewLease).not.toHaveBeenCalled();
  });

  it('idempotence : une deuxième passe le même jour ne reconduit pas deux fois', async () => {
    lease();
    await run();
    const second = await run();
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(second).toEqual({ count: 0, renewed: 0, ended: 0, blocked: 0 });
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
  });

  it('rattrapage : reconduit période par période jusqu’à un terme futur, en relisant le bail', async () => {
    const l = lease({
      start_date: new Date('2026-01-01T00:00:00Z'),
      end_date: new Date('2026-03-31T00:00:00Z'),
      duration_months: 3,
      renewal_term_months: 3
    });

    const result = await run();

    expect(renewLease.mock.calls.map(c => c[2].newEndDate)).toEqual(['2026-06-30', '2026-09-30', '2026-12-31']);
    expect(toIsoDay(l.end_date)).toBe('2026-12-31');
    expect(result.renewed).toBe(1);
    expect(notifyLeaseManagers.mock.calls[0][0].metadata).toMatchObject({ periods: 3, newEndDate: '2026-12-31' });
    // Relu avant chaque période (une lecture initiale + une après chaque reconduction).
    const reads = leaseDelegate.findFirst.mock.calls.filter(c => c[0].where.id === l.id).length;
    expect(reads).toBe(4);
  });

  it('rattrapage plafonné à 24 périodes par passe, repris au passage suivant', async () => {
    const l = lease({
      start_date: new Date('2023-01-01T00:00:00Z'),
      end_date: new Date('2023-01-31T00:00:00Z'),
      duration_months: 1,
      renewal_term_months: 1
    });
    await run();
    expect(renewLease).toHaveBeenCalledTimes(MAX_RENEWALS_PER_PASS);
    expect(l.end_date < TODAY).toBe(true);
    expect(loggerWarn).toHaveBeenCalledWith('Lease terms: catch-up cap reached, continues next run', expect.anything());
  });

  it('remet à null un blocage précédent quand la reconduction passe enfin', async () => {
    const l = lease({ auto_renewal_blocked_reason: 'OVERLAP', auto_renewal_blocked_at: new Date('2026-12-01') });
    await run();
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(l.auto_renewal_blocked_reason).toBeNull();
    expect(l.auto_renewal_blocked_at).toBeNull();
  });

  it('ne reconduit pas un bail SUSPENDED ni un bail portant une résiliation', async () => {
    lease({ status: 'SUSPENDED' });
    const terminated = lease();
    db.events.push({
      tenantId: T,
      leaseId: terminated.id,
      type: 'TERMINATION',
      effectiveDate: new Date('2027-01-31T12:00:00Z')
    });
    await run();
    expect(renewLease).not.toHaveBeenCalled();
  });
});

// --------------------------------------------------------------------------
// H3 : bail échu non reconductible
// --------------------------------------------------------------------------
describe('bail échu non reconductible (H3, critère 4)', () => {
  it.each(['EXPRESS_AGREEMENT', 'NON_RENEWABLE', null])(
    'renewal_mode %s : jamais reconduit, aucune écriture, jamais ENDED',
    async mode => {
      const l = lease({ renewal_mode: mode, end_date: new Date('2026-06-30T00:00:00Z') });
      const result = await run();
      expect(renewLease).not.toHaveBeenCalled();
      expect(leaseWrites()).toBe(0);
      expect(l.status).toBe('ACTIVE');
      expect(l.auto_renewal_blocked_reason).toBeNull();
      expect(notifyLeaseManagers).not.toHaveBeenCalled();
      expect(result).toEqual({ count: 0, renewed: 0, ended: 0, blocked: 0 });
    }
  );
});

// --------------------------------------------------------------------------
// Blocages
// --------------------------------------------------------------------------
describe('blocages de la reconduction', () => {
  it('chevauchement (H39) : OVERLAP, bail laissé ACTIVE, alerte une seule fois', async () => {
    const l = lease();
    renewLease.mockRejectedValue(overlapError());

    const first = await run();

    expect(first).toEqual({ count: 1, renewed: 0, ended: 0, blocked: 1 });
    expect(l.auto_renewal_blocked_reason).toBe('OVERLAP');
    expect(l.auto_renewal_blocked_at).toBeInstanceOf(Date);
    expect(l.status).toBe('ACTIVE');
    expect(toIsoDay(l.end_date)).toBe('2026-12-13');
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
    expect(notifyLeaseManagers.mock.calls[0][0]).toMatchObject({
      leaseId: l.id,
      metadata: { kind: 'AUTO_RENEWAL_BLOCKED', reason: 'OVERLAP', endDate: '2026-12-13' }
    });
    expect(markers.has(`${l.id}::2026-12-13::BLOCKED_OVERLAP`)).toBe(true);

    const blockedAt = l.auto_renewal_blocked_at;
    const writesAfterFirst = leaseWrites();
    const second = await run();

    expect(second).toEqual({ count: 0, renewed: 0, ended: 0, blocked: 0 });
    expect(leaseWrites()).toBe(writesAfterFirst);
    expect(l.auto_renewal_blocked_at).toBe(blockedAt);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
    // Retenté chaque jour : l'autre bail a pu se terminer entre-temps.
    expect(renewLease).toHaveBeenCalledTimes(2);
  });

  it('chevauchement après une période rattrapée : périodes gardées, OVERLAP posé sur le terme atteint', async () => {
    const l = lease({
      start_date: new Date('2026-01-01T00:00:00Z'),
      end_date: new Date('2026-03-31T00:00:00Z'),
      duration_months: 3,
      renewal_term_months: 3
    });
    renewLease.mockImplementationOnce(async (_t: string, id: string, body: { newEndDate: string }) => {
      db.leases.find(r => r.id === id)!.end_date = new Date(`${body.newEndDate}T12:00:00Z`);
    });
    renewLease.mockRejectedValueOnce(overlapError());

    const result = await run();

    expect(result).toEqual({ count: 2, renewed: 1, ended: 0, blocked: 1 });
    expect(l.auto_renewal_blocked_reason).toBe('OVERLAP');
    expect(markers.has(`${l.id}::2026-06-30::BLOCKED_OVERLAP`)).toBe(true);
  });

  it('réglage autoTacitRenewal coupé : AUTO_RENEWAL_DISABLED sans appeler renewLease', async () => {
    autoTacitRenewal = false;
    const l = lease();
    const result = await run();
    expect(renewLease).not.toHaveBeenCalled();
    expect(l.auto_renewal_blocked_reason).toBe('AUTO_RENEWAL_DISABLED');
    expect(result.blocked).toBe(1);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
  });

  it('congé non tardif en cours : PENDING_NOTICE', async () => {
    const l = lease();
    db.notices.push({
      tenantId: T,
      leaseId: l.id,
      kind: 'LANDLORD_NOTICE',
      reason: 'SALE',
      status: 'NOTIFIED',
      withdrawnAt: null,
      isLate: false
    });
    await run();
    expect(renewLease).not.toHaveBeenCalled();
    expect(l.auto_renewal_blocked_reason).toBe('PENDING_NOTICE');
  });

  it('préavis contesté non tardif : PENDING_NOTICE aussi', async () => {
    const l = lease();
    db.notices.push({
      tenantId: T,
      leaseId: l.id,
      kind: 'TENANT_NOTICE',
      reason: 'TENANT_DEPARTURE',
      status: 'CONTESTED',
      withdrawnAt: null,
      isLate: false
    });
    await run();
    expect(l.auto_renewal_blocked_reason).toBe('PENDING_NOTICE');
  });

  it('préavis du locataire tardif : pas de reconduction, PENDING_NOTICE et alerte', async () => {
    const l = lease();
    db.notices.push({
      tenantId: T,
      leaseId: l.id,
      kind: 'TENANT_NOTICE',
      reason: 'TENANT_DEPARTURE',
      status: 'NOTIFIED',
      withdrawnAt: null,
      isLate: true
    });
    const result = await run();
    expect(renewLease).not.toHaveBeenCalled();
    expect(l.auto_renewal_blocked_reason).toBe('PENDING_NOTICE');
    expect(result.blocked).toBe(1);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(1);
  });

  it('congé du bailleur tardif : pas de reconduction', async () => {
    const l = lease();
    db.notices.push({
      tenantId: T,
      leaseId: l.id,
      kind: 'LANDLORD_NOTICE',
      reason: 'SALE',
      status: 'NOTIFIED',
      withdrawnAt: null,
      isLate: true
    });
    await run();
    expect(renewLease).not.toHaveBeenCalled();
    expect(l.auto_renewal_blocked_reason).toBe('PENDING_NOTICE');
  });

  it('congé retiré : reconduction rattrapée au passage suivant et blocage effacé', async () => {
    const l = lease();
    const notice = {
      tenantId: T,
      leaseId: l.id,
      kind: 'TENANT_NOTICE',
      reason: 'TENANT_DEPARTURE',
      status: 'NOTIFIED',
      withdrawnAt: null as Date | null,
      isLate: true
    };
    db.notices.push(notice);
    await run();
    expect(l.auto_renewal_blocked_reason).toBe('PENDING_NOTICE');
    expect(renewLease).not.toHaveBeenCalled();

    notice.status = 'WITHDRAWN';
    notice.withdrawnAt = new Date();
    const result = await run();
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(result.renewed).toBe(1);
    expect(l.auto_renewal_blocked_reason).toBeNull();
  });

  it('congé retiré ou demande de renouvellement : la reconduction a lieu', async () => {
    const withdrawn = lease();
    const request = lease();
    db.notices.push(
      {
        tenantId: T,
        leaseId: withdrawn.id,
        kind: 'LANDLORD_NOTICE',
        status: 'WITHDRAWN',
        withdrawnAt: new Date(),
        isLate: false
      },
      {
        tenantId: T,
        leaseId: request.id,
        kind: 'RENEWAL_REQUEST',
        status: 'NOTIFIED',
        withdrawnAt: null,
        isLate: false
      }
    );
    const result = await run();
    expect(renewLease).toHaveBeenCalledTimes(2);
    expect(result.renewed).toBe(2);
    expect(result.blocked).toBe(0);
  });

  it('un congé d’une autre agence ne bloque pas', async () => {
    const l = lease();
    db.notices.push({
      tenantId: OTHER,
      leaseId: l.id,
      kind: 'LANDLORD_NOTICE',
      status: 'NOTIFIED',
      withdrawnAt: null,
      isLate: false
    });
    await run();
    expect(renewLease).toHaveBeenCalledTimes(1);
  });

  it('la raison change : une seule nouvelle écriture et une nouvelle alerte', async () => {
    autoTacitRenewal = false;
    const l = lease();
    await run();
    autoTacitRenewal = true;
    db.notices.push({
      tenantId: T,
      leaseId: l.id,
      kind: 'LANDLORD_NOTICE',
      status: 'NOTIFIED',
      withdrawnAt: null,
      isLate: false
    });
    const result = await run();
    expect(l.auto_renewal_blocked_reason).toBe('PENDING_NOTICE');
    expect(result.blocked).toBe(1);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(2);
  });

  it('sans destinataire, aucune marque n’est posée : l’alerte est retentée au passage suivant', async () => {
    notifyLeaseManagers.mockResolvedValue({ recipients: 0, notified: 0 });
    const l = lease();
    renewLease.mockRejectedValue(overlapError());
    await run();
    await run();
    expect(markers.size).toBe(0);
    expect(notifyLeaseManagers).toHaveBeenCalledTimes(2);
    expect(l.auto_renewal_blocked_reason).toBe('OVERLAP');
  });
});

// --------------------------------------------------------------------------
// Correction 1 + H4 : bail résilié arrivé à sa fin
// --------------------------------------------------------------------------
describe('fin effective d’un bail résilié (correction 1, H4, critère 6)', () => {
  function terminated(effectiveDate: string, overrides: Row = {}) {
    const l = lease({ renewal_mode: 'EXPRESS_AGREEMENT', end_date: new Date(effectiveDate), ...overrides });
    db.events.push({
      tenantId: l.tenant_id,
      leaseId: l.id,
      type: 'TERMINATION',
      effectiveDate: new Date(effectiveDate)
    });
    return l;
  }

  it('résiliation effective aujourd’hui (midi UTC) : ENDED, lots resynchronisés, bien NON libéré', async () => {
    const l = terminated('2026-12-14T12:00:00Z');
    const result = await run();
    expect(l.status).toBe('ENDED');
    expect(result).toEqual({ count: 1, renewed: 0, ended: 1, blocked: 0 });
    expect(syncLotActivationsTx).toHaveBeenCalledWith(
      expect.anything(),
      T,
      { propertyIds: [l.property_id] },
      { actorUserId: null, reason: 'LEASE_ENDED' }
    );
    expect(updatePropertyStatus).not.toHaveBeenCalled();
    expect(assertLeaseWritable).toHaveBeenCalledWith(expect.anything(), T, l.id);
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: T,
        actorType: 'SYSTEM',
        actionKey: 'RENTAL_LEASE_STATUS_UPDATED',
        entityId: l.id,
        changes: { status: { before: 'ACTIVE', after: 'ENDED' } }
      })
    );
    expect(renewLease).not.toHaveBeenCalled();
  });

  it('bail SUSPENDED résilié hier : ENDED', async () => {
    const l = terminated('2026-12-13T12:00:00Z', { status: 'SUSPENDED' });
    await run();
    expect(l.status).toBe('ENDED');
  });

  it('résiliation future : bail inchangé', async () => {
    const l = terminated('2026-12-15T12:00:00Z');
    const result = await run();
    expect(l.status).toBe('ACTIVE');
    expect(result.ended).toBe(0);
    expect(syncLotActivationsTx).not.toHaveBeenCalled();
  });

  it('idempotence : une deuxième passe ne retermine pas le bail', async () => {
    terminated('2026-12-14T12:00:00Z');
    await run();
    const second = await run();
    expect(second.ended).toBe(0);
    expect(syncLotActivationsTx).toHaveBeenCalledTimes(1);
  });
});

// --------------------------------------------------------------------------
// Robustesse, clôture, isolation
// --------------------------------------------------------------------------
describe('robustesse et isolation', () => {
  it('un bail clos n’est jamais touché (résilié comme tacite)', async () => {
    const closed = lease({ closed_at: new Date('2026-12-01') });
    const closedTerminated = lease({ closed_at: new Date('2026-12-01') });
    db.events.push({
      tenantId: T,
      leaseId: closedTerminated.id,
      type: 'TERMINATION',
      effectiveDate: new Date('2026-12-01T12:00:00Z')
    });
    await run();
    expect(renewLease).not.toHaveBeenCalled();
    expect(closedTerminated.status).toBe('ACTIVE');
    expect(closed.auto_renewal_blocked_reason).toBeNull();
    expect(leaseWrites()).toBe(0);
  });

  it('une erreur sur un bail n’empêche pas les suivants', async () => {
    const broken = lease();
    const fine = lease();
    renewLease.mockImplementationOnce(async () => {
      throw new Error('boom');
    });
    const result = await run();
    expect(renewLease).toHaveBeenCalledTimes(2);
    expect(result.renewed).toBe(1);
    expect(toIsoDay(fine.end_date)).toBe('2027-12-13');
    expect(broken.auto_renewal_blocked_reason).toBeNull();
    expect(loggerError).toHaveBeenCalledWith(
      'Lease terms: tacit renewal failed',
      expect.objectContaining({ tenantId: T, leaseId: broken.id, error: 'boom' })
    );
  });

  it('un refus 409 qui n’est pas un chevauchement n’est pas pris pour OVERLAP', async () => {
    const l = lease();
    renewLease.mockRejectedValue(conflict('Ce bail est résilié : il ne se renouvelle plus.'));
    const result = await run();
    expect(result.blocked).toBe(0);
    expect(l.auto_renewal_blocked_reason).toBeNull();
    expect(loggerError).toHaveBeenCalled();
  });

  it('les baux d’une autre agence ne sont jamais lus ni modifiés', async () => {
    const foreign = lease({ tenant_id: OTHER });
    const foreignTerminated = lease({ tenant_id: OTHER });
    db.events.push({
      tenantId: OTHER,
      leaseId: foreignTerminated.id,
      type: 'TERMINATION',
      effectiveDate: new Date('2026-12-01T12:00:00Z')
    });
    lease();
    await run();
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(renewLease.mock.calls[0][0]).toBe(T);
    expect(toIsoDay(foreign.end_date)).toBe('2026-12-13');
    expect(foreignTerminated.status).toBe('ACTIVE');
  });

  it('chaque requête porte le filtre de l’agence', async () => {
    autoTacitRenewal = true;
    const l = lease();
    lease({ auto_renewal_blocked_reason: 'OVERLAP', end_date: new Date('2027-06-30T00:00:00Z') });
    db.notices.push({
      tenantId: T,
      leaseId: l.id,
      kind: 'LANDLORD_NOTICE',
      status: 'NOTIFIED',
      withdrawnAt: null,
      isLate: false
    });
    const t2 = lease({ renewal_mode: 'EXPRESS_AGREEMENT' });
    db.events.push({
      tenantId: T,
      leaseId: t2.id,
      type: 'TERMINATION',
      effectiveDate: new Date('2026-12-14T12:00:00Z')
    });
    await run();
    expect(wheres.length).toBeGreaterThan(5);
    for (const { model, where } of wheres) {
      const tenant = where.tenant_id ?? where.tenantId;
      expect({ model, tenant }).toEqual({ model, tenant: T });
      if (where.events) {
        const rel = where.events.some ?? where.events.none;
        expect({ model, relTenant: rel.tenantId }).toEqual({ model, relTenant: T });
      }
    }
  });

  it('lit les baux par lots de 100, par id croissant (curseur id > dernier id)', async () => {
    for (let i = 0; i < 205; i += 1) lease({ renewal_mode: 'NON_RENEWABLE' });
    for (let i = 0; i < 101; i += 1) lease();
    const result = await run();
    expect(result.renewed).toBe(101);
    const tacitPages = leaseDelegate.findMany.mock.calls
      .map(c => c[0])
      .filter(args => args.where.renewal_mode === 'TACIT');
    // 101 candidats : une page pleine, puis une page qui repart après le dernier id lu.
    expect(tacitPages.length).toBe(2);
    expect(tacitPages[0]).toMatchObject({ take: 100, orderBy: { id: 'asc' } });
    expect(tacitPages[1].where.id).toEqual({ gt: 'lease-305' });
  });

  it('retire un blocage périmé quand le terme n’est plus dépassé (renouvelé à la main)', async () => {
    const l = lease({ auto_renewal_blocked_reason: 'OVERLAP', end_date: new Date('2027-06-30T00:00:00Z') });
    const result = await run();
    expect(l.auto_renewal_blocked_reason).toBeNull();
    expect(result.count).toBe(0);
  });
});

describe('isLeaseOverlapConflict', () => {
  it('reconnaît la ConflictError de assertNoLeaseOverlapTx, et elle seule', () => {
    expect(isLeaseOverlapConflict(overlapError())).toBe(true);
    expect(isLeaseOverlapConflict(conflict('Ce bail est annulé.'))).toBe(false);
    expect(
      isLeaseOverlapConflict(new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED'))
    ).toBe(false);
    expect(isLeaseOverlapConflict(new Error('Ce bien a déjà un bail en cours sur cette période.'))).toBe(false);
  });
});

// --------------------------------------------------------------------------
// manager-notify (module réel, Prisma et notify simulés)
// --------------------------------------------------------------------------
describe('manager-notify', () => {
  const real = jest.requireActual(
    '../../src/lib/lease-endings/manager-notify'
  ) as typeof import('../../src/lib/lease-endings/manager-notify');

  beforeEach(() => {
    prismaMock.leaseManagementTerms = { findFirst: jest.fn() };
    prismaMock.rentalLease = { findFirst: jest.fn().mockResolvedValue({ created_by_user_id: null }) };
    prismaMock.user = { findFirst: jest.fn(), findMany: jest.fn() };
    prismaMock.role = { findUnique: jest.fn().mockResolvedValue({ id: 'role-admin' }) };
    prismaMock.userRole = { findMany: jest.fn() };
    notify.mockResolvedValue({ notifications: [{ id: 'n1', recipientLabel: 'x', status: 'SENT' }] });
  });

  it('le gestionnaire du bail, membre actif, est le seul destinataire', async () => {
    prismaMock.leaseManagementTerms.findFirst.mockResolvedValue({ agentUserId: 'agent-1' });
    prismaMock.user.findFirst.mockResolvedValue({ id: 'agent-1' });
    expect(await real.resolveLeaseManagerRecipients(T, 'lease-x')).toEqual([{ userId: 'agent-1' }]);
    expect(prismaMock.leaseManagementTerms.findFirst.mock.calls[0][0].where).toEqual({
      tenantId: T,
      leaseId: 'lease-x'
    });
    expect(prismaMock.user.findFirst.mock.calls[0][0].where).toEqual({
      id: 'agent-1',
      isActive: true,
      memberships: { some: { tenantId: T, status: 'ACTIVE' } }
    });
    expect(prismaMock.userRole.findMany).not.toHaveBeenCalled();
  });

  it('sans gestionnaire actif : les administrateurs actifs de l’agence, 10 au plus', async () => {
    prismaMock.leaseManagementTerms.findFirst.mockResolvedValue({ agentUserId: 'gone' });
    prismaMock.user.findFirst.mockResolvedValue(null);
    prismaMock.userRole.findMany.mockResolvedValue([{ userId: 'a1' }, { userId: 'a2' }, { userId: 'a1' }]);
    prismaMock.user.findMany.mockResolvedValue([{ id: 'a1' }, { id: 'a2' }]);
    expect(await real.resolveLeaseManagerRecipients(T, 'lease-x')).toEqual([{ userId: 'a1' }, { userId: 'a2' }]);
    expect(prismaMock.userRole.findMany.mock.calls[0][0].where).toEqual({ tenantId: T, roleId: 'role-admin' });
    expect(prismaMock.user.findMany.mock.calls[0][0]).toMatchObject({
      where: { id: { in: ['a1', 'a2'] }, isActive: true, memberships: { some: { tenantId: T, status: 'ACTIVE' } } },
      take: real.MAX_ADMIN_RECIPIENTS
    });
    expect(real.MAX_ADMIN_RECIPIENTS).toBe(10);
  });

  it('envoie LEASE_ENDING_MANAGER_ALERT en IN_APP seul, lien relatif vers la fiche du bail', async () => {
    prismaMock.leaseManagementTerms.findFirst.mockResolvedValue({ agentUserId: 'agent-1' });
    prismaMock.user.findFirst.mockResolvedValue({ id: 'agent-1' });
    const result = await real.notifyLeaseManagers({ tenantId: T, leaseId: 'lease-x', title: 'Titre', body: 'Corps' });
    expect(result).toEqual({ recipients: 1, notified: 1 });
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: T,
        recipients: [{ userId: 'agent-1' }],
        key: 'LEASE_ENDING_MANAGER_ALERT',
        channels: ['IN_APP'],
        link: `/tenant/${T}/rental/leases/lease-x`,
        relatedEntity: { type: 'RentalLease', id: 'lease-x' }
      })
    );
  });

  it('ne lève jamais : une erreur de lecture est journalisée', async () => {
    prismaMock.leaseManagementTerms.findFirst.mockRejectedValue(new Error('db down'));
    await expect(real.notifyLeaseManagers({ tenantId: T, leaseId: 'lease-x', title: 'a', body: 'b' })).resolves.toEqual(
      {
        recipients: 0,
        notified: 0
      }
    );
    expect(loggerError).toHaveBeenCalledWith('Lease endings: manager notification failed', expect.anything());
    expect(notify).not.toHaveBeenCalled();
  });

  it('personne à prévenir : aucun envoi', async () => {
    prismaMock.leaseManagementTerms.findFirst.mockResolvedValue(null);
    prismaMock.userRole.findMany.mockResolvedValue([]);
    expect(await real.notifyLeaseManagers({ tenantId: T, leaseId: 'lease-x', title: 'a', body: 'b' })).toEqual({
      recipients: 0,
      notified: 0
    });
    expect(notify).not.toHaveBeenCalled();
  });
});
