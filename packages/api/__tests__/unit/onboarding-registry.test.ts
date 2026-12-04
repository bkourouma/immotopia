/**
 * Assistant de démarrage (spec 051) : registre des parcours (pack → parcours, repli par
 * les modules) et vérification statique d'un parcours (`validateTrack`).
 */
import { EXTENSION, PACK } from '../../src/lib/subscription/catalog';
import { ONBOARDING_TRACKS, tracksForTenant } from '../../src/lib/onboarding/registry';
import { validateTrack } from '../../src/lib/onboarding/track-validation';
import { agencyCommonStage } from '../../src/lib/onboarding/tracks/common';
import { agencyTrack } from '../../src/lib/onboarding/tracks/agency';
import { syndicTrack } from '../../src/lib/onboarding/tracks/syndic';
import { promoterTrack } from '../../src/lib/onboarding/tracks/promoter';
import { patrimoineTrack } from '../../src/lib/onboarding/tracks/patrimoine';
import type {
  OnboardingObjectiveDefinition,
  OnboardingStageDefinition,
  OnboardingTrackDefinition
} from '../../src/lib/onboarding/types';

type Result = ReturnType<typeof tracksForTenant>;
const keys = (result: Result) => result.map(entry => entry.track.key);
const summary = (result: Result) => result.map(entry => ({ key: entry.track.key, packs: entry.packs }));

describe('ONBOARDING_TRACKS', () => {
  it('liste les quatre parcours dans l’ordre AGENCY, SYNDIC, PROMOTER, PATRIMOINE', () => {
    expect(ONBOARDING_TRACKS.map(track => track.key)).toEqual(['AGENCY', 'SYNDIC', 'PROMOTER', 'PATRIMOINE']);
    expect(ONBOARDING_TRACKS).toEqual([agencyTrack, syndicTrack, promoterTrack, patrimoineTrack]);
  });

  it('porte les libellés français attendus', () => {
    expect(ONBOARDING_TRACKS.map(track => track.label())).toEqual([
      'Gestion locative',
      'Syndic de copropriété',
      'Promotion et chantiers',
      'Patrimoine'
    ]);
  });
});

describe('tracksForTenant — packs', () => {
  it.each([
    [PACK.AGENCE, 'AGENCY'],
    [PACK.SYNDIC, 'SYNDIC'],
    [PACK.PROMOTEUR, 'PROMOTER'],
    [PACK.PATRIMOINE_ESSENTIEL, 'PATRIMOINE'],
    [PACK.PATRIMOINE_PRO, 'PATRIMOINE'],
    [PACK.PARTICULIER_GRATUIT, 'PATRIMOINE'],
    [PACK.PARTICULIER_PLUS, 'PATRIMOINE']
  ])('le pack %s ouvre le seul parcours %s', (pack, track) => {
    expect(summary(tracksForTenant({ packs: [pack] }))).toEqual([{ key: track, packs: [pack] }]);
  });

  it('l’Opérateur intégré ouvre Gestion locative, Syndic et Promotion, sans Patrimoine', () => {
    expect(summary(tracksForTenant({ packs: [PACK.INTEGRE] }))).toEqual([
      { key: 'AGENCY', packs: [PACK.INTEGRE] },
      { key: 'SYNDIC', packs: [PACK.INTEGRE] },
      { key: 'PROMOTER', packs: [PACK.INTEGRE] }
    ]);
  });

  it('cumule AGENCE et SYNDIC dans l’ordre des parcours, quel que soit l’ordre reçu', () => {
    expect(summary(tracksForTenant({ packs: [PACK.SYNDIC, PACK.AGENCE] }))).toEqual([
      { key: 'AGENCY', packs: [PACK.AGENCE] },
      { key: 'SYNDIC', packs: [PACK.SYNDIC] }
    ]);
  });

  it('INTEGRE + AGENCE : un seul parcours Gestion locative, packs cumulés dans l’ordre reçu', () => {
    const result = tracksForTenant({ packs: [PACK.INTEGRE, PACK.AGENCE] });
    expect(keys(result)).toEqual(['AGENCY', 'SYNDIC', 'PROMOTER']);
    expect(result[0].packs).toEqual([PACK.INTEGRE, PACK.AGENCE]);
    expect(tracksForTenant({ packs: [PACK.AGENCE, PACK.INTEGRE] })[0].packs).toEqual([PACK.AGENCE, PACK.INTEGRE]);
  });

  it('un code répété n’apparaît qu’une fois dans les packs du parcours', () => {
    expect(summary(tracksForTenant({ packs: [PACK.SYNDIC, PACK.SYNDIC] }))).toEqual([
      { key: 'SYNDIC', packs: [PACK.SYNDIC] }
    ]);
  });

  it('PATRIMOINE_PRO et PARTICULIER_GRATUIT ouvrent un seul parcours Patrimoine', () => {
    expect(summary(tracksForTenant({ packs: [PACK.PATRIMOINE_PRO, PACK.PARTICULIER_GRATUIT] }))).toEqual([
      { key: 'PATRIMOINE', packs: [PACK.PATRIMOINE_PRO, PACK.PARTICULIER_GRATUIT] }
    ]);
  });

  it('AGENCE seul n’ouvre pas le Patrimoine, même avec le module Patrimoine ouvert', () => {
    const result = tracksForTenant({
      packs: [PACK.AGENCE],
      moduleAccess: { MODULE_AGENCY: 'FULL', MODULE_PATRIMOINE: 'FULL' }
    });
    expect(keys(result)).toEqual(['AGENCY']);
  });

  it('un pack reconnu l’emporte sur les modules : pas de repli', () => {
    const result = tracksForTenant({ packs: [PACK.SYNDIC], moduleAccess: { MODULE_PROMOTER: 'FULL' } });
    expect(keys(result)).toEqual(['SYNDIC']);
  });

  it('ignore les extensions et les codes inconnus à côté d’un pack', () => {
    const result = tracksForTenant({ packs: [EXTENSION.INVENTAIRE_WHATSAPP, 'INCONNU', PACK.PROMOTEUR] });
    expect(summary(result)).toEqual([{ key: 'PROMOTER', packs: [PACK.PROMOTEUR] }]);
  });

  it('renvoie le parcours lui-même (référence du registre)', () => {
    expect(tracksForTenant({ packs: [PACK.SYNDIC] })[0].track).toBe(syndicTrack);
  });
});

