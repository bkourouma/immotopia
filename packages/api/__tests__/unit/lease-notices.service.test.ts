/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Congés et préavis, registre — service et contrôleur (spec 053, lot 2, contracts.md §2).
 *
 * Prisma est remplacé par une petite base en mémoire qui applique les filtres
 * `where` (agence, bail, statut) ; `assertLeaseWritable` est le vrai. La
 * production des effets d'un congé (`applyNoticeEffect`) est simulée ; le verrou
 * des congés (`withLeaseNoticeLock`) et la recherche du marqueur
 * (`findNoticeLeaseEvent`) sont les vrais, sur un verrou consultatif simulé.
 * La concurrence avec `applyNoticeEffect` réel est couverte par
 * `lease-notices.apply-effective.test.ts`.
 */
import { Prisma } from '@prisma/client';

type Row = Record<string, any>;

const db: { notices: Row[]; leases: Row[]; docs: Row[]; events: Row[]; closed: Set<string> } = {
  notices: [],
  leases: [],
  docs: [],
  events: [],
  closed: new Set()
};
/** Événements d'audit écrits (lignes `audit_logs` construites par `recordAuditEvent`). */
const auditRows: Row[] = [];
const calls = { create: jest.fn(), updateMany: jest.fn(), noticeFindMany: jest.fn(), noticeCount: jest.fn() };
/** Clés passées au verrou consultatif simulé. */
const lockKeys: string[] = [];

function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, cond] of Object.entries(where ?? {})) {
    if (key === 'AND' || key === 'OR') continue;
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond && !(cond.in as unknown[]).includes(row[key])) return false;
      if ('not' in cond && row[key] === cond.not) return false;
      if ('notIn' in cond && (cond.notIn as unknown[]).includes(row[key])) return false;
      continue;
    }
    if ((row[key] ?? null) !== cond) return false;
  }
  return true;
}

jest.mock('../../src/utils/database', () => {
  const prisma: Row = {
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(prisma),
    auditLog: { create: jest.fn(async (args: any) => void auditRows.push(args.data)) },
    rentalLease: {
      findFirst: jest.fn(async (args: any) => {
        const lease = db.leases.find(l => matches(l, args.where));
        if (!lease) return null;
        if (args.select?.closed_at) return { closed_at: db.closed.has(lease.id) ? new Date() : null };
        return lease;
      }),
      findMany: jest.fn(async (args: any) => db.leases.filter(l => matches(l, args.where)))
    },
    leaseNotice: {
      findFirst: jest.fn(async (args: any) => db.notices.find(n => matches(n, args.where)) ?? null),
      findMany: jest.fn(async (args: any) => {
        calls.noticeFindMany(args);
        return db.notices.filter(n => matches(n, args.where));
      }),
      count: jest.fn(async (args: any) => {
        calls.noticeCount(args);
        return db.notices.filter(n => matches(n, args.where)).length;
      }),
      create: jest.fn(async (args: any) => {
        calls.create(args);
        const row = {
          id: '11111111-1111-4111-8111-' + String(db.notices.length + 100).padStart(12, '0'),
          createdAt: new Date('2027-01-10T08:00:00.000Z'),
          updatedAt: new Date('2027-01-10T08:00:00.000Z'),
          ...args.data
        };
        db.notices.push(row);
        return row;
      }),
      updateMany: jest.fn(async (args: any) => {
        calls.updateMany(args);
        const found = db.notices.filter(n => matches(n, args.where));
        found.forEach(n => Object.assign(n, args.data));
        return { count: found.length };
      })
    },
    tenantClient: {
      findMany: jest.fn(async () => [{ id: 'client-1', details: null, user: { fullName: 'Awa Traoré' } }])
    },
    crmContact: { findMany: jest.fn(async () => []) },
    user: { findMany: jest.fn(async () => [{ id: 'user-1', fullName: 'Gestionnaire' }]) },
    rentalDocument: { findMany: jest.fn(async (args: any) => db.docs.filter(d => matches(d, args.where))) },
    rentalLeaseEndingSettings: { findFirst: jest.fn(async () => null) },
    leaseEvent: {
      findFirst: jest.fn(async (args: any) => {
        const { summary, ...where } = args.where;
        return db.events.find(e => matches(e, where) && String(e.summary).includes(summary.contains)) ?? null;
      })
    }
  };
  return { prisma };
});

jest.mock('../../src/lib/ai/advisory-lock', () => ({
  withTransactionalAdvisoryLock: async (key: string, fn: (tx: unknown) => Promise<unknown>) => {
    lockKeys.push(key);
    return fn(jest.requireMock('../../src/utils/database').prisma);
  }
}));
jest.mock('../../src/lib/lease-lifecycle/service', () => ({ terminateLease: jest.fn(), renewLease: jest.fn() }));
jest.mock('../../src/lib/lease-endings/exit-open', () => ({ openLeaseExitTx: jest.fn() }));

jest.mock('../../src/lib/lease-endings/attachments', () => ({
  toDocumentRef: (doc: Row, tenantId: string, leaseId: string) => ({
    id: doc.id,
    title: doc.title,
    downloadPath: `/tenants/${tenantId}/rental/leases/${leaseId}/attachments/${doc.id}/download`
  })
}));

