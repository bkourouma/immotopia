/**
 * Générateur de documents : types du catalogue.
 *
 * Source de vérité du CONTRAT (voir `.orchestration/2026-12-15-generateur-documents/CONTRAT.md`) :
 * les types de la première partie (jusqu'à `DocumentTypeDef`) sont figés, le front
 * les consomme tels quels via `GET /document-generator/catalog`. Ne pas changer
 * leurs signatures sans passer par le superviseur.
 *
 * La seconde partie (« internes au serveur ») décrit comment une définition
 * produit son document : elle n'est JAMAIS envoyée au front (`toPublicDef`).
 */

// ---------------------------------------------------------------------------
// Contrat public
// ---------------------------------------------------------------------------

export type EntityKind =
  | 'property'
  | 'lease'
  | 'contact'
  | 'owner'
  | 'tenantClient'
  | 'vendor'
  | 'syndicate'
  | 'coOwner'
  | 'maintenanceTicket'
  | 'user'; // extensible

export type FieldType =
  'text' | 'textarea' | 'number' | 'money' | 'date' | 'select' | 'multiselect' | 'checkbox' | 'email' | 'phone';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** select / multiselect (ex. liste de problèmes courants). */
  options?: { value: string; label: string }[];
  /** multiselect / select + saisie libre. */
  allowOther?: boolean;
  default?: string | number | boolean | string[];
  /** Chemin dans le contexte de préremplissage, ex. 'lease.rentAmount'. */
  prefill?: string;
  helpText?: string;
  placeholder?: string;
  /** Ex. { field: 'mode', equals: 'new' } : le champ n'existe que si la condition est vraie. */
  showIf?: { field: string; equals: string | boolean };
}

export interface EntityStepDef {
  kind: 'entity';
  key: string;
  entity: EntityKind;
  label: string;
  required: boolean;
  /** Clé d'une étape précédente : filtre (bail du bien choisi, etc.). */
  dependsOn?: string;
  filter?: Record<string, string>;
}

export interface FormStepDef {
  kind: 'form';
  key: string;
  label: string;
  fields: FieldDef[];
}

export type StepDef = EntityStepDef | FormStepDef;

export interface DocumentTypeDef {
  /** 'lease-habitation', 'intervention-sheet', ... */
  key: string;
  /** 'locatif' | 'syndic' | 'vente' | 'gestion' | 'travaux' | 'administratif' | 'financier' | 'juridique' | ... */
  categoryKey: string;
  label: string;
  description: string;
  keywords: string[];
  /** Permission RBAC existante exigée (ex. RENTAL_DOCUMENTS_GENERATE). */
  requiredPermission: string;
  steps: StepDef[];
  /** Formats supportés. */
  formats: ('pdf' | 'docx')[];
  /** 'builtin-docx-template' = délègue au service DOCX existant. */
  source: 'builtin-docx-template' | 'engine';
}

/** Corps de `POST /document-generator/prefill`. */
export interface PrefillRequest {
  typeKey: string;
  /** Clé d'étape (EntityStepDef.key) → identifiant de l'entité choisie. */
  entities: Record<string, string>;
}
export interface PrefillResponse {
  values: Record<string, unknown>;
  summary: { label: string; value: string }[];
  /** Devise du bail choisi (pour le champ montant et le récapitulatif) ; absente sans bail. */
  currency?: string;
}

/** Corps de `POST /document-generator/generate`. */
export interface GenerateRequest {
  typeKey: string;
  entities: Record<string, string>;
  values: Record<string, unknown>;
  format: 'pdf' | 'docx';
  title?: string;
}
export interface GenerateResponse {
  id: string;
  number: string;
  title: string;
  format: 'pdf' | 'docx';
  downloadUrl: string;
}

/** `GET /document-generator/catalog`. */
export interface CatalogResponse {
  categories: { key: string; label: string; count: number }[];
  types: DocumentTypeDef[];
}

/** `GET /document-generator/entities/:entity`. */
export interface EntityListResponse {
  items: { id: string; label: string; sublabel?: string }[];
}

// ---------------------------------------------------------------------------
// Internes au serveur (jamais envoyés au front)
// ---------------------------------------------------------------------------

/** Utilisateur et agence qui génèrent : toujours issus de la requête authentifiée, jamais du corps. */
export interface GeneratorActor {
  userId: string;
  tenantId: string;
}

/** Une entité choisie à une étape, relue en base DANS l'agence de l'acteur. */
export interface ResolvedEntity {
  kind: EntityKind;
  id: string;
  /** Enregistrement brut (sélection explicite de colonnes, jamais `User` entier). */
  record: Record<string, unknown>;
}
/** Clé d'étape → entité résolue. */
export type ResolvedEntities = Record<string, ResolvedEntity>;

