/**
 * Schémas zod des routes de congés et de préavis (spec 053, lot 2, contracts.md §2).
 *
 * Tous stricts : un champ inconnu est un 400. Les enums reprennent exactement
 * ceux de Prisma. Les règles qui dépendent du bail (motif permis, bénéficiaire,
 * réponse à une demande…) sont appliquées par le service, pas ici.
 */
import { z } from 'zod';
import { LeaseNoticeDelivery, LeaseNoticeKind, LeaseNoticeReason, LeaseNoticeStatus } from '@prisma/client';

export const noticeKindSchema = z.nativeEnum(LeaseNoticeKind);
export const noticeReasonSchema = z.nativeEnum(LeaseNoticeReason);
export const noticeDeliverySchema = z.nativeEnum(LeaseNoticeDelivery);
export const noticeStatusSchema = z.nativeEnum(LeaseNoticeStatus);

/** Identifiant de chemin : un identifiant mal formé est traité comme un objet introuvable (404) par le service. */
export const pathIdSchema = z.string().guid();

/** `AAAA-MM-JJ` d'un jour qui existe (le 2026-02-30 est refusé). */
export const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.')
  .refine(value => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Date invalide.');

/** Montant décimal en chaîne, 2 décimales au plus (colonne Decimal(12, 2)). */
export const moneySchema = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Montant attendu : nombre décimal à 2 décimales au plus.');

const instantSchema = z.string().datetime({ offset: true });

const reasonDetails = z.string().max(5000, 'Le détail du motif ne dépasse pas 5000 caractères.');

/** Corps de la création et du contrôle (`NoticeInput`). */
export const noticeInputSchema = z
  .object({
    kind: noticeKindSchema,
    reason: noticeReasonSchema.nullable().optional(),
    reasonDetails: reasonDetails.nullable().optional(),
    beneficiaryName: z.string().max(200).nullable().optional(),
    beneficiaryRelationship: z.string().max(120).nullable().optional(),
    deliveryMethod: noticeDeliverySchema.nullable().optional(),
    sentAt: daySchema.nullable().optional(),
    receivedAt: daySchema.nullable().optional(),
    requestedEffectiveDate: daySchema,
    proposedRent: moneySchema.nullable().optional(),
    proposedTermMonths: z.number().int().min(1).max(600).nullable().optional(),
    respondsToNoticeId: pathIdSchema.nullable().optional()
  })
  .strict();
export type NoticeInputBody = z.infer<typeof noticeInputSchema>;

/** Corps du PATCH : `NoticeInput` partiel, sans `kind` (un `kind` fourni est un champ inconnu : 400). */
export const noticeUpdateSchema = noticeInputSchema.omit({ kind: true }).partial().strict();
export type NoticeUpdateBody = z.infer<typeof noticeUpdateSchema>;

export const notifyNoticeSchema = z
  .object({
    deliveryMethod: noticeDeliverySchema,
    sentAt: daySchema,
    receivedAt: daySchema.nullable().optional()
  })
  .strict();
export type NotifyNoticeBody = z.infer<typeof notifyNoticeSchema>;

export const contestNoticeSchema = z
  .object({
    contestedAt: daySchema,
    note: z.string().min(1, 'La note est obligatoire.').max(5000, 'La note ne dépasse pas 5000 caractères.')
  })
  .strict();
export type ContestNoticeBody = z.infer<typeof contestNoticeSchema>;

export const withdrawNoticeSchema = z
  .object({
    reason: z
      .string()
      .min(1, 'Le motif du retrait est obligatoire.')
      .max(1000, 'Le motif ne dépasse pas 1000 caractères.')
  })
  .strict();
export type WithdrawNoticeBody = z.infer<typeof withdrawNoticeSchema>;

export const makeNoticeEffectiveSchema = z
  .object({
    effectiveDate: daySchema.optional(),
    openExit: z.boolean().optional(),
    keysReturnedAt: instantSchema.optional()
  })
  .strict();
export type MakeNoticeEffectiveBody = z.infer<typeof makeNoticeEffectiveSchema>;

/** Liste passée en CSV (`a,b`) ou en paramètre répété (`a&a=b`). */
function listOf<T extends z.ZodType>(item: T) {
  return z.preprocess(value => {
    if (value === undefined || value === null || value === '') return undefined;
    const raw = Array.isArray(value) ? value : [value];
    return raw
      .flatMap(entry => (typeof entry === 'string' ? entry.split(',') : [entry]))
      .map(entry => (typeof entry === 'string' ? entry.trim() : entry))
      .filter(entry => entry !== '');
  }, z.array(item).min(1).optional());
}

const pageParam = z.union([z.string(), z.number()]);

/** Query du registre `GET R/notices` ; `page` et `limit` sont lus ensuite par `parsePagination`. */
export const noticeRegisterQuerySchema = z
  .object({
    kind: listOf(noticeKindSchema),
    status: listOf(noticeStatusSchema),
    leaseId: pathIdSchema.optional(),
    propertyId: z.string().min(1).max(100).optional(),
    ownerClientId: z.string().min(1).max(100).optional(),
    from: daySchema.optional(),
    to: daySchema.optional(),
    search: z.string().max(200).optional(),
    sort: z.enum(['createdAt', 'requestedEffectiveDate', 'receivedAt']).optional(),
    order: z.enum(['asc', 'desc']).optional(),
    page: pageParam.optional(),
    limit: pageParam.optional()
  })
  .strict();
export type NoticeRegisterQuery = z.infer<typeof noticeRegisterQuerySchema>;
