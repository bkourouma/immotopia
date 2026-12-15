/**
 * Schémas de validation du dossier de sortie (spec 053, contracts.md §0 et §3).
 * Tous `.strict()` : un champ inconnu est un 400. Les montants restent des
 * chaînes `Money` ; la conversion en centimes se fait dans les services.
 */
import { z } from 'zod';
import { LeaseExitReason, LeaseExitStatus, LeaseExitStepCode, LeaseCaseStepStatus } from '@prisma/client';
import { NotFoundError } from '../../../middleware/error-middleware';
import { moneyToCents } from './money';

const uuid = z.string().guid('Identifiant invalide.');

/** `AAAA-MM-JJ` d'un jour qui existe (le 2026-02-30 est refusé). */
const Day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.')
  .refine(value => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Date invalide.');

/** Instant ISO 8601 (avec fuseau, « Z » ou décalage). */
const Instant = z.string().datetime({ offset: true, message: 'Date et heure attendues au format ISO 8601.' });

/** `Money` valide (chaîne décimale à deux chiffres au plus, sans signe). */
const MONEY_PATTERN = /^\d+(\.\d{1,2})?$/;
const Money = z
  .string()
  .refine(value => MONEY_PATTERN.test(value), 'Montant attendu : nombre décimal à deux chiffres au plus.');

// Zod 4 exécute les contrôles suivants même après un échec : on garde le motif dans le même contrôle.
const moneyPositive = z
  .string()
  .refine(
    value => MONEY_PATTERN.test(value) && moneyToCents(value) > 0,
    'Montant attendu : nombre décimal supérieur à zéro, à deux chiffres au plus.'
  );

const trimmedText = (min: number, max: number, requiredMessage: string) =>
  z
    .string()
    .transform(value => value.trim())
    .pipe(z.string().min(min, requiredMessage).max(max, `${max} caractères au plus.`));

const note = z.string().max(5000, '5000 caractères au plus.');

const stepStatus = z.nativeEnum(LeaseCaseStepStatus);

const meters = z
  .object({
    electricity: z.string().max(100).optional(),
    water: z.string().max(100).optional(),
    gas: z.string().max(100).optional()
  })
  .strict();

/** Modes de règlement de la restitution du dépôt. */
export const DEPOSIT_REFUND_METHODS = ['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY', 'CHECK', 'OTHER'] as const;

/** Étapes qui ont leur propre route : le PATCH générique les refuse (400). */
export const STEPS_WITH_OWN_ROUTE: readonly LeaseExitStepCode[] = [
  LeaseExitStepCode.KEYS_HANDOVER,
  LeaseExitStepCode.FINAL_STATEMENT,
  LeaseExitStepCode.DEPOSIT_REFUND,
  LeaseExitStepCode.CLOSING
];

/** Étapes à faire (DONE ou NOT_APPLICABLE) pour terminer la sortie. */
export const MANDATORY_EXIT_STEPS: readonly LeaseExitStepCode[] = [
  LeaseExitStepCode.EXIT_INSPECTION,
  LeaseExitStepCode.KEYS_HANDOVER,
  LeaseExitStepCode.FINAL_STATEMENT,
  LeaseExitStepCode.DEPOSIT_REFUND,
  LeaseExitStepCode.END_CERTIFICATE
];

export const openExitBodySchema = z
  .object({
    reason: z.nativeEnum(LeaseExitReason),
    plannedDepartureDate: Day.nullable().optional(),
    noticeId: uuid.nullable().optional()
  })
  .strict();
export type OpenExitInput = z.infer<typeof openExitBodySchema>;

/** `status` : liste séparée par des virgules ; `page` et `limit` restent bruts (`parsePagination`). */
export const listExitsQuerySchema = z
  .object({
    status: z
      .string()
      .transform(value =>
        value
          .split(',')
          .map(item => item.trim())
          .filter(item => item !== '')
      )
      .pipe(z.array(z.nativeEnum(LeaseExitStatus)).min(1))
      .optional(),
    step: z.nativeEnum(LeaseExitStepCode).optional(),
    depositOverdue: z.literal('true').optional(),
    search: z.string().max(200, '200 caractères au plus.').optional(),
    page: z.string().optional(),
    limit: z.string().optional()
  })
  .strict();
export type ListExitsQuery = z.infer<typeof listExitsQuerySchema>;

export const updateExitBodySchema = z
  .object({
    plannedDepartureDate: Day.nullable().optional(),
    availableFrom: Day.nullable().optional()
  })
  .strict()
  .refine(body => Object.keys(body).length > 0, 'Au moins un champ à modifier est attendu.');
export type UpdateExitInput = z.infer<typeof updateExitBodySchema>;

export const updateExitStepBodySchema = z
  .object({
    status: stepStatus,
    note: note.nullable().optional(),
    data: z.record(z.string(), z.unknown()).nullable().optional()
  })
  .strict();
export type UpdateExitStepInput = z.infer<typeof updateExitStepBodySchema>;

export const keysHandoverBodySchema = z
  .object({
    keysReturnedAt: Instant,
    keysCount: z.number().int('Nombre entier attendu.').min(0).max(100),
    meters: meters.optional(),
    tenantNewAddress: z.string().max(1000, '1000 caractères au plus.').nullable().optional()
  })
  .strict();
export type KeysHandoverInput = z.infer<typeof keysHandoverBodySchema>;

export const lockFinalStatementBodySchema = z
  .object({
    deductions: z
      .array(
        z
          .object({
            label: trimmedText(1, 200, 'Le motif de la retenue est obligatoire.'),
            amount: moneyPositive
          })
          .strict()
      )
      .max(50, '50 retenues au plus.')
      .optional()
  })
  .strict();
export type LockFinalStatementInput = z.infer<typeof lockFinalStatementBodySchema>;

export const depositRefundBodySchema = z
  .object({
    refundAmount: Money,
    forfeitAmount: Money,
    paidAt: Day,
    method: z.enum(DEPOSIT_REFUND_METHODS),
    reference: z.string().max(200, '200 caractères au plus.').nullable().optional()
  })
  .strict();
export type DepositRefundInput = z.infer<typeof depositRefundBodySchema>;

export const completeExitBodySchema = z.object({ note: note.nullable().optional() }).strict();
export type CompleteExitInput = z.infer<typeof completeExitBodySchema>;

export const cancelExitBodySchema = z
  .object({ reason: trimmedText(1, 1000, 'Le motif de l’annulation est obligatoire.') })
  .strict();
export type CancelExitInput = z.infer<typeof cancelExitBodySchema>;

/** Identifiant de chemin : non guid = 404, comme un objet d'une autre agence. */
export function parseUuidParam(value: unknown): string {
  const parsed = uuid.safeParse(value);
  if (!parsed.success) throw new NotFoundError('Ressource introuvable.');
  return parsed.data;
}

/** Code d'étape de chemin : inconnu = 404. */
export function parseStepCodeParam(value: unknown): LeaseExitStepCode {
  const parsed = z.nativeEnum(LeaseExitStepCode).safeParse(value);
  if (!parsed.success) throw new NotFoundError('Étape de sortie introuvable.');
  return parsed.data;
}
