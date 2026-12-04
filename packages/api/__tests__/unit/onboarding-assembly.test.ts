/**
 * Assistant de démarrage (spec 051) : assemblage registre + moteur + VRAIS parcours, pour
 * chaque situation réelle d'abonnement (packs du catalogue, espaces particuliers).
 *
 * La base est factice (aucune ligne, ou une ligne partout) ; packs, modules et
 * fonctionnalités viennent du vrai catalogue (`DEFAULT_CATALOG`, `featuresForModules`),
 * comme `getEntitlements` les calcule pour le service. Aucun module lourd n'est chargé :
 * journal et client Prisma de l'application sont remplacés.
 */
jest.mock('../../src/utils/logger', () => {
  const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return { logger, default: logger };
});
jest.mock('../../src/utils/database', () => ({ prisma: {} }));

import { evaluateOnboarding, renderOnboardingProgress } from '../../src/lib/onboarding/engine';
import { tracksForTenant } from '../../src/lib/onboarding/registry';
import type {
  OnboardingObjectiveView,
  OnboardingProgress,
  OnboardingTrackKey,
  OnboardingTrackView
} from '../../src/lib/onboarding/types';
import { DEFAULT_CATALOG, EXTENSION, PACK } from '../../src/lib/subscription/catalog';
import { featuresForModules } from '../../src/lib/subscription/features';
import { logger } from '../../src/utils/logger';
import { createTestOnboardingContext, type FakeOnboardingDb } from '../helpers/onboarding-test-context';

const TENANT_ID = 'tenant-assemblage';
const HREF_PREFIX = `/tenant/${TENANT_ID}/`;

/** Ligne renvoyée par chaque `findFirst` d'une base « tout est fait » : tous les champs lus sont remplis. */
const FULL_ROW = {
  id: 'row-1',
  contactPhone: '+225 01 02 03 04 05',
  contactEmail: 'agence@example.test',
  address: 'Abidjan',
  logoUrl: '/uploads/logos/logo.png',
  legalName: 'Agence SARL',
  documentSignaturePath: 'signature.png',
  documentStampPath: 'cachet.png',
  taxpayerNumber: 'CI-0000000'
};

interface RecordedCall {
  model: string;
  method: string;
  args: { where?: Record<string, unknown> };
}

/** Base factice : chaque modèle répond vide (`full: false`) ou avec une ligne (`full: true`). */
function fakeDb(full: boolean, calls: RecordedCall[]): FakeOnboardingDb {
  const models = new Map<string, Record<string, jest.Mock>>();
  const respond = (method: string): unknown => {
    if (method === 'count') return full ? 10 : 0;
    if (method === 'findMany') return full ? [FULL_ROW] : [];
    return full ? FULL_ROW : null;
  };
  const modelFor = (model: string): Record<string, jest.Mock> =>
    new Proxy({} as Record<string, jest.Mock>, {
      get(target, method: string) {
        if (!(method in target)) {
          target[method] = jest.fn(async (args: RecordedCall['args']) => {
            calls.push({ model, method, args });
            return respond(method);
          });
        }
        return target[method];
      }
    });
  return new Proxy({} as FakeOnboardingDb, {
    get(_target, model: string) {
      if (!models.has(model)) models.set(model, modelFor(model));
      return models.get(model);
    }
  });
}

/** Le `where` nomme l'agence, directement ou par une relation parente (`syndicate: { tenantId }`). */
function namesTenant(model: string, where: Record<string, unknown> | undefined): boolean {
  if (!where) return false;
  if (where.tenantId === TENANT_ID || where.tenant_id === TENANT_ID) return true;
  if (model === 'tenant' && where.id === TENANT_ID) return true;
  return Object.entries(where).some(
    ([key, value]) =>
      key !== 'OR' &&
      key !== 'NOT' &&
      value != null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      namesTenant('', value as Record<string, unknown>)
  );
}

interface Situation {
  label: string;
  packs: string[];
  tenantType: 'AGENCY' | 'OPERATOR' | 'PARTICULIER';
  tracks: OnboardingTrackKey[];
}

