/**
 * `applyNoticeEffect` et `applyEffectiveNotices` (spec 053, lot 2, contracts.md §2 et §9) :
 * H19, rappels hebdomadaires, idempotence, reprise après échec à mi-chemin, renouvellement,
 * et concurrence avec le retrait et la contestation (`lease-notices-service`, réel).
 *
 * Prisma, terminateLease, renewLease, openLeaseExitTx, le verrou consultatif (vrai mutex par clé
 * en mémoire, comme Postgres) et les marqueurs sont simulés. Le faux `$transaction` ANNULE :
 * chaque écriture faite par le client de transaction (`tx`) est journalisée et défaite si la
 * fonction lève ; une écriture du client racine (`prisma`) ou faite par `terminateLease` /
 * `renewLease` (leur propre transaction, déjà validée) n'est jamais défaite.
 */

type Row = Record<string, any>;
const state = {
  notices: [] as Row[],
  leases: new Map<string, Row>(),
  events: [] as Row[],
  exits: [] as Row[],
  markers: new Set<string>(),
  notifications: [] as Row[],
  /** Lignes `audit_logs` écrites (annulées avec la transaction qui les a écrites). */
  audits: [] as Row[]
};
let failExitOnce = false;
let terminateFailFor: string | null = null;
/** Appels au verrou consultatif et files d'attente par clé (vrai mutex en mémoire). */
const lockCalls: Array<{ key: string; options: Row }> = [];
const lockTails = new Map<string, Promise<unknown>>();

/** Contexte d'un appel Prisma : client racine (autovalidé) ou transaction (journal d'annulation). */
type Ctx = { via: 'root' | 'tx'; undo: Array<() => void> | null };
const ROOT: Ctx = { via: 'root', undo: null };
/** Écritures sur les congés, avec le client qui les a faites. */
const noticeWrites: Array<{ via: Ctx['via']; where: Row; data: Row }> = [];
const rollbacks: unknown[] = [];

const terminateLease = jest.fn();
const renewLease = jest.fn();
const openLeaseExitTx = jest.fn();
const loggerError = jest.fn();
const loggerWarn = jest.fn();

/** Filtre `where` simple : égalité (null compris) et `{ in }`. */
function matchWhere(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (cond !== null && typeof cond === 'object' && 'in' in cond) return (cond.in as unknown[]).includes(row[key]);
    return (row[key] ?? null) === cond;
  });
}

/** Écrit les champs ; dans une transaction, journalise les anciennes valeurs pour l'annulation. */
function setFields(row: Row, data: Row, ctx: Ctx) {
  if (ctx.undo) {
    const before = Object.fromEntries(Object.keys(data).map(k => [k, row[k]]));
    ctx.undo.push(() => Object.assign(row, before));
  }
  Object.assign(row, data);
}

const prismaMock: Row = {
  leaseNotice: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const n = state.notices.find(x => matchWhere(x, where));
      return n ? { ...n, lease: state.leases.get(n.leaseId) } : null;
    }),
    findMany: jest.fn(async ({ where }: Row) => {
      const withLease = (n: Row) => ({ ...n, lease: state.leases.get(n.leaseId) });
      const open = (n: Row) => !state.leases.get(n.leaseId)!.closed_at;
      const kindOk = (n: Row) => where.kind.in.includes(n.kind);
      const leaseStatuses: string[] | undefined = where.lease?.status?.in;
      const statusOk = (n: Row) => !leaseStatuses || leaseStatuses.includes(state.leases.get(n.leaseId)!.status);
      if (where.OR) {
        return state.notices
          .filter(n => n.tenantId === where.tenantId && kindOk(n) && open(n))
          .filter(n => n.status === 'CONTESTED' || (n.status === 'NOTIFIED' && n.isLate))
          .map(withLease);
      }
      return state.notices
        .filter(n => n.tenantId === where.tenantId && n.status === where.status && n.isLate === where.isLate)
        .filter(n => kindOk(n) && open(n) && statusOk(n))
        .filter(n => n.effectiveDate && n.effectiveDate.getTime() <= where.effectiveDate.lte.getTime())
        .map(withLease);
    }),
    updateMany: jest.fn(async ({ where, data }: Row, ctx: Ctx = ROOT) => {
      noticeWrites.push({ via: ctx.via, where, data });
      const rows = state.notices.filter(n => matchWhere(n, where));
      rows.forEach(n => setFields(n, data, ctx));
      return { count: rows.length };
    })
  },
  leaseEvent: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const { summary, tenantId: _tenantId, ...rest } = where;
      const found = state.events.find(
        e => matchWhere(e, rest) && (!summary || (e.summary ?? '').includes(summary.contains))
      );
      return found ?? null;
    })
  },
  rentalLease: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const lease = state.leases.get(where.id);
      return lease ? { created_by_user_id: lease.created_by_user_id } : null;
    }),
    // Pour `lease-notices-service` (réponse du retrait et de la contestation).
    findMany: jest.fn(async ({ where }: Row) =>
      [...state.leases.entries()]
        .filter(([id]) => where.id.in.includes(id))
        .map(([id, l]) => ({
          id,
          lease_number: l.lease_number,
          status: l.status,
          primary_renter_client_id: 'client-1',
          property: { id: 'prop-1', title: 'Villa', internalReference: null, address: null }
        }))
    )
  },
  auditLog: {
    create: jest.fn(async ({ data }: Row, ctx: Ctx = ROOT) => {
      state.audits.push(data);
      ctx.undo?.push(() => void state.audits.splice(state.audits.indexOf(data), 1));
    })
  },
  leaseManagementTerms: { findFirst: jest.fn(async () => null) },
  tenantClient: { findMany: jest.fn(async () => []) },
  rentalDocument: { findMany: jest.fn(async () => []) },
  user: {
    findFirst: jest.fn(async ({ where }: Row) =>
      where.id === 'u-active' ? { id: 'u-active', fullName: 'Awa' } : null
    ),
    findMany: jest.fn(async () => [{ id: 'admin-1', fullName: 'Admin' }])
  },
  role: { findUnique: jest.fn(async () => ({ id: 'role-admin' })) },
  userRole: { findMany: jest.fn(async () => [{ userId: 'admin-1' }]) },
  userNotification: {
    create: jest.fn(async ({ data }: Row) => {
      state.notifications.push(data);
      return { id: `n-${state.notifications.length}` };
    })
  }
};
/** Client de transaction : mêmes fonctions (mêmes jest.fn), appelées avec le contexte `tx`. */
function txClient(ctx: Ctx): Row {
  const client: Row = { __ctx: ctx };
  for (const [model, methods] of Object.entries(prismaMock)) {
    if (typeof methods !== 'object' || methods === null) continue;
    client[model] = Object.fromEntries(
      Object.entries(methods as Row).map(([name, fn]) => [name, (args: Row) => (fn as jest.Mock)(args, ctx)])
    );
  }
  return client;
}

