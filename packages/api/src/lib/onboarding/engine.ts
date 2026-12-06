/**
 * Moteur de l'assistant de démarrage (spec 051, proposition §8.2 à §8.4).
 *
 * Deux temps, pour que le cache par agence ne fige aucune langue :
 * - `evaluateOnboarding` interroge la base (par les `detect` des parcours, via `ctx`) et
 *   renvoie un résultat BRUT, sans aucun texte traduit ;
 * - `renderOnboardingProgress`, pure et synchrone, traduit les libellés à l'appel et calcule
 *   poids, pourcentages, totaux et prochaines étapes.
 *
 * Aucune requête Prisma ici. Les messages de journal s'adressent au développeur : pas de `t()`.
 */
import { logger } from '../../utils/logger';
import { ONBOARDING_TRACKS, type TenantTrack } from './registry';
import type {
  OnboardingContext,
  OnboardingNextObjective,
  OnboardingObjectiveDefinition,
  OnboardingObjectiveStatus,
  OnboardingObjectiveView,
  OnboardingProgress,
  OnboardingStageDefinition,
  OnboardingStageView,
  OnboardingTrackDefinition,
  OnboardingTrackKey,
  OnboardingTrackView
} from './types';

/** Détections lancées en même temps, au plus (pool de la base partagé avec les requêtes). */
export const DETECTION_CONCURRENCY = 8;

/** Nombre maximal de prochaines étapes proposées. */
export const NEXT_OBJECTIVES_LIMIT = 3;

/** Tolérance de l'arrondi flottant (sommes de poids à une ou deux décimales). */
const FLOAT_EPSILON = 1e-9;

/** Plus haut pourcentage affichable tant qu'il reste un objectif à faire. */
const BELOW_COMPLETE_PERCENT = 99.9;

/** Résultat brut d'un objectif : AUCUN texte traduit. */
export interface RawObjectiveResult {
  status: OnboardingObjectiveStatus;
  href: string | null;
}

export interface RawTrackResult {
  key: OnboardingTrackKey;
  packs: string[];
  /** Clés des objectifs applicables (appliesTo vrai), dans l'ordre étapes → objectifs de la définition. */
  objectiveKeys: string[];
}

export interface RawOnboardingProgress {
  tracks: RawTrackResult[];
  /** Par clé : une clé présente dans deux parcours n'est détectée qu'une fois. */
  objectives: Record<string, RawObjectiveResult>;
  /** ISO 8601. */
  generatedAt: string;
}

export interface RenderOnboardingOptions {
  canManage: boolean;
  /** Définitions des parcours ; défaut : `ONBOARDING_TRACKS`. */
  definitions?: readonly OnboardingTrackDefinition[];
}

// ------------------------------------------------------------------------ utilitaires

/**
 * Applique `worker` à chaque élément, `limit` appels au plus en même temps ; les résultats
 * gardent l'ordre des éléments. Un rejet d'un `worker` est propagé.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  async function run(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  const runners = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: runners }, run));
  return results;
}

/** Arrondi par défaut à une décimale, insensible au bruit flottant (29,9999999 → 30). */
export function floorOneDecimal(value: number): number {
  return Math.floor(value * 10 + FLOAT_EPSILON) / 10;
}

