/**
 * Chargeur de faits de fin de bail (spec 053, lot 1) — LECTURE SEULE, en lots.
 *
 * Partagé par le tableau « Fins de bail », ses compteurs, la fiche des termes
 * d'un bail et (lot 9) le module d'alertes. Rassemble, pour tous les baux d'une
 * agence qui répondent à un filtre, les faits que `situation.ts` et
 * `term-dates.ts` attendent, puis en tire la situation, l'action attendue et les
 * dates d'échéance. Aucune écriture, aucune requête par bail : une requête pour
 * les baux (relations incluses), puis UNE requête par type de fait pour tous les
 * baux (événements, congés, sorties, dossiers, échéances impayées).
 *
 * API :
 *
 *   loadLeaseEndingCandidates(tenantId, {
 *     today?,            // Date ; ramenée à son jour UTC (défaut : maintenant)
 *     leaseWhere?,       // Prisma.RentalLeaseWhereInput, combiné par AND avec l'agence
 *     maxCandidates?,    // défaut MAX_LEASE_ENDING_CANDIDATES (5 000)
 *     includeArchived?,  // défaut false : `archived_at` non nul exclu
 *     settings?          // LeaseEndingSettingsValues ; défaut : lus par agence
 *   }): Promise<{ candidates: LeaseEndingCandidate[]; settings; today }>
 *
 *   - `tenant_id` est TOUJOURS posé à la racine du `where` : `leaseWhere` ne peut
 *     que restreindre, jamais sortir de l'agence.
 *   - Au-delà de `maxCandidates` baux : BadRequestError « Réduisez la période ou
 *     ajoutez un filtre. » (aucune ligne n'est alors chargée).
 *   - `buildLeaseEndingCandidate(raw, extras, settings, today)` est la partie pure
 *     (testable sans base) ; `sumBalanceDue(installments)` aussi.
 *
 * Forme d'un `LeaseEndingCandidate` : voir l'interface ci-dessous. Les dates sont
 * des `Date` (jours UTC) ; `balanceDue` est une chaîne Money à 2 décimales ;
 * `facts`, `termDates`, `situation`, `expectedAction` sont ceux de `situation.ts`
 * et `term-dates.ts`.
 *
 * Définitions retenues (prudentes, documentées ici car partagées) :
 *  - congé en cours : LeaseNotice de nature LANDLORD_NOTICE ou TENANT_NOTICE, état
 *    NOTIFIED ou CONTESTED (un retrait ou un congé devenu effectif n'en est plus un) ;
 *    s'il y en a plusieurs, le plus récent ;
 *  - demande de renouvellement reçue : LeaseNotice de nature RENEWAL_REQUEST à l'état
 *    NOTIFIED, sur un bail PROFESSIONAL ;
 *  - sortie ouverte : LeaseExit OPEN ; dossier ouvert : LegalCase OPEN ;
 *  - fin de la résiliation : plus tardive date de fin des événements TERMINATION
 *    (`newEndDate`, à défaut `effectiveDate`) ;
 *  - instruction du propriétaire : valable seulement si `owner_instruction_end_date`
 *    est le jour du terme actuel (`end_date`) ;
 *  - solde dû : somme, sur les échéances DUE, PARTIAL ou OVERDUE (ni brouillon, ni
 *    soldée, ni annulée), de (loyer + charges + autres frais + pénalités - payé),
 *    chaque échéance plafonnée à 0 (un trop-perçu ne réduit pas le solde des autres).
 */
import {
  LeaseEventType,
  LeaseNoticeKind,
  LeaseNoticeStatus,
  LeaseExitStatus,
  LegalCaseStatus,
  RentalInstallmentStatus,
  Prisma
} from '@prisma/client';
import type { LeaseOwnerInstruction, LeaseRenewalMode, RentalLeaseStatus, RentalLeaseType } from '@prisma/client';
import { BadRequestError } from '../../middleware/error-middleware';
import { prisma } from '../../utils/database';
import {
  computeExpectedAction,
  computeLeaseSituation,
  type ExpectedAction,
  type LeaseSituation,
  type LeaseSituationFacts
} from './situation';
import { getLeaseEndingSettings, type LeaseEndingSettingsValues } from './settings';
import { computeTermDates, startOfUtcDay, type TermDates } from './term-dates';

/** Plafond de baux candidats d'une même lecture (contracts.md §1.1). */
export const MAX_LEASE_ENDING_CANDIDATES = 5000;

export const TOO_MANY_CANDIDATES_MESSAGE = 'Réduisez la période ou ajoutez un filtre.';

export type AutoRenewalBlockedReason = 'OVERLAP' | 'AUTO_RENEWAL_DISABLED' | 'PENDING_NOTICE';
const BLOCKED_REASONS: readonly string[] = ['OVERLAP', 'AUTO_RENEWAL_DISABLED', 'PENDING_NOTICE'];