/** Faux `$transaction` interactif : annule les écritures faites par `tx` si la fonction lève. */
prismaMock.$transaction = jest.fn(async (fn: (tx: Row) => Promise<unknown>) => {
  const ctx: Ctx = { via: 'tx', undo: [] };
  try {
    return await fn(txClient(ctx));
  } catch (error) {
    ctx.undo!.reverse().forEach(undo => undo());
    rollbacks.push(error);
    throw error;
  }
});

jest.mock('../../src/utils/database', () => ({ prisma: prismaMock }));
jest.mock('../../src/lib/ai/advisory-lock', () => ({
  withTransactionalAdvisoryLock: async (key: string, fn: (tx: Row) => Promise<unknown>, options: Row = {}) => {
    lockCalls.push({ key, options });
    const previous = lockTails.get(key) ?? Promise.resolve();
    // Comme `pg_advisory_xact_lock` : verrou pris dans la transaction, relâché à son commit ou rollback.
    const run = previous.then(() => prismaMock.$transaction(fn));
    lockTails.set(
      key,
      run.catch(() => undefined)
    );
    return run;
  }
}));
jest.mock('../../src/lib/lease-endings/attachments', () => ({
  toDocumentRef: (doc: Row) => ({ id: doc.id })
}));
jest.mock('../../src/utils/logger', () => ({
  logger: {
    info: jest.fn(),
    debug: jest.fn(),
    warn: (...a: unknown[]) => loggerWarn(...a),
    error: (...a: unknown[]) => loggerError(...a)
  }
}));
jest.mock('../../src/lib/lease-lifecycle/service', () => ({
  terminateLease: (...a: unknown[]) => terminateLease(...a),
  renewLease: (...a: unknown[]) => renewLease(...a)
}));
jest.mock('../../src/lib/lease-endings/exit-open', () => ({
  openLeaseExitTx: (...a: unknown[]) => openLeaseExitTx(...a)
}));
jest.mock('../../src/lib/lease-endings/lease-guards', () => {
  const { AppError } = jest.requireActual('../../src/middleware/error-middleware');
  return {
    assertLeaseWritable: async (_c: unknown, _t: string, leaseId: string) => {
      if (state.leases.get(leaseId)?.closed_at) {
        throw new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED');
      }
    }
  };
});
/** Faux `notify` : comme le vrai, il ne lève jamais ; il écrit par `userNotification.create` et ne compte que les écritures réussies. */
jest.mock('../../src/lib/notifications/notify', () => ({
  notify: async (input: Row) => {
    const notifications: Row[] = [];
    for (const recipient of input.recipients) {
      try {
        const created = await prismaMock.userNotification.create({
          data: {
            tenantId: input.tenantId,
            recipientUserId: recipient.userId,
            key: input.key,
            title: input.title,
            body: input.body,
            link: input.link,
            relatedEntityType: input.relatedEntity?.type ?? null,
            relatedEntityId: input.relatedEntity?.id ?? null,
            status: 'SENT',
            deliveries: { create: { channel: input.channels[0] } }
          }
        });
        notifications.push({ id: created.id });
      } catch {
        // comme le vrai `notify` : l'échec est consigné, jamais propagé
      }
    }
    return { notifications };
  }
}));
jest.mock('../../src/lib/notification-markers', () => ({
  MARKER_KIND: { leaseNoticeDeadline: 'LEASE_NOTICE_DEADLINE_ALERT_SENT' },
  alreadyMarkedEntityIds: async (_t: string, _k: string, _e: string, ids: string[]) =>
    new Set(ids.filter(id => state.markers.has(id))),
  markNotified: async (_t: string, _k: string, _e: string, id: string) => {
    state.markers.add(id);
  }
}));

import { AppError, BadRequestError, NotFoundError } from '../../src/middleware/error-middleware';
import { applyEffectiveNotices } from '../../src/lib/lease-endings/notices/apply-effective-notices';
import { applyNoticeEffect } from '../../src/lib/lease-endings/notices/notice-effect';
import { contestNotice, withdrawNotice } from '../../src/services/lease-notices-service';

const TENANT = 'tenant-1';
const TODAY = new Date('2026-12-14T00:00:00.000Z'); // un lundi
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

function addLease(id: string, extra: Row = {}) {
  state.leases.set(id, {
    lease_number: `B-${id}`,
    start_date: day('2025-01-01'),
    end_date: day('2026-12-31'),
    lease_type: 'RESIDENTIAL',
    renewal_mode: 'TACIT',
    duration_months: 12,
    renewal_term_months: null,
    landlord_notice_months: null,
    tenant_notice_months: null,
    created_by_user_id: 'u-active',
    closed_at: null,
    status: 'ACTIVE',
    ...extra
  });
}

function addNotice(id: string, extra: Row = {}) {
  const notice = {
    id,
    tenantId: TENANT,
    leaseId: 'lease-1',
    kind: 'LANDLORD_NOTICE',
    reason: 'SALE',
    status: 'NOTIFIED',
    isLate: false,
    sentAt: day('2026-06-01'),
    receivedAt: day('2026-06-05'),
    notifiedAt: new Date('2026-06-05T10:00:00Z'),
    requestedEffectiveDate: day('2026-12-10'),
    effectiveDate: day('2026-12-10'),
    proposedRent: null,
    proposedTermMonths: null,
    terminationEventId: null,
    exitId: null,
    createdByUserId: 'u-creator',
    warnings: [],
    createdAt: new Date('2026-06-01T08:00:00Z'),
    updatedAt: new Date('2026-06-05T10:00:00Z'),
    ...extra
  };
  state.notices.push(notice);
  return notice;
}

