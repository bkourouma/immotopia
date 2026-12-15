/**
 * Spec 053 (fin de bail et expulsion), lot R3 : concurrence des ecritures sensibles
 * sur base PostgreSQL REELLE.
 *
 * Jusqu'ici les verrous (ligne du bail `FOR UPDATE`, verrou consultatif des conges,
 * ecritures conditionnelles) n'avaient ete eprouves qu'avec Prisma simule. Chaque
 * scenario lance N appels reellement simultanes (`Promise.all`, par HTTP quand la
 * route existe, par le service pour les taches quotidiennes), puis verifie EN BASE
 * l'effet unique, les statuts (jamais de 5xx) et la coherence de l'etat final.
 *
 * Aucune attente fixe : la simultaneite vient de `Promise.all`, la preuve de l'etat
 * final en base.
 *
 * Base : DEDIEE (`DATABASE_URL_TEST`), comme `isolation.test.ts`. Absente, ou
 * execution hors lanceur, la suite est ignoree (`describe.skip`). Chaque scenario
 * cree sa propre agence : le fichier se rejoue sur la meme base.
 */

import '../helpers/app-shims';
import { randomUUID } from 'crypto';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/database';
import { generateAccessToken } from '../../src/utils/jwt-utils';
import { flushAuditEvents } from '../../src/services/audit-service';
import { applyEffectiveNotices } from '../../src/lib/lease-endings/notices/apply-effective-notices';
import { processLeaseTerms } from '../../src/lib/lease-endings/terms/process-lease-terms';
import { generateDueOccupancyIndemnities } from '../../src/lib/lease-endings/legal/occupancy-indemnity';
import { computeTacitRenewal, toIsoDay } from '../../src/lib/lease-endings/term-dates';
import { cleanupTenants } from '../helpers/fixtures';
import {
  HAS_TEST_DATABASE,
  Reply,
  World,
  auditRowsOf,
  createDeposit,
  createExit,
  createLease,
  createLegalCaseDirect,
  createWorld,
  dataOf,
  describeReplies,
  fire,
  isSuccess,
  isoDay,
  notifiedLandlordNotice,
  payloadOf,
  serverErrorsOf,
  utcDay,
  utcMonthDay
} from './lease-endings-concurrency.helpers';

const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

if (!HAS_TEST_DATABASE) {
  // eslint-disable-next-line no-console
  console.log(
    'DATABASE_URL_TEST absente (ou execution hors `npm run test:isolation`) : ' +
      'lease-endings-concurrency.db.test.ts est ignoree. Voir __tests__/helpers/run-isolation-tests.js.'
  );
}

type Method = 'get' | 'post' | 'patch';

function call(token: string, method: Method, url: string, body?: Record<string, unknown>) {
  const req = request(app)[method](url).set({ Authorization: token });
  return body === undefined ? req : req.send(body);
}

const toReply = (response: request.Response): Reply => ({ status: response.status, body: response.body });

/** N appels HTTP identiques, lances ensemble. */
async function fireHttp(
  count: number,
  token: string,
  method: Method,
  url: string,
  body?: Record<string, unknown> | ((index: number) => Record<string, unknown>)
): Promise<Reply[]> {
  const responses = await fire(count, index =>
    call(token, method, url, typeof body === 'function' ? body(index) : body)
  );
  return responses.map(toReply);
}

const successes = (replies: Reply[]) => replies.filter(isSuccess);
const refusals = (replies: Reply[]) => replies.filter(reply => !isSuccess(reply));

/** Refus typé : 4xx métier (400 ou 409), jamais 5xx. */
function expectTypedRefusals(replies: Reply[], statuses: number[], code?: string): void {
  for (const reply of refusals(replies)) {
    expect({ status: reply.status, ok: statuses.includes(reply.status) }).toEqual({ status: reply.status, ok: true });
    if (code) expect({ status: reply.status, code: reply.body?.code }).toEqual({ status: reply.status, code });
  }
}

function tokenOf(user: { id: string; email: string }): string {
  return `Bearer ${generateAccessToken({ userId: user.id, email: user.email, globalRole: 'USER' })}`;
}

