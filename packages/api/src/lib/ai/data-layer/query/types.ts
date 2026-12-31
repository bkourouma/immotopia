import type { Prisma } from '@prisma/client';
import type { DataAccess, DataRegistry } from '../registry';
import type { DataColumnType, DataEntity } from '../types';

/**
 * Contrat du compilateur de requêtes de la couche de données. `index.ts` (même
 * dossier) exporte :
 *
 *   compileDataQuery(source: string, options: CompileOptions): CompiledDataQuery
 *
 * Fonction pure : aucune base, aucun réseau. Le texte du modèle n'est jamais
 * transmis : la requête est reconstruite à partir de l'arbre, valeurs liées.
 * Elle vérifie `canReadEntity` pour CHAQUE vue citée et lève `BadRequestError`
 * (message traduit, utile au modèle pour se corriger) pour tout refus. Une vue
 * interdite et une vue inexistante donnent le même message.
 */

export const QUERY_MAX_CHARS = 8_000;
export const QUERY_MAX_ROWS = 1_000;
/** Colonnes affichées au plus, devise ajoutée comprise. */
export const QUERY_MAX_COLUMNS = 20;
/** Caractères affichés d'un texte ; la requête en rend un de plus quand il est coupé. */
export const QUERY_MAX_TEXT = 200;
/** Octets de texte d'un résultat entier : au-delà, les dernières lignes ne sont pas envoyées. */
export const QUERY_MAX_BYTES = 2_000_000;
/** Vrai sur la seule ligne qui dépasse `QUERY_MAX_BYTES` : toujours la dernière, à retirer du résultat. */
export const QUERY_CUT_KEY = '__cut';
/** Devises distinctes que rendent les totaux ; `summarySql` en rend une de plus s'il en reste. */
export const QUERY_MAX_CURRENCIES = 20;

export interface CompileOptions {
  access: DataAccess;
  /** Par défaut : `dataRegistry`. */
  registry?: DataRegistry;
}

export interface CompiledColumn {
  /** Alias SQL, clé de la ligne. Format : /^[a-z][a-z0-9_]{0,39}$/. */
  key: string;
  /** Libellé français NON traduit (l'outil appelle `t()`), ou alias choisi par le modèle rendu lisible. */
  label: string;
  type: DataColumnType;
  /** Valeur issue d'un `date_trunc` au mois ou à l'année : s'affiche en clair, se trie sur la date. */
  period?: 'month' | 'year';
  /** Colonne d'énumération restituée telle quelle : libellés français non traduits des codes. */
  values?: readonly { code: string; label: string }[];
  /**
   * Nombre ou montant qui ne s'additionne pas d'une ligne du résultat à l'autre : `AVERAGE_ONLY` (moyenne permise) ou
   * `NEVER` (ni somme ni moyenne). Absent : les deux sont justes.
   */
  totals?: 'AVERAGE_ONLY' | 'NEVER';
  /** Avec `NEVER` : la colonne se totalise tant que ces colonnes du résultat ne varient pas. */
  within?: string[];
  /** Montant : clé de la colonne qui porte sa devise. */
  currencyKey?: string;
  /** Montant dont un filtre fixe la devise : son code, même si aucune colonne ne la montre. */
  currencyCode?: string;
}

/**
 * Lien de fiche. Les valeurs nécessaires sont lues par `sql` sous des clés
 * cachées (préfixe `__`, absentes de `columns`). Absent si la requête agrège,
 * groupe ou déduplique.
 */
export interface CompiledRecordLink {
  /** Colonne visible qui porte le lien. */
  columnKey: string;
  /** Chemin sous `/tenant/<agence>`, avec des emplacements `{nom}`. */
  recordPath: string;
  /** emplacement -> clé cachée de la ligne SQL. */
  params: Readonly<Record<string, string>>;
}

export interface CompiledDataQuery {
  /**
   * Requête bornée à `rowLimit + 1` lignes, pour détecter la troncature. Textes
   * et volume bornés aussi : voir `QUERY_MAX_TEXT` et `QUERY_CUT_KEY`.
   */
  sql: Prisma.Sql;
  /** `SELECT ... AS "total"` : nombre exact de lignes du résultat, sans LIMIT ni OFFSET. */
  countSql: Prisma.Sql;
  /**
   * Totaux de TOUT le résultat (sans LIMIT) d'une liste non agrégée qui porte
   * des montants ou des nombres additionnables sans risque de double compte :
   * une ligne par devise, colonne `currency` et une colonne par clé de
   * `summaryColumns`. Absent sinon.
   */
  summarySql?: Prisma.Sql;
  summaryColumns: readonly { key: string; label: string; type: 'currency' | 'number' }[];
  /**
   * `SELECT ... AS "cut"`, présent quand la requête cherche un texte : vrai si une ligne lue porte un texte plus long
   * que ce que `LIKE` en lit. « Lue » : retenue par les conditions sans recherche du même SELECT, dans les vues qui
   * ne montrent à l'utilisateur que ses lignes.
   */
  longTextSql?: Prisma.Sql;
  columns: readonly CompiledColumn[];
  links: readonly CompiledRecordLink[];
  rowLimit: number;
  /** Toutes les vues citées, sous-requêtes comprises, sans doublon ; la principale en premier. */
  views: readonly DataEntity[];
  /** Phrases françaises déjà traduites : devise ajoutée, limite appliquée, etc. */
  notices: readonly string[];
}
