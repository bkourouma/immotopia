/**
 * Situation d'un bail face à sa fin et action attendue (spec 053, data-model.md §8,
 * contracts.md §1.1). PUR : aucun accès base, rien de stocké, tout est recalculé à
 * chaque lecture à partir des faits rassemblés par l'appelant. Les dates sont des
 * jours UTC ; les échéances rendues sont des « Day » (AAAA-MM-JJ).
 *
 * Priorité des situations (la première qui s'applique l'emporte) :
 *   CLOSED > IN_LITIGATION (dossier OPEN) > EXIT_IN_PROGRESS (sortie OPEN et clés
 *   rendues) > HOLDING_OVER (ENDED sans clés rendues) > ENDED > NOTICE_IN_PROGRESS
 *   (congé NOTIFIED ou CONTESTED non retiré, ou résiliation future) > OVERDUE
 *   (ACTIVE ou SUSPENDED, terme dépassé, aucune décision) > TACIT_RENEWAL_PLANNED
 *   (reconduction TACIT, terme à venir, aucun blocage) > UPCOMING (terme à venir) >
 *   OPEN_ENDED (sans terme).
 *
 * Action attendue (table retenue ; `overdue` = échéance strictement antérieure à
 * aujourd'hui) :
 *
 *   CLOSED, ENDED, IN_LITIGATION ........ NONE, sans échéance
 *   HOLDING_OVER, OVERDUE ............... REGULARIZE, échéance = terme, overdue = true
 *   EXIT_IN_PROGRESS, NOTICE_IN_PROGRESS  ORGANIZE_EXIT, échéance = date d'effet du
 *                                         congé, à défaut de la résiliation, à
 *                                         défaut du terme
 *   OPEN_ENDED (sans terme) ............. NONE, sans échéance
 *   sinon (terme à venir), dans l'ordre :
 *     renewalMode null .................. QUALIFY_RENEWAL, échéance = date limite de congé
 *     NON_RENEWABLE ..................... ORGANIZE_EXIT, échéance = terme
 *     bail PROFESSIONAL, sans demande ... AWAIT_RENEWAL_REQUEST, échéance = date limite
 *                                         de demande du preneur
 *     bail PROFESSIONAL, demande reçue .. ANSWER_RENEWAL_REQUEST, échéance = date limite
 *                                         de réponse du bailleur
 *     TACIT + instruction REPOSSESS ..... NOTIFY_NOTICE_BEFORE, échéance = date limite de congé
 *     TACIT autrement ................... WILL_BE_RENEWED_ON, échéance = terme + 1 jour
 *     TACIT dont la reconduction est
 *       bloquée, ou EXPRESS_AGREEMENT ... DECIDE_RENEW_OR_NOTICE, échéance = date limite de congé
 *
 * Choix prudents : un bail PROFESSIONAL reconductible suit la voie de la demande du
 * preneur même en reconduction TACIT ; une instruction REPOSSESS sur un bail TACIT
 * retire la reconduction « planifiée » (situation UPCOMING) ; un bail DRAFT ou
 * CANCELED n'est jamais OVERDUE ; un bail SUSPENDED est traité comme ACTIVE.
 */
import { addDaysUtc, startOfUtcDay, toIsoDay } from './term-dates';

export type LeaseSituation =
  | 'UPCOMING'
  | 'TACIT_RENEWAL_PLANNED'
  | 'NOTICE_IN_PROGRESS'
  | 'OVERDUE'
  | 'ENDED'
  | 'HOLDING_OVER'
  | 'EXIT_IN_PROGRESS'
  | 'IN_LITIGATION'
  | 'CLOSED'
  | 'OPEN_ENDED';

export type ExpectedActionCode =
  | 'NOTIFY_NOTICE_BEFORE'
  | 'DECIDE_RENEW_OR_NOTICE'
  | 'WILL_BE_RENEWED_ON'
  | 'AWAIT_RENEWAL_REQUEST'
  | 'ANSWER_RENEWAL_REQUEST'
  | 'ORGANIZE_EXIT'
  | 'REGULARIZE'
  | 'QUALIFY_RENEWAL'
  | 'NONE';

export interface ExpectedAction {
  code: ExpectedActionCode;
  /** Jour AAAA-MM-JJ, ou null quand aucune échéance ne s'applique. */
  deadline: string | null;
  overdue: boolean;
}

