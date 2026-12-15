/**
 * `controllers/legal-cases-controller.ts` (spec 053, lot 3) : app Express minimale,
 * vrais handlers et vrai `errorHandler`, services mockés à leur frontière.
 */
import express from 'express';
import request from 'supertest';

const svc = {
  listLegalCases: jest.fn(),
  openLegalCase: jest.fn(),
  getLegalCase: jest.fn(),
  updateLegalCase: jest.fn(),
  updateLegalCaseStep: jest.fn(),
  recordOwnerConsent: jest.fn(),
  createLegalHearing: jest.fn(),
  updateLegalHearing: jest.fn(),
  createLegalCost: jest.fn(),
  updateLegalCost: jest.fn(),
  deleteLegalCost: jest.fn(),
  closeLegalCase: jest.fn(),
  getLegalCaseJournal: jest.fn()
};
const partners = { listLegalPartners: jest.fn(), createLegalPartner: jest.fn(), updateLegalPartner: jest.fn() };
const plans = { createPaymentPlan: jest.fn(), listPaymentPlans: jest.fn(), updatePaymentPlan: jest.fn() };
const indemnity = { enableOccupancyIndemnity: jest.fn(), stopOccupancyIndemnity: jest.fn() };

jest.mock('../../src/services/legal-cases-service', () => ({
  listLegalCases: (...a: unknown[]) => svc.listLegalCases(...a),
  openLegalCase: (...a: unknown[]) => svc.openLegalCase(...a),
  getLegalCase: (...a: unknown[]) => svc.getLegalCase(...a),
  updateLegalCase: (...a: unknown[]) => svc.updateLegalCase(...a),
  updateLegalCaseStep: (...a: unknown[]) => svc.updateLegalCaseStep(...a),
  recordOwnerConsent: (...a: unknown[]) => svc.recordOwnerConsent(...a),
  createLegalHearing: (...a: unknown[]) => svc.createLegalHearing(...a),
  updateLegalHearing: (...a: unknown[]) => svc.updateLegalHearing(...a),
  createLegalCost: (...a: unknown[]) => svc.createLegalCost(...a),
  updateLegalCost: (...a: unknown[]) => svc.updateLegalCost(...a),
  deleteLegalCost: (...a: unknown[]) => svc.deleteLegalCost(...a),
  closeLegalCase: (...a: unknown[]) => svc.closeLegalCase(...a),
  getLegalCaseJournal: (...a: unknown[]) => svc.getLegalCaseJournal(...a)
}));
jest.mock('../../src/services/legal-partners-service', () => ({
  listLegalPartners: (...a: unknown[]) => partners.listLegalPartners(...a),
  createLegalPartner: (...a: unknown[]) => partners.createLegalPartner(...a),
  updateLegalPartner: (...a: unknown[]) => partners.updateLegalPartner(...a)
}));
jest.mock('../../src/services/payment-plans-service', () => ({
  createPaymentPlan: (...a: unknown[]) => plans.createPaymentPlan(...a),
  listPaymentPlans: (...a: unknown[]) => plans.listPaymentPlans(...a),
  updatePaymentPlan: (...a: unknown[]) => plans.updatePaymentPlan(...a)
}));
jest.mock('../../src/lib/lease-endings/legal/occupancy-indemnity', () => ({
  enableOccupancyIndemnity: (...a: unknown[]) => indemnity.enableOccupancyIndemnity(...a),
  stopOccupancyIndemnity: (...a: unknown[]) => indemnity.stopOccupancyIndemnity(...a)
}));

