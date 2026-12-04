/**
 * Détections partagées de l'assistant de démarrage (spec 051) : une seule règle par
 * objectif commun à plusieurs parcours, requêtes cloisonnées et légères, et branchement
 * effectif de chaque parcours concerné sur ces règles.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  hasCrmContact,
  hasCustomDocumentTemplate,
  hasDirectDebitSetup,
  hasLiveAgencyGateway,
  hasLiveSyndicateGateway,
  LIVE_GATEWAY_WHERE,
  SHIPPED_TEMPLATE_NAME_SUFFIX
} from '../../src/lib/onboarding/shared-detections';
import { agencyTrack } from '../../src/lib/onboarding/tracks/agency';
import { promoterTrack } from '../../src/lib/onboarding/tracks/promoter';
import { syndicTrack } from '../../src/lib/onboarding/tracks/syndic';
import type { OnboardingTrackDefinition } from '../../src/lib/onboarding/types';
import { createTestOnboardingContext, fakeModel, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-1';
const ROW = { id: 'row-1' };

const MODELS = [
  'documentTemplate',
  'paymentGatewayConfig',
  'syndicPaymentGatewayConfig',
  'directDebitCreditor',
  'directDebitMandate',
  'crmContact'
] as const;
type ModelName = (typeof MODELS)[number];

function emptyDb(): FakeOnboardingDb {
  return Object.fromEntries(MODELS.map(name => [name, fakeModel()]));
}

function ctxOf(db: FakeOnboardingDb) {
  return createTestOnboardingContext({ db, tenantId: TENANT_ID });
}

function argsOf(db: FakeOnboardingDb, model: ModelName, call = 0): { where: Record<string, unknown>; select: unknown } {
  return db[model].findFirst.mock.calls[call][0];
}

function objectiveOf(track: OnboardingTrackDefinition, key: string) {
  const found = track.stages.flatMap(stage => stage.objectives).find(objective => objective.key === key);
  if (!found) throw new Error(`Objectif absent : ${key}`);
  return found;
}

describe('hasCustomDocumentTemplate', () => {
  it('cherche un modèle actif de l’agence, déposé par un membre, hors nom livré', async () => {
    const db = emptyDb();
    expect(await hasCustomDocumentTemplate(ctxOf(db))).toBe(false);
    expect(argsOf(db, 'documentTemplate')).toEqual({
      where: {
        tenant_id: TENANT_ID,
        status: 'ACTIVE',
        createdBy: { memberships: { some: { tenantId: TENANT_ID } } },
        NOT: { name: { endsWith: '(Par défaut)' } }
      },
      select: { id: true }
    });
  });

  it('est fait dès qu’un tel modèle existe', async () => {
    const db = emptyDb();
    db.documentTemplate.findFirst.mockResolvedValue(ROW);
    expect(await hasCustomDocumentTemplate(ctxOf(db))).toBe(true);
  });

  it('le suffixe recopié correspond au nom de chaque modèle livré (sans charger le service)', () => {
    // Lecture du source plutôt qu'un import : le service charge fichiers et DOCX.
    const source = fs.readFileSync(
      path.join(__dirname, '../../src/services/default-document-templates-seeding.ts'),
      'utf8'
    );
    const block = source.slice(source.indexOf('export const DEFAULT_TEMPLATES'));
    const names = [...block.slice(0, block.indexOf('];')).matchAll(/\bname:\s*'([^']+)'/g)].map(match => match[1]);
    expect(names.length).toBeGreaterThanOrEqual(4);
    for (const name of names) expect(name.endsWith(SHIPPED_TEMPLATE_NAME_SUFFIX)).toBe(true);
  });

  it('l’assistant ne charge plus le service des modèles livrés', () => {
    const dir = path.join(__dirname, '../../src/lib/onboarding');
    const files = [
      ...fs.readdirSync(dir).map(name => path.join(dir, name)),
      ...fs.readdirSync(path.join(dir, 'tracks')).map(name => path.join(dir, 'tracks', name))
    ].filter(file => file.endsWith('.ts'));
    for (const file of files) {
      expect(fs.readFileSync(file, 'utf8')).not.toMatch(/default-document-templates-seeding'/);
    }
  });
});

describe('paiement en ligne', () => {
  it('critère commun : actif, réel, identifiant marchand et clé enregistrés', () => {
    expect(LIVE_GATEWAY_WHERE).toEqual({
      isActive: true,
      mode: 'LIVE',
      merchantId: { not: null },
      apiKeyEncrypted: { not: null }
    });
  });

  it.each([
    ['agence', hasLiveAgencyGateway, 'paymentGatewayConfig'],
    ['copropriété', hasLiveSyndicateGateway, 'syndicPaymentGatewayConfig']
  ] as const)('compte marchand %s : même critère sur sa table (%s)', async (_label, detect, model) => {
    const db = emptyDb();
    expect(await detect(ctxOf(db))).toBe(false);
    expect(argsOf(db, model)).toEqual({ where: { tenantId: TENANT_ID, ...LIVE_GATEWAY_WHERE }, select: { id: true } });
    db[model].findFirst.mockResolvedValue(ROW);
    expect(await detect(ctxOf(db))).toBe(true);
  });

  it('un compte marchand de l’agence ne vaut pas pour une copropriété, ni l’inverse', async () => {
    const agencyOnly = emptyDb();
    agencyOnly.paymentGatewayConfig.findFirst.mockResolvedValue(ROW);
    expect(await hasLiveSyndicateGateway(ctxOf(agencyOnly))).toBe(false);
    const syndicOnly = emptyDb();
    syndicOnly.syndicPaymentGatewayConfig.findFirst.mockResolvedValue(ROW);
    expect(await hasLiveAgencyGateway(ctxOf(syndicOnly))).toBe(false);
  });
});

describe('hasDirectDebitSetup', () => {
  it.each(['RENTAL_LEASE', 'SYNDIC_LOT'] as const)('%s : créancier actif, puis mandat de la portée', async scope => {
    const db = emptyDb();
    expect(await hasDirectDebitSetup(scope)(ctxOf(db))).toBe(false);
    expect(argsOf(db, 'directDebitCreditor')).toEqual({
      where: { tenantId: TENANT_ID, scope, isActive: true },
      select: { id: true }
    });
    expect(argsOf(db, 'directDebitMandate')).toEqual({ where: { tenantId: TENANT_ID, scope }, select: { id: true } });
  });

  it('un créancier actif suffit, sans lire les mandats', async () => {
    const db = emptyDb();
    db.directDebitCreditor.findFirst.mockResolvedValue(ROW);
    expect(await hasDirectDebitSetup('RENTAL_LEASE')(ctxOf(db))).toBe(true);
    expect(db.directDebitMandate.findFirst).not.toHaveBeenCalled();
  });

  it('un premier mandat suffit, même sans créancier actif', async () => {
    const db = emptyDb();
    db.directDebitMandate.findFirst.mockResolvedValue(ROW);
    expect(await hasDirectDebitSetup('SYNDIC_LOT')(ctxOf(db))).toBe(true);
  });
});

describe('hasCrmContact', () => {
  it('premier contact du CRM de l’agence', async () => {
    const db = emptyDb();
    expect(await hasCrmContact(ctxOf(db))).toBe(false);
    expect(argsOf(db, 'crmContact')).toEqual({ where: { tenantId: TENANT_ID }, select: { id: true } });
    db.crmContact.findFirst.mockResolvedValue(ROW);
    expect(await hasCrmContact(ctxOf(db))).toBe(true);
  });
});

describe('branchement des parcours sur les règles communes', () => {
  it.each([
    ['locatif.modele-document.personnalise', agencyTrack, hasCustomDocumentTemplate],
    ['promotion.vente.modele-document', promoterTrack, hasCustomDocumentTemplate],
    ['locatif.paiement-en-ligne.active', agencyTrack, hasLiveAgencyGateway],
    ['promotion.vente.paiement-en-ligne', promoterTrack, hasLiveAgencyGateway],
    ['syndic.paiement.en-ligne', syndicTrack, hasLiveSyndicateGateway],
    ['locatif.contact.ajoute', agencyTrack, hasCrmContact],
    ['promotion.vente.prospect', promoterTrack, hasCrmContact]
  ] as const)('%s utilise la détection commune', (key, track, detect) => {
    expect(objectiveOf(track, key).detect).toBe(detect);
  });

  it.each([
    ['locatif.prelevement.configure', 'RENTAL_LEASE', agencyTrack],
    ['syndic.paiement.prelevement', 'SYNDIC_LOT', syndicTrack]
  ] as const)('%s : prélèvement commun de portée %s', async (key, scope, track) => {
    const db = emptyDb();
    db.directDebitCreditor.findFirst.mockImplementation(async (args: { where: { scope: string } }) =>
      args.where.scope === scope ? ROW : null
    );
    expect(await objectiveOf(track, key).detect(ctxOf(db))).toBe(true);
    expect(argsOf(db, 'directDebitCreditor').where).toEqual({ tenantId: TENANT_ID, scope, isActive: true });
  });
});
