import {
  CrmContact,
  CrmContactRole,
  CrmDeal,
  CrmActivity,
  CrmDealProperty,
  CrmTag,
  CrmContactTag,
  CrmNote,
  CrmContactStatus,
  CrmContactRoleType,
  CrmDealType,
  CrmDealStage,
  CrmActivityType,
  CrmActivityDirection,
  CrmDealPropertyStatus,
  CrmEntityType
} from '@prisma/client';

// Re-export Prisma types
export type {
  CrmContact,
  CrmContactRole,
  CrmDeal,
  CrmActivity,
  CrmDealProperty,
  CrmTag,
  CrmContactTag,
  CrmNote,
  CrmContactStatus,
  CrmContactRoleType,
  CrmDealType,
  CrmDealStage,
  CrmActivityType,
  CrmActivityDirection,
  CrmDealPropertyStatus,
  CrmEntityType
};

// Extended Contact with relationships
export interface ContactDetail extends CrmContact {
  /** Détail seulement : adresse masquée du compte portail si elle diffère de la fiche. */
  portalAccountEmailNotice?: { maskedEmail: string } | null;
  roles?: CrmContactRole[];
  deals?: CrmDeal[];
  recentActivities?: CrmActivity[];
  tags?: (CrmTag & { CrmContactTag: CrmContactTag })[];
  activeDeal?: CrmDeal | null;
  nextAction?: {
    id: string;
    nextActionAt: Date;
    nextActionType: string | null;
  } | null;
}

// Project Intent Structure (for JSON field)
export interface ProjectIntent {
  projectType?: 'BUY' | 'RENT' | 'SELL' | 'MANAGE' | 'INVEST';
  urgency?: 'IMMEDIATE' | 'LESS_THAN_3_MONTHS' | 'THREE_TO_SIX_MONTHS' | 'MORE_THAN_6_MONTHS';
  propertyTypes?: string[];
  intendedUse?: 'RESIDENTIAL' | 'COMMERCIAL' | 'MIXED';
  targetZones?: string[];
  budgetMin?: number;
  budgetMax?: number;
  financingMode?: 'CASH' | 'CREDIT' | 'MIXED';
  minSurface?: number;
  roomsMin?: number;
}

// Create contact request
export interface CreateContactRequest {
  // Contact Type
  contactType?: 'PERSON' | 'COMPANY';

  // Person Identification
  civility?: 'MR' | 'MRS' | 'MS' | 'DR' | 'PROF';
  firstName: string;
  lastName: string;
  dateOfBirth?: Date | string;
  nationality?: string;
  identityDocumentType?: 'CNI' | 'PASSPORT' | 'DRIVING_LICENSE' | 'OTHER';
  identityDocumentNumber?: string;
  identityDocumentExpiry?: Date | string;
  profilePhotoUrl?: string;

  // Company Identification
  legalName?: string;
  legalForm?: 'SARL' | 'SA' | 'EI' | 'EURL' | 'SAS' | 'ASSOCIATION' | 'OTHER';
  rccm?: string;
  taxId?: string;
  representativeName?: string;
  representativeRole?: string;

  // Multi-Channel Contact Information
  email: string;
  emailSecondary?: string;
  phone?: string; // Maps to phonePrimary for backward compatibility
  phonePrimary?: string;
  phoneSecondary?: string;
  whatsappNumber?: string;
  address?: string;
  city?: string; // Legacy - to be deprecated
  district?: string; // Legacy - to be deprecated
  country?: string; // Legacy - to be deprecated
  communeId?: string;
  locationZone?: string;
  targetZoneIds?: string[]; // Array of commune IDs for target zones
  preferredLanguage?: string;
  preferredContactChannel?: 'CALL' | 'WHATSAPP' | 'EMAIL' | 'SMS';

  // Real Estate Project Intent
  projectIntent?: ProjectIntent;

