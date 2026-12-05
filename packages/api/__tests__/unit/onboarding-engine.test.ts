/**
 * Assistant de démarrage (spec 051) : moteur de calcul (`evaluateOnboarding`,
 * `renderOnboardingProgress`), avec des parcours factices construits ici.
 */
jest.mock('../../src/utils/logger', () => {
  const logger = { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return { logger, default: logger };
});

import { runWithLanguage, t } from '../../src/i18n';
import {
  DETECTION_CONCURRENCY,
  evaluateOnboarding,
  floorOneDecimal,
  mapWithConcurrency,
  renderOnboardingProgress,
  roundTwoDecimals,
  type RawOnboardingProgress
} from '../../src/lib/onboarding/engine';
import type { TenantTrack } from '../../src/lib/onboarding/registry';
import type {
  OnboardingContext,
  OnboardingObjectiveDefinition,
  OnboardingStageDefinition,
  OnboardingTrackDefinition,
  OnboardingTrackKey
} from '../../src/lib/onboarding/types';
import { logger } from '../../src/utils/logger';
import { createTestOnboardingContext } from '../helpers/onboarding-test-context';

const warn = logger.warn as jest.Mock;

// ------------------------------------------------------------------- fabriques factices

function objective(
  key: string,
  points: number,
  options: Partial<Pick<OnboardingObjectiveDefinition, 'detect' | 'href' | 'appliesTo'>> & { done?: boolean } = {}
): OnboardingObjectiveDefinition {
  return {
    key,
    label: () => `Libellé ${key}`,
    description: () => `Description ${key}`,
    points,
    detect: options.detect ?? (async () => options.done ?? false),
    href: options.href ?? (() => `/tenant/tenant-1/${key}`),
    ...(options.appliesTo ? { appliesTo: options.appliesTo } : {})
  };
}

function stage(key: string, objectives: OnboardingObjectiveDefinition[]): OnboardingStageDefinition {
  return { key, label: () => `Étape ${key}`, objectives };
}

function track(
  key: OnboardingTrackKey,
  stages: OnboardingStageDefinition[],
  label: () => string = () => `Parcours ${key}`
): OnboardingTrackDefinition {
  return { key, label, stages };
}

const tenantTracks = (...definitions: OnboardingTrackDefinition[]): TenantTrack[] =>
  definitions.map(definition => ({ track: definition, packs: [`PACK_${definition.key}`] }));

function context(skippedKeys: string[] = []): OnboardingContext {
  return createTestOnboardingContext({ db: {}, tenantId: 'tenant-1', skippedKeys });
}

/** Évalue puis rend avec les mêmes définitions. */
async function compute(definitions: OnboardingTrackDefinition[], skippedKeys: string[] = [], canManage = false) {
  const raw = await evaluateOnboarding(tenantTracks(...definitions), context(skippedKeys));
  return { raw, progress: renderOnboardingProgress(raw, { canManage, definitions }) };
}

beforeEach(() => {
  warn.mockClear();
});

// ---------------------------------------------------------------------------- utilitaires

describe('arrondis', () => {
  it('floorOneDecimal arrondit par défaut sans subir le bruit flottant', () => {
    expect(floorOneDecimal(99.99)).toBe(99.9);
    expect(floorOneDecimal(33.3333)).toBe(33.3);
    expect(floorOneDecimal(29.999999999999996)).toBe(30);
    expect(floorOneDecimal(0)).toBe(0);
  });

  it('roundTwoDecimals arrondit au plus proche', () => {
    expect(roundTwoDecimals(33.33333)).toBe(33.33);
    expect(roundTwoDecimals(16.666666)).toBe(16.67);
    expect(roundTwoDecimals(1.005)).toBe(1.01);
  });
});

describe('mapWithConcurrency', () => {
  it('garde l’ordre des résultats et accepte une liste vide', async () => {
    await expect(mapWithConcurrency([3, 1, 2], 2, async value => value * 10)).resolves.toEqual([30, 10, 20]);
    await expect(mapWithConcurrency([], 4, async () => 1)).resolves.toEqual([]);
  });
});

// ------------------------------------------------------------------------- détection

describe('evaluateOnboarding', () => {
  it('renvoie les clés applicables dans l’ordre de la définition, sans les non applicables', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('a.1', 5), objective('a.2', 5, { appliesTo: () => false })]),
      stage('b', [objective('b.1', 5, { appliesTo: async () => true })])
    ]);
    const raw = await evaluateOnboarding(tenantTracks(definition), context());
    expect(raw.tracks).toEqual([{ key: 'AGENCY', packs: ['PACK_AGENCY'], objectiveKeys: ['a.1', 'b.1'] }]);
    expect(Object.keys(raw.objectives).sort()).toEqual(['a.1', 'b.1']);
    expect(raw.objectives['a.1']).toEqual({ status: 'TODO', href: '/tenant/tenant-1/a.1' });
    expect(new Date(raw.generatedAt).toISOString()).toBe(raw.generatedAt);
  });

  it('ne lance ni detect ni href pour un objectif non applicable', async () => {
    const detect = jest.fn().mockResolvedValue(true);
    const href = jest.fn().mockReturnValue('/x');
    const definition = track('AGENCY', [stage('a', [objective('a.1', 5, { detect, href, appliesTo: () => false })])]);
    await evaluateOnboarding(tenantTracks(definition), context());
    expect(detect).not.toHaveBeenCalled();
    expect(href).not.toHaveBeenCalled();
  });

  it('garde applicable un objectif dont appliesTo lève, et le journalise', async () => {
    const definition = track('AGENCY', [
      stage('a', [
        objective('a.1', 5, {
          appliesTo: () => {
            throw new Error('boom');
          }
        })
      ])
    ]);
    const raw = await evaluateOnboarding(tenantTracks(definition), context());
    expect(raw.tracks[0].objectiveKeys).toEqual(['a.1']);
    expect(warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ objectiveKey: 'a.1', tenantId: 'tenant-1' })
    );
  });

  it('statuts : DONE si détecté (même écarté), SKIPPED si écarté non fait, TODO sinon', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('fait', 1, { done: true }), objective('ecarte-fait', 1, { done: true })]),
      stage('b', [objective('ecarte', 1), objective('a-faire', 1)])
    ]);
    const raw = await evaluateOnboarding(tenantTracks(definition), context(['ecarte-fait', 'ecarte']));
    expect(raw.objectives['fait'].status).toBe('DONE');
    expect(raw.objectives['ecarte-fait'].status).toBe('DONE');
    expect(raw.objectives['ecarte'].status).toBe('SKIPPED');
    expect(raw.objectives['a-faire'].status).toBe('TODO');
  });

  it('une détection qui lève vaut TODO, garde son lien, et se journalise avec la clé', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('casse', 5, { detect: () => Promise.reject(new Error('db down')) })])
    ]);
    const raw = await evaluateOnboarding(tenantTracks(definition), context());
    expect(raw.objectives['casse']).toEqual({ status: 'TODO', href: '/tenant/tenant-1/casse' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ objectiveKey: 'casse', tenantId: 'tenant-1', error: 'db down' })
    );
  });

  it('un href qui lève donne un lien null sans changer le statut', async () => {
    const definition = track('AGENCY', [
      stage('a', [
        objective('lien', 5, {
          done: true,
          href: async () => {
            throw new Error('no screen');
          }
        })
      ])
    ]);
    const raw = await evaluateOnboarding(tenantTracks(definition), context());
    expect(raw.objectives['lien']).toEqual({ status: 'DONE', href: null });
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ objectiveKey: 'lien' }));
  });

  it('accepte un href synchrone ou null', async () => {
    const definition = track('AGENCY', [stage('a', [objective('sans-ecran', 5, { href: () => null })])]);
    const raw = await evaluateOnboarding(tenantTracks(definition), context());
    expect(raw.objectives['sans-ecran'].href).toBeNull();
  });

  it('détecte une seule fois une clé commune à deux parcours', async () => {
    const detect = jest.fn().mockResolvedValue(true);
    const href = jest.fn().mockReturnValue('/tenant/tenant-1/settings');
    const shared = objective('agence.logo', 2, { detect, href });
    const raw = await evaluateOnboarding(
      tenantTracks(
        track('AGENCY', [stage('agence', [shared]), stage('l', [objective('locatif.bien', 8)])]),
        track('SYNDIC', [stage('agence', [shared]), stage('s', [objective('syndic.copro', 8)])])
      ),
      context()
    );
    expect(detect).toHaveBeenCalledTimes(1);
    expect(href).toHaveBeenCalledTimes(1);
    expect(raw.tracks.map(entry => entry.objectiveKeys)).toEqual([
      ['agence.logo', 'locatif.bien'],
      ['agence.logo', 'syndic.copro']
    ]);
  });

  it(`borne les détections simultanées à ${DETECTION_CONCURRENCY}`, async () => {
    let active = 0;
    let peak = 0;
    const detect = async (): Promise<boolean> => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise(resolve => setImmediate(resolve));
      await new Promise(resolve => setImmediate(resolve));
      active -= 1;
      return true;
    };
    const objectives = Array.from({ length: 20 }, (_, index) => objective(`o.${index}`, 5, { detect }));
    const raw = await evaluateOnboarding(tenantTracks(track('AGENCY', [stage('a', objectives)])), context());
    expect(peak).toBe(DETECTION_CONCURRENCY);
    expect(Object.values(raw.objectives).every(result => result.status === 'DONE')).toBe(true);
  });

  it('sans parcours : aucun objectif', async () => {
    const raw = await evaluateOnboarding([], context());
    expect(raw.tracks).toEqual([]);
    expect(raw.objectives).toEqual({});
  });
});