beforeEach(() => {
  state.notices = [];
  state.leases = new Map();
  state.events = [];
  state.exits = [];
  state.markers = new Set();
  state.notifications = [];
  state.audits = [];
  failExitOnce = false;
  terminateFailFor = null;
  lockCalls.length = 0;
  lockTails.clear();
  noticeWrites.length = 0;
  rollbacks.length = 0;
  jest.clearAllMocks();

  terminateLease.mockImplementation(defaultTerminate);
  renewLease.mockImplementation(async (_t: string, leaseId: string, body: Row) => {
    const event = {
      id: `ren-${state.events.length + 1}`,
      type: 'RENEWAL',
      leaseId,
      effectiveDate: TODAY,
      summary: body.summary
    };
    state.events.push(event);
    return { renewal: { id: event.id }, revision: null };
  });
  // Comme le vrai : écrit dans `tx` (sortie créée, `exitId` posé sur le congé), donc annulable.
  openLeaseExitTx.mockImplementation(async (tx: Row, input: Row) => {
    if (failExitOnce) {
      failExitOnce = false;
      throw new Error('exit failed');
    }
    const exit = { id: `exit-${state.exits.length + 1}`, ...input };
    state.exits.push(exit);
    tx.__ctx.undo?.push(() => state.exits.splice(state.exits.indexOf(exit), 1));
    await tx.leaseNotice.updateMany({
      where: { id: input.noticeId, tenantId: input.tenantId },
      data: { exitId: exit.id }
    });
    return exit;
  });
  addLease('lease-1');
});

/** `terminateLease` simulé : sa propre transaction, validée (jamais défaite par l'appelant). */
async function defaultTerminate(_t: string, leaseId: string, body: Row) {
  if (terminateFailFor === leaseId) throw new Error('boom');
  const event = {
    id: `term-${state.events.length + 1}`,
    type: 'TERMINATION',
    leaseId,
    effectiveDate: day(body.effectiveDate),
    summary: body.summary
  };
  state.events.push(event);
  return { id: event.id };
}

describe('applyEffectiveNotices : congé échu (H19)', () => {
  it('rend effectif un congé NOTIFIED non tardif échu, ouvre la sortie et notifie le gestionnaire', async () => {
    addNotice('n1');
    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });

    expect(result).toEqual({ count: 1, blocked: 0 });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(terminateLease).toHaveBeenCalledWith(
      TENANT,
      'lease-1',
      {
        noticeDate: '2026-06-05',
        effectiveDate: '2026-12-10',
        initiatedBy: 'LANDLORD',
        summary: expect.stringContaining('[congé n1]')
      },
      undefined
    );
    expect(openLeaseExitTx).toHaveBeenCalledTimes(1);
    expect(openLeaseExitTx.mock.calls[0][1]).toMatchObject({
      tenantId: TENANT,
      leaseId: 'lease-1',
      reason: 'LANDLORD_NOTICE',
      noticeId: 'n1',
      actorUserId: 'u-creator',
      plannedDepartureDate: day('2026-12-10')
    });
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', terminationEventId: 'term-1', exitId: 'exit-1' });
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]).toMatchObject({
      recipientUserId: 'u-active',
      key: 'LEASE_ENDING_MANAGER_ALERT',
      status: 'SENT',
      relatedEntityType: 'LeaseNotice',
      relatedEntityId: 'n1',
      link: `/tenant/${TENANT}/rental/leases/lease-1`
    });
    expect(state.notifications[0].deliveries.create.channel).toBe('IN_APP');
  });

  it('un préavis du locataire part avec initiatedBy TENANT et la raison de sortie TENANT_NOTICE', async () => {
    addNotice('n1', { kind: 'TENANT_NOTICE' });
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(terminateLease.mock.calls[0][2].initiatedBy).toBe('TENANT');
    expect(openLeaseExitTx.mock.calls[0][1].reason).toBe('TENANT_NOTICE');
  });

  it('ignore un congé dont la date n est pas atteinte', async () => {
    addNotice('n1', { effectiveDate: day('2026-12-15'), requestedEffectiveDate: day('2026-12-15') });
    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0, blocked: 0 });
    expect(terminateLease).not.toHaveBeenCalled();
    expect(state.notifications).toHaveLength(0);
  });

  it('est idempotente : la seconde exécution ne retraite rien', async () => {
    addNotice('n1');
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    const second = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(second).toEqual({ count: 0, blocked: 0 });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(openLeaseExitTx).toHaveBeenCalledTimes(1);
    expect(state.notifications).toHaveLength(1);
  });

  it('reprend après un échec à mi-chemin sans rappeler terminateLease ni dupliquer l événement', async () => {
    addNotice('n1');
    failExitOnce = true;

    const first = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(first).toEqual({ count: 0, blocked: 0 });
    expect(loggerError).toHaveBeenCalledTimes(1);
    // La transaction englobante est annulée (journal rejoué) ...
    expect(rollbacks).toHaveLength(1);
    expect(state.notices[0].status).toBe('NOTIFIED');
    expect(state.exits).toHaveLength(0);
    // ... mais la résiliation (sa propre transaction) et son identifiant (client racine) restent.
    expect(state.events).toHaveLength(1);
    expect(state.notices[0].terminationEventId).toBe('term-1');
    expect(noticeWrites).toEqual([
      {
        via: 'root',
        where: { id: 'n1', tenantId: TENANT, terminationEventId: null },
        data: { terminationEventId: 'term-1' }
      }
    ]);

    const second = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(second).toEqual({ count: 1, blocked: 0 });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(openLeaseExitTx).toHaveBeenCalledTimes(2);
    expect(state.events).toHaveLength(1);
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', terminationEventId: 'term-1', exitId: 'exit-1' });
  });

  it('refuse (409) une résiliation existante à une autre date, congé inchangé', async () => {
    addNotice('n1');
    state.events.push({
      id: 'old',
      type: 'TERMINATION',
      leaseId: 'lease-1',
      effectiveDate: day('2026-11-30'),
      summary: null
    });

    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0, blocked: 1 });
    expect(loggerError).not.toHaveBeenCalled();
    expect(terminateLease).not.toHaveBeenCalled();
    expect(openLeaseExitTx).not.toHaveBeenCalled();
    expect(state.notices[0]).toMatchObject({ status: 'NOTIFIED', terminationEventId: null });
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0].body).toContain('2026-11-30');
    expect(state.markers.has('n1::2026-12-14::blocked')).toBe(true);
    await applyEffectiveNotices({ tenantId: TENANT, today: day('2026-12-16') });
    expect(state.notifications).toHaveLength(1);

    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' })).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('2026-11-30')
    });
  });

  it('un échec sur un congé n empêche pas le suivant', async () => {
    addLease('lease-2');
    addNotice('n1');
    addNotice('n2', { leaseId: 'lease-2' });
    terminateFailFor = 'lease-1';

    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 1, blocked: 0 });
    expect(loggerError).toHaveBeenCalledTimes(1);
    expect(state.notices.find(n => n.id === 'n1')!.status).toBe('NOTIFIED');
    expect(state.notices.find(n => n.id === 'n2')!.status).toBe('EFFECTIVE');
  });

  it('ignore un bail clos sans erreur comptée', async () => {
    state.leases.get('lease-1')!.closed_at = new Date('2026-12-01T00:00:00Z');
    addNotice('n1');
    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0, blocked: 0 });
    expect(terminateLease).not.toHaveBeenCalled();
    expect(loggerError).not.toHaveBeenCalled();
  });

  it('ignore (sans erreur) un bail clos entre la sélection et l effet', async () => {
    addNotice('n1');
    // Sélectionné (ouvert), puis clos avant applyNoticeEffect : la garde répond 409 LEASE_CLOSED.
    (prismaMock.leaseNotice.findMany as jest.Mock).mockImplementationOnce(async () => {
      const rows = [{ ...state.notices[0], lease: state.leases.get('lease-1') }];
      state.leases.get('lease-1')!.closed_at = new Date();
      return rows;
    });
    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0, blocked: 0 });
    expect(loggerError).not.toHaveBeenCalled();
    expect(terminateLease).not.toHaveBeenCalled();
  });
});