const SITUATIONS: Situation[] = [
  { label: 'pack Agence', packs: [PACK.AGENCE], tenantType: 'AGENCY', tracks: ['AGENCY'] },
  { label: 'pack Syndic', packs: [PACK.SYNDIC], tenantType: 'AGENCY', tracks: ['SYNDIC'] },
  { label: 'pack Promoteur', packs: [PACK.PROMOTEUR], tenantType: 'AGENCY', tracks: ['PROMOTER'] },
  {
    label: 'Opérateur intégré',
    packs: [PACK.INTEGRE],
    tenantType: 'OPERATOR',
    tracks: ['AGENCY', 'SYNDIC', 'PROMOTER']
  },
  {
    label: 'Patrimoine Essentiel',
    packs: [PACK.PATRIMOINE_ESSENTIEL],
    tenantType: 'AGENCY',
    tracks: ['PATRIMOINE']
  },
  { label: 'Patrimoine Pro', packs: [PACK.PATRIMOINE_PRO], tenantType: 'AGENCY', tracks: ['PATRIMOINE'] },
  {
    label: 'Particulier Gratuit',
    packs: [PACK.PARTICULIER_GRATUIT],
    tenantType: 'PARTICULIER',
    tracks: ['PATRIMOINE']
  },
  {
    label: 'Particulier Plus',
    packs: [PACK.PARTICULIER_PLUS],
    tenantType: 'PARTICULIER',
    tracks: ['PATRIMOINE']
  }
];

/** Modules du pack dans le catalogue de référence, puis fonctionnalités ouvertes. */
function featuresOf(packs: readonly string[]): string[] {
  const modules = DEFAULT_CATALOG.filter(item => item.kind === 'PACK' && packs.includes(item.code)).flatMap(
    item => item.modules
  );
  return featuresForModules(modules);
}

interface Run {
  progress: OnboardingProgress;
  calls: RecordedCall[];
}

async function run(situation: Situation, full: boolean, extraCodes: string[] = []): Promise<Run> {
  const calls: RecordedCall[] = [];
  const ctx = createTestOnboardingContext({
    db: fakeDb(full, calls),
    tenantId: TENANT_ID,
    tenantType: situation.tenantType,
    packs: [...situation.packs, ...extraCodes],
    features: featuresOf(situation.packs)
  });
  const tenantTracks = tracksForTenant({ packs: [...situation.packs, ...extraCodes] });
  const raw = await evaluateOnboarding(tenantTracks, ctx);
  return { progress: renderOnboardingProgress(raw, { canManage: false }), calls };
}

const objectivesOf = (track: OnboardingTrackView): OnboardingObjectiveView[] =>
  track.stages.flatMap(stage => stage.objectives);

const keysOf = (progress: OnboardingProgress): string[] =>
  progress.tracks.flatMap(track => objectivesOf(track).map(objective => objective.key));

