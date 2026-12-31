import { z } from 'zod';
import { currentAssistantLanguage, t } from '../../../i18n';
import { ForbiddenError } from '../../../middleware/error-middleware';
import type { CopilotToolDefinition } from '../contracts';
import { viewColumnNames } from '../data-layer/generate-views';
import { dataRegistry, readableEntities, type DataRegistry } from '../data-layer/registry';
import type { DataEntity } from '../data-layer/types';

/**
 * `describe_data` : ce que `query_data` peut lire. Ne cite jamais une vue que
 * l'utilisateur ne peut pas lire : ni dans la liste, ni dans une relation, ni
 * dans un message (une vue interdite se comporte comme une vue inconnue).
 *
 * Le résultat ne passe pas par `outcome()` : son plafond (8 Ko) ne sait réduire
 * que `items` et remplacerait le catalogue entier par `{ truncated: true }`. La
 * taille est donc bornée ici, à `DESCRIBE_DATA_MAX_BYTES`.
 */

const inputSchema = z.object({ names: z.array(z.string().trim().min(1).max(60)).max(10).optional() }).strict();

/** Permissions citées par au moins une vue : sans aucune, les outils de données ne sont pas proposés. */
export const DATA_PERMISSIONS: readonly string[] = [
  ...new Set(dataRegistry.entities.flatMap(entity => entity.permissions))
];

/** Assez pour citer plusieurs centaines de vues par leur nom et leur libellé. */
export const DESCRIBE_DATA_MAX_BYTES = 16 * 1024;
const BUDGET = DESCRIBE_DATA_MAX_BYTES - 512;
const MAX_MATCHES_PER_TERM = 8;

const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value), 'utf8');
const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase();

function byModule(entities: readonly DataEntity[], registry: DataRegistry) {
  const readable = new Set(entities);
  return registry.modules
    .map(module => ({ module: module.key, entities: module.entities.filter(entity => readable.has(entity)) }))
    .filter(group => group.entities.length > 0);
}

type Describe = (entity: DataEntity) => string;

/**
 * Description traduite, sans les phrases qui citent une vue illisible. Seuls les
 * noms à « _ » comptent : « clients » ou « properties » sont des mots courants.
 */
export function describer(entities: readonly DataEntity[], registry: DataRegistry): Describe {
  const readable = new Set(entities.map(entity => entity.name));
  const hidden = registry.entities.map(e => e.name).filter(name => name.includes('_') && !readable.has(name));
  if (!hidden.length) return entity => t(entity.description);
  const cited = new RegExp(`\\b(${hidden.join('|')})\\b`);
  return entity =>
    t(entity.description)
      .split(/(?<=[.!?؟。])\s+/)
      .filter(sentence => !cited.test(sentence))
      .join(' ');
}

/** Catalogue complet, puis de plus en plus compact tant qu'il dépasse le plafond. */
function overview(
  entities: readonly DataEntity[],
  registry: DataRegistry,
  describe: Describe
): Record<string, unknown> {
  const groups = byModule(entities, registry);
  const total = entities.length;
  const full = {
    total,
    modules: groups.map(group => ({
      module: group.module,
      views: group.entities.map(e => ({ name: e.name, label: t(e.label), description: describe(e) }))
    }))
  };
  if (size(full) <= BUDGET) return full;
  const labels = {
    total,
    omitted: 'Descriptions omises : appelle describe_data avec les noms des vues voulues.',
    modules: groups.map(group => ({
      module: group.module,
      views: group.entities.map(e => `${e.name}: ${t(e.label)}`)
    }))
  };
  if (size(labels) <= BUDGET) return labels;
  // Dernier recours : les noms seuls. Aucun n'est jamais retiré, sans quoi la vue serait introuvable.
  return {
    total,
    omitted: 'Libellés et descriptions omis : cherche par mots-clés avec describe_data.',
    modules: groups.map(group => ({ module: group.module, views: group.entities.map(e => e.name).join(', ') }))
  };
}