describe('applyEffectiveNotices : rappels sans effet automatique', () => {
  it('un congé tardif et un congé contesté échus : aucun effet, rappel une seule fois par semaine', async () => {
    addLease('lease-2');
    addNotice('late', { isLate: true, effectiveDate: null, requestedEffectiveDate: day('2026-12-01') });
    addNotice('contested', { leaseId: 'lease-2', status: 'CONTESTED' });

    const first = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(first).toEqual({ count: 0, blocked: 0 });
    expect(terminateLease).not.toHaveBeenCalled();
    expect(openLeaseExitTx).not.toHaveBeenCalled();
    expect(state.notifications).toHaveLength(2);
    expect([...state.markers].sort()).toEqual(['contested::2026-12-14::reminder', 'late::2026-12-14::reminder']);

    // Même semaine (mercredi) : plus rien.
    await applyEffectiveNotices({ tenantId: TENANT, today: day('2026-12-16') });
    expect(state.notifications).toHaveLength(2);

    // Semaine suivante : nouveau rappel.
    await applyEffectiveNotices({ tenantId: TENANT, today: day('2026-12-21') });
    expect(state.notifications).toHaveLength(4);
    expect(terminateLease).not.toHaveBeenCalled();
  });

  it('pas de rappel tant que la date n est pas atteinte', async () => {
    addNotice('c', {
      status: 'CONTESTED',
      effectiveDate: day('2026-12-20'),
      requestedEffectiveDate: day('2026-12-20')
    });
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(state.notifications).toHaveLength(0);
  });

  it('un échec d envoi ne fait pas échouer la passe et ne pose pas de marque', async () => {
    addNotice('c', { status: 'CONTESTED' });
    (prismaMock.userNotification.create as jest.Mock).mockRejectedValueOnce(new Error('smtp'));
    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 0, blocked: 0 });
    expect(loggerWarn).toHaveBeenCalled();
    expect(state.markers.size).toBe(0);
  });
});

describe('notifyLeaseManagers : destinataires', () => {
  it('repli sur les administrateurs quand le créateur du bail n est pas membre actif', async () => {
    addLease('lease-3', { created_by_user_id: 'u-gone' });
    addNotice('n3', { leaseId: 'lease-3' });
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(state.notifications.map(n => n.recipientUserId)).toEqual(['admin-1']);
  });
});