/** Tolérance : chaque poids est arrondi à 2 décimales (écart ≤ 0,005 par objectif). */
function expectSumsTo100(values: number[]): void {
  const total = values.reduce((sum, value) => sum + value, 0);
  expect(Math.abs(total - 100)).toBeLessThanOrEqual(0.005 * values.length + 1e-9);
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe.each(SITUATIONS)('assemblage — $label', situation => {
  it('ouvre les parcours attendus, avec le pack qui les ouvre', async () => {
    const { progress } = await run(situation, false);
    expect(progress.tracks.map(track => track.key)).toEqual(situation.tracks);
    for (const track of progress.tracks) expect(track.packs).toEqual(situation.packs);
  });

  it('chaque parcours totalise 100 points effectifs, par objectif et par étape', async () => {
    const { progress } = await run(situation, false);
    for (const track of progress.tracks) {
      expectSumsTo100(objectivesOf(track).map(objective => objective.points));
      expectSumsTo100(track.stages.map(stage => stage.pointsTotal));
    }
  });

  it('base vide : 0 %, tout à faire, trois prochaines étapes, aucune détection en échec', async () => {
    const { progress } = await run(situation, false);
    expect(progress.percent).toBe(0);
    expect(progress.completed).toBe(false);
    expect(progress.doneCount).toBe(0);
    expect(progress.totalCount).toBe(new Set(keysOf(progress)).size);
    expect(progress.nextObjectives).toHaveLength(3);
    for (const track of progress.tracks) {
      expect(track.percent).toBe(0);
      for (const objective of objectivesOf(track)) expect(objective.status).toBe('TODO');
    }
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('tout détecté : 100 % et completed, aucune détection en échec', async () => {
    const { progress } = await run(situation, true);
    expect(progress.percent).toBe(100);
    expect(progress.completed).toBe(true);
    expect(progress.doneCount).toBe(progress.totalCount);
    expect(progress.nextObjectives).toEqual([]);
    for (const track of progress.tracks) {
      expect(track.percent).toBe(100);
      expect(track.doneCount).toBe(track.totalCount);
      for (const objective of objectivesOf(track)) expect(objective.status).toBe('DONE');
      for (const stage of track.stages) expect(stage.pointsEarned).toBe(stage.pointsTotal);
    }
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('aucune clé en double dans un parcours, libellés traduits non vides', async () => {
    const { progress } = await run(situation, false);
    for (const track of progress.tracks) {
      const keys = objectivesOf(track).map(objective => objective.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const objective of objectivesOf(track)) {
        expect(objective.label.trim()).not.toBe('');
        expect(objective.description.trim()).not.toBe('');
      }
    }
  });

  it.each([false, true])('liens dans l’espace de l’agence (base pleine : %s)', async full => {
    const { progress } = await run(situation, full);
    const hrefs = progress.tracks.flatMap(track => objectivesOf(track).map(objective => objective.href));
    expect(hrefs.some(href => href != null)).toBe(true);
    for (const href of hrefs) if (href != null) expect(href.startsWith(HREF_PREFIX)).toBe(true);
  });

  it.each([false, true])('lectures seules, chacune nommant l’agence (base pleine : %s)', async full => {
    const { calls } = await run(situation, full);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(['findFirst', 'count']).toContain(call.method);
      expect({ model: call.model, scoped: namesTenant(call.model, call.args?.where) }).toEqual({
        model: call.model,
        scoped: true
      });
    }
  });

  it('bloc « Mon agence » : présent pour une agence, absent pour un espace particulier', async () => {
    const { progress } = await run(situation, false);
    for (const track of progress.tracks) {
      const agencyKeys = objectivesOf(track).filter(objective => objective.key.startsWith('agence.'));
      if (situation.tenantType === 'PARTICULIER') {
        expect(agencyKeys).toEqual([]);
        expect(track.stages.map(stage => stage.key)).not.toContain('agence');
      } else {
        expect(agencyKeys).toHaveLength(8);
        expect(track.stages[0].key).toBe('agence');
      }
    }
  });
});

describe('assemblage — règles propres à un parcours', () => {
  const byLabel = (label: string): Situation => {
    const found = SITUATIONS.find(situation => situation.label === label);
    if (!found) throw new Error(label);
    return found;
  };

  it.each(['Patrimoine Essentiel', 'Patrimoine Pro', 'Particulier Gratuit', 'Particulier Plus'])(
    '%s : la gestion locative directe (RENTAL) ouvre location et loyer encaissé',
    async label => {
      const situation = byLabel(label);
      expect(featuresOf(situation.packs)).toContain('RENTAL');
      const keys = keysOf((await run(situation, false)).progress);
      expect(keys).toEqual(expect.arrayContaining(['patrimoine.location', 'patrimoine.loyer-encaisse']));
    }
  );

  it.each(['Particulier Gratuit', 'Particulier Plus'])(
    '%s : sans écrans d’agence (entités, plan de trésorerie, accès tiers)',
    async label => {
      const keys = keysOf((await run(byLabel(label), false)).progress);
      for (const key of ['patrimoine.entite-detentrice', 'patrimoine.echeances-fiscales', 'patrimoine.acces-tiers']) {
        expect(keys).not.toContain(key);
      }
    }
  );

  it.each(['pack Promoteur', 'Opérateur intégré'])('%s : la saisie d’avancement n’est jamais proposée', async label => {
    const keys = keysOf((await run(byLabel(label), false, [EXTENSION.INVENTAIRE_WHATSAPP])).progress);
    expect(keys).not.toContain('promotion.chantier.avancement');
  });

  it('Promoteur : l’inventaire WhatsApp n’apparaît qu’avec son extension, total toujours à 100', async () => {
    const situation = byLabel('pack Promoteur');
    const without = await run(situation, false);
    const withExtension = await run(situation, false, [EXTENSION.INVENTAIRE_WHATSAPP]);
    expect(keysOf(without.progress)).not.toContain('promotion.stock.whatsapp');
    expect(keysOf(withExtension.progress)).toContain('promotion.stock.whatsapp');
    for (const { progress } of [without, withExtension]) {
      expectSumsTo100(objectivesOf(progress.tracks[0]).map(objective => objective.points));
    }
  });

  it('Opérateur intégré : le bloc commun compte une fois dans les totaux globaux', async () => {
    const { progress } = await run(byLabel('Opérateur intégré'), false);
    const perTrack = progress.tracks.reduce((sum, track) => sum + track.totalCount, 0);
    expect(progress.totalCount).toBe(perTrack - 2 * 8);
  });
});
