/**
 * Indemnité d'occupation (spec 053, H9 et H17 ; contracts.md §4 et §9 ; data-model.md §4.1 et §4.3).
 *
 * Un locataire resté dans les lieux après la fin de son bail doit une indemnité
 * d'occupation, du montant du dernier loyer, mais seulement quand le gestionnaire
 * l'active sur le bail (H9 : jamais automatique). Elle est traitée comme un loyer
 * (H17) : chaque échéance porte UNE ligne `charge_type = RENT`, libellée
 * « Indemnité d'occupation », donc mêmes honoraires et même reversement.
 *
 * **Période couverte.** Du lendemain de `end_date` (ou de la date `from` choisie à
 * l'activation) jusqu'à la veille de la remise des clés (`keys_returned_at`) ou de
 * la date d'arrêt (`occupancy_indemnity_stopped_at`). Ces deux dates sont le
 * premier jour NON dû : le jour où les clés sont rendues, ou où le gestionnaire
 * arrête l'indemnité, n'est pas facturé (option la plus favorable à l'occupant).
 *
 * **Règle « mois dû » retenue : le mois entamé.** Le mois M est généré dès que sa
 * partie indemnisée a commencé (premier jour indemnisé du mois <= aujourd'hui),
 * pour le mois entier (ou jusqu'à la veille de l'arrêt s'il est déjà connu) : c'est
 * le rythme d'un loyer payable d'avance (H17), et rien n'est jamais émis pour un
 * mois qui n'a pas commencé. Une échéance déjà émise n'est jamais supprimée ni
 * réduite par un arrêt ultérieur (contracts.md §4) : un ajustement éventuel est
 * manuel.
 *
 * **Contrainte `(lease_id, period_year, period_month)`** (data-model.md §4.3), par mois :
 *  - mois de fin du bail, échéance de loyer non annulée : le reste du mois est
 *    ajouté comme LIGNE supplémentaire au prorata ; l'échéance reste `kind = RENT` ;
 *  - échéance `CANCELED` avec `amount_paid = 0` (annulée par la résiliation) :
 *    réactivée en `OCCUPANCY_INDEMNITY`, montants et lignes remplacés, statut
 *    recalculé, ancien état écrit au journal d'audit ;
 *  - aucune échéance : créée ;
 *  - toute autre échéance (déjà une indemnité, annulée après paiement, loyer non
 *    annulé après le mois de fin) : le mois est sauté (avertissement de journal
 *    sauf pour une indemnité déjà présente, cas normal de la relance).
 *  Relancer ne crée donc jamais rien de plus (idempotence).
 *
 * **Grand livre.** Une échéance jamais facturée suit le chemin ordinaire :
 * `recalculateInstallmentStatuses`, appelé après le commit, l'inscrit au compte du
 * locataire quand elle devient exigible. Une échéance DÉJÀ facturée puis contre-passée
 * (résiliation) porte la clé d'idempotence `(RENTAL_INSTALLMENT, id, INSTALLMENT)` :
 * une nouvelle inscription par ce chemin serait absorbée en silence. La différence est
 * donc inscrite ici en `ADJUSTMENT`, pièce `<échéance>:OCCUPANCY_INDEMNITY`
 * (origine `LEASE_REVISION`, que `soldePieceTx` additionne pour une annulation
 * ultérieure), comme le fait la vie du bail (`lib/lease-lifecycle/service.ts`).
 */
