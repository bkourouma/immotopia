import dayjs from 'dayjs';
import { dateFormat } from '../../../../i18n/format';
import { t } from '../../../../i18n/t';
import type { LeaseSituation, RenewalMode } from '../../../../services/lease-endings-service';
import type { HearingResult, LegalPhase } from '../../../../services/legal-cases-service';
import type { StepStatus } from '../../../../services/lease-exit-service';
import type { OwnerConsentStatus, OwnerInstructionInput } from '../../../../services/portal-lease-ending-service';

/**
 * Libellés du portail propriétaire (spec 053, lot 7). Chaque texte est un `t('…')` littéral,
 * résolu à l'appel (jamais au chargement du module) pour suivre la langue active.
 */

export type SituationTone = 'default' | 'blue' | 'gold' | 'red' | 'green' | 'orange';

export function situationLabel(situation: LeaseSituation): string {
  switch (situation) {
    case 'UPCOMING':
      return t('Échéance à venir');
    case 'TACIT_RENEWAL_PLANNED':
      return t('Reconduction tacite prévue');
    case 'NOTICE_IN_PROGRESS':
      return t('Congé en cours');
    case 'OVERDUE':
      return t('Échu, à régulariser');
    case 'ENDED':
      return t('Terminé');
    case 'HOLDING_OVER':
      return t('Maintien dans les lieux');
    case 'EXIT_IN_PROGRESS':
      return t('Sortie en cours');
    case 'IN_LITIGATION':
      return t('Procédure en cours');
    case 'CLOSED':
      return t('Clos');
    case 'OPEN_ENDED':
      return t('Sans date de fin');
    default:
      return String(situation);
  }
}

export function situationTone(situation: LeaseSituation): SituationTone {
  switch (situation) {
    case 'UPCOMING':
    case 'TACIT_RENEWAL_PLANNED':
      return 'blue';
    case 'NOTICE_IN_PROGRESS':
    case 'EXIT_IN_PROGRESS':
      return 'gold';
    case 'OVERDUE':
    case 'HOLDING_OVER':
    case 'IN_LITIGATION':
      return 'red';
    case 'ENDED':
    case 'CLOSED':
      return 'green';
    default:
      return 'default';
  }
}

export function renewalModeLabel(mode: RenewalMode | null): string {
  switch (mode) {
    case 'TACIT':
      return t('Reconduction tacite');
    case 'EXPRESS_AGREEMENT':
      return t('Reconduction sur accord exprès');
    case 'NON_RENEWABLE':
      return t('Non reconductible');
    default:
      return t('À préciser');
  }
}

export function instructionLabel(value: OwnerInstructionInput['value']): string {
  switch (value) {
    case 'RENEW':
      return t('Renouveler le bail');
    case 'REPOSSESS':
      return t('Reprendre le bien à l’échéance');
    case 'AGENCY_DECIDES':
      return t('Laisser l’agence décider');
    default:
      return String(value);
  }
}

export function daysRemainingLabel(days: number | null): string {
  if (days === null || days === undefined) return '—';
  if (days < 0) {
    return days === -1 ? t('échu depuis 1 jour') : t('échu depuis {{n}} jours', { n: Math.abs(days) });
  }
  if (days === 0) return t('échéance aujourd’hui');
  return days === 1 ? t('dans 1 jour') : t('dans {{n}} jours', { n: days });
}

export function phaseLabel(phase: LegalPhase): string {
  switch (phase) {
    case 'AMICABLE':
      return t('Phase amiable');
    case 'PRELIMINARY':
      return t('Préparation');
    case 'JUDICIAL':
      return t('Phase judiciaire');
    case 'ENFORCEMENT':
      return t('Exécution');
    case 'CLOSING':
      return t('Clôture');
    default:
      return String(phase);
  }
}

export function stepStatusLabel(status: StepStatus): string {
  switch (status) {
    case 'TODO':
      return t('À faire');
    case 'IN_PROGRESS':
      return t('En cours');
    case 'DONE':
      return t('Fait');
    case 'NOT_APPLICABLE':
      return t('Sans objet');
    default:
      return String(status);
  }
}

/** Le résultat d'audience arrive en texte libre typé : on traduit les codes connus. */
export function hearingResultLabel(result: string): string {
  switch (result as HearingResult) {
    case 'PENDING':
      return t('En attente');
    case 'POSTPONED':
      return t('Renvoyée');
    case 'DECIDED':
      return t('Jugée');
    case 'STRUCK_OFF':
      return t('Radiée');
    default:
      return result;
  }
}

export function consentStateLabel(status: OwnerConsentStatus): string {
  switch (status) {
    case 'NOT_REQUIRED':
      return t('Accord non requis');
    case 'PENDING':
      return t('Accord en attente');
    case 'GRANTED':
      return t('Accord accordé');
    case 'REFUSED':
      return t('Accord refusé');
    default:
      return String(status);
  }
}

/** Jour ou instant ISO affiché dans la langue active ; « — » si absent. */
export function formatDay(value: string | null | undefined, format: 'short' | 'dateTime' = 'short'): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat(format)) : '—';
}