import * as ctrl from '../../src/controllers/legal-cases-controller';
import { errorHandler, NotFoundError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-ctx';
const USER = 'user-token';
const CASE_ID = '11111111-1111-4111-8111-111111111111';
const LEASE_ID = '22222222-2222-4222-8222-222222222222';
const HEARING_ID = '33333333-3333-4333-8333-333333333333';
const COST_ID = '44444444-4444-4444-8444-444444444444';
const PLAN_ID = '55555555-5555-4555-8555-555555555555';
const PARTNER_ID = '66666666-6666-4666-8666-666666666666';
const R = '/tenants/:tenantId/rental';

function buildApp(withUser = true) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).tenantContext = { tenantId: TENANT };
    if (withUser) (req as any).user = { userId: USER };
    next();
  });
  app.get(`${R}/legal-cases`, ctrl.listLegalCasesHandler);
  app.post(`${R}/leases/:leaseId/legal-cases`, ctrl.openLegalCaseHandler);
  app.get(`${R}/legal-cases/:caseId`, ctrl.getLegalCaseHandler);
  app.patch(`${R}/legal-cases/:caseId`, ctrl.updateLegalCaseHandler);
  app.patch(`${R}/legal-cases/:caseId/steps/:stepCode`, ctrl.updateLegalCaseStepHandler);
  app.post(`${R}/legal-cases/:caseId/owner-consent`, ctrl.recordOwnerConsentHandler);
  app.post(`${R}/legal-cases/:caseId/hearings`, ctrl.createLegalHearingHandler);
  app.patch(`${R}/legal-cases/:caseId/hearings/:hearingId`, ctrl.updateLegalHearingHandler);
  app.post(`${R}/legal-cases/:caseId/costs`, ctrl.createLegalCostHandler);
  app.patch(`${R}/legal-cases/:caseId/costs/:costId`, ctrl.updateLegalCostHandler);
  app.delete(`${R}/legal-cases/:caseId/costs/:costId`, ctrl.deleteLegalCostHandler);
  app.post(`${R}/legal-cases/:caseId/close`, ctrl.closeLegalCaseHandler);
  app.get(`${R}/legal-cases/:caseId/journal`, ctrl.getLegalCaseJournalHandler);
  app.get(`${R}/legal-procedure-reference`, ctrl.getLegalProcedureReferenceHandler);
  app.post(`${R}/leases/:leaseId/payment-plans`, ctrl.createPaymentPlanHandler);
  app.get(`${R}/leases/:leaseId/payment-plans`, ctrl.listPaymentPlansHandler);
  app.patch(`${R}/payment-plans/:planId`, ctrl.updatePaymentPlanHandler);
  app.get(`${R}/legal-partners`, ctrl.listLegalPartnersHandler);
  app.post(`${R}/legal-partners`, ctrl.createLegalPartnerHandler);
  app.patch(`${R}/legal-partners/:partnerId`, ctrl.updateLegalPartnerHandler);
  app.post(`${R}/leases/:leaseId/occupancy-indemnity`, ctrl.startOccupancyIndemnityHandler);
  app.delete(`${R}/leases/:leaseId/occupancy-indemnity`, ctrl.stopOccupancyIndemnityHandler);
  app.use(errorHandler);
  return app;
}

const base = `/tenants/${TENANT}/rental`;
const actor = { userId: USER };
const detail = { id: CASE_ID, reference: 'CTX-2026-0001' };
const cost = {
  nature: 'BAILIFF_FEES',
  label: 'Commandement',
  amount: '15000',
  incurredOn: '2026-12-01',
  advancedBy: 'AGENCY'
};

beforeEach(() => {
  jest.clearAllMocks();
  for (const fn of Object.values({ ...svc, ...partners, ...plans, ...indemnity })) fn.mockResolvedValue(detail);
});