maybeDescribe('Spec 053 R3 : concurrence des fins de bail sur base reelle', () => {
  jest.setTimeout(240_000);

  const tenantIds: string[] = [];
  const world = (label: string): Promise<World> => createWorld(label, tenantIds);

  afterAll(async () => {
    try {
      await flushAuditEvents();
      await cleanupTenants(tenantIds);
    } finally {
      await prisma.$disconnect();
    }
  });

  // -------------------------------------------------------------------------
  // 1. Cloture
  // -------------------------------------------------------------------------

  it('cloture : 6 clotures simultanees du meme bail -> une seule cloture, une seule entree de journal', async () => {
    const w = await world('clos');
    const lease = await createLease(w, 'CLOS', { status: 'ENDED', end_date: utcDay(-60) });
    await createExit(w, lease.leaseId, { status: 'COMPLETED', completedAt: new Date(), keysReturnedAt: utcDay(-50) });
    const base = `${w.rentalBase}/leases/${lease.leaseId}`;

    const check = toReply(await call(w.manager.authHeader, 'get', `${base}/closure-check`));
    expect({ status: check.status, closable: dataOf(check).closable, blockers: dataOf(check).blockers }).toEqual({
      status: 200,
      closable: true,
      blockers: []
    });

    const replies = await fireHttp(6, w.manager.authHeader, 'post', `${base}/close`, {});

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(1);
    expectTypedRefusals(replies, [409], 'LEASE_NOT_CLOSABLE');

    const row = await prisma.rentalLease.findUniqueOrThrow({ where: { id: lease.leaseId } });
    expect(row.closed_at).not.toBeNull();
    expect(row.archived_at).not.toBeNull();
    expect(row.retention_until).not.toBeNull();
    expect(row.closed_by_user_id).toBe(w.manager.id);

    const rows = await auditRowsOf(w.tenant.id, lease.leaseId, 'RENTAL_LEASE_UPDATED');
    expect(rows.filter(r => payloadOf(r).kind === 'LEASE_CLOSED')).toHaveLength(1);
    // Et rien d'autre qu'une cloture n'a ete journalise sur ce bail par cette course.
    expect(rows.filter(r => ['LEASE_ARCHIVED', 'LEASE_REOPENED'].includes(payloadOf(r).kind))).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // 2. Renouvellement
  // -------------------------------------------------------------------------

  it('renouvellement : 6 renouvellements simultanes, meme nouvelle fin -> un evenement, une prolongation', async () => {
    const w = await world('renouv');
    const oldEnd = utcDay(20);
    const newEnd = new Date(Date.UTC(oldEnd.getUTCFullYear() + 1, oldEnd.getUTCMonth(), oldEnd.getUTCDate()));
    const lease = await createLease(w, 'RENOUV', { end_date: oldEnd });
    const url = `${w.rentalBase}/leases/${lease.leaseId}/events/renewal`;

    const replies = await fireHttp(6, w.manager.authHeader, 'post', url, { newEndDate: isoDay(newEnd) });

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(1);
    expectTypedRefusals(replies, [400, 409]);

    const events = await prisma.leaseEvent.findMany({ where: { tenantId: w.tenant.id, leaseId: lease.leaseId } });
    expect(events.filter(e => e.type === 'RENEWAL')).toHaveLength(1);
    expect(events.filter(e => e.type === 'REVISION')).toHaveLength(0);

    const row = await prisma.rentalLease.findUniqueOrThrow({ where: { id: lease.leaseId } });
    expect(isoDay(row.end_date as Date)).toBe(isoDay(newEnd));

    const created = Number((events.find(e => e.type === 'RENEWAL')?.details as any)?.installmentsCreated ?? -1);
    const installments = await prisma.rentalInstallment.count({ where: { lease_id: lease.leaseId } });
    expect({ installments }).toEqual({ installments: 1 + created }); // 1 = echeance de la fixture

    const audit = await auditRowsOf(w.tenant.id, lease.leaseId, 'RENTAL_LEASE_RENEWED');
    expect(audit).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // 3. Effet d'un conge
  // -------------------------------------------------------------------------

  async function expectSingleNoticeEffect(w: World, leaseId: string, noticeId: string, round: number) {
    const where = { tenantId: w.tenant.id, leaseId };
    const events = await prisma.leaseEvent.findMany({ where: { ...where, type: 'TERMINATION' } });
    expect({ round, terminations: events.length }).toEqual({ round, terminations: 1 });

    const notice = await prisma.leaseNotice.findUniqueOrThrow({ where: { id: noticeId } });
    expect({ round, status: notice.status }).toEqual({ round, status: 'EFFECTIVE' });
    expect({ round, event: notice.terminationEventId }).toEqual({ round, event: events[0]!.id });
    expect(notice.effectiveAt).not.toBeNull();

    const lease = await prisma.rentalLease.findUniqueOrThrow({ where: { id: leaseId } });
    expect({ round, status: lease.status }).toEqual({ round, status: 'ENDED' });

    const exits = await prisma.leaseExit.findMany({ where });
    expect({ round, exits: exits.map(e => e.status) }).toEqual({ round, exits: ['OPEN'] });
    expect(notice.exitId).toBe(exits[0]!.id);

    const audit = await auditRowsOf(w.tenant.id, leaseId, 'RENTAL_LEASE_TERMINATED');
    expect({ round, audit: audit.length }).toEqual({ round, audit: 1 });
  }

  it('effet d un conge : tache automatique x2 + resiliation manuelle du meme bail -> une seule resiliation (3 tours)', async () => {
    for (let round = 1; round <= 3; round += 1) {
      const w = await world(`effet${round}`);
      const effective = utcDay(-10);
      const lease = await createLease(w, `EFF${round}`);
      const notice = await prisma.leaseNotice.create({ data: notifiedLandlordNotice(w, lease.leaseId, effective) });

      const [auto1, auto2, manual] = await Promise.all([
        applyEffectiveNotices({ tenantId: w.tenant.id, today: utcDay(0) }),
        applyEffectiveNotices({ tenantId: w.tenant.id, today: utcDay(0) }),
        call(w.manager.authHeader, 'post', `${w.rentalBase}/leases/${lease.leaseId}/events/termination`, {
          noticeDate: isoDay(utcDay(-100)),
          effectiveDate: isoDay(effective),
          initiatedBy: 'LANDLORD'
        }).then(toReply)
      ]);

      expect({ round, serverErrors: serverErrorsOf([manual]) }).toEqual({ round, serverErrors: [] });
      if (!isSuccess(manual)) expectTypedRefusals([manual], [409]);
      // Le conge n'est applique par la tache qu'une seule fois, au plus.
      expect({ round, applied: auto1.count + auto2.count <= 1 }).toEqual({ round, applied: true });

      await expectSingleNoticeEffect(w, lease.leaseId, notice.id, round);
    }
  });

  it('effet d un conge : tache automatique x2 + rendre effectif x2 -> un seul effet, un seul gagnant', async () => {
    for (let round = 1; round <= 3; round += 1) {
      const w = await world(`mkeff${round}`);
      const lease = await createLease(w, `MKE${round}`);
      const notice = await prisma.leaseNotice.create({ data: notifiedLandlordNotice(w, lease.leaseId, utcDay(-10)) });
      const url = `${w.rentalBase}/notices/${notice.id}/make-effective`;

      const [auto1, auto2, manualReplies] = await Promise.all([
        applyEffectiveNotices({ tenantId: w.tenant.id, today: utcDay(0) }),
        applyEffectiveNotices({ tenantId: w.tenant.id, today: utcDay(0) }),
        fireHttp(2, w.manager.authHeader, 'post', url, {})
      ]);

      expect({ round, serverErrors: serverErrorsOf(manualReplies) }).toEqual({ round, serverErrors: [] });
      expectTypedRefusals(manualReplies, [409], 'NOTICE_STATE');
      // Une seule application au total : par la tache OU par une des deux requetes.
      expect({ round, applications: auto1.count + auto2.count + successes(manualReplies).length }).toEqual({
        round,
        applications: 1
      });

      await expectSingleNoticeEffect(w, lease.leaseId, notice.id, round);
    }
  });

  // -------------------------------------------------------------------------
  // 4. Deux conges de meme nature notifies ensemble
  // -------------------------------------------------------------------------

  it('conges : 4 brouillons de meme nature notifies ensemble sur un bail -> un seul notifie, les autres refuses', async () => {
    const w = await world('notif');
    const lease = await createLease(w, 'NOTIF', { end_date: utcDay(200) });
    const drafts = await Promise.all(
      [0, 1, 2, 3].map(() =>
        prisma.leaseNotice.create({
          data: {
            ...notifiedLandlordNotice(w, lease.leaseId, utcDay(120)),
            status: 'DRAFT',
            effectiveDate: null,
            notifiedAt: null,
            sentAt: null,
            receivedAt: null,
            deliveryMethod: null
          }
        })
      )
    );

    const responses = await fire(drafts.length, index =>
      call(w.manager.authHeader, 'post', `${w.rentalBase}/notices/${drafts[index]!.id}/notify`, {
        deliveryMethod: 'REGISTERED_LETTER',
        sentAt: isoDay(utcDay(-1))
      })
    );
    const replies = responses.map(toReply);

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(1);
    expectTypedRefusals(replies, [409], 'NOTICE_STATE');

    const rows = await prisma.leaseNotice.findMany({ where: { tenantId: w.tenant.id, leaseId: lease.leaseId } });
    expect(rows.filter(r => r.status === 'NOTIFIED')).toHaveLength(1);
    expect(rows.filter(r => r.status === 'DRAFT')).toHaveLength(3);
  });

  // -------------------------------------------------------------------------
  // 5. Restitution du depot (argent)
  // -------------------------------------------------------------------------

  it('depot : 6 restitutions identiques simultanees -> mouvements une seule fois, somme = plan, pas de double restitution', async () => {
    const w = await world('depot');
    const lease = await createLease(w, 'DEPOT', {
      status: 'ENDED',
      end_date: utcDay(-30),
      keys_returned_at: utcDay(-20)
    });
    const deposit = await createDeposit(w.tenant.id, lease.leaseId, 300000);
    const exit = await createExit(w, lease.leaseId, {
      keysReturnedAt: utcDay(-20),
      finalBalance: '250000.00',
      finalStatementLockedAt: new Date(),
      finalStatement: { balance: '250000.00' }
    });
    const body = { refundAmount: '250000.00', forfeitAmount: '50000.00', paidAt: isoDay(utcDay(0)), method: 'CASH' };

    const replies = await fireHttp(
      6,
      w.manager.authHeader,
      'post',
      `${w.rentalBase}/exits/${exit.id}/deposit-refund`,
      body
    );

    expect(serverErrorsOf(replies)).toEqual([]);
    // Une relance identique d'une restitution achevee est un rejeu 2xx : au moins un succes, aucun autre statut que 409.
    expect(successes(replies).length).toBeGreaterThanOrEqual(1);
    expectTypedRefusals(replies, [409]);

    const movements = await prisma.rentalDepositMovement.findMany({
      where: { tenant_id: w.tenant.id, deposit_id: deposit.id, type: { in: ['REFUND', 'FORFEIT'] } }
    });
    const refunds = movements.filter(m => m.type === 'REFUND');
    const forfeits = movements.filter(m => m.type === 'FORFEIT');
    expect({ refunds: refunds.length, forfeits: forfeits.length }).toEqual({ refunds: 1, forfeits: 1 });
    expect(Number(refunds[0]!.amount)).toBe(250000);
    expect(Number(forfeits[0]!.amount)).toBe(50000);

    const after = await prisma.rentalSecurityDeposit.findUniqueOrThrow({ where: { id: deposit.id } });
    expect({
      collected: Number(after.collected_amount),
      refunded: Number(after.refunded_amount),
      forfeited: Number(after.forfeited_amount)
    }).toEqual({ collected: 300000, refunded: 250000, forfeited: 50000 });

    const step = await prisma.leaseExitStep.findFirstOrThrow({ where: { exitId: exit.id, code: 'DEPOSIT_REFUND' } });
    const data = step.data as any;
    expect(step.status).toBe('DONE');
    expect(data.history).toHaveLength(0);
    expect(data.current.completedAt).not.toBeNull();
    expect(data.current.parts.map((p: any) => [p.type, p.status, p.movementId])).toEqual([
      ['REFUND', 'DONE', refunds[0]!.id],
      ['FORFEIT', 'DONE', forfeits[0]!.id]
    ]);

    const audit = await auditRowsOf(w.tenant.id, exit.id, 'LEASE_EXIT_DEPOSIT_REFUND');
    expect(audit).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  // 6. Remise des cles
  // -------------------------------------------------------------------------

  it('cles : 6 remises identiques simultanees -> une remise enregistree, le bien libere une seule fois', async () => {
    const w = await world('cles');
    const lease = await createLease(w, 'CLES', { status: 'ENDED', end_date: utcDay(-5) });
    await prisma.property.update({
      where: { id: lease.propertyId },
      data: { status: 'RENTED', availability: 'UNAVAILABLE' }
    });
    const exit = await createExit(w, lease.leaseId);
    const keysReturnedAt = new Date(Date.now() - 3600_000).toISOString();

    const replies = await fireHttp(6, w.manager.authHeader, 'post', `${w.rentalBase}/exits/${exit.id}/keys-handover`, {
      keysReturnedAt,
      keysCount: 2
    });

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(successes(replies).length).toBeGreaterThanOrEqual(1);
    expectTypedRefusals(replies, [409]);

    const row = await prisma.leaseExit.findUniqueOrThrow({ where: { id: exit.id } });
    expect(row.keysReturnedAt?.toISOString()).toBe(keysReturnedAt);
    expect(row.keysCount).toBe(2);
    const step = await prisma.leaseExitStep.findFirstOrThrow({ where: { exitId: exit.id, code: 'KEYS_HANDOVER' } });
    expect(step.status).toBe('DONE');

    const audit = await auditRowsOf(w.tenant.id, exit.id, 'LEASE_EXIT_KEYS_HANDOVER');
    expect({ remises: audit.length }).toEqual({ remises: 1 });

    const property = await prisma.property.findUniqueOrThrow({ where: { id: lease.propertyId } });
    expect(property.status).toBe('AVAILABLE');
    const history = await prisma.propertyStatusHistory.findMany({
      where: { propertyId: lease.propertyId, newStatus: 'AVAILABLE' }
    });
    expect({ liberations: history.length }).toEqual({ liberations: 1 });
  });

  // -------------------------------------------------------------------------
  // 7. Decompte de sortie
  // -------------------------------------------------------------------------

  it('decompte : 6 arrets simultanes -> un seul premier arret, etat final coherent', async () => {
    const w = await world('decompte');
    const lease = await createLease(w, 'DECOMPTE', {
      status: 'ENDED',
      end_date: utcDay(-30),
      keys_returned_at: utcDay(-20)
    });
    await createDeposit(w.tenant.id, lease.leaseId, 300000);
    const exit = await createExit(w, lease.leaseId, { keysReturnedAt: utcDay(-20) });

    const replies = await fireHttp(
      6,
      w.manager.authHeader,
      'post',
      `${w.rentalBase}/exits/${exit.id}/final-statement/lock`,
      {}
    );

    expect(serverErrorsOf(replies)).toEqual([]);
    // Regle du service : l'arret se rejoue (nouvel arret = « relock », ecrit au journal). Ce qui ne doit
    // jamais arriver : deux « premiers » arrets, ou un etat final qui ne correspond pas a un arret entier.
    expect(successes(replies).length).toBeGreaterThanOrEqual(1);
    expectTypedRefusals(replies, [409]);

    const audit = await auditRowsOf(w.tenant.id, exit.id, 'LEASE_EXIT_FINAL_STATEMENT_LOCKED');
    expect({ premiers: audit.filter(r => payloadOf(r).relock === false).length }).toEqual({ premiers: 1 });
    expect(audit).toHaveLength(successes(replies).length);

    const row = await prisma.leaseExit.findUniqueOrThrow({ where: { id: exit.id } });
    expect(row.finalStatementLockedAt).not.toBeNull();
    expect(row.finalStatementLockedBy).toBe(w.manager.id);
    expect((row.finalStatement as any).balance).toBe(Number(row.finalBalance).toFixed(2));
    const step = await prisma.leaseExitStep.findFirstOrThrow({ where: { exitId: exit.id, code: 'FINAL_STATEMENT' } });
    expect(step.status).toBe('DONE');
  });

  // -------------------------------------------------------------------------
  // 8. Reconduction tacite
  // -------------------------------------------------------------------------

  it('reconduction tacite : la tache d echeance x4 en meme temps -> une seule reconduction pour la periode', async () => {
    const w = await world('tacite');
    const end = utcDay(-10);
    const lease = await createLease(w, 'TACITE', {
      end_date: end,
      lease_type: 'HABITATION',
      renewal_mode: 'TACIT',
      renewal_term_months: 12
    });
    const expected = computeTacitRenewal({
      start_date: new Date('2026-01-01T00:00:00.000Z'),
      end_date: end,
      lease_type: 'HABITATION',
      renewal_mode: 'TACIT',
      duration_months: null,
      renewal_term_months: 12,
      landlord_notice_months: null,
      tenant_notice_months: null,
      renewalsCount: 0
    })!;

    const results = await fire(4, () => processLeaseTerms({ tenantId: w.tenant.id, today: utcDay(0) }));

    expect({ renewed: results.reduce((sum, r) => sum + r.renewed, 0) }).toEqual({ renewed: 1 });
    const events = await prisma.leaseEvent.findMany({
      where: { tenantId: w.tenant.id, leaseId: lease.leaseId, type: 'RENEWAL' }
    });
    expect(events).toHaveLength(1);
    expect((events[0]!.details as any).mode).toBe('TACIT');

    const row = await prisma.rentalLease.findUniqueOrThrow({ where: { id: lease.leaseId } });
    expect(toIsoDay(row.end_date as Date)).toBe(toIsoDay(expected.newEnd));
    const created = Number((events[0]!.details as any).installmentsCreated);
    expect({ installments: await prisma.rentalInstallment.count({ where: { lease_id: lease.leaseId } }) }).toEqual({
      installments: 1 + created
    });
  });

  // -------------------------------------------------------------------------
  // 9. Indemnite d'occupation
  // -------------------------------------------------------------------------

  it('indemnite d occupation : la tache x6 en meme temps -> une seule echeance par mois, une seule ligne par echeance', async () => {
    const w = await world('indem');
    const lease = await createLease(w, 'INDEM', {
      status: 'ENDED',
      end_date: utcMonthDay(-2, 0), // dernier jour du mois M-3
      occupancy_indemnity_enabled_at: utcMonthDay(-2, 5),
      occupancy_indemnity_amount: 100000
    });

    const results = await fire(6, () => generateDueOccupancyIndemnities({ tenantId: w.tenant.id, today: utcDay(0) }));

    const installments = await prisma.rentalInstallment.findMany({
      where: { lease_id: lease.leaseId, kind: 'OCCUPANCY_INDEMNITY' },
      include: { items: true },
      orderBy: [{ period_year: 'asc' }, { period_month: 'asc' }]
    });
    // Mois entames depuis le lendemain de l'activation : M-2, M-1 et le mois courant.
    expect(installments.map(i => [i.period_year, i.period_month])).toEqual(
      [-2, -1, 0].map(offset => {
        const d = utcMonthDay(offset, 1);
        return [d.getUTCFullYear(), d.getUTCMonth() + 1];
      })
    );
    for (const installment of installments) {
      expect(installment.items.filter(item => item.charge_type === 'RENT')).toHaveLength(1);
    }
    expect({ created: results.reduce((sum, r) => sum + r.count, 0) }).toEqual({ created: 3 });
  });

  // -------------------------------------------------------------------------
  // 10. Ouvertures en double
  // -------------------------------------------------------------------------

  it('sortie : 6 ouvertures simultanees sur le meme bail -> une seule sortie ouverte, les autres refusees', async () => {
    const w = await world('sortie');
    const lease = await createLease(w, 'SORTIE');

    const replies = await fireHttp(6, w.manager.authHeader, 'post', `${w.rentalBase}/leases/${lease.leaseId}/exit`, {
      reason: 'TERMINATION'
    });

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(1);
    expectTypedRefusals(replies, [409], 'EXIT_ALREADY_OPEN');

    const exits = await prisma.leaseExit.findMany({
      where: { tenantId: w.tenant.id, leaseId: lease.leaseId },
      include: { steps: true }
    });
    expect(exits.map(e => e.status)).toEqual(['OPEN']);
    expect(exits[0]!.steps).toHaveLength(9);
  });

  it('contentieux : 6 ouvertures simultanees du meme motif sur le meme bail -> un seul dossier ouvert', async () => {
    const w = await world('ctx');
    const lease = await createLease(w, 'CTX');

    const replies = await fireHttp(
      6,
      w.manager.authHeader,
      'post',
      `${w.rentalBase}/leases/${lease.leaseId}/legal-cases`,
      {
        reason: 'UNPAID_RENT'
      }
    );

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(1);
    expectTypedRefusals(replies, [409], 'LEGAL_CASE_OPEN');

    const cases = await prisma.legalCase.findMany({
      where: { tenantId: w.tenant.id, leaseId: lease.leaseId },
      include: { journal: true }
    });
    expect(cases).toHaveLength(1);
    expect(cases[0]!.journal.filter(j => j.kind === 'CASE_OPENED')).toHaveLength(1);
  });

  it('contentieux : 6 dossiers ouverts ensemble sur 6 baux de la meme agence -> 6 references distinctes et consecutives', async () => {
    const w = await world('ctxref');
    const leases = await Promise.all([1, 2, 3, 4, 5, 6].map(i => createLease(w, `CR${i}`)));

    const responses = await fire(leases.length, index =>
      call(w.manager.authHeader, 'post', `${w.rentalBase}/leases/${leases[index]!.leaseId}/legal-cases`, {
        reason: 'UNPAID_RENT'
      })
    );
    const replies = responses.map(toReply);

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(6);

    const cases = await prisma.legalCase.findMany({ where: { tenantId: w.tenant.id } });
    const numbers = cases.map(c => Number(c.reference.split('-')[2])).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
  });

  // -------------------------------------------------------------------------
  // 11. Portails
  // -------------------------------------------------------------------------

  async function renterOf(leaseId: string) {
    const lease = await prisma.rentalLease.findUniqueOrThrow({
      where: { id: leaseId },
      select: { primary_renter_client_id: true }
    });
    const client = await prisma.tenantClient.findUniqueOrThrow({
      where: { id: lease.primary_renter_client_id },
      include: { user: { select: { id: true, email: true } } }
    });
    return client.user!;
  }

  async function ownerOf(w: World, leaseId: string) {
    const email = `owner-conc053-${randomUUID().slice(0, 8)}@isolation-test.local`;
    const user = await prisma.user.create({
      data: {
        email,
        passwordHash: null,
        fullName: 'Proprietaire concurrence',
        globalRole: 'USER',
        emailVerified: true,
        isActive: true
      }
    });
    const client = await prisma.tenantClient.create({
      data: { userId: user.id, tenantId: w.tenant.id, clientType: 'OWNER' }
    });
    await prisma.rentalLease.update({ where: { id: leaseId }, data: { owner_client_id: client.id } });
    return { id: user.id, email, token: tokenOf({ id: user.id, email }) };
  }

  it('portail locataire : 2 preavis simultanes du meme locataire -> un 201, un 409, un seul conge notifie, aucun brouillon orphelin', async () => {
    const w = await world('ptenant');
    const lease = await createLease(w, 'PTEN', { end_date: utcDay(400), renewal_mode: 'TACIT' });
    const renter = await renterOf(lease.leaseId);
    const token = tokenOf(renter);
    const payload = JSON.stringify({ requestedEffectiveDate: isoDay(utcDay(120)), reasonDetails: null, confirm: true });

    const responses = await fire(2, () =>
      request(app)
        .post('/api/portal/tenant/lease-ending/notice')
        .set({ Authorization: token })
        .field('payload', payload)
    );
    const replies = responses.map(toReply);

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(replies.map(r => r.status).sort()).toEqual([201, 409]);

    const notices = await prisma.leaseNotice.findMany({ where: { tenantId: w.tenant.id, leaseId: lease.leaseId } });
    expect(notices.filter(n => n.status === 'NOTIFIED' && n.origin === 'TENANT_PORTAL')).toHaveLength(1);
    expect({ brouillons: notices.filter(n => n.status === 'DRAFT').length }).toEqual({ brouillons: 0 });
    expect(notices.filter(n => n.status === 'WITHDRAWN').length).toBeLessThanOrEqual(1);
  });

  it('portail proprietaire : instructions simultanees (valeurs differentes) -> une seule ecrite, celle du gagnant', async () => {
    const w = await world('pinstr');
    const lease = await createLease(w, 'PINS', { end_date: utcDay(200), renewal_mode: 'TACIT' });
    const owner = await ownerOf(w, lease.leaseId);
    const values = ['RENEW', 'REPOSSESS', 'RENEW', 'REPOSSESS', 'RENEW', 'REPOSSESS'];

    const replies = await fireHttp(
      6,
      owner.token,
      'post',
      `/api/portal/owner/leases/${lease.leaseId}/instruction`,
      index => ({
        value: values[index]
      })
    );

    expect(serverErrorsOf(replies)).toEqual([]);
    const winners = successes(replies);
    expect(describeReplies(winners)).toHaveLength(1);
    expectTypedRefusals(replies, [409]);

    const row = await prisma.rentalLease.findUniqueOrThrow({ where: { id: lease.leaseId } });
    expect(row.owner_instruction).toBe(dataOf(winners[0]!).instruction.value);

    const audit = await auditRowsOf(w.tenant.id, lease.leaseId, 'RENTAL_LEASE_UPDATED');
    expect(audit.filter(r => payloadOf(r).event === 'OWNER_INSTRUCTION')).toHaveLength(1);
  });

  it('portail proprietaire : accords simultanes (accord et refus) sur le meme dossier -> un seul enregistre', async () => {
    const w = await world('pconsent');
    const lease = await createLease(w, 'PCON');
    const owner = await ownerOf(w, lease.leaseId);
    const legalCase = await createLegalCaseDirect(w, lease.leaseId, `CTX-R3-${randomUUID().slice(0, 6)}`, {
      ownerConsentStatus: 'PENDING'
    });
    const decisions = ['GRANTED', 'REFUSED', 'GRANTED', 'REFUSED', 'GRANTED', 'REFUSED'];

    const replies = await fireHttp(
      6,
      owner.token,
      'post',
      `/api/portal/owner/legal-cases/${legalCase.id}/consent`,
      index => ({ decision: decisions[index], confirm: true })
    );

    expect(serverErrorsOf(replies)).toEqual([]);
    expect(describeReplies(successes(replies))).toHaveLength(1);
    expectTypedRefusals(replies, [409]);

    const row = await prisma.legalCase.findUniqueOrThrow({
      where: { id: legalCase.id },
      include: { journal: true }
    });
    const consents = row.journal.filter(j => j.kind === 'CONSENT_GRANTED' || j.kind === 'CONSENT_REFUSED');
    expect(consents).toHaveLength(1);
    expect(consents[0]!.kind).toBe(row.ownerConsentStatus === 'GRANTED' ? 'CONSENT_GRANTED' : 'CONSENT_REFUSED');
    expect(['GRANTED', 'REFUSED']).toContain(row.ownerConsentStatus);
  });
});