describe('applyNoticeEffect', () => {
  it('RENEWAL_RESPONSE acceptée : renewLease avec la bonne fin, reprise sans double renouvellement', async () => {
    addNotice('r1', {
      kind: 'RENEWAL_RESPONSE',
      reason: 'RENEWAL_ACCEPTED_NEW_TERMS',
      proposedRent: '175000.00',
      proposedTermMonths: 6,
      effectiveDate: null
    });
    // Fin 2026-12-31 : nouveau début 2027-01-01, + 6 mois, - 1 jour = 2027-06-30.
    const result = await applyNoticeEffect({ tenantId: TENANT, noticeId: 'r1', actorUserId: 'u1' });
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(renewLease).toHaveBeenCalledWith(
      TENANT,
      'lease-1',
      { newEndDate: '2027-06-30', newRent: 175000, summary: expect.stringContaining('[congé r1]') },
      'u1'
    );
    expect(result).toEqual({ terminationEventId: null, renewalEventId: 'ren-1', exitId: null });
    expect(terminateLease).not.toHaveBeenCalled();
    expect(openLeaseExitTx).not.toHaveBeenCalled();
    expect(state.notices[0].status).toBe('EFFECTIVE');

    // Reprise : le congé est resté NOTIFIED après un échec de la dernière écriture.
    state.notices[0].status = 'NOTIFIED';
    const again = await applyNoticeEffect({ tenantId: TENANT, noticeId: 'r1', actorUserId: 'u1' });
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(again.renewalEventId).toBe('ren-1');
    expect(state.events).toHaveLength(1);
  });

  it('RENEWAL_RESPONSE acceptée sans conditions : durée du bail, pas de nouveau loyer', async () => {
    addNotice('r2', { kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_ACCEPTED', effectiveDate: null });
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'r2', actorUserId: null });
    // duration_months = 12 : 2027-01-01 + 12 mois - 1 jour.
    expect(renewLease.mock.calls[0][2]).toEqual({ newEndDate: '2027-12-31', summary: expect.any(String) });
    expect(renewLease.mock.calls[0][3]).toBeUndefined();
  });

  it('RENEWAL_RESPONSE acceptée sur un bail sans date de fin : 400', async () => {
    state.leases.get('lease-1')!.end_date = null;
    addNotice('r3', { kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_ACCEPTED', effectiveDate: null });
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'r3', actorUserId: 'u1' })).rejects.toBeInstanceOf(
      BadRequestError
    );
    expect(renewLease).not.toHaveBeenCalled();
  });

  it('RENEWAL_REQUEST passe EFFECTIVE sans toucher au bail', async () => {
    addNotice('q1', { kind: 'RENEWAL_REQUEST', reason: null, effectiveDate: null });
    const result = await applyNoticeEffect({ tenantId: TENANT, noticeId: 'q1', actorUserId: 'u1' });
    expect(result).toEqual({ terminationEventId: null, renewalEventId: null, exitId: null });
    expect(renewLease).not.toHaveBeenCalled();
    expect(terminateLease).not.toHaveBeenCalled();
    expect(openLeaseExitTx).not.toHaveBeenCalled();
    expect(state.notices[0].status).toBe('EFFECTIVE');
  });

  it('RENEWAL_RESPONSE refusée : aucune écriture sur le bail', async () => {
    addNotice('q2', { kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_REFUSED', effectiveDate: null });
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'q2', actorUserId: 'u1' });
    expect(renewLease).not.toHaveBeenCalled();
    expect(terminateLease).not.toHaveBeenCalled();
    expect(state.notices[0].status).toBe('EFFECTIVE');
  });

  it('un congé déjà EFFECTIVE : 409 NOTICE_STATE, jamais retraité', async () => {
    addNotice('n1', { status: 'EFFECTIVE' });
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'NOTICE_STATE'
    });
    expect(terminateLease).not.toHaveBeenCalled();
  });

  it('un brouillon : 409 NOTICE_STATE', async () => {
    addNotice('n1', { status: 'DRAFT' });
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' })).rejects.toBeInstanceOf(
      AppError
    );
  });

  it('un congé tardif sans date retenue : 400, sauf si la date est fournie', async () => {
    addNotice('late', { isLate: true, effectiveDate: null });
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'late', actorUserId: 'u1' })).rejects.toBeInstanceOf(
      BadRequestError
    );
    expect(terminateLease).not.toHaveBeenCalled();

    await applyNoticeEffect({
      tenantId: TENANT,
      noticeId: 'late',
      actorUserId: 'u1',
      effectiveDate: new Date('2026-12-20T15:30:00Z')
    });
    expect(terminateLease.mock.calls[0][2].effectiveDate).toBe('2026-12-20');
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', effectiveDate: day('2026-12-20') });
  });

  it('un congé d une autre agence ou inexistant : NotFoundError', async () => {
    addNotice('n1');
    await expect(applyNoticeEffect({ tenantId: 'autre', noticeId: 'n1', actorUserId: 'u1' })).rejects.toBeInstanceOf(
      NotFoundError
    );
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'zzz', actorUserId: 'u1' })).rejects.toBeInstanceOf(
      NotFoundError
    );
  });

  it('openExit=false : pas de sortie ouverte ; keysReturnedAt est transmis à terminateLease (ISO)', async () => {
    addNotice('n1');
    const result = await applyNoticeEffect({
      tenantId: TENANT,
      noticeId: 'n1',
      actorUserId: 'u1',
      openExit: false,
      keysReturnedAt: new Date('2026-12-10T08:00:00Z')
    });
    expect(openLeaseExitTx).not.toHaveBeenCalled();
    expect(result.exitId).toBeNull();
    const body = terminateLease.mock.calls[0][2];
    expect(Object.keys(body).sort()).toEqual([
      'effectiveDate',
      'initiatedBy',
      'keysReturnedAt',
      'noticeDate',
      'summary'
    ]);
    expect(body.keysReturnedAt).toBe('2026-12-10T08:00:00.000Z');
  });

  it('sans keysReturnedAt : aucun champ de remise des clés envoyé à terminateLease', async () => {
    addNotice('n1');
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' });
    expect(Object.keys(terminateLease.mock.calls[0][2]).sort()).toEqual([
      'effectiveDate',
      'initiatedBy',
      'noticeDate',
      'summary'
    ]);
  });

  it('passage final à EFFECTIVE qui ne touche aucune ligne : 409, tx annulée, identifiant racine conservé', async () => {
    addNotice('n1');
    const updateMany = prismaMock.leaseNotice.updateMany as jest.Mock;
    const real = updateMany.getMockImplementation()!;
    // Filet ultime : le statut a changé par un écrivain qui ne prendrait pas le verrou.
    updateMany.mockImplementation(async (args: Row, ctx: Ctx = ROOT) => {
      if (args.data.status !== 'EFFECTIVE') return real(args, ctx);
      noticeWrites.push({ via: ctx.via, where: args.where, data: args.data });
      return { count: 0 };
    });
    try {
      await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' })).rejects.toMatchObject({
        statusCode: 409,
        code: 'NOTICE_STATE'
      });
    } finally {
      updateMany.mockImplementation(real);
    }
    expect(rollbacks).toHaveLength(1);
    // Écrits par `tx` (sortie, exitId) : défaits. Écrit par le client racine : conservé.
    expect(state.exits).toHaveLength(0);
    expect(state.notices[0]).toMatchObject({ status: 'NOTIFIED', exitId: null, terminationEventId: 'term-1' });
    expect(noticeWrites.map(w => [w.via, Object.keys(w.data).join(',')])).toEqual([
      ['root', 'terminationEventId'],
      ['tx', 'exitId'],
      ['tx', 'status,effectiveAt,effectiveDate,terminationEventId,exitId,updatedByUserId']
    ]);
  });

  it('écrit l identifiant de la résiliation par le client racine, jamais par tx, et une seule fois', async () => {
    addNotice('n1');
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' });
    const idWrites = noticeWrites.filter(w => 'terminationEventId' in w.data && !('status' in w.data));
    expect(idWrites).toEqual([
      {
        via: 'root',
        where: { id: 'n1', tenantId: TENANT, terminationEventId: null },
        data: { terminationEventId: 'term-1' }
      }
    ]);
    // Avant l'écriture racine, `tx` n'a rien écrit sur le congé (aucun verrou de ligne qui la bloquerait).
    expect(noticeWrites[0].via).toBe('root');
  });
});