/** Arrondi au plus proche, deux décimales. */
export function roundTwoDecimals(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Pourcentage affiché : 100 seulement si rien ne reste à faire, sinon plancher ≤ 99,9. */
function displayPercent(value: number, complete: boolean): number {
  if (complete) return 100;
  return Math.min(floorOneDecimal(value), BELOW_COMPLETE_PERCENT);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ------------------------------------------------------------------- détection (base)

interface ObjectiveOccurrence {
  trackIndex: number;
  objective: OnboardingObjectiveDefinition;
}

/** Une exception dans `appliesTo` laisse l'objectif applicable : on n'efface rien. */
async function isApplicable(objective: OnboardingObjectiveDefinition, ctx: OnboardingContext): Promise<boolean> {
  if (!objective.appliesTo) return true;
  try {
    return Boolean(await objective.appliesTo(ctx));
  } catch (error) {
    logger.warn('onboarding: appliesTo failed, objective kept as applicable', {
      tenantId: ctx.tenantId,
      objectiveKey: objective.key,
      error: errorMessage(error)
    });
    return true;
  }
}

async function safeDetect(objective: OnboardingObjectiveDefinition, ctx: OnboardingContext): Promise<boolean> {
  try {
    return (await objective.detect(ctx)) === true;
  } catch (error) {
    logger.warn('onboarding: detection failed, objective counted as TODO', {
      tenantId: ctx.tenantId,
      objectiveKey: objective.key,
      error: errorMessage(error)
    });
    return false;
  }
}

async function safeHref(objective: OnboardingObjectiveDefinition, ctx: OnboardingContext): Promise<string | null> {
  try {
    const href = await objective.href(ctx);
    return typeof href === 'string' ? href : null;
  } catch (error) {
    logger.warn('onboarding: href failed, objective returned without link', {
      tenantId: ctx.tenantId,
      objectiveKey: objective.key,
      error: errorMessage(error)
    });
    return null;
  }
}

/** DONE si la donnée existe (même écarté), sinon SKIPPED si écarté, sinon TODO. */
async function evaluateObjective(
  objective: OnboardingObjectiveDefinition,
  ctx: OnboardingContext
): Promise<RawObjectiveResult> {
  const done = await safeDetect(objective, ctx);
  const href = await safeHref(objective, ctx);
  if (done) return { status: 'DONE', href };
  return { status: ctx.skippedKeys.has(objective.key) ? 'SKIPPED' : 'TODO', href };
}

/** Chaque objectif de chaque parcours, dans l'ordre parcours → étapes → objectifs. */
function listOccurrences(tenantTracks: readonly TenantTrack[]): ObjectiveOccurrence[] {
  return tenantTracks.flatMap((entry, trackIndex) =>
    entry.track.stages.flatMap(stage => stage.objectives.map(objective => ({ trackIndex, objective })))
  );
}

/** Clés applicables par parcours, sans doublon dans un même parcours. */
function applicableKeysByTrack(
  trackCount: number,
  occurrences: readonly ObjectiveOccurrence[],
  applicable: readonly boolean[]
): string[][] {
  const keys: string[][] = Array.from({ length: trackCount }, () => []);
  occurrences.forEach((occurrence, index) => {
    const trackKeys = keys[occurrence.trackIndex];
    if (applicable[index] && !trackKeys.includes(occurrence.objective.key)) {
      trackKeys.push(occurrence.objective.key);
    }
  });
  return keys;
}

/** Première définition rencontrée pour chaque clé applicable : détectée une seule fois. */
function distinctApplicable(
  occurrences: readonly ObjectiveOccurrence[],
  applicable: readonly boolean[]
): OnboardingObjectiveDefinition[] {
  const byKey = new Map<string, OnboardingObjectiveDefinition>();
  occurrences.forEach((occurrence, index) => {
    if (applicable[index] && !byKey.has(occurrence.objective.key)) {
      byKey.set(occurrence.objective.key, occurrence.objective);
    }
  });
  return [...byKey.values()];
}

/**
 * Détection (base) : `appliesTo`, `detect`, `href`, statuts. Ne lève jamais à cause d'un
 * objectif : une erreur de détection vaut TODO et se journalise.
 */
export async function evaluateOnboarding(
  tenantTracks: readonly TenantTrack[],
  ctx: OnboardingContext
): Promise<RawOnboardingProgress> {
  const occurrences = listOccurrences(tenantTracks);
  const applicable = await mapWithConcurrency(occurrences, DETECTION_CONCURRENCY, occurrence =>
    isApplicable(occurrence.objective, ctx)
  );
  const keysByTrack = applicableKeysByTrack(tenantTracks.length, occurrences, applicable);
  const toDetect = distinctApplicable(occurrences, applicable);
  const results = await mapWithConcurrency(toDetect, DETECTION_CONCURRENCY, objective =>
    evaluateObjective(objective, ctx)
  );
  const objectives: Record<string, RawObjectiveResult> = {};
  toDetect.forEach((objective, index) => {
    objectives[objective.key] = results[index];
  });
  return {
    tracks: tenantTracks.map((entry, index) => ({
      key: entry.track.key,
      packs: [...entry.packs],
      objectiveKeys: keysByTrack[index]
    })),
    objectives,
    generatedAt: new Date().toISOString()
  };
}

// ---------------------------------------------------------------------- rendu (pur)

interface StageSelection {
  stage: OnboardingStageDefinition;
  objectives: OnboardingObjectiveDefinition[];
}

type StatusOf = (key: string) => OnboardingObjectiveStatus;

/** Étapes de la définition réduites aux clés renvoyées ; étape vide omise, clé vue une fois. */
function selectStages(definition: OnboardingTrackDefinition, objectiveKeys: readonly string[]): StageSelection[] {
  const wanted = new Set(objectiveKeys);
  const seen = new Set<string>();
  const selections: StageSelection[] = [];
  for (const stage of definition.stages) {
    const objectives = stage.objectives.filter(objective => {
      if (!wanted.has(objective.key) || seen.has(objective.key)) return false;
      seen.add(objective.key);
      return true;
    });
    if (objectives.length > 0) selections.push({ stage, objectives });
  }
  return selections;
}

function sumWeights(
  objectives: readonly OnboardingObjectiveDefinition[],
  statusOf: StatusOf,
  keep: (status: OnboardingObjectiveStatus) => boolean
): number {
  return objectives.reduce((sum, objective) => (keep(statusOf(objective.key)) ? sum + objective.points : sum), 0);
}

const isCounted = (status: OnboardingObjectiveStatus): boolean => status !== 'SKIPPED';
const isDone = (status: OnboardingObjectiveStatus): boolean => status === 'DONE';

/** Poids ramené sur 100 (2 décimales) ; 0 si tout est écarté. */
function scaled(weight: number, denominator: number): number {
  return denominator > 0 ? roundTwoDecimals((weight * 100) / denominator) : 0;
}

function renderObjective(
  objective: OnboardingObjectiveDefinition,
  raw: RawObjectiveResult | undefined,
  denominator: number
): OnboardingObjectiveView {
  const status = raw?.status ?? 'TODO';
  return {
    key: objective.key,
    label: objective.label(),
    description: objective.description(),
    points: status === 'SKIPPED' ? 0 : scaled(objective.points, denominator),
    status,
    href: raw?.href ?? null
  };
}

function renderStage(
  selection: StageSelection,
  results: RawOnboardingProgress['objectives'],
  statusOf: StatusOf,
  denominator: number
): OnboardingStageView {
  return {
    key: selection.stage.key,
    label: selection.stage.label(),
    pointsTotal: scaled(sumWeights(selection.objectives, statusOf, isCounted), denominator),
    pointsEarned: scaled(sumWeights(selection.objectives, statusOf, isDone), denominator),
    objectives: selection.objectives.map(objective => renderObjective(objective, results[objective.key], denominator))
  };
}

function renderTrack(
  definition: OnboardingTrackDefinition,
  rawTrack: RawTrackResult,
  results: RawOnboardingProgress['objectives']
): OnboardingTrackView | null {
  const statusOf: StatusOf = key => results[key]?.status ?? 'TODO';
  const selections = selectStages(definition, rawTrack.objectiveKeys);
  // Aucun objectif applicable : le parcours ne s'applique pas (≠ tout écarté, rendu à 100).
  if (selections.length === 0) return null;
  const objectives = selections.flatMap(selection => selection.objectives);
  const denominator = sumWeights(objectives, statusOf, isCounted);
  const earned = sumWeights(objectives, statusOf, isDone);
  const doneCount = objectives.filter(objective => isDone(statusOf(objective.key))).length;
  const totalCount = objectives.filter(objective => isCounted(statusOf(objective.key))).length;
  return {
    key: definition.key,
    label: definition.label(),
    packs: [...rawTrack.packs],
    percent: denominator > 0 ? displayPercent((earned * 100) / denominator, doneCount === totalCount) : 100,
    doneCount,
    totalCount,
    stages: selections.map(selection => renderStage(selection, results, statusOf, denominator))
  };
}

/** Statut de chaque clé distincte des parcours rendus. */
function distinctStatuses(tracks: readonly OnboardingTrackView[]): Map<string, OnboardingObjectiveStatus> {
  const statuses = new Map<string, OnboardingObjectiveStatus>();
  for (const track of tracks) {
    for (const stage of track.stages) {
      for (const objective of stage.objectives) {
        if (!statuses.has(objective.key)) statuses.set(objective.key, objective.status);
      }
    }
  }
  return statuses;
}

/** Premiers TODO dans l'ordre parcours → étapes → objectifs, clés distinctes, 3 au plus. */
function pickNextObjectives(tracks: readonly OnboardingTrackView[]): OnboardingNextObjective[] {
  const next: OnboardingNextObjective[] = [];
  const seen = new Set<string>();
  for (const track of tracks) {
    for (const stage of track.stages) {
      for (const objective of stage.objectives) {
        if (next.length >= NEXT_OBJECTIVES_LIMIT) return next;
        if (objective.status !== 'TODO' || seen.has(objective.key)) continue;
        seen.add(objective.key);
        next.push({ ...objective, trackKey: track.key, trackLabel: track.label, stageLabel: stage.label });
      }
    }
  }
  return next;
}

/** Moyenne des parcours, plancher à une décimale ; 100 seulement si tous sont à 100. */
function averagePercent(tracks: readonly OnboardingTrackView[]): number {
  if (tracks.length === 0) return 0;
  const sum = tracks.reduce((total, track) => total + track.percent, 0);
  return displayPercent(
    sum / tracks.length,
    tracks.every(track => track.percent === 100)
  );
}

/**
 * Rendu pur et synchrone : libellés traduits À CET APPEL (langue de la requête), poids,
 * totaux et prochaines étapes. Un parcours absent des définitions, ou sans aucun objectif
 * applicable, est ignoré (ni dans `tracks`, ni dans la moyenne, ni dans `completed`).
 */
export function renderOnboardingProgress(
  raw: RawOnboardingProgress,
  options: RenderOnboardingOptions
): OnboardingProgress {
  const definitions = options.definitions ?? ONBOARDING_TRACKS;
  const tracks = raw.tracks.flatMap(rawTrack => {
    const definition = definitions.find(candidate => candidate.key === rawTrack.key);
    const view = definition ? renderTrack(definition, rawTrack, raw.objectives) : null;
    return view ? [view] : [];
  });
  const statuses = [...distinctStatuses(tracks).values()];
  const hasTodo = statuses.includes('TODO');
  return {
    percent: averagePercent(tracks),
    doneCount: statuses.filter(isDone).length,
    totalCount: statuses.filter(isCounted).length,
    completed: tracks.length > 0 && !hasTodo,
    canManage: options.canManage,
    nextObjectives: pickNextObjectives(tracks),
    tracks,
    generatedAt: raw.generatedAt
  };
}
