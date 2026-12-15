/**
 * Schémas zod stricts des routes « fins de bail » (spec 053, lot 1, contracts.md §1).
 * Tout champ inconnu est refusé (400). Les listes CSV et les jours viennent des
 * briques de `utils/list-query-schemas`.
 */
import { z } from 'zod';
import { emptyToUndefined, zCsvEnum, zDay, zId, zSearch } from '../../utils/list-query-schemas';

export const LEASE_ENDING_PERIODS = [
  '30d',
  '60d',
  '90d',
  'current_quarter',
  'next_quarter',
  'current_year',
  'custom'
] as const;
export const LEASE_ENDING_COUNTERS = [
  'overdue',
  'actionRequired',
  'tacitRenewalPlanned',
  'noticesInProgress',
  'exitsInProgress',
  'inLitigation'
] as const;
export const LEASE_ENDING_SORTS = [
  'priority',
  'endDate',
  'daysRemaining',
  'deadline',
  'leaseNumber',
  'property',
  'renter',
  'owner',
  'leaseType',
  'renewalMode',
  'situation',
  'balanceDue',
  'manager'
] as const;
export const LEASE_SITUATIONS = [
  'UPCOMING',
  'TACIT_RENEWAL_PLANNED',
  'NOTICE_IN_PROGRESS',
  'OVERDUE',
  'ENDED',
  'HOLDING_OVER',
  'EXIT_IN_PROGRESS',
  'IN_LITIGATION',
  'CLOSED',
  'OPEN_ENDED'
] as const;

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(emptyToUndefined, z.enum(values as unknown as [string, ...string[]]).optional()) as z.ZodType<
    T[number] | undefined,
    unknown
  >;

/** Identifiant utilisateur reçu en filtre : forme d'UUID exigée (sinon 400). */
const zGuidFilter = z.preprocess(emptyToUndefined, z.string().trim().guid().optional()) as z.ZodType<
  string | undefined,
  unknown
>;

const periodFields = {
  period: optionalEnum(LEASE_ENDING_PERIODS),
  from: zDay,
  to: zDay
};

export const listLeaseEndingsQuerySchema = z.strictObject({
  ...periodFields,
  counter: optionalEnum(LEASE_ENDING_COUNTERS),
  renewalMode: zCsvEnum(['TACIT', 'EXPRESS_AGREEMENT', 'NON_RENEWABLE', 'UNSET'] as const),
  leaseType: zCsvEnum(['HABITATION', 'PROFESSIONAL', 'OTHER'] as const),
  situation: zCsvEnum(LEASE_SITUATIONS),
  ownerClientId: zId,
  propertyId: zId,
  managerUserId: zGuidFilter,
  search: zSearch(),
  sort: optionalEnum(LEASE_ENDING_SORTS),
  order: optionalEnum(['asc', 'desc'] as const),
  // Validés par `parsePagination` (messages et plafonds communs).
  page: z.unknown().optional(),
  limit: z.unknown().optional()
});
export type ListLeaseEndingsQuery = z.output<typeof listLeaseEndingsQuerySchema>;

export const leaseEndingCountersQuerySchema = z.strictObject(periodFields);
export type LeaseEndingCountersQuery = z.output<typeof leaseEndingCountersQuerySchema>;

/** Id de chemin : une forme non-GUID vaut « introuvable » (404), jamais 400. */
export const leaseIdParamSchema = z.string().guid();

const LEASE_TYPES = ['HABITATION', 'PROFESSIONAL', 'OTHER'] as const;
const RENEWAL_MODES = ['TACIT', 'EXPRESS_AGREEMENT', 'NON_RENEWABLE'] as const;
const OWNER_INSTRUCTIONS = ['RENEW', 'REPOSSESS', 'AGENCY_DECIDES'] as const;

const bodyDay = z.string().refine(
  v => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
    const d = new Date(`${v}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  },
  { message: 'Date invalide (format attendu : aaaa-mm-jj).' }
);

export const updateEndingTermsBodySchema = z
  .strictObject({
    leaseType: z.enum(LEASE_TYPES).optional(),
    durationMonths: z.number().int().min(1).max(1200).nullable().optional(),
    renewalMode: z.enum(RENEWAL_MODES).nullable().optional(),
    renewalTermMonths: z.number().int().min(1).max(1200).nullable().optional(),
    landlordNoticeMonths: z.number().int().min(0).max(60).nullable().optional(),
    tenantNoticeMonths: z.number().int().min(0).max(60).nullable().optional(),
    terminationClause: z.boolean().optional(),
    operationStartDate: bodyDay.nullable().optional(),
    ownerInstruction: z
      .strictObject({
        value: z.enum(OWNER_INSTRUCTIONS),
        note: z.string().trim().max(1000).nullable().optional()
      })
      .nullable()
      .optional()
  })
  .refine(body => Object.values(body).some(v => v !== undefined), { message: 'Au moins un champ est requis.' });
export type UpdateEndingTermsBody = z.output<typeof updateEndingTermsBodySchema>;

export const bulkEndingTermsBodySchema = z.strictObject({
  leaseIds: z
    .array(z.string().guid())
    .min(1)
    .max(500)
    .refine(ids => new Set(ids).size === ids.length, { message: 'Les identifiants doivent être distincts.' }),
  renewalMode: z.enum(RENEWAL_MODES),
  renewalTermMonths: z.number().int().min(1).max(1200).nullable().optional()
});
export type BulkEndingTermsBody = z.output<typeof bulkEndingTermsBodySchema>;

export { leaseEndingSettingsSchema } from './settings';
