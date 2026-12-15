/**
 * Contrôle d'un congé ou préavis (spec 053, partie D, contracts.md §2).
 * Pur et déterministe : aucun accès base, `today` est fourni par l'appelant.
 *
 * Règles (toutes non bloquantes : un congé hors délai est ACCEPTÉ et signalé) :
 *
 * Date de notification retenue = `receivedAt`, sinon `sentAt`, sinon `today`.
 * Préavis exigé d'une partie = max(minimum légal du type de bail, préavis du bail
 * `landlord_notice_months` / `tenant_notice_months`, sinon celui des réglages
 * d'agence s'ils sont fournis). Le minimum légal du bailleur ne s'impose pas à un
 * bail professionnel à terme (l'art. 125 vise la durée indéterminée).
 *
 * - LANDLORD_NOTICE, bail à terme : tardif si notification > terme - préavis
 *   (CCH art. 440 en habitation) -> `isLate = true`, `effectiveDate = null` (le
 *   bail sera reconduit) + avertissement `LANDLORD_NOTICE_LATE` citant l'article.
 *   Sinon `effectiveDate = max(date demandée, notification + préavis)`.
 *   Critère 5 : habitation, congé notifié 2 mois avant le terme (préavis 3 mois)
 *   = accepté, tardif, avertissement art. 440.
 * - LANDLORD_NOTICE, durée indéterminée : jamais tardif (pas de terme) ;
 *   `effectiveDate = max(date demandée, notification + préavis)` (6 mois en
 *   professionnel, AUDCG art. 125).
 * - TENANT_NOTICE : jamais refusé. Si la date demandée est avant
 *   notification + préavis du locataire : `isLate = true`, `effectiveDate` =
 *   notification + préavis (le départ est repoussé) + `TENANT_NOTICE_TOO_SHORT`.
 * - RENEWAL_REQUEST (professionnel) : tardif si notification > terme - 3 mois
 *   (déchéance, art. 124) -> `effectiveDate = null` ; sinon date demandée.
 * - RENEWAL_RESPONSE (professionnel) : tardif si notification > terme - 1 mois
 *   (le bailleur est réputé d'accord, art. 124) ; `effectiveDate` = date demandée.
 * - TERMINATION_REQUEST : `effectiveDate = max(date demandée, notification)`, jamais tardif.
 * - `contestationDeadline` : habitation = notification + 30 jours (LANDLORD_NOTICE,
 *   TERMINATION_REQUEST, art. 444) ; professionnel = date d'effet (mêmes natures).
 * - `occupyByDate` : habitation, REPOSSESSION_FOR_OCCUPATION = date d'effet + 3 mois.
 * - Motif `SALE` en habitation : permis, avertissement `SALE_NOT_A_GROUND` (art. 439).
 * - Motif non permis : `assertReasonAllowed` lève BadRequestError (l'appelant l'invoque).
 * - Délai du bail sous le minimum légal : `NOTICE_MONTHS_BELOW_LEGAL_MINIMUM` (H5).
 */
import type { LeaseNoticeKind, LeaseNoticeReason, RentalLeaseType } from '@prisma/client';
import { BadRequestError } from '../../middleware/error-middleware';
import {
  getLeaseTermReference,
  isReasonAllowed,
  isReasonRequired,
  type LeaseTermReference,
  type LeaseWarning
} from './lease-term-reference';
import { noticeMonthsFor, type LeaseEndingSettingsValues } from './settings';
import { addDaysUtc, addMonthsUtc, startOfUtcDay, toIsoDay } from './term-dates';

export interface NoticeCheckInput {
  kind: LeaseNoticeKind;
  reason?: LeaseNoticeReason | null;
  sentAt?: Date | null;
  receivedAt?: Date | null;
  requestedEffectiveDate: Date;
}

export interface NoticeCheckLease {
  lease_type: RentalLeaseType;
  end_date: Date | null;
  landlord_notice_months: number | null;
  tenant_notice_months: number | null;
}

export interface NoticeCheckResult {
  isLate: boolean;
  effectiveDate: Date | null;
  contestationDeadline: Date | null;
  occupyByDate: Date | null;
  warnings: LeaseWarning[];
}

export interface NoticeCheckOptions {
  /** Réglages d'agence : préavis par défaut quand le bail n'en porte pas. */
  settings?: Pick<LeaseEndingSettingsValues, 'noticeMonths'>;
}

const NOTICE_MONTHS_LABEL = 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM';

