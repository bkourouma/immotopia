/**
 * Parcours « Promotion et chantiers » de l'assistant de démarrage (spec 051, §5) :
 * structure et poids, détection de chaque objectif (y compris les données créées
 * d'office), cloisonnement des requêtes, liens et applicabilité.
 */
import { agencyCommonStage } from '../../src/lib/onboarding/tracks/common';
import { LATEST_SITE_MEMO_KEY, promoterTrack } from '../../src/lib/onboarding/tracks/promoter';
import { validateTrack } from '../../src/lib/onboarding/track-validation';
import type { OnboardingObjectiveDefinition } from '../../src/lib/onboarding/types';
import { createTestOnboardingContext, fakeModel, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-1';
const SITE_ID = 'site-42';
const ROW = { id: 'row-1' };

const MODELS = [
  'constructionSite',
  'siteLot',
  'siteBudget',
  'siteProgressEntry',
  'supplier',
  'purchaseOrder',
  'stockSettings',
  'stockLocation',
  'stockItem',
  'stockCount',
  'stockWhatsappRegistration',
  'crmContact',
  'property',
  'saleAgreement',
  'paymentGatewayConfig',
  'documentTemplate'
] as const;

function emptyDb(): FakeOnboardingDb {
  return Object.fromEntries(MODELS.map(name => [name, fakeModel()]));
}

/** Base où chaque `findFirst` renvoie une ligne. */
function fullDb(): FakeOnboardingDb {
  const db = emptyDb();
  for (const model of Object.values(db)) model.findFirst.mockResolvedValue(ROW);
  return db;
}

const businessStages = promoterTrack.stages.slice(1);
const allObjectives = promoterTrack.stages.flatMap(stage => stage.objectives);

function objective(key: string): OnboardingObjectiveDefinition {
  const found = allObjectives.find(o => o.key === key);
  if (!found) throw new Error(`Objectif absent : ${key}`);
  return found;
}

async function detect(key: string, db: FakeOnboardingDb): Promise<boolean> {
  return objective(key).detect(createTestOnboardingContext({ db }));
}

async function href(key: string, db: FakeOnboardingDb): Promise<string | null> {
  return objective(key).href(createTestOnboardingContext({ db }));
}

describe('promoterTrack — structure', () => {
  it('garde sa clé, son libellé et le bloc commun en première étape', () => {
    expect(promoterTrack.key).toBe('PROMOTER');
    expect(promoterTrack.label()).toBe('Promotion et chantiers');
    expect(promoterTrack.stages[0]).toBe(agencyCommonStage);
  });

  it('est valide pour validateTrack', () => {
    expect(validateTrack(promoterTrack)).toEqual([]);
  });

  it('porte les étapes métier attendues avec leurs poids (38/14/18/18)', () => {
    const totals = businessStages.map(stage => [
      stage.key,
      stage.label(),
      stage.objectives.reduce((sum, o) => sum + o.points, 0)
    ]);
    expect(totals).toEqual([
      ['promotion.chantiers', 'Chantiers et lots', 38],
      ['promotion.achats', 'Achats et fournisseurs', 14],
      ['promotion.stock', 'Stock', 18],
      ['promotion.commercialisation', 'Commercialisation', 18]
    ]);
  });

  it('totalise 100 avec le bloc commun de 12', () => {
    const common = agencyCommonStage.objectives.reduce((sum, o) => sum + o.points, 0);
    const total = allObjectives.reduce((sum, o) => sum + o.points, 0);
    expect(common).toBe(12);
    expect(total).toBeCloseTo(100, 6);
  });

  it('respecte le poids de chaque objectif du §5', () => {
    const points = Object.fromEntries(businessStages.flatMap(s => s.objectives).map(o => [o.key, o.points]));
    expect(points).toEqual({
      'promotion.chantier.cree': 12,
      'promotion.chantier.lots': 10,
      'promotion.chantier.budget': 6,
      'promotion.chantier.budget-valide': 4,
      'promotion.chantier.avancement': 6,
      'promotion.achats.fournisseur': 6,
      'promotion.achats.bon-commande': 8,
      'promotion.stock.active': 4,
      'promotion.stock.magasin': 3,
      'promotion.stock.articles': 5,
      'promotion.stock.inventaire': 5,
      'promotion.stock.whatsapp': 1,
      'promotion.vente.prospect': 4,
      'promotion.vente.publication': 3,
      'promotion.vente.premiere': 8,
      'promotion.vente.paiement-en-ligne': 1.5,
      'promotion.vente.modele-document': 1.5
    });
  });

  it('a des clés d’étapes et d’objectifs uniques, préfixées « promotion. »', () => {
    const stageKeys = promoterTrack.stages.map(s => s.key);
    const keys = allObjectives.map(o => o.key);
    expect(new Set(stageKeys).size).toBe(stageKeys.length);
    expect(new Set(keys).size).toBe(keys.length);
    for (const stage of businessStages) {
      expect(stage.key.startsWith('promotion.')).toBe(true);
      for (const o of stage.objectives) expect(o.key.startsWith('promotion.')).toBe(true);
    }
  });

  it('donne un libellé et une description non vides à chaque objectif', () => {
    for (const o of allObjectives) {
      expect(o.label().trim()).not.toBe('');
      expect(o.description().trim()).not.toBe('');
    }
  });
});

describe('promoterTrack — applicabilité', () => {
  it('l’inventaire WhatsApp ne s’applique qu’avec l’extension EXT_INVENTAIRE_WHATSAPP', async () => {
    const whatsapp = objective('promotion.stock.whatsapp');
    const sans = createTestOnboardingContext({ db: emptyDb(), packs: ['PROMOTEUR'] });
    const avec = createTestOnboardingContext({ db: emptyDb(), packs: ['PROMOTEUR', 'EXT_INVENTAIRE_WHATSAPP'] });
    expect(await whatsapp.appliesTo?.(sans)).toBe(false);
    expect(await whatsapp.appliesTo?.(avec)).toBe(true);
  });

  it('la saisie d’avancement s’applique toujours et mène à l’onglet « Avancement » du chantier le plus récent', async () => {
    const avancement = objective('promotion.chantier.avancement');
    expect(avancement.appliesTo).toBeUndefined();
    expect(avancement.points).toBe(6);
    const db = emptyDb();
    db.constructionSite.findFirst.mockResolvedValue({ id: SITE_ID });
    expect(await href('promotion.chantier.avancement', db)).toBe(
      `/tenant/tenant-1/finance/chantiers/${SITE_ID}?onglet=avancement`
    );
    expect(await href('promotion.chantier.avancement', emptyDb())).toBe('/tenant/tenant-1/finance/chantiers');
  });

  it('les autres objectifs métier s’appliquent toujours', () => {
    const conditional = new Set(['promotion.stock.whatsapp']);
    const others = businessStages.flatMap(s => s.objectives).filter(o => !conditional.has(o.key));
    for (const o of others) expect(o.appliesTo).toBeUndefined();
  });
});

/** Objectifs à requête unique : [clé, modèle, where attendu]. */
const SIMPLE_CASES: Array<[string, string, Record<string, unknown>]> = [
  ['promotion.chantier.lots', 'siteLot', { tenantId: TENANT_ID }],
  ['promotion.chantier.budget', 'siteBudget', { tenantId: TENANT_ID }],
  ['promotion.chantier.budget-valide', 'siteBudget', { tenantId: TENANT_ID, status: 'VALIDATED' }],
  ['promotion.chantier.avancement', 'siteProgressEntry', { tenantId: TENANT_ID }],
  ['promotion.achats.fournisseur', 'supplier', { tenantId: TENANT_ID, isActive: true }],
  ['promotion.achats.bon-commande', 'purchaseOrder', { tenantId: TENANT_ID, issuedAt: { not: null } }],
  ['promotion.stock.magasin', 'stockLocation', { tenantId: TENANT_ID, kind: 'WAREHOUSE' }],
  ['promotion.stock.articles', 'stockItem', { tenantId: TENANT_ID, isActive: true }],
  ['promotion.stock.inventaire', 'stockCount', { tenantId: TENANT_ID, status: { in: ['COUNTED', 'VALIDATED'] } }],
  ['promotion.stock.whatsapp', 'stockWhatsappRegistration', { tenantId: TENANT_ID }],
  ['promotion.vente.prospect', 'crmContact', { tenantId: TENANT_ID }],
  [
    'promotion.vente.publication',
    'property',
    { tenantId: TENANT_ID, isPublished: true, transactionModes: { has: 'SALE' } }
  ],
  [
    'promotion.vente.paiement-en-ligne',
    'paymentGatewayConfig',
    { tenantId: TENANT_ID, isActive: true, mode: 'LIVE', merchantId: { not: null }, apiKeyEncrypted: { not: null } }
  ]
];

describe('promoterTrack — détections à requête unique', () => {
  it.each(SIMPLE_CASES)('%s est fait dès qu’une ligne existe (%s)', async (key, model, where) => {
    const db = emptyDb();
    db[model].findFirst.mockResolvedValue(ROW);
    expect(await detect(key, db)).toBe(true);
    expect(db[model].findFirst).toHaveBeenCalledWith({ where, select: { id: true } });
  });

  it.each(SIMPLE_CASES)('%s reste à faire sans ligne (%s)', async (key, model) => {
    const db = emptyDb();
    expect(await detect(key, db)).toBe(false);
    expect(db[model].findFirst).toHaveBeenCalledTimes(1);
  });
});

describe('promotion.chantier.cree', () => {
  it('est fait avec un chantier, lu une seule fois (le plus récent, mémoïsé)', async () => {
    const db = emptyDb();
    db.constructionSite.findFirst.mockResolvedValue({ id: SITE_ID });
    const ctx = createTestOnboardingContext({ db });
    expect(await objective('promotion.chantier.cree').detect(ctx)).toBe(true);
    await objective('promotion.chantier.lots').href(ctx);
    await objective('promotion.chantier.budget').href(ctx);
    expect(db.constructionSite.findFirst).toHaveBeenCalledTimes(1);
    expect(db.constructionSite.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID },
      orderBy: { createdAt: 'desc' },
      select: { id: true }
    });
    expect(LATEST_SITE_MEMO_KEY).toBe('promotion.chantier-recent');
  });

  it('reste à faire sans chantier', async () => {
    expect(await detect('promotion.chantier.cree', emptyDb())).toBe(false);
  });
});

