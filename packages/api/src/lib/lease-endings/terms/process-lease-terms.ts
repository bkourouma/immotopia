/**
 * Passe quotidienne « termes des baux » (spec 053, contracts.md §9, passe 2).
 *
 * Exécutée par `jobs/lease-endings-job.ts`, une agence à la fois, APRÈS
 * `applyEffectiveNotices` (H19 : congé arrivé à sa date d'effet, lot 2). Toutes
 * les dates se comparent par JOUR UTC ; `today` est ramené à minuit UTC.
 *
 * 1. Fin effective d'un bail résilié (correction 1, H4) : bail ACTIVE ou
 *    SUSPENDED, non clos, portant un événement TERMINATION dont le jour d'effet
 *    est atteint (la date de résiliation est stockée à midi UTC) → `ENDED` et
 *    resynchronisation des lots, dans une transaction. Le bien n'est PAS libéré :
 *    il ne redevient disponible qu'à la remise des clés (H4, lot 4).
 * 2. Reconduction tacite (H1) : bail ACTIVE, non clos, `renewal_mode = TACIT`,
 *    terme dépassé (`end_date` < aujourd'hui), sans TERMINATION. Blocages, dans
 *    l'ordre : réglage `autoTacitRenewal` coupé (`AUTO_RENEWAL_DISABLED`) ; congé,
 *    préavis ou demande de résiliation en cours, tardif ou non, du bailleur comme
 *    du locataire, ou réponse de refus / nouvelles conditions (`PENDING_NOTICE` :
 *    le gestionnaire est alerté, retire le congé ou le rend effectif) ;
 *    chevauchement avec un autre bail du bien levé par `renewLease`
 *    (`OVERLAP`, règle H39 jamais contournée : la reconduction passe toujours par
 *    `renewLease` et son `assertNoLeaseOverlapTx`). Un bail en retard de
 *    plusieurs périodes est reconduit période par période (24 au plus par passe).
 * 3. Bail échu non reconductible (H3 : EXPRESS_AGREEMENT, NON_RENEWABLE, mode à
 *    préciser, bail suspendu) : rien n'est écrit, aucune échéance, jamais `ENDED`.
 *    La situation « Échu, à régulariser » est calculée à la lecture et l'alerte
 *    hebdomadaire vient du module d'alertes.
 * 4. Ménage : un blocage resté posé sur un bail dont le terme n'est plus dépassé
 *    (renouvelé à la main entre-temps) est retiré.
 *
 * Idempotence : un bail terminé sort des candidats ; un bail reconduit a un terme
 * repoussé et sort des candidats ; un blocage n'est réécrit que si sa raison
 * change ; l'alerte de blocage part une fois par raison et par terme
 * (`NotificationMarker`). Chaque bail est traité dans son propre try/catch : une
 * erreur est journalisée et n'arrête pas les suivants. Les baux sont lus par lots
 * de 100, par id croissant (curseur `id > dernier id`).
 *
 * Compteurs : `renewed` = baux reconduits (au moins une période) ; `ended` = baux
 * passés `ENDED` ; `blocked` = blocages NOUVELLEMENT posés ou dont la raison a
 * changé (un bail déjà bloqué pour la même raison n'est pas recompté).
 */
import {
  LeaseEventType,
  LeaseNoticeKind,
  LeaseNoticeReason,
  LeaseNoticeStatus,
  LeaseRenewalMode,
  type RentalLeaseType,
  RentalLeaseStatus
} from '@prisma/client';
import { ConflictError, ErrorCode } from '../../../middleware/error-middleware';
import { logAuditEvent } from '../../../services/audit-service';
import { syncLotActivationsTx } from '../../../services/lot-registry-service';
import { AuditActionKey } from '../../../types/audit-types';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { t } from '../../../i18n';
import { renewLease } from '../../lease-lifecycle/service';
import { alreadyMarkedEntityIds, MARKER_KIND, markNotified } from '../../notification-markers';
import { assertLeaseWritable } from '../lease-guards';
import { notifyLeaseManagers } from '../manager-notify';
import { getLeaseEndingSettings } from '../settings';
import { addDaysUtc, computeTacitRenewal, startOfUtcDay, toIsoDay } from '../term-dates';

