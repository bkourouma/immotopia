import { Prisma } from '@prisma/client';

/**
 * Locataire d'un paiement : de quoi le nommer. Jamais la fiche `TenantClient`
 * entiere (`details` : JSON libre, statut fiscal, etat du portail).
 */
const PAYMENT_RENTER_SELECT = {
  id: true,
  user: { select: { fullName: true, email: true } }
} satisfies Prisma.TenantClientSelect;

/**
 * Paiement lu par la liste et par la fiche (RENTAL_PAYMENTS_VIEW). Le bail et le
 * bien se limitent a leur designation : notes, conditions et prix ont leurs
 * propres droits. `raw_event_payload` (charge brute du prestataire de paiement)
 * reste en dehors.
 */
export const PAYMENT_READ_SELECT = {
  id: true,
  tenant_id: true,
  lease_id: true,
  renter_client_id: true,
  invoice_id: true,
  method: true,
  status: true,
  currency: true,
  amount: true,
  mm_operator: true,
  mm_phone: true,
  treasury_account_id: true,
  idempotency_key: true,
  psp_name: true,
  psp_transaction_id: true,
  psp_reference: true,
  initiated_at: true,
  succeeded_at: true,
  failed_at: true,
  canceled_at: true,
  created_by_user_id: true,
  created_at: true,
  updated_at: true,
  allocations: { include: { installment: true } },
  depositMovements: { select: { id: true, amount: true, type: true, created_at: true } },
  lease: {
    select: {
      id: true,
      lease_number: true,
      property: { select: { id: true, title: true, address: true, internalReference: true } },
      // Repli d'affichage pour les paiements sans locataire enregistre.
      primaryRenter: { select: PAYMENT_RENTER_SELECT }
    }
  },
  renterClient: { select: PAYMENT_RENTER_SELECT },
  // Lot 7 : le controleur n'en rend que `toOnlineCheckoutSummaryDto`.
  onlineCheckout: true
} satisfies Prisma.RentalPaymentSelect;