  // Socio-Professional Profile
  profession?: string;
  sectorOfActivity?: string;
  employer?: string;
  incomeMin?: number;
  incomeMax?: number;
  jobStability?: 'CDI' | 'CDD' | 'FREELANCE' | 'INFORMAL' | 'RETIRED' | 'STUDENT' | 'UNEMPLOYED' | 'OTHER';
  borrowingCapacity?: 'YES' | 'NO' | 'UNKNOWN';

  // CRM Behavior & Scoring
  source?: string; // Legacy field
  leadSource?: 'WEBSITE' | 'SOCIAL_MEDIA' | 'REFERRAL' | 'CAMPAIGN' | 'AGENCY' | 'WALK_IN' | 'PHONE_CALL' | 'OTHER';
  maturityLevel?: 'COLD' | 'WARM' | 'HOT';
  score?: number;
  priorityLevel?: 'LOW' | 'NORMAL' | 'HIGH';

  // Status & Assignment
  assignedToUserId?: string;

  // Consents & Compliance
  consentMarketing?: boolean;
  consentWhatsapp?: boolean;
  consentEmail?: boolean;
  consentSource?: string;

  // Internal Notes
  internalNotes?: string;

  // Legacy fields (backward compatibility)
  numeroPieceId?: string;
  fonction?: string;
  salaire?: number;
}

// Update contact request
export interface UpdateContactRequest {
  // Contact Type
  contactType?: 'PERSON' | 'COMPANY' | null;

  // Person Identification
  civility?: 'MR' | 'MRS' | 'MS' | 'DR' | 'PROF' | null;
  firstName?: string;
  lastName?: string;
  dateOfBirth?: Date | string | null;
  nationality?: string | null;
  identityDocumentType?: 'CNI' | 'PASSPORT' | 'DRIVING_LICENSE' | 'OTHER' | null;
  identityDocumentNumber?: string | null;
  identityDocumentExpiry?: Date | string | null;
  profilePhotoUrl?: string | null;

  // Company Identification
  legalName?: string | null;
  legalForm?: 'SARL' | 'SA' | 'EI' | 'EURL' | 'SAS' | 'ASSOCIATION' | 'OTHER' | null;
  rccm?: string | null;
  taxId?: string | null;
  representativeName?: string | null;
  representativeRole?: string | null;

  // Multi-Channel Contact Information
  email?: string;
  emailSecondary?: string | null;
  phone?: string | null; // Maps to phonePrimary
  phonePrimary?: string | null;
  phoneSecondary?: string | null;
  whatsappNumber?: string | null;
  address?: string | null;
  city?: string | null; // Legacy - to be deprecated
  district?: string | null; // Legacy - to be deprecated
  country?: string | null; // Legacy - to be deprecated
  communeId?: string | null;
  locationZone?: string | null;
  targetZoneIds?: string[] | null; // Array of commune IDs for target zones
  preferredLanguage?: string | null;
  preferredContactChannel?: 'CALL' | 'WHATSAPP' | 'EMAIL' | 'SMS' | null;

  // Real Estate Project Intent
  projectIntent?: ProjectIntent | null;

  // Socio-Professional Profile
  profession?: string | null;
  sectorOfActivity?: string | null;
  employer?: string | null;
  incomeMin?: number | null;
  incomeMax?: number | null;
  jobStability?: 'CDI' | 'CDD' | 'FREELANCE' | 'INFORMAL' | 'RETIRED' | 'STUDENT' | 'UNEMPLOYED' | 'OTHER' | null;
  borrowingCapacity?: 'YES' | 'NO' | 'UNKNOWN' | null;

  // CRM Behavior & Scoring
  source?: string | null; // Legacy
  leadSource?:
    'WEBSITE' | 'SOCIAL_MEDIA' | 'REFERRAL' | 'CAMPAIGN' | 'AGENCY' | 'WALK_IN' | 'PHONE_CALL' | 'OTHER' | null;
  maturityLevel?: 'COLD' | 'WARM' | 'HOT' | null;
  score?: number | null;
  priorityLevel?: 'LOW' | 'NORMAL' | 'HIGH' | null;