const LEASE_SELECT = {
  id: true,
  lease_number: true,
  status: true,
  lease_type: true,
  renewal_mode: true,
  start_date: true,
  end_date: true,
  duration_months: true,
  renewal_term_months: true,
  landlord_notice_months: true,
  tenant_notice_months: true,
  termination_clause: true,
  operation_start_date: true,
  currency: true,
  closed_at: true,
  archived_at: true,
  keys_returned_at: true,
  owner_instruction: true,
  owner_instruction_end_date: true,
  owner_instruction_at: true,
  owner_instruction_note: true,
  auto_renewal_blocked_reason: true,
  property: { select: { id: true, title: true, internalReference: true, address: true } },
  primaryRenter: { select: { id: true, user: { select: { fullName: true } } } },
  ownerClient: { select: { id: true, user: { select: { fullName: true } } } },
  managementTerms: { select: { agentUserId: true, agent: { select: { id: true, fullName: true } } } }
} satisfies Prisma.RentalLeaseSelect;

/** Bail tel que lu par `loadLeaseEndingCandidates` (relations incluses). */
export type LeaseEndingRawLease = Prisma.RentalLeaseGetPayload<{ select: typeof LEASE_SELECT }>;

export interface LeaseEndingExtras {
  renewalsCount: number;
  terminationEndDate: Date | null;
  openNotice: { id: string; effectiveDate: Date | null } | null;
  renewalRequestReceived: boolean;
  openExitId: string | null;
  openLegalCaseId: string | null;
  /** Money, 2 décimales. */
  balanceDue: string;
}

export const EMPTY_EXTRAS: Readonly<LeaseEndingExtras> = Object.freeze({
  renewalsCount: 0,
  terminationEndDate: null,
  openNotice: null,
  renewalRequestReceived: false,
  openExitId: null,
  openLegalCaseId: null,
  balanceDue: '0.00'
});

export interface LeaseEndingCandidate {
  leaseId: string;
  leaseNumber: string;
  status: RentalLeaseStatus;
  leaseType: RentalLeaseType;
  renewalMode: LeaseRenewalMode | null;
  startDate: Date;
  endDate: Date | null;
  durationMonths: number | null;
  renewalTermMonths: number | null;
  landlordNoticeMonths: number | null;
  tenantNoticeMonths: number | null;
  terminationClause: boolean;
  operationStartDate: Date | null;
  currency: string;
  closedAt: Date | null;
  archivedAt: Date | null;
  keysReturnedAt: Date | null;
  property: { id: string; title: string; internalReference: string | null; address: string | null };
  renter: { clientId: string; name: string };
  owner: { clientId: string; name: string } | null;
  manager: { id: string; fullName: string | null } | null;
  renewalsCount: number;
  openNotice: { id: string; effectiveDate: Date | null } | null;
  openExitId: string | null;
  openLegalCaseId: string | null;
  terminationEndDate: Date | null;
  renewalRequestReceived: boolean;
  /** Instruction valable pour le terme actuel, sinon null. */
  ownerInstruction: { value: LeaseOwnerInstruction; forEndDate: Date; at: Date | null; note: string | null } | null;
  autoRenewalBlockedReason: AutoRenewalBlockedReason | null;
  /** Money, 2 décimales. */
  balanceDue: string;
  facts: LeaseSituationFacts;
  termDates: TermDates;
  situation: LeaseSituation;
  expectedAction: ExpectedAction;
}

export interface LoadLeaseEndingCandidatesOptions {
  today?: Date;
  leaseWhere?: Prisma.RentalLeaseWhereInput;
  maxCandidates?: number;
  includeArchived?: boolean;
  settings?: LeaseEndingSettingsValues;
}

export interface LoadedLeaseEndingCandidates {
  candidates: LeaseEndingCandidate[];
  settings: LeaseEndingSettingsValues;
  today: Date;
}

function sameDay(a: Date, b: Date): boolean {
  return startOfUtcDay(a).getTime() === startOfUtcDay(b).getTime();
}

/** Somme des soldes d'échéances non soldées (voir la définition en tête de fichier). */
export function sumBalanceDue(
  installments: Array<{
    amount_rent: Prisma.Decimal | number | string;
    amount_service: Prisma.Decimal | number | string;
    amount_other_fees: Prisma.Decimal | number | string;
    penalty_amount: Prisma.Decimal | number | string;
    amount_paid: Prisma.Decimal | number | string;
  }>
): string {
  let total = new Prisma.Decimal(0);
  for (const i of installments) {
    const left = new Prisma.Decimal(i.amount_rent)
      .plus(i.amount_service)
      .plus(i.amount_other_fees)
      .plus(i.penalty_amount)
      .minus(i.amount_paid);
    if (left.greaterThan(0)) total = total.plus(left);
  }
  return total.toFixed(2);
}

