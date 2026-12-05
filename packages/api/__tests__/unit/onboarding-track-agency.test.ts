/**
 * Parcours « Gestion locative » de l'assistant de démarrage (spec 051, §4) : structure,
 * poids, détection (fait / pas fait), cloisonnement des requêtes par agence et liens.
 */
import { agencyTrack, LATEST_LEASE_MEMO_KEY, MANDATE_PROPERTY_MEMO_KEY } from '../../src/lib/onboarding/tracks/agency';
import { agencyCommonStage } from '../../src/lib/onboarding/tracks/common';
import { validateTrack } from '../../src/lib/onboarding/track-validation';
import type { OnboardingObjectiveDefinition } from '../../src/lib/onboarding/types';
import { createTestOnboardingContext, fakeModel, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-1';

const MODELS = [
  'property',
  'tenantClient',
  'crmContactRole',
  'crmContact',
  'propertyMandate',
  'ownerManagementTerms',
  'agencyFinanceSettings',
  'rentalLease',
  'rentalSecurityDeposit',
  'leaseInspection',
  'documentTemplate',
  'rentalInstallment',
  'rentalPayment',
  'ownerPayout',
  'ownerStatement',
  'paymentGatewayConfig',
  'directDebitCreditor',
  'directDebitMandate',
  'signatureRequest'
] as const;

type ModelName = (typeof MODELS)[number];
type Where = Record<string, unknown>;

function emptyDb(): FakeOnboardingDb {
  return Object.fromEntries(MODELS.map(name => [name, fakeModel()]));
}

/** Le `findFirst` du modèle renvoie une ligne quand `matches(where)` est vrai. */
function rowWhen(db: FakeOnboardingDb, model: ModelName, matches: (where: Where) => boolean, id = 'row-1'): void {
  db[model].findFirst.mockImplementation(async (args: { where: Where }) => (matches(args.where) ? { id } : null));
}

const always = (): boolean => true;

function objective(key: string): OnboardingObjectiveDefinition {
  const found = agencyTrack.stages.flatMap(s => s.objectives).find(o => o.key === key);
  if (!found) throw new Error(`Objectif absent : ${key}`);
  return found;
}

async function detect(key: string, db: FakeOnboardingDb): Promise<boolean> {
  return objective(key).detect(createTestOnboardingContext({ db, tenantId: TENANT_ID }));
}

async function href(key: string, db: FakeOnboardingDb): Promise<string | null> {
  return objective(key).href(createTestOnboardingContext({ db, tenantId: TENANT_ID }));
}

/** Toutes les requêtes émises nomment l'agence (`tenantId` ou `tenant_id`). */
function expectEveryQueryScoped(db: FakeOnboardingDb): number {
  let calls = 0;
  for (const model of Object.values(db)) {
    for (const mock of Object.values(model)) {
      for (const [args] of mock.mock.calls as Array<[{ where: Where }]>) {
        calls += 1;
        const scope = args.where.tenantId ?? args.where.tenant_id;
        expect(scope).toBe(TENANT_ID);
      }
    }
  }
  return calls;
}

const BUSINESS_KEYS = agencyTrack.stages.filter(s => s.key !== 'agence').flatMap(s => s.objectives.map(o => o.key));

describe('agencyTrack — structure et poids', () => {
  it('garde la clé AGENCY, le libellé et le bloc commun en tête', () => {
    expect(agencyTrack.key).toBe('AGENCY');
    expect(agencyTrack.label()).toBe('Gestion locative');
    expect(agencyTrack.stages[0]).toBe(agencyCommonStage);
  });

  it('est valide pour validateTrack', () => {
    expect(validateTrack(agencyTrack)).toEqual([]);
  });

  it('respecte les poids du §4 par étape', () => {
    const totals = Object.fromEntries(
      agencyTrack.stages.map(s => [s.key, s.objectives.reduce((sum, o) => sum + o.points, 0)])
    );
    expect(totals).toEqual({ agence: 12, portefeuille: 36, baux: 30, encaissements: 17, 'en-ligne': 5 });
  });

  it('respecte le poids de chaque objectif', () => {
    const points = Object.fromEntries(
      agencyTrack.stages.filter(s => s.key !== 'agence').flatMap(s => s.objectives.map(o => [o.key, o.points]))
    );
    expect(points).toEqual({
      'locatif.bien.cree': 10,
      'locatif.proprietaire.enregistre': 8,
      'locatif.mandat.cree': 8,
      'locatif.honoraires.definis': 4,
      'locatif.bien.publie': 2,
      'locatif.contact.ajoute': 4,
      'locatif.locataire.enregistre': 6,
      'locatif.bail.cree': 12,
      'locatif.bail.active': 4,
      'locatif.depot-garantie.encaisse': 3,
      'locatif.etat-des-lieux.entree': 3,
      'locatif.modele-document.personnalise': 2,
      'locatif.echeances.generees': 4,
      'locatif.encaissement.enregistre': 6,
      'locatif.reversement.effectue': 5,
      'locatif.releve-gerance.edite': 2,
      'locatif.paiement-en-ligne.active': 2,
      'locatif.portail-proprietaire.ouvert': 2,
      'locatif.prelevement.configure': 0.5,
      'locatif.signature.envoyee': 0.5
    });
  });

  it('a des clés uniques préfixées « locatif. », un libellé et une description non vides', () => {
    expect(new Set(BUSINESS_KEYS).size).toBe(BUSINESS_KEYS.length);
    for (const stage of agencyTrack.stages) expect(stage.label().trim()).not.toBe('');
    for (const key of BUSINESS_KEYS) {
      expect(key.startsWith('locatif.')).toBe(true);
      expect(objective(key).label().trim()).not.toBe('');
      expect(objective(key).description().trim()).not.toBe('');
      expect(objective(key).appliesTo).toBeUndefined();
    }
  });
});

/** Pour chaque objectif : la préparation qui le rend « fait ». */
const DONE_CASES: Array<[string, (db: FakeOnboardingDb) => void]> = [
  ['locatif.bien.cree', db => rowWhen(db, 'property', always)],
  ['locatif.proprietaire.enregistre', db => rowWhen(db, 'tenantClient', w => w.clientType === 'OWNER')],
  ['locatif.mandat.cree', db => rowWhen(db, 'propertyMandate', always)],
  ['locatif.honoraires.definis', db => rowWhen(db, 'ownerManagementTerms', always)],
  ['locatif.bien.publie', db => rowWhen(db, 'property', w => w.isPublished === true)],
  ['locatif.contact.ajoute', db => rowWhen(db, 'crmContact', always)],
  ['locatif.locataire.enregistre', db => rowWhen(db, 'tenantClient', w => w.clientType === 'RENTER')],
  ['locatif.bail.cree', db => rowWhen(db, 'rentalLease', always)],
  ['locatif.bail.active', db => rowWhen(db, 'rentalLease', w => Array.isArray(w.OR))],
  ['locatif.depot-garantie.encaisse', db => rowWhen(db, 'rentalSecurityDeposit', always)],
  ['locatif.etat-des-lieux.entree', db => rowWhen(db, 'leaseInspection', always)],
  ['locatif.modele-document.personnalise', db => rowWhen(db, 'documentTemplate', always)],
  ['locatif.echeances.generees', db => rowWhen(db, 'rentalInstallment', always)],
  ['locatif.encaissement.enregistre', db => rowWhen(db, 'rentalPayment', always)],
  ['locatif.reversement.effectue', db => rowWhen(db, 'ownerPayout', always)],
  ['locatif.releve-gerance.edite', db => rowWhen(db, 'ownerStatement', always)],
  ['locatif.paiement-en-ligne.active', db => rowWhen(db, 'paymentGatewayConfig', always)],
  ['locatif.portail-proprietaire.ouvert', db => rowWhen(db, 'tenantClient', always)],
  ['locatif.prelevement.configure', db => rowWhen(db, 'directDebitCreditor', always)],
  ['locatif.signature.envoyee', db => rowWhen(db, 'signatureRequest', always)]
];

describe('agencyTrack — détection', () => {
  it('couvre chaque objectif métier', () => {
    expect(DONE_CASES.map(([key]) => key).sort()).toEqual([...BUSINESS_KEYS].sort());
  });

  it.each(DONE_CASES)('%s est fait quand la donnée existe', async (key, prepare) => {
    const db = emptyDb();
    prepare(db);
    expect(await detect(key, db)).toBe(true);
    expect(expectEveryQueryScoped(db)).toBeGreaterThan(0);
  });

  it.each(BUSINESS_KEYS)('%s reste à faire dans une agence vide, requêtes cloisonnées', async key => {
    const db = emptyDb();
    expect(await detect(key, db)).toBe(false);
    expect(expectEveryQueryScoped(db)).toBeGreaterThan(0);
  });
});

describe('agencyTrack — règles de détection', () => {
  it('propriétaire : un contact CRM au rôle PROPRIETAIRE actif suffit', async () => {
    const db = emptyDb();
    rowWhen(db, 'crmContactRole', w => w.role === 'PROPRIETAIRE' && w.active === true);
    expect(await detect('locatif.proprietaire.enregistre', db)).toBe(true);
    expect(await detect('locatif.locataire.enregistre', db)).toBe(false);
  });

  it('locataire : un contact CRM au rôle LOCATAIRE actif suffit', async () => {
    const db = emptyDb();
    rowWhen(db, 'crmContactRole', w => w.role === 'LOCATAIRE' && w.active === true);
    expect(await detect('locatif.locataire.enregistre', db)).toBe(true);
  });

  it('honoraires : la ligne des paramètres financiers créée d’office (sans taux ni forfait) ne compte pas', async () => {
    const db = emptyDb();
    rowWhen(db, 'agencyFinanceSettings', w => !('OR' in w));
    expect(await detect('locatif.honoraires.definis', db)).toBe(false);
    const where = db.agencyFinanceSettings.findFirst.mock.calls[0][0].where;
    expect(where.OR).toEqual([{ managementFeeRate: { not: null } }, { managementFeeFixedAmount: { not: null } }]);
  });

  it('honoraires : un taux d’agence fixé suffit', async () => {
    const db = emptyDb();
    rowWhen(db, 'agencyFinanceSettings', w => Array.isArray(w.OR));
    expect(await detect('locatif.honoraires.definis', db)).toBe(true);
  });

  it('bail activé : statut en vigueur ou date de signature', async () => {
    const db = emptyDb();
    await detect('locatif.bail.active', db);
    expect(db.rentalLease.findFirst.mock.calls[0][0].where).toEqual({
      tenant_id: TENANT_ID,
      OR: [{ status: { in: ['ACTIVE', 'SUSPENDED', 'ENDED'] } }, { signed_at: { not: null } }]
    });
  });

  it('dépôt, état des lieux, échéances, encaissement, reversement, signature : filtres exacts', async () => {
    const db = emptyDb();
    for (const key of [
      'locatif.depot-garantie.encaisse',
      'locatif.etat-des-lieux.entree',
      'locatif.echeances.generees',
      'locatif.encaissement.enregistre',
      'locatif.reversement.effectue',
      'locatif.signature.envoyee',
      'locatif.paiement-en-ligne.active'
    ]) {
      await detect(key, db);
    }
    const whereOf = (model: ModelName) => db[model].findFirst.mock.calls[0][0].where;
    expect(whereOf('rentalSecurityDeposit')).toEqual({ tenant_id: TENANT_ID, collected_amount: { gt: 0 } });
    expect(whereOf('leaseInspection')).toEqual({ tenantId: TENANT_ID, type: 'ENTRY', status: 'FINALIZED' });
    expect(whereOf('rentalInstallment')).toEqual({ tenant_id: TENANT_ID, status: { not: 'DRAFT' } });
    expect(whereOf('rentalPayment')).toEqual({
      tenant_id: TENANT_ID,
      status: { in: ['SUCCESS', 'PARTIALLY_REFUNDED', 'REFUNDED'] }
    });
    expect(whereOf('ownerPayout')).toEqual({ tenantId: TENANT_ID, status: 'VALIDATED' });
    expect(whereOf('signatureRequest')).toEqual({ tenantId: TENANT_ID, status: { not: 'DRAFT' } });
    expect(whereOf('paymentGatewayConfig')).toEqual({
      tenantId: TENANT_ID,
      isActive: true,
      mode: 'LIVE',
      merchantId: { not: null },
      apiKeyEncrypted: { not: null }
    });
  });

  it('modèle de document : règle commune (membre de l’agence, hors nom livré « (Par défaut) »)', async () => {
    const db = emptyDb();
    await detect('locatif.modele-document.personnalise', db);
    expect(db.documentTemplate.findFirst.mock.calls[0][0].where).toEqual({
      tenant_id: TENANT_ID,
      status: 'ACTIVE',
      createdBy: { memberships: { some: { tenantId: TENANT_ID } } },
      NOT: { name: { endsWith: '(Par défaut)' } }
    });
  });

  it('portail propriétaire : connexion d’un propriétaire hors collaborateurs, ou témoin posé', async () => {
    const db = emptyDb();
    await detect('locatif.portail-proprietaire.ouvert', db);
    expect(db.tenantClient.findFirst.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_ID,
      clientType: 'OWNER',
      OR: [
        { ownerPortalEnabled: true },
        { user: { lastLoginAt: { not: null }, memberships: { none: { tenantId: TENANT_ID } } } }
      ]
    });
    expect(db.tenantClient.findFirst.mock.calls[0][0].select).toEqual({ id: true });
  });

  it('prélèvement : un mandat de prélèvement de bail suffit, portée gestion locative seulement', async () => {
    const db = emptyDb();
    rowWhen(db, 'directDebitMandate', w => w.scope === 'RENTAL_LEASE');
    expect(await detect('locatif.prelevement.configure', db)).toBe(true);
    expect(db.directDebitCreditor.findFirst.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_ID,
      scope: 'RENTAL_LEASE',
      isActive: true
    });
    expect(db.directDebitMandate.findFirst.mock.calls[0][0].where).toEqual({
      tenantId: TENANT_ID,
      scope: 'RENTAL_LEASE'
    });
  });

  it('lectures légères : chaque findFirst ne sélectionne que l’identifiant', async () => {
    const db = emptyDb();
    for (const key of BUSINESS_KEYS) await detect(key, db);
    for (const model of Object.values(db)) {
      for (const [args] of model.findFirst.mock.calls as Array<[{ select: unknown }]>) {
        expect(args.select).toEqual({ id: true });
      }
    }
  });
});

