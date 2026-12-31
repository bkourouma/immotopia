import rawCatalog from './catalog.generated.json';
import type { CatalogEntry } from './catalog-builder';
import { isDestructive } from './path-rules';
import { SYNONYM_GROUPS } from './synonyms';

/**
 * Accès en lecture au catalogue généré (`npm run ai:catalog`). Index seulement :
 * il n'accorde aucun droit, la chaîne de middlewares réelle tranche à l'appel.
 */

interface CatalogFile {
  version: number;
  entries: CatalogEntry[];
}

const ENTRIES: readonly CatalogEntry[] = (rawCatalog as CatalogFile).entries;
const BY_ID: ReadonlyMap<string, CatalogEntry> = new Map(ENTRIES.map(entry => [entry.id, entry]));

/**
 * Lectures (GET) qui ne sont pas de simples lectures : l'assistant ne les propose
 * ni ne les appelle. Elles restent dans le catalogue généré (l'application s'en
 * sert) et les écritures voisines ne changent pas.
 */
export const EXCLUDED_READS: ReadonlyMap<string, string> = new Map([
  [
    'GET /api/tenants/:tenantId/subscription/checkouts/:codePaiement',
    'interroge le prestataire de paiement et peut changer le statut du règlement (rapprochement)'
  ],
  [
    'GET /api/tenants/:tenantId/syndics/:syndicId/assemblees/:meetingId/visio',
    'agit sur la salle vidéo : rapproche les participants avec le serveur de visio'
  ]
]);

/** Plafond de résultats de `list_capabilities`. */
export const MAX_CAPABILITY_RESULTS = 20;

/** Lecture (`call_read`). */
export const READABLE_METHODS: ReadonlySet<string> = new Set(['GET']);
/** Écritures (`plan_write`, puis confirmation humaine). Jamais DELETE : le catalogue n'en contient pas. */
export const WRITABLE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH']);

/** Entrée du catalogue pour une écriture (POST/PUT/PATCH) autorisée : ni sensible-interdite, ni destructive. */
export function findWritableEntry(id: string): CatalogEntry | undefined {
  const entry = BY_ID.get(id);
  if (!entry || !WRITABLE_METHODS.has(entry.method) || entry.sensitive) return undefined;
  if (isDestructive(entry.method, entry.path) || entry.id !== `${entry.method} ${entry.path}`) return undefined;
  // Fail closed : une écriture dont le catalogue ne connaît aucune permission n'est ni listée ni planifiée.
  if (!entry.permissions && !entry.anyOfPermissions) return undefined;
  return entry;
}

export function getCatalogEntries(): readonly CatalogEntry[] {
  return ENTRIES;
}

export function findCatalogEntry(id: string): CatalogEntry | undefined {
  return EXCLUDED_READS.has(id) ? undefined : BY_ID.get(id);
}

/** L'utilisateur détient-il les permissions que le catalogue connaît pour cette route ? (sans info : oui, l'appel réel tranche) */
export function isPermittedByCatalog(entry: CatalogEntry, permissions: ReadonlySet<string>): boolean {
  if (entry.permissions && !entry.permissions.every(key => permissions.has(key))) return false;
  if (entry.anyOfPermissions && !entry.anyOfPermissions.every(group => group.some(key => permissions.has(key)))) {
    return false;
  }
  return true;
}

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/œ/g, 'oe');

/** Mots vides français et anglais (formes pliées) : ils ne disent rien de la route cherchée. */
const STOP_WORDS: ReadonlySet<string> = new Set(
  (
    'le la les l un une des du de d et ou a au aux en dans sur sous pour par avec sans chez entre vers ' +
    'quel quelle quels quelles combien qui que quoi dont comment pourquoi quand est sont ete etre ont avoir ai avons avez ' +
    'ce cet cette ces c se sa son ses ci il ils elle elles on y je j me m moi mon ma mes nous notre nos vous votre vos ' +
    'leur leurs tu te ne n pas plus qu s si tout toute tous toutes chaque encore depuis reste restent ' +
    'mois semaine annee jour aujourdhui cours dernier derniere derniers dernieres prochain prochaine trois liste lister listes montre montrer donne donner ' +
    'affiche afficher voir veux voudrais peux peut fait faire faut moment actuel actuelle actuellement agence ' +
    'the of an and or in on for to from with is are was be have has do does what which who how when where many much ' +
    'month week year today last next still left show list give get see me my our your their this that these those all any please current currently agency'
  ).split(' ')
);

const IRREGULAR_PLURALS: ReadonlyMap<string, string> = new Map([
  ['baux', 'bail'],
  ['travaux', 'travail'],
  ['taux', 'taux']
]);

