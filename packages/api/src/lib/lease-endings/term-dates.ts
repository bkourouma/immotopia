/**
 * Calculs de dates d'échéance d'un bail (spec 053, data-model.md §8). Purs :
 * jamais stockés, recalculés à chaque lecture.
 *
 * Conventions :
 *  - une date est un JOUR UTC (Date à minuit UTC) ; toute entrée est ramenée à
 *    son jour UTC avant calcul ;
 *  - jours restants = fin du bail - aujourd'hui (négatif = bail échu, en retard) ;
 *  - soustraire / ajouter des mois = mois calendaires, en ramenant au dernier
 *    jour du mois quand le jour n'existe pas (terme 31 mai - 3 mois = 28 février) ;
 *  - bail sans `end_date` (durée indéterminée) : aucune date limite ;
 *  - professionnel : demande de renouvellement du preneur au plus tard
 *    terme - 3 mois (art. 124), réponse du bailleur terme - 1 mois (art. 124).
 */
import type { LeaseRenewalMode, RentalLeaseType } from '@prisma/client';
import { noticeMonthsFor, type LeaseEndingSettingsValues } from './settings';

/** Type structurel minimal d'un bail pour les calculs de terme. */
export interface TermLease {
  start_date: Date;
  end_date: Date | null;
  lease_type: RentalLeaseType;
  renewal_mode: LeaseRenewalMode | null;
  duration_months: number | null;
  renewal_term_months: number | null;
  landlord_notice_months: number | null;
  tenant_notice_months: number | null;
  /** Nombre d'événements RENEWAL déjà enregistrés sur le bail. */
  renewalsCount: number;
}

export interface TermDates {
  daysRemaining: number | null;
  noticeDeadline: Date | null;
  renewalRequestDeadline: Date | null;
  landlordResponseDeadline: Date | null;
  renewalsCount: number;
  effectiveNoticeMonths: { landlord: number; tenant: number };
}

const DAY_MS = 86_400_000;

/** Minuit UTC du jour UTC de `d`. */
export function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export function addDaysUtc(d: Date, days: number): Date {
  return new Date(startOfUtcDay(d).getTime() + days * DAY_MS);
}

/** Ajoute (ou retire, si négatif) des mois calendaires, jour ramené au dernier du mois si besoin. */
export function addMonthsUtc(d: Date, months: number): Date {
  const day = startOfUtcDay(d);
  const total = day.getUTCFullYear() * 12 + day.getUTCMonth() + months;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day.getUTCDate(), lastDay)));
}

/** a - b en jours entiers (jours UTC). */
export function diffDaysUtc(a: Date, b: Date): number {
  return Math.round((startOfUtcDay(a).getTime() - startOfUtcDay(b).getTime()) / DAY_MS);
}

/** AAAA-MM-JJ du jour UTC. */
export function toIsoDay(d: Date): string {
  return startOfUtcDay(d).toISOString().slice(0, 10);
}

export function computeTermDates(
  lease: TermLease,
  settings: Pick<LeaseEndingSettingsValues, 'noticeMonths'>,
  today: Date
): TermDates {
  const effectiveNoticeMonths = {
    landlord: lease.landlord_notice_months ?? noticeMonthsFor(settings, lease.lease_type, 'landlord'),
    tenant: lease.tenant_notice_months ?? noticeMonthsFor(settings, lease.lease_type, 'tenant')
  };

  if (!lease.end_date) {
    return {
      daysRemaining: null,
      noticeDeadline: null,
      renewalRequestDeadline: null,
      landlordResponseDeadline: null,
      renewalsCount: lease.renewalsCount,
      effectiveNoticeMonths
    };
  }

  const end = startOfUtcDay(lease.end_date);
  const professional = lease.lease_type === 'PROFESSIONAL';
  return {
    daysRemaining: diffDaysUtc(end, today),
    noticeDeadline: addMonthsUtc(end, -effectiveNoticeMonths.landlord),
    renewalRequestDeadline: professional ? addMonthsUtc(end, -3) : null,
    landlordResponseDeadline: professional ? addMonthsUtc(end, -1) : null,
    renewalsCount: lease.renewalsCount,
    effectiveNoticeMonths
  };
}

/** Durée initiale en mois : `duration_months`, sinon les mois entiers entre début et fin. */
function initialTermMonths(lease: TermLease, endDate: Date): number {
  if (lease.duration_months && lease.duration_months > 0) return lease.duration_months;
  const start = startOfUtcDay(lease.start_date);
  const endExclusive = addDaysUtc(endDate, 1);
  let months =
    (endExclusive.getUTCFullYear() - start.getUTCFullYear()) * 12 + (endExclusive.getUTCMonth() - start.getUTCMonth());
  if (endExclusive.getUTCDate() < start.getUTCDate()) months -= 1;
  return Math.max(1, months);
}

/**
 * Reconduction tacite : nouveau début = fin + 1 jour ; nouvelle fin = nouveau
 * début + durée de reconduction (`renewal_term_months`, sinon durée initiale)
 * - 1 jour. `null` pour un bail sans terme (rien à reconduire).
 */
export function computeTacitRenewal(lease: TermLease): { newStart: Date; newEnd: Date } | null {
  if (!lease.end_date) return null;
  const end = startOfUtcDay(lease.end_date);
  const months =
    lease.renewal_term_months && lease.renewal_term_months > 0
      ? lease.renewal_term_months
      : initialTermMonths(lease, end);
  const newStart = addDaysUtc(end, 1);
  const newEnd = addDaysUtc(addMonthsUtc(newStart, months), -1);
  return { newStart, newEnd };
}
