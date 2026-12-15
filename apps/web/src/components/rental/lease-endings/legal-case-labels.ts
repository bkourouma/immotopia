import { t } from '../../../i18n/t';
import type {
  HearingResult,
  LegalCostNature,
  LegalOutcome,
  LegalPartnerKind,
  LegalPhase,
  LegalCaseReason,
  LegalCaseTrack,
  OwnerConsentStatus,
  PaymentPlanLineStatus,
  PaymentPlanStatus
} from '../../../services/legal-cases-service';
import type { StepStatus } from '../../../services/lease-exit-service';

/**
 * Libellés du contentieux (spec 053, lot 3). Chaque texte est un `t('…')` littéral
 * (le français est la clé de traduction). Source unique pour les écrans du lot.
 */

/** Rappel permanent de la fiche du dossier : pas de voie de fait. */
export const NO_SELF_HELP_NOTICE = (): string =>
  t('Une expulsion suppose une décision de justice exécutée par un commissaire de justice.');

export function reasonLabel(reason: LegalCaseReason): string {
  switch (reason) {
    case 'UNPAID_RENT':
      return t('Loyers impayés');
    case 'HOLDING_OVER':
      return t('Maintien dans les lieux après la fin du bail');
    case 'OTHER_BREACH':
      return t('Autre manquement du locataire');
    case 'ABANDONMENT':
      return t('Abandon des lieux');
  }
}

export function trackLabel(track: LegalCaseTrack): string {
  switch (track) {
    case 'HABITATION':
      return t('Bail d’habitation');
    case 'PROFESSIONAL':
      return t('Bail professionnel');
    case 'ABANDONMENT':
      return t('Abandon des lieux');
  }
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
  }
}

export function outcomeLabel(outcome: LegalOutcome): string {
  switch (outcome) {
    case 'SETTLED':
      return t('Réglé à l’amiable');
    case 'PLAN_HONORED':
      return t('Échéancier respecté');
    case 'VOLUNTARY_DEPARTURE':
      return t('Départ volontaire');
    case 'EVICTION_EXECUTED':
      return t('Expulsion exécutée');
    case 'CLAIM_REJECTED':
      return t('Demande rejetée');
    case 'ABANDONED':
      return t('Procédure abandonnée');
    case 'IRRECOVERABLE':
      return t('Créance irrécouvrable');
  }
}

export function consentLabel(status: OwnerConsentStatus): string {
  switch (status) {
    case 'NOT_REQUIRED':
      return t('Accord non requis');
    case 'PENDING':
      return t('Accord du propriétaire en attente');
    case 'GRANTED':
      return t('Accord du propriétaire accordé');
    case 'REFUSED':
      return t('Accord du propriétaire refusé');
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

export function hearingResultLabel(result: HearingResult): string {
  switch (result) {
    case 'PENDING':
      return t('À venir');
    case 'POSTPONED':
      return t('Renvoyée');
    case 'DECIDED':
      return t('Jugée');
    case 'STRUCK_OFF':
      return t('Radiée');
  }
}

export function costNatureLabel(nature: LegalCostNature): string {
  switch (nature) {
    case 'BAILIFF_FEES':
      return t('Frais de commissaire de justice');
    case 'LAWYER_FEES':
      return t('Honoraires d’avocat');
    case 'COURT_FEES':
      return t('Frais de justice');
    case 'STORAGE_FEES':
      return t('Frais de garde des biens');
    case 'OTHER':
      return t('Autre frais');
  }
}

/** H6 : l'huissier s'écrit « Commissaire de justice (huissier) ». */
export function partnerKindLabel(kind: LegalPartnerKind): string {
  switch (kind) {
    case 'BAILIFF':
      return t('Commissaire de justice (huissier)');
    case 'LAWYER':
      return t('Avocat');
    case 'OTHER':
      return t('Autre intervenant');
  }
}

export function planStatusLabel(status: PaymentPlanStatus): string {
  switch (status) {
    case 'ACTIVE':
      return t('En cours');
    case 'COMPLETED':
      return t('Respecté');
    case 'BROKEN':
      return t('Rompu');
    case 'CANCELED':
      return t('Annulé');
  }
}

export function planLineStatusLabel(status: PaymentPlanLineStatus): string {
  switch (status) {
    case 'PENDING':
      return t('À venir');
    case 'PAID':
      return t('Payée');
    case 'PARTIAL':
      return t('Payée en partie');
    case 'LATE':
      return t('En retard');
  }
}