describe('promotion.stock.active', () => {
  it('est fait quand un chantier est passé au stock, sans lire les réglages', async () => {
    const db = emptyDb();
    db.constructionSite.findFirst.mockResolvedValue(ROW);
    expect(await detect('promotion.stock.active', db)).toBe(true);
    expect(db.constructionSite.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, stockEnabledAt: { not: null } },
      select: { id: true }
    });
    expect(db.stockSettings.findFirst).not.toHaveBeenCalled();
  });

  it('est fait quand l’agence a arrêté sa méthode ou ses contrôles', async () => {
    const db = emptyDb();
    db.stockSettings.findFirst.mockResolvedValue(ROW);
    expect(await detect('promotion.stock.active', db)).toBe(true);
    expect(db.stockSettings.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, OR: [{ decisionNote: { not: null } }, { controlsUpdatedAt: { not: null } }] },
      select: { id: true }
    });
  });

  it('reste à faire avec les seuls réglages créés d’office à l’ouverture (motif nul)', async () => {
    // Le filtre exclut la ligne d'`ensureStockSettingsTx` : la base factice ne renvoie rien.
    expect(await detect('promotion.stock.active', emptyDb())).toBe(false);
  });
});

describe('promotion.vente.premiere', () => {
  it('est fait avec un compromis signé ou un acte passé', async () => {
    const db = emptyDb();
    db.saleAgreement.findFirst.mockResolvedValue(ROW);
    expect(await detect('promotion.vente.premiere', db)).toBe(true);
    expect(db.saleAgreement.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, status: { in: ['SIGNED', 'COMPLETED'] } },
      select: { id: true }
    });
    expect(db.property.findFirst).not.toHaveBeenCalled();
  });

  it('est fait avec un bien de l’agence déclaré vendu', async () => {
    const db = emptyDb();
    db.property.findFirst.mockResolvedValue(ROW);
    expect(await detect('promotion.vente.premiere', db)).toBe(true);
    expect(db.property.findFirst).toHaveBeenCalledWith({
      where: { tenantId: TENANT_ID, status: 'SOLD' },
      select: { id: true }
    });
  });

  it('reste à faire sans vente signée ni bien vendu', async () => {
    expect(await detect('promotion.vente.premiere', emptyDb())).toBe(false);
  });
});