import {
  Prisma,
  RentalBillingFrequency,
  RentalInstallmentKind,
  RentalInstallmentStatus,
  RentalLeaseStatus,
  ThirdPartyMovementType
} from '@prisma/client';
import { prisma } from '../../../utils/database';
import type { PrismaTransactionClient } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { BadRequestError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { assertLeaseWritable } from '../lease-guards';
import { buildInstallmentForPeriod } from '../../finance/installment-builder';
import { computeInstallmentStatus } from '../../finance/installment-status';
import { appendThirdPartyMovementTx } from '../../finance/ledger';
import { roundMoney } from '../../finance/money';
import type { FinanceSourceType } from '../../finance/types';
import { effectiveRentAt } from '../../lease-lifecycle/effective-rent';
import {
  compteLocataireDuBailTx,
  recalculateInstallmentStatuses,
  soldePieceTx
} from '../../../services/rental-installment-service';
import { recordAuditEvent } from '../../../services/audit-service';
import { AuditActionKey } from '../../../types/audit-types';
import { alreadyMarkedEntityIds, markNotified } from '../../notification-markers';
import type { MarkerKind } from '../../notification-markers';
import type { StartOccupancyIndemnityInput } from './legal-schemas';

/**
 * Marque anti-doublon « reste du mois de fin non facturable » (une par échéance).
 * `notification-markers.ts` est figé et `MARKER_KIND` ne la connaît pas : le type
 * `MarkerKind` est forcé ici (la colonne `kind` est une simple chaîne). À déclarer
 * dans `MARKER_KIND` par un raccord, puis retirer le forçage.
 */
const END_MONTH_UNBILLED_MARKER = 'LEASE_INDEMNITY_END_MONTH_UNBILLED' as MarkerKind;
const END_MONTH_UNBILLED_ENTITY = 'RentalInstallment';

// ---------------------------------------------------------------------------
// Types publics
// ---------------------------------------------------------------------------

export interface OccupancyIndemnityInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

/** Réponse des routes (contracts.md §4) : montant à 2 décimales, jour AAAA-MM-JJ. */
export interface OccupancyIndemnityResultView {
  enabledAt: string | null;
  amount: string | null;
  stoppedAt: string | null;
  generatedInstallmentIds: string[];
  /**
   * Périodes indemnisables mais non facturées d'office (reste du mois de fin dont
   * l'échéance porte déjà un paiement) : à facturer à la main. Absent si aucune.
   */
  unbilledPeriods?: UnbilledPeriod[];
}

/** Période non facturée : jours AAAA-MM-JJ, montant « 12345.00 ». */
export interface UnbilledPeriod {
  periodFrom: string;
  periodTo: string;
  amount: string;
}

/** Libellé de la ligne (traduit au rendu, data-model.md §4.3). */
export const OCCUPANCY_INDEMNITY_LABEL = "Indemnité d'occupation";

/** Tranche d'indemnité d'un mois civil : bornes comprises. */
export interface IndemnitySegment {
  year: number;
  month: number;
  /** Premier jour indemnisé du mois, AAAA-MM-JJ. */
  from: string;
  /** Dernier jour indemnisé du mois, AAAA-MM-JJ. */
  to: string;
}

// ---------------------------------------------------------------------------
// Jours civils (UTC, chaînes AAAA-MM-JJ : l'ordre lexical est l'ordre des dates)
// ---------------------------------------------------------------------------

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function utcMidnight(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function isValidDay(value: string): boolean {
  return DAY_RE.test(value) && !Number.isNaN(utcMidnight(value).getTime()) && dayOf(utcMidnight(value)) === value;
}

function addDays(day: string, days: number): string {
  const date = utcMidnight(day);
  date.setUTCDate(date.getUTCDate() + days);
  return dayOf(date);
}

function dayParts(day: string): { year: number; month: number; dayOfMonth: number } {
  const [, y, m, d] = DAY_RE.exec(day) as RegExpExecArray;
  return { year: Number(y), month: Number(m), dayOfMonth: Number(d) };
}

function monthEndOf(day: string): string {
  const { year, month } = dayParts(day);
  return dayOf(new Date(Date.UTC(year, month, 0)));
}

/** Minuit LOCAL du jour : le builder d'échéances raisonne en calendrier local. */
function localDate(day: string): Date {
  const { year, month, dayOfMonth } = dayParts(day);
  return new Date(year, month - 1, dayOfMonth);
}

const MAX_SEGMENTS = 600;

/**
 * Tranches mensuelles dues (règle du mois entamé, voir l'en-tête) : à partir de
 * `from`, chaque mois civil dont le premier jour indemnisé est <= `today` et
 * strictement avant `limit` (premier jour non dû, exclu). Fonction pure.
 */
export function planOccupancyIndemnitySegments(params: {
  from: string;
  today: string;
  limit: string | null;
}): IndemnitySegment[] {
  const { from, today, limit } = params;
  const lastDue = limit ? addDays(limit, -1) : null;
  const segments: IndemnitySegment[] = [];
  let start = from;
  while (start <= today && (!limit || start < limit) && segments.length < MAX_SEGMENTS) {
    const monthEnd = monthEndOf(start);
    const end = lastDue && lastDue < monthEnd ? lastDue : monthEnd;
    const { year, month } = dayParts(start);
    segments.push({ year, month, from: start, to: end });
    start = addDays(monthEnd, 1);
  }
  return segments;
}

// ---------------------------------------------------------------------------
// Lecture du bail
// ---------------------------------------------------------------------------

const LEASE_SELECT = {
  id: true,
  tenant_id: true,
  status: true,
  start_date: true,
  end_date: true,
  billing_frequency: true,
  due_day_of_month: true,
  currency: true,
  rent_amount: true,
  service_charge_amount: true,
  keys_returned_at: true,
  closed_at: true,
  occupancy_indemnity_enabled_at: true,
  occupancy_indemnity_amount: true,
  occupancy_indemnity_enabled_by: true,
  occupancy_indemnity_stopped_at: true
} as const;

type IndemnityLease = Prisma.RentalLeaseGetPayload<{ select: typeof LEASE_SELECT }>;

async function loadLeaseTx(tx: PrismaTransactionClient, tenantId: string, leaseId: string): Promise<IndemnityLease> {
  const lease = await tx.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: LEASE_SELECT
  });
  if (!lease) {
    throw new NotFoundError('Bail introuvable.');
  }
  return lease;
}