/** Ce que `query_data` accepte sur une colonne qui porte `totals`, en quelques mots. */
function totalsMark(entity: DataEntity, column: DataEntity['columns'][number] | undefined): string {
  const totals = column && 'totals' in column ? column.totals : undefined;
  const within = column && 'within' in column ? column.within : undefined;
  const columns = [...(totals === 'PER_SNAPSHOT' ? (entity.snapshot?.columns ?? []) : []), ...(within ?? [])].join(
    ' + '
  );
  if (within && totals !== 'NEVER' && totals !== 'AVERAGE_ONLY')
    return ` [${t('additionner par {{columns}} seulement', { columns })}]`;
  if (!totals) return '';
  if (totals === 'AVERAGE_ONLY') return ` [${t('ne pas additionner, moyenne permise')}]`;
  if (totals === 'PER_SNAPSHOT' && columns) return ` [${t('additionner par {{columns}} seulement', { columns })}]`;
  return ` [${t('ne pas additionner ni moyenner')}]`;
}

/** Comment fixer la photo d'une vue qui en garde plusieurs, et où lire la situation actuelle si elle est lisible. */
function snapshotRule({ snapshot }: DataEntity, readableNames: ReadonlySet<string>): string | undefined {
  if (!snapshot) return undefined;
  const { columns, current } = snapshot;
  const rule = t(
    '« additionner par {{columns}} » : SUM et AVG exigent {{filter}} dans WHERE, ou {{group}} dans GROUP BY.',
    {
      columns: columns.join(' + '),
      filter: columns.map(name => `${name} = …`).join(' AND '),
      group: columns.join(', ')
    }
  );
  return current && readableNames.has(current.split('.')[0])
    ? `${rule} ${t('Pour la situation actuelle, utiliser {{current}}.', { current })}`
    : rule;
}

/** `level` 0 : tout ; 1 : sans libellés de colonnes ni d'énumérations ; 2 : noms et types seuls. */
/** Comment fixer les colonnes d'un `within`, une règle par groupe de colonnes. */
function withinRules(entity: DataEntity, readableNames: ReadonlySet<string>): string[] {
  const rules = entity.columns.flatMap(column => {
    if (!('within' in column) || !column.within) return [];
    const words = {
      columns: column.within.join(' + '),
      filter: column.within.map(name => `${name} = …`).join(' AND '),
      group: column.within.join(', ')
    };
    const rule = t(
      '« additionner par {{columns}} » : SUM et AVG exigent {{filter}} dans WHERE, ou {{group}} dans GROUP BY.',
      words
    );
    const { comparable } = column;
    const isReadable = comparable && (!comparable.includes('.') || readableNames.has(comparable.split('.')[0]));
    return isReadable
      ? [`${rule} ${t('Un total déjà comparable existe : {{current}}.', { current: comparable })}`]
      : [rule];
  });
  return [...new Set(rules)];
}

function describeEntity(entity: DataEntity, readableNames: ReadonlySet<string>, describe: Describe, level: 0 | 1 | 2) {
  const columns = new Map(entity.columns.map(column => [column.name, column]));
  const listed = viewColumnNames(entity).map(name => {
    const column = columns.get(name);
    const type = column?.type ?? 'string';
    const warning = totalsMark(entity, column);
    if (level > 0) return `${name}:${type}${warning}`;
    return `${name} (${type}) ${column ? t(column.label) : t('Devise')}${warning}`;
  });
  const enums = Object.fromEntries(
    entity.columns.flatMap(column =>
      column.type === 'enum' && level < 2
        ? [[column.name, column.values.map(v => (level ? v.code : `${v.code} = ${t(v.label)}`)).join('; ')]]
        : []
    )
  );
  const relations = (entity.relations ?? [])
    .filter(relation => readableNames.has(relation.view))
    .map(r => `${r.name} -> ${r.view} (${r.localColumn} = ${r.remoteColumn}, ${r.cardinality})`);
  const totals = [snapshotRule(entity, readableNames), ...withinRules(entity, readableNames)].filter(Boolean).join(' ');
  return {
    name: entity.name,
    label: t(entity.label),
    ...(level < 2 ? { description: describe(entity) } : {}),
    columns: listed.join(level ? ', ' : ' | '),
    ...(totals ? { totals } : {}),
    ...(Object.keys(enums).length ? { enums } : {}),
    ...(relations.length ? { relations } : {})
  };
}

