import { z } from 'zod';
import { httpUrl } from '../safe-url';
import { zSearch, zCsvEnum, zId, zDay, zAmount, dayOrderRefinement } from '../../utils/list-query-schemas';
import { t } from '../../i18n';
import { MAX_VALUATION_AMOUNT } from './assets/valuation-methods';

const uuidSchema = z.string().guid();

const WORK_PROGRAM_STATUSES = ['PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;

/**
 * `.partial()` de zod 4 laisse jouer les `.default()` des champs : une mise à jour
 * sans `currency` la remettrait à « XOF ». Les schémas de mise à jour retirent donc
 * le défaut avant de rendre le champ facultatif (zod 3 renvoyait `undefined`).
 */
const withoutDefault = <T extends z.ZodType>(field: z.ZodDefault<T>) => field.removeDefault().optional();

/**
 * Plafond des montants : colonnes `Decimal(14,2)` (12 chiffres avant la virgule).
 * Sans lui, un montant démesuré passait la validation et faisait échouer l'écriture
 * en base (500).
 */
const MONEY_MAX_MESSAGE = 'Le montant dépasse le maximum autorisé (999 999 999 999,99).';
const positiveMoney = () => z.number().finite().positive().max(MAX_VALUATION_AMOUNT, MONEY_MAX_MESSAGE);
const nonNegativeMoney = () => z.number().finite().nonnegative().max(MAX_VALUATION_AMOUNT, MONEY_MAX_MESSAGE);

/** Une valorisation ne peut pas porter une date du futur (comme l'écran). */
const FUTURE_VALUATION_MESSAGE = 'La date de valorisation ne peut pas être dans le futur.';
const notInFuture = (date: Date | undefined) => date === undefined || date.getTime() <= Date.now();

export const createValuationSchema = z.object({
  valuatedAt: z.coerce.date().refine(notInFuture, FUTURE_VALUATION_MESSAGE),
  estimatedValue: positiveMoney(),
  currency: z.string().default('XOF'),
  acquisitionCost: positiveMoney().optional(),
  acquisitionDate: z.coerce.date().optional(),
  method: z.enum(['MANUAL', 'MARKET_ESTIMATE', 'EXPERT_APPRAISAL']).default('MANUAL'),
  notes: z.string().optional()
});

export const updateValuationSchema = createValuationSchema
  .partial()
  .extend({
    currency: withoutDefault(createValuationSchema.shape.currency),
    method: withoutDefault(createValuationSchema.shape.method)
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ est requis pour la mise à jour de la valorisation'
  });

export const createLoanSchema = z.object({
  lender: z.string().min(2),
  capitalAmount: positiveMoney(),
  remainingCapital: positiveMoney(),
  // Un pret a taux zero (pret familial, pret employeur) est un cas reel.
  // Colonne Decimal(6,4) : 99,9999 au plus.
  interestRate: z.number().finite().nonnegative().max(99.9999, 'Le taux dépasse le maximum autorisé (99,9999).'),
  monthlyPayment: positiveMoney(),
  currency: z.string().default('XOF'),
  startDate: z.coerce.date(),
  endDate: z.coerce.date()
});

export const updateLoanSchema = createLoanSchema
  .extend({
    status: z.enum(['ACTIVE', 'CLOSED', 'DEFAULTED']).optional()
  })
  .partial()
  .extend({ currency: withoutDefault(createLoanSchema.shape.currency) })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ est requis pour la mise à jour du prêt'
  });

export const createExpenseSchema = z.object({
  category: z.enum([
    'PROPERTY_TAX',
    'CONDO_FEES',
    'INSURANCE',
    'ROUTINE_MAINTENANCE',
    'RENOVATION',
    'MANAGEMENT_FEES',
    'UTILITIES',
    'OTHER'
  ]),
  label: z.string().min(2),
  amount: positiveMoney(),
  currency: z.string().default('XOF'),
  paidAt: z.coerce.date(),
  isCapitalized: z.boolean().default(false),
  receiptUrl: httpUrl().optional(),
  notes: z.string().optional(),
  /** Lot 10 : moyen et compte de paiement reels. Absent : caisse par defaut. */
  paymentMethod: z.enum(['MOBILE_MONEY', 'BANK_TRANSFER', 'CASH', 'CHECK', 'CARD', 'OTHER']).optional().nullable(),
  treasuryAccountId: z.string().guid().optional().nullable(),
  agencyIsBuyer: z.boolean().optional(),
  supplierName: z.string().optional().nullable(),
  /**
   * Plan de tresorerie (spec 030) : ONE_OFF (defaut) = depense ponctuelle ;
   * sinon les occurrences tombent a `paidAt + k x pas`. La coherence entre
   * `recurrence`, `recurrenceEndDate` et `paidAt` est verifiee par
   * `assertExpenseRecurrence` (queries.ts), qui voit aussi la valeur stockee.
   */
  recurrence: z.enum(['ONE_OFF', 'MONTHLY', 'QUARTERLY', 'ANNUAL']).default('ONE_OFF'),
  recurrenceEndDate: z.coerce.date().optional().nullable()
});