// ------------------------------------------------------------------------------ rendu

describe('renderOnboardingProgress', () => {
  it('produit exactement les champs du contrat §8.2', async () => {
    const definition = track('AGENCY', [stage('a', [objective('a.1', 60, { done: true }), objective('a.2', 40)])]);
    const { raw, progress } = await compute([definition], [], true);
    expect(Object.keys(progress).sort()).toEqual(
      ['canManage', 'completed', 'doneCount', 'generatedAt', 'nextObjectives', 'percent', 'totalCount', 'tracks'].sort()
    );
    expect(Object.keys(progress.tracks[0]).sort()).toEqual(
      ['doneCount', 'key', 'label', 'packs', 'percent', 'stages', 'totalCount'].sort()
    );
    expect(Object.keys(progress.tracks[0].stages[0]).sort()).toEqual(
      ['key', 'label', 'objectives', 'pointsEarned', 'pointsTotal'].sort()
    );
    expect(progress.tracks[0].stages[0].objectives[0]).toEqual({
      key: 'a.1',
      label: 'Libellé a.1',
      description: 'Description a.1',
      points: 60,
      status: 'DONE',
      href: '/tenant/tenant-1/a.1'
    });
    expect(Object.keys(progress.nextObjectives[0]).sort()).toEqual(
      ['description', 'href', 'key', 'label', 'points', 'stageLabel', 'status', 'trackKey', 'trackLabel'].sort()
    );
    expect(progress.canManage).toBe(true);
    expect(progress.generatedAt).toBe(raw.generatedAt);
    expect(progress.percent).toBe(60);
  });

  it('omet un objectif non applicable et l’étape vide qui en résulte', async () => {
    const definition = track('AGENCY', [
      stage('vide', [objective('x.1', 10, { appliesTo: () => false })]),
      stage('b', [objective('b.1', 10, { done: true }), objective('b.2', 30, { appliesTo: () => false })])
    ]);
    const { progress } = await compute([definition]);
    const view = progress.tracks[0];
    expect(view.stages.map(entry => entry.key)).toEqual(['b']);
    expect(view.stages[0].objectives.map(entry => entry.key)).toEqual(['b.1']);
    expect(view.percent).toBe(100);
    expect(view.stages[0].objectives[0].points).toBe(100);
  });

  it('écarté : renvoyé en SKIPPED, 0 point, hors dénominateur et hors prochaines étapes', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('ecarte', 50), objective('fait', 25, { done: true }), objective('a-faire', 25)])
    ]);
    const { progress } = await compute([definition], ['ecarte']);
    const view = progress.tracks[0];
    const [skipped, done, todo] = view.stages[0].objectives;
    expect(skipped).toMatchObject({ key: 'ecarte', status: 'SKIPPED', points: 0 });
    expect(done.points).toBe(50);
    expect(todo.points).toBe(50);
    expect(view.percent).toBe(50);
    expect(view.doneCount).toBe(1);
    expect(view.totalCount).toBe(2);
    expect(view.stages[0]).toMatchObject({ pointsTotal: 100, pointsEarned: 50 });
    expect(progress.nextObjectives.map(entry => entry.key)).toEqual(['a-faire']);
    expect(progress.totalCount).toBe(2);
  });

  it('écarté mais fait : reste DONE et compte normalement', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('ecarte-fait', 40, { done: true }), objective('b', 60)])
    ]);
    const { progress } = await compute([definition], ['ecarte-fait']);
    const view = progress.tracks[0];
    expect(view.stages[0].objectives[0]).toMatchObject({ status: 'DONE', points: 40 });
    expect(view.percent).toBe(40);
    expect(progress.doneCount).toBe(1);
    expect(progress.totalCount).toBe(2);
  });

  it('tout écarté : parcours à 100, points 0, rien à faire', async () => {
    const definition = track('AGENCY', [stage('a', [objective('x', 40), objective('y', 60)])]);
    const { progress } = await compute([definition], ['x', 'y']);
    const view = progress.tracks[0];
    expect(view.percent).toBe(100);
    expect(view.stages[0]).toMatchObject({ pointsTotal: 0, pointsEarned: 0 });
    expect(view.stages[0].objectives.map(entry => entry.points)).toEqual([0, 0]);
    expect(view.totalCount).toBe(0);
    expect(progress).toMatchObject({ percent: 100, completed: true, doneCount: 0, totalCount: 0, nextObjectives: [] });
  });

  it('arrondis : poids 2,5 / 0,5 / 1,5, points et sous-totaux d’étape', async () => {
    const weights = [2.5, 0.5, 1.5, 0.5, 95];
    const definition = track('AGENCY', [
      stage('a', [
        objective('a.1', weights[0], { done: true }),
        objective('a.2', weights[1]),
        objective('a.3', weights[2], { done: true })
      ]),
      stage('b', [objective('b.1', weights[3], { done: true }), objective('b.2', weights[4], { done: true })])
    ]);
    const { progress } = await compute([definition]);
    const view = progress.tracks[0];
    // 99,5 ÷ 100 → 99,5 ; le reste (0,5) n'est pas fait.
    expect(view.percent).toBe(99.5);
    expect(view.stages[0]).toMatchObject({ pointsTotal: 4.5, pointsEarned: 4 });
    expect(view.stages[1]).toMatchObject({ pointsTotal: 95.5, pointsEarned: 95.5 });
    expect(view.stages[0].objectives.map(entry => entry.points)).toEqual([2.5, 0.5, 1.5]);
  });

  it('plancher : 999 sur 1000 affiche 99,9 et jamais 100', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('gros', 99.95, { done: true }), objective('petit', 0.05)])
    ]);
    const { progress } = await compute([definition]);
    expect(progress.tracks[0].percent).toBe(99.9);
    expect(progress.percent).toBe(99.9);
    expect(progress.completed).toBe(false);
  });

  it('points à 2 décimales et sous-totaux sur une somme de poids différente de 100', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('a.1', 1, { done: true }), objective('a.2', 1)]),
      stage('b', [objective('b.1', 1)])
    ]);
    const { progress } = await compute([definition]);
    const view = progress.tracks[0];
    expect(view.stages[0].objectives.map(entry => entry.points)).toEqual([33.33, 33.33]);
    expect(view.stages[0]).toMatchObject({ pointsTotal: 66.67, pointsEarned: 33.33 });
    expect(view.stages[1]).toMatchObject({ pointsTotal: 33.33, pointsEarned: 0 });
    expect(view.percent).toBe(33.3);
  });

  it('bloc commun seul de 12 points (squelettes actuels) : ramené sur 100', async () => {
    const definition = track('SYNDIC', [
      stage('agence', [
        objective('agence.coordonnees', 3, { done: true }),
        objective('agence.logo', 2),
        objective('agence.raison-sociale', 1, { done: true }),
        objective('agence.signature-cachet', 1),
        objective('agence.collaborateur', 2.5),
        objective('agence.parametres-financiers', 1.5),
        objective('agence.compte-tresorerie', 0.5),
        objective('agence.compte-reception', 0.5)
      ])
    ]);
    const { progress } = await compute([definition]);
    const view = progress.tracks[0];
    // 4 ÷ 12 = 33,33… → 33,3.
    expect(view.percent).toBe(33.3);
    expect(view.stages[0].objectives.map(entry => entry.points)).toEqual([
      25, 16.67, 8.33, 8.33, 20.83, 12.5, 4.17, 4.17
    ]);
    expect(view.stages[0]).toMatchObject({ pointsTotal: 100, pointsEarned: 33.33 });
  });

  it('tout fait : exactement 100 et completed', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('a.1', 0.1, { done: true }), objective('a.2', 0.2, { done: true })])
    ]);
    const { progress } = await compute([definition]);
    expect(progress.tracks[0].percent).toBe(100);
    expect(progress).toMatchObject({ percent: 100, completed: true, doneCount: 2, totalCount: 2, nextObjectives: [] });
  });

  it('moyenne de deux parcours, plancher à une décimale', async () => {
    const agency = track('AGENCY', [
      stage('a', [objective('locatif.a', 1, { done: true }), objective('locatif.b', 2)])
    ]);
    const syndic = track('SYNDIC', [stage('s', [objective('syndic.a', 1, { done: true })])]);
    const { progress } = await compute([agency, syndic]);
    expect(progress.tracks.map(entry => entry.percent)).toEqual([33.3, 100]);
    // (33,3 + 100) ÷ 2 = 66,65 → 66,6.
    expect(progress.percent).toBe(66.6);
    expect(progress.completed).toBe(false);
  });

  it('moyenne : 100 seulement si tous les parcours sont à 100', async () => {
    const agency = track('AGENCY', [
      stage('a', [objective('locatif.a', 999, { done: true }), objective('locatif.b', 1)])
    ]);
    const syndic = track('SYNDIC', [stage('s', [objective('syndic.a', 1, { done: true })])]);
    const { progress } = await compute([agency, syndic]);
    expect(progress.tracks.map(entry => entry.percent)).toEqual([99.9, 100]);
    expect(progress.percent).toBe(99.9);
  });

  it('une clé commune à deux parcours compte une fois dans les totaux globaux', async () => {
    const shared = objective('agence.logo', 2, { done: true });
    const sharedTodo = objective('agence.raison-sociale', 1);
    const agency = track('AGENCY', [stage('agence', [shared, sharedTodo]), stage('l', [objective('locatif.bien', 8)])]);
    const syndic = track('SYNDIC', [stage('agence', [shared, sharedTodo]), stage('s', [objective('syndic.copro', 8)])]);
    const { progress } = await compute([agency, syndic]);
    expect(progress.tracks.map(entry => [entry.doneCount, entry.totalCount])).toEqual([
      [1, 3],
      [1, 3]
    ]);
    expect(progress.doneCount).toBe(1);
    expect(progress.totalCount).toBe(4);
    expect(progress.nextObjectives.map(entry => [entry.trackKey, entry.key])).toEqual([
      ['AGENCY', 'agence.raison-sociale'],
      ['AGENCY', 'locatif.bien'],
      ['SYNDIC', 'syndic.copro']
    ]);
  });

  it('prochaines étapes : 3 au plus, dans l’ordre, avec parcours et étape', async () => {
    const definition = track('AGENCY', [
      stage('a', [objective('a.1', 1, { done: true }), objective('a.2', 1), objective('a.3', 1)]),
      stage('b', [objective('b.1', 1), objective('b.2', 1)])
    ]);
    const { progress } = await compute([definition]);
    expect(progress.nextObjectives).toHaveLength(3);
    expect(progress.nextObjectives.map(entry => entry.key)).toEqual(['a.2', 'a.3', 'b.1']);
    expect(progress.nextObjectives[2]).toMatchObject({
      trackKey: 'AGENCY',
      trackLabel: 'Parcours AGENCY',
      stageLabel: 'Étape b',
      status: 'TODO',
      points: 20,
      href: '/tenant/tenant-1/b.1'
    });
  });

  it('ignore un parcours absent des définitions', async () => {
    const agency = track('AGENCY', [stage('a', [objective('a.1', 1)])]);
    const raw = await evaluateOnboarding(tenantTracks(agency), context());
    const progress = renderOnboardingProgress(raw, { canManage: false, definitions: [] });
    expect(progress).toMatchObject({ tracks: [], percent: 0, completed: false, doneCount: 0, totalCount: 0 });
  });

  it('un résultat brut manquant vaut TODO sans lien', () => {
    const definition = track('AGENCY', [stage('a', [objective('a.1', 1)])]);
    const raw: RawOnboardingProgress = {
      tracks: [{ key: 'AGENCY', packs: [], objectiveKeys: ['a.1'] }],
      objectives: {},
      generatedAt: '2026-12-04T00:00:00.000Z'
    };
    const progress = renderOnboardingProgress(raw, { canManage: false, definitions: [definition] });
    expect(progress.tracks[0].stages[0].objectives[0]).toMatchObject({ status: 'TODO', href: null, points: 100 });
  });

  it('aucun parcours : réponse vide', async () => {
    const { progress } = await compute([]);
    expect(progress).toEqual({
      percent: 0,
      doneCount: 0,
      totalCount: 0,
      completed: false,
      canManage: false,
      nextObjectives: [],
      tracks: [],
      generatedAt: expect.any(String)
    });
  });

  it('parcours sans objectif applicable : omis des parcours, de la moyenne et de completed', async () => {
    const vide = track('PATRIMOINE', [stage('agence', [objective('agence.logo', 2, { appliesTo: () => false })])]);
    const moitie = track('AGENCY', [
      stage('a', [objective('locatif.a', 1, { done: true }), objective('locatif.b', 1)])
    ]);
    const { raw, progress } = await compute([vide, moitie]);
    expect(raw.tracks.map(entry => [entry.key, entry.objectiveKeys])).toEqual([
      ['PATRIMOINE', []],
      ['AGENCY', ['locatif.a', 'locatif.b']]
    ]);
    expect(progress.tracks.map(entry => entry.key)).toEqual(['AGENCY']);
    expect(progress.percent).toBe(50);
    expect(progress.completed).toBe(false);
  });

  it('seul un parcours sans objectif applicable : réponse vide (0 %, non terminé)', async () => {
    const vide = track('PATRIMOINE', [stage('agence', [objective('agence.logo', 2, { appliesTo: () => false })])]);
    const { progress } = await compute([vide]);
    expect(progress).toMatchObject({
      tracks: [],
      percent: 0,
      completed: false,
      doneCount: 0,
      totalCount: 0,
      nextObjectives: []
    });
  });

  it('parcours dont tous les objectifs applicables sont écartés : rendu, à 100', async () => {
    const ecarte = track('SYNDIC', [stage('s', [objective('syndic.a', 1)])]);
    const moitie = track('AGENCY', [
      stage('a', [objective('locatif.a', 1, { done: true }), objective('locatif.b', 1)])
    ]);
    const { progress } = await compute([ecarte, moitie], ['syndic.a']);
    expect(progress.tracks.map(entry => [entry.key, entry.percent])).toEqual([
      ['SYNDIC', 100],
      ['AGENCY', 50]
    ]);
    expect(progress.percent).toBe(75);
  });

  it('utilise ONBOARDING_TRACKS par défaut', async () => {
    const raw: RawOnboardingProgress = {
      tracks: [{ key: 'AGENCY', packs: ['AGENCE'], objectiveKeys: ['agence.logo'] }],
      objectives: { 'agence.logo': { status: 'TODO', href: null } },
      generatedAt: '2026-12-04T00:00:00.000Z'
    };
    const progress = runWithLanguage('fr', () => renderOnboardingProgress(raw, { canManage: false }));
    expect(progress.tracks.map(entry => entry.label)).toEqual(['Gestion locative']);
  });

  it('traduit les libellés à chaque rendu, dans la langue de l’appel', async () => {
    const definition = track('AGENCY', [stage('a', [objective('a.1', 1)])], () => t('Gestion locative'));
    const raw = await evaluateOnboarding(tenantTracks(definition), context());
    const render = () => renderOnboardingProgress(raw, { canManage: false, definitions: [definition] });
    const english = runWithLanguage('en', render);
    const french = runWithLanguage('fr', render);
    expect(english.tracks[0].label).toBe('Rental management');
    expect(english.nextObjectives[0].trackLabel).toBe('Rental management');
    expect(french.tracks[0].label).toBe('Gestion locative');
  });
});