/** Mots sans valeur de recherche. */
const STOP_WORDS = new Set('a au aux d de des du en et l la le les ou par pour sur un une the of'.split(' '));

/** Façons courantes de dire ce que les vues nomment autrement. */
const SYNONYMS: readonly (readonly [RegExp, string])[] = [
  [/\bloyers? impayes?\b/, 'echeances loyer reste du'],
  [/\bimpayes?\b/, 'reste du'],
  [/\bappels? de fonds\b/, 'appels de charges']
];

/** Singulier approximatif : « appels » et « appel » se rejoignent, « journaux » et « journal » aussi. */
const stem = (word: string) => {
  if (word.length > 4 && word.endsWith('aux')) return word.slice(0, -2);
  return word.length > 3 && /[sx]$/.test(word) ? word.slice(0, -1) : word;
};

const wordsOf = (value: string) =>
  fold(value)
    .split(/[^a-z0-9]+/)
    .filter(word => word && !STOP_WORDS.has(word))
    .map(stem);

/** Un mot court se compare en entier : « lot » ne désigne pas « lotissement ». */
const hasWord = (words: readonly string[], wanted: string) =>
  words.some(word => (wanted.length > 3 ? word.startsWith(wanted) : word === wanted));

interface Match {
  /** Part des mots de la recherche retrouvés, de 0 (aucun) à 1. */
  cover: number;
  score: number;
}

interface EntityWords {
  label: readonly string[];
  names: readonly string[];
  description: readonly string[];
  columns: readonly string[];
}

/** Le registre ne change pas : les mots d'une vue ne dépendent que de la langue. */
const entityWords = new WeakMap<DataEntity, Map<string, EntityWords>>();

function wordsFor(entity: DataEntity): EntityWords {
  const language = currentAssistantLanguage();
  let byLanguage = entityWords.get(entity);
  if (!byLanguage) entityWords.set(entity, (byLanguage = new Map()));
  let words = byLanguage.get(language);
  if (!words) {
    const label = wordsOf(t(entity.label));
    words = {
      label,
      names: [...wordsOf(entity.name), ...wordsOf(entity.label), ...label],
      description: wordsOf(`${entity.description} ${t(entity.description)}`),
      columns: entity.columns.flatMap(c => wordsOf(`${c.name} ${c.label} ${t(c.label)}`))
    };
    byLanguage.set(language, words);
  }
  return words;
}

function matchWords(entity: DataEntity, wanted: readonly string[]): Match {
  const { label, names, description, columns } = wordsFor(entity);
  let found = 0;
  let score = 0;
  for (const word of wanted) {
    const weight = hasWord(names, word) ? 10 : hasWord(description, word) ? 4 : hasWord(columns, word) ? 1 : 0;
    if (!weight) continue;
    found += 1;
    score += weight;
  }
  // Le libellé qui reprend les mots dans l'ordre, et commence par le premier, l'emporte.
  if (` ${label.join(' ')}`.includes(` ${wanted.join(' ')}`)) score += 20;
  if (label[0] && wanted[0] && hasWord([label[0]], wanted[0])) score += 3;
  return { cover: found / wanted.length, score };
}

const better = (a: Match, b: Match) => b.cover - a.cover || b.score - a.score;

/** Meilleure correspondance d'une vue pour un terme et ses synonymes. */
function rank(entity: DataEntity, term: string): Match {
  const variants = [term];
  for (const [pattern, replacement] of SYNONYMS)
    if (pattern.test(term)) variants.push(term.replace(pattern, replacement));
  const matches = variants.map(wordsOf).flatMap(wanted => (wanted.length ? [matchWords(entity, wanted)] : []));
  // Fragment de nom de vue (« rental_inst ») : retrouvé tel quel.
  if (term.length > 2 && entity.name.includes(term)) matches.push({ cover: 1, score: 10 });
  return matches.sort(better)[0] ?? { cover: 0, score: 0 };
}

