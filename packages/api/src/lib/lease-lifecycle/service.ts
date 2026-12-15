import { LeaseEventType, Prisma, PropertyStatus, RentalInstallmentStatus, RentalLeaseStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../utils/database';
import type { PrismaTransactionClient } from '../../utils/database';
import { logAuditEvent, recordAuditEvent } from '../../services/audit-service';
import { badRequest, conflict, notFound } from '../errors';
import { roundMoney } from '../finance/money';
import { buildInstallmentForPeriod } from '../finance/installment-builder';
import { calculatePeriodEnd, listBillingPeriods } from '../rental/installment-periods';
import { appendThirdPartyMovementTx } from '../finance/ledger';
import {
  annulerPieceTx,
  compteLocataireDuBailTx,
  recalculateInstallmentStatuses
} from '../../services/rental-installment-service';
import { syncLotActivationsTx } from '../../services/lot-registry-service';
import { logger } from '../../utils/logger';
import { updatePropertyStatus } from '../../services/property-status-service';
import { assertLeaseWritable } from '../lease-endings/lease-guards';
import { generateLeaseEndingDocument } from '../lease-endings/documents/generate';
import { runWithTenantContext } from '../../utils/tenant-context';
import { effectiveRentAt } from './effective-rent';
import { assertNoLeaseOverlapTx } from './period-overlap';
import { t } from '../../i18n';
import { auPlusDeuxDecimales } from '../../utils/montant';
import { visibleIssues } from '../zod-compat';

/**
 * Vie d'un bail : révision du loyer, renouvellement, avenant, résiliation, et
 * solde de tout compte — lot 5 de la gestion locative.
 *
 * **Règle centrale : une échéance déjà RÉGLÉE, même en partie, ne se touche
 * pas.** Dans ce produit, toutes les échéances d'un bail sont facturées au
 * compte du locataire dès leur génération, jusqu'à la fin du bail. Réviser un
 * loyer recalcule donc les échéances non réglées de la période et inscrit
 * l'écart au compte du locataire (`ADJUSTMENT`, origine `LEASE_REVISION`) ;
 * résilier annule les échéances non réglées postérieures à la fin, avec leur
 * contre-passation. Une échéance réglée n'est jamais réécrite : la révision la
 * refuse, la résiliation la compte, pour un avoir à faire à la main.
 *
 * **Prorata au jour (décision H5).** La première et la dernière période d'un bail
 * sont facturées au nombre de jours couverts (`installment-builder`). Le
 * renouvellement complète donc le dernier mois de l'ancienne fin (jusque-là
 * prorata) quand le bail se prolonge, et la résiliation ramène le mois de fin au
 * prorata des jours jusqu'à la date de fin : dans les deux cas seulement si
 * l'échéance n'est ni réglée ni réglée en partie, sinon elle ne bouge pas et
 * l'événement le signale pour un avoir ou un complément à faire à la main.
 *
 * Avant ce lot, modifier le loyer d'un bail ne changeait que le bail : les
 * échéances déjà générées gardaient l'ancien montant, sans que rien le dise.
 */

const month = z.string().regex(/^\d{4}-\d{2}$/, 'Mois attendu au format AAAA-MM');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ');
/** Plus grand montant que les colonnes Decimal(12,2) savent porter (voir `rental/payment-schemas.ts`). */
const MONTANT_MAX = 9_999_999_999.99;
const MSG_TROP_ELEVE = 'Le montant dépasse le maximum autorisé (9 999 999 999,99).';
// Messages de validation Zod : traduits par le middleware d'erreur à l'exécution.
// @i18n-keys
const MSG_DECIMALES = 'Le montant ne peut pas avoir plus de deux décimales.';
// @i18n-keys
const MSG_CHARGES_NEGATIVES = 'Les charges ne peuvent pas être négatives';
// @i18n-keys
const MSG_LOYER_POSITIF = 'Le loyer doit être supérieur à 0';
/** Au plus deux décimales (utilitaire commun `utils/montant`). */
const deuxDecimales = auPlusDeuxDecimales;

const money = z.coerce
  .number()
  .nonnegative(MSG_CHARGES_NEGATIVES)
  .max(MONTANT_MAX, MSG_TROP_ELEVE)
  .refine(deuxDecimales, MSG_DECIMALES);
const positiveMoney = z.coerce
  .number()
  .positive(MSG_LOYER_POSITIF)
  .max(MONTANT_MAX, MSG_TROP_ELEVE)
  .refine(deuxDecimales, MSG_DECIMALES);

/**
 * Valide un corps de requête : la première erreur devient une 400 au message
 * lisible (le message générique « données invalides » masquerait la cause dans
 * la fenêtre de l'utilisateur).
 */
function parseInput<S extends z.ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issue = visibleIssues(result.error.issues)[0];
  throw badRequest(t(issue.message), { field: issue.path.join('.') });
}

const optionalText = z
  .string()
  .trim()
  .max(4000)
  .nullish()
  .transform(v => v || null);

/** Midi UTC : la date reste la même dans tous les fuseaux où on la relit. */
function parseDay(value: string, label: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  if (date.getUTCDate() !== d) throw badRequest(`${label} n'existe pas`);
  return date;
}

/** Index de période comparable : année × 12 + mois. */
const periodIndex = (year: number, monthNumber: number) => year * 12 + monthNumber;

/** Filtre Prisma « période ≥ (année, mois) ». */
function periodFrom(year: number, monthNumber: number): Prisma.RentalInstallmentWhereInput {
  return { OR: [{ period_year: { gt: year } }, { period_year: year, period_month: { gte: monthNumber } }] };
}

async function loadLease(tenantId: string, leaseId: string) {
  const lease = await prisma.rentalLease.findFirst({ where: { id: leaseId, tenant_id: tenantId } });
  if (!lease) throw notFound('Bail introuvable');
  return lease;
}

/**
 * Une seule règle (spec 053, correction 3) : un bail est « terminé » s'il porte un
 * événement `TERMINATION` OU si son statut est `ENDED` (posé à la main ou par la
 * tâche quotidienne). `status` est le statut du bail déjà chargé par l'appelant.
 */
async function isTerminated(tenantId: string, leaseId: string, status?: RentalLeaseStatus) {
  if (status === RentalLeaseStatus.ENDED) return true;
  return (await prisma.leaseEvent.count({ where: { tenantId, leaseId, type: LeaseEventType.TERMINATION } })) > 0;
}

type EventRow = Prisma.LeaseEventGetPayload<Record<string, never>>;
const num = (value: Prisma.Decimal | null) => (value === null ? null : Number(value));
const iso = (value: Date | null) => (value ? value.toISOString() : null);