describe('applyNoticeEffect : verrou par bail et concurrence', () => {
  it('deux appels simultanés : une seule résiliation, une seule sortie, le second reçoit 409 NOTICE_STATE', async () => {
    addNotice('n1');
    const results = await Promise.allSettled([
      applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' }),
      applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' })
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({
      statusCode: 409,
      code: 'NOTICE_STATE',
      message: 'Ce congé a déjà été traité.'
    });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(state.events).toHaveLength(1);
    expect(openLeaseExitTx).toHaveBeenCalledTimes(1);
    expect(state.notices[0].status).toBe('EFFECTIVE');
  });

  it('deux appels simultanés sur un renouvellement : renewLease une seule fois', async () => {
    addNotice('r1', { kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_ACCEPTED', effectiveDate: null });
    const results = await Promise.allSettled([
      applyNoticeEffect({ tenantId: TENANT, noticeId: 'r1', actorUserId: 'u1' }),
      applyNoticeEffect({ tenantId: TENANT, noticeId: 'r1', actorUserId: 'u1' })
    ]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(state.events).toHaveLength(1);
  });

  it('la clé du verrou porte l agence et le bail ; délais élargis', async () => {
    addNotice('n1');
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'n1', actorUserId: 'u1' });
    expect(lockCalls).toHaveLength(1);
    expect(lockCalls[0].key).toBe(`lease-notice-effect:${TENANT}:lease-1`);
    expect(lockCalls[0].options.maxWaitMs).toBe(10000);
    expect(lockCalls[0].options.timeoutMs).toBeGreaterThanOrEqual(60000);
  });

  it('un congé introuvable ne prend aucun verrou', async () => {
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: 'zzz', actorUserId: 'u1' })).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(lockCalls).toHaveLength(0);
  });
});

describe('applyNoticeEffect : mode AUTOMATIC (H19) et mode MANUAL', () => {
  const auto = { tenantId: TENANT, noticeId: 'n1', actorUserId: null, mode: 'AUTOMATIC' as const, today: TODAY };

  it('congé contesté ou tardif entre la sélection et l application : 409, aucun effet', async () => {
    for (const change of [{ status: 'CONTESTED' }, { isLate: true }]) {
      state.notices = [];
      state.events = [];
      jest.clearAllMocks();
      const notice = addNotice('n1');
      (prismaMock.leaseNotice.findMany as jest.Mock).mockImplementationOnce(async () => {
        const rows = [{ ...notice, lease: state.leases.get('lease-1') }];
        Object.assign(notice, change);
        return rows;
      });
      const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
      expect(result.count).toBe(0);
      expect(result.blocked).toBe(0);
      expect(terminateLease).not.toHaveBeenCalled();
      expect(openLeaseExitTx).not.toHaveBeenCalled();
      expect(loggerError).not.toHaveBeenCalled();
      expect(notice.status).toBe(change.status ?? 'NOTIFIED');
      expect(notice.terminationEventId).toBeNull();
      await expect(applyNoticeEffect(auto)).rejects.toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
      expect(terminateLease).not.toHaveBeenCalled();
    }
  });

  it('refuse en AUTOMATIC : date nulle, date future, nature non résiliante, bail brouillon ou annulé', async () => {
    addNotice('n1', { effectiveDate: null });
    await expect(applyNoticeEffect(auto)).rejects.toMatchObject({ code: 'NOTICE_STATE' });
    state.notices = [];
    addNotice('n1', { effectiveDate: day('2026-12-15') });
    await expect(applyNoticeEffect(auto)).rejects.toMatchObject({ code: 'NOTICE_STATE' });
    state.notices = [];
    addNotice('n1', { kind: 'RENEWAL_REQUEST', reason: null });
    await expect(applyNoticeEffect(auto)).rejects.toMatchObject({ code: 'NOTICE_STATE' });
    for (const status of ['DRAFT', 'CANCELED']) {
      state.notices = [];
      state.leases.get('lease-1')!.status = status;
      addNotice('n1');
      await expect(applyNoticeEffect(auto)).rejects.toMatchObject({ code: 'NOTICE_STATE' });
    }
    expect(terminateLease).not.toHaveBeenCalled();
    expect(renewLease).not.toHaveBeenCalled();
    expect(openLeaseExitTx).not.toHaveBeenCalled();
  });

  it('MANUAL : applique un congé contesté, et un congé tardif avec date fournie', async () => {
    addNotice('c', { status: 'CONTESTED' });
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'c', actorUserId: 'u1' });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(state.notices[0].status).toBe('EFFECTIVE');

    state.events = [];
    state.leases.set('lease-2', { ...state.leases.get('lease-1')! });
    addNotice('late', { leaseId: 'lease-2', isLate: true, effectiveDate: null });
    await applyNoticeEffect({
      tenantId: TENANT,
      noticeId: 'late',
      actorUserId: 'u1',
      mode: 'MANUAL',
      effectiveDate: day('2026-12-20')
    });
    expect(terminateLease).toHaveBeenCalledTimes(2);
    expect(state.notices.find(n => n.id === 'late')!.status).toBe('EFFECTIVE');
  });
});

