/**
 * Rédaction et réduction des réponses de la passerelle avant leur retour au
 * modèle. Fonctions pures, sans dépendance.
 *
 * 1. `redactSecrets` : toute clé dont le nom évoque un secret est remplacée par
 *    `[masqué]` à n'importe quelle profondeur. `iban` et `rib` ne sont PAS
 *    masqués : ce sont des données métier que l'utilisateur voit déjà.
 * 2. `reduceForModel` : tableaux, chaînes, objets, profondeur et taille totale
 *    plafonnés, avec indication de troncature.
 * 3. `describeList` : repère la liste principale d'une réponse et son
 *    contexte de pagination (nombres, booléens et noms de clés uniquement).
 */

export const REDACTED = '[masqué]';

/** Nom de clé normalisé (sans `_`, `-`, casse) évoquant un secret. */
const SECRET_KEY =
  /(password|passwd|secret|token|apikey|authorization|hash|credential|privatekey|cookie|activationcode)/;

export function isSecretKey(key: string): boolean {
  return SECRET_KEY.test(key.toLowerCase().replace(/[_\-\s]/g, ''));
}

/** Un JWT ou un en-tête « Bearer … » qui se serait glissé dans une valeur quelconque. */
const SECRET_VALUE = /^(?:Bearer\s+\S+|eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*)$/;

const MAX_REDACTION_DEPTH = 40;

export function redactSecrets(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return SECRET_VALUE.test(value) ? REDACTED : value;
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_REDACTION_DEPTH) return REDACTED; // structure pathologique : on ne la laisse pas passer en clair
  if (Array.isArray(value)) return value.map(item => redactSecrets(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    out[key] = isSecretKey(key) ? REDACTED : redactSecrets(child, depth + 1);
  }
  return out;
}

/** Clés qui portent un chemin de fichier sur le disque du serveur (jamais montré à l'humain ni au modèle). */
const DISK_PATH_KEYS = new Set(['filepath', 'path']);

/** Retire récursivement les clés `file_path`, `filePath` et `path` (chemins disque) d'une réponse. */
export function stripDiskPaths(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (depth > MAX_REDACTION_DEPTH) return REDACTED;
  if (Array.isArray(value)) return value.map(item => stripDiskPaths(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (DISK_PATH_KEYS.has(key.toLowerCase().replace(/[_\-\s]/g, ''))) continue;
    out[key] = stripDiskPaths(child, depth + 1);
  }
  return out;
}

export interface ReduceLimits {
  maxArrayItems: number;
  maxStringChars: number;
  maxObjectKeys: number;
  maxDepth: number;
}

export const DEFAULT_REDUCE_LIMITS: ReduceLimits = {
  maxArrayItems: 50,
  maxStringChars: 500,
  maxObjectKeys: 100,
  maxDepth: 6
};

/** Total visé, en caractères du JSON renvoyé au modèle. */
export const MAX_MODEL_JSON_CHARS = 12000;

/** Paliers de plus en plus stricts, essayés jusqu'à tenir sous le budget. */
const SHRINK_STEPS: ReduceLimits[] = [
  DEFAULT_REDUCE_LIMITS,
  { maxArrayItems: 25, maxStringChars: 300, maxObjectKeys: 60, maxDepth: 6 },
  { maxArrayItems: 10, maxStringChars: 200, maxObjectKeys: 40, maxDepth: 5 },
  { maxArrayItems: 5, maxStringChars: 120, maxObjectKeys: 25, maxDepth: 4 },
  { maxArrayItems: 2, maxStringChars: 80, maxObjectKeys: 15, maxDepth: 3 }
];

/** Ce que la réduction a retiré : des nombres et des noms de clés, jamais de valeurs. */
export interface ReductionReport {
  champsTexteTronques: number;
  objetsCoupesProfondeur: number;
  clesOmises: number;
  elementsImbriquesOmis: number;
  champsConcernes: string[];
  apercuTexte: boolean;
}

interface ReduceState {
  truncated: boolean;
  report: ReductionReport;
  /** Chemin (clés) de la liste principale, si l'appelant l'a désignée. */
  listPath?: readonly string[];
  /** Limites des clés d'agrégats et de pagination, préservées en priorité. */
  protectedLimits?: ReduceLimits;
  /** Éléments de la liste principale réellement transmis. */
  listKept: number;
}

/** Seuls les noms de clés ressemblant à des identifiants sont rapportés (une clé peut être une donnée). */
const REPORTABLE_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const MAX_REPORTED_KEYS = 10;

/** Clés d'agrégats et de pagination (nom normalisé). */
const PRIORITY_KEY =
  /^(pagination|meta|totals?[a-z]*|totaux|summary|synthese|stats|statistics|aggregates|kpis|counts?|page|limit|pagesize|nextcursor|hasmore|hasnext|hasnextpage)$/;

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[_\-\s]/g, '');
}