describe('tracksForTenant — repli par les modules', () => {
  it('une extension seule ne compte pas comme pack : repli sur les modules ouverts', () => {
    const result = tracksForTenant({
      packs: [EXTENSION.INVENTAIRE_WHATSAPP],
      moduleAccess: { MODULE_PROMOTER: 'FULL', MODULE_AGENCY: 'NONE' }
    });
    expect(summary(result)).toEqual([{ key: 'PROMOTER', packs: [] }]);
  });

  it('sans pack : SYNDIC ouvert, AGENCY fermé → [SYNDIC]', () => {
    const result = tracksForTenant({ packs: [], moduleAccess: { MODULE_SYNDIC: 'FULL', MODULE_AGENCY: 'NONE' } });
    expect(summary(result)).toEqual([{ key: 'SYNDIC', packs: [] }]);
  });

  it('READ_ONLY compte comme ouvert', () => {
    const result = tracksForTenant({ packs: [], moduleAccess: { MODULE_AGENCY: 'READ_ONLY' } });
    expect(summary(result)).toEqual([{ key: 'AGENCY', packs: [] }]);
  });

  it('le module Patrimoine ouvert donne le parcours Patrimoine, dans l’ordre du registre', () => {
    const result = tracksForTenant({
      packs: ['INCONNU'],
      moduleAccess: { MODULE_PATRIMOINE: 'FULL', MODULE_AGENCY: 'FULL' }
    });
    expect(keys(result)).toEqual(['AGENCY', 'PATRIMOINE']);
  });

  it('rien d’ouvert → []', () => {
    expect(tracksForTenant({ packs: [] })).toEqual([]);
    expect(tracksForTenant({ packs: [EXTENSION.COPRO] })).toEqual([]);
    expect(
      tracksForTenant({
        packs: [],
        moduleAccess: {
          MODULE_AGENCY: 'NONE',
          MODULE_SYNDIC: 'NONE',
          MODULE_PROMOTER: 'NONE',
          MODULE_PATRIMOINE: 'NONE'
        }
      })
    ).toEqual([]);
  });
});

// ---------------------------------------------------------------------------- validateTrack

function objective(key: string, points: number): OnboardingObjectiveDefinition {
  return {
    key,
    label: () => key,
    description: () => key,
    points,
    detect: async () => false,
    href: () => null
  };
}

function businessStage(objectives: OnboardingObjectiveDefinition[]): OnboardingStageDefinition {
  return { key: 'copropriete', label: () => 'La copropriété', objectives };
}

/** Étape métier de 88 points avec des poids à décimales : 0,5 + 1,25 + 6,25 + 80. */
const VALID_BUSINESS_OBJECTIVES = (): OnboardingObjectiveDefinition[] => [
  objective('syndic.copropriete.creee', 0.5),
  objective('syndic.lots.ajoutes', 1.25),
  objective('syndic.tantiemes.renseignes', 6.25),
  objective('syndic.coproprietaires.rattaches', 80)
];

