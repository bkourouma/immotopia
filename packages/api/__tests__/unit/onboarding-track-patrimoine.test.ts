/**
 * Parcours « Patrimoine » de l'assistant de démarrage (spec 051, §6) : structure, poids,
 * détection de chaque objectif, cloisonnement des requêtes, liens et applicabilité
 * (agence Patrimoine / espace particulier).
 */
import { validateTrack } from '../../src/lib/onboarding/track-validation';
import { agencyCommonStage } from '../../src/lib/onboarding/tracks/common';
import { OWN_PROPERTY_MEMO_KEY, patrimoineTrack } from '../../src/lib/onboarding/tracks/patrimoine';
import type { OnboardingObjectiveDefinition } from '../../src/lib/onboarding/types';
import { createTestOnboardingContext, fakeModel, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-1';
const PROPERTY_ID = 'prop-1';
const PATRIMOINE_FEATURES = ['CORE', 'RENTAL', 'PATRIMOINE'];
const OWN_PROPERTY = { ownershipType: 'TENANT' };
const SELECT_ID = { select: { id: true } };

const BUSINESS_STAGES = patrimoineTrack.stages.filter(stage => stage.key !== 'agence');
const ALL_OBJECTIVES = patrimoineTrack.stages.flatMap(stage => stage.objectives);

function objective(key: string): OnboardingObjectiveDefinition {
  const found = ALL_OBJECTIVES.find(o => o.key === key);
  if (!found) throw new Error(`Objectif absent : ${key}`);
  return found;
}

function emptyDb(): FakeOnboardingDb {
  return {
    property: fakeModel(),
    asset: fakeModel(),
    assetValuation: fakeModel(),
    propertyLoan: fakeModel(),
    holdingEntity: fakeModel(),
    propertyDocument: fakeModel(),
    patrimonyDocument: fakeModel(),
    rentalLease: fakeModel(),
    rentalPayment: fakeModel(),
    insurancePolicy: fakeModel(),
    patrimonyCashPlanSettings: fakeModel(),
    propertyYieldAssumption: fakeModel(),
    patrimonyScenario: fakeModel(),
    externalAccessGrant: fakeModel()
  };
}

function ctxFor(db: FakeOnboardingDb, tenantType = 'AGENCY') {
  return createTestOnboardingContext({ db, tenantType, features: PATRIMOINE_FEATURES });
}

async function detect(key: string, db: FakeOnboardingDb): Promise<boolean> {
  return objective(key).detect(ctxFor(db));
}

async function hrefOf(key: string, db: FakeOnboardingDb): Promise<string | null> {
  return objective(key).href(ctxFor(db));
}

function dbWithOwnProperty(): FakeOnboardingDb {
  const db = emptyDb();
  db.property.findFirst.mockResolvedValue({ id: PROPERTY_ID });
  return db;
}

describe('patrimoineTrack — structure et poids', () => {
  it('est valide pour validateTrack', () => {
    expect(validateTrack(patrimoineTrack)).toEqual([]);
  });

  it('garde la clé PATRIMOINE et le libellé « Patrimoine »', () => {
    expect(patrimoineTrack.key).toBe('PATRIMOINE');
    expect(patrimoineTrack.label()).toBe('Patrimoine');
  });

  it('commence par le bloc commun « Mon agence »', () => {
    expect(patrimoineTrack.stages[0]).toBe(agencyCommonStage);
  });

  it('porte trois étapes métier de 46, 22 et 20 points, total 100 avec le bloc commun', () => {
    expect(BUSINESS_STAGES.map(stage => [stage.key, stage.label()])).toEqual([
      ['patrimoine.mon-patrimoine', 'Mon patrimoine'],
      ['patrimoine.revenus-protection', 'Revenus et protection'],
      ['patrimoine.pilotage', 'Pilotage']
    ]);
    const totals = patrimoineTrack.stages.map(stage => stage.objectives.reduce((sum, o) => sum + o.points, 0));
    expect(totals).toEqual([12, 46, 22, 20]);
    expect(totals.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('respecte les poids du §6, objectif par objectif', () => {
    const points = Object.fromEntries(BUSINESS_STAGES.flatMap(s => s.objectives).map(o => [o.key, o.points]));
    expect(points).toEqual({
      'patrimoine.bien-detenu': 14,
      'patrimoine.autre-actif': 8,
      'patrimoine.valeur-actif': 8,
      'patrimoine.pret': 6,
      'patrimoine.entite-detentrice': 4,
      'patrimoine.document': 6,
      'patrimoine.location': 8,
      'patrimoine.loyer-encaisse': 4,
      'patrimoine.assurance': 6,
      'patrimoine.echeances-fiscales': 4,
      'patrimoine.hypotheses-rendement': 6,
      'patrimoine.scenario': 8,
      'patrimoine.acces-tiers': 6
    });
  });

  it('a des clés d’objectifs et d’étapes uniques', () => {
    const keys = ALL_OBJECTIVES.map(o => o.key);
    expect(new Set(keys).size).toBe(keys.length);
    const stageKeys = patrimoineTrack.stages.map(s => s.key);
    expect(new Set(stageKeys).size).toBe(stageKeys.length);
  });

  it('donne un libellé et une description non vides, sans « l’agence », à chaque objectif métier', () => {
    for (const o of BUSINESS_STAGES.flatMap(s => s.objectives)) {
      expect(o.label().trim()).not.toBe('');
      expect(o.description().trim()).not.toBe('');
      expect(o.description()).not.toMatch(/agence/i);
    }
  });
});

describe('patrimoineTrack — applicabilité', () => {
  async function applicableKeys(tenantType: string, features = PATRIMOINE_FEATURES): Promise<string[]> {
    const ctx = createTestOnboardingContext({ db: emptyDb(), tenantType, features });
    const keys: string[] = [];
    for (const o of ALL_OBJECTIVES) {
      if (o.appliesTo === undefined || (await o.appliesTo(ctx))) keys.push(o.key);
    }
    return keys;
  }

  it('garde les 21 objectifs pour une agence Patrimoine', async () => {
    expect(await applicableKeys('AGENCY')).toHaveLength(21);
  });

  it('retire pour un espace particulier le bloc commun, les entités, le plan de trésorerie et l’accès tiers', async () => {
    const keys = await applicableKeys('PARTICULIER');
    expect(keys.some(key => key.startsWith('agence.'))).toBe(false);
    expect(keys).toEqual([
      'patrimoine.bien-detenu',
      'patrimoine.autre-actif',
      'patrimoine.valeur-actif',
      'patrimoine.pret',
      'patrimoine.document',
      'patrimoine.location',
      'patrimoine.loyer-encaisse',
      'patrimoine.assurance',
      'patrimoine.hypotheses-rendement',
      'patrimoine.scenario'
    ]);
  });

  it('retire la location et les loyers sans la fonctionnalité RENTAL', async () => {
    const keys = await applicableKeys('AGENCY', ['CORE', 'PATRIMOINE']);
    expect(keys).not.toContain('patrimoine.location');
    expect(keys).not.toContain('patrimoine.loyer-encaisse');
    expect(keys).toHaveLength(19);
  });
});

describe('patrimoine.bien-detenu', () => {
  it('est fait avec un bien détenu en propre, hors archives', async () => {
    const db = dbWithOwnProperty();
    expect(await detect('patrimoine.bien-detenu', db)).toBe(true);
    expect(db.property.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, ownershipType: 'TENANT', status: { not: 'ARCHIVED' } },
      select: { id: true },
      orderBy: { createdAt: 'asc' }
    });
  });

  it('reste à faire sans bien détenu (un bien sous mandat n’est pas renvoyé par le filtre)', async () => {
    expect(await detect('patrimoine.bien-detenu', emptyDb())).toBe(false);
  });

  it('ne lit le bien qu’une fois pour la détection et tous les liens d’un même calcul (memo)', async () => {
    const db = dbWithOwnProperty();
    const ctx = ctxFor(db);
    const business = BUSINESS_STAGES.flatMap(s => s.objectives);
    await Promise.all(business.flatMap(o => [o.detect(ctx), Promise.resolve(o.href(ctx))]));
    expect(db.property.findFirst).toHaveBeenCalledTimes(1);
    expect(OWN_PROPERTY_MEMO_KEY).toBe('patrimoine.bien-detenu');
  });
});

describe('détections — fait / pas fait', () => {
  it.each([
    [
      'patrimoine.autre-actif',
      'asset',
      { tenantId: TENANT_ID, assetClass: { not: 'REAL_ESTATE' }, status: { not: 'ARCHIVED' } }
    ],
    [
      'patrimoine.valeur-actif',
      'assetValuation',
      { tenantId: TENANT_ID, OR: [{ assetId: { not: null } }, { property: OWN_PROPERTY }] }
    ],
    [
      'patrimoine.pret',
      'propertyLoan',
      { tenantId: TENANT_ID, OR: [{ propertyId: null }, { property: OWN_PROPERTY }] }
    ],
    ['patrimoine.entite-detentrice', 'holdingEntity', { tenantId: TENANT_ID, isActive: true }],
    [
      'patrimoine.location',
      'rentalLease',
      { tenant_id: TENANT_ID, status: { not: 'CANCELED' }, property: OWN_PROPERTY }
    ],
    [
      'patrimoine.loyer-encaisse',
      'rentalPayment',
      {
        tenant_id: TENANT_ID,
        status: 'SUCCESS',
        OR: [{ lease_id: null }, { lease: { property: OWN_PROPERTY } }]
      }
    ],
    ['patrimoine.assurance', 'insurancePolicy', { tenantId: TENANT_ID, property: OWN_PROPERTY }],
    [
      'patrimoine.echeances-fiscales',
      'patrimonyCashPlanSettings',
      { tenantId: TENANT_ID, propertyTaxDueMonth: { not: null } }
    ],
    ['patrimoine.hypotheses-rendement', 'propertyYieldAssumption', { tenantId: TENANT_ID, property: OWN_PROPERTY }],
    ['patrimoine.scenario', 'patrimonyScenario', { tenantId: TENANT_ID }],
    ['patrimoine.acces-tiers', 'externalAccessGrant', { tenantId: TENANT_ID }]
  ])('%s lit %s avec le filtre attendu', async (key, model, where) => {
    const db = emptyDb();
    expect(await detect(key, db)).toBe(false);
    db[model].findFirst.mockResolvedValue({ id: 'row-1' });
    expect(await detect(key, db)).toBe(true);
    expect(db[model].findFirst).toHaveBeenLastCalledWith({ where, ...SELECT_ID });
  });
});

describe('pièges des données créées d’office', () => {
  it('l’actif immobilier miroir d’un bien ne compte pas comme « autre actif »', async () => {
    const db = emptyDb();
    await detect('patrimoine.autre-actif', db);
    const { where } = db.asset.findFirst.mock.calls[0][0];
    expect(where.assetClass).toEqual({ not: 'REAL_ESTATE' });
  });

  it('une ligne de plan de trésorerie sans mois d’impôt foncier ne compte pas', async () => {
    const db = emptyDb();
    await detect('patrimoine.echeances-fiscales', db);
    const { where } = db.patrimonyCashPlanSettings.findFirst.mock.calls[0][0];
    expect(where.propertyTaxDueMonth).toEqual({ not: null });
  });
});

describe('patrimoine.document', () => {
  it('est fait avec un document du dossier d’un bien détenu, sans lire les pièces anciennes', async () => {
    const db = emptyDb();
    db.propertyDocument.findFirst.mockResolvedValue({ id: 'doc-1' });
    expect(await detect('patrimoine.document', db)).toBe(true);
    expect(db.propertyDocument.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, property: OWN_PROPERTY },
      ...SELECT_ID
    });
    expect(db.patrimonyDocument.findFirst).not.toHaveBeenCalled();
  });

  it('est fait avec une pièce patrimoniale ancienne ou importée', async () => {
    const db = emptyDb();
    db.patrimonyDocument.findFirst.mockResolvedValue({ id: 'pdoc-1' });
    expect(await detect('patrimoine.document', db)).toBe(true);
    expect(db.patrimonyDocument.findFirst).toHaveBeenCalledWith({ where: { tenantId: TENANT_ID }, ...SELECT_ID });
  });

  it('reste à faire sans aucun document', async () => {
    expect(await detect('patrimoine.document', emptyDb())).toBe(false);
  });
});