function newReport(): ReductionReport {
  return {
    champsTexteTronques: 0,
    objetsCoupesProfondeur: 0,
    clesOmises: 0,
    elementsImbriquesOmis: 0,
    champsConcernes: [],
    apercuTexte: false
  };
}

function noteKey(state: ReduceState, key: string | undefined): void {
  const { champsConcernes } = state.report;
  if (!key || !REPORTABLE_KEY.test(key) || champsConcernes.includes(key)) return;
  if (champsConcernes.length < MAX_REPORTED_KEYS) champsConcernes.push(key);
}

/** `path` : chemin de la valeur tant qu'il mène vers la liste principale, sinon `undefined`. */
function reduceNode(
  value: unknown,
  limits: ReduceLimits,
  depth: number,
  state: ReduceState,
  path?: readonly string[],
  key?: string
): unknown {
  if (typeof value === 'string') {
    if (value.length <= limits.maxStringChars) return value;
    state.truncated = true;
    state.report.champsTexteTronques += 1;
    noteKey(state, key);
    return `${value.slice(0, limits.maxStringChars)}… [tronqué, ${value.length} caractères]`;
  }
  if (value === null || typeof value !== 'object') return value;
  const listPath = state.listPath;
  const isMainList = !!listPath && !!path && path.length === listPath.length && Array.isArray(value);
  // La profondeur est comptée à partir de la liste : l'enveloppe ne coupe jamais ses éléments.
  const level = isMainList ? 0 : depth;
  const onListPath = !!listPath && !!path && path.length < listPath.length;
  if (level >= limits.maxDepth && !onListPath) {
    state.truncated = true;
    state.report.objetsCoupesProfondeur += 1;
    noteKey(state, key);
    return Array.isArray(value)
      ? `[liste de ${value.length} éléments, profondeur max atteinte]`
      : '[objet, profondeur max atteinte]';
  }
  if (Array.isArray(value)) {
    const kept = value
      .slice(0, limits.maxArrayItems)
      .map(item => reduceNode(item, limits, level + 1, state, undefined, key));
    if (isMainList) state.listKept = kept.length;
    if (value.length > kept.length) {
      state.truncated = true;
      if (!isMainList) {
        state.report.elementsImbriquesOmis += value.length - kept.length;
        noteKey(state, key);
      }
      kept.push(`… ${value.length - kept.length} éléments omis (sur ${value.length} reçus)`);
    }
    return kept;
  }
  let entries = Object.entries(value as Record<string, unknown>);
  const onPath = (name: string) => onListPath && listPath![path!.length] === name;
  const isPriority = (name: string) =>
    !!state.protectedLimits && !!path && !onPath(name) && PRIORITY_KEY.test(normalizeKey(name));
  if (state.protectedLimits && path) {
    // Agrégats, pagination et chemin de la liste d'abord : `maxObjectKeys` ne les coupe pas.
    const rank = (name: string) => (isPriority(name) ? 0 : onPath(name) ? 1 : 2);
    entries = entries.sort(([a], [b]) => rank(a) - rank(b));
  }
  const out: Record<string, unknown> = {};
  for (const [name, child] of entries.slice(0, limits.maxObjectKeys)) {
    if (isPriority(name)) {
      out[name] = reduceNode(child, state.protectedLimits!, 0, state, undefined, name);
    } else {
      out[name] = reduceNode(child, limits, level + 1, state, onPath(name) ? [...path!, name] : undefined, name);
    }
  }
  if (entries.length > limits.maxObjectKeys) {
    state.truncated = true;
    state.report.clesOmises += entries.length - limits.maxObjectKeys;
    out._clesOmises = entries.length - limits.maxObjectKeys;
  }
  return out;
}