  // Status & Assignment
  status?: CrmContactStatus;
  assignedToUserId?: string | null;

  // Financial Snapshot
  balance?: number | null;
  totalPaid?: number | null;
  totalDue?: number | null;
  depositAmount?: number | null;
  paymentIncidentsCount?: number | null;
  preferredPaymentMethod?: 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH' | 'CHECK' | 'CARD' | 'OTHER' | null;

  // Consents & Compliance
  consentMarketing?: boolean | null;
  consentWhatsapp?: boolean | null;
  consentEmail?: boolean | null;
  consentSource?: string | null;

  // Internal Notes
  internalNotes?: string | null;

  // Legacy fields
  numeroPieceId?: string | null;
  fonction?: string | null;
  salaire?: number | null;
}

// Convert contact request
export interface ConvertContactRequest {
  roles: CrmContactRoleType[];
}

// Extended Deal with relationships
export interface DealDetail extends CrmDeal {
  // Sous-ensembles réellement renvoyés par getDealById (select explicites)
  contact?: Pick<CrmContact, 'id' | 'firstName' | 'lastName' | 'email' | 'phonePrimary' | 'phoneSecondary'>;
  assignedTo?: { id: string; email: string; fullName: string | null } | null;
  activities?: (CrmActivity & { createdBy: { id: string; email: string; fullName: string | null } | null })[];
  propertyMatches?: (CrmDealProperty & {
    sourceOwner: { id: string; firstName: string; lastName: string } | null;
  })[];
}

// Create deal request
export interface CreateDealRequest {
  contactId: string;
  type: CrmDealType;
  budgetMin?: number;
  budgetMax?: number;
  locationZone?: string;
  criteriaJson?: Record<string, unknown>;
  expectedValue?: number;
  assignedToUserId?: string;
}

// Update deal request (includes version for optimistic locking)
export interface UpdateDealRequest {
  type?: CrmDealType;
  stage?: CrmDealStage;
  budgetMin?: number;
  budgetMax?: number;
  locationZone?: string | null;
  criteriaJson?: Record<string, unknown>;
  expectedValue?: number;
  probability?: number;
  assignedToUserId?: string | null;
  closedReason?: string | null;
  version: number; // Required for optimistic locking
}

// Create activity request
export interface CreateActivityRequest {
  contactId: string; // Required
  dealId?: string; // Optional
  activityType: CrmActivityType;
  direction?: CrmActivityDirection;
  subject?: string;
  content: string;
  outcome?: string;
  occurredAt?: Date;
  nextActionAt?: Date;
  nextActionType?: string;
  correctionOfId?: string; // For correction activities
}

// Property match result
export interface PropertyMatch {
  propertyId: string;
  matchScore: number; // 0-100
  matchExplanation: {
    budgetFit?: number;
    zoneFit?: number;
    sizeFit?: number;
    extrasFit?: number;
    breakdown?: string;
  };
}

// Update property match status request
export interface UpdatePropertyMatchStatusRequest {
  status: CrmDealPropertyStatus;
}

// Dashboard KPIs
export interface DashboardKPIs {
  newLeads: number; // Last 7 days
  hotLeads: number; // Leads with deals in QUALIFIED/VISIT/NEGOTIATION
  dealsInNegotiation: number; // Deals in NEGOTIATION stage
}

// Next best action
export interface NextBestAction {
  type: 'FOLLOW_UP';
  description: string;
  dueDate: Date;
  contactId?: string;
  dealId?: string;
  activityId?: string;
}

// Dashboard response
export interface Dashboard {
  kpis: DashboardKPIs;
  nextActions: NextBestAction[];
}

// Pagination response
export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// Paginated response wrapper
export interface PaginatedResponse<T> {
  data: T[];
  pagination: Pagination;
}

// Zod validation schemas
import { z } from 'zod';
import { httpUrl } from '../lib/safe-url';

