/**
 * Schémas zod du contentieux (spec 053, lot 3, contracts.md §4).
 * Tous stricts : un champ inconnu = 400. Appelés par `.parse()` en tête de contrôleur.
 * Un identifiant de chemin mal formé = 404 (comme un objet d'une autre agence).
 */
import { z } from 'zod';
import { NotFoundError } from '../../../middleware/error-middleware';

const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/** Identifiant de chemin : mal formé = 404, jamais 400. */
export function parsePathId(value: unknown, label = 'Objet'): string {
  if (typeof value !== 'string' || !GUID.test(value)) {
    throw new NotFoundError(`${label} introuvable.`);
  }
  return value;
}

const uuid = z.string().regex(GUID, 'Identifiant invalide.');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.');
const instant = z.string().datetime({ message: 'Date et heure ISO 8601 attendues.' });
/** Montant : chaîne décimale à au plus 2 décimales (jamais un nombre JSON). */
const money = z.string().regex(/^\d{1,12}(\.\d{1,2})?$/, 'Montant attendu (ex. 150000 ou 150000.50).');
const positiveMoney = money.refine(v => Number(v) > 0, 'Le montant doit être supérieur à zéro.');
const optText = (max: number) => z.string().trim().max(max).nullable().optional();

export const LEGAL_REASONS = ['UNPAID_RENT', 'HOLDING_OVER', 'OTHER_BREACH', 'ABANDONMENT'] as const;
export const LEGAL_TRACKS = ['HABITATION', 'PROFESSIONAL', 'ABANDONMENT'] as const;
export const LEGAL_PHASES = ['AMICABLE', 'PRELIMINARY', 'JUDICIAL', 'ENFORCEMENT', 'CLOSING'] as const;
export const LEGAL_OUTCOMES = [
  'SETTLED',
  'PLAN_HONORED',
  'VOLUNTARY_DEPARTURE',
  'EVICTION_EXECUTED',
  'CLAIM_REJECTED',
  'ABANDONED',
  'IRRECOVERABLE'
] as const;
export const STEP_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE', 'NOT_APPLICABLE'] as const;
export const COST_NATURES = ['BAILIFF_FEES', 'LAWYER_FEES', 'COURT_FEES', 'STORAGE_FEES', 'OTHER'] as const;

/** Liste séparée par des virgules (`status=OPEN,CLOSED`) vers un tableau d'énumérations. */
const csvOf = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .string()
    .transform(v =>
      v
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
    )
    .pipe(z.array(z.enum(values)).min(1));

// ---------- Dossiers ----------

export const listLegalCasesQuerySchema = z
  .object({
    status: csvOf(['OPEN', 'CLOSED'] as const).optional(),
    phase: csvOf(LEGAL_PHASES).optional(),
    reason: csvOf(LEGAL_REASONS).optional(),
    leaseId: uuid.optional(),
    propertyId: z.string().min(1).max(64).optional(),
    ownerClientId: z.string().min(1).max(64).optional(),
    partnerId: uuid.optional(),
    search: z.string().trim().max(200).optional(),
    sort: z.enum(['nextDeadline', 'openedAt', 'currentClaim', 'reference']).optional(),
    order: z.enum(['asc', 'desc']).optional(),
    page: z.string().optional(),
    limit: z.string().optional()
  })
  .strict();
export type ListLegalCasesQuery = z.infer<typeof listLegalCasesQuerySchema>;

export const openLegalCaseSchema = z
  .object({
    reason: z.enum(LEGAL_REASONS),
    track: z.enum(LEGAL_TRACKS).optional(),
    sourceInstallmentId: uuid.nullable().optional(),
    bailiffPartnerId: uuid.nullable().optional(),
    lawyerPartnerId: uuid.nullable().optional(),
    note: optText(2000)
  })
  .strict();
export type OpenLegalCaseInput = z.infer<typeof openLegalCaseSchema>;

export const updateLegalCaseSchema = z
  .object({
    bailiffPartnerId: uuid.nullable().optional(),
    lawyerPartnerId: uuid.nullable().optional(),
    court: optText(200),
    docketNumber: optText(80),
    provisionRequestedAmount: money.nullable().optional(),
    provisionRequestedAt: day.nullable().optional(),
    provisionReceivedAmount: money.nullable().optional(),
    provisionReceivedAt: day.nullable().optional()
  })
  .strict();
export type UpdateLegalCaseInput = z.infer<typeof updateLegalCaseSchema>;

export const updateLegalStepSchema = z
  .object({
    status: z.enum(STEP_STATUSES),
    note: optText(4000),
    /** Validé ensuite par le `dataSchema` de l'étape (version du dossier). */
    data: z.record(z.string(), z.unknown()).nullable().optional(),
    doneAt: instant.optional()
  })
  .strict();
export type UpdateLegalStepInput = z.infer<typeof updateLegalStepSchema>;

export const ownerConsentSchema = z
  .object({
    status: z.enum(['GRANTED', 'REFUSED']),
    at: day,
    documentId: uuid.nullable().optional(),
    note: optText(1000)
  })
  .strict();