export const updateExpenseSchema = createExpenseSchema
  .partial()
  .extend({
    currency: withoutDefault(createExpenseSchema.shape.currency),
    isCapitalized: withoutDefault(createExpenseSchema.shape.isCapitalized),
    recurrence: withoutDefault(createExpenseSchema.shape.recurrence)
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ est requis pour la mise à jour de la dépense'
  });

export const createWorkProgramSchema = z.object({
  title: z.string().min(2),
  description: z.string().optional(),
  estimatedCost: positiveMoney(),
  currency: z.string().default('XOF'),
  plannedDate: z.coerce.date(),
  isCapitalized: z.boolean().default(false)
});

// `actualCost` reste accepte ici a la forme : Zod ne connait que la requete,
// jamais l'etat existant en base d'un enregistrement precis. Le refus reel
// (409, conflit d'etat et non entree malformee) s'applique dans
// `updatePropertyWorkProgram` (lib/patrimoine/queries.ts), qui verifie si le
// programme vise porte deja un `constructionSiteId` -- des lors que le lien
// existe, son cout reel est derive du chantier (FR-024, `syncWorkProgramCostTx`
// dans lib/finance/cost-allocation.ts) et cesse d'etre saisissable. Sans lien,
// la saisie reste permise, inchangee.
export const updateWorkProgramSchema = createWorkProgramSchema
  .extend({
    actualCost: nonNegativeMoney().optional(),
    completedDate: z.coerce.date().optional(),
    status: z.enum(WORK_PROGRAM_STATUSES).optional()
  })
  .partial()
  .extend({
    currency: withoutDefault(createWorkProgramSchema.shape.currency),
    isCapitalized: withoutDefault(createWorkProgramSchema.shape.isCapitalized)
  })
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ est requis pour la mise à jour du programme de travaux'
  });

/** Voir US12 / FR-024 : pose ou retire le lien vers un chantier financier. */
export const linkWorkProgramConstructionSiteSchema = z.object({
  constructionSiteId: uuidSchema.nullable()
});

export const generateStatementSchema = z.object({
  ownerContactId: uuidSchema,
  period: z.string().regex(/^\d{4}-\d{2}$/),
  propertyIds: z.array(uuidSchema).min(1)
});

// `paidAt` n'est plus modifiable ici : seul le reversement (`createOwnerPayout`)
// pose la date de paiement. `.strict()` rejette un `paidAt` reçu en 400 plutôt
// que de l'ignorer en silence.
export const updateStatementSchema = z
  .object({
    status: z.enum(['DRAFT', 'SENT', 'PAID']).optional()
  })
  .strict()
  .refine(value => Object.keys(value).length > 0, {
    message: 'Au moins un champ est requis pour la mise à jour du relevé'
  });

// Taux de croissance negatifs admis jusqu'a -50 % : un marche qui baisse ou
// un loyer renegocie a la baisse sont des hypotheses legitimes.
// Bornes factorisees : la requete (coercion de chaines) et le corps du PUT
// des hypotheses enregistrees (nombres JSON) partagent les memes regles.
const YEARS_RULE = (schema: z.ZodNumber) => schema.int().min(1).max(30);
const GROWTH_RULE = (schema: z.ZodNumber) => schema.min(-0.5).max(1);
const VACANCY_RULE = (schema: z.ZodNumber) => schema.min(0).max(1);

export const PROJECTION_DEFAULTS = {
  years: 10,
  valueGrowthRate: 0.03,
  rentGrowthRate: 0.02,
  expenseGrowthRate: 0.025,
  vacancyRate: 0.05
} as const;

export const projectionQuerySchema = z.object({
  years: YEARS_RULE(z.coerce.number()).default(PROJECTION_DEFAULTS.years),
  valueGrowthRate: GROWTH_RULE(z.coerce.number()).default(PROJECTION_DEFAULTS.valueGrowthRate),
  rentGrowthRate: GROWTH_RULE(z.coerce.number()).default(PROJECTION_DEFAULTS.rentGrowthRate),
  expenseGrowthRate: GROWTH_RULE(z.coerce.number()).default(PROJECTION_DEFAULTS.expenseGrowthRate),
  vacancyRate: VACANCY_RULE(z.coerce.number()).default(PROJECTION_DEFAULTS.vacancyRate)
});