export interface ProcessLeaseTermsInput {
  tenantId: string;
  /** Début de journée UTC du passage. */
  today: Date;
}

export interface ProcessLeaseTermsResult {
  count: number;
  renewed: number;
  ended: number;
  blocked: number;
}

export type AutoRenewalBlockedReason = 'OVERLAP' | 'AUTO_RENEWAL_DISABLED' | 'PENDING_NOTICE';

/** Taille d'un lot de lecture. */
export const BATCH_SIZE = 100;
/** Plafond de périodes reconduites par bail et par passe (rattrapage). */
export const MAX_RENEWALS_PER_PASS = 24;

const LEASE_ENTITY_TYPE = 'RentalLease';
const AUDIT_ENTITY_TYPE = 'RENTAL_LEASE';
const AUDIT_SOURCE = 'lease-endings-job';
const TACIT_SUMMARY = 'Reconduction tacite';

/** Congés qui empêchent la reconduction tacite tant qu'ils sont en cours (état NOTIFIED ou CONTESTED, non retirés), tardifs ou non. */
const BLOCKING_NOTICE_KINDS: LeaseNoticeKind[] = [
  LeaseNoticeKind.LANDLORD_NOTICE,
  LeaseNoticeKind.TENANT_NOTICE,
  LeaseNoticeKind.TERMINATION_REQUEST
];
/** Réponse de renouvellement qui refuse, ou change les conditions : pas de reconduction au même loyer. */
const BLOCKING_RESPONSE_REASONS: LeaseNoticeReason[] = [
  LeaseNoticeReason.RENEWAL_REFUSED,
  LeaseNoticeReason.RENEWAL_ACCEPTED_NEW_TERMS
];

const TACIT_LEASE_SELECT = {
  id: true,
  lease_number: true,
  start_date: true,
  end_date: true,
  lease_type: true,
  renewal_mode: true,
  duration_months: true,
  renewal_term_months: true,
  landlord_notice_months: true,
  tenant_notice_months: true,
  auto_renewal_blocked_reason: true
} as const;

interface TacitLease {
  id: string;
  lease_number: string;
  start_date: Date;
  end_date: Date | null;
  lease_type: RentalLeaseType;
  renewal_mode: LeaseRenewalMode | null;
  duration_months: number | null;
  renewal_term_months: number | null;
  landlord_notice_months: number | null;
  tenant_notice_months: number | null;
  auto_renewal_blocked_reason: string | null;
}

/** Bail à terme fixe (seul cas où la reconduction a un sens). */
type TermedLease = TacitLease & { end_date: Date };

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

/**
 * Chevauchement signalé par `assertNoLeaseOverlapTx` (`period-overlap.ts`) : la
 * seule `ConflictError` (classe) levée par `renewLease`. Ses autres refus sont des
 * erreurs `conflict()` / `badRequest()` de `lib/errors` (objets `Error` portant
 * un `status`) ou l'`AppError` `LEASE_CLOSED` : aucune n'est une `ConflictError`.
 */
export function isLeaseOverlapConflict(error: unknown): boolean {
  return error instanceof ConflictError && error.code === ErrorCode.CONFLICT;
}

/** Jour UTC au format JJ/MM/AAAA, pour les messages. */
function frenchDay(d: Date): string {
  const [y, m, day] = toIsoDay(d).split('-');
  return `${day}/${m}/${y}`;
}

function hasTerm(lease: TacitLease): lease is TermedLease {
  return lease.end_date !== null;
}