/** Pluriels simples seulement (s, x, aux -> al, ies -> y), appliqués pareil à la question et au catalogue. */
function singular(word: string): string {
  const irregular = IRREGULAR_PLURALS.get(word);
  if (irregular) return irregular;
  if (word.length <= 3) return word;
  if (word.endsWith('eaux')) return word.slice(0, -1);
  if (word.endsWith('aux')) return `${word.slice(0, -3)}al`;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  return /[sx]$/.test(word) && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

/** Mots utiles d'un texte : pliés, sans mots vides, au singulier. */
function tokenize(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter(word => word.length > 1 && !STOP_WORDS.has(word))
    .map(singular)
    .filter(word => !STOP_WORDS.has(word));
}

const SYNONYMS: ReadonlyArray<ReadonlyArray<readonly string[]>> = SYNONYM_GROUPS.map(group =>
  group.map(tokenize).filter(term => term.length > 0)
);

const EXACT_WEIGHT = 1;
const SYNONYM_WEIGHT = 0.6;
const PREFIX_WEIGHT = 0.5;
const PREFIX_MIN_CHARS = 5;
/**
 * Poids des champs : première phrase du résumé (surtout son début) > module > chemin et réserves.
 * La première phrase dit ce que la route rend ; la suite porte des réserves d'exactitude
 * (statuts compris, pagination, ce que le total ne compte pas) qui ne doivent guère la classer.
 */
const FIELD_WEIGHTS = { head: 4, summary: 3, rest: 1, module: 2, path: 1 } as const;
/** Fin de phrase ou de proposition (`.` ou `;` suivi d'un blanc) : un point dans `export.csv` n'en est pas une. */
const FIRST_SENTENCE_END = /[.;](?=\s|$)/;
/** Mots de tête du résumé : ils nomment l'objet rendu. */
const HEAD_WORDS = 5;
/** Le dernier segment fixe du chemin nomme la ressource listée. */
const RESOURCE_BONUS = 2;
/** Une route qui exige des identifiants répond moins souvent à une question générale. */
const PATH_PARAM_PENALTY = 0.25;
/** Une longue première phrase contient plus de mots par hasard ; les réserves ne sont pas pénalisées. */
const LENGTH_PENALTY = 0.02;
type Field = keyof typeof FIELD_WEIGHTS;

interface EntryIndex {
  fields: Record<Field, ReadonlySet<string>>;
  resource: ReadonlySet<string>;
  /** Diviseur de pertinence : identifiants à fournir et longueur du résumé. */
  damping: number;
}

const INDEX = new Map<string, EntryIndex>();

function indexOf(entry: CatalogEntry): EntryIndex {
  let index = INDEX.get(entry.id);
  if (!index) {
    const path = entry.path.replace('/api/tenants/:tenantId', '');
    const segments = path.split('/').filter(segment => segment && !segment.startsWith(':'));
    // Les `{paramètres}` du résumé ne sont que des noms techniques : ils ne comptent pas.
    const [lead = '', ...reserves] = entry.summary.replace(/\{[^}]*\}/g, ' ').split(FIRST_SENTENCE_END);
    const summary = tokenize(lead);
    const rest = tokenize(reserves.join(' '));
    index = {
      fields: {
        head: new Set(summary.slice(0, HEAD_WORDS)),
        summary: new Set(summary),
        rest: new Set(rest),
        module: new Set(tokenize(entry.module)),
        path: new Set(tokenize(path.replace(/:[A-Za-z0-9_]+/g, ' ')))
      },
      resource: new Set(tokenize(segments[segments.length - 1] ?? '')),
      damping: (1 + PATH_PARAM_PENALTY * entry.pathParams.length) * (1 + LENGTH_PENALTY * summary.length)
    };
    INDEX.set(entry.id, index);
  }
  return index;
}

let documentFrequency: Map<string, number> | null = null;

/** Rareté d'un mot dans le catalogue (un mot rare départage mieux qu'un mot partout présent). */
function rarity(word: string): number {
  if (!documentFrequency) {
    documentFrequency = new Map();
    for (const entry of ENTRIES) {
      const { summary, rest, module, path } = indexOf(entry).fields;
      for (const token of new Set([...summary, ...rest, ...module, ...path])) {
        documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
      }
    }
  }
  return Math.log(1 + ENTRIES.length / (1 + (documentFrequency.get(word) ?? 0)));
}

/** 1 pour le mot exact, moins pour un mot de même racine, 0 sinon. */
function tokenMatch(word: string, tokens: ReadonlySet<string>): number {
  if (tokens.has(word)) return EXACT_WEIGHT;
  if (word.length < PREFIX_MIN_CHARS) return 0;
  for (const token of tokens) {
    if (token.length >= PREFIX_MIN_CHARS && (token.startsWith(word) || word.startsWith(token))) return PREFIX_WEIGHT;
  }
  return 0;
}

interface Alternative {
  words: readonly string[];
  weight: number;
}