function toView(
  lease: IndemnityLease,
  generatedInstallmentIds: string[],
  unbilledPeriods: UnbilledPeriod[] = []
): OccupancyIndemnityResultView {
  return {
    enabledAt: lease.occupancy_indemnity_enabled_at ? lease.occupancy_indemnity_enabled_at.toISOString() : null,
    amount:
      lease.occupancy_indemnity_amount !== null && lease.occupancy_indemnity_amount !== undefined
        ? new Prisma.Decimal(lease.occupancy_indemnity_amount).toFixed(2)
        : null,
    stoppedAt: lease.occupancy_indemnity_stopped_at ? dayOf(lease.occupancy_indemnity_stopped_at) : null,
    generatedInstallmentIds,
    ...(unbilledPeriods.length > 0 ? { unbilledPeriods } : {})
  };
}

/**
 * Dernier loyer mensuel EFFECTIF du bail, à sa date de fin : les révisions datées
 * sont prises en compte comme dans `generateInstallments` (une révision future
 * ne s'applique pas ; une révision passée l'emporte sur la fiche). Charges exclues
 * (H9 : « du montant du dernier loyer »).
 */
async function lastMonthlyRentTx(
  tx: PrismaTransactionClient,
  tenantId: string,
  lease: IndemnityLease,
  endDate: Date
): Promise<Prisma.Decimal> {
  const revisions = await tx.leaseEvent.findMany({
    where: { tenantId, leaseId: lease.id, type: 'REVISION', newRent: { not: null } },
    select: { effectiveDate: true, newRent: true, newCharges: true, previousRent: true, previousCharges: true }
  });
  const { rent } = effectiveRentAt(lease, revisions, endDate);
  return new Prisma.Decimal(roundMoney(rent).toFixed(2));
}

/** Premier jour NON dû : remise des clés ou arrêt, le plus tôt des deux. */
function limitOf(lease: IndemnityLease): string | null {
  const candidates = [lease.keys_returned_at, lease.occupancy_indemnity_stopped_at]
    .filter((d): d is Date => d instanceof Date)
    .map(dayOf)
    .sort();
  return candidates[0] ?? null;
}

// ---------------------------------------------------------------------------
// Écriture d'un mois
// ---------------------------------------------------------------------------

type SegmentOutcome =
  | { action: 'CREATED' | 'REACTIVATED' | 'LINE_ADDED'; installmentId: string }
  | { action: 'ALREADY' | 'SKIPPED'; installmentId: string | null; unbilled?: UnbilledPeriod };

interface SegmentContext {
  tenantId: string;
  lease: IndemnityLease;
  amount: Prisma.Decimal;
  endDay: string;
  now: Date;
  actorUserId: string | null;
}

/** Montant et date d'échéance d'une tranche : même calcul que la génération (prorata au jour H5, arrondi par devise). */
function priceSegment(ctx: SegmentContext, segment: IndemnitySegment): { amount: Prisma.Decimal; dueDate: Date } {
  const built = buildInstallmentForPeriod(
    {
      id: ctx.lease.id,
      tenant_id: ctx.tenantId,
      // Période fictive commençant au premier jour indemnisé : le builder en tire
      // le prorata (jours couverts / jours du mois) et la date d'échéance.
      start_date: localDate(segment.from),
      end_date: null,
      billing_frequency: RentalBillingFrequency.MONTHLY,
      due_day_of_month: ctx.lease.due_day_of_month,
      currency: ctx.lease.currency,
      rent_amount: ctx.amount,
      service_charge_amount: new Prisma.Decimal(0)
    },
    segment.year,
    segment.month,
    undefined,
    { periodEnd: localDate(segment.to) }
  );
  if (!built.included) {
    // Impossible : la période fictive commence dans le mois demandé.
    throw new Error(`Tranche d'indemnité hors période (${segment.from} - ${segment.to}).`);
  }
  return {
    amount: new Prisma.Decimal(roundMoney(Number(built.data.amount_rent)).toFixed(2)),
    dueDate: built.data.due_date
  };
}

function lineMetadata(segment: IndemnitySegment): Prisma.InputJsonObject {
  return { kind: RentalInstallmentKind.OCCUPANCY_INDEMNITY, periodFrom: segment.from, periodTo: segment.to };
}

function periodLabel(segment: Pick<IndemnitySegment, 'year' | 'month'>): string {
  return `${String(segment.month).padStart(2, '0')}/${segment.year}`;
}

/** L'échéance a-t-elle déjà été facturée au compte du locataire (clé `INSTALLMENT` prise) ? */
async function alreadyBilledTx(tx: PrismaTransactionClient, tenantId: string, installmentId: string): Promise<boolean> {
  const movement = await tx.thirdPartyMovement.findFirst({
    where: {
      tenantId,
      sourceType: 'RENTAL_INSTALLMENT',
      sourceId: installmentId,
      type: ThirdPartyMovementType.INSTALLMENT
    },
    select: { id: true }
  });
  return movement !== null;
}

