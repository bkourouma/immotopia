/**
 * Vérification statique d'un parcours de l'assistant de démarrage (spec 051, §8.3-8.4).
 *
 * Sert aux tests de chaque parcours : une liste vide veut dire « parcours valide ».
 * Les messages s'adressent au développeur : ils ne passent pas par `t()`.
 */
import type { OnboardingTrackDefinition, OnboardingTrackKey } from './types';

/** Préfixe obligatoire des clés d'objectifs des étapes métier, par parcours. */
export const TRACK_KEY_PREFIX: Record<OnboardingTrackKey, string> = {
  AGENCY: 'locatif.',
  SYNDIC: 'syndic.',
  PROMOTER: 'promotion.',
  PATRIMOINE: 'patrimoine.'
};

/** Préfixe des clés d'objectifs du bloc commun « Mon agence ». */
export const COMMON_KEY_PREFIX = 'agence.';
/** Clé de l'étape du bloc commun « Mon agence ». */
export const COMMON_STAGE_KEY = 'agence';

/** Somme attendue des poids bruts d'un parcours, et tolérance de l'arrondi flottant. */
const EXPECTED_TOTAL = 100;
const TOTAL_TOLERANCE = 0.001;

/** Vrai si le poids est un nombre > 0 avec deux décimales au plus. */
function isValidWeight(points: number): boolean {
  return Number.isFinite(points) && points > 0 && Math.round(points * 100) / 100 === points;
}

/** Les valeurs qui apparaissent plus d'une fois, chacune une seule fois. */
function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) repeated.add(value);
    seen.add(value);
  }
  return [...repeated];
}

function checkUniqueKeys(track: OnboardingTrackDefinition): string[] {
  const stageKeys = track.stages.map(stage => stage.key);
  const objectiveKeys = track.stages.flatMap(stage => stage.objectives.map(objective => objective.key));
  return [
    ...duplicates(stageKeys).map(key => `Clé d'étape en double : « ${key} ».`),
    ...duplicates(objectiveKeys).map(key => `Clé d'objectif en double : « ${key} ».`)
  ];
}

function checkObjectives(track: OnboardingTrackDefinition): string[] {
  const errors: string[] = [];
  for (const stage of track.stages) {
    const prefix = stage.key === COMMON_STAGE_KEY ? COMMON_KEY_PREFIX : TRACK_KEY_PREFIX[track.key];
    for (const objective of stage.objectives) {
      if (!objective.key.startsWith(prefix)) {
        errors.push(
          `Objectif « ${objective.key} » (étape « ${stage.key} ») : la clé doit commencer par « ${prefix} ».`
        );
      }
      if (!isValidWeight(objective.points)) {
        errors.push(
          `Objectif « ${objective.key} » : poids ${objective.points} invalide (> 0, deux décimales au plus).`
        );
      }
    }
  }
  return errors;
}

function checkTotal(track: OnboardingTrackDefinition): string[] {
  const total = track.stages.reduce(
    (sum, stage) => sum + stage.objectives.reduce((stageSum, objective) => stageSum + objective.points, 0),
    0
  );
  if (Math.abs(total - EXPECTED_TOTAL) <= TOTAL_TOLERANCE) return [];
  return [`Parcours ${track.key} : la somme des poids vaut ${total}, au lieu de ${EXPECTED_TOTAL}.`];
}

function checkBusinessStage(track: OnboardingTrackDefinition): string[] {
  const hasBusinessStage = track.stages.some(stage => stage.key !== COMMON_STAGE_KEY && stage.objectives.length > 0);
  if (hasBusinessStage) return [];
  return [`Parcours ${track.key} : aucune étape métier (hors « ${COMMON_STAGE_KEY} ») avec au moins un objectif.`];
}

/** Erreurs lisibles du parcours ; liste vide = parcours valide. */
export function validateTrack(track: OnboardingTrackDefinition): string[] {
  return [...checkTotal(track), ...checkUniqueKeys(track), ...checkObjectives(track), ...checkBusinessStage(track)];
}
