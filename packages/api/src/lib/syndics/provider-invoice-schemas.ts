import { z } from 'zod';
import { dayOrderRefinement, zCsvEnum, zDay, zSearch } from '../../utils/list-query-schemas';

/**
 * Validation des requetes du lot S6 (factures et paiements des prestataires).
 *
 * Les montants passent par `z.coerce.number()` : la creation d'une facture
 * accepte un corps JSON OU un formulaire multipart (piece jointe comprise),
 * dont tous les champs arrivent en texte.
 */

/**
 * Zod 4 rend requises, dans le type de sortie, les clés dont le schéma finit par
 * `undefined` (`.optional().transform(...)`, `zSearch()`...). Pour un paramètre de
 * service construit à la main, une clé qui accepte `undefined` reste omissible.
 */
type OmissibleWhenUndefined<T> = { [K in keyof T as undefined extends T[K] ? K : never]?: T[K] } & {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
};

const optionalUuid = z
  .union([z.string().guid(), z.literal(''), z.null()])
  .optional()
  .transform(value => (value ? value : undefined));

const optionalDate = z
  .union([z.coerce.date(), z.literal(''), z.null()])
  .optional()
  .transform(value => (value instanceof Date ? value : undefined));

/** Plafond de `Decimal(14,2)` : au-dela, Postgres refuserait la valeur. */
export const MAX_AMOUNT = 999_999_999_999.99;
const money = z.coerce.number().finite().max(MAX_AMOUNT, 'Montant trop élevé');

/** Devises admises (le module syndic travaille en XOF par defaut). */
export const SYNDIC_CURRENCIES = ['XOF', 'XAF', 'EUR', 'USD'] as const;

/** Une piece ne peut pas etre datee a plus d'un an dans le futur. */
export function latestAllowedDate(now: Date = new Date()): Date {
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 1);
  return limit;
}

const pieceDate = z.coerce
  .date()
  .refine(value => value <= latestAllowedDate(), { message: "La date ne peut pas dépasser d'un an la date du jour" });

export const PAYMENT_METHODS = ['MOBILE_MONEY', 'BANK_TRANSFER', 'CASH', 'CHECK', 'CARD', 'OTHER'] as const;
export const INVOICE_STATUSES = ['RECORDED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED'] as const;

export const createProviderInvoiceSchema = z
  .object({
    providerId: z.string().guid(),
    contractId: optionalUuid,
    incidentId: optionalUuid,
    budgetLineItemId: optionalUuid,
    fundId: optionalUuid,
    expenseAccountId: optionalUuid,
    /** CURRENT : charges courantes (624). WORKS : travaux (6241). */
    expenseKind: z.enum(['CURRENT', 'WORKS']).optional().default('CURRENT'),
    number: z.string().trim().min(1, 'Le numéro de facture est obligatoire').max(100),
    label: z.string().trim().min(1, 'Le libellé de la facture est obligatoire').max(300),
    invoiceDate: pieceDate,
    dueDate: optionalDate,
    amountHT: money.positive('Le montant HT doit être positif'),
    vatAmount: money.nonnegative().optional().default(0),
    amountTTC: money.positive().optional(),
    currency: z.enum(SYNDIC_CURRENCIES).optional().default('XOF')
  })
  .refine(value => !value.dueDate || value.dueDate >= value.invoiceDate, {
    message: "L'échéance ne peut pas précéder la date de facture",
    path: ['dueDate']
  });

export const updateProviderInvoiceSchema = z
  .object({
    number: z.string().trim().min(1).max(100).optional(),
    label: z.string().trim().min(1).max(300).optional(),
    dueDate: z.union([z.coerce.date(), z.null()]).optional(),
    fundId: z.union([z.string().guid(), z.null()]).optional()
  })
  .refine(value => Object.values(value).some(field => field !== undefined), {
    message: 'Aucune modification demandée'
  });

export const cancelSchema = z.object({
  reason: z.string().trim().min(1, "Le motif de l'annulation est obligatoire").max(500)
});

export const createProviderPaymentSchema = z.object({
  amount: money.positive('Le montant du paiement doit être positif'),
  paidAt: pieceDate,
  method: z.enum(PAYMENT_METHODS),
  reference: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform(value => (value ? value : undefined)),
  fundId: optionalUuid
});

export const listProviderInvoicesQuerySchema = z
  .object({
    providerId: z.string().guid().optional(),
    contractId: z.string().guid().optional(),
    incidentId: z.string().guid().optional(),
    /** Numéro de facture, libellé ou nom du prestataire. */
    search: zSearch(),
    /** Un statut ou une liste séparée par des virgules. */
    status: zCsvEnum(INVOICE_STATUSES),
    /** Jours aaaa-mm-jj réels ; `to` inclusif (23:59:59.999). */
    from: zDay,
    to: zDay,
    page: z.coerce.number().int().positive().optional().default(1),
    limit: z.coerce.number().int().positive().max(100).optional().default(20)
  })
  .superRefine(dayOrderRefinement('from', 'to'));

export const fundMovementsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(50)
});

export type CreateProviderInvoiceInput = z.infer<typeof createProviderInvoiceSchema>;
export type UpdateProviderInvoiceInput = z.infer<typeof updateProviderInvoiceSchema>;
export type CreateProviderPaymentInput = OmissibleWhenUndefined<z.infer<typeof createProviderPaymentSchema>>;
export type ListProviderInvoicesQuery = z.infer<typeof listProviderInvoicesQuerySchema>;
