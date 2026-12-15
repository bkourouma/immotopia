/**
 * Passe quotidienne « suivi des plans de paiement » (spec 053, tâche quotidienne, contracts.md §4 et §9).
 *
 * Pour chaque échéancier ACTIVE de l'agence : les paiements du bail reçus depuis
 * `startDate` (RentalPayment SUCCESS) sont imputés dans l'ordre des lignes (cumul),
 * puis chaque ligne reçoit son statut. Une ligne en retard au-delà de `graceDays`
 * rompt le plan (journal PLAN_BROKEN + notification au gestionnaire, affichée dans
 * l'application seulement) ; toutes les lignes soldées l'achèvent (PLAN_COMPLETED).
 *
 * Idempotente : seuls les plans ACTIVE sont lus, la transition d'état est une mise à
 * jour conditionnelle (`status = ACTIVE`), donc la rupture n'est signalée qu'une fois.
 * Un plan en échec est journalisé sans bloquer les autres. Les plans annulés, rompus
 * ou achevés ne sont jamais touchés. Aucune écriture comptable (H8).
 * Appelée par `jobs/lease-endings-job.ts`, une agence à la fois, dans son contexte tenant.
 */
import { prisma, type PrismaTransactionClient } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { AuditActionKey } from '../../../types/audit-types';
import { recordAuditEvent } from '../../../services/audit-service';
import { notify } from '../../notifications';
import { createRecipientCache, resolveManagersWithPermission, type RecipientCache } from '../recipients';

const LITIGATION_VIEW = 'RENTAL_LITIGATION_VIEW';

export interface PaymentPlanTrackingInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

type LineStatus = 'PENDING' | 'PAID' | 'PARTIAL' | 'LATE';
type PlanOutcome = 'ACTIVE' | 'COMPLETED' | 'BROKEN';

const DAY_MS = 24 * 60 * 60 * 1000;

const toCents = (value: { toString(): string } | number | string): number => Math.round(Number(value.toString()) * 100);
const fromCents = (cents: number): string => (cents / 100).toFixed(2);

interface TrackedLine {
  id: string;
  sequence: number;
  dueDate: Date;
  amount: { toString(): string };
  paidAmount: { toString(): string };
  status: LineStatus;
}

interface TrackedPlan {
  id: string;
  leaseId: string;
  legalCaseId: string | null;
  startDate: Date;
  graceDays: number;
  createdByUserId: string | null;
  lease: { lease_number: string; created_by_user_id: string } | null;
  lines: TrackedLine[];
}

interface LineUpdate {
  id: string;
  paidCents: number;
  status: LineStatus;
}

/** Imputation pure : le cumul reçu remplit les lignes dans l'ordre. */
export function allocatePayments(
  lines: Array<Pick<TrackedLine, 'id' | 'sequence' | 'dueDate' | 'amount'>>,
  receivedCents: number,
  graceDays: number,
  today: Date
): { updates: LineUpdate[]; outcome: PlanOutcome } {
  let remaining = receivedCents;
  const updates: LineUpdate[] = [];
  for (const line of [...lines].sort((a, b) => a.sequence - b.sequence)) {
    const amountCents = toCents(line.amount);
    const paidCents = Math.max(0, Math.min(amountCents, remaining));
    remaining -= paidCents;
    const settled = paidCents >= amountCents;
    const overdue = line.dueDate.getTime() + graceDays * DAY_MS < today.getTime();
    let status: LineStatus = 'PENDING';
    if (settled) status = 'PAID';
    else if (overdue) status = 'LATE';
    else if (paidCents > 0) status = 'PARTIAL';
    updates.push({ id: line.id, paidCents, status });
  }
  let outcome: PlanOutcome = 'ACTIVE';
  if (updates.length > 0 && updates.every(u => u.status === 'PAID')) outcome = 'COMPLETED';
  else if (updates.some(u => u.status === 'LATE')) outcome = 'BROKEN';
  return { updates, outcome };
}

/** Somme des paiements réussis du bail reçus depuis `startDate`, en centimes. */
async function receivedSince(tenantId: string, leaseId: string, startDate: Date): Promise<number> {
  const result = await prisma.rentalPayment.aggregate({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      status: 'SUCCESS',
      OR: [{ succeeded_at: { gte: startDate } }, { succeeded_at: null, created_at: { gte: startDate } }]
    },
    _sum: { amount: true }
  });
  return result._sum.amount ? toCents(result._sum.amount) : 0;
}