/** Partie PURE : un bail lu + ses faits annexes => candidat calculé. */
export function buildLeaseEndingCandidate(
  raw: LeaseEndingRawLease,
  extras: LeaseEndingExtras,
  settings: LeaseEndingSettingsValues,
  today: Date
): LeaseEndingCandidate {
  const blockedReason = BLOCKED_REASONS.includes(raw.auto_renewal_blocked_reason ?? '')
    ? (raw.auto_renewal_blocked_reason as AutoRenewalBlockedReason)
    : null;

  const instructionValid =
    raw.owner_instruction !== null &&
    raw.owner_instruction_end_date !== null &&
    raw.end_date !== null &&
    sameDay(raw.owner_instruction_end_date, raw.end_date);
  const ownerInstruction = instructionValid
    ? {
        value: raw.owner_instruction as LeaseOwnerInstruction,
        forEndDate: startOfUtcDay(raw.owner_instruction_end_date as Date),
        at: raw.owner_instruction_at,
        note: raw.owner_instruction_note
      }
    : null;

  const termDates = computeTermDates(
    {
      start_date: raw.start_date,
      end_date: raw.end_date,
      lease_type: raw.lease_type,
      renewal_mode: raw.renewal_mode,
      duration_months: raw.duration_months,
      renewal_term_months: raw.renewal_term_months,
      landlord_notice_months: raw.landlord_notice_months,
      tenant_notice_months: raw.tenant_notice_months,
      renewalsCount: extras.renewalsCount
    },
    settings,
    today
  );

  const facts: LeaseSituationFacts = {
    status: raw.status,
    leaseType: raw.lease_type,
    renewalMode: raw.renewal_mode,
    endDate: raw.end_date,
    closedAt: raw.closed_at,
    keysReturnedAt: raw.keys_returned_at,
    hasOpenLegalCase: extras.openLegalCaseId !== null,
    hasOpenExit: extras.openExitId !== null,
    hasPendingNotice: extras.openNotice !== null,
    pendingNoticeEffectiveDate: extras.openNotice?.effectiveDate ?? null,
    terminationEndDate: extras.terminationEndDate,
    ownerInstruction: ownerInstruction?.value ?? null,
    autoRenewalBlocked: blockedReason !== null,
    renewalRequestReceived: extras.renewalRequestReceived,
    noticeDeadline: termDates.noticeDeadline,
    renewalRequestDeadline: termDates.renewalRequestDeadline,
    landlordResponseDeadline: termDates.landlordResponseDeadline
  };

  return {
    leaseId: raw.id,
    leaseNumber: raw.lease_number,
    status: raw.status,
    leaseType: raw.lease_type,
    renewalMode: raw.renewal_mode,
    startDate: raw.start_date,
    endDate: raw.end_date,
    durationMonths: raw.duration_months,
    renewalTermMonths: raw.renewal_term_months,
    landlordNoticeMonths: raw.landlord_notice_months,
    tenantNoticeMonths: raw.tenant_notice_months,
    terminationClause: raw.termination_clause,
    operationStartDate: raw.operation_start_date,
    currency: raw.currency,
    closedAt: raw.closed_at,
    archivedAt: raw.archived_at,
    keysReturnedAt: raw.keys_returned_at,
    property: {
      id: raw.property.id,
      title: raw.property.title,
      internalReference: raw.property.internalReference ?? null,
      address: raw.property.address ?? null
    },
    renter: { clientId: raw.primaryRenter.id, name: raw.primaryRenter.user?.fullName ?? '' },
    owner: raw.ownerClient ? { clientId: raw.ownerClient.id, name: raw.ownerClient.user?.fullName ?? '' } : null,
    manager: raw.managementTerms?.agent
      ? { id: raw.managementTerms.agent.id, fullName: raw.managementTerms.agent.fullName ?? null }
      : null,
    renewalsCount: extras.renewalsCount,
    openNotice: extras.openNotice,
    openExitId: extras.openExitId,
    openLegalCaseId: extras.openLegalCaseId,
    terminationEndDate: extras.terminationEndDate,
    renewalRequestReceived: extras.renewalRequestReceived,
    ownerInstruction,
    autoRenewalBlockedReason: blockedReason,
    balanceDue: extras.balanceDue,
    facts,
    termDates,
    situation: computeLeaseSituation(facts, today),
    expectedAction: computeExpectedAction(facts, today)
  };
}

