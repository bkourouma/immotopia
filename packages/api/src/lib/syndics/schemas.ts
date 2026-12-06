import { z } from 'zod';
import { dayEnd, dayStart, dayOrderRefinement, zCsvEnum, zDay, zSearch } from '../../utils/list-query-schemas';
import { checkPeriodBounds, periodBoundsFields } from './charge-allocation-schemas';
import { httpUrl } from '../safe-url';
import { unlessFieldsFailed } from '../zod-compat';
import { MAX_MONTHLY_PENALTY_RATE } from './finance-utils';

const uuidSchema = z.string().guid();

/**
 * Formulaires paramétrables : un champ facultatif envoyé vide ('' ou null, cas
 * d'un champ affiché mais laissé vide) vaut « absent » ; le défaut éventuel du
 * schéma s'applique alors. Le caractère obligatoire est contrôlé en amont par
 * le middleware `formFieldModes`, pas par zod.
 */
const blankAsAbsent = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(value => (value === '' || value === null ? undefined : value), schema);

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(20)
});

export const meetingsListQuerySchema = paginationQuerySchema
  .extend({
    status: zCsvEnum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const),
    type: zCsvEnum(['ORDINARY', 'EXTRAORDINARY'] as const),
    search: zSearch(),
    from: zDay,
    to: zDay,
    paginated: z.enum(['true']).optional()
  })
  .superRefine(dayOrderRefinement('from', 'to'));

export const dateRangeQuerySchema = z
  .object({
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional()
  })
  .refine(value => !value.from || !value.to || value.from <= value.to, {
    message: 'La date de debut doit etre inferieure ou egale a la date de fin'
  });

/**
 * `GET /syndics/:syndicId/lots?search=&limit=` : sans paramètre, la liste
 * complète (sélecteurs de lots des autres écrans). `limit` (1..50) sert aux
 * sélecteurs à recherche distante.
 */
export const syndicLotsQuerySchema = z.object({
  search: zSearch(),
  limit: z.preprocess(
    value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().int().min(1).max(50).optional()
  )
});
export type SyndicLotsQuery = z.infer<typeof syndicLotsQuerySchema>;

export const createSyndicateSchema = z.object({
  propertyId: z.string().guid().optional(),
  name: z
    .string()
    .min(1, 'Le nom de la copropriete est obligatoire')
    .max(200, 'Le nom de la copropriete ne doit pas depasser 200 caracteres'),
  address: z
    .string()
    .min(1, "L'adresse de la copropriete est obligatoire")
    .max(500, "L'adresse de la copropriete ne doit pas depasser 500 caracteres")
    .optional(),
  registrationNo: z.string().max(100, "Le numero d'immatriculation ne doit pas depasser 100 caracteres").optional(),
  fiscalYear: z.number().int().min(1).max(12).optional().default(1),
  syndicManagerId: blankAsAbsent(z.string().guid().optional()),
  cadastralReference: z.string().max(100, 'La reference cadastrale ne doit pas depasser 100 caracteres').optional(),
  totalLots: z.number().int().nonnegative().default(0),
  totalBuildings: z.number().int().positive().default(1),
  // H7 : total de reference des tantiemes (facultatif), compare a la somme des lots.
  totalGeneralShares: blankAsAbsent(z.number().int().positive().optional()),
  // Lot S1 : agence mandante (facultative) dont l'identite figure sur les documents.
  mandatingAgencyId: z.string().guid().nullable().optional()
});

export const updateSyndicateSchema = z
  .object({
    propertyId: z.string().guid().optional(),
    name: z
      .string()
      .min(1, 'Le nom de la copropriete est obligatoire')
      .max(200, 'Le nom de la copropriete ne doit pas depasser 200 caracteres')
      .optional(),
    address: z
      .string()
      .min(1, "L'adresse de la copropriete est obligatoire")
      .max(500, "L'adresse de la copropriete ne doit pas depasser 500 caracteres")
      .optional(),
    registrationNo: z
      .string()
      .max(100, "Le numero d'immatriculation ne doit pas depasser 100 caracteres")
      .nullable()
      .optional(),
    fiscalYear: z.number().int().min(1).max(12).optional(),
    syndicManagerId: z.string().guid().nullable().optional(),
    cadastralReference: z
      .string()
      .max(100, 'La reference cadastrale ne doit pas depasser 100 caracteres')
      .nullable()
      .optional(),
    totalLots: z.number().int().nonnegative().optional(),
    totalBuildings: z.number().int().positive().optional(),
    // H7 : null retire le total de reference.
    totalGeneralShares: z.number().int().positive().nullable().optional(),
    status: z.enum(['ACTIVE', 'IN_LIQUIDATION', 'IN_DISPUTE']).optional(),
    regulationDocUrl: httpUrl('Le lien du reglement doit etre une URL valide').nullable().optional(),
    // Lot S1 : null detache la copropriete de son mandant.
    mandatingAgencyId: z.string().guid().nullable().optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour'
  });