/**
 * Contexte de préremplissage ET de rendu : arbre d'objets, de chaînes, de nombres, de booléens
 * et de dates ISO `YYYY-MM-DD` prêts à afficher. Racines : `today`, `agency`, puis un objet par
 * `EntityKind` résolu (`property`, `lease`, `contact`, `owner`, `tenantClient`, `vendor`, ...).
 * Une racine absente (étape facultative non renseignée) n'existe pas : `getPath` rend `undefined`.
 */
export type GeneratorContext = Record<string, unknown>;

/**
 * Gabarit structuré d'un type `source: 'engine'` (TS/JSON, pas de table).
 *
 * Variables : `{{chemin}}` ou `{{chemin | filtre}}`, évaluées contre
 * `{ values, number, title, ...GeneratorContext }` (ex. `{{values.noticeDate | date}}`,
 * `{{lease.rentAmount | money}}`, `{{agency.name}}`, `{{today | date}}`, `{{number}}`).
 * Filtres : `date` (JJ/MM/AAAA), `money` (groupes de milliers + devise du contexte si connue),
 * `upper`, `list` (tableau → « a, b et c »), `default:texte` (valeur de repli). Une variable
 * introuvable rend « — » (jamais d'erreur ni « undefined »).
 */
export type EngineCondition =
  | { path: string; equals: string | number | boolean }
  | { path: string; notEquals: string | number | boolean }
  /** Vrai si la valeur existe et n'est ni vide, ni `false`, ni tableau vide. */
  | { path: string; filled: boolean }
  /** Vrai si le tableau (multiselect) contient la valeur. */
  | { path: string; includes: string }
  | { all: EngineCondition[] }
  | { any: EngineCondition[] }
  | { not: EngineCondition };

export type EngineBlock =
  | {
      type: 'paragraph';
      text: string;
      bold?: boolean;
      align?: 'left' | 'center' | 'right' | 'justify';
      showIf?: EngineCondition;
    }
  | { type: 'list'; items: string[]; ordered?: boolean; showIf?: EngineCondition }
  /** Couples libellé / valeur (parties, bien, conditions). */
  | { type: 'keyValue'; rows: { label: string; value: string; showIf?: EngineCondition }[]; showIf?: EngineCondition }
  | { type: 'table'; columns: string[]; rows: string[][]; showIf?: EngineCondition };

export interface EngineSection {
  heading?: string;
  showIf?: EngineCondition;
  blocks: EngineBlock[];
}

export interface EngineSignature {
  /** Libellé du rôle, ex. « Le locataire ». */
  role: string;
  /** Nom imprimé sous la case (variables acceptées). */
  name?: string;
  showIf?: EngineCondition;
}

export interface EngineTemplate {
  /** Titre imprimé (variables acceptées). Sert aussi de titre par défaut de l'entrée d'historique. */
  title: string;
  subtitle?: string;
  sections: EngineSection[];
  /** Bloc de signatures en fin de document. */
  signatures?: EngineSignature[];
  /** Mention imprimée sous les signatures (ex. « Fait en deux exemplaires »). */
  closing?: string;
}

/**
 * Droits INTERNES d'un type, jamais envoyés au front (`toPublicDef` ne les copie pas). Chacun a
 * pour défaut `requiredPermission`.
 * - `viewPermission` : lire l'historique et télécharger les documents du type (en plus de
 *   `requiredPermission`) ; reprend le droit de lecture du module d'origine.
 * - `voidPermission` : annuler (VOID) un document du type (en plus de `requiredPermission`).
 */
export interface InternalPermissions {
  viewPermission?: string;
  voidPermission?: string;
}

export interface EngineDefinition extends DocumentTypeDef, InternalPermissions {
  source: 'engine';
  template: EngineTemplate;
}

/**
 * Type qui délègue au service DOCX existant (`document-generation-service`). La définition dit
 * seulement QUEL type de document locatif produire et d'OÙ viennent ses paramètres.
 */
export interface BuiltinDocxDefinition extends DocumentTypeDef, InternalPermissions {
  source: 'builtin-docx-template';
  builtin: {
    /** `LEASE_CONTRACT` laisse le service choisir habitation/commercial selon le bien (resolveLeaseDocumentType). */
    docType: 'LEASE_CONTRACT' | 'LEASE_HABITATION' | 'LEASE_COMMERCIAL' | 'RENT_RECEIPT' | 'RENT_STATEMENT';
    /** Clé de l'étape `entity: 'lease'` dont l'id est la `sourceKey` du service. */
    leaseStepKey: string;
    /** Clé de champ (étape formulaire) → paramètre du service. */
    params?: {
      installmentId?: string;
      startDate?: string;
      endDate?: string;
      templateId?: string;
    };
  };
}

export type DocumentDefinition = EngineDefinition | BuiltinDocxDefinition;