/** Surcharges de requete : memes regles, mais un champ absent reste `undefined` (pas de defaut). */
export const projectionOverridesSchema = projectionQuerySchema.partial().extend({
  years: withoutDefault(projectionQuerySchema.shape.years),
  valueGrowthRate: withoutDefault(projectionQuerySchema.shape.valueGrowthRate),
  rentGrowthRate: withoutDefault(projectionQuerySchema.shape.rentGrowthRate),
  expenseGrowthRate: withoutDefault(projectionQuerySchema.shape.expenseGrowthRate),
  vacancyRate: withoutDefault(projectionQuerySchema.shape.vacancyRate)
});

/**
 * `PUT .../yield/assumptions` : les cinq hypotheses sont obligatoires, nombres
 * JSON stricts (pas de coercion de chaine ; `z.number()` refuse NaN et
 * Infinity), aucun champ inconnu -- le `tenantId` du corps est donc refuse.
 */
export const yieldAssumptionsBodySchema = z
  .object({
    years: YEARS_RULE(z.number()),
    valueGrowthRate: GROWTH_RULE(z.number()),
    rentGrowthRate: GROWTH_RULE(z.number()),
    expenseGrowthRate: GROWTH_RULE(z.number()),
    vacancyRate: VACANCY_RULE(z.number())
  })
  .strict();

/** `GET .../patrimoine/export` (agence ou bien) : format obligatoire, PDF ou Excel. */
export const exportQuerySchema = z.object({
  format: z.enum(['pdf', 'xlsx'], { error: () => ({ message: "Format attendu : 'pdf' ou 'xlsx'" }) })
});

/**
 * `GET /tenants/:tenantId/work-programs`. `upcoming=true` ne garde que les
 * programmes planifies ou en cours, par date prevue croissante.
 */
export const listTenantWorkProgramsQuerySchema = z
  .object({
    /** Un ou plusieurs statuts, separes par des virgules (`PLANNED,IN_PROGRESS`). */
    status: zCsvEnum(WORK_PROGRAM_STATUSES),
    search: zSearch(),
    propertyId: zId,
    plannedFrom: zDay,
    plannedTo: zDay,
    minCost: zAmount({ min: 0 }),
    maxCost: zAmount({ min: 0 }),
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
    upcoming: z
      .enum(['true', 'false'])
      .optional()
      .transform(value => value === 'true')
  })
  .superRefine(dayOrderRefinement('plannedFrom', 'plannedTo'))
  .superRefine((data, ctx) => {
    if (data.minCost !== undefined && data.maxCost !== undefined && data.minCost > data.maxCost) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxCost'],
        message: t('Le coût maximal doit être supérieur ou égal au coût minimal.')
      });
    }
  });

const STATEMENT_STATUSES = ['DRAFT', 'SENT', 'PAID'] as const;

/** Mois reel AAAA-MM (01 a 12), vide -> undefined. */
const zMonth = z.preprocess(
  value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mois invalide (format attendu : AAAA-MM).')
    .optional()
) as z.ZodType<string | undefined, unknown>;

/**
 * Parametres de requete de la liste des releves proprietaire.
 * `status` : CSV (`DRAFT,SENT`). `legacy` : releves de l'ancien calcul.
 * Sans `page` ni `limit`, la liste est renvoyee en entier.
 */
export const listOwnerStatementsQuerySchema = z
  .object({
    search: zSearch(),
    status: zCsvEnum(STATEMENT_STATUSES),
    ownerContactId: zId,
    period: zMonth,
    periodFrom: zMonth,
    periodTo: zMonth,
    legacy: z.preprocess(
      value => (typeof value === 'string' && value.trim() === '' ? undefined : value),
      z
        .enum(['true', 'false'])
        .transform(value => value === 'true')
        .optional()
    ) as z.ZodType<boolean | undefined, unknown>,
    page: z.coerce.number().int().min(1).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional()
  })
  .superRefine((data, ctx) => {
    // Mois AAAA-MM : l'ordre alphabetique est l'ordre chronologique.
    if (data.periodFrom !== undefined && data.periodTo !== undefined && data.periodFrom > data.periodTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['periodTo'],
        message: t('Le mois de fin doit être postérieur ou égal au mois de début.')
      });
    }
  });
