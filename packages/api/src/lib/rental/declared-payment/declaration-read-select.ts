import { Prisma } from '@prisma/client';

/** Locataire : de quoi le nommer, jamais la fiche `TenantClient` entiere (`details`, statut fiscal). */
const DECLARATION_RENTER_SELECT = {
  id: true,
  user: { select: { fullName: true, email: true } }
} satisfies Prisma.TenantClientSelect;

/** Colonnes lisibles avec RENTAL_PAYMENTS_VIEW. Le chemin de la preuve privee n'en est pas : `view.hasProof` la signale. */
const DECLARATION_COLUMNS = {
  id: true,
  tenant_id: true,
  lease_id: true,
  installment_id: true,
  declared_by: true,
  declared_by_user_id: true,
  amount: true,
  accepted_amount: true,
  payment_date: true,
  payment_method: true,
  mobile_operator: true,
  transaction_phone: true,
  receiving_number_id: true,
  reference: true,
  status: true,
  reviewed_by: true,
  reviewed_at: true,
  review_notes: true,
  reject_reason: true,
  correction_note: true,
  notes: true,
  ai_prefilled: true,
  ai_edited_fields: true,
  canceled_at: true,
  created_at: true,
  updated_at: true
} satisfies Prisma.RentalPaymentDeclarationSelect;

const DECLARATION_LEASE_SELECT = {
  id: true,
  lease_number: true,
  // Le titre d'abord : c'est lui que les autres ecrans du module affichent,
  // l'adresse n'est qu'un repli.
  property: { select: { id: true, title: true, address: true, internalReference: true } }
} satisfies Prisma.RentalLeaseSelect;

const REVIEWER_SELECT = { id: true, fullName: true, email: true } satisfies Prisma.UserSelect;

/** Ligne de la liste des declarations. */
export const DECLARATION_LIST_SELECT = {
  ...DECLARATION_COLUMNS,
  lease: { select: DECLARATION_LEASE_SELECT },
  installment: { select: { id: true, period_year: true, period_month: true, due_date: true } },
  declarer: { select: DECLARATION_RENTER_SELECT },
  reviewer: { select: REVIEWER_SELECT }
} satisfies Prisma.RentalPaymentDeclarationSelect;

/** Fiche d'une declaration : la ligne de liste, le locataire principal et les montants de l'echeance. */
export const DECLARATION_DETAIL_SELECT = {
  ...DECLARATION_LIST_SELECT,
  lease: { select: { ...DECLARATION_LEASE_SELECT, primaryRenter: { select: DECLARATION_RENTER_SELECT } } },
  installment: {
    select: {
      id: true,
      period_year: true,
      period_month: true,
      due_date: true,
      amount_rent: true,
      amount_service: true,
      amount_other_fees: true,
      penalty_amount: true,
      amount_paid: true,
      status: true
    }
  }
} satisfies Prisma.RentalPaymentDeclarationSelect;
