/**
 * Assistant de démarrage (spec 051) : contrat partagé API / web.
 *
 * Traduction des libellés (à recopier dans chaque parcours) :
 *   label: () => t('Créer la première copropriété'),
 * Le texte français est la clé ; `npm run i18n:extract -w @immotopia/api` recense le
 * littéral passé à `t()` ; la fonction n'est appelée qu'au calcul, dans la requête, et
 * `t()` lit alors la langue posée par le middleware (AsyncLocalStorage, `i18n/index.ts`).
 * Jamais `t()` au niveau du module (évalué une fois, en français) ni d'argument non littéral.
 */
import type { ExtendedPrismaClient } from '../../utils/database';

// ------------------------------------------------------------------ vues renvoyées (§8.2)

export type OnboardingTrackKey = 'AGENCY' | 'SYNDIC' | 'PROMOTER' | 'PATRIMOINE';

/**
 * SKIPPED = écarté par un administrateur (« non concerné »).
 * Le web traite toute valeur inconnue comme neutre (ni faite ni à faire), sans planter.
 */
export type OnboardingObjectiveStatus = 'DONE' | 'TODO' | 'SKIPPED';

export interface OnboardingObjectiveView {
  /** Stable, ex. "syndic.copropriete.creee" ; "agence.*" pour le bloc commun. */
  key: string;
  /** Déjà traduit par l'API dans la langue de la requête. */
  label: string;
  /** Une phrase : à quoi ça sert. */
  description: string;
  /** Poids effectif dans le parcours (sur 100), 2 décimales au plus ; 0 si SKIPPED. */
  points: number;
  status: OnboardingObjectiveStatus;
  /** Chemin web absolu « /tenant/<id>/… », identifiants déjà résolus ; null si aucun écran. */
  href: string | null;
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
  /** « Syndic de copropriété », « Gestion locative », « Promotion et chantiers », « Patrimoine ». */
  label: string;
  /** Codes des packs de l'agence qui ouvrent ce parcours. */
  packs: string[];
  /** 0 à 100, 1 décimale. */
  percent: number;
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
  /** Moyenne des parcours, 1 décimale. */
  percent: number;
  /** Objectifs distincts (clé) faits. */
  doneCount: number;
  /** Objectifs distincts applicables (hors écartés). */
  totalCount: number;
  /** Tout est fait dans tous les parcours (hors écartés). */
  completed: boolean;
  /** L'utilisateur courant peut écarter ou réactiver un objectif (calculé par utilisateur, hors cache). */
  canManage: boolean;
  /** 3 au plus : premiers « TODO » dans l'ordre, clés distinctes. */
  nextObjectives: OnboardingNextObjective[];
  /** [] si aucun parcours ne s'applique. */
  tracks: OnboardingTrackView[];
  /** ISO 8601. */
  generatedAt: string;
}

// ------------------------------------------------------------- définitions côté API (§8.3)

/**
 * Client Prisma de l'application (garde tenant active). Toute requête de détection nomme
 * `tenantId` (ou `tenant_id`, ou la relation parente pour un modèle enfant).
 */
export type OnboardingDb = ExtendedPrismaClient;

export interface OnboardingContext {
  tenantId: string;
  /** `Tenant.type` : 'AGENCY' | 'OPERATOR' | 'PARTICULIER'. */
  tenantType: string;
  /**
   * Codes de packs ET d'extensions actifs (ex. 'SYNDIC', 'EXT_INVENTAIRE_WHATSAPP').
   * `getEntitlements().packs` ne porte que les packs : le moteur y ajoute les extensions.
   */
  packs: string[];
  /** Fonctionnalités ouvertes (entitlements). */
  features: string[];
  db: OnboardingDb;
  /** Clés d'objectifs écartés (« non concerné ») par un administrateur ; lues par le moteur. */
  skippedKeys: ReadonlySet<string>;
  /** Mémoïse une lecture partagée par plusieurs objectifs pendant un même calcul. */
  memo<T>(key: string, load: () => Promise<T>): Promise<T>;
}

/** Libellé traduit à la demande : toujours `() => t('Texte français littéral')`. */
export type OnboardingText = () => string;

export interface OnboardingObjectiveDefinition {
  key: string;
  label: OnboardingText;
  description: OnboardingText;
  /** Poids brut ; la somme d'un parcours vaut 100. Une ou deux décimales au plus. */
  points: number;
  detect: (ctx: OnboardingContext) => Promise<boolean>;
  href: (ctx: OnboardingContext) => string | null | Promise<string | null>;
  /** Absent = toujours applicable. */
  appliesTo?: (ctx: OnboardingContext) => boolean | Promise<boolean>;
}

export interface OnboardingStageDefinition {
  key: string;
  label: OnboardingText;
  objectives: OnboardingObjectiveDefinition[];
}

export interface OnboardingTrackDefinition {
  key: OnboardingTrackKey;
  label: OnboardingText;
  stages: OnboardingStageDefinition[];
}