/**
 * Plafond des montants : les colonnes Decimal(12, 2) du schéma Prisma (revenus
 * et soldes de contact, budgets et valeur espérée des affaires) tiennent
 * 10 chiffres avant la virgule. Au-delà, Postgres refuse l'écriture (500).
 */
export const MONTANT_MAX = 9_999_999_999.99;
const MSG_MONTANT_MAX = 'Le montant ne peut pas dépasser 9 999 999 999,99';

/** Montant borné à la précision de la colonne (voir MONTANT_MAX). */
const montant = () => z.number().max(MONTANT_MAX, MSG_MONTANT_MAX);

/**
 * E-mail normalisé à la validation : espaces retirés, minuscules. L'unicité
 * d'un e-mail dans l'agence se juge donc sans tenir compte de la casse.
 */
const emailSchema = () =>
  z
    .string()
    .trim()
    .toLowerCase()
    .email('Adresse e-mail invalide')
    .max(254, "L'adresse e-mail ne peut pas dépasser 254 caractères");

const NOTES_MAX = 10000;
const MSG_NOTES_MAX = 'Les notes ne peuvent pas dépasser 10 000 caractères';

/**
 * Messages français pour les erreurs zod qui n'ont pas de message propre au
 * schéma (un message de schéma l'emporte toujours sur celui-ci).
 */
export function frenchZodIssue(iss: { code?: string; input?: unknown; format?: string }): string {
  switch (iss.code) {
    case 'invalid_type':
      return iss.input === undefined ? 'Ce champ est requis' : 'Type de valeur invalide';
    case 'invalid_format':
      if (iss.format === 'email') return 'Adresse e-mail invalide';
      if (iss.format === 'uuid' || iss.format === 'guid') return 'Identifiant invalide';
      return 'Format invalide';
    case 'invalid_value':
      return 'Valeur non autorisée';
    case 'too_big':
      return 'Valeur trop grande';
    case 'too_small':
      return 'Valeur trop petite';
    case 'unrecognized_keys':
      return 'Champ non reconnu';
    default:
      return 'Valeur invalide';
  }
}

/** `schema.parse` avec des messages d'erreur en français (voir frenchZodIssue). */
export function parseCrm<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  return schema.parse(data, { error: frenchZodIssue });
}

// Helper schema for project intent JSON
const projectIntentSchema = z
  .object({
    projectType: z.enum(['BUY', 'RENT', 'SELL', 'MANAGE', 'INVEST']).optional(),
    urgency: z.enum(['IMMEDIATE', 'LESS_THAN_3_MONTHS', 'THREE_TO_SIX_MONTHS', 'MORE_THAN_6_MONTHS']).optional(),
    propertyTypes: z.array(z.string()).optional(),
    intendedUse: z.enum(['RESIDENTIAL', 'COMMERCIAL', 'MIXED']).optional(),
    targetZones: z.array(z.string()).optional(),
    budgetMin: montant().nonnegative().optional(),
    budgetMax: montant().nonnegative().optional(),
    financingMode: z.enum(['CASH', 'CREDIT', 'MIXED']).optional(),
    minSurface: z.number().nonnegative().optional(),
    roomsMin: z.number().int().nonnegative().optional()
  })
  .optional();