function toDto(event: EventRow, names: Map<string, string>) {
  return {
    id: event.id,
    type: event.type,
    effectiveDate: event.effectiveDate.toISOString(),
    previousRent: num(event.previousRent),
    newRent: num(event.newRent),
    previousCharges: num(event.previousCharges),
    newCharges: num(event.newCharges),
    revisionRate: num(event.revisionRate),
    previousEndDate: iso(event.previousEndDate),
    newEndDate: iso(event.newEndDate),
    noticeDate: iso(event.noticeDate),
    initiatedBy: event.initiatedBy,
    moveOutDate: iso(event.moveOutDate),
    summary: event.summary,
    details: (event.details as Record<string, number> | null) ?? null,
    createdAt: event.createdAt.toISOString(),
    createdByName: event.createdByUserId ? (names.get(event.createdByUserId) ?? null) : null
  };
}

async function namesOf(ids: Array<string | null>) {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (!unique.length) return new Map<string, string>();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, fullName: true, email: true }
  });
  return new Map(users.map(u => [u.id, u.fullName || u.email]));
}

async function eventDto(event: EventRow) {
  return toDto(event, await namesOf([event.createdByUserId]));
}

function audit(
  actorUserId: string | undefined,
  tenantId: string,
  leaseId: string,
  actionKey: string,
  payload: unknown
) {
  logAuditEvent({
    actorUserId: actorUserId ?? null,
    tenantId,
    actionKey,
    entityType: 'RENTAL_LEASE',
    entityId: leaseId,
    payload: payload as Record<string, unknown>
  } as any);
}

/** Variante transactionnelle de `audit` : pour les actions critiques (pas de commit sans trace). */
async function auditTx(
  tx: Parameters<typeof recordAuditEvent>[0],
  actorUserId: string | undefined,
  tenantId: string,
  leaseId: string,
  actionKey: string,
  payload: unknown
) {
  await recordAuditEvent(tx, {
    actorUserId: actorUserId ?? null,
    tenantId,
    actionKey,
    entityType: 'RENTAL_LEASE',
    entityId: leaseId,
    payload: payload as Record<string, unknown>
  } as any);
}

// ---------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------

export async function getLeaseEvents(tenantId: string, leaseId: string) {
  const lease = await loadLease(tenantId, leaseId);
  const events = await prisma.leaseEvent.findMany({
    where: { tenantId, leaseId },
    orderBy: [{ effectiveDate: 'desc' }, { createdAt: 'desc' }]
  });
  const names = await namesOf(events.map(e => e.createdByUserId));
  return {
    events: events.map(e => toDto(e, names)),
    lease: {
      status: lease.status,
      startDate: lease.start_date.toISOString(),
      endDate: iso(lease.end_date),
      currency: lease.currency,
      rentAmount: Number(lease.rent_amount),
      serviceChargeAmount: Number(lease.service_charge_amount),
      moveOutDate: iso(lease.move_out_date),
      terminated: lease.status === RentalLeaseStatus.ENDED || events.some(e => e.type === LeaseEventType.TERMINATION)
    }
  };
}

// ---------------------------------------------------------------------------
// Révision
// ---------------------------------------------------------------------------

const revisionSchema = z.object({
  effectiveMonth: month,
  newRent: positiveMoney,
  newCharges: money.optional(),
  revisionRate: z.coerce.number().min(-100).max(1000).nullish(),
  summary: optionalText
});

/** Montant facturé d'une échéance, pénalités comprises. */
function installmentTotal(i: {
  amount_rent: Prisma.Decimal;
  amount_service: Prisma.Decimal;
  amount_other_fees: Prisma.Decimal;
  penalty_amount: Prisma.Decimal;
}) {
  return Number(i.amount_rent) + Number(i.amount_service) + Number(i.amount_other_fees) + Number(i.penalty_amount);
}

const UNPAID_STATUSES = [RentalInstallmentStatus.DRAFT, RentalInstallmentStatus.DUE, RentalInstallmentStatus.OVERDUE];

/** Filtre « réglée, même en partie ». */
const SETTLED: Prisma.RentalInstallmentWhereInput = {
  OR: [{ amount_paid: { gt: 0 } }, { status: { in: [RentalInstallmentStatus.PAID, RentalInstallmentStatus.PARTIAL] } }]
};

/** Bail nécessaire au calcul d'une échéance (dates, cycle, devise) : le prorata (H5) en dépend. */
type PricedLease = Pick<
  Prisma.RentalLeaseGetPayload<Record<string, never>>,
  'id' | 'tenant_id' | 'start_date' | 'end_date' | 'billing_frequency' | 'due_day_of_month' | 'currency'
>;

/**
 * Recalcule les échéances non réglées d'un bail à partir d'un mois, dans la
 * transaction de l'appelant. Une échéance déjà facturée voit son écart inscrit
 * au compte du locataire, une pièce par révision et par échéance.
 */
async function reprice(
  tx: PrismaTransactionClient,
  params: {
    tenantId: string;
    leaseId: string;
    eventId: string;
    from: { year: number; month: number };
    rent: number;
    charges: number;
    lease: PricedLease;
  }
) {
  const { tenantId, leaseId, eventId, from, rent, charges, lease } = params;
  const targets = await tx.rentalInstallment.findMany({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      status: { in: UNPAID_STATUSES },
      amount_paid: 0,
      ...periodFrom(from.year, from.month)
    },
    select: {
      id: true,
      status: true,
      period_year: true,
      period_month: true,
      due_date: true,
      amount_rent: true,
      amount_service: true,
      amount_other_fees: true,
      penalty_amount: true
    }
  });
  if (!targets.length) return 0;

  const account = await compteLocataireDuBailTx(tx, tenantId, leaseId);
  // Toutes les révisions du bail (celle-ci comprise, déjà écrite) : chaque
  // période prend le loyer EFFECTIF à sa date, et non le montant de la seule
  // révision en cours. Sinon, A (1/12 à 120 000) puis B (1/11 à 115 000) ferait
  // repasser décembre à 115 000.
  const revisions = await tx.leaseEvent.findMany({
    where: { tenantId, leaseId, type: LeaseEventType.REVISION },
    orderBy: { createdAt: 'asc' },
    select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
  });
  let repriced = 0;
  for (const inst of targets) {
    const effective = effectiveRentAt(
      { rent_amount: rent, service_charge_amount: charges },
      revisions,
      new Date(Date.UTC(inst.period_year, inst.period_month - 1, 1, 12))
    );
    // Le montant passe par le même calcul que la génération (prorata au jour, H5) :
    // la première et la dernière période restent au prorata, arrondies par devise.
    const built = buildInstallmentForPeriod(
      {
        ...lease,
        rent_amount: new Prisma.Decimal(effective.rent),
        service_charge_amount: new Prisma.Decimal(effective.charges)
      },
      inst.period_year,
      inst.period_month
    );
    if (!built.included) continue;
    const periodRent = Number(built.data.amount_rent);
    const periodCharges = Number(built.data.amount_service);
    // Une échéance dont le loyer EFFECTIF ne change pas (une révision existante
    // l'emporte sur le loyer de base de la fiche) n'est ni écrite ni comptée :
    // annoncer « N échéances recalculées » pour rien trompait l'utilisateur.
    if (
      roundMoney(periodRent) === roundMoney(Number(inst.amount_rent)) &&
      roundMoney(periodCharges) === roundMoney(Number(inst.amount_service))
    ) {
      continue;
    }
    repriced++;
    const before = installmentTotal(inst);
    await tx.rentalInstallment.update({
      where: { id: inst.id, tenant_id: tenantId },
      data: { amount_rent: new Prisma.Decimal(periodRent), amount_service: new Prisma.Decimal(periodCharges) }
    });
    await tx.rentalInstallmentItem.updateMany({
      where: { tenant_id: tenantId, installment_id: inst.id, charge_type: 'RENT' },
      data: { amount: new Prisma.Decimal(periodRent) }
    });
    await tx.rentalInstallmentItem.updateMany({
      where: { tenant_id: tenantId, installment_id: inst.id, charge_type: 'SERVICE_CHARGE' },
      data: { amount: new Prisma.Decimal(periodCharges) }
    });

    // Un brouillon n'a rien inscrit : rien à ajuster.
    if (inst.status === RentalInstallmentStatus.DRAFT || !account) continue;
    const diff = roundMoney(
      periodRent + periodCharges + Number(inst.amount_other_fees) + Number(inst.penalty_amount) - before
    );
    if (diff === 0) continue;
    await appendThirdPartyMovementTx(tx, {
      tenantId,
      accountId: account.accountId,
      type: 'ADJUSTMENT',
      billed: diff > 0 ? diff : undefined,
      settled: diff < 0 ? -diff : undefined,
      label: `Révision du loyer — échéance ${String(inst.period_month).padStart(2, '0')}/${inst.period_year}`,
      sourceType: 'LEASE_REVISION',
      sourceId: `${inst.id}:${eventId}`,
      leaseId,
      movementDate: inst.due_date
    } as any);
  }
  return repriced;
}

