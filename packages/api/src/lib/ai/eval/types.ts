import type { ChatDoneReason } from '../orchestrator';
import type { CopilotArtifact, CopilotSseEvent } from '../contracts';

/**
 * Banc d'évaluation de l'assistant (plan « assistant robuste », lot 0).
 *
 * Ce dossier ne contient que des données et des fonctions PURES : aucun import
 * de `config/env` ni du client Prisma (la base est injectée), pour que le
 * lanceur affiche son aide et que les tests tournent sans base.
 */

export const EVAL_MODULES = [
  'gestion_locative',
  'biens_mandats',
  'crm',
  'finance',
  'syndic',
  'patrimoine',
  'chantiers_stock',
  'maintenance',
  'administration'
] as const;
export type EvalModule = (typeof EVAL_MODULES)[number];

export const EVAL_QUESTION_TYPES = ['liste', 'compte', 'total', 'detail', 'croisement', 'periode'] as const;
export type EvalQuestionType = (typeof EVAL_QUESTION_TYPES)[number];

/**
 * Jetons de date acceptés dans un `where` (résolus en `Date` au moment du banc, UTC).
 * Les bornes « next… » s'emploient avec `lt` : `{ gte: '$monthStart', lt: '$nextMonthStart' }`.
 */
export const EVAL_DATE_TOKENS = [
  '$now',
  '$today',
  '$tomorrow',
  '$monthStart',
  '$nextMonthStart',
  '$lastMonthStart',
  '$yearStart',
  '$nextYearStart',
  '$lastYearStart',
  '$7DaysAgo',
  '$30DaysAgo',
  '$in7Days',
  '$in30Days',
  '$in90Days'
] as const;
export type EvalDateToken = (typeof EVAL_DATE_TOKENS)[number];

/** Jetons numériques : année et mois (1-12) courants et précédents. */
export const EVAL_NUMBER_TOKENS = ['$year', '$lastYear', '$month', '$lastMonth', '$lastMonthYear'] as const;
export type EvalNumberToken = (typeof EVAL_NUMBER_TOKENS)[number];

/*
 * Autres jetons : '$userId' (utilisateur du banc), '$param.<nom>' (identifiant de
 * l'enregistrement choisi pour le paramètre), '$param.<nom>.value' (son libellé),
 * '$tenantId' (agence du banc), accepté SEULEMENT à l'intérieur d'un filtre de
 * relation imbriquée, pour lier une condition à la bonne agence.
 */

/** Lecture Prisma filtrée par agence. Le filtre d'agence est TOUJOURS ajouté par le banc. */
export interface EvalSource {
  /** Nom du modèle Prisma (`RentalLease`, `CrmContact`…). */
  model: string;
  /**
   * Chemin vers la colonne d'agence quand le modèle n'a ni `tenantId` ni `tenant_id`
   * (`syndicate.tenantId`, `memberships.some.tenantId`). `some` traverse une relation multiple.
   */
  tenantPath?: string;
  /** `where` Prisma, jetons compris. Ne jamais y écrire de filtre d'agence. */
  where?: Record<string, unknown>;
}

export type EvalOrderBy = Record<string, 'asc' | 'desc'>;

/**
 * Valeur attendue, calculée sur la base du banc. Un chemin de libellé est une
 * suite de champs séparés par des points (`property.title`) ; plusieurs chemins
 * séparés par une espace forment un libellé composé (`firstName lastName`).
 */
export type EvalOracle =
  | (EvalSource & { kind: 'count' })
  /**
   * Somme de `fields` moins la somme de `minus`, ligne par ligne, PAR DEVISE.
   * La devise vient de `currencyPath`, sinon du champ `currency` du modèle,
   * sinon XOF. `unit: 'quantity'` : quantité, pas un montant (aucune devise).
   * `currencyPath: 'XOF'` (valeur spéciale) : modèle sans aucune colonne de devise.
   */
  | (EvalSource & { kind: 'sum'; fields: string[]; minus?: string[]; currencyPath?: string; unit?: 'quantity' })
  /** Liste : une ligne est trouvée si L'UN de ses libellés figure dans la réponse. */
  | (EvalSource & { kind: 'list'; labels: string[]; orderBy?: EvalOrderBy })
  /**
   * Détail : `field` du premier enregistrement selon `orderBy`.
   * `currencyPath` : le champ est un montant, dans la devise lue par ce chemin.
   */
  | (EvalSource & { kind: 'value'; field: string; orderBy?: EvalOrderBy; currencyPath?: string });