export type OwnerConsentInput = z.infer<typeof ownerConsentSchema>;

export const createHearingSchema = z
  .object({
    scheduledAt: instant,
    court: optText(200),
    chamber: optText(120),
    purpose: optText(500)
  })
  .strict();
export type CreateHearingInput = z.infer<typeof createHearingSchema>;

export const updateHearingSchema = z
  .object({
    result: z.enum(['PENDING', 'POSTPONED', 'DECIDED', 'STRUCK_OFF']).optional(),
    resultNote: optText(4000),
    scheduledAt: instant.optional(),
    /** Passe l'audience POSTPONED et crée la suivante. */
    postponeTo: instant.optional()
  })
  .strict();
export type UpdateHearingInput = z.infer<typeof updateHearingSchema>;

/** Frais : suivi seul (H8), aucune écriture comptable. */
export const legalCostSchema = z
  .object({
    nature: z.enum(COST_NATURES),
    label: z.string().trim().min(1).max(200),
    amount: positiveMoney,
    incurredOn: day,
    advancedBy: z.enum(['AGENCY', 'OWNER']),
    recoverableFromTenant: z.boolean().optional(),
    recoveredAmount: money.optional(),
    receiptDocumentId: uuid.nullable().optional()
  })
  .strict();
export type LegalCostInput = z.infer<typeof legalCostSchema>;

export const closeLegalCaseSchema = z
  .object({
    outcome: z.enum(LEGAL_OUTCOMES),
    closingNote: optText(4000),
    exitAction: z.enum(['OPEN_EXIT', 'COMPLETE_EXIT', 'NONE'])
  })
  .strict()
  .superRefine((v, ctx) => {
    if ((v.outcome === 'EVICTION_EXECUTED' || v.outcome === 'VOLUNTARY_DEPARTURE') && v.exitAction === 'NONE') {
      ctx.addIssue({
        code: 'custom',
        path: ['exitAction'],
        message: 'Un départ ou une expulsion exige d’ouvrir ou de terminer le dossier de sortie.'
      });
    }
  });
export type CloseLegalCaseInput = z.infer<typeof closeLegalCaseSchema>;

export const journalQuerySchema = z.object({ page: z.string().optional(), limit: z.string().optional() }).strict();

export const procedureReferenceQuerySchema = z
  .object({ version: z.string().trim().min(1).max(40).optional() })
  .strict();

// ---------- Échéancier amiable ----------

export const createPaymentPlanSchema = z
  .object({
    legalCaseId: uuid.nullable().optional(),
    startDate: day,
    graceDays: z.number().int().min(0).max(60).optional(),
    notes: optText(4000),
    lines: z
      .array(z.object({ dueDate: day, amount: positiveMoney }).strict())
      .min(1, 'Au moins une échéance.')
      .max(60, '60 échéances au plus.')
  })
  .strict()
  .superRefine((v, ctx) => {
    for (let i = 1; i < v.lines.length; i += 1) {
      if (v.lines[i].dueDate <= v.lines[i - 1].dueDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', i, 'dueDate'],
          message: 'Les dates doivent être strictement croissantes.'
        });
      }
    }
  });
export type CreatePaymentPlanInput = z.infer<typeof createPaymentPlanSchema>;

export const updatePaymentPlanSchema = z
  .object({
    status: z.literal('CANCELED').optional(),
    signedAt: day.nullable().optional(),
    notes: optText(4000)
  })
  .strict();
export type UpdatePaymentPlanInput = z.infer<typeof updatePaymentPlanSchema>;

// ---------- Intervenants ----------

export const listLegalPartnersQuerySchema = z
  .object({
    kind: z.enum(['BAILIFF', 'LAWYER', 'OTHER']).optional(),
    active: z.enum(['true', 'false', 'all']).optional(),
    search: z.string().trim().max(200).optional(),
    page: z.string().optional(),
    limit: z.string().optional()
  })
  .strict();
export type ListLegalPartnersQuery = z.infer<typeof listLegalPartnersQuerySchema>;

/** `POST` et `PATCH` partagent le même corps ; en `PATCH`, le service ne touche que les champs fournis. */
export const legalPartnerSchema = z
  .object({
    kind: z.enum(['BAILIFF', 'LAWYER', 'OTHER']),
    name: z.string().trim().min(1).max(200),
    contactName: optText(200),
    jurisdiction: optText(200),
    phone: optText(40),
    email: z.string().trim().max(254).email('Adresse e-mail invalide.').nullable().optional(),
    address: optText(500),
    notes: optText(4000),
    isActive: z.boolean().optional()
  })
  .strict();
export type LegalPartnerInput = z.infer<typeof legalPartnerSchema>;

// ---------- Indemnité d'occupation ----------

export const startOccupancyIndemnitySchema = z
  .object({ amount: positiveMoney.optional(), from: day.optional() })
  .strict();
export type StartOccupancyIndemnityInput = z.infer<typeof startOccupancyIndemnitySchema>;
