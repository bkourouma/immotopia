import { z } from 'zod';

/**
 * Validation Zod des routes agence et portail du module financier — lot 1,
 * volet clients.
 *
 * **Toute entrée invalide sur ces schémas devient un `ZodError`**, que le
 * middleware central (`middleware/error-middleware.ts`) traduit en 400,
 * quelle que soit la route. C'est délibéré : les tests de caractérisation du
 * lot 0 ont relevé qu'un intervalle de dates invalide renvoie 500 sur une
 * route du module copropriété et 400 sur une autre, pour la même entrée —
 * une incohérence qu'on ne reproduit pas ici. Aucun contrôleur de ce module
 * ne doit donc utiliser `safeParse` puis ignorer l'échec : `parse` seul,
 * partout, garantit le même code sur toutes les routes.
 *
 * **Alias de compatibilité.** Le contrat `openapi.yaml` nomme les bornes de
 * période `periodStart`/`periodEnd` et la pagination `page`/`pageSize`. Les
 * trois écrans déjà construits contre `services/finance-service.ts` (gelé,
 * hors du territoire de cet agent) envoient en réalité `from`/`to` (et la
 * balance âgée envoie `asOf`, pas `asOfDate`). Les deux jeux de noms sont
 * acceptés ici et résolus vers une seule forme interne, pour que le contrat
 * documenté ET les écrans déjà livrés fonctionnent tous les deux sans
 * modifier de fichier hors du périmètre de cet agent.
 */

const uuidSchema = z.string().guid();

/**
 * Date de filtre. `z.coerce.date()` seul reporte « 2026-02-31 » au 3 mars et
 * « 2026-13-01 » à janvier suivant : une date AAAA-MM-JJ qui n'existe pas est
 * refusée (recette F1, FIN-07).
 */
const strictDate = z.preprocess(value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const day = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== value ? 'invalide' : value;
}, z.coerce.date());

/** Identifiant de ressource dans un paramètre de chemin (compte, campagne). */
export const uuidPathParamSchema = uuidSchema;

// ---------------------------------------------------------------------------
// Bornes de période — alias periodStart/periodEnd (contrat) et from/to (écrans)
// ---------------------------------------------------------------------------

const rangeAliasObject = z.object({
  periodStart: strictDate.optional(),
  periodEnd: strictDate.optional(),
  from: strictDate.optional(),
  to: strictDate.optional()
});