export const createLotSchema = z.object({
  syndicateId: z.string().guid(),
  // Facultatif : un lot de copropriete (parking, cave...) peut exister sans
  // bien lie, cree directement au niveau de la copropriete (voir le modele
  // Prisma SyndicateLot.propertyId, deja optionnel, et
  // docs/recette/SCENARIO_SYNDIC_ABONNEMENT.md, MC1). Seuls les lots
  // principaux (Appartement, Bureau, Commercial) comptent dans le quota de
  // lots, que le bien soit renseigne ou non (voir lot-registry-service.ts).
  propertyId: blankAsAbsent(z.string().guid().optional()),
  coownerId: z.string().guid().optional(),
  lotNumber: z.string().trim().min(1, 'Le numero de lot est obligatoire'),
  lotType: z.enum(['APARTMENT', 'PARKING', 'CELLAR', 'OFFICE', 'COMMERCIAL', 'OTHER']),
  // 0 accepte : un lot sans tantieme est exclu de la cle de repartition (BUG-078).
  tantiemes: z.number().nonnegative(),
  surface: z.number().positive().optional(),
  floor: z.number().int().optional(),
  // Tantiemes speciaux saisis (ex. ascenseur) : la valeur saisie est
  // enregistree telle quelle ; vide ou null = aucun tantieme special.
  specialShares: z.number().int().positive().nullable().optional(),
  // « Proprietaire depuis le » (date ISO ou AAAA-MM-JJ).
  ownerSince: z.coerce.date().nullable().optional(),
  // Ancien contrat : sans `specialShares`, `true` recopie les tantiemes generaux.
  isParkingIncluded: z.boolean().optional().default(false)
});

export const importLotsFromPropertiesSchema = z.object({
  propertyIds: z.array(uuidSchema).min(1, 'Au moins une propriete doit etre selectionnee')
});

export const updateLotSchema = z
  .object({
    propertyId: z.string().guid().nullable().optional(),
    coownerId: z.string().guid().nullable().optional(),
    lotNumber: z.string().trim().min(1, 'Le numero de lot est obligatoire').optional(),
    lotType: z.enum(['APARTMENT', 'PARKING', 'CELLAR', 'OFFICE', 'COMMERCIAL', 'OTHER']).optional(),
    tantiemes: z.number().nonnegative().optional(),
    surface: z.number().positive().nullable().optional(),
    floor: z.number().int().nullable().optional(),
    specialShares: z.number().int().positive().nullable().optional(),
    ownerSince: z.coerce.date().nullable().optional(),
    isParkingIncluded: z.boolean().optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour du lot'
  });

export const createChargeCallSchema = z
  .object({
    syndicateId: z.string().guid(),
    lotId: z.string().guid().optional(),
    lotIds: z.array(z.string().guid()).optional(),
    applyToAllLots: z.boolean().optional().default(false),
    period: z.string().min(1, 'La periode est obligatoire'),
    // Lot S2 : bornes facultatives ; deduites du libelle quand elles manquent.
    ...periodBoundsFields,
    // Sans `allocationMethod` : montant PAR LOT (comportement historique).
    // SHARES et EQUAL : TOTAL a repartir. BY_LOT_TYPE : ignore (le total vient du bareme).
    amount: z.number().positive('Le montant doit etre strictement positif').optional(),
    // Mode de repartition entre les lots (menu lot 2) ; absent = montant par lot identique.
    allocationMethod: z.enum(['SHARES', 'BY_LOT_TYPE', 'EQUAL']).optional(),
    currency: z.string().default('XOF'),
    dueDate: z.coerce.date(),
    // Appel verse en entier a ce fonds (appel de fonds travaux).
    fundId: z.string().guid().nullable().optional(),
    isRecurring: z.boolean().optional().default(false),
    recurrenceFrequency: z.enum(['MONTHLY', 'QUARTERLY', 'ANNUAL']).optional(),
    recurrenceCount: z.number().int().min(1).max(24).optional()
  })
  .superRefine(
    (value, ctx) => {
      checkPeriodBounds(value, ctx);
      if (value.allocationMethod !== 'BY_LOT_TYPE' && value.amount === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: value.allocationMethod
            ? 'Le montant total a repartir est obligatoire pour ce mode de repartition'
            : 'Le montant est obligatoire',
          path: ['amount']
        });
      }
      if (!value.applyToAllLots && !value.lotId && (!value.lotIds || value.lotIds.length === 0)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Selectionnez un lot, plusieurs lots ou tous les lots',
          path: ['lotId']
        });
      }

      if (value.isRecurring && !value.recurrenceFrequency) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'La frequence de recurrence est obligatoire',
          path: ['recurrenceFrequency']
        });
      }
    },
    // Comme zod 3 : pas de raffinement tant qu'une borne n'a pas été transformée en `Date`.
    { when: unlessFieldsFailed('periodStart', 'periodEnd') }
  );

export const createChargePaymentSchema = z.object({
  chargeCallId: z.string().guid(),
  amount: z.number().positive(),
  paidAt: z.coerce.date(),
  method: z.string().optional(),
  reference: z.string().optional()
});