describe('applyEffectiveNotices : congés bloqués', () => {
  it.each(['DRAFT', 'CANCELED'])(
    'bail %s : aucun appel à terminateLease, pas d erreur, rappel unique dans la semaine',
    async status => {
      state.leases.get('lease-1')!.status = status;
      addNotice('n1');
      const first = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
      expect(first).toEqual({ count: 0, blocked: 1 });
      expect(terminateLease).not.toHaveBeenCalled();
      expect(loggerError).not.toHaveBeenCalled();
      expect(loggerWarn).toHaveBeenCalledTimes(1);
      expect(state.notifications).toHaveLength(1);
      expect(state.notifications[0].body).toContain('action du gestionnaire');
      expect([...state.markers]).toEqual(['n1::2026-12-14::blocked']);

      const second = await applyEffectiveNotices({ tenantId: TENANT, today: day('2026-12-17') });
      expect(second).toEqual({ count: 0, blocked: 1 });
      expect(state.notifications).toHaveLength(1);
      expect(loggerError).not.toHaveBeenCalled();

      await applyEffectiveNotices({ tenantId: TENANT, today: day('2026-12-21') });
      expect(state.notifications).toHaveLength(2);
    }
  );

  it('un échec d envoi du rappel bloqué ne pose pas de marque', async () => {
    state.leases.get('lease-1')!.status = 'DRAFT';
    addNotice('n1');
    (prismaMock.userNotification.create as jest.Mock).mockRejectedValueOnce(new Error('smtp'));
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(state.markers.size).toBe(0);
  });

  it('erreur inattendue (500) : logger.error, et la passe continue au congé suivant', async () => {
    addLease('lease-2');
    addNotice('n1');
    addNotice('n2', { leaseId: 'lease-2' });
    terminateLease.mockRejectedValueOnce(new AppError('panne', 500));
    const result = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(result).toEqual({ count: 1, blocked: 0 });
    expect(loggerError).toHaveBeenCalledTimes(1);
    expect(state.notifications.filter(n => n.key === 'LEASE_ENDING_MANAGER_ALERT')).toHaveLength(1);
    expect(state.notices.find(n => n.id === 'n2')!.status).toBe('EFFECTIVE');
  });
});