/** Vues qui couvrent le plus de mots du terme, la plus précise en premier. */
function search(term: string, entities: readonly DataEntity[]) {
  const found = entities
    .map(entity => ({ entity, ...rank(entity, term) }))
    .filter(candidate => candidate.cover > 0)
    .sort((a, b) => better(a, b) || a.entity.label.length - b.entity.label.length);
  // Un mot isolé sur trois est du bruit dès qu'une vue les réunit tous.
  return found.filter(candidate => candidate.cover === found[0].cover);
}

/** Vues lisibles dont le nom ressemble au terme (mots ou débuts communs). */
function closeNames(term: string, entities: readonly DataEntity[]): string[] {
  const trigrams = (value: string) =>
    new Set(Array.from({ length: value.length - 2 }, (_, i) => value.slice(i, i + 3)));
  const wanted = trigrams(term);
  return entities
    .map(e => ({
      name: e.name,
      score: [...trigrams(fold(`${e.name} ${e.label}`))].filter(g => wanted.has(g)).length
    }))
    .filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map(candidate => candidate.name);
}

function details(
  names: readonly string[],
  entities: readonly DataEntity[],
  describe: Describe
): Record<string, unknown> {
  const readableNames = new Set(entities.map(entity => entity.name));
  const exact: DataEntity[] = [];
  const matched: ({ entity: DataEntity } & Match)[] = [];
  const notFound: { term: string; suggestions: string[] }[] = [];
  const omitted = new Set<string>();
  for (const name of names) {
    const term = fold(name);
    const same = entities.find(entity => entity.name === term);
    if (same) {
      exact.push(same);
      continue;
    }
    const found = search(term, entities);
    if (!found.length) notFound.push({ term: name, suggestions: closeNames(term, entities) });
    matched.push(...found.slice(0, MAX_MATCHES_PER_TERM));
    for (const candidate of found.slice(MAX_MATCHES_PER_TERM)) omitted.add(candidate.entity.name);
  }
  const ordered = [...new Set([...exact, ...matched.sort(better).map(m => m.entity)])];
  const views: unknown[] = [];
  const shown = new Set<string>();
  const build = () => {
    const left = [...new Set([...ordered.map(e => e.name), ...omitted])].filter(name => !shown.has(name));
    return {
      views,
      ...(notFound.length ? { notFound } : {}),
      ...(left.length
        ? {
            omittedViews: left.slice(0, 40),
            omittedCount: left.length,
            note: 'Détail omis : redemande ces vues une par une.'
          }
        : {})
    };
  };
  for (const entity of ordered) {
    // La première vue est toujours décrite, quitte à la compacter.
    const levels: readonly (0 | 1 | 2)[] = views.length ? [0] : [0, 1, 2];
    for (const level of levels) {
      views.push(describeEntity(entity, readableNames, describe, level));
      shown.add(entity.name);
      if (size(build()) <= BUDGET) break;
      views.pop();
      shown.delete(entity.name);
    }
  }
  return build();
}

export function createDescribeDataTool(
  registry: DataRegistry = dataRegistry
): CopilotToolDefinition<typeof inputSchema> {
  return {
    name: 'describe_data',
    description:
      'Décrit les données interrogeables avec query_data. Sans argument : les vues lisibles par module. Avec names (noms de vues ou mots-clés) : colonnes, types, valeurs des énumérations et relations. À appeler avant query_data.',
    inputSchema,
    jsonSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        names: {
          type: 'array',
          maxItems: 10,
          items: { type: 'string', maxLength: 60 },
          description: 'Noms de vues ou mots-clés.'
        }
      }
    },
    requiredPermission: '',
    anyOfPermissions: DATA_PERMISSIONS,
    feature: 'CORE',
    kind: 'read',
    async execute({ names }, ctx) {
      // Import différé : access-scope lit le registre des outils, qui contient celui-ci.
      const { resolveDataAccess } = await import('../access-scope');
      const entities = readableEntities(await resolveDataAccess(ctx.tenantId, ctx.permissions), registry);
      if (!entities.length) throw new ForbiddenError(t("Vous n'avez pas la permission d'utiliser cet outil."));
      const describe = describer(entities, registry);
      return {
        modelResult: names?.length ? details(names, entities, describe) : overview(entities, registry, describe)
      };
    }
  };
}

export const describeDataTool = createDescribeDataTool();