function exampleTrack(stages: OnboardingStageDefinition[]): OnboardingTrackDefinition {
  return { key: 'SYNDIC', label: () => 'Syndic de copropriété', stages };
}

describe('validateTrack', () => {
  it.each([
    ['agency', agencyTrack],
    ['syndic', syndicTrack],
    ['promoter', promoterTrack],
    ['patrimoine', patrimoineTrack]
  ])('le squelette %s est signalé incomplet (somme ≠ 100, pas d’étape métier)', (_name, track) => {
    const errors = validateTrack(track);
    expect(errors).toContainEqual(expect.stringContaining('somme des poids'));
    expect(errors).toContainEqual(expect.stringContaining('aucune étape métier'));
  });

  it('le bloc commun pèse 12 points et ses clés commencent par « agence. »', () => {
    const total = agencyCommonStage.objectives.reduce((sum, o) => sum + o.points, 0);
    expect(agencyCommonStage.key).toBe('agence');
    expect(total).toBeCloseTo(12, 5);
  });

  it('un parcours complet (bloc commun + étape métier de 88 points) est valide', () => {
    expect(validateTrack(exampleTrack([agencyCommonStage, businessStage(VALID_BUSINESS_OBJECTIVES())]))).toEqual([]);
  });

  it('signale une clé d’objectif en double', () => {
    const objectives = VALID_BUSINESS_OBJECTIVES();
    objectives[1] = objective('syndic.copropriete.creee', 1.25);
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage(objectives)]));
    expect(errors).toEqual(["Clé d'objectif en double : « syndic.copropriete.creee »."]);
  });

  it('signale une clé d’étape en double', () => {
    const [first, ...rest] = VALID_BUSINESS_OBJECTIVES();
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage([first]), businessStage(rest)]));
    expect(errors).toEqual(["Clé d'étape en double : « copropriete »."]);
  });

  it('signale un mauvais préfixe, dans une étape métier comme dans le bloc commun', () => {
    const objectives = VALID_BUSINESS_OBJECTIVES();
    objectives[0] = objective('locatif.bien.cree', 0.5);
    const commonStage: OnboardingStageDefinition = {
      ...agencyCommonStage,
      objectives: [objective('syndic.logo', 12)]
    };
    const errors = validateTrack(exampleTrack([commonStage, businessStage(objectives)]));
    expect(errors).toHaveLength(2);
    expect(errors[0]).toContain('« syndic.logo »');
    expect(errors[0]).toContain('« agence. »');
    expect(errors[1]).toContain('« locatif.bien.cree »');
    expect(errors[1]).toContain('« syndic. »');
  });

  it('signale un objectif « agence. » hors du bloc commun', () => {
    const objectives = VALID_BUSINESS_OBJECTIVES();
    objectives[0] = objective('agence.egaree', 0.5);
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage(objectives)]));
    expect(errors).toEqual([expect.stringContaining('« agence.egaree »')]);
  });

  it('signale un poids nul', () => {
    const objectives = [...VALID_BUSINESS_OBJECTIVES(), objective('syndic.fonds.cree', 0)];
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage(objectives)]));
    expect(errors).toEqual([expect.stringContaining('poids 0 invalide')]);
  });

  it('signale un poids à trois décimales (1,255)', () => {
    const objectives = VALID_BUSINESS_OBJECTIVES();
    objectives[1] = objective('syndic.lots.ajoutes', 1.255);
    objectives[3] = objective('syndic.coproprietaires.rattaches', 79.995);
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage(objectives)]));
    expect(errors).toHaveLength(2);
    expect(errors).toContainEqual(expect.stringContaining('poids 1.255 invalide'));
    expect(errors).toContainEqual(expect.stringContaining('poids 79.995 invalide'));
  });

  it('signale une somme de 99', () => {
    const objectives = VALID_BUSINESS_OBJECTIVES();
    objectives[3] = objective('syndic.coproprietaires.rattaches', 79);
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage(objectives)]));
    expect(errors).toEqual(['Parcours SYNDIC : la somme des poids vaut 99, au lieu de 100.']);
  });

  it('tolère l’arrondi flottant de la somme (0,1 + 0,2 …)', () => {
    const objectives = [objective('syndic.a', 0.1), objective('syndic.b', 0.2), objective('syndic.c', 87.7)];
    expect(validateTrack(exampleTrack([agencyCommonStage, businessStage(objectives)]))).toEqual([]);
  });

  it('une étape métier vide ne compte pas comme étape métier', () => {
    const errors = validateTrack(exampleTrack([agencyCommonStage, businessStage([])]));
    expect(errors).toContainEqual(expect.stringContaining('aucune étape métier'));
  });
});