describe('patrimoineTrack — liens', () => {
  const base = `/tenant/${TENANT_ID}`;
  const fiche = `${base}/properties/${PROPERTY_ID}`;

  it.each([
    ['patrimoine.bien-detenu', `${base}/properties/new`],
    ['patrimoine.autre-actif', `${base}/patrimoine/actifs`],
    ['patrimoine.valeur-actif', `${fiche}?onglet=patrimoine&rubrique=valorisations`],
    ['patrimoine.pret', `${fiche}?onglet=patrimoine&rubrique=credits`],
    ['patrimoine.entite-detentrice', `${base}/patrimoine/entities`],
    ['patrimoine.document', `${fiche}?onglet=patrimoine&rubrique=documents`],
    ['patrimoine.location', `${base}/rental/leases`],
    ['patrimoine.loyer-encaisse', `${base}/rental/payments`],
    ['patrimoine.assurance', `${fiche}?onglet=assurances`],
    ['patrimoine.echeances-fiscales', `${base}/patrimoine/plan-tresorerie`],
    ['patrimoine.hypotheses-rendement', `${fiche}?onglet=patrimoine&rubrique=synthese`],
    ['patrimoine.scenario', `${base}/patrimoine/projections`],
    ['patrimoine.acces-tiers', `${base}/patrimoine/external-access`]
  ])('avec un bien détenu : %s → %s', async (key, href) => {
    expect(await hrefOf(key, dbWithOwnProperty())).toBe(href);
  });

  it.each([
    ['patrimoine.valeur-actif', `${base}/patrimoine/actifs`],
    ['patrimoine.pret', `${base}/patrimoine/valeur-nette`],
    ['patrimoine.document', `${base}/properties`],
    ['patrimoine.assurance', `${base}/properties`],
    ['patrimoine.hypotheses-rendement', `${base}/properties`]
  ])('sans bien détenu : %s → %s', async (key, href) => {
    expect(await hrefOf(key, emptyDb())).toBe(href);
  });

  it('retombe sur le lien de repli si la lecture du bien échoue', async () => {
    const db = emptyDb();
    db.property.findFirst.mockRejectedValue(new Error('base indisponible'));
    expect(await hrefOf('patrimoine.assurance', db)).toBe(`${base}/properties`);
  });
});

describe('patrimoineTrack — lecture seule et cloisonnement', () => {
  it('ne fait que des lectures, chacune filtrée sur l’espace', async () => {
    const db = dbWithOwnProperty();
    const ctx = ctxFor(db);
    const business = BUSINESS_STAGES.flatMap(s => s.objectives);
    await Promise.all(business.flatMap(o => [o.detect(ctx), Promise.resolve(o.href(ctx))]));

    for (const [modelName, model] of Object.entries(db)) {
      for (const [method, mock] of Object.entries(model)) {
        expect(['findFirst', 'findUnique', 'findMany', 'count']).toContain(method);
        for (const [args] of mock.mock.calls) {
          const where = (args as { where: Record<string, unknown> }).where;
          const field = modelName === 'rentalLease' || modelName === 'rentalPayment' ? 'tenant_id' : 'tenantId';
          expect(where[field]).toBe(TENANT_ID);
          expect(JSON.stringify(args)).not.toContain('include');
        }
      }
    }
  });
});