/** Chaque mot de la question avec ce qui peut le satisfaire : lui-même, puis ses synonymes. */
function alternativesOf(words: readonly string[]): Alternative[][] {
  const asked = new Set(words);
  return [...asked].map(word => {
    const alternatives: Alternative[] = [{ words: [word], weight: EXACT_WEIGHT }];
    for (const group of SYNONYMS) {
      if (!group.some(term => term.includes(word) && term.every(part => asked.has(part)))) continue;
      for (const term of group) alternatives.push({ words: term, weight: SYNONYM_WEIGHT });
    }
    return alternatives;
  });
}

function scoreAlternative({ words, weight }: Alternative, index: EntryIndex): number {
  let total = 0;
  for (const word of words) {
    let best = 0;
    for (const field of Object.keys(FIELD_WEIGHTS) as Field[]) {
      best = Math.max(best, FIELD_WEIGHTS[field] * tokenMatch(word, index.fields[field]));
    }
    if (best === 0) return 0;
    total += (best + RESOURCE_BONUS * tokenMatch(word, index.resource)) * rarity(word);
  }
  // Un terme de plusieurs mots ne pèse pas plus qu'un mot.
  return (weight * total) / words.length;
}

/** `read` : consultations (GET). `write` : écritures proposables par `plan_write` (POST/PUT/PATCH, jamais DELETE). */
export type CapabilityKind = 'read' | 'write';

/** Routes que `kind` autorise dans la recherche : jamais celles à secret (`sensitive`) ; en écriture, exactement celles de `findWritableEntry` (les écritures à risque — envoi, paiement — restent listables : `plan_write` exige alors le mot de confirmation). */
function isListable(entry: CatalogEntry, kind: CapabilityKind): boolean {
  if (kind === 'write') return findWritableEntry(entry.id) !== undefined;
  return READABLE_METHODS.has(entry.method) && !entry.sensitive && !EXCLUDED_READS.has(entry.id);
}

export interface CapabilityQuery {
  query?: string;
  kind?: CapabilityKind;
  module?: string;
  permissions: ReadonlySet<string>;
}

export interface CapabilitySearchResult {
  total: number;
  entries: CatalogEntry[];
}

/**
 * Recherche tolérante dans les routes consultables (GET, défaut) ou proposables en écriture
 * (`kind: 'write'`) : jamais les routes sensibles ni les suppressions. Un seul mot trouvé suffit ;
 * classement par nombre de mots de la question trouvés, puis pertinence, chemin le plus court, id.
 * Sans `query`, liste tout le module ; une requête faite de mots vides seuls suit la même règle
 * si un module est donné, et ne rend rien sinon.
 */
export function searchCapabilities({
  query,
  module,
  permissions,
  kind = 'read'
}: CapabilityQuery): CapabilitySearchResult {
  const words = tokenize(query ?? '');
  const wantedModule = module ? fold(module).trim() : null;
  if (query?.trim() && words.length === 0 && !wantedModule) return { total: 0, entries: [] };
  const alternatives = alternativesOf(words);

  const scored: Array<{ entry: CatalogEntry; found: number; score: number }> = [];
  for (const entry of ENTRIES) {
    if (!isListable(entry, kind)) continue;
    if (wantedModule && fold(entry.module) !== wantedModule) continue;
    if (!isPermittedByCatalog(entry, permissions)) continue;
    let found = 0;
    let score = 0;
    const index = indexOf(entry);
    for (const choices of alternatives) {
      const best = Math.max(...choices.map(choice => scoreAlternative(choice, index)));
      if (best > 0) found += 1;
      score += best / index.damping;
    }
    if (words.length > 0 && found === 0) continue;
    scored.push({ entry, found, score });
  }
  scored.sort(
    (a, b) =>
      b.found - a.found ||
      b.score - a.score ||
      a.entry.path.length - b.entry.path.length ||
      (a.entry.id < b.entry.id ? -1 : 1)
  );
  return {
    total: scored.length,
    entries: scored.slice(0, MAX_CAPABILITY_RESULTS).map(item => item.entry)
  };
}

/** Modules consultables (ou, avec `kind: 'write'`, modifiables) et leur nombre de routes, pour guider une recherche sans mot-clé. */
export function listReadableModules(
  permissions: ReadonlySet<string>,
  kind: CapabilityKind = 'read'
): Array<{ module: string; routes: number }> {
  const counts = new Map<string, number>();
  for (const entry of ENTRIES) {
    if (!isListable(entry, kind) || !isPermittedByCatalog(entry, permissions)) continue;
    counts.set(entry.module, (counts.get(entry.module) ?? 0) + 1);
  }
  return [...counts.entries()].map(([module, routes]) => ({ module, routes })).sort((a, b) => b.routes - a.routes);
}