export interface ReducedResult {
  data: unknown;
  truncated: boolean;
  /** Présent si quelque chose a été retiré, ou toujours quand `listPath` est demandé. */
  report?: ReductionReport;
  /** Avec `listPath` : éléments de la liste réellement transmis (0 en aperçu texte). */
  listKept?: number;
}

function hasInformation(report: ReductionReport): boolean {
  return Object.values(report).some(value => (Array.isArray(value) ? value.length > 0 : !!value));
}

export interface ReduceOptions {
  /** Chemin de la liste principale (voir `describeList`) ; active aussi la priorité aux agrégats. */
  listPath?: readonly string[];
}

/** Agrégats et pagination de la racine et des enveloppes menant à la liste, réduits au plus strict. */
function priorityOnly(value: unknown, listPath: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const strict = SHRINK_STEPS[SHRINK_STEPS.length - 1];
  let node: unknown = value;
  for (let depth = 0; depth <= listPath.length; depth += 1) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) break;
    for (const [name, child] of Object.entries(node as Record<string, unknown>)) {
      if (name === listPath[depth] || !PRIORITY_KEY.test(normalizeKey(name))) continue;
      const state: ReduceState = { truncated: false, report: newReport(), listKept: 0 };
      out[[...listPath.slice(0, depth), name].join('.')] = reduceNode(child, strict, 0, state);
    }
    node = (node as Record<string, unknown>)[listPath[depth]];
  }
  return out;
}

/** Réduit `value` sous `maxChars` ; en dernier recours, un aperçu texte tronqué. */
export function reduceForModel(
  value: unknown,
  maxChars: number = MAX_MODEL_JSON_CHARS,
  options: ReduceOptions = {}
): ReducedResult {
  const { listPath } = options;
  // Avec priorité : la liste cède d'abord, les agrégats ne sont resserrés qu'en dernier.
  const attempts = SHRINK_STEPS.map(limits => ({
    limits,
    protectedLimits: listPath ? DEFAULT_REDUCE_LIMITS : undefined
  }));
  if (listPath) {
    attempts.push(...SHRINK_STEPS.map(limits => ({ limits, protectedLimits: limits })));
  }
  for (const { limits, protectedLimits } of attempts) {
    const state: ReduceState = { truncated: false, report: newReport(), listPath, protectedLimits, listKept: 0 };
    const data = reduceNode(value, limits, 0, state, listPath ? [] : undefined);
    const size = JSON.stringify(data)?.length ?? 0;
    if (size <= maxChars) {
      // Un palier plus strict que le premier est lui-même une troncature.
      const truncated = state.truncated || limits !== SHRINK_STEPS[0];
      return {
        data,
        truncated,
        ...(listPath || hasInformation(state.report) ? { report: state.report } : {}),
        ...(listPath ? { listKept: state.listKept } : {})
      };
    }
  }
  const text = JSON.stringify(value) ?? '';
  const priority = listPath ? priorityOnly(value, listPath) : {};
  const keepPriority = Object.keys(priority).length > 0 && JSON.stringify(priority).length <= maxChars / 2;
  const build = (length: number) => ({
    ...(keepPriority ? { agregats: priority } : {}),
    aperçu: text.slice(0, length),
    totalCaractères: text.length
  });
  let length = Math.max(maxChars - 200, 200);
  let data = build(length);
  // L'échappement JSON gonfle le texte : on resserre jusqu'à tenir réellement.
  while (length > 0 && JSON.stringify(data).length > maxChars) {
    length = Math.floor(length * 0.8);
    data = build(length);
  }
  return {
    data,
    truncated: true,
    report: { ...newReport(), apercuTexte: true },
    ...(listPath ? { listKept: 0 } : {})
  };
}