export const createMeetingSchema = z.object({
  syndicateId: z.string().guid(),
  type: z.enum(['ORDINARY', 'EXTRAORDINARY']),
  scheduledAt: z.coerce.date(),
  startTime: blankAsAbsent(z.coerce.date().optional()),
  endTime: blankAsAbsent(z.coerce.date().optional()),
  location: z.string().optional(),
  /** Envoi de la convocation a la creation : non par defaut (decision metier QA2). */
  sendConvocation: z.boolean().default(false)
});

export const meetingStatusSchema = z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);

/** URL de visioconference : https uniquement, 2 000 caracteres au plus (spec 043, D10). */
export const videoConferenceUrlSchema = z
  .string()
  .trim()
  .max(2000, "L'URL de visioconférence est trop longue (2 000 caractères au plus)")
  .refine(value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname.length > 0;
    } catch {
      return false;
    }
  }, "L'URL de visioconférence doit commencer par https://");

export const updateMeetingSchema = z
  .object({
    startTime: z.coerce.date().nullable().optional(),
    endTime: z.coerce.date().nullable().optional(),
    location: z.string().nullable().optional(),
    // `null` ou chaine vide efface l'URL.
    videoConferenceUrl: z.union([videoConferenceUrlSchema, z.literal('').transform(() => null), z.null()]).optional(),
    // Transition de statut (ouverture, cloture, annulation) : la coherence de la
    // transition est controlee par le service, qui repond 409 sinon.
    status: meetingStatusSchema.optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour de l assemblee'
  });

export const createResolutionSchema = z.object({
  meetingId: z.string().guid(),
  title: z.string().min(1, 'Le titre de la resolution est obligatoire'),
  description: z.string().optional(),
  majorityRule: z.string().optional()
});

export const createMeetingProxySchema = z.object({
  meetingId: z.string().guid(),
  grantorContactId: z.string().min(1, 'Le mandant est obligatoire'),
  representativeContactId: z.string().min(1, 'Le mandataire est obligatoire')
});

export const castVoteSchema = z.object({
  resolutionId: z.string().guid(),
  lotId: z.string().guid(),
  vote: z.enum(['FOR', 'AGAINST', 'ABSTAIN'])
});

export const createAgendaItemSchema = z.object({
  meetingId: z.string().guid(),
  title: z.string().min(1, "Le titre du point d'ordre du jour est obligatoire"),
  orderIndex: z.number().int().positive().optional(),
  discussions: z.array(z.string().min(1)).optional().default([])
});

export const updateAgendaItemSchema = z
  .object({
    title: z.string().min(1, "Le titre du point d'ordre du jour est obligatoire").optional(),
    orderIndex: z.number().int().positive().optional(),
    discussions: z.array(z.string().min(1)).optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: "Au moins un champ doit etre fourni pour la mise a jour du point d'ordre du jour"
  });

export const createServiceProviderSchema = z.object({
  name: z.string().trim().min(1, 'Le nom du prestataire est obligatoire'),
  specialty: blankAsAbsent(z.string().min(1).optional()),
  email: blankAsAbsent(z.string().email("L'email du prestataire doit etre valide").optional()),
  phone: z.string().optional()
});

export const updateServiceProviderSchema = z
  .object({
    name: z.string().trim().min(1, 'Le nom du prestataire est obligatoire').optional(),
    specialty: z.string().nullable().optional(),
    email: z.string().email("L'email du prestataire doit etre valide").nullable().optional(),
    phone: z.string().nullable().optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour du prestataire'
  });

export const createContractSchema = z.object({
  syndicateId: z.string().guid(),
  providerId: z.string().guid(),
  nature: z.string().min(1, 'La nature du contrat est obligatoire'),
  startDate: z.coerce.date(),
  endDate: blankAsAbsent(z.coerce.date().optional()),
  annualAmount: blankAsAbsent(z.number().positive().optional()),
  currency: blankAsAbsent(z.string().default('XOF')),
  renewalAlertDays: blankAsAbsent(z.number().int().nonnegative().default(30))
});

const documentTypeSchema = z.enum([
  'REGULATION',
  'GENERAL_MEETING_MINUTES',
  'DIAGNOSTIC',
  'INSURANCE',
  'BUDGET',
  'OTHER'
]);

/** Booléen venu d'un JSON ou d'un multipart/form-data ('true' / 'false'). */
const formBooleanSchema = z.preprocess(value => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
  }
  return value;
}, z.boolean());

export const createDocumentSchema = z.object({
  syndicateId: z.string().guid(),
  title: z.string().min(1, 'Le titre du document est obligatoire'),
  type: documentTypeSchema,
  fileUrl: httpUrl('Le lien du document doit etre une URL valide').optional(),
  expiresAt: blankAsAbsent(z.coerce.date().optional()),
  // Absent : le défaut dépend du type (règlement et PV d'AG visibles), voir queries.ts.
  visibleToCoOwners: blankAsAbsent(formBooleanSchema.optional())
});

export const updateDocumentSchema = z
  .object({
    title: z.string().trim().min(1, 'Le titre du document est obligatoire').optional(),
    type: documentTypeSchema.optional(),
    visibleToCoOwners: formBooleanSchema.optional()
  })
  .refine(value => Object.values(value).some(field => field !== undefined), {
    message: 'Aucune modification fournie'
  });

