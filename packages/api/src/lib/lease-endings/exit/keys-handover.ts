/**
 * Remise des clés d'un dossier de sortie (spec 053, partie E étape 5, H4,
 * critères 6 et 7, contracts.md §3).
 *
 * Transaction : ligne du bail verrouillée (`FOR UPDATE`, motif de
 * `exit-open.ts`) puis sortie relue ; sortie, étape KEYS_HANDOVER, dates du
 * bail et journal d'audit écrits ensemble. Reprise permise (correction) tant
 * que le décompte n'est pas arrêté.
 *
 * Rejeu identique (même date de remise, même nombre de clés, compteurs et
 * adresse inchangés) : rien n'est réécrit (ni sortie, ni bail, ni audit),
 * même une fois le décompte arrêté ; seule la libération du bien est
 * retentée. Une remise différente après l'arrêt du décompte reste refusée (409).
 *
 * Après le commit seulement : le bien redevient « Disponible » si aucun autre
 * bail ACTIF ne l'occupe. Un échec est journalisé et ne défait jamais la
 * remise des clés (même tolérance que la résiliation,
 * `lib/lease-lifecycle/service.ts`) ; rejouer la remise à l'identique le rattrape.
 */
import {
  LeaseCaseStepStatus,
  LeaseExitStatus,
  LeaseExitStepCode,
  Prisma,
  PropertyAvailability,
  PropertyStatus,
  RentalLeaseStatus
} from '@prisma/client';
import { prisma } from '../../../utils/database';
import type { PrismaTransactionClient } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { getPropertyForTenant } from '../../../utils/property-tenant-guard';
import { BadRequestError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { t } from '../../../i18n';
import { recordAuditEvent } from '../../../services/audit-service';
import { updatePropertyStatus } from '../../../services/property-status-service';
import { updateProperty } from '../../../services/property-service';
import { AuditActionKey } from '../../../types/audit-types';
import { assertLeaseWritable } from '../lease-guards';
import { EXIT_TX_OPTIONS } from './deposit-refund';

export interface ExitMeters {
  electricity?: string;
  water?: string;
  gas?: string;
}

export interface RecordKeysHandoverInput {
  tenantId: string;
  exitId: string;
  actorUserId: string;
  keysReturnedAt: Date;
  keysCount: number;
  /** Absent : inchangé (reprise) ; null : effacé. */
  meters?: ExitMeters | null;
  /** Absent : inchangé (reprise) ; null : effacé. */
  tenantNewAddress?: string | null;
  /** Horloge, pour les tests. */
  now?: Date;
}

/** Ce qui est arrivé au bien après le commit (H4). */
export type PropertyRelistingOutcome =
  /** Statut passé à AVAILABLE (ou disponibilité remise à « Disponible » d'un bien déjà AVAILABLE). */
  | 'AVAILABLE_SET'
  /** Un autre bail ACTIF occupe le bien : rien n'est touché. */
  | 'SKIPPED_OTHER_ACTIVE_LEASE'
  /** Bien archivé ou vendu : jamais remis en location d'office. */
  | 'SKIPPED_PROPERTY_STATUS'
  /** Statut et disponibilité déjà « Disponible ». */
  | 'ALREADY_AVAILABLE'
  /** Échec journalisé (`logger.warn`) ; la remise des clés reste enregistrée. */
  | 'FAILED';

export interface KeysHandoverResult {
  exitId: string;
  leaseId: string;
  propertyId: string;
  keysReturnedAt: Date;
  /** Jour UTC (minuit) : remise + 1 mois calendaire, repli en fin de mois. */
  depositRefundDeadline: Date;
  /** Jour UTC d'arrêt de l'indemnité d'occupation effectivement posé sur le bail. */
  occupancyIndemnityStoppedAt: Date;
  /** true : la remise existait déjà et vient d'être corrigée. */
  correction: boolean;
  /** true : rejeu identique d'une remise déjà enregistrée, rien n'a été réécrit. */
  replayed: boolean;
  propertyRelisting: PropertyRelistingOutcome;
  /** Message court (traduit) quand la libération du bien a échoué ou a été écartée. */
  propertyRelistingReason?: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Une remise datée de plus d'un jour dans le futur est une erreur de saisie. */
const MAX_FUTURE_MS = DAY_MS;

/** Minuit UTC du jour de `date`. */
export function utcDayOf(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Jour UTC de `date` + 1 mois calendaire ; le jour est ramené au dernier du
 * mois cible s'il n'y existe pas (31 janvier -> 28 ou 29 février).
 */
export function addOneCalendarMonthUtc(date: Date): Date {
  const year = date.getUTCFullYear();
  const targetMonth = date.getUTCMonth() + 1;
  const lastDayOfTarget = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, targetMonth, Math.min(date.getUTCDate(), lastDayOfTarget)));
}

function assertHandoverInput(input: RecordKeysHandoverInput, now: Date): void {
  const at = input.keysReturnedAt;
  if (!(at instanceof Date) || Number.isNaN(at.getTime())) {
    throw new BadRequestError('La date de remise des clés est invalide.');
  }
  if (at.getTime() > now.getTime() + MAX_FUTURE_MS) {
    throw new BadRequestError('La date de remise des clés ne peut pas dépasser demain.');
  }
  if (!Number.isInteger(input.keysCount) || input.keysCount < 0 || input.keysCount > 100) {
    throw new BadRequestError('Le nombre de clés doit être un entier entre 0 et 100.');
  }
}

/** Sortie de l'agence relue sous le verrou du bail ; mêmes refus pour toute écriture. */
async function lockExitForHandover(tx: PrismaTransactionClient, tenantId: string, exitId: string) {
  const head = await tx.leaseExit.findFirst({ where: { id: exitId, tenantId }, select: { leaseId: true } });
  if (!head) throw new NotFoundError('Dossier de sortie introuvable.');

  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM rental_leases WHERE id = ${head.leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
  if (locked.length === 0) throw new NotFoundError('Bail introuvable.');

  await assertLeaseWritable(tx, tenantId, head.leaseId);

  const exit = await tx.leaseExit.findFirst({
    where: { id: exitId, tenantId },
    select: {
      id: true,
      leaseId: true,
      status: true,
      keysReturnedAt: true,
      keysCount: true,
      depositRefundDeadline: true,
      finalStatementLockedAt: true,
      meters: true,
      tenantNewAddress: true
    }
  });
  if (!exit) throw new NotFoundError('Dossier de sortie introuvable.');
  if (exit.status !== LeaseExitStatus.OPEN) {
    throw new ConflictError('Cette sortie est terminée ou annulée.');
  }
  return exit;
}

type LockedExit = Awaited<ReturnType<typeof lockExitForHandover>>;

const METER_KEYS = ['electricity', 'water', 'gas'] as const;

/** Compteurs ramenés à une forme comparable (null = aucun relevé). */
function normalizeMeters(value: unknown): string {
  const source = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return JSON.stringify(
    METER_KEYS.map(key => {
      const reading = source[key];
      return reading === undefined || reading === null || reading === '' ? null : String(reading);
    })
  );
}

/**
 * Vrai si la demande rejoue à l'identique la remise déjà enregistrée : même
 * instant de remise, même nombre de clés ; compteurs et adresse absents
 * (inchangés) ou égaux à ceux enregistrés.
 */
function isSameHandover(exit: LockedExit, input: RecordKeysHandoverInput): boolean {
  if (!exit.keysReturnedAt || exit.keysReturnedAt.getTime() !== input.keysReturnedAt.getTime()) return false;
  if (exit.keysCount !== input.keysCount) return false;
  if (input.meters !== undefined && normalizeMeters(input.meters) !== normalizeMeters(exit.meters)) return false;
  if (input.tenantNewAddress !== undefined && (input.tenantNewAddress ?? null) !== (exit.tenantNewAddress ?? null)) {
    return false;
  }
  return true;
}

/**
 * Date d'arrêt de l'indemnité d'occupation : jour de la remise, sans écraser
 * une date posée ailleurs. Une date posée par une remise précédente de cette
 * sortie (même jour que l'ancienne remise) suit la correction.
 */
function resolveIndemnityStop(current: Date | null, previousHandover: Date | null, handoverDay: Date): Date {
  if (!current) return handoverDay;
  const setByPreviousHandover =
    previousHandover !== null && utcDayOf(current).getTime() === utcDayOf(previousHandover).getTime();
  return setByPreviousHandover ? handoverDay : current;
}

type CommittedHandover = Omit<KeysHandoverResult, 'propertyRelisting' | 'propertyRelistingReason'>;

async function writeHandoverTx(
  tx: PrismaTransactionClient,
  input: RecordKeysHandoverInput,
  now: Date
): Promise<CommittedHandover> {
  const { tenantId, exitId, actorUserId, keysReturnedAt, keysCount } = input;
  const exit = await lockExitForHandover(tx, tenantId, exitId);

  const lease = await tx.rentalLease.findFirst({
    where: { id: exit.leaseId, tenant_id: tenantId },
    select: { id: true, property_id: true, occupancy_indemnity_stopped_at: true }
  });
  if (!lease) throw new NotFoundError('Bail introuvable.');

  if (exit.keysReturnedAt && isSameHandover(exit, input)) {
    // Rejeu à l'identique : rien n'est réécrit ; seule la libération du bien
    // (après le commit) est retentée.
    return {
      exitId: exit.id,
      leaseId: lease.id,
      propertyId: lease.property_id,
      keysReturnedAt: exit.keysReturnedAt,
      depositRefundDeadline: exit.depositRefundDeadline ?? addOneCalendarMonthUtc(exit.keysReturnedAt),
      occupancyIndemnityStoppedAt: lease.occupancy_indemnity_stopped_at ?? utcDayOf(exit.keysReturnedAt),
      correction: false,
      replayed: true
    };
  }
  if (exit.finalStatementLockedAt) {
    throw new ConflictError('Le décompte de sortie est arrêté : la remise des clés ne peut plus être modifiée.');
  }

  const handoverDay = utcDayOf(keysReturnedAt);
  const depositRefundDeadline = addOneCalendarMonthUtc(keysReturnedAt);
  const stoppedAt = resolveIndemnityStop(lease.occupancy_indemnity_stopped_at, exit.keysReturnedAt, handoverDay);
  const correction = exit.keysReturnedAt !== null;

  const exitData: Prisma.LeaseExitUpdateInput = {
    keysReturnedAt,
    keysCount,
    keysReceivedByUserId: actorUserId,
    depositRefundDeadline
  };
  if (input.meters !== undefined) exitData.meters = input.meters === null ? Prisma.DbNull : { ...input.meters };
  if (input.tenantNewAddress !== undefined) exitData.tenantNewAddress = input.tenantNewAddress;

  await tx.leaseExit.update({ where: { id: exit.id, tenantId }, data: exitData });
  await tx.leaseExitStep.updateMany({
    where: { tenantId, exitId: exit.id, code: LeaseExitStepCode.KEYS_HANDOVER },
    data: { status: LeaseCaseStepStatus.DONE, doneAt: now, doneByUserId: actorUserId }
  });
  await tx.rentalLease.update({
    where: { id: lease.id, tenant_id: tenantId },
    data: { keys_returned_at: keysReturnedAt, occupancy_indemnity_stopped_at: stoppedAt }
  });

  await recordAuditEvent(tx, {
    actorUserId,
    tenantId,
    actionKey: AuditActionKey.LEASE_EXIT_KEYS_HANDOVER,
    entityType: 'LEASE_EXIT',
    entityId: exit.id,
    payload: {
      leaseId: lease.id,
      keysReturnedAt: keysReturnedAt.toISOString(),
      keysCount,
      depositRefundDeadline: depositRefundDeadline.toISOString().slice(0, 10),
      occupancyIndemnityStoppedAt: stoppedAt.toISOString().slice(0, 10),
      correction,
      previous: correction
        ? {
            keysReturnedAt: exit.keysReturnedAt?.toISOString() ?? null,
            keysCount: exit.keysCount,
            depositRefundDeadline: exit.depositRefundDeadline?.toISOString().slice(0, 10) ?? null
          }
        : null
    }
  });

  return {
    exitId: exit.id,
    leaseId: lease.id,
    propertyId: lease.property_id,
    keysReturnedAt,
    depositRefundDeadline,
    occupancyIndemnityStoppedAt: stoppedAt,
    correction,
    replayed: false
  };
}

const RELEASE_NOTE = 'Bien remis en disponibilité après la remise des clés (dossier de sortie)';

/** Message court rendu avec une issue FAILED ou SKIPPED_* (aucun détail technique). */
export function relistingReasonOf(outcome: PropertyRelistingOutcome): string | undefined {
  switch (outcome) {
    case 'FAILED':
      return t(
        "Le bien n'a pas pu être remis en disponibilité : renvoyez la remise des clés à l'identique pour réessayer."
      );
    case 'SKIPPED_OTHER_ACTIVE_LEASE':
      return t('Un autre bail actif occupe le bien : sa disponibilité est inchangée.');
    case 'SKIPPED_PROPERTY_STATUS':
      return t("Le bien est archivé ou vendu : il n'est pas remis en location.");
    default:
      return undefined;
  }
}

/**
 * H4 : le bien redevient « Disponible » si aucun autre bail ACTIF de l'agence
 * ne l'occupe. Appelé APRÈS le commit ; ne lève jamais.
 *
 * - statut différent d'AVAILABLE : `updatePropertyStatus` (transition validée
 *   par `validateStatusTransition`, disponibilité remise à AVAILABLE par lui) ;
 * - statut déjà AVAILABLE mais disponibilité « Bientôt disponible » ou
 *   « Indisponible » : `updateProperty` (service d'édition du bien, audité),
 *   car `updatePropertyStatus` refuse une transition vers le même statut ;
 * - bien archivé ou vendu : laissé tel quel.
 */
async function releasePropertyAfterHandover(
  tenantId: string,
  leaseId: string,
  propertyId: string,
  actorUserId: string
): Promise<PropertyRelistingOutcome> {
  try {
    const otherActiveLeases = await prisma.rentalLease.count({
      where: { tenant_id: tenantId, property_id: propertyId, status: RentalLeaseStatus.ACTIVE, id: { not: leaseId } }
    });
    if (otherActiveLeases > 0) return 'SKIPPED_OTHER_ACTIVE_LEASE';

    // Accès au bien (agence ou mandat actif) vérifié avant de prendre les verrous.
    const accessible = await getPropertyForTenant(propertyId, tenantId);
    if (accessible.status === PropertyStatus.ARCHIVED || accessible.status === PropertyStatus.SOLD) {
      return 'SKIPPED_PROPERTY_STATUS';
    }

    // Course : N appels simultanés (ou rejeux) ne doivent écrire qu'UNE transition.
    // Verrou de la ligne du bail (même ordre que la remise des clés), puis de la
    // ligne du bien ; statut relu SOUS le verrou, transition écrite seulement s'il
    // n'est pas déjà « Disponible ». L'historique et l'audit suivent dans la même
    // transaction (`updatePropertyStatus` reçoit le client de transaction).
    const outcome = await prisma.$transaction(async (tx): Promise<PropertyRelistingOutcome | 'SET_AVAILABILITY'> => {
      const lockedLease = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM rental_leases WHERE id = ${leaseId}::uuid AND tenant_id = ${tenantId} FOR UPDATE`;
      if (lockedLease.length === 0) throw new NotFoundError('Bail introuvable.');
      const lockedProperty = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM properties WHERE id = ${propertyId} FOR UPDATE`;
      if (lockedProperty.length === 0) throw new NotFoundError('Bien introuvable.');

      const property = await tx.property.findUnique({
        where: { id: propertyId },
        select: { status: true, availability: true }
      });
      if (!property) throw new NotFoundError('Bien introuvable.');
      if (property.status === PropertyStatus.ARCHIVED || property.status === PropertyStatus.SOLD) {
        return 'SKIPPED_PROPERTY_STATUS';
      }
      if (property.status === PropertyStatus.AVAILABLE) {
        return property.availability === PropertyAvailability.AVAILABLE ? 'ALREADY_AVAILABLE' : 'SET_AVAILABILITY';
      }
      await updatePropertyStatus(
        propertyId,
        PropertyStatus.AVAILABLE,
        tenantId,
        undefined,
        actorUserId,
        RELEASE_NOTE,
        tx
      );
      return 'AVAILABLE_SET';
    }, EXIT_TX_OPTIONS);

    if (outcome === 'SET_AVAILABILITY') {
      await updateProperty(
        propertyId,
        { availability: PropertyAvailability.AVAILABLE },
        tenantId,
        undefined,
        actorUserId
      );
      return 'AVAILABLE_SET';
    }
    return outcome;
  } catch (err) {
    logger.warn('Could not release property after keys handover', {
      tenantId,
      leaseId,
      propertyId,
      error: err instanceof Error ? err.message : String(err)
    });
    return 'FAILED';
  }
}

/**
 * Enregistre (ou corrige) la remise des clés d'une sortie OUVERTE. Un rejeu
 * identique n'écrit rien (`replayed`) et retente seulement la libération du bien.
 *
 * @throws NotFoundError sortie ou bail introuvable, ou d'une autre agence
 * @throws AppError 409 `LEASE_CLOSED` bail clos
 * @throws ConflictError 409 sortie terminée ou annulée, ou décompte déjà arrêté
 *   et remise différente de celle enregistrée
 * @throws BadRequestError 400 date invalide ou à plus d'un jour dans le futur, nombre de clés hors 0..100
 */
export async function recordKeysHandoverForExit(input: RecordKeysHandoverInput): Promise<KeysHandoverResult> {
  const now = input.now ?? new Date();
  assertHandoverInput(input, now);

  const committed = await prisma.$transaction(tx => writeHandoverTx(tx, input, now), EXIT_TX_OPTIONS);

  const propertyRelisting = await releasePropertyAfterHandover(
    input.tenantId,
    committed.leaseId,
    committed.propertyId,
    input.actorUserId
  );

  const propertyRelistingReason = relistingReasonOf(propertyRelisting);
  return propertyRelistingReason
    ? { ...committed, propertyRelisting, propertyRelistingReason }
    : { ...committed, propertyRelisting };
}