/** Charge les baux filtrés et tous leurs faits, en lots (voir l'en-tête du fichier). */
export async function loadLeaseEndingCandidates(
  tenantId: string,
  options: LoadLeaseEndingCandidatesOptions = {}
): Promise<LoadedLeaseEndingCandidates> {
  const today = startOfUtcDay(options.today ?? new Date());
  const max = options.maxCandidates ?? MAX_LEASE_ENDING_CANDIDATES;

  const where: Prisma.RentalLeaseWhereInput = {
    tenant_id: tenantId,
    ...(options.includeArchived ? {} : { archived_at: null }),
    ...(options.leaseWhere ? { AND: [options.leaseWhere] } : {})
  };

  const total = await prisma.rentalLease.count({ where });
  if (total > max) throw new BadRequestError(TOO_MANY_CANDIDATES_MESSAGE);

  const settings = options.settings ?? (await getLeaseEndingSettings(tenantId)).settings;
  if (total === 0) return { candidates: [], settings, today };

  const leases = await prisma.rentalLease.findMany({ where, select: LEASE_SELECT, orderBy: { lease_number: 'asc' } });
  const ids = leases.map(l => l.id);

  const [events, notices, exits, cases, installments] = await Promise.all([
    prisma.leaseEvent.findMany({
      where: { tenantId, leaseId: { in: ids }, type: { in: [LeaseEventType.RENEWAL, LeaseEventType.TERMINATION] } },
      select: { leaseId: true, type: true, effectiveDate: true, newEndDate: true }
    }),
    prisma.leaseNotice.findMany({
      where: {
        tenantId,
        leaseId: { in: ids },
        OR: [
          {
            kind: { in: [LeaseNoticeKind.LANDLORD_NOTICE, LeaseNoticeKind.TENANT_NOTICE] },
            status: { in: [LeaseNoticeStatus.NOTIFIED, LeaseNoticeStatus.CONTESTED] }
          },
          { kind: LeaseNoticeKind.RENEWAL_REQUEST, status: LeaseNoticeStatus.NOTIFIED }
        ]
      },
      select: { id: true, leaseId: true, kind: true, effectiveDate: true },
      orderBy: { createdAt: 'desc' }
    }),
    prisma.leaseExit.findMany({
      where: { tenantId, leaseId: { in: ids }, status: LeaseExitStatus.OPEN },
      select: { id: true, leaseId: true }
    }),
    prisma.legalCase.findMany({
      where: { tenantId, leaseId: { in: ids }, status: LegalCaseStatus.OPEN },
      select: { id: true, leaseId: true }
    }),
    prisma.rentalInstallment.findMany({
      where: {
        tenant_id: tenantId,
        lease_id: { in: ids },
        status: {
          in: [RentalInstallmentStatus.DUE, RentalInstallmentStatus.PARTIAL, RentalInstallmentStatus.OVERDUE]
        }
      },
      select: {
        lease_id: true,
        amount_rent: true,
        amount_service: true,
        amount_other_fees: true,
        penalty_amount: true,
        amount_paid: true
      }
    })
  ]);

  const byLease = new Map<string, LeaseEndingExtras>();
  const extrasOf = (id: string): LeaseEndingExtras => {
    let e = byLease.get(id);
    if (!e) {
      e = { ...EMPTY_EXTRAS };
      byLease.set(id, e);
    }
    return e;
  };

  for (const ev of events) {
    const e = extrasOf(ev.leaseId);
    if (ev.type === LeaseEventType.RENEWAL) {
      e.renewalsCount += 1;
    } else {
      const end = ev.newEndDate ?? ev.effectiveDate;
      if (!e.terminationEndDate || end > e.terminationEndDate) e.terminationEndDate = end;
    }
  }
  for (const n of notices) {
    const e = extrasOf(n.leaseId);
    if (n.kind === LeaseNoticeKind.RENEWAL_REQUEST) e.renewalRequestReceived = true;
    else if (!e.openNotice) e.openNotice = { id: n.id, effectiveDate: n.effectiveDate };
  }
  for (const x of exits) if (!extrasOf(x.leaseId).openExitId) extrasOf(x.leaseId).openExitId = x.id;
  for (const c of cases) if (!extrasOf(c.leaseId).openLegalCaseId) extrasOf(c.leaseId).openLegalCaseId = c.id;

  const grouped = new Map<string, typeof installments>();
  for (const i of installments) {
    const list = grouped.get(i.lease_id);
    if (list) list.push(i);
    else grouped.set(i.lease_id, [i]);
  }
  for (const [leaseId, list] of grouped) extrasOf(leaseId).balanceDue = sumBalanceDue(list);

  const candidates = leases.map(raw =>
    buildLeaseEndingCandidate(raw, byLease.get(raw.id) ?? { ...EMPTY_EXTRAS }, settings, today)
  );
  return { candidates, settings, today };
}