// --- contexte d'une liste --------------------------------------------------------

export interface ListDescription {
  /** Chemin de la liste dans la réponse ; vide pour un tableau nu. */
  path: string[];
  elementsRecus: number;
  /** `null` : inconnu. Jamais la taille d'une page présentée comme un total. */
  total: number | null;
  origineTotal: 'serveur' | 'elements_recus' | 'inconnu';
  /** La réponse reçue contient-elle toute la liste ? `null` : on ne sait pas. */
  listeComplete: boolean | null;
  autresPages: boolean | null;
  curseurSuivant: boolean;
  page?: number;
  limite?: number;
  pagesTotales?: number;
}

type Obj = Record<string, unknown>;

const LIST_KEYS = ['data', 'items', 'rows', 'results', 'records'];
/** Clés qui peuvent accompagner un `total` de premier niveau sans que celui-ci soit un montant. */
const ENVELOPE_KEYS =
  /^(success|data|items|rows|results|records|total|totalcount|totalitems|totals|totaux|summary|meta|pagination)$/;
const PAGING_KEYS = ['page', 'limit', 'pageSize', 'totalPages', 'nextCursor', 'hasMore'];
/** Paramètres de requête d'une route qui peut ne rendre qu'une partie de sa liste. */
export const PAGING_PARAMS: ReadonlySet<string> = new Set([
  'page',
  'limit',
  'pageSize',
  'take',
  'offset',
  'skip',
  'cursor'
]);