/**
 * Inscrit `diff` au compte du locataire (`ADJUSTMENT`, origine `LEASE_REVISION`,
 * pièce `<échéance>:OCCUPANCY_INDEMNITY[:n]`). Origine hors de l'union
 * `FinanceSourceType`, comme dans `lib/lease-lifecycle/service.ts` : c'est celle que
 * `soldePieceTx` additionne aux mouvements de l'échéance.
 */
async function billAdjustmentTx(
  tx: PrismaTransactionClient,
  ctx: SegmentContext,
  installment: { id: string; due_date: Date },
  diff: number,
  label: string
): Promise<void> {
  if (diff === 0) return;
  const account = await compteLocataireDuBailTx(tx, ctx.tenantId, ctx.lease.id);
  if (!account) return;
  const base = `${installment.id}:OCCUPANCY_INDEMNITY`;
  const prior = await tx.thirdPartyMovement.count({
    where: { tenantId: ctx.tenantId, sourceType: 'LEASE_REVISION', sourceId: { startsWith: base } }
  });
  await appendThirdPartyMovementTx(tx, {
    tenantId: ctx.tenantId,
    accountId: account.accountId,
    type: ThirdPartyMovementType.ADJUSTMENT,
    billed: diff > 0 ? diff : undefined,
    settled: diff < 0 ? -diff : undefined,
    label,
    sourceType: 'LEASE_REVISION' as FinanceSourceType,
    sourceId: prior === 0 ? base : `${base}:${prior + 1}`,
    leaseId: ctx.lease.id,
    movementDate: installment.due_date
  });
}

const INSTALLMENT_SELECT = {
  id: true,
  kind: true,
  status: true,
  due_date: true,
  currency: true,
  amount_rent: true,
  amount_service: true,
  amount_other_fees: true,
  penalty_amount: true,
  amount_paid: true
} as const;

type ExistingInstallment = Prisma.RentalInstallmentGetPayload<{ select: typeof INSTALLMENT_SELECT }>;

async function createIndemnityTx(
  tx: PrismaTransactionClient,
  ctx: SegmentContext,
  segment: IndemnitySegment
): Promise<SegmentOutcome> {
  const priced = priceSegment(ctx, segment);
  const currency = ctx.lease.currency || 'FCFA';
  const created = await tx.rentalInstallment.create({
    data: {
      tenant_id: ctx.tenantId,
      lease_id: ctx.lease.id,
      period_year: segment.year,
      period_month: segment.month,
      due_date: priced.dueDate,
      status: RentalInstallmentStatus.DRAFT,
      kind: RentalInstallmentKind.OCCUPANCY_INDEMNITY,
      currency,
      amount_rent: priced.amount,
      amount_service: new Prisma.Decimal(0),
      amount_other_fees: new Prisma.Decimal(0),
      penalty_amount: new Prisma.Decimal(0),
      amount_paid: new Prisma.Decimal(0)
    },
    select: { id: true }
  });
  await tx.rentalInstallmentItem.create({
    data: {
      tenant_id: ctx.tenantId,
      installment_id: created.id,
      charge_type: 'RENT',
      label: OCCUPANCY_INDEMNITY_LABEL,
      amount: priced.amount,
      currency,
      metadata: lineMetadata(segment)
    }
  });
  return { action: 'CREATED', installmentId: created.id };
}