type AdjustableInstallment = {
  id: string;
  status: RentalInstallmentStatus;
  period_year: number;
  period_month: number;
  due_date: Date;
  amount_rent: Prisma.Decimal;
  amount_service: Prisma.Decimal;
  amount_other_fees: Prisma.Decimal;
  penalty_amount: Prisma.Decimal;
  amount_paid: Prisma.Decimal;
};

const ADJUSTABLE_SELECT = {
  id: true,
  status: true,
  period_year: true,
  period_month: true,
  due_date: true,
  amount_rent: true,
  amount_service: true,
  amount_other_fees: true,
  penalty_amount: true,
  amount_paid: true
} as const;

/** Échéance non réglée : aucun paiement, statut Brouillon, À payer ou En retard. */
function isUntouchedInstallment(inst: Pick<AdjustableInstallment, 'status' | 'amount_paid'>) {
  return (UNPAID_STATUSES as RentalInstallmentStatus[]).includes(inst.status) && Number(inst.amount_paid) === 0;
}

/**
 * Réécrit le loyer et les charges d'une échéance NON réglée, et inscrit l'écart
 * au compte du locataire (`ADJUSTMENT`, origine `LEASE_REVISION`, pièce
 * `<échéance>:<motif>` : `soldePieceTx` la retrouve pour une annulation
 * ultérieure). Même mécanisme que `reprice`. Un brouillon n'a rien inscrit : ses
 * montants changent, le compte non. Retourne vrai si quelque chose a changé.
 */
async function adjustInstallmentAmountsTx(
  tx: PrismaTransactionClient,
  params: {
    tenantId: string;
    leaseId: string;
    inst: AdjustableInstallment;
    rent: number;
    charges: number;
    reason: string;
    label: string;
  }
): Promise<boolean> {
  const { tenantId, leaseId, inst, rent, charges, reason, label } = params;
  if (
    roundMoney(rent) === roundMoney(Number(inst.amount_rent)) &&
    roundMoney(charges) === roundMoney(Number(inst.amount_service))
  ) {
    return false;
  }
  const before = installmentTotal(inst);
  await tx.rentalInstallment.update({
    where: { id: inst.id, tenant_id: tenantId },
    data: { amount_rent: new Prisma.Decimal(rent), amount_service: new Prisma.Decimal(charges) }
  });
  await tx.rentalInstallmentItem.updateMany({
    where: { tenant_id: tenantId, installment_id: inst.id, charge_type: 'RENT' },
    data: { amount: new Prisma.Decimal(rent) }
  });
  await tx.rentalInstallmentItem.updateMany({
    where: { tenant_id: tenantId, installment_id: inst.id, charge_type: 'SERVICE_CHARGE' },
    data: { amount: new Prisma.Decimal(charges) }
  });
  if (inst.status === RentalInstallmentStatus.DRAFT) return true;
  const account = await compteLocataireDuBailTx(tx, tenantId, leaseId);
  if (!account) return true;
  const diff = roundMoney(rent + charges + Number(inst.amount_other_fees) + Number(inst.penalty_amount) - before);
  if (diff === 0) return true;
  await appendThirdPartyMovementTx(tx, {
    tenantId,
    accountId: account.accountId,
    type: 'ADJUSTMENT',
    billed: diff > 0 ? diff : undefined,
    settled: diff < 0 ? -diff : undefined,
    label,
    sourceType: 'LEASE_REVISION',
    sourceId: `${inst.id}:${reason}`,
    leaseId,
    movementDate: inst.due_date
  } as any);
  return true;
}

/**
 * Dernière période de facturation d'un bail jusqu'à `end` : son (année, mois) et
 * si elle est écourtée par `end` (fin avant le dernier jour de la période
 * nominale). `null` si le bail n'a aucune période à cette date.
 */
function lastPeriodUntil(
  startDate: Date,
  end: Date,
  frequency: Parameters<typeof listBillingPeriods>[2]
): { year: number; month: number; shortened: boolean } | null {
  const periods = listBillingPeriods(new Date(startDate), new Date(end), frequency);
  const last = periods[periods.length - 1];
  if (!last) return null;
  const nominalEnd = calculatePeriodEnd(last.start, frequency);
  return {
    year: last.start.getFullYear(),
    month: last.start.getMonth() + 1,
    shortened: last.end.getTime() < nominalEnd.getTime()
  };
}

/**
 * Modification du loyer ou des charges par la fiche du bail : recalcule, dans
 * la transaction de l'appelant, les échéances NON COMMENCÉES (période après le
 * mois courant) et sans aucun paiement. Les échéances payées, partielles,
 * échues ou du mois en cours ne bougent pas (BUG-2026-11-03-018). Retourne le
 * nombre d'échéances recalculées.
 */
export async function repriceUnstartedInstallmentsTx(
  tx: PrismaTransactionClient,
  params: { tenantId: string; leaseId: string; rent: number; charges: number; now?: Date; lease?: PricedLease }
) {
  const now = params.now ?? new Date();
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const lease =
    params.lease ?? (await tx.rentalLease.findFirst({ where: { id: params.leaseId, tenant_id: params.tenantId } }));
  if (!lease) throw notFound('Bail introuvable');
  return reprice(tx, {
    lease,
    tenantId: params.tenantId,
    leaseId: params.leaseId,
    eventId: `EDIT-${now.getTime()}`,
    from: { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1 },
    rent: params.rent,
    charges: params.charges
  });
}