async function persist(
  tenantId: string,
  plan: TrackedPlan,
  updates: LineUpdate[],
  outcome: PlanOutcome,
  now: Date
): Promise<{ linesChanged: boolean; transitioned: boolean }> {
  const byId = new Map(plan.lines.map(line => [line.id, line]));
  const changedLines = updates.filter(u => {
    const current = byId.get(u.id);
    return !current || toCents(current.paidAmount) !== u.paidCents || current.status !== u.status;
  });

  return prisma.$transaction(async tx => {
    const client = tx as PrismaTransactionClient;
    for (const u of changedLines) {
      await client.rentalPaymentPlanLine.updateMany({
        where: { id: u.id, tenantId, planId: plan.id },
        data: { paidAmount: fromCents(u.paidCents), status: u.status }
      });
    }
    if (outcome === 'ACTIVE') return { linesChanged: changedLines.length > 0, transitioned: false };

    // Transition conditionnelle : si un autre passage l'a déjà faite, rien n'est signalé deux fois.
    const moved = await client.rentalPaymentPlan.updateMany({
      where: { id: plan.id, tenantId, status: 'ACTIVE' },
      data: outcome === 'BROKEN' ? { status: 'BROKEN', brokenAt: now } : { status: 'COMPLETED' }
    });
    const transitioned = moved.count > 0;
    if (transitioned && plan.legalCaseId) {
      await client.legalCaseJournalEntry.create({
        data: {
          tenantId,
          legalCaseId: plan.legalCaseId,
          kind: outcome === 'BROKEN' ? 'PLAN_BROKEN' : 'PLAN_COMPLETED',
          data: { planId: plan.id }
        }
      });
    }
    if (transitioned) {
      // Un événement par changement d'état réel (la mise à jour conditionnelle l'a emporté), sans utilisateur.
      await recordAuditEvent(client, {
        actorUserId: null,
        actorType: 'SYSTEM',
        tenantId,
        actionKey: outcome === 'BROKEN' ? AuditActionKey.PAYMENT_PLAN_DEFAULTED : AuditActionKey.PAYMENT_PLAN_COMPLETED,
        entityType: 'RENTAL_PAYMENT_PLAN',
        entityId: plan.id,
        payload: {
          planId: plan.id,
          leaseId: plan.leaseId,
          legalCaseId: plan.legalCaseId,
          status: outcome === 'BROKEN' ? 'BROKEN' : 'COMPLETED',
          ...(outcome === 'BROKEN' ? { brokenAt: now.toISOString().slice(0, 10) } : {}),
          linesCount: updates.length,
          lateLinesCount: updates.filter(u => u.status === 'LATE').length
        }
      });
    }
    return { linesChanged: changedLines.length > 0, transitioned };
  });
}

/**
 * Destinataires de la rupture : le créateur du plan (à défaut du bail) s'il est membre actif et
 * a le droit contentieux ; sinon les administrateurs actifs qui l'ont. Personne : liste vide.
 */
function resolveBrokenRecipients(tenantId: string, plan: TrackedPlan, cache: RecipientCache): Promise<string[]> {
  return resolveManagersWithPermission({
    tenantId,
    permission: LITIGATION_VIEW,
    preferredUserId: plan.createdByUserId ?? plan.lease?.created_by_user_id ?? null,
    cache,
    adminsWhenPreferredLacksPermission: true
  }).then(users => users.map(user => user.id));
}

async function notifyBroken(tenantId: string, plan: TrackedPlan, cache: RecipientCache): Promise<void> {
  const recipients = await resolveBrokenRecipients(tenantId, plan, cache);
  if (recipients.length === 0) {
    logger.warn('Plan de paiement rompu : aucun destinataire avec le droit contentieux, rien n’est notifié', {
      tenantId,
      planId: plan.id
    });
    return;
  }
  const leaseLabel = plan.lease?.lease_number ?? plan.leaseId;
  await notify({
    tenantId,
    recipients: recipients.map(userId => ({ userId })),
    key: 'LEGAL_PAYMENT_PLAN_BROKEN',
    title: 'Échéancier de paiement rompu',
    body: `Rupture signalée : une échéance de l’échéancier amiable du bail ${leaseLabel} est en retard au-delà du délai de tolérance.`,
    link: `/tenant/${tenantId}/rental/leases/${plan.leaseId}`,
    channels: ['IN_APP'],
    relatedEntity: { type: 'RENTAL_PAYMENT_PLAN', id: plan.id },
    metadata: { planId: plan.id, leaseId: plan.leaseId, legalCaseId: plan.legalCaseId }
  });
}

async function trackOne(tenantId: string, plan: TrackedPlan, today: Date, cache: RecipientCache): Promise<boolean> {
  if (plan.lines.length === 0) return false;
  const received = await receivedSince(tenantId, plan.leaseId, plan.startDate);
  const { updates, outcome } = allocatePayments(plan.lines, received, plan.graceDays, today);
  const { linesChanged, transitioned } = await persist(tenantId, plan, updates, outcome, new Date());
  if (transitioned && outcome === 'BROKEN') {
    await notifyBroken(tenantId, plan, cache);
  }
  return linesChanged || transitioned;
}

export async function trackPaymentPlans({ tenantId, today }: PaymentPlanTrackingInput): Promise<{ count: number }> {
  const plans = await prisma.rentalPaymentPlan.findMany({
    where: { tenantId, status: 'ACTIVE' },
    select: {
      id: true,
      leaseId: true,
      legalCaseId: true,
      startDate: true,
      graceDays: true,
      createdByUserId: true,
      lease: { select: { lease_number: true, created_by_user_id: true } },
      lines: {
        orderBy: { sequence: 'asc' },
        select: { id: true, sequence: true, dueDate: true, amount: true, paidAmount: true, status: true }
      }
    }
  });

  let count = 0;
  const recipientCache = createRecipientCache();
  for (const plan of plans) {
    try {
      if (await trackOne(tenantId, plan, today, recipientCache)) count += 1;
    } catch (error) {
      logger.error('Suivi du plan de paiement en échec', {
        tenantId,
        planId: plan.id,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  return { count };
}