async function reactivateIndemnityTx(
  tx: PrismaTransactionClient,
  ctx: SegmentContext,
  segment: IndemnitySegment,
  existing: ExistingInstallment
): Promise<SegmentOutcome> {
  const priced = priceSegment(ctx, segment);
  const currency = ctx.lease.currency || 'FCFA';
  const previousItems = await tx.rentalInstallmentItem.findMany({
    where: { tenant_id: ctx.tenantId, installment_id: existing.id },
    select: { charge_type: true, label: true, amount: true, metadata: true }
  });
  const billed = await alreadyBilledTx(tx, ctx.tenantId, existing.id);
  const zero = new Prisma.Decimal(0);
  // Jamais facturée : Brouillon, le recalcul après commit l'émet et l'inscrit comme
  // un loyer. Déjà facturée puis contre-passée : émise tout de suite et inscrite ici
  // (la clé `INSTALLMENT` est prise, voir l'en-tête).
  const status = billed
    ? computeInstallmentStatus(
        {
          status: RentalInstallmentStatus.DRAFT,
          due_date: priced.dueDate,
          amount_rent: Number(priced.amount),
          amount_service: 0,
          amount_other_fees: 0,
          penalty_amount: 0,
          amount_paid: 0
        },
        ctx.now,
        { emitDraft: true }
      )
    : RentalInstallmentStatus.DRAFT;

  await recordAuditEvent(tx, {
    actorUserId: ctx.actorUserId,
    tenantId: ctx.tenantId,
    actionKey: AuditActionKey.RENTAL_LEASE_UPDATED,
    entityType: 'RENTAL_INSTALLMENT',
    entityId: existing.id,
    payload: {
      reason: 'OCCUPANCY_INDEMNITY_REACTIVATION',
      leaseId: ctx.lease.id,
      periodYear: segment.year,
      periodMonth: segment.month,
      before: {
        kind: existing.kind,
        status: existing.status,
        dueDate: existing.due_date.toISOString(),
        currency: existing.currency,
        amountRent: new Prisma.Decimal(existing.amount_rent).toFixed(2),
        amountService: new Prisma.Decimal(existing.amount_service).toFixed(2),
        amountOtherFees: new Prisma.Decimal(existing.amount_other_fees).toFixed(2),
        penaltyAmount: new Prisma.Decimal(existing.penalty_amount).toFixed(2),
        amountPaid: new Prisma.Decimal(existing.amount_paid).toFixed(2),
        items: previousItems.map(item => ({
          chargeType: item.charge_type,
          label: item.label,
          amount: new Prisma.Decimal(item.amount).toFixed(2),
          metadata: item.metadata ?? null
        }))
      },
      after: {
        kind: RentalInstallmentKind.OCCUPANCY_INDEMNITY,
        status,
        dueDate: priced.dueDate.toISOString(),
        amountRent: priced.amount.toFixed(2),
        periodFrom: segment.from,
        periodTo: segment.to
      }
    }
  });

  await tx.rentalInstallment.update({
    where: { id: existing.id, tenant_id: ctx.tenantId },
    data: {
      kind: RentalInstallmentKind.OCCUPANCY_INDEMNITY,
      status,
      due_date: priced.dueDate,
      currency,
      amount_rent: priced.amount,
      amount_service: zero,
      amount_other_fees: zero,
      penalty_amount: zero,
      paid_at: null
    }
  });
  await tx.rentalInstallmentItem.deleteMany({ where: { tenant_id: ctx.tenantId, installment_id: existing.id } });
  await tx.rentalInstallmentItem.create({
    data: {
      tenant_id: ctx.tenantId,
      installment_id: existing.id,
      charge_type: 'RENT',
      label: OCCUPANCY_INDEMNITY_LABEL,
      amount: priced.amount,
      currency,
      metadata: lineMetadata(segment)
    }
  });

  if (billed) {
    const solde = await soldePieceTx(tx, ctx.tenantId, 'RENTAL_INSTALLMENT', existing.id);
    await billAdjustmentTx(
      tx,
      ctx,
      { id: existing.id, due_date: priced.dueDate },
      roundMoney(Number(priced.amount) - solde),
      `${OCCUPANCY_INDEMNITY_LABEL} — échéance ${periodLabel(segment)}`
    );
  }
  return { action: 'REACTIVATED', installmentId: existing.id };
}

/** Mois de fin : le reste du mois devient une ligne supplémentaire de l'échéance de loyer. */
async function addEndMonthLineTx(
  tx: PrismaTransactionClient,
  ctx: SegmentContext,
  segment: IndemnitySegment,
  existing: ExistingInstallment
): Promise<SegmentOutcome> {
  const items = await tx.rentalInstallmentItem.findMany({
    where: { tenant_id: ctx.tenantId, installment_id: existing.id, charge_type: 'RENT' },
    select: { id: true, metadata: true }
  });
  const hasLine = items.some(item => {
    const metadata = item.metadata as { kind?: unknown } | null;
    return metadata?.kind === RentalInstallmentKind.OCCUPANCY_INDEMNITY;
  });
  if (hasLine) {
    return { action: 'ALREADY', installmentId: existing.id };
  }

  // Une échéance réglée, même en partie, ne se touche pas (règle centrale de la vie
  // du bail) : le reste du mois n'y est pas ajouté, le gestionnaire le facture à la main.
  const settled =
    Number(existing.amount_paid) > 0 ||
    existing.status === RentalInstallmentStatus.PAID ||
    existing.status === RentalInstallmentStatus.PARTIAL;
  if (settled) {
    const unbilled: UnbilledPeriod = {
      periodFrom: segment.from,
      periodTo: segment.to,
      amount: priceSegment(ctx, segment).amount.toFixed(2)
    };
    // Une seule fois par échéance (la passe quotidienne repasse chaque jour ici).
    const marked = await alreadyMarkedEntityIds(ctx.tenantId, END_MONTH_UNBILLED_MARKER, END_MONTH_UNBILLED_ENTITY, [
      existing.id
    ]);
    if (!marked.has(existing.id)) {
      logger.warn("Indemnité d'occupation : échéance du mois de fin déjà réglée, reste du mois non ajouté", {
        tenantId: ctx.tenantId,
        leaseId: ctx.lease.id,
        installmentId: existing.id,
        ...unbilled
      });
      await markNotified(ctx.tenantId, END_MONTH_UNBILLED_MARKER, END_MONTH_UNBILLED_ENTITY, existing.id, {
        leaseId: ctx.lease.id,
        ...unbilled
      });
    }
    return { action: 'SKIPPED', installmentId: existing.id, unbilled };
  }

  const priced = priceSegment(ctx, segment);
  const currency = existing.currency || ctx.lease.currency || 'FCFA';
  await tx.rentalInstallmentItem.create({
    data: {
      tenant_id: ctx.tenantId,
      installment_id: existing.id,
      charge_type: 'RENT',
      label: OCCUPANCY_INDEMNITY_LABEL,
      amount: priced.amount,
      currency,
      metadata: lineMetadata(segment)
    }
  });
  await tx.rentalInstallment.update({
    where: { id: existing.id, tenant_id: ctx.tenantId },
    data: { amount_rent: new Prisma.Decimal(existing.amount_rent).plus(priced.amount) }
  });
  if (await alreadyBilledTx(tx, ctx.tenantId, existing.id)) {
    await billAdjustmentTx(
      tx,
      ctx,
      existing,
      roundMoney(Number(priced.amount)),
      `${OCCUPANCY_INDEMNITY_LABEL} — échéance ${periodLabel(segment)}`
    );
  }
  return { action: 'LINE_ADDED', installmentId: existing.id };
}

