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
/** Instant déjà passé, sur une ligne enfant : écarte ce qui est daté dans le futur. */
export interface DataPastFilter {
  field: DataFieldPath;
  op: 'beforeNow';
}
export type DataChildFilter = DataFilter | DataNotExists | DataPastFilter;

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

/**
 * Champ de la DERNIÈRE ligne enfant de l'agence ; nul sans enfant. Mêmes droits qu'une somme : une vue ouverte
 * aux droits de celle-ci doit déjà montrer toutes les lignes candidates et ce champ.
 * Seule ou en `coalesce` de plusieurs, elle rend tout type de colonne ; dans un calcul, un nombre.
 */
export interface DataChildLatest {
  op: 'latestOf';
  relation: DataChildPath;
  /** Champ de l'enfant lui-même. */
  field: string;
  /** Champs de l'enfant, jamais vides, du plus fort au plus faible ; tous décroissants, puis `id`. */
  orderBy: readonly [string, ...string[]];
  where?: readonly DataChildFilter[];
  /** Comme pour `sumOf`. */
  currencyReason?: string;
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
  /** Texte qui commence par `value` : un libellé fixe écrit par un service. */
  | { field: DataFieldPath; op: 'startsWith'; value: string }
  /** Aucune ligne liée ne remplit `where` : seul un oui/non sort, jamais la ligne liée. */
  | DataNotExists
  | { op: 'gt' | 'gte'; left: DataExpression; right: DataExpression; field?: undefined };

/** Code de la première règle dont TOUTES les conditions sont vraies ; nul si aucune ne l'est. Colonne `enum` seulement. */
export interface DataFirstMatch {
  op: 'firstMatch';
  rules: readonly { when: readonly [DataCondition, ...DataCondition[]]; then: string }[];
}

/**
 * Un champ numérique multiplié selon la ligne : la première règle vraie donne `times / over`. Sert aux montants
 * signés et aux équivalents mensuels, qui s'additionnent là où le champ brut ne le peut pas. Aucune règle : nul.
 */
export interface DataWeighted {
  op: 'weighted';
  field: DataFieldPath;
  rules: readonly { when: readonly [DataCondition, ...DataCondition[]]; times: number; over?: number }[];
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
  | DataChildLatest
  | DataClientName
  | DataWeighted
  | DataTextBefore
  | DataFirstMatch;

interface DataColumnBase {
  /** Nom exposé, en snake_case. */
  name: string;
  /** Libellé français (clé de traduction, passée à `t()` à l'affichage). */
  label: string;
  description?: string;
}

/**
 * Ce que SUM et AVG valent sur une colonne numérique ; absent : les deux sont justes. Lire, comparer, compter,
 * MIN et MAX le restent dans tous les cas. Règle du moteur de requête : README.md, « Ce qui ne s'additionne pas ».
 *
 * - `NEVER` : ni SUM ni AVG. Valeur partagée par plusieurs lignes, solde après mouvement, année ou numéro d'ordre.
 * - `PER_SNAPSHOT` : SUM et AVG seulement à l'intérieur d'une photo, c'est-à-dire quand la requête fixe CHAQUE
 *   colonne de `snapshot.columns`. D'une photo à l'autre, la même chose serait comptée deux fois.
 * - `AVERAGE_ONLY` : AVG, jamais SUM. Pourcentage, taux, niveau, durée de retard, prix unitaire.
 */
export type DataTotals = 'NEVER' | 'PER_SNAPSHOT' | 'AVERAGE_ONLY';

/** Colonne numérique : montant ou nombre. */
interface DataNumericColumn {
  totals?: DataTotals;
  /**
   * La colonne ne s'additionne et ne se moyenne qu'à l'intérieur de chacune de ces colonnes de la même vue :
   * la requête les fixe par une égalité dans le WHERE de tête, ou les groupe.
   */
  within?: readonly [string, ...string[]];
  /** Le montant déjà comparable, à citer dans le refus : `colonne` ou `vue.colonne`. */
  comparable?: string;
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

const withTotals =
  (totals: DataTotals) =>
  (column: DataColumn): DataColumn => {
    if (column.type !== 'currency' && column.type !== 'number')
      throw new Error(`${column.name} : seule une colonne numérique porte totals.`);
    return { ...column, totals };
  };
export const within = (
  column: DataColumn,
  columns: readonly [string, ...string[]],
  comparable?: string
): DataColumn => {
  if (column.type !== 'currency' && column.type !== 'number')
    throw new Error(`${column.name} : seule une colonne numérique porte within.`);
  return { ...column, within: columns, ...(comparable ? { comparable } : {}) };
};
/** Raccourcis des modules : voir `DataTotals`. */
export const noTotal = withTotals('NEVER');
export const perSnapshot = withTotals('PER_SNAPSHOT');
export const averageOnly = withTotals('AVERAGE_ONLY');

/**
 * Devise des montants de la vue. Le générateur ajoute lui-même la colonne
 * `currency` (FCFA normalisé en XOF) : un module ne la déclare jamais comme colonne.
 */
export type DataCurrency =
  /**
   * `latest` : chaque montant de la vue vient de la même dernière ligne (`latestOf`), et la devise est la sienne ;
   * `field` sert quand il n'y a pas de ligne.
   */
  { field: DataFieldPath; latest?: true } | { fixed: 'XOF'; reason: string };

/** Ce qui identifie une photo (un inventaire, un relevé) dans une vue qui en garde plusieurs. */
export interface DataSnapshot {
  /** Colonnes exposées. Une contrainte d'unicité du schéma prouve qu'une photo ne contient pas deux fois la même chose. */
  columns: readonly [string, ...string[]];
  /** Où lire la situation ACTUELLE, qui s'additionne : `vue.colonne`. */
  current?: string;
}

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
  /**
   * Certaines lignes ne comptent pas (en attente, échouées, annulées, brouillons…) : pas de total automatique sur
   * une liste tant que le WHERE de tête ne fixe pas CHACUNE de ces colonnes. Liste vide : jamais de total
   * automatique, quand aucune colonne ne permet de les écarter.
   */
  totalFilters?: readonly string[];
  /** Obligatoire dès qu'une colonne est `PER_SNAPSHOT`, interdit sinon. */
  snapshot?: DataSnapshot;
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