export const createLotTenantAssignmentSchema = z
  .object({
    tenantId: uuidSchema,
    startDate: z.coerce.date(),
    endDate: blankAsAbsent(z.coerce.date().optional()),
    leaseId: blankAsAbsent(uuidSchema.optional()),
    notes: z.string().optional()
  })
  // Une affectation ne se termine pas avant d'avoir commencé.
  .refine(value => !value.endDate || value.endDate >= value.startDate, {
    message: 'La date de fin doit etre posterieure ou egale a la date de debut',
    path: ['endDate']
  });

export const linkMaintenanceRequestSchema = z.object({
  maintenanceRequestId: uuidSchema,
  lotId: uuidSchema.optional(),
  isCommonArea: z.boolean().optional().default(false),
  costImputation: z.enum(['SYNDICATE', 'LOT_OWNER', 'LOT_TENANT', 'MIXED']).optional().default('SYNDICATE'),
  imputationDetail: z.string().optional()
});

export const linkMaintenanceContractSchema = z.object({
  maintenanceContractId: uuidSchema,
  scope: z.string().optional(),
  budgetLineItemId: uuidSchema.optional()
});

export const updateContractSchema = z
  .object({
    providerId: z.string().guid().optional(),
    nature: z.string().min(1, 'La nature du contrat est obligatoire').optional(),
    startDate: z.coerce.date().optional(),
    endDate: z.coerce.date().nullable().optional(),
    annualAmount: z.number().positive().nullable().optional(),
    currency: z.string().optional(),
    renewalAlertDays: z.number().int().nonnegative().optional(),
    status: z.enum(['ACTIVE', 'EXPIRED', 'TERMINATED']).optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour du contrat'
  });

export const createChargeCallBatchSchema = z
  .object({
    syndicateId: uuidSchema,
    label: z.string().min(1, 'Le libelle du batch est obligatoire'),
    period: z.string().min(1, 'La periode est obligatoire'),
    ...periodBoundsFields,
    dueDate: z.coerce.date(),
    batchType: z.enum(['REGULAR', 'EXCEPTIONAL']),
    budgetId: uuidSchema.optional(),
    totalAmount: z.number().positive(),
    currency: z.string().default('XOF')
  })
  .superRefine(checkPeriodBounds, { when: unlessFieldsFailed('periodStart', 'periodEnd') });

export const createReminderSchema = z.object({
  chargeCallId: uuidSchema,
  lotId: uuidSchema,
  reminderLevel: z.number().int().min(1).max(4),
  sentAt: z.coerce.date(),
  channel: z.enum(['EMAIL', 'SMS', 'WHATSAPP', 'PUSH']),
  status: z.enum(['SENT', 'DELIVERED', 'FAILED']),
  responseAction: z.string().optional()
});

export const createPenaltySchema = z.object({
  chargeCallId: uuidSchema,
  lotId: uuidSchema,
  daysLate: z.number().int().nonnegative(),
  penaltyRate: z.number().positive(),
  penaltyAmount: z.number().nonnegative(),
  appliedAt: z.coerce.date(),
  waived: z.boolean().optional().default(false),
  waivedReason: z.string().optional()
});

export const createPaymentScheduleSchema = z.object({
  chargeCallId: uuidSchema,
  lotId: uuidSchema,
  agreedAt: z.coerce.date(),
  totalAmount: z.number().positive(),
  instalments: z
    .array(
      z.object({
        dueDate: z.coerce.date(),
        amount: z.number().positive()
      })
    )
    .min(1, 'Au moins une echeance est requise')
});

export const createBudgetSchema = z.object({
  syndicateId: uuidSchema,
  fiscalYear: z.number().int().min(2000),
  label: z.string().min(1),
  // Optionnel : le total est la somme des lignes ; un total fourni doit lui etre egal (422 sinon).
  totalAmount: z.number().positive().optional(),
  currency: z.string().default('XOF'),
  lines: z
    .array(
      z.object({
        category: z.string().min(1),
        description: z.string().min(1),
        amountForecast: z.number().positive(),
        distributionKey: z.enum(['GENERAL_SHARES', 'SPECIAL_SHARES', 'EQUAL', 'MANUAL']),
        accountId: uuidSchema.optional(),
        // Fonds alimente par ce poste, au prorata de chaque paiement.
        fundId: uuidSchema.nullable().optional()
      })
    )
    .min(1, 'Au moins une ligne budgetaire est requise')
});

export const updateBudgetSchema = z
  .object({
    label: z.string().min(1).optional(),
    status: z.enum(['DRAFT', 'APPROVED', 'REVISED', 'CLOSED']).optional(),
    approvedByResolutionId: uuidSchema.nullable().optional(),
    totalAmount: z.number().positive().optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour du budget'
  });

