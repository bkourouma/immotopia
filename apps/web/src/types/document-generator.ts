/**
 * Types du « Générateur de documents » — miroir du contrat
 * `.orchestration/2026-12-15-generateur-documents/CONTRAT.md`
 * (source de vérité côté API : `packages/api/src/services/document-generator/types.ts`).
 *
 * Le front est générique : il ne connaît aucun type de document en particulier,
 * il affiche ce que le catalogue décrit.
 */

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
  | 'user';

export type FieldType =
  'text' | 'textarea' | 'number' | 'money' | 'date' | 'select' | 'multiselect' | 'checkbox' | 'email' | 'phone';

export type FieldValue = string | number | boolean | string[] | null | undefined;

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldShowIf {
  field: string;
  equals: string | boolean;
}

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  required?: boolean;
  /** select / multiselect (ex. liste de problèmes courants). */
  options?: FieldOption[];
  /** select / multiselect + saisie libre. */
  allowOther?: boolean;
  default?: string | number | boolean | string[];
  /** Chemin dans le contexte de pré-remplissage, ex. `lease.rentAmount` (usage serveur). */
  prefill?: string;
  helpText?: string;
  placeholder?: string;
  showIf?: FieldShowIf;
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

export type DocumentFormat = 'pdf' | 'docx';

export interface DocumentTypeDef {
  /** `lease-habitation`, `intervention-sheet`, … */
  key: string;
  /** `locatif` | `syndic` | `vente` | `gestion` | `travaux` | `administratif` | `financier` | `juridique` | … */
  categoryKey: string;
  label: string;
  description: string;
  keywords: string[];
  requiredPermission: string;
  steps: StepDef[];
  formats: DocumentFormat[];
  source: 'builtin-docx-template' | 'engine';
}

export interface CatalogCategory {
  key: string;
  label: string;
  count: number;
}

/** `GET /document-generator/catalog` (déjà filtré par les droits de l'utilisateur). */
export interface DocumentCatalog {
  categories: CatalogCategory[];
  types: DocumentTypeDef[];
}

// ---------------------------------------------------------------- entités

/** Option d'un sélecteur d'entité : `GET /document-generator/entities/:entity`. */
export interface EntityOption {
  id: string;
  label: string;
  sublabel?: string | null;
}

export interface EntitySearchParams {
  search?: string;
  propertyId?: string;
  leaseId?: string;
  limit?: number;
  /** Filtres additionnels (`EntityStepDef.filter`) transmis tels quels. */
  [extra: string]: string | number | undefined;
}

// ---------------------------------------------------------------- prefill / generate

/** Entités choisies : clé d'étape -> identifiant. */
export type EntitySelection = Record<string, string>;

/** Valeurs saisies : clé de champ -> valeur. */
export type FormValues = Record<string, FieldValue>;

export interface PrefillSummaryItem {
  label: string;
  value: string;
}

/** `POST /document-generator/prefill` */
export interface PrefillResult {
  values: FormValues;
  summary: PrefillSummaryItem[];
  /** Devise du bail choisi, si un bail l'est. */
  currency?: string;
}

export interface GenerateRequest {
  typeKey: string;
  entities: EntitySelection;
  values: FormValues;
  format: DocumentFormat;
  title?: string;
}

/** `POST /document-generator/generate` */
export interface GenerateResult {
  id: string;
  number: string;
  title: string;
  format: DocumentFormat;
  downloadUrl: string;
}

// ---------------------------------------------------------------- historique

export type GeneratedDocumentStatus = 'FINAL' | 'VOID';

/**
 * Ligne de l'historique, normalisée par le service
 * (`normalizeHistoryItem`) : la forme exacte renvoyée par l'API n'est pas
 * fixée par le contrat, les libellés de bien et d'auteur sont facultatifs.
 */
export interface GeneratedDocumentRow {
  id: string;
  number: string;
  typeKey: string;
  categoryKey: string | null;
  title: string;
  format: DocumentFormat;
  status: GeneratedDocumentStatus;
  propertyId: string | null;
  propertyLabel: string | null;
  /** Le serveur confirme que l'utilisateur peut annuler ce type de document (faux si absent). */
  canVoid: boolean;
  createdAt: string;
  createdByName: string | null;
}

export interface HistoryParams {
  typeKey?: string;
  propertyId?: string;
  page?: number;
  pageSize?: number;
}

export interface HistoryPage {
  items: GeneratedDocumentRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DownloadedDocument {
  blob: Blob;
  filename: string;
}
