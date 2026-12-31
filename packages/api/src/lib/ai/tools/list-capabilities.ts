import { z } from 'zod';
import type { CopilotToolDefinition } from '../contracts';
import { getCatalogEntries, listReadableModules, searchCapabilities, MAX_CAPABILITY_RESULTS } from '../gateway/catalog';
import type { CatalogEntry } from '../gateway/catalog-builder';
import { assertToolPermission, outcome } from './tool-utils';

/**
 * `list_capabilities` : cherche dans le catalogue généré (`gateway/catalog.generated.json`)
 * les routes de LECTURE (GET, défaut) ou, avec `kind: 'write'`, d'ÉCRITURE
 * (POST/PUT/PATCH, jamais DELETE) de l'agence, pour que le modèle sache quoi demander
 * ensuite à `call_read` ou à `plan_write`. En mode écriture, seules sont renvoyées
 * les routes que `findWritableEntry` accepte (ni sensibles, ni destructives).
 *
 * Permission : `PROPERTIES_VIEW`, comme `show_artifact` — la plus faible des
 * permissions des outils de lecture (socle CORE). L'outil ne lit aucune donnée
 * d'agence : il consulte un index statique, filtré selon les permissions connues
 * de l'utilisateur. Le droit réel est vérifié par la chaîne de middlewares à
 * chaque `call_read`. Limite connue : un rôle sans `PROPERTIES_VIEW` ne reçoit
 * pas la passerelle (voir `show_artifact`).
 *
 * Les routes sensibles (chemin évoquant un secret) n'apparaissent jamais ; une route
 * que l'utilisateur n'a pas le droit d'utiliser (permissions du catalogue) non plus.
 */

const PERMISSION = 'PROPERTIES_VIEW';

export const MAX_QUERY_LENGTH = 200;
/** Bornes de la forme compacte des paramètres : la sortie de l'outil est plafonnée à 8 Ko. */
const MAX_ENUM_CHARS = 60;
const MAX_PARAMS_CHARS = 320;

/** `ACTIVE|ENDED|…` : les premières valeurs qui tiennent. */
function compactValues(values: readonly string[]): string {
  let text = '';
  for (const value of values) {
    const next = text ? `${text}|${value}` : value;
    if (text && next.length > MAX_ENUM_CHARS) return `${text}|…`;
    text = next;
  }
  return text;
}

/** « status: ACTIVE|ENDED, search, page: number » (sans type : texte libre). */
export function compactQuery(query: NonNullable<CatalogEntry['query']>): string {
  let text = '';
  for (const { name, type, values } of query) {
    const detail = values ? compactValues(values) : type === 'string' ? '' : type;
    const part = detail ? `${name}: ${detail}` : name;
    const next = text ? `${text}, ${part}` : part;
    if (next.length > MAX_PARAMS_CHARS) return `${text}, …`;
    text = next;
  }
  return text;
}

const inputSchema = z
  .object({
    query: z.string().trim().min(1).max(MAX_QUERY_LENGTH).optional(),
    module: z.string().trim().min(1).max(60).optional(),
    kind: z.enum(['read', 'write']).optional()
  })
  .strict();

export const listCapabilitiesTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'list_capabilities',
  description:
    `Cherche dans le catalogue des routes que l'interface offre à l'utilisateur : consultations (kind « read », défaut, routes GET pour call_read) ou écritures (kind « write », routes POST/PUT/PATCH pour plan_write, jamais de suppression) ; par mots-clés ou par la question elle-même (query, en français ou en anglais, ex. « loyers impayés », « cash sessions » : un seul mot reconnu suffit, les meilleures routes en tête) et/ou par module (ex. « finance », « rental », « crm », « syndics »). ` +
    `Renvoie au plus ${MAX_CAPABILITY_RESULTS} entrées (id « MÉTHODE chemin », module, résumé, paramètres de chemin, et query : les filtres que la route accepte). Sans query ni module, renvoie la liste des modules. Utilise ensuite call_read (lecture) ou plan_write (écriture) avec l'id choisi.`,
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      query: {
        type: 'string',
        maxLength: MAX_QUERY_LENGTH,
        description: 'Question ou mots-clés (ex. « paiements de loyer en retard ») ; un seul mot reconnu suffit.'
      },
      module: {
        type: 'string',
        maxLength: 60,
        description: 'Module exact (ex. finance, rental, crm, syndics, patrimoine).'
      },
      kind: {
        type: 'string',
        enum: ['read', 'write'],
        description:
          'read (défaut) : consultations GET pour call_read. write : écritures POST/PUT/PATCH pour plan_write.'
      }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    if (!input.query && !input.module) {
      const modules = listReadableModules(ctx.permissions, input.kind);
      return outcome({ catalogSize: getCatalogEntries().length, modules });
    }
    const { total, entries } = searchCapabilities({
      query: input.query,
      module: input.module,
      kind: input.kind,
      permissions: ctx.permissions
    });
    const result = outcome({
      total,
      count: entries.length,
      ...(total > entries.length ? { truncated: true } : {}),
      items: entries.map(entry => ({
        id: entry.id,
        module: entry.module,
        summary: entry.summary,
        pathParams: entry.pathParams,
        ...(entry.query?.length ? { query: compactQuery(entry.query) } : {})
      }))
    });
    // Le plafond de taille retire des éléments en queue : `count` dit ce qui reste réellement.
    if (Array.isArray(result.modelResult.items)) result.modelResult.count = result.modelResult.items.length;
    return result;
  }
};