export const generateBudgetChargeCallsSchema = z
  .object({
    label: z.string().min(1, 'Le libelle du batch est obligatoire'),
    period: z.string().min(1, 'La periode est obligatoire'),
    ...periodBoundsFields,
    dueDate: z.coerce.date(),
    batchType: z.enum(['REGULAR', 'EXCEPTIONAL']),
    // Absente : devise du budget. Fournie : doit etre celle du budget.
    currency: z.string().optional(),
    // Lot S4 : quote-part annuelle divisee par le nombre de periodes (defaut 1 = annee entiere).
    periodsPerYear: z
      .number()
      .int()
      .refine(value => [1, 2, 4, 12].includes(value), 'Nombre de periodes par an attendu : 1, 2, 4 ou 12')
      .default(1),
    periodIndex: z.number().int().min(1).max(12).optional()
  })
  .superRefine(
    (value, ctx) => {
      checkPeriodBounds(value, ctx);
      if (value.periodsPerYear === 1 && /^\d{4}-\d{2}$/.test(value.period.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            "Pour un appel annuel (1 période par an), la période doit être l'année (AAAA), pas un mois (AAAA-MM).",
          path: ['period']
        });
      }
      if (value.periodIndex !== undefined && value.periodIndex > value.periodsPerYear) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Le rang de la periode depasse le nombre de periodes par an',
          path: ['periodIndex']
        });
      }
    },
    { when: unlessFieldsFailed('periodStart', 'periodEnd') }
  );

export const budgetListQuerySchema = z.object({
  fiscalYear: z.coerce.number().int().min(2000).optional(),
  status: z.enum(['DRAFT', 'APPROVED', 'REVISED', 'CLOSED']).optional()
});

export const createJournalEntrySchema = z
  .object({
    journalId: uuidSchema,
    entryDate: z.coerce.date(),
    reference: z.string().min(1),
    description: z.string().min(1),
    sourceType: z.enum(['CHARGE_PAYMENT', 'MANUAL', 'PENALTY', 'FUND']),
    sourceId: z.string().optional(),
    lines: z
      .array(
        z.object({
          accountId: uuidSchema,
          lotId: uuidSchema.optional(),
          debit: z.number().nonnegative().default(0),
          credit: z.number().nonnegative().default(0),
          label: z.string().min(1)
        })
      )
      .min(2, 'Une ecriture doit contenir au moins 2 lignes')
  })
  .refine(value => value.lines.some(line => (line.debit ?? 0) > 0), {
    message: 'Au moins une ligne debit > 0 est requise'
  })
  .refine(value => value.lines.some(line => (line.credit ?? 0) > 0), {
    message: 'Au moins une ligne credit > 0 est requise'
  });

export const createIncidentSchema = z.object({
  syndicateId: uuidSchema,
  reportedByContactId: uuidSchema,
  lotId: blankAsAbsent(uuidSchema.optional()),
  assetId: uuidSchema.optional(),
  incidentType: z.enum(['BREAKDOWN', 'LEAK', 'VANDALISM', 'SAFETY', 'OTHER']),
  description: z.string().min(1),
  urgency: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  reportedAt: z.coerce.date().optional()
});

export const createIncidentImputationSchema = z.object({
  incidentId: uuidSchema,
  imputationType: z.enum(['SYNDICATE_BUDGET', 'INSURANCE', 'LOT_OWNER', 'THIRD_PARTY']),
  amount: z.number().positive(),
  currency: z.string().default('XOF'),
  budgetLineId: blankAsAbsent(uuidSchema.optional()),
  lotId: blankAsAbsent(uuidSchema.optional()),
  contractId: blankAsAbsent(uuidSchema.optional()),
  notes: z.string().optional()
});