const applyNoticeEffect = jest.fn();
jest.mock('../../src/lib/lease-endings/notices/notice-effect', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/notices/notice-effect'),
  applyNoticeEffect: (...args: unknown[]) => applyNoticeEffect(...args)
}));

import { AppError, ForbiddenError, NotFoundError } from '../../src/middleware/error-middleware';
import * as service from '../../src/services/lease-notices-service';
import * as controller from '../../src/controllers/lease-notices-controller';

const TENANT = 'tenant-a';
const OTHER = 'tenant-b';
const LEASE = '22222222-2222-4222-8222-222222222222';
const LEASE_2 = '22222222-2222-4222-8222-333333333333';
const LEASE_B = '22222222-2222-4222-8222-444444444444';
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

function leaseRow(id: string, tenant: string, over: Row = {}): Row {
  return {
    id,
    tenant_id: tenant,
    lease_number: 'BL-001',
    status: 'ACTIVE',
    lease_type: 'HABITATION',
    end_date: day('2027-03-31'),
    landlord_notice_months: null,
    tenant_notice_months: null,
    primary_renter_client_id: 'client-1',
    property: { id: 'prop-1', title: 'Villa Cocody', internalReference: 'REF-1', address: 'Abidjan' },
    ...over
  };
}

let seq = 0;
function noticeRow(over: Row = {}): Row {
  seq += 1;
  return {
    id: `33333333-3333-4333-8333-${String(seq).padStart(12, '0')}`,
    tenantId: TENANT,
    leaseId: LEASE,
    kind: 'LANDLORD_NOTICE',
    reason: null,
    reasonDetails: null,
    beneficiaryName: null,
    beneficiaryRelationship: null,
    deliveryMethod: null,
    sentAt: null,
    receivedAt: null,
    requestedEffectiveDate: day('2027-03-31'),
    effectiveDate: null,
    isLate: false,
    contestationDeadline: null,
    occupyByDate: null,
    proposedRent: null,
    proposedTermMonths: null,
    respondsToNoticeId: null,
    status: 'DRAFT',
    notifiedAt: null,
    contestedAt: null,
    contestNote: null,
    withdrawnAt: null,
    withdrawnReason: null,
    effectiveAt: null,
    terminationEventId: null,
    exitId: null,
    warnings: [],
    referenceVersion: '2026-12-14',
    origin: 'AGENCY',
    createdByUserId: 'user-1',
    updatedByUserId: null,
    createdAt: new Date('2027-01-05T10:00:00.000Z'),
    updatedAt: new Date('2027-01-06T10:00:00.000Z'),
    ...over
  };
}

const input = (over: Row = {}) => ({ kind: 'LANDLORD_NOTICE', requestedEffectiveDate: '2027-03-31', ...over }) as any;

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(day('2027-01-31'));
  db.notices = [];
  db.docs = [];
  db.events = [];
  db.closed = new Set();
  lockKeys.length = 0;
  db.leases = [leaseRow(LEASE, TENANT), leaseRow(LEASE_2, TENANT), leaseRow(LEASE_B, OTHER)];
  jest.clearAllMocks();
  applyNoticeEffect.mockResolvedValue({ terminationEventId: 'ev-1', renewalEventId: null, exitId: 'exit-1' });
});

afterEach(() => jest.useRealTimers());

const fail = async (p: Promise<unknown>) =>
  (await p.then(
    () => null,
    e => e
  )) as any;