export async function reviseRent(tenantId: string, leaseId: string, body: unknown, actorUserId?: string) {
  const input = parseInput(revisionSchema, body);
  await assertLeaseWritable(prisma, tenantId, leaseId);
  const lease = await loadLease(tenantId, leaseId);
  if (await isTerminated(tenantId, leaseId, lease.status))
    throw conflict('Ce bail est résilié : son loyer ne se révise plus.');
  if (lease.status === RentalLeaseStatus.CANCELED) throw conflict('Ce bail est annulé.');

  const [year, monthNumber] = input.effectiveMonth.split('-').map(Number);
  const start = lease.start_date;
  if (periodIndex(year, monthNumber) < periodIndex(start.getUTCFullYear(), start.getUTCMonth() + 1)) {
    throw badRequest('Le mois d’effet précède le début du bail.');
  }

  // Une échéance réglée, même en partie, ne se réécrit pas.
  const settled = await prisma.rentalInstallment.count({
    where: {
      tenant_id: tenantId,
      lease_id: leaseId,
      status: { not: RentalInstallmentStatus.CANCELED },
      AND: [SETTLED, periodFrom(year, monthNumber)]
    }
  });
  if (settled > 0) {
    throw conflict(
      'Des échéances de cette période sont déjà réglées, même en partie : choisissez un mois d’effet postérieur.'
    );
  }

  const effectiveDate = new Date(Date.UTC(year, monthNumber - 1, 1, 12));
  // Une révision a une date d'effet : le loyer du bail ne change que ce jour-là
  // (`applyDueRevisions`). Avant, la révision est « planifiée » et les
  // indicateurs gardent l'ancien loyer (BUG-2026-09-30-068).
  const planned = effectiveDate.getTime() > Date.now();
  const event = await prisma.$transaction(async tx => {
    // Loyer et charges EFFECTIFS juste avant cette date d'effet : le « précédent »
    // d'une révision n'est pas le loyer courant du bail, qui peut déjà porter une
    // révision appliquée (datée plus tard) ou ignorer une révision planifiée
    // (datée plus tôt).
    const existing = await tx.leaseEvent.findMany({
      where: { tenantId, leaseId, type: LeaseEventType.REVISION },
      orderBy: [{ createdAt: 'asc' }],
      select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
    });
    const before = effectiveRentAt(
      { rent_amount: lease.rent_amount, service_charge_amount: lease.service_charge_amount },
      existing,
      effectiveDate
    );
    const newCharges = input.newCharges ?? before.charges;
    const created = await tx.leaseEvent.create({
      data: {
        tenantId,
        leaseId,
        type: LeaseEventType.REVISION,
        effectiveDate,
        previousRent: new Prisma.Decimal(before.rent),
        newRent: new Prisma.Decimal(input.newRent),
        previousCharges: new Prisma.Decimal(before.charges),
        newCharges: new Prisma.Decimal(newCharges),
        details: { planned },
        revisionRate:
          input.revisionRate === null || input.revisionRate === undefined
            ? null
            : new Prisma.Decimal(input.revisionRate),
        summary: input.summary,
        createdByUserId: actorUserId ?? null
      }
    });
    // Le loyer en vigueur du bail suit la MÊME règle que les échéances : la
    // révision à la date d'effet la plus récente (à date égale, la dernière
    // saisie) parmi celles dont le jour est arrivé. Une révision saisie après
    // coup mais datée plus tôt ne réécrit donc pas le loyer en vigueur
    // (BUG-2026-11-04-016).
    if (!planned) {
      const revisions = await tx.leaseEvent.findMany({
        where: { tenantId, leaseId, type: LeaseEventType.REVISION },
        orderBy: [{ createdAt: 'asc' }],
        select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
      });
      const inForce = effectiveRentAt(
        { rent_amount: lease.rent_amount, service_charge_amount: lease.service_charge_amount },
        revisions,
        new Date()
      );
      await tx.rentalLease.update({
        where: { id: leaseId, tenant_id: tenantId },
        data: {
          rent_amount: new Prisma.Decimal(inForce.rent),
          service_charge_amount: new Prisma.Decimal(inForce.charges)
        }
      });
    }
    const updated = await reprice(tx, {
      tenantId,
      leaseId,
      eventId: created.id,
      from: { year, month: monthNumber },
      rent: input.newRent,
      charges: newCharges,
      lease
    });
    return tx.leaseEvent.update({
      where: { id: created.id, tenantId },
      data: { details: { installmentsUpdated: updated, planned } }
    });
  });
  audit(actorUserId, tenantId, leaseId, 'RENTAL_LEASE_RENT_REVISED', input);
  return eventDto(event);
}

// ---------------------------------------------------------------------------
// Renouvellement
// ---------------------------------------------------------------------------

const renewalSchema = z.object({
  newEndDate: day,
  newRent: positiveMoney.optional(),
  newCharges: money.optional(),
  summary: optionalText,
  /** `TACIT` : reconduction appliquée par la tâche quotidienne ; défaut `EXPRESS`. */
  mode: z.enum(['TACIT', 'EXPRESS']).optional(),
  /** Produit l'avenant de renouvellement (`RENEWAL_ADDENDUM`) après l'enregistrement. */
  generateAddendum: z.boolean().optional(),
  /** Crée une demande de signature sur l'avenant : exige `generateAddendum`. */
  sendForSignature: z.boolean().optional()
});