async function applySegmentTx(
  tx: PrismaTransactionClient,
  ctx: SegmentContext,
  segment: IndemnitySegment
): Promise<SegmentOutcome> {
  const existing = await tx.rentalInstallment.findFirst({
    where: {
      tenant_id: ctx.tenantId,
      lease_id: ctx.lease.id,
      period_year: segment.year,
      period_month: segment.month
    },
    select: INSTALLMENT_SELECT
  });

  if (!existing) {
    return createIndemnityTx(tx, ctx, segment);
  }

  const skip = (reason: string): SegmentOutcome => {
    logger.warn("Indemnité d'occupation : mois sauté", {
      tenantId: ctx.tenantId,
      leaseId: ctx.lease.id,
      installmentId: existing.id,
      periodYear: segment.year,
      periodMonth: segment.month,
      reason
    });
    return { action: 'SKIPPED', installmentId: existing.id };
  };

  if (existing.status === RentalInstallmentStatus.CANCELED) {
    if (Number(existing.amount_paid) > 0) return skip('CANCELED_WITH_PAYMENT');
    // Une indemnité annulée l'a été par le gestionnaire : on ne revient pas sur sa décision.
    if (existing.kind === RentalInstallmentKind.OCCUPANCY_INDEMNITY) {
      return { action: 'SKIPPED', installmentId: existing.id };
    }
    return reactivateIndemnityTx(tx, ctx, segment, existing);
  }

  if (existing.kind === RentalInstallmentKind.OCCUPANCY_INDEMNITY) {
    return { action: 'ALREADY', installmentId: existing.id };
  }

  const end = dayParts(ctx.endDay);
  if (segment.year === end.year && segment.month === end.month) {
    return addEndMonthLineTx(tx, ctx, segment, existing);
  }

  // Loyer non annulé après le mois de fin : cas impossible après une résiliation.
  return skip('RENT_INSTALLMENT_NOT_CANCELED');
}

interface LeaseRunResult {
  outcomes: SegmentOutcome[];
}

async function applySegmentsTx(
  tx: PrismaTransactionClient,
  ctx: SegmentContext,
  segments: IndemnitySegment[]
): Promise<LeaseRunResult> {
  const outcomes: SegmentOutcome[] = [];
  for (const segment of segments) {
    outcomes.push(await applySegmentTx(tx, ctx, segment));
  }
  return { outcomes };
}

function changedIds(outcomes: SegmentOutcome[]): string[] {
  return outcomes
    .filter(o => o.action === 'CREATED' || o.action === 'REACTIVATED' || o.action === 'LINE_ADDED')
    .map(o => o.installmentId as string);
}

/** Statuts recalculés APRÈS le commit (le service ouvre ses propres transactions). */
async function recalculateAfterCommit(tenantId: string, leaseId: string): Promise<void> {
  try {
    await recalculateInstallmentStatuses(tenantId, leaseId);
  } catch (error) {
    // Les échéances sont écrites ; leur statut sera repris par la tâche des retards.
    logger.warn("Indemnité d'occupation : recalcul des statuts différé", {
      tenantId,
      leaseId,
      error: error instanceof Error ? error.message : String(error)
    });
  }
}

// ---------------------------------------------------------------------------
// Activation et arrêt (routes `R/leases/:leaseId/occupancy-indemnity`)
// ---------------------------------------------------------------------------

/**
 * Active l'indemnité d'occupation (H9), par le gestionnaire seulement. Exige un bail
 * terminé dont les clés ne sont pas rendues (409 sinon). Montant par défaut : dernier
 * loyer mensuel effectif ; début par défaut : lendemain de `end_date` à la première
 * activation, JOUR de la réactivation après un arrêt (la période d'arrêt n'est jamais
 * facturée d'office ; un `from` antérieur reste possible). `from` est
 * borné entre ce lendemain et aujourd'hui (le lendemain s'il est postérieur) : la
 * tâche quotidienne reprend au lendemain du jour d'activation et ne connaît pas
 * d'autre date de début. Génère tout de suite les mois dus à ce jour.
 */