/** Lève une BadRequestError (400) si le motif n'est pas permis pour ce type de bail et cette nature. */
export function assertReasonAllowed(
  leaseType: RentalLeaseType,
  kind: LeaseNoticeKind,
  reason: LeaseNoticeReason | null | undefined,
  reference: LeaseTermReference = getLeaseTermReference()
): void {
  if (!isReasonAllowed(leaseType, kind, reason, reference)) {
    throw new BadRequestError(
      `Le motif « ${reason} » n'est pas permis pour ce type de bail et cette nature de congé.`,
      [{ field: 'reason', message: 'Motif non permis pour ce type de bail et cette nature de congé.' }]
    );
  }
}

/** Délais portés par le bail sous le minimum légal (H5) : avertissement, jamais de blocage. */
export function leaseNoticeMonthsWarnings(
  lease: Pick<NoticeCheckLease, 'lease_type' | 'landlord_notice_months' | 'tenant_notice_months'>,
  reference: LeaseTermReference
): LeaseWarning[] {
  const terms = reference.types[lease.lease_type];
  const warnings: LeaseWarning[] = [];
  const parties = [
    ['landlord', lease.landlord_notice_months, terms.minLandlordNoticeMonths],
    ['tenant', lease.tenant_notice_months, terms.minTenantNoticeMonths]
  ] as const;
  for (const [party, months, minRule] of parties) {
    if (months !== null && months < minRule.value) {
      warnings.push({
        code: NOTICE_MONTHS_LABEL,
        legalRef: minRule.legalRef,
        params: { leaseType: lease.lease_type, party, months, minimumMonths: minRule.value }
      });
    }
  }
  return warnings;
}

/** Durée de reconduction sous le minimum légal (professionnel : 3 ans, art. 123). */
export function renewalTermWarnings(
  lease: Pick<NoticeCheckLease, 'lease_type'> & { renewal_term_months: number | null },
  reference: LeaseTermReference
): LeaseWarning[] {
  const minRule = reference.types[lease.lease_type].minRenewalTermMonths;
  if (!minRule || lease.renewal_term_months === null || lease.renewal_term_months >= minRule.value) {
    return [];
  }
  return [
    {
      code: 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM',
      legalRef: minRule.legalRef,
      params: { months: lease.renewal_term_months, minimumMonths: minRule.value }
    }
  ];
}

/**
 * Préavis exigé d'une partie, en mois : max(minimum légal du type de bail, préavis du bail,
 * sinon celui des réglages d'agence). Source unique du serveur (`checkNotice`) ET des
 * aperçus (portail locataire : date limite de dépôt), pour qu'ils ne divergent jamais.
 */
export function requiredNoticeMonths(
  party: 'landlord' | 'tenant',
  lease: NoticeCheckLease,
  reference: LeaseTermReference,
  options: NoticeCheckOptions = {}
): number {
  const terms = reference.types[lease.lease_type];
  const own = party === 'landlord' ? lease.landlord_notice_months : lease.tenant_notice_months;
  const fromSettings = options.settings ? noticeMonthsFor(options.settings, lease.lease_type, party) : 0;
  const minRule = party === 'landlord' ? terms.minLandlordNoticeMonths : terms.minTenantNoticeMonths;
  const legalFloor =
    party === 'landlord' && lease.end_date && !terms.landlordMinimumAppliesToFixedTerm ? 0 : minRule.value;
  return Math.max(legalFloor, own ?? fromSettings);
}

function maxDate(a: Date, b: Date): Date {
  return a.getTime() >= b.getTime() ? a : b;
}