export const updateIncidentSchema = z
  .object({
    status: z.enum(['REPORTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
    providerId: uuidSchema.nullable().optional(),
    resolvedAt: z.coerce.date().nullable().optional(),
    description: z.string().min(1).optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour de l incident'
  });

export const createLotOwnerProfileSchema = z
  .object({
    lotId: uuidSchema,
    contactId: uuidSchema,
    ownershipPercentage: z.number().positive().max(100),
    ownedSince: z.coerce.date(),
    ownedUntil: z.coerce.date().optional(),
    portalAccessEnabled: z.boolean().optional().default(false),
    notificationPrefs: z.record(z.string(), z.any()).optional(),
    isActive: z.boolean().optional().default(true),
    previousOwnersHandling: z.enum(['CLOSE', 'KEEP']).optional()
  })
  // Un propriétaire ne cesse pas de l'être avant de l'être devenu.
  .refine(value => !value.ownedUntil || value.ownedUntil >= value.ownedSince, {
    message: 'La date de fin de propriete doit etre posterieure ou egale a la date de debut',
    path: ['ownedUntil']
  });

export const updateLotOwnerProfileSchema = z
  .object({
    ownershipPercentage: z.number().positive().max(100).optional(),
    ownedSince: z.coerce.date().optional(),
    ownedUntil: z.coerce.date().nullable().optional(),
    portalAccessEnabled: z.boolean().optional(),
    notificationPrefs: z.record(z.string(), z.any()).nullable().optional(),
    isActive: z.boolean().optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour du profil proprietaire'
  });

export const createLotTenantProfileSchema = z
  .object({
    lotId: uuidSchema,
    contactId: uuidSchema,
    leaseId: uuidSchema.optional(),
    tenantSince: z.coerce.date(),
    tenantUntil: z.coerce.date().optional(),
    chargesBilledToTenant: z.boolean().optional().default(false),
    isCurrent: z.boolean().optional().default(true)
  })
  // Un locataire ne sort pas avant d'être entré.
  .refine(value => !value.tenantUntil || value.tenantUntil >= value.tenantSince, {
    message: "La date de sortie doit etre posterieure ou egale a la date d'entree",
    path: ['tenantUntil']
  });

/** `?lotId=` des listes de profils : un uuid (sinon 400 plutôt qu'une erreur de base). */
export const profileLotFilterQuerySchema = z.object({
  lotId: z.preprocess(value => (value === '' ? undefined : value), uuidSchema.optional())
});

/** `?status=` de la liste des incidents. */
export const incidentListQuerySchema = z.object({
  status: z.preprocess(
    value => (value === '' ? undefined : value),
    z.enum(['REPORTED', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional()
  )
});

export const updateLotTenantProfileSchema = z
  .object({
    leaseId: uuidSchema.nullable().optional(),
    tenantSince: z.coerce.date().optional(),
    tenantUntil: z.coerce.date().nullable().optional(),
    chargesBilledToTenant: z.boolean().optional(),
    isCurrent: z.boolean().optional()
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ doit etre fourni pour la mise a jour du profil locataire'
  });

export const createManualReminderSchema = z.object({
  reminderLevel: z.number().int().min(1).max(4).optional().default(1),
  channel: blankAsAbsent(z.enum(['EMAIL', 'SMS', 'WHATSAPP', 'PUSH']).optional().default('EMAIL')),
  sentAt: z.coerce.date().optional(),
  status: z.enum(['SENT', 'DELIVERED', 'FAILED']).optional().default('SENT'),
  responseAction: z.string().optional()
});

export const createPenaltyRequestSchema = z.object({
  daysLate: blankAsAbsent(z.number().int().nonnegative().optional()),
  // Taux MENSUEL en %, plafonne (BUG-053).
  penaltyRate: z.number().positive().max(MAX_MONTHLY_PENALTY_RATE),
  penaltyAmount: z.number().positive().optional(),
  appliedAt: z.coerce.date().optional(),
  waived: z.boolean().optional().default(false),
  waivedReason: z.string().optional()
});

export const waivePenaltySchema = z.object({
  waivedReason: z.string().min(1, 'Le motif de remise est obligatoire')
});

export const createScheduleRequestSchema = z.object({
  agreedAt: blankAsAbsent(z.coerce.date().optional()),
  totalAmount: z.number().positive(),
  instalments: z
    .array(
      z.object({
        dueDate: z.coerce.date(),
        amount: z.number().positive()
      })
    )
    .min(1, 'Au moins une echeance est requise')
});

export const createChartOfAccountSchema = z.object({
  accountNumber: z.string().min(1, 'Le numero de compte est obligatoire'),
  accountName: z.string().min(1, 'Le nom de compte est obligatoire'),
  accountClass: z.number().int().min(1).max(9),
  accountType: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']),
  isAuxiliary: z.boolean().optional().default(false),
  parentAccountId: uuidSchema.nullable().optional()
});

export const createAccountingJournalSchema = z.object({
  journalType: z.enum(['GENERAL', 'BANK', 'CASH', 'CHARGES']),
  label: z.string().min(1, 'Le libelle du journal est obligatoire'),
  code: z.string().min(1, 'Le code du journal est obligatoire'),
  fiscalYear: z.number().int().min(2000)
});

export const lockJournalEntrySchema = z.object({
  lock: z.literal(true).default(true)
});

/**
 * Borne du releve : un jour seul (aaaa-mm-jj) vaut debut (`from`) ou fin INCLUSIVE (`to`) de
 * ce jour, comme les listes du compte ; un horodatage complet reste pris tel quel. Vide = absente.
 */
const statementBound = (edge: 'start' | 'end') =>
  z.preprocess(raw => {
    if (typeof raw === 'string') {
      const value = raw.trim();
      if (value === '') return undefined;
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const date = new Date(`${value}T${edge === 'start' ? '00:00:00.000' : '23:59:59.999'}Z`);
        // Controle aller-retour : 2026-02-31 deviendrait 2026-03-03 ; un jour impossible reste refuse.
        return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? 'invalid' : date;
      }
    }
    return raw;
  }, z.coerce.date().optional());

export const ownerAccountStatementQuerySchema = z
  .object({
    from: statementBound('start'),
    to: statementBound('end')
  })
  .refine(value => !value.from || !value.to || value.from <= value.to, {
    message: 'La date de debut doit etre inferieure ou egale a la date de fin'
  });

// --- Criteres de recherche serveur des listes (recouvrement, appels, compte lot) ---

/** Une valeur repetee dans la query (?a=1&a=2) est jointe par des virgules. */
const queryText = (raw: unknown) => (Array.isArray(raw) ? raw.join(',') : raw);

/** Parametre optionnel : une chaine vide est traitee comme absente. */
const optionalQuery = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(raw => {
    const value = queryText(raw);
    return typeof value === 'string' && value.trim() === '' ? undefined : value;
  }, schema.optional());

/** Recherche libre : rognee, 1 a 100 caracteres. */
const searchQuery = optionalQuery(z.string().trim().min(1).max(100));

/** Liste de valeurs d'enum separees par des virgules (une seule valeur reste valide). */
const csvEnumQuery = <E extends z.ZodEnum>(values: E) =>
  optionalQuery(
    z
      .string()
      .transform(raw =>
        raw
          .split(',')
          .map(part => part.trim())
          .filter(Boolean)
      )
      .pipe(z.array(values).min(1).max(values.options.length) as z.ZodType<z.output<E>[], string[]>)
  );

// Jour aaaa-mm-jj RÉEL (2026-02-31 et 2026-13-45 → 400) : `from` = début du jour,
// `to` = fin du jour INCLUSIVE (23:59:59.999), cf. utils/list-query-schemas.
const fromDayQuery = z.preprocess(queryText, zDay).transform(day => (day ? dayStart(day) : undefined));
const toDayQuery = z.preprocess(queryText, zDay).transform(day => (day ? dayEnd(day) : undefined));

const checkDateOrder = (value: { from?: Date; to?: Date }) => !value.from || !value.to || value.from <= value.to;
// Message relayé par le middleware d'erreurs (traduit à la requête) ; marqueur = extraction i18n.
// @i18n-keys
const dateOrderMessage = { message: 'La date de début doit être antérieure ou égale à la date de fin.' };
// `from` / `to` portent une transformation : si l'un est refusé, il garde sa valeur brute et la comparaison n'a pas de sens.
const dateOrderRefine = { ...dateOrderMessage, when: unlessFieldsFailed('from', 'to') };

export const paymentReminderListQuerySchema = z
  .object({
    search: searchQuery,
    status: csvEnumQuery(z.enum(['SENT', 'DELIVERED', 'FAILED'])),
    channel: csvEnumQuery(z.enum(['EMAIL', 'SMS', 'WHATSAPP', 'PUSH'])),
    level: optionalQuery(z.coerce.number().int().min(1).max(1000)),
    from: fromDayQuery,
    to: toDayQuery,
    lotId: optionalQuery(z.string().guid())
  })
  .refine(checkDateOrder, dateOrderRefine);

export const latePenaltyListQuerySchema = z.object({
  search: searchQuery,
  waived: optionalQuery(z.enum(['true', 'false']).transform(value => value === 'true')),
  lotId: optionalQuery(z.string().guid())
});

export const paymentScheduleListQuerySchema = z.object({
  search: searchQuery,
  status: csvEnumQuery(z.enum(['ACTIVE', 'COMPLETED', 'DEFAULTED'])),
  lotId: optionalQuery(z.string().guid())
});

export const chargeCallListQuerySchema = z.object({
  search: searchQuery,
  lotId: optionalQuery(z.string().guid()),
  status: csvEnumQuery(z.enum(['PENDING', 'PARTIAL', 'PAID', 'OVERDUE'])),
  period: optionalQuery(z.string().trim().min(1).max(100)),
  // Un identifiant d'un autre syndic ou d'une autre agence ne ramène aucun appel : la requête reste bornée à la copropriété.
  budgetId: optionalQuery(z.string().guid()),
  fundId: optionalQuery(z.string().guid())
});

/** `GET .../charges/batch?status=&period=` : un statut inconnu est refuse (400) au lieu d'atteindre Prisma (500). */
export const chargeCallBatchListQuerySchema = z.object({
  status: optionalQuery(z.enum(['DRAFT', 'SENT', 'CLOSED'])),
  period: optionalQuery(z.string().trim().min(1).max(100))
});

export const ownerAccountTransactionListQuerySchema = z
  .object({
    from: fromDayQuery,
    to: toDayQuery,
    type: csvEnumQuery(z.enum(['CHARGE_CALL', 'PAYMENT', 'PENALTY', 'WAIVER', 'ADJUSTMENT', 'FUND_TRANSFER'])),
    search: searchQuery
  })
  .refine(checkDateOrder, dateOrderRefine);

export const createOwnerAccountAdjustmentSchema = z.object({
  direction: z.enum(['DEBIT', 'CREDIT']),
  amount: z.number().positive(),
  label: z.string().min(1, 'Le libelle est obligatoire'),
  reference: z.string().optional(),
  transactionDate: z.coerce.date().optional()
});

// FR-013 : fonds financiers de la copropriete (SyndicateFund).
export const createSyndicateFundSchema = z.object({
  name: z.string().min(1, 'Le nom du fonds est obligatoire'),
  initialBalance: z.number().nonnegative().optional().default(0),
  currency: z.string().min(1).optional().default('XOF')
});

export const renameSyndicateFundSchema = z.object({
  name: z.string().min(1, 'Le nom du fonds est obligatoire')
});

export const adjustSyndicateFundBalanceSchema = z.object({
  direction: z.enum(['CREDIT', 'DEBIT']),
  amount: z.number().positive(),
  reason: z.string().min(1, 'Le motif de l ajustement est obligatoire'),
  // EXPENSE : depense payee par le fonds (toujours un debit).
  kind: z.enum(['ADJUSTMENT', 'EXPENSE']).optional().default('ADJUSTMENT')
});

// Affectation d'un appel ou d'un poste de budget a un fonds ; null la retire.
export const assignFundSchema = z
  .object({
    fundId: uuidSchema.nullable()
  })
  .strict();

export type CreateSyndicateInput = z.infer<typeof createSyndicateSchema>;
export type UpdateSyndicateInput = z.infer<typeof updateSyndicateSchema>;
export type CreateLotInput = z.infer<typeof createLotSchema>;
export type ImportLotsFromPropertiesInput = z.infer<typeof importLotsFromPropertiesSchema>;
export type UpdateLotInput = z.infer<typeof updateLotSchema>;
export type CreateChargeCallInput = z.infer<typeof createChargeCallSchema>;
export type CreateChargePaymentInput = z.infer<typeof createChargePaymentSchema>;
export type CreateMeetingInput = z.infer<typeof createMeetingSchema>;
export type UpdateMeetingInput = z.infer<typeof updateMeetingSchema>;
export type CreateResolutionInput = z.infer<typeof createResolutionSchema>;
export type CastVoteInput = z.infer<typeof castVoteSchema>;
export type CreateMeetingProxyInput = z.infer<typeof createMeetingProxySchema>;
export type CreateAgendaItemInput = z.infer<typeof createAgendaItemSchema>;
export type UpdateAgendaItemInput = z.infer<typeof updateAgendaItemSchema>;
export type CreateServiceProviderInput = z.infer<typeof createServiceProviderSchema>;
export type UpdateServiceProviderInput = z.infer<typeof updateServiceProviderSchema>;
export type CreateContractInput = z.infer<typeof createContractSchema>;
export type CreateDocumentInput = z.infer<typeof createDocumentSchema>;
export type UpdateDocumentInput = z.infer<typeof updateDocumentSchema>;
export type CreateLotTenantAssignmentInput = z.infer<typeof createLotTenantAssignmentSchema>;
export type LinkMaintenanceRequestInput = z.infer<typeof linkMaintenanceRequestSchema>;
export type LinkMaintenanceContractInput = z.infer<typeof linkMaintenanceContractSchema>;
export type UpdateContractInput = z.infer<typeof updateContractSchema>;
export type PaginationQueryInput = z.infer<typeof paginationQuerySchema>;
export type DateRangeQueryInput = z.infer<typeof dateRangeQuerySchema>;
export type CreateChargeCallBatchInput = z.infer<typeof createChargeCallBatchSchema>;
export type CreateReminderInput = z.infer<typeof createReminderSchema>;
export type CreatePenaltyInput = z.infer<typeof createPenaltySchema>;
export type CreatePaymentScheduleInput = z.infer<typeof createPaymentScheduleSchema>;
export type CreateBudgetInput = z.infer<typeof createBudgetSchema>;
export type UpdateBudgetInput = z.infer<typeof updateBudgetSchema>;
export type GenerateBudgetChargeCallsInput = z.infer<typeof generateBudgetChargeCallsSchema>;
export type BudgetListQueryInput = z.infer<typeof budgetListQuerySchema>;
export type CreateJournalEntryInput = z.infer<typeof createJournalEntrySchema>;
export type CreateIncidentInput = z.infer<typeof createIncidentSchema>;
export type CreateIncidentImputationInput = z.infer<typeof createIncidentImputationSchema>;
export type UpdateIncidentInput = z.infer<typeof updateIncidentSchema>;
export type CreateLotOwnerProfileInput = z.infer<typeof createLotOwnerProfileSchema>;
export type UpdateLotOwnerProfileInput = z.infer<typeof updateLotOwnerProfileSchema>;
export type CreateLotTenantProfileInput = z.infer<typeof createLotTenantProfileSchema>;
export type UpdateLotTenantProfileInput = z.infer<typeof updateLotTenantProfileSchema>;
export type CreateManualReminderInput = z.infer<typeof createManualReminderSchema>;
export type CreatePenaltyRequestInput = z.infer<typeof createPenaltyRequestSchema>;
export type WaivePenaltyInput = z.infer<typeof waivePenaltySchema>;
export type CreateScheduleRequestInput = z.infer<typeof createScheduleRequestSchema>;
export type CreateChartOfAccountInput = z.infer<typeof createChartOfAccountSchema>;
export type CreateAccountingJournalInput = z.infer<typeof createAccountingJournalSchema>;
export type LockJournalEntryInput = z.infer<typeof lockJournalEntrySchema>;
export type OwnerAccountStatementQueryInput = z.infer<typeof ownerAccountStatementQuerySchema>;
export type CreateOwnerAccountAdjustmentInput = z.infer<typeof createOwnerAccountAdjustmentSchema>;
export type CreateSyndicateFundInput = z.infer<typeof createSyndicateFundSchema>;
export type RenameSyndicateFundInput = z.infer<typeof renameSyndicateFundSchema>;
export type AdjustSyndicateFundBalanceInput = z.infer<typeof adjustSyndicateFundBalanceSchema>;