describe('contentieux : contrôleur', () => {
  it('ouverture : 201, tenantId du contexte, utilisateur du jeton', async () => {
    const res = await request(buildApp())
      .post(`${base}/leases/${LEASE_ID}/legal-cases`)
      .send({ reason: 'UNPAID_RENT' });
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: detail });
    expect(svc.openLegalCase).toHaveBeenCalledWith(TENANT, LEASE_ID, { reason: 'UNPAID_RENT' }, actor);
  });

  it('corps avec champ inconnu : 400, service non appelé', async () => {
    const res = await request(buildApp())
      .post(`${base}/leases/${LEASE_ID}/legal-cases`)
      .send({ reason: 'UNPAID_RENT', hack: true });
    expect(res.status).toBe(400);
    expect(svc.openLegalCase).not.toHaveBeenCalled();
  });

  it('identifiant de chemin mal formé : 404', async () => {
    const app = buildApp();
    expect((await request(app).get(`${base}/legal-cases/pas-un-uuid`)).status).toBe(404);
    expect((await request(app).get(`${base}/legal-cases/pas-un-uuid/journal`)).status).toBe(404);
    expect((await request(app).delete(`${base}/legal-cases/${CASE_ID}/costs/xyz`)).status).toBe(404);
    expect((await request(app).delete(`${base}/leases/xyz/occupancy-indemnity`)).status).toBe(404);
    expect((await request(app).get(`${base}/leases/xyz/payment-plans`)).status).toBe(404);
    expect(svc.getLegalCase).not.toHaveBeenCalled();
    expect(svc.deleteLegalCost).not.toHaveBeenCalled();
  });

  it("code d'étape mal formé : 404 ; bien formé : transmis", async () => {
    const app = buildApp();
    const bad = await request(app).patch(`${base}/legal-cases/${CASE_ID}/steps/commandement`).send({ status: 'DONE' });
    expect(bad.status).toBe(404);
    const tooLong = await request(app)
      .patch(`${base}/legal-cases/${CASE_ID}/steps/${'A'.repeat(61)}`)
      .send({ status: 'DONE' });
    expect(tooLong.status).toBe(404);
    expect(svc.updateLegalCaseStep).not.toHaveBeenCalled();

    const ok = await request(app)
      .patch(`${base}/legal-cases/${CASE_ID}/steps/COMMAND_TO_VACATE`)
      .send({ status: 'DONE' });
    expect(ok.status).toBe(200);
    expect(svc.updateLegalCaseStep).toHaveBeenCalledWith(
      TENANT,
      CASE_ID,
      'COMMAND_TO_VACATE',
      { status: 'DONE' },
      actor
    );
  });

  it('liste : pagination par défaut 1/50, totals transmis', async () => {
    const pagination = { page: 1, limit: 50, total: 1, totalPages: 1 };
    const totals = { openCases: 1, claimInLitigation: '150000.00' };
    svc.listLegalCases.mockResolvedValue({ items: [detail], pagination, totals });
    const res = await request(buildApp()).get(`${base}/legal-cases?status=OPEN`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: [detail], pagination, totals });
    expect(svc.listLegalCases).toHaveBeenCalledWith(TENANT, expect.objectContaining({ status: ['OPEN'] }), {
      page: 1,
      limit: 50
    });
  });

  it('liste : limit au-delà de 1000, page nulle ou paramètre inconnu = 400', async () => {
    const app = buildApp();
    expect((await request(app).get(`${base}/legal-cases?limit=1001`)).status).toBe(400);
    expect((await request(app).get(`${base}/legal-cases?page=0`)).status).toBe(400);
    expect((await request(app).get(`${base}/legal-cases?foo=1`)).status).toBe(400);
    expect(svc.listLegalCases).not.toHaveBeenCalled();
  });

  it('liste des intervenants : pagination transmise', async () => {
    partners.listLegalPartners.mockResolvedValue({
      items: [],
      pagination: { page: 2, limit: 10, total: 0, totalPages: 0 }
    });
    const res = await request(buildApp()).get(`${base}/legal-partners?page=2&limit=10`);
    expect(res.status).toBe(200);
    expect(partners.listLegalPartners).toHaveBeenCalledWith(TENANT, expect.any(Object), { page: 2, limit: 10 });
    expect(res.body.pagination.page).toBe(2);
  });

  it("suppression d'un frais : 204 sans corps", async () => {
    svc.deleteLegalCost.mockResolvedValue(undefined);
    const res = await request(buildApp()).delete(`${base}/legal-cases/${CASE_ID}/costs/${COST_ID}`);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(svc.deleteLegalCost).toHaveBeenCalledWith(TENANT, CASE_ID, COST_ID, actor);
  });

  it('frais, audiences : 200 avec le détail du dossier', async () => {
    const app = buildApp();
    const c = await request(app).post(`${base}/legal-cases/${CASE_ID}/costs`).send(cost);
    expect(c.status).toBe(200);
    expect(svc.createLegalCost).toHaveBeenCalledWith(TENANT, CASE_ID, cost, actor);
    const u = await request(app).patch(`${base}/legal-cases/${CASE_ID}/costs/${COST_ID}`).send(cost);
    expect(u.status).toBe(200);
    expect(svc.updateLegalCost).toHaveBeenCalledWith(TENANT, CASE_ID, COST_ID, cost, actor);
    const h = await request(app)
      .post(`${base}/legal-cases/${CASE_ID}/hearings`)
      .send({ scheduledAt: '2027-01-10T09:00:00.000Z' });
    expect(h.status).toBe(200);
    const uh = await request(app)
      .patch(`${base}/legal-cases/${CASE_ID}/hearings/${HEARING_ID}`)
      .send({ result: 'DECIDED' });
    expect(uh.status).toBe(200);
    expect(svc.updateLegalHearing).toHaveBeenCalledWith(TENANT, CASE_ID, HEARING_ID, { result: 'DECIDED' }, actor);
  });

  it('clôture : { legalCase, exitId } ; départ ou expulsion sans sortie = 400', async () => {
    svc.closeLegalCase.mockResolvedValue({ legalCase: detail, exitId: 'exit-1' });
    const app = buildApp();
    const ok = await request(app)
      .post(`${base}/legal-cases/${CASE_ID}/close`)
      .send({ outcome: 'EVICTION_EXECUTED', exitAction: 'OPEN_EXIT' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true, data: { legalCase: detail, exitId: 'exit-1' } });
    const bad = await request(app)
      .post(`${base}/legal-cases/${CASE_ID}/close`)
      .send({ outcome: 'EVICTION_EXECUTED', exitAction: 'NONE' });
    expect(bad.status).toBe(400);
  });

  it('journal : paginé', async () => {
    svc.getLegalCaseJournal.mockResolvedValue({
      items: [],
      pagination: { page: 1, limit: 50, total: 0, totalPages: 0 }
    });
    const res = await request(buildApp()).get(`${base}/legal-cases/${CASE_ID}/journal`);
    expect(res.status).toBe(200);
    expect(svc.getLegalCaseJournal).toHaveBeenCalledWith(TENANT, CASE_ID, { page: 1, limit: 50 });
  });

  it('référentiel : version courante avec étapes et libellés ; version inconnue = 400', async () => {
    const app = buildApp();
    const ok = await request(app).get(`${base}/legal-procedure-reference`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.version).toEqual(expect.any(String));
    expect(ok.body.data.tracks.HABITATION.length).toBeGreaterThan(0);
    expect(ok.body.data.tracks.HABITATION[0].label).toEqual(expect.any(String));
    const bad = await request(app).get(`${base}/legal-procedure-reference?version=1999`);
    expect(bad.status).toBe(400);
  });

  it('échéancier : 201 ; intervenant : 201 ; mises à jour : 200', async () => {
    const app = buildApp();
    const plan = {
      startDate: '2026-12-15',
      lines: [
        { dueDate: '2027-01-05', amount: '50000' },
        { dueDate: '2027-02-05', amount: '50000' }
      ]
    };
    const p = await request(app).post(`${base}/leases/${LEASE_ID}/payment-plans`).send(plan);
    expect(p.status).toBe(201);
    expect(plans.createPaymentPlan).toHaveBeenCalledWith(TENANT, LEASE_ID, plan, actor);
    const l = await request(app).get(`${base}/leases/${LEASE_ID}/payment-plans`);
    expect(l.status).toBe(200);
    expect(plans.listPaymentPlans).toHaveBeenCalledWith(TENANT, LEASE_ID);
    const up = await request(app).patch(`${base}/payment-plans/${PLAN_ID}`).send({ status: 'CANCELED' });
    expect(up.status).toBe(200);
    expect(plans.updatePaymentPlan).toHaveBeenCalledWith(TENANT, PLAN_ID, { status: 'CANCELED' }, actor);

    const partner = { kind: 'BAILIFF', name: 'Étude Kouassi' };
    const cp = await request(app).post(`${base}/legal-partners`).send(partner);
    expect(cp.status).toBe(201);
    expect(partners.createLegalPartner).toHaveBeenCalledWith(TENANT, partner);
    const upp = await request(app).patch(`${base}/legal-partners/${PARTNER_ID}`).send(partner);
    expect(upp.status).toBe(200);
    expect(partners.updateLegalPartner).toHaveBeenCalledWith(TENANT, PARTNER_ID, partner);
  });

  it("indemnité d'occupation : POST et DELETE répondent 200 avec le résultat", async () => {
    const result = {
      enabledAt: '2026-12-14T00:00:00.000Z',
      amount: '100000.00',
      stoppedAt: null,
      generatedInstallmentIds: []
    };
    indemnity.enableOccupancyIndemnity.mockResolvedValue(result);
    indemnity.stopOccupancyIndemnity.mockResolvedValue(result);
    const app = buildApp();
    const post = await request(app).post(`${base}/leases/${LEASE_ID}/occupancy-indemnity`).send({ amount: '100000' });
    expect(post.status).toBe(200);
    expect(post.body).toEqual({ success: true, data: result });
    expect(indemnity.enableOccupancyIndemnity).toHaveBeenCalledWith(TENANT, LEASE_ID, { amount: '100000' }, actor);
    const del = await request(app).delete(`${base}/leases/${LEASE_ID}/occupancy-indemnity`);
    expect(del.status).toBe(200);
    expect(indemnity.stopOccupancyIndemnity).toHaveBeenCalledWith(TENANT, LEASE_ID, actor);
  });

  it('sans utilisateur dans le jeton : 401, service non appelé', async () => {
    const res = await request(buildApp(false)).patch(`${base}/legal-cases/${CASE_ID}`).send({ court: 'TPI' });
    expect(res.status).toBe(401);
    expect(svc.updateLegalCase).not.toHaveBeenCalled();
  });

  it('erreur typée du service remontée telle quelle (404)', async () => {
    svc.getLegalCase.mockRejectedValue(new NotFoundError('Dossier introuvable.'));
    const res = await request(buildApp()).get(`${base}/legal-cases/${CASE_ID}`);
    expect(res.status).toBe(404);
  });

  it("sans contexte d'agence : 403 même si params.tenantId est présent, service non appelé", async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).user = { userId: USER };
      next();
    });
    app.get(`${R}/legal-cases`, ctrl.listLegalCasesHandler);
    app.use(errorHandler);
    const res = await request(app).get(`${base}/legal-cases`);
    expect(res.status).toBe(403);
    expect(svc.listLegalCases).not.toHaveBeenCalled();
  });
});