function isPastTerm(lease: TermedLease, today: Date): boolean {
  return startOfUtcDay(lease.end_date) < today;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function systemAudit(
  tenantId: string,
  leaseId: string,
  actionKey: AuditActionKey,
  payload: Record<string, unknown>,
  changes?: Record<string, unknown>
) {
  logAuditEvent({
    tenantId,
    actorUserId: null,
    actorType: 'SYSTEM',
    actionKey,
    entityType: AUDIT_ENTITY_TYPE,
    entityId: leaseId,
    source: AUDIT_SOURCE,
    payload,
    ...(changes ? { changes } : {})
  });
}

/** Parcourt des lignes par lots de `BATCH_SIZE`, par id croissant (curseur `id > dernier id`). */
async function forEachBatch<T extends { id: string }>(
  fetch: (afterId: string | null) => Promise<T[]>,
  handle: (row: T) => Promise<void>
): Promise<void> {
  let afterId: string | null = null;
  for (;;) {
    const rows = await fetch(afterId);
    for (const row of rows) await handle(row);
    const last = rows[rows.length - 1];
    if (rows.length < BATCH_SIZE || !last) return;
    afterId = last.id;
  }
}

const afterIdFilter = (afterId: string | null) => (afterId ? { id: { gt: afterId } } : {});

// ---------------------------------------------------------------------------
// 1. Fin effective d'un bail résilié (correction 1, H4)
// ---------------------------------------------------------------------------

/** Passe le bail `ENDED` dans une transaction ; renvoie le statut d'avant, ou null si rien n'a changé. */
async function endLeaseTx(tenantId: string, leaseId: string, tomorrow: Date): Promise<RentalLeaseStatus | null> {
  return prisma.$transaction(async tx => {
    await assertLeaseWritable(tx, tenantId, leaseId);
    const lease = await tx.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { property_id: true, status: true }
    });
    if (!lease) return null;
    // Conditionnelle : deux passages simultanés ne terminent le bail qu'une fois.
    const updated = await tx.rentalLease.updateMany({
      where: {
        id: leaseId,
        tenant_id: tenantId,
        closed_at: null,
        status: { in: [RentalLeaseStatus.ACTIVE, RentalLeaseStatus.SUSPENDED] },
        events: { some: { tenantId, type: LeaseEventType.TERMINATION, effectiveDate: { lt: tomorrow } } }
      },
      data: { status: RentalLeaseStatus.ENDED }
    });
    if (updated.count === 0) return null;
    // Même resynchronisation que la résiliation immédiate (`terminateLease`). Le bien,
    // lui, reste occupé jusqu'à la remise des clés (H4) : aucun changement de statut.
    await syncLotActivationsTx(
      tx,
      tenantId,
      { propertyIds: [lease.property_id] },
      { actorUserId: null, reason: 'LEASE_ENDED' }
    );
    return lease.status;
  });
}

async function endLease(tenantId: string, leaseId: string, tomorrow: Date): Promise<boolean> {
  const previous = await endLeaseTx(tenantId, leaseId, tomorrow);
  if (!previous) return false;
  systemAudit(
    tenantId,
    leaseId,
    AuditActionKey.RENTAL_LEASE_STATUS_UPDATED,
    { status: RentalLeaseStatus.ENDED, reason: 'TERMINATION_EFFECTIVE' },
    { status: { before: previous, after: RentalLeaseStatus.ENDED } }
  );
  return true;
}

