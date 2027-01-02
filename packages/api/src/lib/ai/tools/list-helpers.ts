import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { escapeLike } from '../../../utils/like-escape';
import type { AnalysisTable, CopilotToolContext } from '../contracts';
import { clampPageSize, MAX_DISPLAY_ROWS, outcome, sampleResult } from './tool-utils';

/**
 * Socle des outils de LISTING de l'assistant : recherche textuelle FACULTATIVE
 * (vide ou absente = lister toute la collection), tri stable fourni par
 * l'appelant, pagination par `offset`, total exact et indicateur `truncated`.
 * Aucun minimum de caractères : l'assistant ne doit jamais exiger un nom.
 */

/** Texte de recherche facultatif ; la chaîne vide équivaut à l'absence de filtre. */
export const optionalSearchText = z.string().trim().max(100).optional();
export const offsetField = z.number().int().min(0).max(100_000).optional();
export const limitField = z.number().int().min(1).max(MAX_DISPLAY_ROWS).optional();

/** Champs d'entrée communs : `q` facultatif, `limit` (≤ MAX_DISPLAY_ROWS) et `offset`. */
export const listFields = { q: optionalSearchText, limit: limitField, offset: offsetField };

/** Propriétés JSON Schema correspondantes (aucun `minLength`, aucun `required`). */
export const listJsonProperties = {
  q: {
    type: 'string',
    maxLength: 100,
    description: 'Recherche textuelle FACULTATIVE. Omets-la (ou laisse-la vide) pour lister toute la collection.'
  },
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: MAX_DISPLAY_ROWS,
    description: `Lignes affichées à l’utilisateur par page (${MAX_DISPLAY_ROWS} par défaut et au maximum).`
  },
  offset: {
    type: 'integer',
    minimum: 0,
    description: 'Nombre de lignes à sauter (page suivante : reprendre nextOffset du résultat précédent).'
  }
} as const;

/** Schéma JSON d'un outil de listing sans paramètre supplémentaire. */
export const listJsonSchema = { type: 'object', additionalProperties: false, properties: listJsonProperties } as const;

/** Filtre « contient », insensible à la casse, avec caractères joker échappés. */
export const containsText = (q: string) => ({ contains: escapeLike(q), mode: 'insensitive' as const });

/** Texte de recherche nettoyé, ou `undefined` si vide. */
export const searchTerm = (q: string | undefined): string | undefined => {
  const trimmed = q?.trim();
  return trimmed ? trimmed : undefined;
};

/** Racine des liens vers les fiches de l'agence courante. */
export const tenantPath = (ctx: CopilotToolContext) => '/tenant/' + encodeURIComponent(ctx.tenantId);

export interface ListPageArgs {
  /** Nombre de lignes demandées (≤ MAX_DISPLAY_ROWS). */
  limit: number;
  /** Lignes à sauter. */
  offset: number;
}

/** Paramètres de page bornés (à passer à `take`/`skip` de Prisma). */
export function pageArgs(input: { limit?: number; offset?: number }): ListPageArgs {
  return { limit: clampPageSize(input.limit), offset: Math.max(input.offset ?? 0, 0) };
}

export type ListRecord = Record<string, string | number | null> & { id: string; href?: string };

/**
 * Résultat d'un listing. L'utilisateur voit toute la page dans un artefact
 * table (liens vers les fiches, total exact dans `page`) ; le modèle n'en lit
 * qu'un échantillon (`sampleResult`). `truncated` : il reste des lignes après
 * cette page, à lire avec `offset` = `nextOffset`. Pas d'artefact si la page
 * est vide.
 */
export function displayPage(
  title: string,
  columns: AnalysisTable['columns'],
  records: ListRecord[],
  page: ListPageArgs & { total: number },
  /** Indicateurs supplémentaires pour le modèle, comptés dans le plafond d'octets. */
  flags: Record<string, unknown> = {}
) {
  const rows = records.slice(0, page.limit);
  const truncated = page.offset + rows.length < page.total;
  const { modelResult } = sampleResult(
    {
      total: page.total,
      offset: page.offset,
      truncated,
      nextOffset: truncated ? page.offset + rows.length : null,
      ...flags
    },
    rows,
    'offset permet de lire d’autres lignes.'
  );
  return outcome(
    modelResult,
    rows.length
      ? {
          type: 'artifact',
          artifact: {
            id: randomUUID(),
            kind: 'table',
            title,
            columns,
            rows,
            truncated,
            page: { total: page.total, offset: page.offset }
          }
        }
      : undefined
  );
}