function isObj(value: unknown): value is Obj {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function hasPaging(node: Obj): boolean {
  return isObj(node.pagination) || PAGING_KEYS.some(key => key in node);
}

function findList(root: unknown): { path: string[]; list: unknown[]; scopes: Obj[] } | null {
  if (Array.isArray(root)) return { path: [], list: root, scopes: [] };
  if (!isObj(root)) return null;
  const candidates: { path: string[]; node: Obj; scopes: Obj[] }[] = [];
  if (isObj(root.data)) candidates.push({ path: ['data'], node: root.data, scopes: [root.data, root] });
  candidates.push({ path: [], node: root, scopes: [root] });
  for (const { path, node, scopes } of candidates) {
    const paged = scopes.some(hasPaging);
    // Une fiche (avec `id`, sans pagination) n'est pas une liste, même si elle a des lignes.
    if (!paged && 'id' in node) continue;
    let key = LIST_KEYS.find(name => Array.isArray(node[name]));
    if (!key && (paged || count(node.total) !== undefined)) {
      const arrays = Object.keys(node).filter(name => Array.isArray(node[name]));
      if (arrays.length === 1) key = arrays[0];
    }
    if (key && REPORTABLE_KEY.test(key)) return { path: [...path, key], list: node[key] as unknown[], scopes };
  }
  return null;
}

/**
 * Contexte de la liste principale d'une réponse, ou `null` si ce n'en est pas une.
 * À appeler sur la réponse DÉJÀ rédigée. `query` : paramètres réellement envoyés.
 * `mayPaginate` : la route accepte un paramètre de pagination ; une réponse muette
 * (ni total ni pagination) peut alors n'être que la première page par défaut.
 * `plafondsAtteints` : chemins (séparés par des points) des listes arrivées au
 * plafond serveur (voir `list-caps`) : sans total serveur, rien n'est complet.
 */
export function describeList(
  value: unknown,
  query: Obj = {},
  mayPaginate = false,
  plafondsAtteints: ReadonlySet<string> = new Set()
): ListDescription | null {
  const found = findList(value);
  if (!found) return null;
  const { path, list, scopes } = found;
  const received = list.length;

  // `pagination` et `meta` font foi ; les clés voisines de la liste ensuite.
  const blocks = scopes.flatMap(scope => [scope.pagination, scope.meta]).filter(isObj);
  const sources = [...blocks, ...scopes];
  const first = (...names: string[]): number | undefined => {
    for (const source of sources) {
      for (const name of names) {
        const n = count(source[name]);
        if (n !== undefined) return n;
      }
    }
    return undefined;
  };
  const page = first('page');
  const limit = first('limit', 'pageSize');
  const totalPages = first('totalPages');

  let serverTotal: number | undefined;
  for (const source of sources) {
    const isBlock = blocks.includes(source);
    // Hors bloc de pagination, `total` peut être un montant : on exige un indice de liste.
    const trusted =
      isBlock || hasPaging(source) || Object.keys(source).every(key => ENVELOPE_KEYS.test(normalizeKey(key)));
    if (!trusted) continue;
    const n = count(source.total) ?? count(source.totalCount) ?? count(source.totalItems);
    if (n !== undefined && n >= (page === undefined || page <= 1 ? received : 0)) {
      serverTotal = n;
      break;
    }
  }

  const curseurSuivant = sources.some(s => typeof s.nextCursor === 'string' && s.nextCursor !== '');
  const saysMore = sources.some(s => s.hasMore === true || s.hasNext === true || s.hasNextPage === true);
  const saysEnd = sources.some(
    s => s.nextCursor === null || s.hasMore === false || s.hasNext === false || s.hasNextPage === false
  );
  const skipped =
    (page !== undefined && page > 1) ||
    Number(query.page ?? 1) > 1 ||
    Number(query.offset ?? 0) > 0 ||
    Number(query.skip ?? 0) > 0 ||
    query.cursor !== undefined;
  const askedLimit = Number(query.limit ?? query.pageSize ?? query.take);
  const cap = limit || (Number.isFinite(askedLimit) && askedLimit > 0 ? askedLimit : undefined);
  const pageFull = !!cap && received >= cap;
  const silent = mayPaginate && page === undefined && limit === undefined;

  let autresPages: boolean | null;
  if (curseurSuivant || saysMore) autresPages = true;
  else if (totalPages !== undefined) autresPages = (page ?? Number(query.page ?? 1)) < totalPages;
  else if (serverTotal !== undefined) {
    if (page && cap) autresPages = page * cap < serverTotal;
    else autresPages = received >= serverTotal ? false : skipped ? null : true;
  } else if (saysEnd) autresPages = false;
  else autresPages = pageFull || skipped || silent ? null : false;

  let listeComplete: boolean | null;
  if (serverTotal !== undefined) listeComplete = received >= serverTotal;
  else if (curseurSuivant || saysMore || skipped) listeComplete = false;
  else if (saysEnd) listeComplete = true;
  else listeComplete = pageFull || totalPages !== undefined || silent ? null : true;

  if (serverTotal === undefined && plafondsAtteints.has(path.join('.'))) {
    listeComplete = false;
    if (autresPages === false) autresPages = null;
  }

  const total = serverTotal ?? (listeComplete ? received : null);
  return {
    path,
    elementsRecus: received,
    total,
    origineTotal: serverTotal !== undefined ? 'serveur' : total !== null ? 'elements_recus' : 'inconnu',
    listeComplete,
    autresPages,
    curseurSuivant,
    ...(page !== undefined ? { page } : {}),
    ...(limit !== undefined ? { limite: limit } : {}),
    ...(totalPages !== undefined ? { pagesTotales: totalPages } : {})
  };
}