export const createContactSchema = z.object({
  // Contact Type
  contactType: z.enum(['PERSON', 'COMPANY']).optional(),

  // Person Identification
  civility: z.enum(['MR', 'MRS', 'MS', 'DR', 'PROF']).optional(),
  firstName: z.string().trim().min(1, 'Le prénom est requis').max(100, 'Le prénom ne peut pas dépasser 100 caractères'),
  lastName: z.string().trim().min(1, 'Le nom est requis').max(100, 'Le nom ne peut pas dépasser 100 caractères'),
  dateOfBirth: z.union([z.date(), z.string()]).optional(),
  nationality: z.string().optional(),
  identityDocumentType: z.enum(['CNI', 'PASSPORT', 'DRIVING_LICENSE', 'OTHER']).optional(),
  identityDocumentNumber: z.string().optional(),
  identityDocumentExpiry: z.union([z.date(), z.string()]).optional(),
  profilePhotoUrl: httpUrl().optional(),

  // Company Identification
  legalName: z.string().max(200, 'Le nom de la société ne peut pas dépasser 200 caractères').optional(),
  legalForm: z.enum(['SARL', 'SA', 'EI', 'EURL', 'SAS', 'ASSOCIATION', 'OTHER']).optional(),
  rccm: z.string().optional(),
  taxId: z.string().optional(),
  representativeName: z.string().optional(),
  representativeRole: z.string().optional(),

  // Multi-Channel Contact Information
  email: emailSchema(),
  emailSecondary: emailSchema().optional(),
  phone: z.string().optional(), // Legacy, maps to phonePrimary
  phonePrimary: z.string().optional(),
  phoneSecondary: z.string().optional(),
  whatsappNumber: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(), // Legacy
  district: z.string().optional(), // Legacy
  country: z.string().optional(), // Legacy
  communeId: z
    .union([z.string().guid(), z.literal('')])
    .optional()
    .transform(v => (v === '' ? undefined : v)),
  locationZone: z.string().optional(),
  preferredLanguage: z.string().optional(),
  preferredContactChannel: z.enum(['CALL', 'WHATSAPP', 'EMAIL', 'SMS']).optional(),

  // Real Estate Project Intent (optional on create)
  projectIntent: projectIntentSchema.optional(),

  // Socio-Professional Profile
  profession: z.string().optional(),
  sectorOfActivity: z.string().optional(),
  employer: z.string().optional(),
  incomeMin: montant().nonnegative().optional(),
  incomeMax: montant().nonnegative().optional(),
  jobStability: z.enum(['CDI', 'CDD', 'FREELANCE', 'INFORMAL', 'RETIRED', 'STUDENT', 'UNEMPLOYED', 'OTHER']).optional(),
  borrowingCapacity: z.enum(['YES', 'NO', 'UNKNOWN']).optional(),

  // CRM Behavior & Scoring
  source: z.string().optional(), // Legacy
  leadSource: z
    .enum(['WEBSITE', 'SOCIAL_MEDIA', 'REFERRAL', 'CAMPAIGN', 'AGENCY', 'WALK_IN', 'PHONE_CALL', 'OTHER'])
    .optional(),
  maturityLevel: z.enum(['COLD', 'WARM', 'HOT']).optional(),
  score: z.number().int().min(0).max(100).optional(),
  priorityLevel: z.enum(['LOW', 'NORMAL', 'HIGH']).optional(),

  // Status & Assignment
  assignedToUserId: z.string().guid().optional(),

  // Consents & Compliance
  consentMarketing: z.boolean().optional(),
  consentWhatsapp: z.boolean().optional(),
  consentEmail: z.boolean().optional(),
  consentSource: z.string().optional(),

  // Internal Notes
  internalNotes: z.string().max(NOTES_MAX, MSG_NOTES_MAX).optional(),

  // Legacy fields
  numeroPieceId: z.string().optional(),
  fonction: z.string().optional(),
  salaire: montant().nonnegative().optional()
});