export async function enableOccupancyIndemnity(
  tenantId: string,
  leaseId: string,
  input: StartOccupancyIndemnityInput,
  actor: { userId: string }
): Promise<OccupancyIndemnityResultView> {
  await assertLeaseWritable(prisma, tenantId, leaseId);
  const now = new Date();
  const today = dayOf(now);

  const { lease, ids, unbilled } = await prisma.$transaction(
    async tx => {
      const current = await loadLeaseTx(tx, tenantId, leaseId);
      if (current.status !== RentalLeaseStatus.ENDED) {
        throw new ConflictError("L'indemnité d'occupation ne peut être activée que sur un bail terminé.");
      }
      if (current.keys_returned_at) {
        throw new ConflictError("Les clés ont été rendues : l'indemnité d'occupation ne peut plus être activée.");
      }
      if (current.occupancy_indemnity_enabled_at && !current.occupancy_indemnity_stopped_at) {
        throw new ConflictError("L'indemnité d'occupation est déjà activée sur ce bail.");
      }
      if (!current.end_date) {
        throw new ConflictError("Ce bail n'a pas de date de fin : l'indemnité d'occupation ne peut pas être activée.");
      }

      const endDay = dayOf(current.end_date);
      const firstDay = addDays(endDay, 1);
      // Réactivation après un arrêt : on repart d'aujourd'hui (jamais avant le lendemain de la fin).
      const reactivation = current.occupancy_indemnity_stopped_at !== null;
      let from = reactivation && today > firstDay ? today : firstDay;
      if (input.from !== undefined) {
        if (!isValidDay(input.from)) {
          throw new BadRequestError("La date de début de l'indemnité d'occupation n'est pas une date valide.");
        }
        if (input.from < firstDay) {
          throw new BadRequestError(
            "L'indemnité d'occupation ne peut pas commencer avant le lendemain de la fin du bail."
          );
        }
        if (input.from > (today > firstDay ? today : firstDay)) {
          throw new BadRequestError("L'indemnité d'occupation ne peut pas commencer après aujourd'hui.");
        }
        from = input.from;
      }

      const amount =
        input.amount !== undefined
          ? new Prisma.Decimal(input.amount)
          : await lastMonthlyRentTx(tx, tenantId, current, current.end_date);
      if (amount.lte(0)) {
        throw new BadRequestError("Le loyer du bail est nul : indiquez le montant de l'indemnité d'occupation.");
      }

      // Écriture conditionnelle : elle verrouille la ligne du bail, et une seconde
      // activation concurrente, réévaluée après le commit de la première, ne passe pas.
      const updated = await tx.rentalLease.updateMany({
        where: {
          id: leaseId,
          tenant_id: tenantId,
          OR: [{ occupancy_indemnity_enabled_at: null }, { occupancy_indemnity_stopped_at: { not: null } }]
        },
        data: {
          occupancy_indemnity_enabled_at: now,
          occupancy_indemnity_amount: amount,
          occupancy_indemnity_enabled_by: actor.userId,
          occupancy_indemnity_stopped_at: null
        }
      });
      if (updated.count === 0) {
        throw new ConflictError("L'indemnité d'occupation est déjà activée sur ce bail.");
      }

      const enabled: IndemnityLease = {
        ...current,
        occupancy_indemnity_enabled_at: now,
        occupancy_indemnity_amount: amount,
        occupancy_indemnity_enabled_by: actor.userId,
        occupancy_indemnity_stopped_at: null
      };
      const ctx: SegmentContext = { tenantId, lease: enabled, amount, endDay, now, actorUserId: actor.userId };
      const segments = planOccupancyIndemnitySegments({ from, today, limit: limitOf(enabled) });
      const { outcomes } = await applySegmentsTx(tx, ctx, segments);
      const generated = changedIds(outcomes);
      const unbilled = outcomes.flatMap(o => (o.action === 'SKIPPED' && o.unbilled ? [o.unbilled] : []));

      await recordAuditEvent(tx, {
        actorUserId: actor.userId,
        tenantId,
        actionKey: AuditActionKey.RENTAL_LEASE_UPDATED,
        entityType: 'RENTAL_LEASE',
        entityId: leaseId,
        payload: {
          reason: 'OCCUPANCY_INDEMNITY_ENABLED',
          amount: amount.toFixed(2),
          from,
          reactivation: current.occupancy_indemnity_enabled_at !== null,
          generatedInstallmentIds: generated
        }
      });
      return { lease: enabled, ids: generated, unbilled };
    },
    { timeout: 30_000, maxWait: 10_000 }
  );

  if (ids.length > 0) {
    await recalculateAfterCommit(tenantId, leaseId);
  }
  return toView(lease, ids, unbilled);
}