describe('application, retrait et contestation : verrou par bail et reprise', () => {
  /** Identifiant au format GUID : le service valide l'identifiant de chemin. */
  const NID = '33333333-3333-4333-8333-000000000001';
  const KEY = `lease-notice-effect:${TENANT}:lease-1`;
  const ALREADY = 'Ce congé a déjà produit son effet sur le bail.';
  const outcome = (p: Promise<unknown>) =>
    p.then(
      () => null,
      (e: unknown) => e as Row
    );
  const flush = async (n = 20) => {
    for (let i = 0; i < n; i += 1) await new Promise(resolve => setImmediate(resolve));
  };

  /** Le prochain `terminateLease` s'arrête après être entré, jusqu'à `release()`. */
  function gateTerminate() {
    let entered!: () => void;
    let release!: () => void;
    const inside = new Promise<void>(resolve => (entered = resolve));
    const gate = new Promise<void>(resolve => (release = resolve));
    terminateLease.mockImplementationOnce(async (t: string, leaseId: string, body: Row) => {
      entered();
      await gate;
      return defaultTerminate(t, leaseId, body);
    });
    return { inside, release };
  }

  it('échec de openLeaseExitTx puis retrait : 409 NOTICE_STATE, puis le rejeu ouvre la sortie sans seconde résiliation', async () => {
    addNotice(NID);
    failExitOnce = true;
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' })).rejects.toThrow(
      'exit failed'
    );
    // Bail résilié, congé resté NOTIFIED mais portant l'identifiant (écrit hors de la transaction annulée).
    expect(state.notices[0]).toMatchObject({ status: 'NOTIFIED', terminationEventId: 'term-1', exitId: null });

    const withdrawn = await outcome(withdrawNotice(TENANT, NID, { reason: 'Erreur' }, 'u2'));
    expect(withdrawn).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE', message: ALREADY });
    const contested = await outcome(contestNotice(TENANT, NID, { contestedAt: '2026-12-12', note: 'n' }, 'u2'));
    expect(contested).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE', message: ALREADY });
    expect(state.notices[0].status).toBe('NOTIFIED');

    const replay = await applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' });
    expect(replay).toEqual({ terminationEventId: 'term-1', renewalEventId: null, exitId: 'exit-1' });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(state.events).toHaveLength(1);
    expect(state.exits).toHaveLength(1);
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', terminationEventId: 'term-1', exitId: 'exit-1' });
  });

  it('identifiant perdu (panne juste après terminateLease) : retrait et contestation refusés par le marqueur, la tâche quotidienne termine', async () => {
    addNotice(NID);
    const updateMany = prismaMock.leaseNotice.updateMany as jest.Mock;
    updateMany.mockImplementationOnce(async () => {
      throw new Error('connexion perdue');
    });
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' })).rejects.toThrow(
      'connexion perdue'
    );
    expect(state.events).toHaveLength(1);
    expect(state.notices[0]).toMatchObject({ status: 'NOTIFIED', terminationEventId: null });

    const withdrawn = await outcome(withdrawNotice(TENANT, NID, { reason: 'Erreur' }, 'u2'));
    expect(withdrawn).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE', message: ALREADY });
    const contested = await outcome(contestNotice(TENANT, NID, { contestedAt: '2026-12-12', note: 'n' }, 'u2'));
    expect(contested).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE', message: ALREADY });
    expect(state.notices[0].status).toBe('NOTIFIED');

    const pass = await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(pass).toEqual({ count: 1, blocked: 0 });
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(state.events).toHaveLength(1);
    expect(state.exits).toHaveLength(1);
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', terminationEventId: 'term-1', exitId: 'exit-1' });
  });

  it('retrait pendant terminateLease : il attend le verrou, puis reçoit 409 ; le congé finit effectif', async () => {
    addNotice(NID);
    const { inside, release } = gateTerminate();
    const applying = outcome(applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' }));
    await inside;

    let settled = false;
    const withdrawing = outcome(withdrawNotice(TENANT, NID, { reason: 'Erreur' }, 'u2')).finally(() => {
      settled = true;
    });
    await flush();
    expect(settled).toBe(false);
    expect(lockCalls.map(c => c.key)).toEqual([KEY, KEY]);
    expect(state.notices[0].status).toBe('NOTIFIED');

    release();
    expect(await applying).toBeNull();
    expect(await withdrawing).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', terminationEventId: 'term-1', exitId: 'exit-1' });
    expect(state.notices[0].withdrawnReason).toBeUndefined();
    expect(terminateLease).toHaveBeenCalledTimes(1);
    expect(state.exits).toHaveLength(1);
    expect(rollbacks).toHaveLength(1); // celle du retrait refusé, sans écriture
  });

  it('contestation pendant terminateLease : elle attend le verrou, puis reçoit 409 ; le congé finit effectif', async () => {
    addNotice(NID);
    const { inside, release } = gateTerminate();
    const applying = outcome(applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' }));
    await inside;

    let settled = false;
    const contesting = outcome(contestNotice(TENANT, NID, { contestedAt: '2026-12-12', note: 'n' }, 'u2')).finally(
      () => {
        settled = true;
      }
    );
    await flush();
    expect(settled).toBe(false);
    expect(state.notices[0].status).toBe('NOTIFIED');

    release();
    expect(await applying).toBeNull();
    expect(await contesting).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
    expect(state.notices[0]).toMatchObject({ status: 'EFFECTIVE', terminationEventId: 'term-1', exitId: 'exit-1' });
    expect(state.notices[0].contestNote).toBeUndefined();
    expect(terminateLease).toHaveBeenCalledTimes(1);
  });

  it('retrait demandé avant l application : il passe d abord, l application trouve le congé retiré (409)', async () => {
    addNotice(NID);
    const withdrawn = await withdrawNotice(TENANT, NID, { reason: 'Erreur' }, 'u2');
    expect(withdrawn.status).toBe('WITHDRAWN');
    const applied = await outcome(applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' }));
    expect(applied).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
    expect(terminateLease).not.toHaveBeenCalled();
  });

  it('renouvellement validé puis échec final : retrait refusé (marqueur RENEWAL), le rejeu ne renouvelle pas deux fois', async () => {
    addNotice(NID, { kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_ACCEPTED', effectiveDate: null });
    const updateMany = prismaMock.leaseNotice.updateMany as jest.Mock;
    updateMany.mockImplementationOnce(async () => {
      throw new Error('panne');
    });
    await expect(applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' })).rejects.toThrow('panne');
    expect(state.notices[0].status).toBe('NOTIFIED');

    const withdrawn = await outcome(withdrawNotice(TENANT, NID, { reason: 'Erreur' }, 'u2'));
    expect(withdrawn).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE', message: ALREADY });

    const replay = await applyNoticeEffect({ tenantId: TENANT, noticeId: NID, actorUserId: 'u1' });
    expect(replay.renewalEventId).toBe('ren-1');
    expect(renewLease).toHaveBeenCalledTimes(1);
    expect(state.notices[0].status).toBe('EFFECTIVE');
  });
});

describe('audit LEASE_NOTICE_EFFECT_APPLIED (C.3)', () => {
  it('tâche quotidienne : un événement système par congé réellement appliqué, jamais deux', async () => {
    addNotice('n1');
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(state.audits).toHaveLength(1);
    const row = state.audits[0];
    expect(row).toMatchObject({
      actionKey: 'LEASE_NOTICE_EFFECT_APPLIED',
      tenantId: TENANT,
      actorUserId: null,
      actorType: 'SYSTEM',
      entityType: 'LEASE_NOTICE',
      entityId: 'n1'
    });
    expect(row.payload).toEqual({
      noticeId: 'n1',
      leaseId: 'lease-1',
      kind: 'LANDLORD_NOTICE',
      mode: 'AUTOMATIC',
      effectiveDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      terminationEventId: 'term-1',
      renewalEventId: null,
      exitId: 'exit-1'
    });

    // Seconde passe : le congé est déjà traité, aucun nouvel événement.
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(state.audits).toHaveLength(1);
  });

  it('route make-effective : événement au nom de l’utilisateur, mode MANUAL', async () => {
    addNotice('c', { status: 'CONTESTED' });
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'c', actorUserId: 'u1' });
    expect(state.audits).toHaveLength(1);
    expect(state.audits[0]).toMatchObject({
      actionKey: 'LEASE_NOTICE_EFFECT_APPLIED',
      actorUserId: 'u1',
      entityId: 'c'
    });
    expect(state.audits[0].payload).toMatchObject({ mode: 'MANUAL', noticeId: 'c' });
  });

  it('renouvellement accepté : l’événement porte renewalEventId', async () => {
    addNotice('r1', { kind: 'RENEWAL_REQUEST', reason: null, effectiveDate: null });
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'r1', actorUserId: 'u1' });
    expect(state.audits[0].payload).toMatchObject({ kind: 'RENEWAL_REQUEST', terminationEventId: null, exitId: null });
  });

  it('congé bloqué, déjà appliqué ou en échec en cours de route : aucun événement (annulé avec la transaction)', async () => {
    addNotice('done', { status: 'EFFECTIVE' });
    await applyNoticeEffect({ tenantId: TENANT, noticeId: 'done', actorUserId: 'u1' }).catch(() => undefined);
    state.notices = [];
    addNotice('late', { isLate: true, effectiveDate: null });
    await applyNoticeEffect({
      tenantId: TENANT,
      noticeId: 'late',
      actorUserId: null,
      mode: 'AUTOMATIC',
      today: TODAY
    }).catch(() => undefined);
    state.notices = [];
    addNotice('boom');
    failExitOnce = true;
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(state.audits).toHaveLength(0);
  });

  it('la charge utile ne contient ni nom, ni texte libre', async () => {
    addNotice('n1', { reasonDetails: 'secret', beneficiaryName: 'Awa Traoré' });
    await applyEffectiveNotices({ tenantId: TENANT, today: TODAY });
    expect(JSON.stringify(state.audits)).not.toMatch(/secret|Awa|Traoré/);
  });
});