describe('promotion.vente.modele-document', () => {
  it('cherche un modèle actif de l’agence déposé par un de ses membres, hors nom livré', async () => {
    const db = emptyDb();
    db.documentTemplate.findFirst.mockResolvedValue(ROW);
    expect(await detect('promotion.vente.modele-document', db)).toBe(true);
    expect(db.documentTemplate.findFirst).toHaveBeenCalledWith({
      where: {
        tenant_id: TENANT_ID,
        status: 'ACTIVE',
        createdBy: { memberships: { some: { tenantId: TENANT_ID } } },
        NOT: { name: { endsWith: '(Par défaut)' } }
      },
      select: { id: true }
    });
  });

  it('reste à faire avec les seuls modèles livrés copiés d’office (déposés par la plateforme)', async () => {
    expect(await detect('promotion.vente.modele-document', emptyDb())).toBe(false);
  });
});

describe('promoterTrack — liens', () => {
  const FIXED: Array<[string, string]> = [
    ['promotion.chantier.cree', '/tenant/tenant-1/finance/chantiers'],
    ['promotion.achats.fournisseur', '/tenant/tenant-1/finance/fournisseurs'],
    ['promotion.achats.bon-commande', '/tenant/tenant-1/finance/bons-de-commande'],
    ['promotion.stock.magasin', '/tenant/tenant-1/finance/stock/parametrage?onglet=lieux'],
    ['promotion.stock.articles', '/tenant/tenant-1/finance/stock/parametrage?onglet=articles'],
    ['promotion.stock.inventaire', '/tenant/tenant-1/finance/stock/inventaire?onglet=inventaire'],
    ['promotion.stock.whatsapp', '/tenant/tenant-1/finance/stock/whatsapp'],
    ['promotion.vente.prospect', '/tenant/tenant-1/crm/contacts'],
    ['promotion.vente.publication', '/tenant/tenant-1/properties'],
    ['promotion.vente.premiere', '/tenant/tenant-1/sales'],
    ['promotion.vente.paiement-en-ligne', '/tenant/tenant-1/settings/finance'],
    ['promotion.vente.modele-document', '/tenant/tenant-1/documents/templates']
  ];

  it.each(FIXED)('%s → %s', async (key, expected) => {
    expect(await href(key, emptyDb())).toBe(expected);
  });

  const BY_SITE: Array<[string, string, string]> = [
    [
      'promotion.chantier.lots',
      `/tenant/tenant-1/finance/chantiers/${SITE_ID}/cloture`,
      '/tenant/tenant-1/finance/chantiers'
    ],
    [
      'promotion.chantier.budget',
      `/tenant/tenant-1/finance/chantiers/${SITE_ID}/budget`,
      '/tenant/tenant-1/finance/chantiers'
    ],
    [
      'promotion.chantier.budget-valide',
      `/tenant/tenant-1/finance/chantiers/${SITE_ID}/budget`,
      '/tenant/tenant-1/finance/chantiers'
    ],
    [
      'promotion.chantier.avancement',
      `/tenant/tenant-1/finance/chantiers/${SITE_ID}?onglet=avancement`,
      '/tenant/tenant-1/finance/chantiers'
    ],
    [
      'promotion.stock.active',
      `/tenant/tenant-1/finance/chantiers/${SITE_ID}/stock`,
      '/tenant/tenant-1/finance/stock/parametrage?onglet=valorisation'
    ]
  ];

  it.each(BY_SITE)('%s → écran du chantier le plus récent quand il existe', async (key, withSite) => {
    const db = emptyDb();
    db.constructionSite.findFirst.mockResolvedValue({ id: SITE_ID });
    expect(await href(key, db)).toBe(withSite);
  });

  it.each(BY_SITE)('%s → écran de repli sans chantier', async (key, _withSite, withoutSite) => {
    expect(await href(key, emptyDb())).toBe(withoutSite);
  });
});

describe('promoterTrack — lecture seule et cloisonnement', () => {
  it('ne fait que des lectures légères, chacune filtrée sur l’agence', async () => {
    const db = fullDb();
    const ctx = createTestOnboardingContext({ db, packs: ['EXT_INVENTAIRE_WHATSAPP'] });
    const businessObjectives = businessStages.flatMap(s => s.objectives);
    await Promise.all(businessObjectives.map(o => o.detect(ctx)));
    await Promise.all(businessObjectives.map(o => o.href(ctx)));

    let calls = 0;
    for (const [modelName, model] of Object.entries(db)) {
      for (const [method, mock] of Object.entries(model)) {
        if (mock.mock.calls.length > 0) expect(method).toBe('findFirst');
        for (const [args] of mock.mock.calls) {
          calls += 1;
          const { where, select } = args as { where: Record<string, unknown>; select: Record<string, unknown> };
          const field = modelName === 'documentTemplate' ? 'tenant_id' : 'tenantId';
          expect(where[field]).toBe(TENANT_ID);
          expect(select).toEqual({ id: true });
        }
      }
    }
    expect(calls).toBeGreaterThan(0);
  });
});