/**
 * Arrête la génération à partir d'aujourd'hui (premier jour non dû), sans supprimer
 * ni modifier aucune échéance émise. Idempotent sur une indemnité déjà arrêtée.
 */
export async function stopOccupancyIndemnity(
  tenantId: string,
  leaseId: string,
  actor: { userId: string }
): Promise<OccupancyIndemnityResultView> {
  await assertLeaseWritable(prisma, tenantId, leaseId);
  const stopDay = utcMidnight(dayOf(new Date()));

  return prisma.$transaction(async tx => {
    const current = await loadLeaseTx(tx, tenantId, leaseId);
    if (!current.occupancy_indemnity_enabled_at) {
      throw new ConflictError("L'indemnité d'occupation n'est pas activée sur ce bail.");
    }
    if (current.occupancy_indemnity_stopped_at) {
      return toView(current, []);
    }

    const updated = await tx.rentalLease.updateMany({
      where: {
        id: leaseId,
        tenant_id: tenantId,
        occupancy_indemnity_enabled_at: { not: null },
        occupancy_indemnity_stopped_at: null
      },
      data: { occupancy_indemnity_stopped_at: stopDay }
    });
    if (updated.count === 0) {
      // Arrêtée entre-temps par une autre requête : état relu.
      return toView(await loadLeaseTx(tx, tenantId, leaseId), []);
    }

    await recordAuditEvent(tx, {
      actorUserId: actor.userId,
      tenantId,
      actionKey: AuditActionKey.RENTAL_LEASE_UPDATED,
      entityType: 'RENTAL_LEASE',
      entityId: leaseId,
      payload: { reason: 'OCCUPANCY_INDEMNITY_STOPPED', stoppedAt: dayOf(stopDay) }
    });
    return toView({ ...current, occupancy_indemnity_stopped_at: stopDay }, []);
  });
}

// ---------------------------------------------------------------------------
// Passe quotidienne (contracts.md §9, étape 3)
// ---------------------------------------------------------------------------

/**
 * Génère, pour chaque bail de l'agence dont l'indemnité est activée et non arrêtée,
 * les mois devenus dus depuis l'activation. Une transaction par bail ; un bail en
 * échec est journalisé et les autres continuent. Le contexte d'agence est posé par
 * l'appelant (`jobs/lease-endings-job.ts`).
 *
 * Reprise : du lendemain du jour d'activation (tout ce qui était dû ce jour-là a été
 * traité par l'activation), et jamais avant le lendemain de `end_date`.
 *
 * @returns `count` = nombre d'échéances créées ou réactivées.
 */
export async function generateDueOccupancyIndemnities(input: OccupancyIndemnityInput): Promise<{ count: number }> {
  const { tenantId } = input;
  const today = dayOf(input.today);
  const leases = await prisma.rentalLease.findMany({
    where: {
      tenant_id: tenantId,
      status: RentalLeaseStatus.ENDED,
      closed_at: null,
      occupancy_indemnity_enabled_at: { not: null },
      occupancy_indemnity_stopped_at: null
    },
    select: { id: true }
  });

  let count = 0;
  for (const { id: leaseId } of leases) {
    try {
      const outcomes = await prisma.$transaction(
        async tx => {
          const lease = await loadLeaseTx(tx, tenantId, leaseId);
          if (
            lease.status !== RentalLeaseStatus.ENDED ||
            lease.closed_at ||
            !lease.occupancy_indemnity_enabled_at ||
            lease.occupancy_indemnity_stopped_at
          ) {
            return [] as SegmentOutcome[];
          }
          if (!lease.end_date || lease.occupancy_indemnity_amount === null) {
            logger.warn("Indemnité d'occupation : bail incomplet, rien généré", { tenantId, leaseId });
            return [] as SegmentOutcome[];
          }
          const endDay = dayOf(lease.end_date);
          const afterEnd = addDays(endDay, 1);
          const afterActivation = addDays(dayOf(lease.occupancy_indemnity_enabled_at), 1);
          const from = afterActivation > afterEnd ? afterActivation : afterEnd;
          const segments = planOccupancyIndemnitySegments({ from, today, limit: limitOf(lease) });
          if (segments.length === 0) return [] as SegmentOutcome[];

          const ctx: SegmentContext = {
            tenantId,
            lease,
            amount: new Prisma.Decimal(lease.occupancy_indemnity_amount),
            endDay,
            now: input.today,
            actorUserId: null
          };
          return (await applySegmentsTx(tx, ctx, segments)).outcomes;
        },
        { timeout: 30_000, maxWait: 10_000 }
      );
      // Compté après le commit : une transaction annulée n'a rien généré.
      count += outcomes.filter(o => o.action === 'CREATED' || o.action === 'REACTIVATED').length;
      if (changedIds(outcomes).length > 0) {
        await recalculateAfterCommit(tenantId, leaseId);
      }
    } catch (error) {
      logger.error("Indemnité d'occupation : échec de génération pour un bail", {
        tenantId,
        leaseId,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return { count };
}