export const updateContactSchema = z.object({
  // Contact Type
  contactType: z.enum(['PERSON', 'COMPANY']).optional().nullable(),

  // Person Identification
  civility: z.enum(['MR', 'MRS', 'MS', 'DR', 'PROF']).optional().nullable(),
  firstName: z
    .string()
    .trim()
    .min(1, 'Le prénom est requis')
    .max(100, 'Le prénom ne peut pas dépasser 100 caractères')
    .optional(),
  lastName: z
    .string()
    .trim()
    .min(1, 'Le nom est requis')
    .max(100, 'Le nom ne peut pas dépasser 100 caractères')
    .optional(),
  dateOfBirth: z.union([z.date(), z.string()]).optional().nullable(),
  nationality: z.string().optional().nullable(),
  identityDocumentType: z.enum(['CNI', 'PASSPORT', 'DRIVING_LICENSE', 'OTHER']).optional().nullable(),
  identityDocumentNumber: z.string().optional().nullable(),
  identityDocumentExpiry: z.union([z.date(), z.string()]).optional().nullable(),
  profilePhotoUrl: httpUrl().optional().nullable(),

  // Company Identification
  legalName: z.string().max(200, 'Le nom de la société ne peut pas dépasser 200 caractères').optional().nullable(),
  legalForm: z.enum(['SARL', 'SA', 'EI', 'EURL', 'SAS', 'ASSOCIATION', 'OTHER']).optional().nullable(),
  rccm: z.string().optional().nullable(),
  taxId: z.string().optional().nullable(),
  representativeName: z.string().optional().nullable(),
  representativeRole: z.string().optional().nullable(),

  // Multi-Channel Contact Information
  email: emailSchema().optional(),
  emailSecondary: emailSchema().optional().nullable(),
  phone: z.string().optional().nullable(), // Legacy
  phonePrimary: z.string().optional().nullable(),
  phoneSecondary: z.string().optional().nullable(),
  whatsappNumber: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  city: z.string().optional().nullable(), // Legacy
  district: z.string().optional().nullable(), // Legacy
  country: z.string().optional().nullable(), // Legacy
  communeId: z.string().guid().optional().nullable(),
  locationZone: z.string().optional().nullable(),
  preferredLanguage: z.string().optional().nullable(),
  preferredContactChannel: z.enum(['CALL', 'WHATSAPP', 'EMAIL', 'SMS']).optional().nullable(),

  // Real Estate Project Intent
  projectIntent: projectIntentSchema.nullable(),

  // Socio-Professional Profile
  profession: z.string().optional().nullable(),
  sectorOfActivity: z.string().optional().nullable(),
  employer: z.string().optional().nullable(),
  incomeMin: montant().nonnegative().optional().nullable(),
  incomeMax: montant().nonnegative().optional().nullable(),
  jobStability: z
    .enum(['CDI', 'CDD', 'FREELANCE', 'INFORMAL', 'RETIRED', 'STUDENT', 'UNEMPLOYED', 'OTHER'])
    .optional()
    .nullable(),
  borrowingCapacity: z.enum(['YES', 'NO', 'UNKNOWN']).optional().nullable(),

  // CRM Behavior & Scoring
  source: z.string().optional().nullable(), // Legacy
  leadSource: z
    .enum(['WEBSITE', 'SOCIAL_MEDIA', 'REFERRAL', 'CAMPAIGN', 'AGENCY', 'WALK_IN', 'PHONE_CALL', 'OTHER'])
    .optional()
    .nullable(),
  maturityLevel: z.enum(['COLD', 'WARM', 'HOT']).optional().nullable(),
  score: z.number().int().min(0).max(100).optional().nullable(),
  priorityLevel: z.enum(['LOW', 'NORMAL', 'HIGH']).optional().nullable(),

  // Status & Assignment
  status: z.enum(['LEAD', 'ACTIVE_CLIENT', 'ARCHIVED']).optional(),
  assignedToUserId: z.string().guid().optional().nullable(),

  // Financial Snapshot
  balance: montant().optional().nullable(),
  totalPaid: montant().optional().nullable(),
  totalDue: montant().optional().nullable(),
  depositAmount: montant().optional().nullable(),
  paymentIncidentsCount: z.number().int().nonnegative().optional().nullable(),
  preferredPaymentMethod: z
    .enum(['MOBILE_MONEY', 'BANK_TRANSFER', 'CASH', 'CHECK', 'CARD', 'OTHER'])
    .optional()
    .nullable(),

  // Consents & Compliance
  consentMarketing: z.boolean().optional().nullable(),
  consentWhatsapp: z.boolean().optional().nullable(),
  consentEmail: z.boolean().optional().nullable(),
  consentSource: z.string().optional().nullable(),

  // Internal Notes
  internalNotes: z.string().max(NOTES_MAX, MSG_NOTES_MAX).optional().nullable(),

  // Legacy fields
  numeroPieceId: z.string().optional().nullable(),
  fonction: z.string().optional().nullable(),
  salaire: montant().nonnegative().optional().nullable()
});

