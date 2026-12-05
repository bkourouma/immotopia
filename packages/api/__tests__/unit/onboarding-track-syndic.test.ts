/**
 * Parcours « Syndic de copropriété » de l'assistant de démarrage (spec 051, §3) :
 * structure et poids, détection de chaque objectif (fait / pas fait), cloisonnement
 * des requêtes par agence, liens avec et sans copropriété.
 */
import { validateTrack } from '../../src/lib/onboarding/track-validation';
import { FOCUS_SYNDICATE_MEMO_KEY, syndicTrack } from '../../src/lib/onboarding/tracks/syndic';
import type { OnboardingObjectiveDefinition } from '../../src/lib/onboarding/types';
import { createTestOnboardingContext, fakeModel, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-1';
const SYNDIC_ID = 'synd-42';
const ROW = { id: 'row-1' };

const MODELS = [
  'syndicate',
  'syndicateLot',
  'syndicateDocument',
  'serviceProvider',
  'syndicateBudget',
  'chargeCall',
  'syndicChargeSchedule',
  'syndicateFund',
  'chargePayment',
  'receivingAccount',
  'syndicPaymentMethod',
  'syndicReceivingNumber',
  'syndicPaymentGatewayConfig',
  'directDebitCreditor',
  'directDebitMandate',
  'generalMeeting',
  'gMResolution',
  'notificationMarker',
  'tenantClient',
  'lotOwnerProfile'
] as const;
type ModelName = (typeof MODELS)[number];

/** Modèles qui portent `tenantId` ; les autres nomment l'agence par leur relation parente. */
const TENANT_SCOPE: Record<ModelName, unknown> = {
  syndicate: { tenantId: TENANT_ID },
  syndicateLot: { syndicate: { tenantId: TENANT_ID } },
  syndicateDocument: { syndicate: { tenantId: TENANT_ID } },
  serviceProvider: { tenantId: TENANT_ID },
  syndicateBudget: { syndicate: { tenantId: TENANT_ID } },
  chargeCall: { syndicate: { tenantId: TENANT_ID } },
  syndicChargeSchedule: { tenantId: TENANT_ID },
  syndicateFund: { syndicate: { tenantId: TENANT_ID } },
  chargePayment: { lot: { syndicate: { tenantId: TENANT_ID } } },
  receivingAccount: { tenantId: TENANT_ID },
  syndicPaymentMethod: { syndicate: { tenantId: TENANT_ID } },
  syndicReceivingNumber: { tenantId: TENANT_ID },
  syndicPaymentGatewayConfig: { tenantId: TENANT_ID },
  directDebitCreditor: { tenantId: TENANT_ID },
  directDebitMandate: { tenantId: TENANT_ID },
  generalMeeting: { syndicate: { tenantId: TENANT_ID } },
  gMResolution: { meeting: { syndicate: { tenantId: TENANT_ID } } },
  notificationMarker: { tenantId: TENANT_ID },
  tenantClient: { tenantId: TENANT_ID },
  lotOwnerProfile: { lot: { syndicate: { tenantId: TENANT_ID } } }
};

function emptyDb(): FakeOnboardingDb {
  return Object.fromEntries(MODELS.map(name => [name, fakeModel()]));
}

const businessStages = syndicTrack.stages.slice(1);
const allObjectives = syndicTrack.stages.flatMap(stage => stage.objectives);
const businessObjectives = businessStages.flatMap(stage => stage.objectives);

function objective(key: string): OnboardingObjectiveDefinition {
  const found = allObjectives.find(o => o.key === key);
  if (!found) throw new Error(`Objectif absent : ${key}`);
  return found;
}

async function detect(key: string, db: FakeOnboardingDb): Promise<boolean> {
  return objective(key).detect(createTestOnboardingContext({ db }));
}

/** Chaque appel d'un modèle nomme l'agence dans son `where`, avec un `select` minimal. */
function expectTenantScoped(db: FakeOnboardingDb): void {
  for (const [modelName, model] of Object.entries(db)) {
    for (const [method, mock] of Object.entries(model)) {
      if (mock.mock.calls.length > 0) expect(['findFirst', 'count']).toContain(method);
      for (const [args] of mock.mock.calls) {
        const { where, select } = args as { where: Record<string, unknown>; select?: unknown };
        expect(where).toMatchObject(TENANT_SCOPE[modelName as ModelName] as Record<string, unknown>);
        if (method === 'findFirst') expect(select).toEqual({ id: true });
      }
    }
  }
}

/** Scénarios : modèle(s) qui renvoient une ligne pour rendre l'objectif « fait ». */
const DONE_CASES: Array<[string, ModelName[]]> = [
  ['syndic.copropriete.creee', ['syndicate']],
  ['syndic.copropriete.lots', ['syndicateLot']],
  ['syndic.copropriete.tantiemes', ['syndicate']],
  ['syndic.copropriete.tantiemes', ['syndicateLot']],
  ['syndic.copropriete.coproprietaires', ['syndicateLot']],
  ['syndic.copropriete.document', ['syndicateDocument']],
  ['syndic.copropriete.prestataire', ['serviceProvider']],
  ['syndic.budget.cree', ['syndicateBudget']],
  ['syndic.budget.approuve', ['syndicateBudget']],
  ['syndic.budget.appel-fonds', ['chargeCall']],
  ['syndic.budget.programmation', ['syndicChargeSchedule']],
  ['syndic.budget.fonds', ['syndicateFund']],
  ['syndic.budget.encaissement', ['chargePayment']],
  ['syndic.paiement.compte', ['receivingAccount']],
  ['syndic.paiement.compte', ['syndicPaymentMethod']],
  ['syndic.paiement.mobile', ['syndicReceivingNumber']],
  ['syndic.paiement.en-ligne', ['syndicPaymentGatewayConfig']],
  ['syndic.paiement.prelevement', ['directDebitCreditor']],
  ['syndic.paiement.prelevement', ['directDebitMandate']],
  ['syndic.assemblee.planifiee', ['generalMeeting']],
  ['syndic.assemblee.resolutions', ['gMResolution']],
  ['syndic.assemblee.convocation', ['notificationMarker']],
  ['syndic.assemblee.portail', ['tenantClient']],
  ['syndic.assemblee.portail', ['lotOwnerProfile']]
];

describe('syndicTrack — structure et poids', () => {
  it('garde la clé SYNDIC, son libellé et le bloc commun en première étape', () => {
    expect(syndicTrack.key).toBe('SYNDIC');
    expect(syndicTrack.label()).toBe('Syndic de copropriété');
    expect(syndicTrack.stages[0].key).toBe('agence');
  });

  it('est valide pour validateTrack', () => {
    expect(validateTrack(syndicTrack)).toEqual([]);
  });

  it('respecte les poids du §3 par étape et au total', () => {
    const totals = Object.fromEntries(
      syndicTrack.stages.map(stage => [stage.key, stage.objectives.reduce((sum, o) => sum + o.points, 0)])
    );
    expect(totals).toEqual({
      agence: 12,
      'syndic.copropriete': 40,
      'syndic.budget': 27,
      'syndic.paiement': 5,
      'syndic.assemblee': 16
    });
  });

  it('reprend exactement les objectifs et poids du tableau', () => {
    expect(Object.fromEntries(businessObjectives.map(o => [o.key, o.points]))).toEqual({
      'syndic.copropriete.creee': 10,
      'syndic.copropriete.lots': 10,
      'syndic.copropriete.tantiemes': 6,
      'syndic.copropriete.coproprietaires': 10,
      'syndic.copropriete.document': 2,
      'syndic.copropriete.prestataire': 2,
      'syndic.budget.cree': 5,
      'syndic.budget.approuve': 4,
      'syndic.budget.appel-fonds': 10,
      'syndic.budget.programmation': 3,
      'syndic.budget.fonds': 2,
      'syndic.budget.encaissement': 3,
      'syndic.paiement.compte': 2,
      'syndic.paiement.mobile': 1.5,
      'syndic.paiement.en-ligne': 1,
      'syndic.paiement.prelevement': 0.5,
      'syndic.assemblee.planifiee': 6,
      'syndic.assemblee.resolutions': 3,
      'syndic.assemblee.convocation': 3,
      'syndic.assemblee.portail': 4
    });
  });

  it('a des clés d’objectifs et d’étapes uniques', () => {
    const keys = allObjectives.map(o => o.key);
    expect(new Set(keys).size).toBe(keys.length);
    const stageKeys = syndicTrack.stages.map(s => s.key);
    expect(new Set(stageKeys).size).toBe(stageKeys.length);
  });

  it('donne un libellé et une description non vides à chaque étape et objectif', () => {
    for (const stage of businessStages) {
      expect(stage.label().trim()).not.toBe('');
      for (const o of stage.objectives) {
        expect(o.label().trim()).not.toBe('');
        expect(o.description().trim()).not.toBe('');
        expect(o.appliesTo).toBeUndefined();
      }
    }
  });
});

describe('syndicTrack — détection', () => {
  it.each(businessObjectives.map(o => o.key))('%s reste à faire sans aucune donnée', async key => {
    const db = emptyDb();
    expect(await detect(key, db)).toBe(false);
    expectTenantScoped(db);
  });

  it.each(DONE_CASES)('%s est fait quand %p renvoie une ligne', async (key, models) => {
    const db = emptyDb();
    for (const model of models) db[model].findFirst.mockResolvedValue(ROW);
    expect(await detect(key, db)).toBe(true);
    expectTenantScoped(db);
  });

  it('chaque objectif métier a au moins un cas « fait »', () => {
    const covered = new Set(DONE_CASES.map(([key]) => key));
    for (const o of businessObjectives) expect(covered.has(o.key)).toBe(true);
  });
});

describe('syndicTrack — filtres précis', () => {
  async function whereOf(key: string, model: ModelName, call = 0): Promise<unknown> {
    const db = emptyDb();
    await detect(key, db);
    return db[model].findFirst.mock.calls[call][0].where;
  }

  it('copropriété : la plus récente active, puis la plus récente', async () => {
    const db = emptyDb();
    await detect('syndic.copropriete.creee', db);
    expect(db.syndicate.findFirst.mock.calls.map(([args]) => args)).toEqual([
      { where: { tenantId: TENANT_ID, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' }, select: { id: true } },
      { where: { tenantId: TENANT_ID }, orderBy: { createdAt: 'desc' }, select: { id: true } }
    ]);
  });

  it('tantièmes : total de référence, ou un lot au-delà du tantième posé d’office', async () => {
    expect(await whereOf('syndic.copropriete.tantiemes', 'syndicate')).toEqual({
      tenantId: TENANT_ID,
      totalGeneralShares: { gt: 0 }
    });
    expect(await whereOf('syndic.copropriete.tantiemes', 'syndicateLot')).toEqual({
      syndicate: { tenantId: TENANT_ID },
      generalShares: { gt: 1 }
    });
  });

  it('copropriétaires : fiche du lot ou profil de propriétaire actif', async () => {
    expect(await whereOf('syndic.copropriete.coproprietaires', 'syndicateLot')).toEqual({
      syndicate: { tenantId: TENANT_ID },
      OR: [
        { ownerContactId: { not: null } },
        { coownerId: { not: null } },
        { ownerProfiles: { some: { isActive: true } } }
      ]
    });
  });

  it('budget approuvé : statut approuvé ou révisé, ou date d’approbation', async () => {
    expect(await whereOf('syndic.budget.approuve', 'syndicateBudget')).toEqual({
      syndicate: { tenantId: TENANT_ID },
      OR: [{ status: { in: ['APPROVED', 'REVISED'] } }, { approvedAt: { not: null } }]
    });
  });

  it('appel de fonds : hors lot d’appels en brouillon', async () => {
    expect(await whereOf('syndic.budget.appel-fonds', 'chargeCall')).toEqual({
      syndicate: { tenantId: TENANT_ID },
      OR: [{ batchId: null }, { batch: { status: { not: 'DRAFT' } } }]
    });
  });

  it('programmation : seulement active', async () => {
    expect(await whereOf('syndic.budget.programmation', 'syndicChargeSchedule')).toEqual({
      tenantId: TENANT_ID,
      active: true
    });
  });

  it('moyen de paiement : compte de réception de copropriété, puis moyen de paiement actif', async () => {
    expect(await whereOf('syndic.paiement.compte', 'receivingAccount')).toEqual({
      tenantId: TENANT_ID,
      scope: 'SYNDICATE',
      isActive: true
    });
    expect(await whereOf('syndic.paiement.compte', 'syndicPaymentMethod')).toEqual({
      syndicate: { tenantId: TENANT_ID },
      isActive: true
    });
  });

  it('compte marchand : propre à une copropriété, actif, réel et paramétré (règle commune)', async () => {
    expect(await whereOf('syndic.paiement.en-ligne', 'syndicPaymentGatewayConfig')).toEqual({
      tenantId: TENANT_ID,
      isActive: true,
      mode: 'LIVE',
      merchantId: { not: null },
      apiKeyEncrypted: { not: null }
    });
  });

  it('prélèvement : créancier de copropriété actif, puis mandat de portée SYNDIC_LOT', async () => {
    expect(await whereOf('syndic.paiement.prelevement', 'directDebitCreditor')).toEqual({
      tenantId: TENANT_ID,
      scope: 'SYNDIC_LOT',
      isActive: true
    });
    expect(await whereOf('syndic.paiement.prelevement', 'directDebitMandate')).toEqual({
      tenantId: TENANT_ID,
      scope: 'SYNDIC_LOT'
    });
  });

  it('convocation : marqueur d’envoi d’une assemblée', async () => {
    expect(await whereOf('syndic.assemblee.convocation', 'notificationMarker')).toEqual({
      tenantId: TENANT_ID,
      kind: 'SYNDIC_MEETING_CONVOCATION_DELIVERY',
      entityType: 'GeneralMeeting'
    });
  });

  it('portail : client copropriétaire, ou profil de lot avec accès ouvert', async () => {
    expect(await whereOf('syndic.assemblee.portail', 'tenantClient')).toEqual({
      tenantId: TENANT_ID,
      clientType: 'CO_OWNER'
    });
    expect(await whereOf('syndic.assemblee.portail', 'lotOwnerProfile')).toEqual({
      lot: { syndicate: { tenantId: TENANT_ID } },
      portalAccessEnabled: true
    });
  });
});

describe('syndicTrack — liens', () => {
  const SUFFIXES: Record<string, string> = {
    'syndic.copropriete.lots': '/lots',
    'syndic.copropriete.tantiemes': '/lots',
    'syndic.copropriete.coproprietaires': '/lots',
    'syndic.copropriete.document': '/documents',
    'syndic.copropriete.prestataire': '/prestataires',
    'syndic.budget.cree': '/budgets',
    'syndic.budget.approuve': '/budgets',
    'syndic.budget.appel-fonds': '/charges',
    'syndic.budget.programmation': '/programmation',
    'syndic.budget.fonds': '/finances',
    'syndic.budget.encaissement': '/charges',
    'syndic.paiement.compte': '/paiements-en-ligne',
    'syndic.paiement.mobile': '/paiements-en-ligne',
    'syndic.paiement.en-ligne': '/paiements-en-ligne?tab=en-ligne',
    'syndic.paiement.prelevement': '/prelevements',
    'syndic.assemblee.planifiee': '/assemblees',
    'syndic.assemblee.resolutions': '/assemblees',
    'syndic.assemblee.convocation': '/assemblees',
    'syndic.assemblee.portail': '/profils-incidents'
  };

  it('couvre chaque objectif métier sauf la création', () => {
    expect(Object.keys(SUFFIXES).sort()).toEqual(
      businessObjectives
        .map(o => o.key)
        .filter(key => key !== 'syndic.copropriete.creee')
        .sort()
    );
  });

  it('la création mène toujours à la liste des copropriétés', async () => {
    const db = emptyDb();
    db.syndicate.findFirst.mockResolvedValue({ id: SYNDIC_ID });
    const href = await objective('syndic.copropriete.creee').href(createTestOnboardingContext({ db }));
    expect(href).toBe('/tenant/tenant-1/syndics');
  });

  it.each(Object.entries(SUFFIXES))('%s vise la copropriété de référence (%s)', async (key, suffix) => {
    const db = emptyDb();
    db.syndicate.findFirst.mockResolvedValue({ id: SYNDIC_ID });
    const href = await objective(key).href(createTestOnboardingContext({ db }));
    expect(href).toBe(`/tenant/tenant-1/syndics/${SYNDIC_ID}${suffix}`);
  });

  it.each(Object.keys(SUFFIXES))('%s se replie sur la liste sans copropriété', async key => {
    const href = await objective(key).href(createTestOnboardingContext({ db: emptyDb() }));
    expect(href).toBe('/tenant/tenant-1/syndics');
  });

  it('retient la copropriété active la plus récente avant toute autre', async () => {
    const db = emptyDb();
    db.syndicate.findFirst.mockResolvedValueOnce({ id: 'active-1' }).mockResolvedValue({ id: 'other' });
    const href = await objective('syndic.copropriete.lots').href(createTestOnboardingContext({ db }));
    expect(href).toBe('/tenant/tenant-1/syndics/active-1/lots');
    expect(db.syndicate.findFirst).toHaveBeenCalledTimes(1);
  });

  it('se replie sur la plus récente quand aucune n’est active', async () => {
    const db = emptyDb();
    db.syndicate.findFirst.mockResolvedValueOnce(null).mockResolvedValue({ id: 'liquidation-1' });
    const href = await objective('syndic.copropriete.lots').href(createTestOnboardingContext({ db }));
    expect(href).toBe('/tenant/tenant-1/syndics/liquidation-1/lots');
  });

  it('lit la copropriété de référence une seule fois par calcul (memo)', async () => {
    const db = emptyDb();
    db.syndicate.findFirst.mockResolvedValue({ id: SYNDIC_ID });
    const ctx = createTestOnboardingContext({ db });
    await Promise.all([
      objective('syndic.copropriete.creee').detect(ctx),
      ...Object.keys(SUFFIXES).map(key => objective(key).href(ctx))
    ]);
    expect(db.syndicate.findFirst).toHaveBeenCalledTimes(1);
    expect(FOCUS_SYNDICATE_MEMO_KEY).toBe('syndic.copropriete-courante');
  });
});

describe('syndicTrack — lecture seule', () => {
  it('ne fait que des lectures cloisonnées quand tout est fait', async () => {
    const db = emptyDb();
    for (const name of MODELS) db[name].findFirst.mockResolvedValue(ROW);
    const ctx = createTestOnboardingContext({ db });
    const results = await Promise.all(businessObjectives.map(o => o.detect(ctx)));
    expect(results.every(Boolean)).toBe(true);
    expectTenantScoped(db);
  });
});
