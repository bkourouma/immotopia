/**
 * Échéancier amiable (spec 053, lot 3, contracts.md §4) : protocole d'accord de règlement
 * d'un impayé. Le suivi des paiements est recalculé chaque jour par
 * `lib/lease-endings/legal/payment-plan-tracking.ts`.
 *
 * H8 : suivi seul, aucune écriture comptable. Montants en chaînes à 2 décimales
 * (calculés en centimes), jours AAAA-MM-JJ, instants ISO UTC.
 */
import type { Prisma } from '@prisma/client';
import { AppError, NotFoundError } from '../middleware/error-middleware';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import type { CreatePaymentPlanInput, UpdatePaymentPlanInput } from '../lib/lease-endings/legal/legal-schemas';
import { prisma, type PrismaTransactionClient } from '../utils/database';
import { AuditActionKey } from '../types/audit-types';
import { recordAuditEvent } from './audit-service';

export interface PaymentPlanLineView {
  sequence: number;
  dueDate: string;
  amount: string;
  paidAmount: string;
  status: 'PENDING' | 'PAID' | 'PARTIAL' | 'LATE';
}

export interface PaymentPlanView {
  id: string;
  leaseId: string;
  legalCaseId: string | null;
  status: 'ACTIVE' | 'COMPLETED' | 'BROKEN' | 'CANCELED';
  totalAmount: string;
  currency: string;
  startDate: string;
  graceDays: number;
  signedAt: string | null;
  brokenAt: string | null;
  notes: string | null;
  paidTotal: string;
  remaining: string;
  lines: PaymentPlanLineView[];
}

const DEFAULT_GRACE_DAYS = 5;

const PLAN_INCLUDE = {
  lines: { orderBy: { sequence: 'asc' } }
} as const satisfies Prisma.RentalPaymentPlanInclude;

type PlanRow = Prisma.RentalPaymentPlanGetPayload<{ include: typeof PLAN_INCLUDE }>;

/** Montant (chaîne, nombre ou Decimal) en centimes entiers. */
function toCents(value: { toString(): string } | number | string): number {
  return Math.round(Number(value.toString()) * 100);
}

function fromCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

const day = (date: Date): string => date.toISOString().slice(0, 10);

function toView(plan: PlanRow): PaymentPlanView {
  const lines = [...plan.lines].sort((a, b) => a.sequence - b.sequence);
  const paidCents = lines.reduce((sum, line) => sum + toCents(line.paidAmount), 0);
  const totalCents = toCents(plan.totalAmount);
  return {
    id: plan.id,
    leaseId: plan.leaseId,
    legalCaseId: plan.legalCaseId,
    status: plan.status,
    totalAmount: fromCents(totalCents),
    currency: plan.currency,
    startDate: day(plan.startDate),
    graceDays: plan.graceDays,
    signedAt: plan.signedAt ? day(plan.signedAt) : null,
    brokenAt: plan.brokenAt ? plan.brokenAt.toISOString() : null,
    notes: plan.notes,
    paidTotal: fromCents(paidCents),
    remaining: fromCents(Math.max(0, totalCents - paidCents)),
    lines: lines.map(line => ({
      sequence: line.sequence,
      dueDate: day(line.dueDate),
      amount: fromCents(toCents(line.amount)),
      paidAmount: fromCents(toCents(line.paidAmount)),
      status: line.status
    }))
  };
}

function textOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export async function createPaymentPlan(
  tenantId: string,
  leaseId: string,
  input: CreatePaymentPlanInput,
  actor: { userId: string }
): Promise<PaymentPlanView> {
  return prisma.$transaction(async tx => {
    const client = tx as PrismaTransactionClient;
    await assertLeaseWritable(client, tenantId, leaseId);
    const lease = await client.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { id: true, currency: true }
    });
    if (!lease) throw new NotFoundError('Bail introuvable.');

    const legalCaseId = input.legalCaseId ?? null;
    if (legalCaseId) {
      // Même agence ET même bail : sinon la même 404 qu'un dossier inexistant.
      const legalCase = await client.legalCase.findFirst({
        where: { id: legalCaseId, tenantId, leaseId },
        select: { id: true, status: true }
      });
      if (!legalCase) throw new NotFoundError('Dossier contentieux introuvable.');
      if (legalCase.status !== 'OPEN') {
        throw new AppError('Ce dossier contentieux est clos.', 409, 'LEGAL_CASE_CLOSED');
      }
    }

    const totalCents = input.lines.reduce((sum, line) => sum + toCents(line.amount), 0);
    const created = await client.rentalPaymentPlan.create({
      data: {
        tenantId,
        leaseId,
        legalCaseId,
        status: 'ACTIVE',
        totalAmount: fromCents(totalCents),
        currency: lease.currency,
        startDate: new Date(input.startDate),
        graceDays: input.graceDays ?? DEFAULT_GRACE_DAYS,
        notes: textOrNull(input.notes),
        createdByUserId: actor.userId,
        lines: {
          create: input.lines.map((line, index) => ({
            tenantId,
            sequence: index + 1,
            dueDate: new Date(line.dueDate),
            amount: fromCents(toCents(line.amount))
          }))
        }
      },
      include: PLAN_INCLUDE
    });

    if (legalCaseId) {
      await client.legalCaseJournalEntry.create({
        data: {
          tenantId,
          legalCaseId,
          kind: 'PLAN_CREATED',
          data: { planId: created.id, totalAmount: fromCents(totalCents), linesCount: input.lines.length },
          userId: actor.userId
        }
      });
    }
    await recordAuditEvent(client, {
      actorUserId: actor.userId,
      tenantId,
      actionKey: AuditActionKey.PAYMENT_PLAN_CREATED,
      entityType: 'RENTAL_PAYMENT_PLAN',
      entityId: created.id,
      payload: {
        planId: created.id,
        leaseId,
        legalCaseId,
        status: created.status,
        totalAmount: fromCents(totalCents),
        currency: created.currency,
        linesCount: input.lines.length,
        startDate: day(created.startDate),
        graceDays: created.graceDays
      }
    });
    return toView(created);
  });
}

export async function listPaymentPlans(tenantId: string, leaseId: string): Promise<PaymentPlanView[]> {
  const lease = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { id: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');
  const plans = await prisma.rentalPaymentPlan.findMany({
    where: { tenantId, leaseId },
    include: PLAN_INCLUDE,
    orderBy: { createdAt: 'desc' }
  });
  return plans.map(toView);
}

/** Pour le détail d'un dossier (`paymentPlans`). */
export async function loadPaymentPlansForCase(
  client: PrismaTransactionClient,
  tenantId: string,
  legalCaseId: string
): Promise<PaymentPlanView[]> {
  const plans = await client.rentalPaymentPlan.findMany({
    where: { tenantId, legalCaseId },
    include: PLAN_INCLUDE,
    orderBy: { createdAt: 'asc' }
  });
  return plans.map(toView);
}

export async function updatePaymentPlan(
  tenantId: string,
  planId: string,
  input: UpdatePaymentPlanInput,
  actor: { userId: string }
): Promise<PaymentPlanView> {
  return prisma.$transaction(async tx => {
    const client = tx as PrismaTransactionClient;
    const plan = await client.rentalPaymentPlan.findFirst({
      where: { id: planId, tenantId },
      include: PLAN_INCLUDE
    });
    if (!plan) throw new NotFoundError('Échéancier introuvable.');
    await assertLeaseWritable(client, tenantId, plan.leaseId);

    const data: Prisma.RentalPaymentPlanUncheckedUpdateInput = {};
    if (input.status === 'CANCELED') {
      if (plan.status !== 'ACTIVE') {
        throw new AppError('Seul un échéancier en cours peut être annulé.', 409, 'PAYMENT_PLAN_NOT_ACTIVE');
      }
      data.status = 'CANCELED';
    }
    if (input.signedAt !== undefined) data.signedAt = input.signedAt ? new Date(input.signedAt) : null;
    if (input.notes !== undefined) data.notes = textOrNull(input.notes);
    if (Object.keys(data).length === 0) return toView(plan);

    const updated = await client.rentalPaymentPlan.update({
      where: { id: planId, tenantId },
      data,
      include: PLAN_INCLUDE
    });
    if (data.status === 'CANCELED' && plan.legalCaseId) {
      await client.legalCaseJournalEntry.create({
        data: {
          tenantId,
          legalCaseId: plan.legalCaseId,
          kind: 'PLAN_CANCELED',
          data: { planId },
          userId: actor.userId
        }
      });
    }
    return toView(updated);
  });
}
