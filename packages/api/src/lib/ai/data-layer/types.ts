import type { CopilotToolDefinition } from '../contracts';

/**
 * Couche de données de l'assistant : vocabulaire du registre.
 *
 * Une entité = une vue PostgreSQL du schéma `assistant_read`. Tout est
 * déclaratif : aucun SQL n'est écrit à la main dans un module, c'est
 * `generate-views.ts` qui le produit et `check-registry.ts` qui le refuse s'il
 * expose ce qu'il ne faut pas. Mode d'emploi : README.md du dossier.
 */

/** Module d'abonnement qui ouvre une entité (même vocabulaire que les outils). */
export type DataFeature = CopilotToolDefinition['feature'];

export const DATA_MODULE_KEYS = [
  'rental',
  'properties-crm',
  'finance',
  'syndic',
  'patrimoine',
  'construction-stock',
  'maintenance',
  'administration'
] as const;
export type DataModuleKey = (typeof DATA_MODULE_KEYS)[number];

export type DataColumnType = 'string' | 'number' | 'currency' | 'date' | 'datetime' | 'boolean' | 'enum';

/**
 * Champ Prisma lu depuis le modèle de l'entité : `rent_amount`, ou à travers
 * des relations vers-un : `property.internalReference`,
 * `primaryRenter.user.fullName`. Chaque relation traversée est filtrée sur
 * l'agence par le générateur.
 */
export type DataFieldPath = string;

type Scalar = string | number | boolean;
export type DataFilter =
  | { field: DataFieldPath; op: 'eq' | 'ne'; value: Scalar }
  | { field: DataFieldPath; op: 'in' | 'notIn'; values: readonly Scalar[] }
  | { field: DataFieldPath; op: 'isNull' | 'isNotNull' };

/**
 * Relation vers-plusieurs du modèle (`allocations`), au besoin après des
 * relations vers-un (`chartOfAccount.journalLines`). Un seul niveau d'enfants.
 */
export type DataChildPath = string;

/** Vrai si aucune ligne enfant de l'agence ne remplit `where` (champs directs de l'enfant seulement). */
export interface DataNotExists {
  op: 'notExists';
  relation: DataChildPath;
  where?: readonly DataFilter[];
  field?: undefined;
}
export type DataChildFilter = DataFilter | DataNotExists;

/** Somme d'un champ des lignes enfants de l'agence ; 0 sans enfant. */
export interface DataChildSum {
  op: 'sumOf';
  relation: DataChildPath;
  /** Champ numérique de l'enfant lui-même. */
  field: string;
  where?: readonly DataChildFilter[];
  /** Pourquoi les enfants sont dans la devise de la vue, quand le schéma ne le prouve pas. */
  currencyReason?: string;
}

/** Nombre de lignes enfants de l'agence ; avec `field`, seulement celles où ce champ est renseigné. */
export interface DataChildCount {
  op: 'countOf';
  relation: DataChildPath;
  field?: string;
  where?: readonly DataChildFilter[];
}

/** Nom d'un client : celui de son compte, sinon celui de sa fiche CRM dans la même agence. */
export interface DataClientName {
  op: 'clientName';
  /** Relations vers-un jusqu'au client (`lease.primaryRenter`) ; absent : la ligne est elle-même un client. */
  client?: DataFieldPath;
}

/** Début d'un texte, jusqu'au premier `separator` (un seul caractère) ; le texte entier s'il n'y est pas. */
export interface DataTextBefore {
  op: 'before';
  field: DataFieldPath;
  separator: string;
}

/** Condition sur la ligne de la vue. Une valeur nulle ne satisfait ni comparaison ni date. */
export type DataCondition =
  | DataFilter
  /** Jour strictement passé (heure UTC, celle du serveur). */
  | { field: DataFieldPath; op: 'beforeToday' }
  /**
   * Instant déjà passé, comme `date.getTime() < Date.now()` dans l'application. Un champ sans heure
   * vaut minuit UTC : il est donc passé dès le jour même (« aujourd'hui ou avant »).
   */
  | { field: DataFieldPath; op: 'beforeNow' }
  | { op: 'gt' | 'gte'; left: DataExpression; right: DataExpression; field?: undefined };

/** Code de la première règle dont TOUTES les conditions sont vraies ; nul si aucune ne l'est. Colonne `enum` seulement. */
export interface DataFirstMatch {
  op: 'firstMatch';
  rules: readonly { when: readonly [DataCondition, ...DataCondition[]]; then: string }[];
}

/**
 * Expression calculée. Structurée pour que chaque champ lu soit contrôlé.
 * Tester `op` avant `field` : une somme et un début de texte portent les deux.
 */
export type DataExpression =
  | { field: DataFieldPath }
  | { literal: number }
  | { op: 'add' | 'subtract' | 'multiply' | 'greatest' | 'least' | 'coalesce'; args: readonly DataExpression[] }
  /** Textes non vides, séparés par une espace. */
  | { op: 'concat'; args: readonly DataExpression[] }
  | DataChildSum
  | DataChildCount
  | DataClientName
  | DataTextBefore
  | DataFirstMatch;

interface DataColumnBase {
  /** Nom exposé, en snake_case. */
  name: string;
  /** Libellé français (clé de traduction, passée à `t()` à l'affichage). */
  label: string;
  description?: string;
}