async function endEffectiveTerminations(tenantId: string, today: Date): Promise<number> {
  const tomorrow = addDaysUtc(today, 1);
  let ended = 0;
  await forEachBatch(
    afterId =>
      prisma.rentalLease.findMany({
        where: {
          tenant_id: tenantId,
          closed_at: null,
          status: { in: [RentalLeaseStatus.ACTIVE, RentalLeaseStatus.SUSPENDED] },
          events: { some: { tenantId, type: LeaseEventType.TERMINATION, effectiveDate: { lt: tomorrow } } },
          ...afterIdFilter(afterId)
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE
      }),
    async ({ id: leaseId }) => {
      try {
        if (await endLease(tenantId, leaseId, tomorrow)) ended += 1;
      } catch (error) {
        logger.error('Lease terms: ending a terminated lease failed', {
          tenantId,
          leaseId,
          error: describeError(error)
        });
      }
    }
  );
  return ended;
}

// ---------------------------------------------------------------------------
// 2. Reconduction tacite (H1) et ses blocages
// ---------------------------------------------------------------------------

function loadTacitLease(tenantId: string, leaseId: string): Promise<TacitLease | null> {
  return prisma.rentalLease.findFirst({
    where: {
      id: leaseId,
      tenant_id: tenantId,
      status: RentalLeaseStatus.ACTIVE,
      closed_at: null,
      renewal_mode: LeaseRenewalMode.TACIT
    },
    select: TACIT_LEASE_SELECT
  });
}

async function hasBlockingNotice(tenantId: string, leaseId: string): Promise<boolean> {
  const notice = await prisma.leaseNotice.findFirst({
    where: {
      tenantId,
      leaseId,
      status: { in: [LeaseNoticeStatus.NOTIFIED, LeaseNoticeStatus.CONTESTED] },
      withdrawnAt: null,
      OR: [
        { kind: { in: BLOCKING_NOTICE_KINDS } },
        { kind: LeaseNoticeKind.RENEWAL_RESPONSE, reason: { in: BLOCKING_RESPONSE_REASONS } }
      ]
    },
    select: { id: true }
  });
  return notice !== null;
}

/** Corps de l'alerte de blocage ; textes littéraux pour `npm run i18n:extract`. */
function blockBody(reason: AutoRenewalBlockedReason, values: Record<string, string>): string {
  switch (reason) {
    case 'OVERLAP':
      return t(
        'Le bail {{leaseNumber}} est arrivé à son terme le {{endDate}} sans être reconduit : un autre bail occupe le bien sur la période suivante. Il reste « Échu, à régulariser ».',
        values
      );
    case 'AUTO_RENEWAL_DISABLED':
      return t(
        'Le bail {{leaseNumber}} est arrivé à son terme le {{endDate}} sans être reconduit : la reconduction tacite automatique est désactivée dans les réglages de l’agence. Il reste « Échu, à régulariser ».',
        values
      );
    case 'PENDING_NOTICE':
      return t(
        'Le bail {{leaseNumber}} est arrivé à son terme le {{endDate}} sans être reconduit : un congé, un préavis ou une demande de résiliation est en cours. Il reste « Échu, à régulariser ».',
        values
      );
  }
}

/** Alerte de blocage, une fois par raison et par terme. */
async function alertBlockOnce(tenantId: string, lease: TermedLease, reason: AutoRenewalBlockedReason): Promise<void> {
  const endDate = lease.end_date;
  const entityId = `${lease.id}::${toIsoDay(endDate)}::BLOCKED_${reason}`;
  const kind = MARKER_KIND.leaseEndingThreshold;
  const marked = await alreadyMarkedEntityIds(tenantId, kind, LEASE_ENTITY_TYPE, [entityId]);
  if (marked.has(entityId)) return;
  const sent = await notifyLeaseManagers({
    tenantId,
    leaseId: lease.id,
    title: t('Reconduction tacite non appliquée'),
    body: blockBody(reason, { leaseNumber: lease.lease_number, endDate: frenchDay(endDate) }),
    metadata: { leaseId: lease.id, kind: 'AUTO_RENEWAL_BLOCKED', reason, endDate: toIsoDay(endDate) }
  });
  if (sent.notified > 0) {
    await markNotified(tenantId, kind, LEASE_ENTITY_TYPE, entityId, { reason, endDate: toIsoDay(endDate) });
  }
}

/**
 * Pose le blocage (une seule écriture tant que la raison ne change pas), puis
 * alerte le gestionnaire. Renvoie `true` si le blocage vient d'être posé ou changé.
 */
async function recordBlock(tenantId: string, lease: TermedLease, reason: AutoRenewalBlockedReason): Promise<boolean> {
  let changed = false;
  if (lease.auto_renewal_blocked_reason !== reason) {
    await assertLeaseWritable(prisma, tenantId, lease.id);
    const updated = await prisma.rentalLease.updateMany({
      where: {
        id: lease.id,
        tenant_id: tenantId,
        closed_at: null,
        OR: [{ auto_renewal_blocked_reason: null }, { auto_renewal_blocked_reason: { not: reason } }]
      },
      data: { auto_renewal_blocked_reason: reason, auto_renewal_blocked_at: new Date() }
    });
    changed = updated.count > 0;
    if (changed) {
      systemAudit(
        tenantId,
        lease.id,
        AuditActionKey.RENTAL_LEASE_UPDATED,
        { reason: 'TACIT_RENEWAL_BLOCKED', blockedReason: reason, endDate: toIsoDay(lease.end_date) },
        { auto_renewal_blocked_reason: { before: lease.auto_renewal_blocked_reason, after: reason } }
      );
    }
  }
  await alertBlockOnce(tenantId, lease, reason);
  return changed;
}

async function clearBlock(tenantId: string, leaseId: string, previous: string, why: string): Promise<void> {
  const updated = await prisma.rentalLease.updateMany({
    where: { id: leaseId, tenant_id: tenantId, closed_at: null, auto_renewal_blocked_reason: { not: null } },
    data: { auto_renewal_blocked_reason: null, auto_renewal_blocked_at: null }
  });
  if (updated.count > 0) {
    systemAudit(
      tenantId,
      leaseId,
      AuditActionKey.RENTAL_LEASE_UPDATED,
      { reason: why },
      { auto_renewal_blocked_reason: { before: previous, after: null } }
    );
  }
}

interface RenewalRun {
  periods: number;
  lease: TermedLease;
  overlap: boolean;
}

/** Reconduit période par période tant que le terme est dépassé (au plus 24). */
async function renewPeriods(tenantId: string, first: TermedLease, today: Date): Promise<RenewalRun> {
  let lease = first;
  let periods = 0;
  while (isPastTerm(lease, today) && periods < MAX_RENEWALS_PER_PASS) {
    const renewal = computeTacitRenewal({ ...lease, renewalsCount: 0 });
    if (!renewal) break;
    try {
      await renewLease(
        tenantId,
        lease.id,
        { newEndDate: toIsoDay(renewal.newEnd), summary: TACIT_SUMMARY, mode: 'TACIT' },
        undefined
      );
    } catch (error) {
      if (isLeaseOverlapConflict(error)) return { periods, lease, overlap: true };
      if (periods === 0) throw error;
      logger.error('Lease terms: tacit renewal stopped midway', {
        tenantId,
        leaseId: lease.id,
        periods,
        error: describeError(error)
      });
      return { periods, lease, overlap: false };
    }
    periods += 1;
    // Relu à chaque période : le terme vient de bouger, un autre passage a pu agir.
    const reloaded = await loadTacitLease(tenantId, lease.id);
    if (!reloaded || !hasTerm(reloaded)) break;
    lease = reloaded;
  }
  if (isPastTerm(lease, today) && periods >= MAX_RENEWALS_PER_PASS) {
    logger.warn('Lease terms: catch-up cap reached, continues next run', { tenantId, leaseId: lease.id, periods });
  }
  return { periods, lease, overlap: false };
}

async function afterRenewal(tenantId: string, first: TermedLease, run: RenewalRun): Promise<void> {
  const previousEnd = first.end_date;
  const newEnd = run.lease.end_date;
  if (!run.overlap && first.auto_renewal_blocked_reason) {
    await clearBlock(tenantId, first.id, first.auto_renewal_blocked_reason, 'TACIT_RENEWAL_APPLIED');
  }
  systemAudit(tenantId, first.id, AuditActionKey.RENTAL_LEASE_UPDATED, {
    reason: 'TACIT_RENEWAL_APPLIED',
    periods: run.periods,
    previousEndDate: toIsoDay(previousEnd),
    newEndDate: toIsoDay(newEnd)
  });
  const values = { leaseNumber: first.lease_number, endDate: frenchDay(newEnd), periods: run.periods };
  await notifyLeaseManagers({
    tenantId,
    leaseId: first.id,
    title: t('Bail reconduit tacitement'),
    body:
      run.periods > 1
        ? t(
            'Le bail {{leaseNumber}} a été reconduit tacitement ({{periods}} périodes), au même loyer, jusqu’au {{endDate}}.',
            values
          )
        : t('Le bail {{leaseNumber}} a été reconduit tacitement, au même loyer, jusqu’au {{endDate}}.', values),
    metadata: {
      leaseId: first.id,
      kind: 'TACIT_RENEWAL',
      periods: run.periods,
      previousEndDate: toIsoDay(previousEnd),
      newEndDate: toIsoDay(newEnd)
    }
  });
}

interface TacitOutcome {
  renewed: boolean;
  blocked: boolean;
}

async function processTacitLease(
  tenantId: string,
  leaseId: string,
  today: Date,
  autoTacitRenewal: boolean
): Promise<TacitOutcome> {
  const lease = await loadTacitLease(tenantId, leaseId);
  if (!lease || !hasTerm(lease) || !isPastTerm(lease, today)) return { renewed: false, blocked: false };
  if (!autoTacitRenewal) {
    return { renewed: false, blocked: await recordBlock(tenantId, lease, 'AUTO_RENEWAL_DISABLED') };
  }
  if (await hasBlockingNotice(tenantId, leaseId)) {
    return { renewed: false, blocked: await recordBlock(tenantId, lease, 'PENDING_NOTICE') };
  }
  const run = await renewPeriods(tenantId, lease, today);
  if (run.periods > 0) await afterRenewal(tenantId, lease, run);
  const blocked = run.overlap ? await recordBlock(tenantId, run.lease, 'OVERLAP') : false;
  return { renewed: run.periods > 0, blocked };
}

async function applyTacitRenewals(tenantId: string, today: Date): Promise<{ renewed: number; blocked: number }> {
  const { settings } = await getLeaseEndingSettings(tenantId);
  const counts = { renewed: 0, blocked: 0 };
  await forEachBatch(
    afterId =>
      prisma.rentalLease.findMany({
        where: {
          tenant_id: tenantId,
          status: RentalLeaseStatus.ACTIVE,
          closed_at: null,
          renewal_mode: LeaseRenewalMode.TACIT,
          end_date: { not: null, lt: today },
          events: { none: { tenantId, type: LeaseEventType.TERMINATION } },
          ...afterIdFilter(afterId)
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE
      }),
    async ({ id: leaseId }) => {
      try {
        const outcome = await processTacitLease(tenantId, leaseId, today, settings.autoTacitRenewal);
        if (outcome.renewed) counts.renewed += 1;
        if (outcome.blocked) counts.blocked += 1;
      } catch (error) {
        logger.error('Lease terms: tacit renewal failed', { tenantId, leaseId, error: describeError(error) });
      }
    }
  );
  return counts;
}

// ---------------------------------------------------------------------------
// 4. Ménage des blocages périmés
// ---------------------------------------------------------------------------

async function clearStaleBlocks(tenantId: string, today: Date): Promise<void> {
  await forEachBatch(
    afterId =>
      prisma.rentalLease.findMany({
        where: {
          tenant_id: tenantId,
          closed_at: null,
          status: { in: [RentalLeaseStatus.ACTIVE, RentalLeaseStatus.SUSPENDED] },
          auto_renewal_blocked_reason: { not: null },
          OR: [{ end_date: null }, { end_date: { gte: today } }],
          ...afterIdFilter(afterId)
        },
        select: { id: true, auto_renewal_blocked_reason: true },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE
      }),
    async ({ id: leaseId, auto_renewal_blocked_reason: previous }) => {
      try {
        await clearBlock(tenantId, leaseId, previous ?? '', 'TERM_NO_LONGER_PAST');
      } catch (error) {
        logger.error('Lease terms: clearing a stale block failed', { tenantId, leaseId, error: describeError(error) });
      }
    }
  );
}

// ---------------------------------------------------------------------------
// Point d'entrée (signature figée au lot 0)
// ---------------------------------------------------------------------------

export async function processLeaseTerms(input: ProcessLeaseTermsInput): Promise<ProcessLeaseTermsResult> {
  const tenantId = input.tenantId;
  const today = startOfUtcDay(input.today);
  const ended = await endEffectiveTerminations(tenantId, today);
  const { renewed, blocked } = await applyTacitRenewals(tenantId, today);
  await clearStaleBlocks(tenantId, today);
  return { count: renewed + ended + blocked, renewed, ended, blocked };
}