export function checkNotice(
  input: NoticeCheckInput,
  lease: NoticeCheckLease,
  reference: LeaseTermReference,
  today: Date,
  options: NoticeCheckOptions = {}
): NoticeCheckResult {
  const terms = reference.types[lease.lease_type];
  const warnings: LeaseWarning[] = [];
  const todayDay = startOfUtcDay(today);
  const notified = startOfUtcDay(input.receivedAt ?? input.sentAt ?? todayDay);
  const requested = startOfUtcDay(input.requestedEffectiveDate);
  const end = lease.end_date ? startOfUtcDay(lease.end_date) : null;

  const requiredMonths = (party: 'landlord' | 'tenant'): number =>
    requiredNoticeMonths(party, lease, reference, options);

  let isLate = false;
  let effectiveDate: Date | null = null;

  switch (input.kind) {
    case 'LANDLORD_NOTICE': {
      const months = requiredMonths('landlord');
      const earliest = addMonthsUtc(notified, months);
      if (end) {
        const deadline = addMonthsUtc(end, -months);
        if (notified.getTime() > deadline.getTime()) {
          isLate = true;
          effectiveDate = null; // le bail sera reconduit
          warnings.push({
            code: 'LANDLORD_NOTICE_LATE',
            legalRef: terms.minLandlordNoticeMonths.legalRef,
            params: {
              noticeMonths: months,
              deadline: toIsoDay(deadline),
              notifiedOn: toIsoDay(notified),
              termDate: toIsoDay(end)
            }
          });
        } else {
          effectiveDate = maxDate(requested, earliest);
        }
      } else {
        effectiveDate = maxDate(requested, earliest);
      }
      break;
    }
    case 'TENANT_NOTICE': {
      const months = requiredMonths('tenant');
      const earliest = addMonthsUtc(notified, months);
      if (requested.getTime() < earliest.getTime()) {
        isLate = true;
        effectiveDate = earliest;
        warnings.push({
          code: 'TENANT_NOTICE_TOO_SHORT',
          legalRef: terms.minTenantNoticeMonths.legalRef,
          params: {
            noticeMonths: months,
            requestedDate: toIsoDay(requested),
            earliestDate: toIsoDay(earliest),
            notifiedOn: toIsoDay(notified)
          }
        });
      } else {
        effectiveDate = requested;
      }
      break;
    }
    case 'RENEWAL_REQUEST': {
      effectiveDate = requested;
      const rule = terms.renewalRequestMonthsBefore;
      if (rule && end) {
        const deadline = addMonthsUtc(end, -rule.value);
        if (notified.getTime() > deadline.getTime()) {
          isLate = true;
          effectiveDate = null; // déchéance du droit au renouvellement
          warnings.push({
            code: 'RENEWAL_REQUEST_LATE',
            legalRef: rule.legalRef,
            params: { deadline: toIsoDay(deadline), notifiedOn: toIsoDay(notified), termDate: toIsoDay(end) }
          });
        }
      }
      break;
    }
    case 'RENEWAL_RESPONSE': {
      effectiveDate = requested;
      const rule = terms.landlordResponseMonthsBefore;
      if (rule && end) {
        const deadline = addMonthsUtc(end, -rule.value);
        if (notified.getTime() > deadline.getTime()) {
          isLate = true; // le bailleur est réputé avoir accepté le principe du renouvellement
          warnings.push({
            code: 'RENEWAL_RESPONSE_LATE',
            legalRef: rule.legalRef,
            params: { deadline: toIsoDay(deadline), notifiedOn: toIsoDay(notified), termDate: toIsoDay(end) }
          });
        }
      }
      break;
    }
    case 'TERMINATION_REQUEST': {
      effectiveDate = maxDate(requested, notified);
      break;
    }
  }

  // Suites calculées.
  let contestationDeadline: Date | null = null;
  if (input.kind === 'LANDLORD_NOTICE' || input.kind === 'TERMINATION_REQUEST') {
    const c = terms.contestation.value;
    if (c.mode === 'DAYS_FROM_RECEIPT') contestationDeadline = addDaysUtc(notified, c.days);
    else if (c.mode === 'UNTIL_EFFECTIVE_DATE') contestationDeadline = effectiveDate;
  }

  let occupyByDate: Date | null = null;
  if (input.reason === 'REPOSSESSION_FOR_OCCUPATION' && effectiveDate && terms.occupationDelayMonths) {
    occupyByDate = addMonthsUtc(effectiveDate, terms.occupationDelayMonths.value);
  }

  // Avertissements liés au motif.
  if (input.reason) {
    const reasonWarning = terms.reasonWarnings[input.reason];
    if (reasonWarning && isReasonAllowed(lease.lease_type, input.kind, input.reason, reference)) {
      warnings.push({ code: reasonWarning.code, legalRef: reasonWarning.legalRef, params: { reason: input.reason } });
    }
  } else if (isReasonRequired(lease.lease_type, input.kind, reference)) {
    warnings.push({
      code: 'REASON_REQUIRED',
      legalRef: terms.allowedReasons[input.kind].legalRef,
      params: { kind: input.kind }
    });
  }

  warnings.push(...leaseNoticeMonthsWarnings(lease, reference));

  return { isLate, effectiveDate, contestationDeadline, occupyByDate, warnings };
}