export interface ResolvedRange {
  from?: Date;
  to?: Date;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Borne de fin « jour seul » : `z.coerce.date()` transforme « 2026-09-30 » en
 * 2026-09-30T00:00:00.000Z, et un mouvement daté plus tard dans la journée
 * serait alors exclu d'un filtre `<= to`. Une borne qui tombe exactement à
 * minuit UTC désigne donc le jour ENTIER : elle est étendue à 23:59:59.999 UTC
 * (l'Afrique de l'Ouest visée est à UTC+0). Une borne portant une heure
 * explicite est laissée telle quelle.
 */
export function toInclusiveRangeEnd(date: Date): Date {
  return date.getTime() % MS_PER_DAY === 0 ? new Date(date.getTime() + MS_PER_DAY - 1) : date;
}

/**
 * Résout les deux jeux de noms de bornes vers une seule forme `{ from, to }`.
 * La borne de fin est inclusive du jour entier (voir `toInclusiveRangeEnd`).
 */
export function resolveRange(input: { periodStart?: Date; periodEnd?: Date; from?: Date; to?: Date }): ResolvedRange {
  const to = input.periodEnd ?? input.to;
  return {
    from: input.periodStart ?? input.from,
    to: to ? toInclusiveRangeEnd(to) : undefined
  };
}

/**
 * Ajoute la contrainte « borne basse <= borne haute » à un schéma qui étend
 * `rangeAliasObject`. Une borne basse postérieure à la borne haute est
 * rejetée en 400, quels que soient les noms de champs utilisés pour la fournir.
 */
function withRangeOrderValidation<T extends z.ZodObject<z.ZodRawShape>>(schema: T) {
  return schema.refine(
    value => {
      const { from, to } = resolveRange(value as { periodStart?: Date; periodEnd?: Date; from?: Date; to?: Date });
      return !from || !to || from <= to;
    },
    {
      message: 'La date de début de période doit être antérieure ou égale à la date de fin.',
      path: ['periodEnd']
    }
  );
}

/** Recherche libre : trim, 1 à 100 caractères ; chaîne vide = paramètre absent. */
const searchSchema = z.preprocess(
  v => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().min(1).max(100).optional()
);

// ---------------------------------------------------------------------------
// GET clients/balance
// ---------------------------------------------------------------------------

export const clientsBalanceQuerySchema = withRangeOrderValidation(
  rangeAliasObject.extend({
    propertyId: uuidSchema.optional(),
    search: searchSchema,
    format: z.enum(['json', 'csv']).optional().default('json')
  })
);

export type ClientsBalanceQuery = z.infer<typeof clientsBalanceQuerySchema>;

// ---------------------------------------------------------------------------
// GET clients/balance-agee
// ---------------------------------------------------------------------------

export const clientsAgingBalanceQuerySchema = withRangeOrderValidation(
  rangeAliasObject.extend({
    propertyId: uuidSchema.optional(),
    search: searchSchema,
    asOfDate: strictDate.optional(),
    asOf: strictDate.optional()
  })
);

export type ClientsAgingBalanceQuery = z.infer<typeof clientsAgingBalanceQuerySchema>;

/** Résout `asOfDate` (contrat) et `asOf` (écran) vers une seule date. */
export function resolveAsOf(input: { asOfDate?: Date; asOf?: Date }): Date {
  return input.asOfDate ?? input.asOf ?? new Date();
}

// ---------------------------------------------------------------------------
// GET accounts/:accountId/statement (JSON, paginé)
// ---------------------------------------------------------------------------

const paginationAliasObject = z.object({
  // Contrat : page/pageSize. Écran : skip/take (`StatementFilters`, non
  // utilisés par l'écran livré, qui ne pagine pas encore, mais présents dans
  // son contrat de types — acceptés ici par prudence.
  page: z.coerce.number().int().positive().optional(),
  pageSize: z.coerce.number().int().positive().max(200).optional(),
  skip: z.coerce.number().int().nonnegative().optional(),
  take: z.coerce.number().int().positive().max(200).optional()
});

export const accountStatementQuerySchema = withRangeOrderValidation(
  rangeAliasObject.merge(paginationAliasObject).extend({
    // Instant de référence FIXE, repris à l'identique d'une page à l'autre : sans lui, chaque page
    // coupait le grand livre à « maintenant » et les soldes cumulés dérivaient entre deux pages.
    asOfDate: strictDate.optional(),
    asOf: strictDate.optional(),
    search: searchSchema
  })
);

export type AccountStatementQuery = z.infer<typeof accountStatementQuerySchema>;

/** Taille de page par défaut, alignée sur `getAccountStatement` (`lib/finance/reports.ts`). */
const DEFAULT_PAGE_SIZE = 50;

export interface ResolvedPagination {
  skip: number;
  take: number;
  page: number;
  pageSize: number;
}

/** Résout page/pageSize et skip/take vers une seule pagination interne. */
export function resolvePagination(input: {
  page?: number;
  pageSize?: number;
  skip?: number;
  take?: number;
}): ResolvedPagination {
  const take = input.pageSize ?? input.take ?? DEFAULT_PAGE_SIZE;
  const skip = input.skip ?? (input.page ? (input.page - 1) * take : 0);
  const page = input.page ?? Math.floor(skip / take) + 1;
  return { skip, take, page, pageSize: take };
}

// ---------------------------------------------------------------------------
// GET accounts/:accountId/statement.pdf (mêmes bornes, jamais paginé)
// ---------------------------------------------------------------------------

export const printAccountStatementQuerySchema = withRangeOrderValidation(
  rangeAliasObject.extend({ search: searchSchema })
);

export type PrintAccountStatementQuery = z.infer<typeof printAccountStatementQuerySchema>;

// ---------------------------------------------------------------------------
// GET billing-runs
// ---------------------------------------------------------------------------

export const billingRunListQuerySchema = z.object({
  status: z.enum(['RUNNING', 'DONE', 'FAILED']).optional()
});

export type BillingRunListQuery = z.infer<typeof billingRunListQuerySchema>;

// ---------------------------------------------------------------------------
// POST billing-runs
// ---------------------------------------------------------------------------

const currentYear = new Date().getUTCFullYear();

export const createBillingRunSchema = z.object({
  periodYear: z.coerce
    .number()
    .int('L’année de la période doit être un entier.')
    .min(2000, 'L’année de la période est invalide.')
    .max(currentYear + 5, 'L’année de la période est invalide.'),
  periodMonth: z.coerce
    .number()
    .int('Le mois de la période doit être un entier.')
    .min(1, 'Le mois de la période doit être compris entre 1 et 12.')
    .max(12, 'Le mois de la période doit être compris entre 1 et 12.'),
  label: z
    .string()
    .trim()
    .min(1, 'Le libellé de la campagne est obligatoire.')
    .max(200, 'Le libellé de la campagne est trop long (200 caractères au plus).')
});

export type CreateBillingRunInput = z.infer<typeof createBillingRunSchema>;
