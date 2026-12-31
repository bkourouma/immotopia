import { InvoiceKind, Prisma } from '@prisma/client';

/**
 * Abonnement d'une agence vu par un delegue de plateforme (role PLATFORM, non
 * super-admin). Les factures n'en font pas partie : elles relevent de
 * PLATFORM_INVOICES_VIEW, voir `PLATFORM_INVOICES_ARGS`.
 */
export const PLATFORM_SUBSCRIPTION_SELECT = {
  id: true,
  tenantId: true,
  planKey: true,
  billingCycle: true,
  status: true,
  startAt: true,
  currentPeriodStart: true,
  currentPeriodEnd: true,
  cancelAt: true,
  canceledAt: true,
  trialEndsAt: true,
  pastDueAt: true,
  graceDays: true,
  quotaPolicy: true,
  comboDiscountPercent: true,
  nextBillingAt: true,
  manualReadOnlyAt: true,
  manualReadOnlyReason: true,
  metadata: true,
  createdAt: true,
  updatedAt: true
} satisfies Prisma.SubscriptionSelect;

/**
 * Dix dernieres factures, memes lecteurs et memes lignes que
 * GET /api/admin/tenants/:tenantId/invoices : factures PLATFORM, brouillons et
 * `notes` compris, jamais une facture de loyer de l'agence.
 */
export const PLATFORM_INVOICES_ARGS = {
  where: { kind: InvoiceKind.PLATFORM },
  orderBy: { issueDate: 'desc' },
  take: 10
} satisfies Prisma.Subscription$invoicesArgs;