export async function renewLease(tenantId: string, leaseId: string, body: unknown, actorUserId?: string) {
  const input = parseInput(renewalSchema, body);
  if (input.sendForSignature && !input.generateAddendum) {
    throw badRequest('L’envoi pour signature exige la génération de l’avenant.');
  }
  await assertLeaseWritable(prisma, tenantId, leaseId);
  const lease = await loadLease(tenantId, leaseId);
  if (await isTerminated(tenantId, leaseId, lease.status))
    throw conflict('Ce bail est résilié : il ne se renouvelle plus.');
  if (lease.status === RentalLeaseStatus.CANCELED) throw conflict('Ce bail est annulé.');
  if (!lease.end_date) {
    throw badRequest('Ce bail est à durée indéterminée : il n’a pas de fin à repousser.');
  }

  const newEnd = parseDay(input.newEndDate, 'La nouvelle date de fin');
  if (newEnd.getTime() <= lease.end_date.getTime()) {
    throw badRequest('La nouvelle date de fin doit être postérieure à la fin actuelle du bail.');
  }

  // Le nouveau loyer vaut à partir du premier mois qui suit l'ancienne fin.
  const oldEnd = lease.end_date;
  const firstNew = { year: oldEnd.getUTCFullYear(), month: oldEnd.getUTCMonth() + 2 };
  if (firstNew.month > 12) {
    firstNew.month -= 12;
    firstNew.year += 1;
  }
  const rent = input.newRent ?? Number(lease.rent_amount);
  const charges = input.newCharges ?? Number(lease.service_charge_amount);
  const priceChanges = rent !== Number(lease.rent_amount) || charges !== Number(lease.service_charge_amount);
  // Le nouveau loyer vaut à partir de `firstNew` : tant que ce jour n'est pas
  // venu, le bail garde l'ancien (révision planifiée, voir `reviseRent`).
  const renewalEffective = new Date(Date.UTC(firstNew.year, firstNew.month - 1, 1, 12));
  const plannedPrice = priceChanges && renewalEffective.getTime() > Date.now();

  const result = await prisma.$transaction(async tx => {
    // Verrou de ligne en tête : deux renouvellements simultanés (tâche quotidienne et
    // gestionnaire) s'exécutent l'un après l'autre et ne repoussent pas deux fois la même fin.
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) throw notFound('Bail introuvable');
    // Relecture de la fin et du statut sous verrou.
    const current = await tx.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { end_date: true, status: true }
    });
    if (!current) throw notFound('Bail introuvable');
    if (current.status === RentalLeaseStatus.ENDED) throw conflict('Ce bail est résilié : il ne se renouvelle plus.');
    if (current.status === RentalLeaseStatus.CANCELED) throw conflict('Ce bail est annulé.');
    if (current.end_date && newEnd.getTime() <= current.end_date.getTime()) {
      throw badRequest('La nouvelle date de fin doit être postérieure à la fin actuelle du bail.');
    }
    // La fin repoussée ne doit pas empiéter sur un autre bail du bien (H39).
    await assertNoLeaseOverlapTx(tx, {
      tenantId,
      propertyId: lease.property_id,
      startDate: lease.start_date,
      endDate: newEnd,
      excludeLeaseId: leaseId
    });
    const updatedLease = await tx.rentalLease.update({
      where: { id: leaseId, tenant_id: tenantId },
      data: {
        end_date: newEnd,
        ...(plannedPrice
          ? {}
          : { rent_amount: new Prisma.Decimal(rent), service_charge_amount: new Prisma.Decimal(charges) })
      }
    });
    // Un bail termine qui repart redevient ACTIVE : le logement recompte (D1). Le garde-fou
    // `isTerminated` écarte déjà les baux ENDED ; le bloc reste pour le registre des lots.
    if (lease.status === RentalLeaseStatus.ENDED) {
      await syncLotActivationsTx(
        tx,
        tenantId,
        { propertyIds: [updatedLease.property_id] },
        {
          actorUserId: actorUserId ?? null,
          reason: 'LEASE_RENEWED'
        }
      );
    }

    // Échéances de la nouvelle période, au loyer en vigueur, sans doublon.
    let created = 0;
    // Un bail qui finit un 1er du mois (hors mois de début) n'a jamais facturé ce
    // mois-là : le générateur retire une période réduite au seul dernier jour. Le
    // renouvellement la facture, sinon un mois de loyer manquerait entre les deux
    // périodes. `exists` écarte toute échéance déjà présente.
    const startsInOldEndMonth =
      oldEnd.getUTCDate() === 1 &&
      periodIndex(oldEnd.getUTCFullYear(), oldEnd.getUTCMonth() + 1) >
        periodIndex(lease.start_date.getUTCFullYear(), lease.start_date.getUTCMonth() + 1);
    let cursor = startsInOldEndMonth
      ? { year: oldEnd.getUTCFullYear(), month: oldEnd.getUTCMonth() + 1 }
      : { ...firstNew };
    const last = periodIndex(newEnd.getUTCFullYear(), newEnd.getUTCMonth() + 1);
    // Chaque période prend le loyer EFFECTIF à sa date : les révisions déjà
    // planifiées comptent, et le nouveau prix du renouvellement (inscrit plus
    // bas comme révision) s'y ajoute dès son jour d'effet.
    const plannedRevisions = await tx.leaseEvent.findMany({
      where: { tenantId, leaseId, type: LeaseEventType.REVISION },
      orderBy: { createdAt: 'asc' },
      select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
    });
    // Loyer et charges EFFECTIFS à la date du renouvellement : le « précédent » des
    // événements n'est pas le loyer courant du bail (révision déjà appliquée plus
    // tard ou révision planifiée ignorée).
    const beforeRenewal = effectiveRentAt(
      { rent_amount: Number(lease.rent_amount), service_charge_amount: Number(lease.service_charge_amount) },
      plannedRevisions,
      renewalEffective
    );
    const revisionsForPeriods = priceChanges
      ? [...plannedRevisions, { effectiveDate: renewalEffective, newRent: rent, newCharges: charges }]
      : plannedRevisions;
    // Prorata au jour (décision H5) : si la période de l'ancienne fin avait été
    // facturée au prorata (fin de bail en cours de période), le bail se prolonge
    // au-delà : elle est complétée au montant de la nouvelle fin (mois plein, ou
    // prorata de la nouvelle fin). Seulement si elle porte encore exactement le
    // montant prorata de l'ancienne fin (une échéance générée avant la décision H5,
    // ou modifiée à la main, n'est pas recalculée) et si elle n'est ni réglée ni
    // réglée en partie ; sinon elle ne bouge pas et l'événement le signale.
    let proratedMonthCompleted = false;
    let proratedMonthNotCompleted = false;
    const oldLast = lastPeriodUntil(lease.start_date, oldEnd, lease.billing_frequency);
    if (oldLast?.shortened) {
      const inst = await tx.rentalInstallment.findFirst({
        where: { tenant_id: tenantId, lease_id: leaseId, period_year: oldLast.year, period_month: oldLast.month },
        select: ADJUSTABLE_SELECT
      });
      if (inst && inst.status !== RentalInstallmentStatus.CANCELED) {
        const periodDate = new Date(Date.UTC(oldLast.year, oldLast.month - 1, 1, 12));
        const base = {
          rent_amount: Number(lease.rent_amount),
          service_charge_amount: Number(lease.service_charge_amount)
        };
        const asOld = effectiveRentAt(base, plannedRevisions, periodDate);
        const asNew = effectiveRentAt(base, revisionsForPeriods, periodDate);
        const builtOld = buildInstallmentForPeriod(
          {
            ...lease,
            rent_amount: new Prisma.Decimal(asOld.rent),
            service_charge_amount: new Prisma.Decimal(asOld.charges)
          },
          oldLast.year,
          oldLast.month
        );
        const builtNew = buildInstallmentForPeriod(
          {
            ...updatedLease,
            rent_amount: new Prisma.Decimal(asNew.rent),
            service_charge_amount: new Prisma.Decimal(asNew.charges)
          },
          oldLast.year,
          oldLast.month
        );
        if (builtOld.included && builtNew.included) {
          const same = (a: unknown, b: unknown) => roundMoney(Number(a)) === roundMoney(Number(b));
          const wasProrated =
            same(inst.amount_rent, builtOld.data.amount_rent) &&
            same(inst.amount_service, builtOld.data.amount_service);
          const changes =
            !same(builtOld.data.amount_rent, builtNew.data.amount_rent) ||
            !same(builtOld.data.amount_service, builtNew.data.amount_service);
          if (wasProrated && changes) {
            if (isUntouchedInstallment(inst)) {
              proratedMonthCompleted = await adjustInstallmentAmountsTx(tx, {
                tenantId,
                leaseId,
                inst,
                rent: Number(builtNew.data.amount_rent),
                charges: Number(builtNew.data.amount_service),
                reason: `RENEWAL-${input.newEndDate}`,
                label: `Renouvellement du bail — échéance ${String(inst.period_month).padStart(2, '0')}/${inst.period_year} complétée`
              });
            } else {
              proratedMonthNotCompleted = true;
            }
          }
        }
      }
    }
    while (periodIndex(cursor.year, cursor.month) <= last) {
      const effective = effectiveRentAt(
        { rent_amount: Number(lease.rent_amount), service_charge_amount: Number(lease.service_charge_amount) },
        revisionsForPeriods,
        new Date(Date.UTC(cursor.year, cursor.month - 1, 1, 12))
      );
      const built = buildInstallmentForPeriod(
        {
          ...updatedLease,
          rent_amount: new Prisma.Decimal(effective.rent),
          service_charge_amount: new Prisma.Decimal(effective.charges)
        },
        cursor.year,
        cursor.month
      );
      if (built.included) {
        const exists = await tx.rentalInstallment.findUnique({
          where: {
            lease_id_period_year_period_month: {
              lease_id: leaseId,
              period_year: cursor.year,
              period_month: cursor.month
            }
          },
          select: { id: true }
        });
        if (!exists) {
          await tx.rentalInstallment.create({ data: built.data });
          created += 1;
        }
      }
      cursor =
        cursor.month === 12 ? { year: cursor.year + 1, month: 1 } : { year: cursor.year, month: cursor.month + 1 };
    }

    const renewal = await tx.leaseEvent.create({
      data: {
        tenantId,
        leaseId,
        type: LeaseEventType.RENEWAL,
        effectiveDate: new Date(Date.UTC(firstNew.year, firstNew.month - 1, 1, 12)),
        previousEndDate: oldEnd,
        newEndDate: newEnd,
        previousRent: new Prisma.Decimal(beforeRenewal.rent),
        newRent: new Prisma.Decimal(rent),
        previousCharges: new Prisma.Decimal(beforeRenewal.charges),
        newCharges: new Prisma.Decimal(charges),
        summary: input.summary,
        details: {
          mode: input.mode ?? 'EXPRESS',
          installmentsCreated: created,
          ...(proratedMonthCompleted ? { proratedMonthCompleted: true } : {}),
          // Mois de l'ancienne fin facturé au prorata mais déjà réglé (même en
          // partie) : il garde son montant, le complément est à facturer à la main.
          ...(proratedMonthNotCompleted ? { proratedMonthNotCompleted: true } : {})
        },
        createdByUserId: actorUserId ?? null
      }
    });

    // Un nouveau loyer au renouvellement est aussi une révision : on
    // l'inscrit comme telle, pour que l'histoire du loyer se lise d'un trait.
    const revision = priceChanges
      ? await tx.leaseEvent.create({
          data: {
            tenantId,
            leaseId,
            type: LeaseEventType.REVISION,
            effectiveDate: new Date(Date.UTC(firstNew.year, firstNew.month - 1, 1, 12)),
            previousRent: new Prisma.Decimal(beforeRenewal.rent),
            newRent: new Prisma.Decimal(rent),
            previousCharges: new Prisma.Decimal(beforeRenewal.charges),
            newCharges: new Prisma.Decimal(charges),
            summary: 'Nouveau loyer au renouvellement',
            details: { installmentsUpdated: 0, planned: plannedPrice },
            createdByUserId: actorUserId ?? null
          }
        })
      : null;
    return { renewal, revision };
  });

  // Les nouvelles échéances suivent le sort des autres : leur statut est
  // recalculé, ce qui les inscrit au compte du locataire comme à la génération.
  await recalculateInstallmentStatuses(tenantId, leaseId);
  audit(actorUserId, tenantId, leaseId, 'RENTAL_LEASE_RENEWED', input);
  let addendumDocumentId: string | null = null;
  let signatureRequestId: string | null = null;
  if (input.generateAddendum) {
    if (!actorUserId) {
      logger.warn('Renewal addendum not generated: no acting user', { tenantId, leaseId });
    } else {
      try {
        const generated = await generateLeaseEndingDocument({
          tenantId,
          leaseId,
          actorUserId,
          docType: 'RENEWAL_ADDENDUM',
          leaseEventId: result.renewal.id,
          sendForSignature: input.sendForSignature === true
        });
        addendumDocumentId = generated.document.id;
        signatureRequestId = generated.signatureRequestId ?? null;
      } catch (err) {
        // Le renouvellement est enregistré : l'avenant se régénère depuis le bail.
        logger.warn('Renewal addendum generation failed', {
          tenantId,
          leaseId,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }
  const names = await namesOf([actorUserId ?? null]);
  return {
    renewal: toDto(result.renewal, names),
    revision: result.revision ? toDto(result.revision, names) : null,
    addendumDocumentId,
    signatureRequestId
  };
}

// ---------------------------------------------------------------------------
// Avenant
// ---------------------------------------------------------------------------

const amendmentSchema = z.object({
  effectiveDate: day,
  summary: z.string().trim().min(3, 'L’objet de l’avenant est requis').max(4000)
});

export async function recordAmendment(tenantId: string, leaseId: string, body: unknown, actorUserId?: string) {
  const input = parseInput(amendmentSchema, body);
  await assertLeaseWritable(prisma, tenantId, leaseId);
  await loadLease(tenantId, leaseId);
  const event = await prisma.leaseEvent.create({
    data: {
      tenantId,
      leaseId,
      type: LeaseEventType.AMENDMENT,
      effectiveDate: parseDay(input.effectiveDate, 'La date d’effet'),
      summary: input.summary,
      createdByUserId: actorUserId ?? null
    }
  });
  audit(actorUserId, tenantId, leaseId, 'RENTAL_LEASE_AMENDED', input);
  // Correction 6 : l'avenant est aussi produit en document. Toute erreur (501 compris,
  // tant que le générateur n'est pas livré) est journalisée : l'avenant reste enregistré.
  if (actorUserId) {
    try {
      await generateLeaseEndingDocument({
        tenantId,
        leaseId,
        actorUserId,
        docType: 'LEASE_AMENDMENT',
        leaseEventId: event.id
      });
    } catch (err) {
      logger.warn('Amendment document generation failed', {
        tenantId,
        leaseId,
        error: err instanceof Error ? err.message : String(err)
      });
    }
  } else {
    logger.warn('Amendment document not generated: no acting user', { tenantId, leaseId });
  }
  return eventDto(event);
}

// ---------------------------------------------------------------------------
// Résiliation
// ---------------------------------------------------------------------------

const terminationSchema = z.object({
  noticeDate: day,
  effectiveDate: day,
  initiatedBy: z.enum(['TENANT', 'LANDLORD', 'MUTUAL']),
  moveOutDate: day.nullish(),
  summary: optionalText,
  /** Remise des clés (Instant ISO, H4) : seule elle libère le bien. */
  keysReturnedAt: z.string().datetime().nullish()
});

export async function terminateLease(tenantId: string, leaseId: string, body: unknown, actorUserId?: string) {
  const input = parseInput(terminationSchema, body);
  await assertLeaseWritable(prisma, tenantId, leaseId);
  const lease = await loadLease(tenantId, leaseId);
  if (await isTerminated(tenantId, leaseId, lease.status)) throw conflict('Ce bail est déjà résilié.');
  if (lease.status === RentalLeaseStatus.CANCELED) throw conflict('Ce bail est annulé.');

  const notice = parseDay(input.noticeDate, 'La date de préavis');
  const end = parseDay(input.effectiveDate, 'La date de fin');
  const moveOut = input.moveOutDate ? parseDay(input.moveOutDate, 'La date de sortie') : null;
  const keysReturnedAt = input.keysReturnedAt ? new Date(input.keysReturnedAt) : null;
  if (end.getTime() < lease.start_date.getTime()) throw badRequest('La date de fin précède le début du bail.');
  if (notice.getTime() > end.getTime()) throw badRequest('Le préavis ne peut pas être postérieur à la date de fin.');

  // Les périodes qui commencent après le mois de fin ne sont plus dues. Le
  // mois de fin lui-même est dû au prorata des jours jusqu'à la date de fin
  // (décision H5), voir plus bas.
  const after = { year: end.getUTCFullYear(), month: end.getUTCMonth() + 2 };
  if (after.month > 12) {
    after.month -= 12;
    after.year += 1;
  }

  const event = await prisma.$transaction(async tx => {
    // Verrou de ligne en tête (même schéma que `renewLease`) : deux résiliations
    // simultanées s'exécutent l'une après l'autre ; la seconde relit le statut et
    // l'événement de résiliation SOUS le verrou et est refusée (409). Ordre des
    // verrous : le verrou consultatif du congé (`withLeaseNoticeLock`) est toujours
    // pris AVANT la ligne du bail, jamais l'inverse.
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
    if (locked.length === 0) throw notFound('Bail introuvable');
    const current = await tx.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { status: true }
    });
    if (!current) throw notFound('Bail introuvable');
    if (current.status === RentalLeaseStatus.ENDED) throw conflict('Ce bail est déjà résilié.');
    if (current.status === RentalLeaseStatus.CANCELED) throw conflict('Ce bail est annulé.');
    const alreadyTerminated = await tx.leaseEvent.count({
      where: { tenantId, leaseId, type: LeaseEventType.TERMINATION }
    });
    if (alreadyTerminated > 0) throw conflict('Ce bail est déjà résilié.');

    // Non réglées : annulées, et leur facturation contre-passée au compte du
    // locataire (ajustements de révision compris, voir `soldePieceTx`).
    const toCancel = await tx.rentalInstallment.findMany({
      where: {
        tenant_id: tenantId,
        lease_id: leaseId,
        status: { in: UNPAID_STATUSES },
        amount_paid: 0,
        ...periodFrom(after.year, after.month)
      },
      select: { id: true, status: true, period_year: true, period_month: true }
    });
    const account = await compteLocataireDuBailTx(tx, tenantId, leaseId);
    for (const inst of toCancel) {
      if (inst.status !== RentalInstallmentStatus.DRAFT && account) {
        await annulerPieceTx(tx, {
          tenantId,
          accountId: account.accountId,
          sourceType: 'RENTAL_INSTALLMENT',
          sourceId: inst.id,
          label: `Résiliation du bail — échéance ${String(inst.period_month).padStart(2, '0')}/${inst.period_year} annulée`,
          leaseId,
          movementDate: end
        });
      }
    }
    if (toCancel.length) {
      await tx.rentalInstallment.updateMany({
        where: { tenant_id: tenantId, id: { in: toCancel.map(inst => inst.id) } },
        data: { status: RentalInstallmentStatus.CANCELED }
      });
    }
    const canceled = { count: toCancel.length };

    // Période de fin (décision H5) : due au prorata des jours jusqu'à la date de
    // fin. Réécrite seulement si elle n'est ni réglée ni réglée en partie ; sinon
    // elle garde son montant et l'événement le signale (avoir à faire à la main).
    let endMonthProrated = false;
    let endMonthNotAdjusted = false;
    const revisions = await tx.leaseEvent.findMany({
      where: { tenantId, leaseId, type: LeaseEventType.REVISION },
      orderBy: { createdAt: 'asc' },
      select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
    });
    const base = { rent_amount: Number(lease.rent_amount), service_charge_amount: Number(lease.service_charge_amount) };
    const endLast = lastPeriodUntil(lease.start_date, end, lease.billing_frequency);
    if (endLast?.shortened) {
      const inst = await tx.rentalInstallment.findFirst({
        where: { tenant_id: tenantId, lease_id: leaseId, period_year: endLast.year, period_month: endLast.month },
        select: ADJUSTABLE_SELECT
      });
      if (inst && inst.status !== RentalInstallmentStatus.CANCELED) {
        const effective = effectiveRentAt(base, revisions, new Date(Date.UTC(endLast.year, endLast.month - 1, 1, 12)));
        const built = buildInstallmentForPeriod(
          {
            ...lease,
            end_date: end,
            rent_amount: new Prisma.Decimal(effective.rent),
            service_charge_amount: new Prisma.Decimal(effective.charges)
          },
          endLast.year,
          endLast.month
        );
        if (built.included) {
          const rent = Number(built.data.amount_rent);
          const charges = Number(built.data.amount_service);
          const differs =
            roundMoney(rent) !== roundMoney(Number(inst.amount_rent)) ||
            roundMoney(charges) !== roundMoney(Number(inst.amount_service));
          if (differs) {
            if (isUntouchedInstallment(inst)) {
              endMonthProrated = await adjustInstallmentAmountsTx(tx, {
                tenantId,
                leaseId,
                inst,
                rent,
                charges,
                reason: `TERMINATION-${input.effectiveDate}`,
                label: `Résiliation du bail — échéance ${String(inst.period_month).padStart(2, '0')}/${inst.period_year} au prorata`
              });
            } else {
              endMonthNotAdjusted = true;
            }
          }
        }
      }
    }

    // Réglées, même en partie, après la fin : un avoir à faire à la main.
    const billedAfterEnd = await tx.rentalInstallment.count({
      where: {
        tenant_id: tenantId,
        lease_id: leaseId,
        status: { not: RentalInstallmentStatus.CANCELED },
        AND: [SETTLED, periodFrom(after.year, after.month)]
      }
    });

    const endedNow = end.getTime() <= Date.now();
    await tx.rentalLease.update({
      where: { id: leaseId, tenant_id: tenantId },
      data: {
        end_date: end,
        move_out_date: moveOut ?? undefined,
        ...(keysReturnedAt ? { keys_returned_at: keysReturnedAt } : {}),
        status: endedNow ? RentalLeaseStatus.ENDED : undefined
      }
    });
    // Fin de bail effective : le logement ne compte plus s'il n'est plus propose a la location (D1).
    if (endedNow) {
      await syncLotActivationsTx(
        tx,
        tenantId,
        { propertyIds: [lease.property_id] },
        {
          actorUserId: actorUserId ?? null,
          reason: 'LEASE_ENDED'
        }
      );
    }

    const terminationEvent = await tx.leaseEvent.create({
      data: {
        tenantId,
        leaseId,
        type: LeaseEventType.TERMINATION,
        effectiveDate: end,
        previousEndDate: lease.end_date,
        newEndDate: end,
        noticeDate: notice,
        initiatedBy: input.initiatedBy,
        moveOutDate: moveOut,
        summary: input.summary,
        details: {
          installmentsCanceled: canceled.count,
          billedAfterEnd,
          ...(endMonthProrated ? { endMonthProrated: true } : {}),
          // Période de fin déjà réglée (même en partie) : montant inchangé, avoir à faire à la main.
          ...(endMonthNotAdjusted ? { endMonthNotAdjusted: true } : {})
        },
        createdByUserId: actorUserId ?? null
      }
    });
    // Critical action: audit trail written in the same transaction.
    await auditTx(tx, actorUserId, tenantId, leaseId, 'RENTAL_LEASE_TERMINATED', input);
    return terminationEvent;
  });

  // Résiliation effective ET clés remises (H4) : le bien redevient « Disponible »
  // (sauf si un autre bail actif l'occupe). Sans remise des clés, ou pour une
  // résiliation future, le bien reste occupé.
  if (
    keysReturnedAt &&
    end.getTime() <= Date.now() &&
    (lease.status === RentalLeaseStatus.ACTIVE || lease.status === RentalLeaseStatus.SUSPENDED)
  ) {
    const otherActiveLeases = await prisma.rentalLease.count({
      where: {
        property_id: lease.property_id,
        tenant_id: tenantId,
        status: RentalLeaseStatus.ACTIVE,
        id: { not: leaseId }
      }
    });
    if (otherActiveLeases === 0) {
      // La résiliation est déjà validée : un statut de bien qui ne se laisse pas
      // changer ne doit pas la faire échouer (même tolérance que le changement
      // de statut manuel du bail).
      try {
        await updatePropertyStatus(
          lease.property_id,
          PropertyStatus.AVAILABLE,
          tenantId,
          undefined,
          actorUserId,
          'Statut réinitialisé après résiliation du bail'
        );
      } catch (err) {
        logger.warn('Could not revert property status after lease termination', {
          propertyId: lease.property_id,
          error: err instanceof Error ? err.message : String(err)
        });
      }
    }
  }

  return eventDto(event);
}

// ---------------------------------------------------------------------------
// Solde de tout compte
// ---------------------------------------------------------------------------

interface Deduction {
  label: string;
  amount: number;
}

export async function getFinalSettlement(tenantId: string, leaseId: string) {
  await loadLease(tenantId, leaseId);
  const [deposit, unpaid, exit] = await Promise.all([
    prisma.rentalSecurityDeposit.findFirst({ where: { tenant_id: tenantId, lease_id: leaseId } }),
    prisma.rentalInstallment.findMany({
      where: {
        tenant_id: tenantId,
        lease_id: leaseId,
        // Toute échéance échue non annulée et non soldée est un impayé, quel
        // que soit le statut stocké (une échéance « DRAFT » non recalculée compte).
        status: { notIn: [RentalInstallmentStatus.CANCELED, RentalInstallmentStatus.PAID] },
        // Un impayé est échu. Les échéances sont facturées dès leur génération :
        // sans cette borne, un solde établi avant la fin du bail compterait les
        // loyers des mois à venir comme des dettes.
        due_date: { lte: new Date() }
      },
      select: {
        amount_rent: true,
        amount_service: true,
        amount_other_fees: true,
        penalty_amount: true,
        amount_paid: true
      }
    }),
    prisma.leaseInspection.findFirst({
      where: { tenantId, leaseId, type: 'EXIT' },
      select: { status: true, deductions: true }
    })
  ]);

  // Détenu = encaissé − restitué − conservé : ce qui est encore entre les mains
  // de l'agence au titre du dépôt.
  const depositHeld = deposit
    ? roundMoney(Number(deposit.collected_amount) - Number(deposit.refunded_amount) - Number(deposit.forfeited_amount))
    : 0;
  const arrears = roundMoney(
    unpaid.reduce(
      (sum, i) =>
        sum +
        Math.max(
          0,
          Number(i.amount_rent) +
            Number(i.amount_service) +
            Number(i.amount_other_fees) +
            Number(i.penalty_amount) -
            Number(i.amount_paid)
        ),
      0
    )
  );
  const deductions: Deduction[] = Array.isArray(exit?.deductions)
    ? (exit!.deductions as unknown as Deduction[])
        .filter(d => d && typeof d.label === 'string')
        .map(d => ({ label: d.label, amount: roundMoney(Number(d.amount) || 0) }))
    : [];
  const deductionsTotal = roundMoney(deductions.reduce((sum, d) => sum + d.amount, 0));

  return {
    depositHeld,
    arrears,
    deductions,
    deductionsTotal,
    balanceToRefund: roundMoney(depositHeld - arrears - deductionsTotal),
    exitInspectionStatus: (exit?.status ?? 'NONE') as 'NONE' | 'DRAFT' | 'FINALIZED'
  };
}

// ---------------------------------------------------------------------------
// Révisions planifiées
// ---------------------------------------------------------------------------

export { effectiveRentAt } from './effective-rent';

/**
 * Applique au bail les révisions dont la date d'effet est arrivée : le loyer
 * du bail ne change qu'à cette date. Idempotent — une révision appliquée est
 * marquée (`details.planned = false`) et n'est plus sélectionnée ; les baux
 * sont traités chacun dans le contexte de leur agence.
 */
export async function applyDueRevisions(tenantId?: string, now: Date = new Date()): Promise<{ applied: number }> {
  const due = await prisma.leaseEvent.findMany({
    where: {
      ...(tenantId ? { tenantId } : {}),
      type: LeaseEventType.REVISION,
      effectiveDate: { lte: now },
      newRent: { not: null },
      details: { path: ['planned'], equals: true }
    },
    // Date d'effet croissante, puis ordre de saisie : à date égale, la dernière saisie gagne.
    orderBy: [{ effectiveDate: 'asc' }, { createdAt: 'asc' }]
  });

  let applied = 0;
  for (const event of due) {
    await runWithTenantContext({ tenantId: event.tenantId }, async () => {
      await prisma.$transaction(async tx => {
        await tx.rentalLease.update({
          where: { id: event.leaseId, tenant_id: event.tenantId },
          data: {
            rent_amount: event.newRent as Prisma.Decimal,
            ...(event.newCharges !== null ? { service_charge_amount: event.newCharges } : {})
          }
        });
        await tx.leaseEvent.update({
          where: { id: event.id, tenantId: event.tenantId },
          data: {
            details: {
              ...((event.details as Record<string, unknown> | null) ?? {}),
              planned: false,
              appliedAt: now.toISOString()
            }
          }
        });
      });
      applied += 1;
    });
  }
  return { applied };
}
