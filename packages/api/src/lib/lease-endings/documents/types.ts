import type { LeaseEndingDocType, LeaseEndingDocumentSource } from './generate';

/**
 * Contrat entre le chargeur de contexte commun (`context.ts`) et les constructeurs de
 * contexte par famille (`contexts/*.ts`), spec 053 partie G.
 */

/** Ligne du bail lue par le chargeur commun (colonnes en snake_case, comme le modèle Prisma). */
export interface LeaseBaseRow {
  id: string;
  lease_number: string;
  status: string;
  lease_type: 'HABITATION' | 'PROFESSIONAL' | 'OTHER';
  start_date: Date;
  end_date: Date | null;
  duration_months: number | null;
  renewal_mode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
  renewal_term_months: number | null;
  landlord_notice_months: number | null;
  tenant_notice_months: number | null;
  currency: string;
  rent_amount: unknown;
  service_charge_amount: unknown;
  security_deposit_amount: unknown;
  termination_clause: boolean;
  owner_client_id: string | null;
  primary_renter_client_id: string;
}

/** Ce que le chargeur commun fournit à chaque constructeur de famille. */
export interface LeaseEndingBase {
  tenantId: string;
  leaseId: string;
  lease: LeaseBaseRow;
  /** Bail professionnel (`lease_type = PROFESSIONAL`) : régime de l'AUDCG, sinon CCH. */
  isProfessional: boolean;
  /** Devise lisible du bail (« FCFA »). */
  currency: string;
  /** Préavis en mois, bail d'abord, sinon réglage d'agence. */
  noticeMonths: { landlord: number; tenant: number };
  /** Délai de mise en demeure par défaut (réglage `formalNoticeDays`). */
  formalNoticeDays: number;
  /** Contexte commun du bail (voir en-tête de `lease-ending-content/shared.ts`). */
  common: Record<string, any>;
}

export interface FamilyContextArgs {
  docType: LeaseEndingDocType;
  base: LeaseEndingBase;
  source: LeaseEndingDocumentSource;
}

/** Rattachements 053 du `RentalDocument`, déduits de la source. */
export interface LeaseEndingLinks {
  noticeId?: string | null;
  exitId?: string | null;
  legalCaseId?: string | null;
  paymentPlanId?: string | null;
}

export interface FamilyContextResult {
  /** Variables propres au document (s'ajoutent au contexte commun, qu'elles priment). */
  values: Record<string, any>;
  /** Rattachements à poser sur le `RentalDocument` (ex. un échéancier d'un dossier : le dossier). */
  links?: LeaseEndingLinks;
  /** Données à garder dans `RentalDocument.metadata` (ex. `leaseEventId`). */
  metadata?: Record<string, unknown>;
}

export type FamilyContextBuilder = (args: FamilyContextArgs) => Promise<FamilyContextResult>;
