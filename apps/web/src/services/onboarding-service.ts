import apiClient from '../utils/api-client';

/**
 * Objectifs de démarrage (spec 051, assistant de démarrage par pack).
 *
 * `GET /api/tenants/:tenantId/onboarding` → `{ success: true, data: OnboardingProgress }`
 * (`?fresh=1` force le recalcul, sinon résultat mis en cache 30 s par l'API).
 *
 * Les types ci-dessous sont la copie À L'IDENTIQUE du contrat
 * (proposition §8.2) : ne pas y ajouter de champ. Les libellés (`label`,
 * `description`, `trackLabel`, `stageLabel`) arrivent déjà traduits par l'API :
 * ne jamais les repasser dans `t()`.
 */

export type OnboardingTrackKey = 'AGENCY' | 'SYNDIC' | 'PROMOTER' | 'PATRIMOINE';
/**
 * SKIPPED = écarté par un administrateur (« non concerné »).
 * Le web traite toute valeur inconnue comme neutre (ni faite ni à faire), sans planter.
 */
export type OnboardingObjectiveStatus = 'DONE' | 'TODO' | 'SKIPPED';

export interface OnboardingObjectiveView {
  key: string; // stable, ex. "syndic.copropriete.creee" ; "agence.*" pour le bloc commun
  label: string; // déjà traduit par l'API dans la langue de la requête
  description: string; // une phrase : à quoi ça sert
  points: number; // poids effectif dans le parcours (sur 100), 2 décimales au plus ; 0 si SKIPPED
  status: OnboardingObjectiveStatus;
  href: string | null; // chemin web absolu « /tenant/<id>/… », identifiants déjà résolus ; null si aucun écran
}
export interface OnboardingStageView {
  key: string;
  label: string;
  pointsTotal: number;
  pointsEarned: number;
  objectives: OnboardingObjectiveView[];
}
export interface OnboardingTrackView {
  key: OnboardingTrackKey;
  label: string; // « Syndic de copropriété », « Gestion locative », « Promotion et chantiers », « Patrimoine »
  packs: string[]; // codes des packs de l'agence qui ouvrent ce parcours
  percent: number; // 0 à 100, 1 décimale
  doneCount: number;
  totalCount: number;
  stages: OnboardingStageView[];
}
export interface OnboardingNextObjective extends OnboardingObjectiveView {
  trackKey: OnboardingTrackKey;
  trackLabel: string;
  stageLabel: string;
}
export interface OnboardingProgress {
  percent: number; // moyenne des parcours, 1 décimale
  doneCount: number; // objectifs distincts (clé) faits
  totalCount: number; // objectifs distincts applicables (hors écartés)
  completed: boolean; // tout est fait dans tous les parcours (hors écartés)
  canManage: boolean; // l'utilisateur courant peut écarter ou réactiver un objectif
  nextObjectives: OnboardingNextObjective[]; // 3 au plus : premiers « TODO » dans l'ordre, clés distinctes
  tracks: OnboardingTrackView[]; // [] si aucun parcours ne s'applique
  generatedAt: string; // ISO 8601
}

export interface GetOnboardingProgressOptions {
  /** Force le recalcul côté API (`?fresh=1`), au lieu du résultat mis en cache 30 s. */
  fresh?: boolean;
}

export async function getOnboardingProgress(
  tenantId: string,
  options: GetOnboardingProgressOptions = {}
): Promise<OnboardingProgress> {
  const response = await apiClient.get<{ success?: boolean; data?: OnboardingProgress } & Partial<OnboardingProgress>>(
    `/tenants/${encodeURIComponent(tenantId)}/onboarding`,
    options.fresh ? { params: { fresh: 1 } } : undefined
  );
  return unwrap(response.data);
}

/** Enveloppe `{ success, data }` des routes d'agence ; tolère un corps nu. */
function unwrap(body: { data?: OnboardingProgress } & Partial<OnboardingProgress>): OnboardingProgress {
  return (body.data ?? body) as OnboardingProgress;
}

/**
 * Écarte (« non concerné ») ou réactive un objectif. Réservé à `canManage`.
 * `PUT /api/tenants/:tenantId/onboarding/objectives/:objectiveKey`, corps `{ skipped }`,
 * réponse : l'avancement recalculé.
 */
export async function setOnboardingObjectiveSkipped(
  tenantId: string,
  objectiveKey: string,
  skipped: boolean
): Promise<OnboardingProgress> {
  const response = await apiClient.put<{ success?: boolean; data?: OnboardingProgress } & Partial<OnboardingProgress>>(
    `/tenants/${encodeURIComponent(tenantId)}/onboarding/objectives/${encodeURIComponent(objectiveKey)}`,
    { skipped }
  );
  return unwrap(response.data);
}

/** Clé React Query de la progression, partagée par la carte d'accueil et la page. */
export const ONBOARDING_QUERY_ENTITY = 'onboarding-progress';