describe('agencyTrack — liens', () => {
  it.each([
    ['locatif.bien.cree', '/tenant/tenant-1/properties/new'],
    ['locatif.proprietaire.enregistre', '/tenant/tenant-1/crm/contacts/new'],
    ['locatif.mandat.cree', '/tenant/tenant-1/properties'],
    ['locatif.honoraires.definis', '/tenant/tenant-1/settings/finance'],
    ['locatif.bien.publie', '/tenant/tenant-1/properties'],
    ['locatif.contact.ajoute', '/tenant/tenant-1/crm/contacts/new'],
    ['locatif.locataire.enregistre', '/tenant/tenant-1/crm/contacts/new'],
    ['locatif.bail.cree', '/tenant/tenant-1/rental/leases/new'],
    ['locatif.bail.active', '/tenant/tenant-1/rental/leases'],
    ['locatif.depot-garantie.encaisse', '/tenant/tenant-1/rental/leases'],
    ['locatif.etat-des-lieux.entree', '/tenant/tenant-1/rental/leases'],
    ['locatif.modele-document.personnalise', '/tenant/tenant-1/documents/templates'],
    ['locatif.echeances.generees', '/tenant/tenant-1/rental/installments'],
    ['locatif.encaissement.enregistre', '/tenant/tenant-1/rental/payments'],
    ['locatif.reversement.effectue', '/tenant/tenant-1/finance/owner-accounts'],
    ['locatif.releve-gerance.edite', '/tenant/tenant-1/patrimoine/statements'],
    ['locatif.paiement-en-ligne.active', '/tenant/tenant-1/settings/finance'],
    ['locatif.portail-proprietaire.ouvert', '/tenant/tenant-1/settings'],
    ['locatif.prelevement.configure', '/tenant/tenant-1/settings/finance'],
    ['locatif.signature.envoyee', '/tenant/tenant-1/signatures']
  ])('agence vide : %s → %s', async (key, expected) => {
    const db = emptyDb();
    expect(await href(key, db)).toBe(expected);
    expectEveryQueryScoped(db);
  });

  it('mandat : fiche du bien de client sans mandat, onglet « mandat »', async () => {
    const db = emptyDb();
    rowWhen(db, 'property', w => w.ownershipType === 'CLIENT' && w.mandates != null, 'bien-sans-mandat');
    expect(await href('locatif.mandat.cree', db)).toBe('/tenant/tenant-1/properties/bien-sans-mandat?onglet=mandat');
    const call = db.property.findFirst.mock.calls[0][0];
    expect(call.where).toEqual({ tenantId: TENANT_ID, ownershipType: 'CLIENT', mandates: { none: {} } });
    expect(call.orderBy).toEqual({ createdAt: 'desc' });
    expect(db.property.findFirst).toHaveBeenCalledTimes(1);
  });

  it('mandat : tous les biens de client sont déjà sous mandat → le plus récent', async () => {
    const db = emptyDb();
    rowWhen(db, 'property', w => w.ownershipType === 'CLIENT' && w.mandates == null, 'bien-7');
    expect(await href('locatif.mandat.cree', db)).toBe('/tenant/tenant-1/properties/bien-7?onglet=mandat');
    expect(db.property.findFirst).toHaveBeenCalledTimes(2);
    expect(db.property.findFirst.mock.calls[1][0].where).toEqual({ tenantId: TENANT_ID, ownershipType: 'CLIENT' });
    expectEveryQueryScoped(db);
  });

  it('mandat : le bien est lu une seule fois (mémo)', async () => {
    const db = emptyDb();
    rowWhen(db, 'property', always, 'bien-9');
    const ctx = createTestOnboardingContext({ db, tenantId: TENANT_ID });
    await objective('locatif.mandat.cree').href(ctx);
    await objective('locatif.mandat.cree').href(ctx);
    expect(await ctx.memo(MANDATE_PROPERTY_MEMO_KEY, async () => null)).toEqual({ id: 'bien-9' });
    expect(db.property.findFirst).toHaveBeenCalledTimes(1);
  });

  it('publication : page de modification du bien non publié, sinon du plus récent', async () => {
    const db = emptyDb();
    rowWhen(db, 'property', w => w.isPublished === false, 'bien-3');
    expect(await href('locatif.bien.publie', db)).toBe('/tenant/tenant-1/properties/bien-3/edit');
    expect(db.property.findFirst.mock.calls[0][0].where).toEqual({ tenantId: TENANT_ID, isPublished: false });

    const tous = emptyDb();
    rowWhen(tous, 'property', w => w.isPublished == null, 'bien-4');
    expect(await href('locatif.bien.publie', tous)).toBe('/tenant/tenant-1/properties/bien-4/edit');
    expectEveryQueryScoped(tous);
  });

  it.each([
    ['locatif.bail.active', '/tenant/tenant-1/rental/leases/bail-3'],
    ['locatif.depot-garantie.encaisse', '/tenant/tenant-1/rental/leases/bail-3?onglet=deposit'],
    ['locatif.etat-des-lieux.entree', '/tenant/tenant-1/rental/leases/bail-3?onglet=inspections']
  ])('%s → fiche du dernier bail (%s)', async (key, expected) => {
    const db = emptyDb();
    rowWhen(db, 'rentalLease', always, 'bail-3');
    expect(await href(key, db)).toBe(expected);
    expect(db.rentalLease.findFirst.mock.calls[0][0].orderBy).toEqual({ created_at: 'desc' });
  });

  it('le dernier bail est lu une seule fois pour la détection et les liens (mémo)', async () => {
    const db = emptyDb();
    rowWhen(db, 'rentalLease', always, 'bail-3');
    const ctx = createTestOnboardingContext({ db, tenantId: TENANT_ID });
    expect(await objective('locatif.bail.cree').detect(ctx)).toBe(true);
    await objective('locatif.depot-garantie.encaisse').href(ctx);
    await objective('locatif.etat-des-lieux.entree').href(ctx);
    expect(await ctx.memo(LATEST_LEASE_MEMO_KEY, async () => null)).toEqual({ id: 'bail-3' });
    expect(db.rentalLease.findFirst).toHaveBeenCalledTimes(1);
  });
});