describe('création : tardif, avertissements, refus', () => {
  it('critère 5 : habitation, congé du bailleur 2 mois avant le terme = accepté, tardif, art. 440', async () => {
    const notice = await service.createLeaseNotice(TENANT, LEASE, input(), 'user-1');
    expect(notice.status).toBe('DRAFT');
    expect(notice.isLate).toBe(true);
    expect(notice.effectiveDate).toBeNull();
    const w = notice.warnings.find(x => x.code === 'LANDLORD_NOTICE_LATE');
    expect(w?.legalRef).toMatch(/440/);
    expect(calls.create.mock.calls[0][0].data).toMatchObject({
      tenantId: TENANT,
      origin: 'AGENCY',
      status: 'DRAFT',
      createdByUserId: 'user-1',
      referenceVersion: '2026-12-14'
    });
  });

  it('une vente en habitation est enregistrée avec l’avertissement de l’article 439', async () => {
    const notice = await service.createLeaseNotice(TENANT, LEASE, input({ reason: 'SALE' }), 'user-1');
    const w = notice.warnings.find(x => x.code === 'SALE_NOT_A_GROUND');
    expect(w?.legalRef).toMatch(/439/);
  });

  it('un préavis du locataire trop court est enregistré avec avertissement', async () => {
    const notice = await service.createLeaseNotice(
      TENANT,
      LEASE,
      input({ kind: 'TENANT_NOTICE', reason: 'TENANT_DEPARTURE', requestedEffectiveDate: '2027-02-15' }),
      'user-1'
    );
    expect(notice.isLate).toBe(true);
    expect(notice.warnings.map(x => x.code)).toContain('TENANT_NOTICE_TOO_SHORT');
  });

  it('refuse un motif hors liste : 400', async () => {
    const error = await fail(service.createLeaseNotice(TENANT, LEASE, input({ reason: 'RENEWAL_ACCEPTED' }), 'user-1'));
    expect(error.statusCode).toBe(400);
    expect(db.notices).toHaveLength(0);
  });

  it('exige le bénéficiaire pour une reprise pour occupation : 400', async () => {
    const error = await fail(
      service.createLeaseNotice(TENANT, LEASE, input({ reason: 'REPOSSESSION_FOR_OCCUPATION' }), 'user-1')
    );
    expect(error.statusCode).toBe(400);
    expect(error.errors[0].field).toBe('beneficiaryName');
    const ok = await service.createLeaseNotice(
      TENANT,
      LEASE,
      input({ reason: 'REPOSSESSION_FOR_OCCUPATION', beneficiaryName: 'Fils du bailleur' }),
      'user-1'
    );
    expect(ok.beneficiaryName).toBe('Fils du bailleur');
  });

  it('une réponse sans demande : 400 ; demande d’un autre bail : 400 ; autre nature : 400', async () => {
    const response = { kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_ACCEPTED' };
    db.leases[0]!.lease_type = 'PROFESSIONAL';
    db.leases[1]!.lease_type = 'PROFESSIONAL';
    expect((await fail(service.createLeaseNotice(TENANT, LEASE, input(response), 'user-1'))).statusCode).toBe(400);

    const otherLease = noticeRow({ leaseId: LEASE_2, kind: 'RENEWAL_REQUEST' });
    const wrongKind = noticeRow({ kind: 'LANDLORD_NOTICE' });
    const good = noticeRow({ kind: 'RENEWAL_REQUEST' });
    db.notices.push(otherLease, wrongKind, good);

    expect(
      (
        await fail(
          service.createLeaseNotice(TENANT, LEASE, input({ ...response, respondsToNoticeId: otherLease.id }), 'u')
        )
      ).statusCode
    ).toBe(400);
    expect(
      (
        await fail(
          service.createLeaseNotice(TENANT, LEASE, input({ ...response, respondsToNoticeId: wrongKind.id }), 'u')
        )
      ).statusCode
    ).toBe(400);
    const ok = await service.createLeaseNotice(
      TENANT,
      LEASE,
      input({ ...response, respondsToNoticeId: good.id, proposedRent: '150000', proposedTermMonths: 36 }),
      'u'
    );
    expect(ok.respondsToNoticeId).toBe(good.id);
  });

  it('une demande d’une autre agence est introuvable (404) et les champs de réponse sont refusés ailleurs', async () => {
    db.leases[0]!.lease_type = 'PROFESSIONAL';
    const foreign = noticeRow({ tenantId: OTHER, kind: 'RENEWAL_REQUEST', leaseId: LEASE_B });
    db.notices.push(foreign);
    const error = await fail(
      service.createLeaseNotice(
        TENANT,
        LEASE,
        input({ kind: 'RENEWAL_RESPONSE', reason: 'RENEWAL_ACCEPTED', respondsToNoticeId: foreign.id }),
        'u'
      )
    );
    expect(error).toBeInstanceOf(NotFoundError);
    expect(
      (await fail(service.createLeaseNotice(TENANT, LEASE, input({ proposedRent: '10.00' }), 'u'))).statusCode
    ).toBe(400);
  });

  it('bail d’une autre agence, inexistant ou mal formé : même NotFoundError', async () => {
    const a = await fail(service.createLeaseNotice(TENANT, LEASE_B, input(), 'u'));
    const b = await fail(service.createLeaseNotice(TENANT, '99999999-9999-4999-8999-999999999999', input(), 'u'));
    const c = await fail(service.createLeaseNotice(TENANT, 'pas-un-guid', input(), 'u'));
    for (const e of [a, b, c]) {
      expect(e).toBeInstanceOf(NotFoundError);
      expect(e.message).toBe('Bail introuvable.');
    }
  });

  it('refuse un second congé de même nature déjà NOTIFIED : 409 NOTICE_STATE', async () => {
    db.notices.push(noticeRow({ status: 'NOTIFIED' }));
    const error = await fail(service.createLeaseNotice(TENANT, LEASE, input(), 'u'));
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('NOTICE_STATE');
  });
});

describe('contrôle', () => {
  it('ne modifie rien', async () => {
    const result = await service.checkLeaseNotice(TENANT, LEASE, input());
    expect(result).toMatchObject({ isLate: true, effectiveDate: null });
    expect(result.contestationDeadline).toBe('2027-03-02');
    expect(calls.create).not.toHaveBeenCalled();
    expect(calls.updateMany).not.toHaveBeenCalled();
  });
});

describe('modification et transitions', () => {
  it('modifie un brouillon, fusionne et recalcule', async () => {
    const row = noticeRow();
    db.notices.push(row);
    const updated = await service.updateNotice(TENANT, row.id, { requestedEffectiveDate: '2027-04-30' }, 'user-1');
    expect(updated.requestedEffectiveDate).toBe('2027-04-30');
    expect(calls.updateMany.mock.calls[0][0].where).toMatchObject({ tenantId: TENANT, status: 'DRAFT' });
  });

  it('modifier hors DRAFT : 409 NOTICE_STATE', async () => {
    const row = noticeRow({ status: 'NOTIFIED' });
    db.notices.push(row);
    const error = await fail(service.updateNotice(TENANT, row.id, { reasonDetails: 'x' }, 'u'));
    expect(error.code).toBe('NOTICE_STATE');
    expect(error.statusCode).toBe(409);
  });

  it('notifier : DRAFT vers NOTIFIED, congé tardif accepté, notifiedAt posé', async () => {
    const row = noticeRow();
    db.notices.push(row);
    const notified = await service.notifyNotice(
      TENANT,
      row.id,
      { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31', receivedAt: '2027-01-31' },
      'u'
    );
    expect(notified.status).toBe('NOTIFIED');
    expect(notified.isLate).toBe(true);
    expect(notified.notifiedAt).toBe('2027-01-31T00:00:00.000Z');
    expect(notified.deliveryMethod).toBe('BAILIFF');
  });

  it('notifier hors DRAFT : 409 NOTICE_STATE', async () => {
    const row = noticeRow({ status: 'CONTESTED' });
    db.notices.push(row);
    const error = await fail(
      service.notifyNotice(TENANT, row.id, { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31' }, 'u')
    );
    expect(error.code).toBe('NOTICE_STATE');
  });

  it('notifier : un autre congé de même nature NOTIFIED ou CONTESTED sur le bail = 409 NOTICE_STATE', async () => {
    for (const status of ['NOTIFIED', 'CONTESTED']) {
      db.notices = [noticeRow({ status }), noticeRow()];
      const draft = db.notices[1];
      const error = await fail(
        service.notifyNotice(TENANT, draft.id, { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31' }, 'u')
      );
      expect(error.statusCode).toBe(409);
      expect(error.code).toBe('NOTICE_STATE');
      expect(error.message).toBe('Un congé de même nature est déjà notifié sur ce bail.');
      expect(calls.updateMany).not.toHaveBeenCalled();
      jest.clearAllMocks();
    }
  });

  it('notifier : autre nature, autre bail ou le congé lui-même ne bloquent pas', async () => {
    const draft = noticeRow();
    db.notices = [
      draft,
      noticeRow({ status: 'NOTIFIED', kind: 'TENANT_NOTICE' }),
      noticeRow({ status: 'NOTIFIED', leaseId: LEASE_2 }),
      noticeRow({ status: 'NOTIFIED', tenantId: OTHER })
    ];
    const out = await service.notifyNotice(TENANT, draft.id, { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31' }, 'u');
    expect(out.status).toBe('NOTIFIED');
  });

  it('retirer : un congé qui porte un terminationEventId = 409 sans écriture', async () => {
    for (const status of ['NOTIFIED', 'CONTESTED']) {
      const row = noticeRow({ status, terminationEventId: 'ev-9' });
      db.notices = [row];
      const error = await fail(service.withdrawNotice(TENANT, row.id, { reason: 'x' }, 'u'));
      expect(error.statusCode).toBe(409);
      expect(error.code).toBe('NOTICE_STATE');
      expect(error.message).toBe('Ce congé a déjà produit son effet sur le bail.');
      expect(calls.updateMany).not.toHaveBeenCalled();
    }
  });

  it('retirer : la transition exige terminationEventId null (course)', async () => {
    const row = noticeRow({ status: 'NOTIFIED' });
    db.notices = [row];
    await service.withdrawNotice(TENANT, row.id, { reason: 'x' }, 'u');
    expect(calls.updateMany.mock.calls[0][0].where).toMatchObject({ terminationEventId: null, status: 'NOTIFIED' });
  });

  it('retirer : bail résilié par ce congé sans identifiant enregistré (marqueur) = 409 sans écriture', async () => {
    for (const [status, type] of [
      ['NOTIFIED', 'TERMINATION'],
      ['CONTESTED', 'TERMINATION'],
      ['NOTIFIED', 'RENEWAL']
    ]) {
      const row = noticeRow({ status });
      db.notices = [row];
      db.events = [{ id: 'ev-x', tenantId: TENANT, leaseId: LEASE, type, summary: `Résiliation [congé ${row.id}]` }];
      const error = await fail(service.withdrawNotice(TENANT, row.id, { reason: 'x' }, 'u'));
      expect(error.statusCode).toBe(409);
      expect(error.code).toBe('NOTICE_STATE');
      expect(error.message).toBe('Ce congé a déjà produit son effet sur le bail.');
      expect(calls.updateMany).not.toHaveBeenCalled();
      expect(row.status).toBe(status);
    }
  });

  it('retirer : un événement d’un autre congé, d’un autre bail ou d’une autre agence ne bloque pas', async () => {
    const row = noticeRow({ status: 'NOTIFIED' });
    db.notices = [row];
    db.events = [
      { id: 'a', tenantId: TENANT, leaseId: LEASE, type: 'TERMINATION', summary: '[congé autre-conge]' },
      { id: 'b', tenantId: TENANT, leaseId: LEASE_2, type: 'TERMINATION', summary: `[congé ${row.id}]` },
      { id: 'c', tenantId: OTHER, leaseId: LEASE, type: 'TERMINATION', summary: `[congé ${row.id}]` },
      { id: 'd', tenantId: TENANT, leaseId: LEASE, type: 'REVISION', summary: `[congé ${row.id}]` }
    ];
    const out = await service.withdrawNotice(TENANT, row.id, { reason: 'x' }, 'u');
    expect(out.status).toBe('WITHDRAWN');
  });

  it('contester : refusé (409) si le congé a déjà produit son effet, même non enregistré', async () => {
    const body = { contestedAt: '2027-02-10', note: 'n' };
    const withId = noticeRow({ status: 'NOTIFIED', terminationEventId: 'ev-9' });
    const withMarker = noticeRow({ status: 'NOTIFIED' });
    db.notices = [withId, withMarker];
    db.events = [
      { id: 'ev-y', tenantId: TENANT, leaseId: LEASE, type: 'TERMINATION', summary: `[congé ${withMarker.id}]` }
    ];
    for (const row of [withId, withMarker]) {
      const error = await fail(service.contestNotice(TENANT, row.id, body, 'u'));
      expect(error).toMatchObject({ statusCode: 409, code: 'NOTICE_STATE' });
      expect(error.message).toBe('Ce congé a déjà produit son effet sur le bail.');
    }
    expect(calls.updateMany).not.toHaveBeenCalled();
  });

  it('modifier, notifier, contester, retirer : sous le verrou des congés du bail (même clé que l’effet)', async () => {
    const draft = noticeRow();
    const toNotify = noticeRow();
    const notified = noticeRow({ status: 'NOTIFIED', kind: 'TERMINATION_REQUEST' });
    const toWithdraw = noticeRow({ status: 'CONTESTED', kind: 'RENEWAL_REQUEST' });
    db.notices = [draft, toNotify, notified, toWithdraw];
    await service.updateNotice(TENANT, draft.id, { reasonDetails: 'x' }, 'u');
    await service.notifyNotice(TENANT, toNotify.id, { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31' }, 'u');
    await service.contestNotice(TENANT, notified.id, { contestedAt: '2027-02-10', note: 'n' }, 'u');
    await service.withdrawNotice(TENANT, toWithdraw.id, { reason: 'r' }, 'u');
    expect(lockKeys).toEqual(Array(4).fill(`lease-notice-effect:${TENANT}:${LEASE}`));
    const contestWhere = calls.updateMany.mock.calls[2][0].where;
    expect(contestWhere).toMatchObject({ tenantId: TENANT, status: 'NOTIFIED', terminationEventId: null });
  });

  it('un congé introuvable ou d’une autre agence ne prend aucun verrou', async () => {
    const foreign = noticeRow({ tenantId: OTHER, leaseId: LEASE_B, status: 'NOTIFIED' });
    db.notices = [foreign];
    expect(await fail(service.withdrawNotice(TENANT, foreign.id, { reason: 'r' }, 'u'))).toBeInstanceOf(NotFoundError);
    expect(
      await fail(service.contestNotice(TENANT, foreign.id, { contestedAt: '2027-02-10', note: 'n' }, 'u'))
    ).toBeInstanceOf(NotFoundError);
    expect(lockKeys).toHaveLength(0);
  });

  it('contester : NOTIFIED seulement', async () => {
    const draft = noticeRow();
    const notified = noticeRow({ status: 'NOTIFIED' });
    db.notices.push(draft, notified);
    const body = { contestedAt: '2027-02-10', note: 'Contestation du locataire' };
    expect((await fail(service.contestNotice(TENANT, draft.id, body, 'u'))).code).toBe('NOTICE_STATE');
    const result = await service.contestNotice(TENANT, notified.id, body, 'u');
    expect(result.status).toBe('CONTESTED');
    expect(result.contestNote).toBe('Contestation du locataire');
  });

  it('retirer : DRAFT, NOTIFIED, CONTESTED ; pas EFFECTIVE ni WITHDRAWN', async () => {
    const rows = ['DRAFT', 'NOTIFIED', 'CONTESTED', 'EFFECTIVE', 'WITHDRAWN'].map(status => noticeRow({ status }));
    db.notices.push(...rows);
    for (const row of rows.slice(0, 3)) {
      const out = await service.withdrawNotice(TENANT, row.id, { reason: 'Erreur de saisie' }, 'u');
      expect(out.status).toBe('WITHDRAWN');
      expect(out.withdrawnReason).toBe('Erreur de saisie');
    }
    for (const row of rows.slice(3)) {
      expect((await fail(service.withdrawNotice(TENANT, row.id, { reason: 'x' }, 'u'))).code).toBe('NOTICE_STATE');
    }
  });

  it('course : la transition conditionnée au statut qui ne touche aucune ligne = 409 NOTICE_STATE', async () => {
    const row = noticeRow({ status: 'NOTIFIED' });
    db.notices.push(row);
    // Le statut change entre la lecture et l'écriture.
    const { prisma } = jest.requireMock('../../src/utils/database');
    prisma.leaseNotice.updateMany.mockResolvedValueOnce({ count: 0 });
    const error = await fail(service.contestNotice(TENANT, row.id, { contestedAt: '2027-02-10', note: 'n' }, 'u'));
    expect(error.code).toBe('NOTICE_STATE');
  });

  it('bail clos : 409 LEASE_CLOSED sur créer, modifier, notifier, contester, retirer, rendre effectif', async () => {
    db.closed.add(LEASE);
    const draft = noticeRow();
    const notified = noticeRow({ status: 'NOTIFIED' });
    db.notices.push(draft, notified);
    const attempts = [
      service.createLeaseNotice(TENANT, LEASE, input(), 'u'),
      service.updateNotice(TENANT, draft.id, { reasonDetails: 'x' }, 'u'),
      service.notifyNotice(TENANT, draft.id, { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31' }, 'u'),
      service.contestNotice(TENANT, notified.id, { contestedAt: '2027-02-10', note: 'n' }, 'u'),
      service.withdrawNotice(TENANT, notified.id, { reason: 'r' }, 'u'),
      service.makeNoticeEffective(TENANT, notified.id, {}, 'u')
    ];
    for (const attempt of attempts) {
      const error = await fail(attempt);
      expect(error.statusCode).toBe(409);
      expect(error.code).toBe('LEASE_CLOSED');
    }
    expect(applyNoticeEffect).not.toHaveBeenCalled();
  });

  it('congé d’une autre agence ou identifiant mal formé : 404', async () => {
    const foreign = noticeRow({ tenantId: OTHER, leaseId: LEASE_B });
    db.notices.push(foreign);
    for (const id of [foreign.id, 'abc']) {
      expect(await fail(service.getNotice(TENANT, id))).toBeInstanceOf(NotFoundError);
      expect(await fail(service.withdrawNotice(TENANT, id, { reason: 'r' }, 'u'))).toBeInstanceOf(NotFoundError);
    }
    expect(await fail(service.listLeaseNotices(TENANT, 'abc'))).toBeInstanceOf(NotFoundError);
  });
});

describe('rendre effectif', () => {
  it('appelle applyNoticeEffect avec les bons paramètres et renvoie les trois identifiants', async () => {
    const row = noticeRow({ status: 'NOTIFIED' });
    db.notices.push(row);
    const result = await service.makeNoticeEffective(
      TENANT,
      row.id,
      { effectiveDate: '2027-04-30', openExit: false, keysReturnedAt: '2027-05-02T09:00:00.000Z' },
      'user-1'
    );
    expect(applyNoticeEffect).toHaveBeenCalledWith({
      tenantId: TENANT,
      noticeId: row.id,
      actorUserId: 'user-1',
      effectiveDate: day('2027-04-30'),
      openExit: false,
      keysReturnedAt: new Date('2027-05-02T09:00:00.000Z')
    });
    expect(result).toMatchObject({ terminationEventId: 'ev-1', renewalEventId: null, exitId: 'exit-1' });
    expect(result.notice.id).toBe(row.id);
  });

  it('défaut openExit = true ; état illégal = 409 NOTICE_STATE sans appel', async () => {
    const row = noticeRow({ status: 'CONTESTED' });
    const draft = noticeRow();
    db.notices.push(row, draft);
    await service.makeNoticeEffective(TENANT, row.id, {}, 'user-1');
    expect(applyNoticeEffect.mock.calls[0][0]).toMatchObject({ openExit: true, effectiveDate: undefined });
    applyNoticeEffect.mockClear();
    expect((await fail(service.makeNoticeEffective(TENANT, draft.id, {}, 'u'))).code).toBe('NOTICE_STATE');
    expect(applyNoticeEffect).not.toHaveBeenCalled();
  });
});

describe('mapping et registre', () => {
  it('mappe le type Notice : jours AAAA-MM-JJ, instants ISO, Money en chaîne, pièces', async () => {
    const row = noticeRow({
      status: 'NOTIFIED',
      kind: 'RENEWAL_RESPONSE',
      sentAt: day('2027-01-02'),
      effectiveDate: day('2027-03-31'),
      proposedRent: new Prisma.Decimal('150000'),
      notifiedAt: new Date('2027-01-03T10:00:00.000Z'),
      warnings: [{ code: 'X', legalRef: null, params: {} }]
    });
    db.notices.push(row);
    db.docs.push({ id: 'doc-1', tenant_id: TENANT, notice_id: row.id, lease_id: LEASE, status: 'FINAL', title: 'AR' });
    db.docs.push({ id: 'doc-2', tenant_id: TENANT, notice_id: row.id, lease_id: LEASE, status: 'VOID', title: 'x' });
    const notice = await service.getNotice(TENANT, row.id);
    expect(notice).toMatchObject({
      sentAt: '2027-01-02',
      receivedAt: null,
      requestedEffectiveDate: '2027-03-31',
      effectiveDate: '2027-03-31',
      proposedRent: '150000.00',
      notifiedAt: '2027-01-03T10:00:00.000Z',
      createdAt: '2027-01-05T10:00:00.000Z',
      createdBy: { id: 'user-1', fullName: 'Gestionnaire' },
      warnings: [{ code: 'X', legalRef: null, params: {} }]
    });
    expect(notice.lease).toEqual({
      id: LEASE,
      leaseNumber: 'BL-001',
      status: 'ACTIVE',
      property: { id: 'prop-1', title: 'Villa Cocody', internalReference: 'REF-1', address: 'Abidjan' },
      renter: { clientId: 'client-1', name: 'Awa Traoré' }
    });
    expect(notice.documents).toHaveLength(1);
    expect(notice.documents[0]!.id).toBe('doc-1');
  });

  it('liste d’un bail : tableau de congés du bail', async () => {
    db.notices.push(noticeRow(), noticeRow({ leaseId: LEASE_2 }));
    const list = await service.listLeaseNotices(TENANT, LEASE);
    expect(list).toHaveLength(1);
  });

  it('registre paginé : filtres, tenantId dans le where, sans documents', async () => {
    db.notices.push(noticeRow({ status: 'NOTIFIED' }), noticeRow({ status: 'DRAFT' }), noticeRow({ tenantId: OTHER }));
    db.docs.push({ id: 'd', tenant_id: TENANT, notice_id: db.notices[0]!.id, lease_id: LEASE, status: 'FINAL' });
    const { items, pagination } = await service.listNotices(TENANT, {
      kind: ['LANDLORD_NOTICE'],
      status: ['NOTIFIED'],
      from: '2027-01-01',
      to: '2027-01-31',
      sort: 'requestedEffectiveDate',
      order: 'asc',
      page: '1',
      limit: '10',
      search: 'villa',
      propertyId: 'prop-1',
      ownerClientId: 'owner-1'
    });
    const where = calls.noticeFindMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe(TENANT);
    expect(where.kind).toEqual({ in: ['LANDLORD_NOTICE'] });
    expect(where.createdAt.gte).toEqual(day('2027-01-01'));
    expect(where.createdAt.lt).toEqual(day('2027-02-01'));
    expect(JSON.stringify(where.AND)).toContain('"tenant_id":"tenant-a"');
    expect(calls.noticeFindMany.mock.calls[0][0].orderBy[0]).toEqual({ requestedEffectiveDate: 'asc' });
    expect(pagination).toEqual({ page: 1, limit: 10, total: 1, totalPages: 1 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ documentsCount: 1 });
    expect('documents' in items[0]!).toBe(false);
  });

  it('registre : limite hors plafond = 400', async () => {
    const error = await fail(service.listNotices(TENANT, { limit: '5000' }));
    expect(error.statusCode).toBe(400);
  });
});

describe('contrôleur', () => {
  function run(handler: any, req: Row) {
    return new Promise<{ status: number; body?: any; error?: any }>(resolve => {
      const res: any = {
        statusCode: 200,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(body: any) {
          resolve({ status: this.statusCode, body });
        }
      };
      handler(
        { params: {}, body: {}, query: {}, tenantContext: { tenantId: TENANT }, user: { userId: 'user-1' }, ...req },
        res,
        (error: any) => resolve({ status: 0, error })
      );
    });
  }

  it('rejette un champ inconnu en 400 (ZodError) sans appeler le service', async () => {
    const out = await run(controller.createLeaseNoticeHandler, {
      params: { leaseId: LEASE },
      body: { ...input(), inconnu: true }
    });
    expect(out.error?.name).toBe('ZodError');
    expect(calls.create).not.toHaveBeenCalled();
  });

  it('modifier : un `kind` est un champ inconnu', async () => {
    const row = noticeRow();
    db.notices.push(row);
    const out = await run(controller.updateNoticeHandler, {
      params: { noticeId: row.id },
      body: { kind: 'TENANT_NOTICE' }
    });
    expect(out.error?.name).toBe('ZodError');
  });

  it('créer répond 201 { success, data }', async () => {
    const out = await run(controller.createLeaseNoticeHandler, { params: { leaseId: LEASE }, body: input() });
    expect(out.status).toBe(201);
    expect(out.body.success).toBe(true);
    expect(out.body.data.status).toBe('DRAFT');
  });

  it('registre : kind et status acceptent le CSV et les paramètres répétés', async () => {
    const out = await run(controller.listNoticesHandler, {
      query: { kind: 'LANDLORD_NOTICE,TENANT_NOTICE', status: ['DRAFT', 'NOTIFIED'] }
    });
    expect(out.body.success).toBe(true);
    const where = calls.noticeFindMany.mock.calls[0][0].where;
    expect(where.kind).toEqual({ in: ['LANDLORD_NOTICE', 'TENANT_NOTICE'] });
    expect(where.status).toEqual({ in: ['DRAFT', 'NOTIFIED'] });
    expect(out.body.pagination).toBeDefined();
  });

  it('contester : la note est limitée à 1..5000 caractères', async () => {
    const out = await run(controller.contestNoticeHandler, {
      params: { noticeId: 'x' },
      body: { contestedAt: '2027-02-10', note: '' }
    });
    expect(out.error?.name).toBe('ZodError');
  });

  it("sans contexte d'agence : ForbiddenError même si params.tenantId est présent, service non appelé", async () => {
    const out = await run(controller.createLeaseNoticeHandler, {
      params: { leaseId: LEASE, tenantId: TENANT },
      body: input(),
      tenantContext: undefined
    });
    expect(out.error).toBeInstanceOf(ForbiddenError);
    expect(out.error?.statusCode).toBe(403);
    expect(calls.create).not.toHaveBeenCalled();
  });
});

describe('audit des congés (C.3) : dans la transaction, sans donnée personnelle', () => {
  beforeEach(() => {
    auditRows.length = 0;
  });
  const PRIVATE = /Awa|Traoré|Contestation du locataire|Erreur de saisie|secret|Villa Cocody/;

  it('création : LEASE_NOTICE_CREATED, hors transaction aucune écriture sans événement', async () => {
    const created = await service.createLeaseNotice(
      TENANT,
      LEASE,
      input({ reasonDetails: 'secret', beneficiaryName: 'Awa Traoré' }),
      'user-1'
    );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({
      actionKey: 'LEASE_NOTICE_CREATED',
      tenantId: TENANT,
      actorUserId: 'user-1',
      entityType: 'LEASE_NOTICE',
      entityId: created.id
    });
    expect(auditRows[0].payload).toEqual({
      noticeId: created.id,
      leaseId: LEASE,
      kind: 'LANDLORD_NOTICE',
      reason: null,
      status: 'DRAFT',
      requestedEffectiveDate: '2027-03-31',
      isLate: expect.any(Boolean)
    });
    expect(JSON.stringify(auditRows)).not.toMatch(PRIVATE);
  });

  it('création refusée (validation, bail d’une autre agence) : aucun événement', async () => {
    await fail(service.createLeaseNotice(OTHER, LEASE, input(), 'user-1'));
    await fail(service.createLeaseNotice(TENANT, LEASE, input({ reason: 'REPOSSESSION_FOR_OCCUPATION' }), 'user-1'));
    expect(auditRows).toHaveLength(0);
  });

  it('modification : LEASE_NOTICE_UPDATED avec les noms des champs, jamais leurs valeurs', async () => {
    const row = noticeRow();
    db.notices.push(row);
    await service.updateNotice(
      TENANT,
      row.id,
      { requestedEffectiveDate: '2027-04-30', reasonDetails: 'secret' },
      'user-1'
    );
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]).toMatchObject({ actionKey: 'LEASE_NOTICE_UPDATED', actorUserId: 'user-1', entityId: row.id });
    expect(auditRows[0].payload.fields).toEqual(['requestedEffectiveDate', 'reasonDetails']);
    expect(JSON.stringify(auditRows)).not.toMatch(PRIVATE);
  });

  it('notification, contestation, retrait : une clé chacune, dates AAAA-MM-JJ, sans texte libre', async () => {
    const draft = noticeRow();
    db.notices.push(draft);
    await service.notifyNotice(
      TENANT,
      draft.id,
      { deliveryMethod: 'BAILIFF', sentAt: '2027-01-31', receivedAt: '2027-01-31' },
      'u1'
    );
    expect(auditRows.map(r => r.actionKey)).toEqual(['LEASE_NOTICE_NOTIFIED']);
    expect(auditRows[0].payload).toMatchObject({
      noticeId: draft.id,
      leaseId: LEASE,
      kind: 'LANDLORD_NOTICE',
      status: 'NOTIFIED',
      deliveryMethod: 'BAILIFF',
      sentAt: '2027-01-31',
      receivedAt: '2027-01-31'
    });

    await service.contestNotice(
      TENANT,
      draft.id,
      { contestedAt: '2027-02-10', note: 'Contestation du locataire' },
      'u1'
    );
    expect(auditRows[1]).toMatchObject({ actionKey: 'LEASE_NOTICE_CONTESTED', actorUserId: 'u1' });
    expect(auditRows[1].payload).toEqual({
      noticeId: draft.id,
      leaseId: LEASE,
      kind: 'LANDLORD_NOTICE',
      status: 'CONTESTED',
      contestedAt: '2027-02-10'
    });

    await service.withdrawNotice(TENANT, draft.id, { reason: 'Erreur de saisie' }, 'u1');
    expect(auditRows[2]).toMatchObject({ actionKey: 'LEASE_NOTICE_WITHDRAWN', actorUserId: 'u1' });
    expect(auditRows[2].payload).toEqual({
      noticeId: draft.id,
      leaseId: LEASE,
      kind: 'LANDLORD_NOTICE',
      previousStatus: 'CONTESTED',
      status: 'WITHDRAWN'
    });
    expect(auditRows).toHaveLength(3);
    expect(JSON.stringify(auditRows)).not.toMatch(PRIVATE);
  });

  it('transition refusée (409) : aucun événement', async () => {
    const row = noticeRow({ status: 'EFFECTIVE' });
    db.notices.push(row);
    await fail(service.withdrawNotice(TENANT, row.id, { reason: 'x' }, 'u'));
    await fail(service.contestNotice(TENANT, row.id, { contestedAt: '2027-02-10', note: 'x' }, 'u'));
    expect(auditRows).toHaveLength(0);
  });
});