/** Faits du bail, rassemblés par l'appelant (lecture base) ; aucune valeur n'est déduite ici. */
export interface LeaseSituationFacts {
  status: 'ACTIVE' | 'SUSPENDED' | 'ENDED' | 'DRAFT' | 'CANCELED';
  leaseType: 'HABITATION' | 'PROFESSIONAL' | 'OTHER';
  renewalMode: 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE' | null;
  /** Terme du bail ; null = durée indéterminée. */
  endDate: Date | null;
  /** Bail clos (archivé) : lecture seule. */
  closedAt: Date | null;
  /** Clés restituées ; null = pas encore. */
  keysReturnedAt: Date | null;
  /** Un dossier de contentieux OPEN existe sur le bail. */
  hasOpenLegalCase: boolean;
  /** Une sortie OPEN existe sur le bail. */
  hasOpenExit: boolean;
  /** Un congé NOTIFIED ou CONTESTED, non retiré, existe sur le bail. */
  hasPendingNotice: boolean;
  /** Date d'effet du congé en cours (pour l'échéance de sortie) ; null si inconnue ou sans congé. */
  pendingNoticeEffectiveDate: Date | null;
  /** Fin de l'événement TERMINATION le plus tardif ; la résiliation compte seulement si > aujourd'hui. */
  terminationEndDate: Date | null;
  /** Instruction du propriétaire pour l'échéance ; null = aucune. */
  ownerInstruction: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES' | null;
  /** La reconduction tacite automatique est bloquée (chevauchement, désactivée). */
  autoRenewalBlocked: boolean;
  /** Professionnel : une demande de renouvellement du preneur a été reçue et attend la réponse du bailleur. */
  renewalRequestReceived: boolean;
  /** Date limite de congé (`computeTermDates`). */
  noticeDeadline: Date | null;
  /** Professionnel : date limite de demande de renouvellement du preneur. */
  renewalRequestDeadline: Date | null;
  /** Professionnel : date limite de réponse du bailleur. */
  landlordResponseDeadline: Date | null;
}

function isActiveLike(facts: LeaseSituationFacts): boolean {
  return facts.status === 'ACTIVE' || facts.status === 'SUSPENDED';
}

function hasFutureTermination(facts: LeaseSituationFacts, today: Date): boolean {
  return facts.terminationEndDate !== null && startOfUtcDay(facts.terminationEndDate) > startOfUtcDay(today);
}

function isPastTerm(facts: LeaseSituationFacts, today: Date): boolean {
  return facts.endDate !== null && startOfUtcDay(facts.endDate) < startOfUtcDay(today);
}

export function computeLeaseSituation(facts: LeaseSituationFacts, today: Date): LeaseSituation {
  if (facts.closedAt) return 'CLOSED';
  if (facts.hasOpenLegalCase) return 'IN_LITIGATION';
  if (facts.hasOpenExit && facts.keysReturnedAt) return 'EXIT_IN_PROGRESS';
  if (facts.status === 'ENDED') return facts.keysReturnedAt ? 'ENDED' : 'HOLDING_OVER';
  if (facts.hasPendingNotice || hasFutureTermination(facts, today)) return 'NOTICE_IN_PROGRESS';
  if (isActiveLike(facts) && isPastTerm(facts, today)) return 'OVERDUE';
  if (facts.endDate === null) return 'OPEN_ENDED';
  if (facts.renewalMode === 'TACIT' && !facts.autoRenewalBlocked && facts.ownerInstruction !== 'REPOSSESS') {
    return 'TACIT_RENEWAL_PLANNED';
  }
  return 'UPCOMING';
}

function action(code: ExpectedActionCode, deadline: Date | null, today: Date): ExpectedAction {
  if (!deadline) return { code, deadline: null, overdue: false };
  return { code, deadline: toIsoDay(deadline), overdue: startOfUtcDay(deadline) < startOfUtcDay(today) };
}

export function computeExpectedAction(facts: LeaseSituationFacts, today: Date): ExpectedAction {
  const situation = computeLeaseSituation(facts, today);
  switch (situation) {
    case 'CLOSED':
    case 'ENDED':
    case 'IN_LITIGATION':
    case 'OPEN_ENDED':
      return { code: 'NONE', deadline: null, overdue: false };
    case 'HOLDING_OVER':
    case 'OVERDUE':
      return {
        code: 'REGULARIZE',
        deadline: facts.endDate ? toIsoDay(facts.endDate) : null,
        overdue: true
      };
    case 'EXIT_IN_PROGRESS':
    case 'NOTICE_IN_PROGRESS':
      return action(
        'ORGANIZE_EXIT',
        facts.pendingNoticeEffectiveDate ??
          (hasFutureTermination(facts, today) ? facts.terminationEndDate : null) ??
          facts.endDate,
        today
      );
    default:
      break;
  }

  // UPCOMING ou TACIT_RENEWAL_PLANNED : le terme est à venir et rien n'est décidé.
  if (facts.renewalMode === null) return action('QUALIFY_RENEWAL', facts.noticeDeadline, today);
  if (facts.renewalMode === 'NON_RENEWABLE') return action('ORGANIZE_EXIT', facts.endDate, today);
  if (facts.leaseType === 'PROFESSIONAL') {
    return facts.renewalRequestReceived
      ? action('ANSWER_RENEWAL_REQUEST', facts.landlordResponseDeadline, today)
      : action('AWAIT_RENEWAL_REQUEST', facts.renewalRequestDeadline, today);
  }
  if (facts.renewalMode === 'TACIT' && !facts.autoRenewalBlocked) {
    if (facts.ownerInstruction === 'REPOSSESS') return action('NOTIFY_NOTICE_BEFORE', facts.noticeDeadline, today);
    return action('WILL_BE_RENEWED_ON', facts.endDate ? addDaysUtc(facts.endDate, 1) : null, today);
  }
  return action('DECIDE_RENEW_OR_NOTICE', facts.noticeDeadline, today);
}