export const createDealSchema = z
  .object({
    contactId: z.string().guid("L'identifiant du contact est invalide"),
    type: z.enum(['ACHAT', 'LOCATION', 'VENTE', 'GESTION', 'MANDAT']),
    budgetMin: montant().positive('Le montant doit être supérieur à zéro').optional(),
    budgetMax: montant().positive('Le montant doit être supérieur à zéro').optional(),
    locationZone: z.string().optional(),
    criteriaJson: z.record(z.string(), z.unknown()).optional(),
    expectedValue: montant().positive('Le montant doit être supérieur à zéro').optional(),
    assignedToUserId: z.string().guid().optional()
  })
  .refine(
    data => {
      if (data.budgetMin && data.budgetMax) {
        return data.budgetMax >= data.budgetMin;
      }
      return true;
    },
    {
      message: 'Le budget maximum doit être supérieur ou égal au budget minimum',
      path: ['budgetMax']
    }
  );

export const updateDealSchema = z
  .object({
    type: z.enum(['ACHAT', 'LOCATION', 'VENTE', 'GESTION', 'MANDAT']).optional(),
    stage: z.enum(['NEW', 'QUALIFIED', 'VISIT', 'NEGOTIATION', 'WON', 'LOST']).optional(),
    budgetMin: montant().positive('Le montant doit être supérieur à zéro').optional(),
    budgetMax: montant().positive('Le montant doit être supérieur à zéro').optional(),
    locationZone: z.string().optional().nullable(),
    criteriaJson: z.record(z.string(), z.unknown()).optional(),
    expectedValue: montant().positive('Le montant doit être supérieur à zéro').optional(),
    probability: z.number().min(0).max(1).optional(),
    assignedToUserId: z.string().guid().optional().nullable(),
    closedReason: z.string().optional(),
    version: z.number().int().positive('La version est requise')
  })
  .refine(
    data => {
      if (data.budgetMin && data.budgetMax) {
        return data.budgetMax >= data.budgetMin;
      }
      return true;
    },
    {
      message: 'Le budget maximum doit être supérieur ou égal au budget minimum',
      path: ['budgetMax']
    }
  );

export const createActivitySchema = z.object({
  contactId: z.string().guid("L'identifiant du contact est invalide"),
  dealId: z.string().guid().optional(),
  activityType: z.enum(['CALL', 'EMAIL', 'SMS', 'WHATSAPP', 'VISIT', 'MEETING', 'NOTE', 'TASK', 'CORRECTION']),
  direction: z.enum(['IN', 'OUT', 'INTERNAL']).optional(),
  subject: z.string().optional(),
  content: z
    .string()
    .min(1, 'Le contenu est requis')
    .max(NOTES_MAX, 'Le contenu ne peut pas dépasser 10 000 caractères'),
  outcome: z.string().optional(),
  occurredAt: z.coerce.date().optional(),
  nextActionAt: z.coerce.date().optional(),
  nextActionType: z.string().optional(),
  correctionOfId: z.string().guid().optional()
});

export const convertContactSchema = z.object({
  roles: z
    .array(z.enum(['PROPRIETAIRE', 'LOCATAIRE', 'COPROPRIETAIRE', 'ACQUEREUR']))
    .min(1, 'Au moins un rôle est requis')
});

/** Couleur d'un tag : #RGB ou #RRGGBB. */
const TAG_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const createTagSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Le nom du tag est requis')
    .max(50, 'Le nom du tag ne peut pas dépasser 50 caractères'),
  color: z
    .string()
    .regex(TAG_COLOR_REGEX, 'La couleur doit être au format hexadécimal (#RGB ou #RRGGBB)')
    .optional()
    .nullable()
});