/** Colonne numérique : montant ou nombre. */
interface DataNumericColumn {
  /**
   * `false` : la même valeur revient sur plusieurs lignes (solde d'un compte partagé, valeur d'un parent) ou n'est
   * qu'un relevé (solde après mouvement). SUM et AVG seraient faux ; lire, comparer, MIN et MAX restent justes.
   * Exigé par `check-registry.ts` ; la description de la vue dit où lire le total. Absent : la colonne s'additionne.
   */
  additive?: false;
}

export type DataColumnSource =
  | { field: DataFieldPath; memberName?: undefined; compute?: undefined }
  /** Nom du collaborateur désigné par un champ `…UserId`, seulement s'il est membre de l'agence. */
  | { memberName: DataFieldPath; field?: undefined; compute?: undefined }
  | { compute: DataExpression; field?: undefined; memberName?: undefined };

export type DataColumn = DataColumnBase &
  DataColumnSource &
  (
    | { type: 'string' | 'date' | 'datetime' | 'boolean' }
    | ({ type: 'currency' } & DataNumericColumn)
    /** `notMoney` : motif écrit quand un nombre décimal ressemble à un montant sans en être un. */
    | ({ type: 'number'; notMoney?: string } & DataNumericColumn)
    /**
     * CHAQUE valeur de l'énumération, avec son libellé français. Sur un texte libre, une valeur hors
     * liste sort telle quelle, sans libellé ; `unlisted: 'NULL'` la rend nulle.
     */
    | { type: 'enum'; values: readonly { code: string; label: string }[]; unlisted?: 'NULL' }
  );

/** Marque une colonne numérique qui ne s'additionne pas : voir `additive`. */
export const repeated = (column: DataColumn): DataColumn => {
  if (column.type !== 'currency' && column.type !== 'number')
    throw new Error(`${column.name} : seule une colonne numérique porte additive.`);
  return { ...column, additive: false };
};

/**
 * Devise des montants de la vue. Le générateur ajoute lui-même la colonne
 * `currency` (FCFA normalisé en XOF) : un module ne la déclare jamais comme colonne.
 */
export type DataCurrency = { field: DataFieldPath } | { fixed: 'XOF'; reason: string };

/**
 * Condition qui ouvre une ligne sans la permission : valeur d'un champ,
 * utilisateur connecté (le champ porte son identifiant), ou absence de ligne liée.
 */
export type DataRowException = DataFilter | { field: DataFieldPath; op: 'isCurrentUser' } | DataNotExists;

/**
 * Restriction de lignes : une ligne n'est lisible que si l'utilisateur détient
 * `permission` OU si l'une des conditions `orWhen` est vraie. Vérifiée dans la
 * vue, par des variables de session absentes par défaut (donc : refus).
 */
export interface DataRowRestriction {
  permission: string;
  orWhen?: readonly DataRowException[];
}

export interface DataRelation {
  /** Nom de la relation, en snake_case, unique dans l'entité. */
  name: string;
  /** Nom de la vue visée. */
  view: string;
  /** Colonne exposée de cette vue. */
  localColumn: string;
  /** Colonne exposée de la vue visée. */
  remoteColumn: string;
  cardinality: 'many-to-one' | 'one-to-one' | 'one-to-many';
}

/**
 * Mise à jour à faire AVANT la lecture. `OWNER_ACCOUNTS` : honoraires, retenues, comptes propriétaires et
 * écritures de gestion locative ne sont produits que par `syncAllOwnerAccounts`.
 */
export type DataFreshness = 'OWNER_ACCOUNTS';

export interface DataEntity {
  /** Nom de la vue, en snake_case. */
  name: string;
  /** Nom du modèle Prisma. */
  model: string;
  label: string;
  description: string;
  /** Champ d'agence (`tenantId`), ou chemin de relations OBLIGATOIRES qui y mène (`lot.syndicate.tenantId`). */
  tenantPath: DataFieldPath;
  feature: DataFeature;
  /** TOUTES exigées. Celle(s) de la route qui montre déjà ces données. */
  permissions: readonly [string, ...string[]];
  columns: readonly DataColumn[];
  /** Obligatoire dès qu'une colonne est de type `currency`, interdite sinon. */
  currency?: DataCurrency;
  /** Filtre fixe (toutes les conditions). Une valeur nulle ne satisfait jamais une comparaison. */
  where?: readonly DataFilter[];
  rowRestriction?: DataRowRestriction;
  /** Gestion pour le compte d'un tiers : masquée à une agence « biens propres seulement ». */
  thirdPartyManagement?: true;
  /**
   * Déclaration seule : c'est l'appelant de la vue qui lance la mise à jour. Imposée par `FRESHNESS_MODELS`,
   * refusée quand rien de ce que lit la vue n'en dépend : elle coûterait jusqu'à 15 s pour rien.
   */
  freshness?: DataFreshness;
  relations?: readonly DataRelation[];
  /** Fiche dans l'application, sous `/tenant/<agence>` ; `{colonne}` = colonne exposée. */
  recordPath?: string;
}

export interface DataModule {
  key: DataModuleKey;
  entities: readonly DataEntity[];
  /** Modèles du module que l'assistant ne lira jamais → motif. */
  exclusions: Readonly<Record<string, string>>;
  /** Modèles en cours de déclaration. Vide dans tout code livré : un test le vérifie. */
  pending: readonly string[];
}