/** Critères structurels, quand aucun oracle n'est possible (règle de calcul propre à un écran). */
export interface EvalCriteria {
  artifact?: 'table' | 'chart' | 'indicators' | 'any';
  /** La réponse doit donner au moins un chiffre. */
  number?: boolean;
  /** Un total doit être annoncé (ligne de total, indicateur ou mot « total »). */
  total?: boolean;
  /** Chacun de ces textes doit figurer (sans casse ni accents). */
  mentions?: string[];
  /** Au moins un de ces textes. */
  anyOf?: string[];
  /** Au moins un de ces outils a réussi. */
  tools?: string[];
}

/**
 * Paramètre d'une question (`{residence}`) : lu en base pour ne pas figer de nom
 * dans la banque. Aucun enregistrement : la question n'est pas jouée.
 */
export interface EvalParam extends EvalSource {
  /** Champ (ou libellé composé) qui remplace `{nom}` dans la question. */
  field: string;
  orderBy?: EvalOrderBy;
}

export interface EvalQuestion {
  /** `<préfixe du module>-<3 chiffres>` : loc, bien, crm, fin, syn, pat, cha, mnt, adm. */
  id: string;
  module: EvalModule;
  type: EvalQuestionType;
  /** Formulée comme un utilisateur d'agence ; peut contenir `{param}`. */
  question: string;
  /** Permission sans laquelle la question n'est pas jouée. */
  permission: string;
  oracle?: EvalOracle;
  /** Complètent l'oracle, ou le remplacent. Au moins l'un des deux est exigé. */
  criteria?: EvalCriteria;
  params?: Record<string, EvalParam>;
  /** Une question en retour est acceptable (écriture demandée, ambiguïté réelle). */
  counterQuestionAllowed?: boolean;
  note?: string;
}

export type EvalExpected =
  | { kind: 'count'; value: number }
  /** Un total par devise (`XOF` couvre FCFA et CFA) ; `null` : quantité sans devise. */
  | { kind: 'sum'; totals: Array<{ currency: string | null; value: number }> }
  /** `items[i]` : les libellés possibles de la i-ème ligne (au plus `total` lignes). */
  | { kind: 'list'; total: number; items: string[][] }
  /** `currency` : présent quand la valeur est un montant. */
  | { kind: 'value'; value: string | number | null; currency?: string };

export interface EvalToolStatus {
  tool: string;
  status: 'succeeded' | 'failed' | 'forbidden';
}

/** Ce que le banc a observé d'un tour de chat. */
export interface EvalObservation {
  text: string;
  artifacts: CopilotArtifact[];
  events: CopilotSseEvent[];
  toolStatuses: EvalToolStatus[];
  doneReason: ChatDoneReason | 'exception';
  errorCode?: string;
  durationMs: number;
  /** Appels au fournisseur (un par étape) : la mesure du coût. */
  providerCalls: number;
}

/** `juste` et `fausse` sont prouvées ; `a_relire` : rien n'est prouvé, un humain tranche. */
export const EVAL_CATEGORIES = ['juste', 'partielle', 'question_en_retour', 'fausse', 'erreur', 'a_relire'] as const;
export type EvalCategory = (typeof EVAL_CATEGORIES)[number];

export interface EvalVerdict {
  category: EvalCategory;
  /** Explication SANS donnée de l'agence (ni nom, ni montant, ni extrait). */
  reason: string;
  /** `structure` : jugé sur la forme seulement, l'exactitude n'est pas vérifiée. */
  verification: 'oracle' | 'structure';
  /** Valeur attendue vide (0 ligne, 0, aucun total, `null`) : verdict peu probant. */
  emptyExpected?: boolean;
}

export interface EvalReview {
  /** Question jouée, paramètres remplacés. */
  question: string;
  expected: string;
  answer: string;
}

export interface EvalResult {
  id: string;
  module: EvalModule;
  type: EvalQuestionType;
  /** Question de la banque, paramètres NON remplacés. */
  question: string;
  verdict?: EvalVerdict;
  /** Motif si la question n'a pas été jouée. */
  skipped?: string;
  /** Réponses `a_relire` seulement : de quoi trancher. Contient des données de l'agence. */
  review?: EvalReview;
  tools: string[];
  durationMs: number;
  providerCalls: number;
}
