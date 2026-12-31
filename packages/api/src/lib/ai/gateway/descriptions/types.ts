import { z } from 'zod';

/**
 * Descriptions françaises des routes de lecture du catalogue de la passerelle IA.
 *
 * Utilisées à la GÉNÉRATION seulement (`npm run ai:catalog`) : elles sont recopiées
 * dans `catalog.generated.json`, que l'exécution lit. Elles ne confèrent aucun droit.
 *
 * Règle : aucun paramètre inventé. Un paramètre de requête vient soit d'un schéma zod
 * du contrôleur (`fromZod`), soit d'une lecture de `req.query` que `source` désigne ;
 * le test `ai.catalog-descriptions.test.ts` vérifie ce second cas.
 */

export type QueryParamType = 'string' | 'number' | 'boolean' | 'date' | 'enum';

export interface QueryParam {
  name: string;
  type: QueryParamType;
  /** Valeurs permises (type `enum`). */
  values?: string[];
  /** Déduit d'un schéma zod (non écrit dans le catalogue). */
  zod?: true;
}

export interface RouteDescription {
  /** Phrase française courte : ce que la route rend, avec le vocabulaire métier. */
  summary: string;
  /** Paramètres de requête réellement lus par le handler ; `[]` s'il n'en lit aucun. */
  query: QueryParam[];
  /**
   * Fichiers (relatifs à `packages/api/src`) où sont lus les paramètres déclarés à la
   * main (`str`, `num`, `bool`, `date`, `oneOf`). Obligatoire dès qu'il y en a un.
   */
  source?: string[];
}

export type RouteDescriptions = Record<string, RouteDescription>;

export const str = (name: string): QueryParam => ({ name, type: 'string' });
export const num = (name: string): QueryParam => ({ name, type: 'number' });
export const bool = (name: string): QueryParam => ({ name, type: 'boolean' });
export const date = (name: string): QueryParam => ({ name, type: 'date' });

/** Paramètre à valeurs fermées : liste, ou enum Prisma / TypeScript (`PropertyStatus`). */
export const oneOf = (name: string, values: readonly string[] | Record<string, string>): QueryParam => ({
  name,
  type: 'enum',
  values: Array.isArray(values) ? [...values] : Object.values(values as Record<string, string>)
});

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Déduit le type d'un champ en traversant les enveloppes zod (optional, default, preprocess…). */
function paramOf(name: string, schema: any, depth = 0): QueryParam {
  const def = schema?._zod?.def;
  if (!def || depth > 12) return { name, type: 'string' };
  const next = (inner: any) => paramOf(name, inner, depth + 1);
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'catch':
    case 'readonly':
    case 'nonoptional':
      return next(def.innerType);
    case 'pipe':
      // `z.preprocess` : l'entrée est une transformation, la forme utile est à la sortie.
      return next(def.in?._zod?.def?.type === 'transform' ? def.out : def.in);
    case 'union': {
      const options = def.options.map((option: any) => next(option));
      const literalValues = options.flatMap((o: QueryParam) => o.values ?? []);
      if (options.every((o: QueryParam) => o.type === 'enum')) {
        return { name, type: 'enum', values: [...new Set<string>(literalValues)] };
      }
      return options.find((o: QueryParam) => o.type !== 'enum') ?? { name, type: 'string' };
    }
    case 'array':
      return next(def.element);
    case 'enum':
      return { name, type: 'enum', values: Object.values(def.entries as Record<string, string>).map(String) };
    case 'literal':
      return { name, type: 'enum', values: (def.values as unknown[]).map(String).filter(v => v !== '') };
    case 'number':
    case 'int':
      return { name, type: 'number' };
    case 'boolean':
    case 'stringbool':
      return { name, type: 'boolean' };
    case 'date':
      return { name, type: 'date' };
    case 'string':
      return { name, type: /date|datetime/.test(String(def.format ?? '')) ? 'date' : 'string' };
    default:
      return { name, type: 'string' };
  }
}

function shapeOf(schema: any, depth = 0): Record<string, unknown> {
  const def = schema?._zod?.def;
  if (!def || depth > 8) throw new Error('fromZod : un objet zod est attendu');
  if (def.type === 'object') return def.shape;
  if (def.type === 'intersection') return { ...shapeOf(def.left, depth + 1), ...shapeOf(def.right, depth + 1) };
  if (def.type === 'pipe') {
    return shapeOf(def.in?._zod?.def?.type === 'transform' ? def.out : def.in, depth + 1);
  }
  if (def.innerType) return shapeOf(def.innerType, depth + 1);
  throw new Error(`fromZod : type zod non pris en charge (${def.type})`);
}

/**
 * Paramètres d'un schéma zod de requête : noms, types et valeurs permises.
 * `omit` écarte un champ que le modèle ne doit pas fournir.
 */
export function fromZod(schema: z.ZodType, omit: readonly string[] = []): QueryParam[] {
  return Object.entries(shapeOf(schema))
    .filter(([name]) => !omit.includes(name))
    .map(([name, field]) => ({ ...paramOf(name, field), zod: true as const }));
}
