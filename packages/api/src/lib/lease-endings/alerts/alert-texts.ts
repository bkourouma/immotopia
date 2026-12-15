/**
 * Textes et calculs purs des alertes de fin de bail (spec 053, lot 1,
 * contracts.md §6) : palier courant, semaine ISO, texte « prochaine étape »
 * selon la situation et l'action attendue. Aucun accès base.
 *
 * Les textes passent par `t()` (le français est la clé) ; ceux destinés à un
 * destinataire externe (propriétaire, locataire) sont rédigés dans la langue
 * courante du processus, soit le français pour la tâche quotidienne.
 */
import { t } from '../../../i18n';
import type { LeaseEndingCandidate } from '../lease-facts';
import { startOfUtcDay, toIsoDay } from '../term-dates';

export type AlertRecipientKind = 'MANAGER' | 'OWNER' | 'TENANT';

/** Jour AAAA-MM-JJ lisible (jj/mm/aaaa), en jour UTC. */
export function formatDay(day: Date | string | null | undefined): string {
  if (!day) return '';
  const d = typeof day === 'string' ? new Date(`${day.slice(0, 10)}T00:00:00.000Z`) : day;
  return d.toLocaleDateString('fr-FR', { timeZone: 'UTC' });
}

/**
 * Palier courant (H13) : la plus petite valeur de `alertDaysBefore` qui est
 * supérieure ou égale aux jours restants. Un bail à 45 jours tombe dans le
 * palier 60 (ni 120, ni 90). `null` si le bail est échu (d < 0) ou au-delà du
 * plus grand palier.
 */
export function currentThreshold(alertDaysBefore: readonly number[], daysRemaining: number): number | null {
  if (daysRemaining < 0) return null;
  let found: number | null = null;
  for (const value of alertDaysBefore) {
    if (value >= daysRemaining && (found === null || value < found)) found = value;
  }
  return found;
}

/** Jour ISO de la semaine d'un jour UTC : lundi = 1 … dimanche = 7. */
export function isoWeekday(date: Date): number {
  const day = date.getUTCDay();
  return day === 0 ? 7 : day;
}

/** Semaine ISO « AAAA-Sww » d'un jour UTC (l'année est celle du jeudi de la semaine). */
export function isoWeekKey(date: Date): string {
  const d = startOfUtcDay(date);
  const thursday = new Date(d.getTime() + (4 - isoWeekday(d)) * 86_400_000);
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((thursday.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-S${String(week).padStart(2, '0')}`;
}

/** Date limite d'une action attendue, à défaut le terme du bail (AAAA-MM-JJ). */
function actionDay(candidate: LeaseEndingCandidate): string {
  return candidate.expectedAction.deadline ?? (candidate.endDate ? toIsoDay(candidate.endDate) : '');
}

const isOverdueSituation = (c: LeaseEndingCandidate): boolean =>
  c.situation === 'OVERDUE' || c.situation === 'HOLDING_OVER';

const DECISION_ACTIONS = new Set(['DECIDE_RENEW_OR_NOTICE', 'QUALIFY_RENEWAL', 'NOTIFY_NOTICE_BEFORE']);

/** « Prochaine étape » du gabarit propriétaire (`{{nextStep}}`). */
export function ownerNextStep(candidate: LeaseEndingCandidate): string {
  const date = formatDay(actionDay(candidate));
  if (isOverdueSituation(candidate)) {
    return t('Le bail est échu : nous régularisons la situation avec le locataire.');
  }
  const code = candidate.expectedAction.code;
  if (code === 'WILL_BE_RENEWED_ON') return t('Le bail sera reconduit tacitement le {{date}}.', { date });
  if (DECISION_ACTIONS.has(code)) {
    return t('Une décision est attendue avant le {{date}} (renouveler ou donner congé).', { date });
  }
  if (code === 'ANSWER_RENEWAL_REQUEST') {
    return t('Une réponse à la demande de renouvellement du locataire est attendue avant le {{date}}.', { date });
  }
  if (code === 'AWAIT_RENEWAL_REQUEST') {
    return t('Nous attendons la demande de renouvellement du locataire, au plus tard le {{date}}.', { date });
  }
  if (code === 'ORGANIZE_EXIT') return t('Le bail prend fin : nous organisons la sortie du locataire.');
  return t('Le bail arrive à échéance : nous restons à votre disposition pour préparer la suite.');
}

/** « Prochaine étape » de l'avis au locataire (`{{nextStep}}`, H12). */
export function tenantNextStep(candidate: LeaseEndingCandidate): string {
  const date = formatDay(actionDay(candidate));
  if (isOverdueSituation(candidate)) {
    return t('Votre bail est échu : contactez l’agence pour régulariser votre situation.');
  }
  const code = candidate.expectedAction.code;
  if (code === 'WILL_BE_RENEWED_ON') {
    return t(
      'Votre bail sera reconduit tacitement le {{date}}. Contactez l’agence si vous souhaitez le modifier ou y mettre fin.',
      {
        date
      }
    );
  }
  if (DECISION_ACTIONS.has(code)) {
    return t(
      'Une démarche est attendue avant le {{date}} : contactez l’agence pour renouveler le bail ou donner congé.',
      {
        date
      }
    );
  }
  if (code === 'ORGANIZE_EXIT')
    return t('Votre bail prend fin : l’agence vous contactera pour organiser votre sortie.');
  return t('Votre bail arrive à échéance : contactez l’agence pour préparer la suite.');
}

/** Phrase d'état d'un bail pour le gestionnaire (alerte interne et récapitulatif). */
export function managerNextStep(candidate: LeaseEndingCandidate): string {
  const date = formatDay(actionDay(candidate));
  if (isOverdueSituation(candidate)) return t('Bail échu : à régulariser.');
  switch (candidate.expectedAction.code) {
    case 'WILL_BE_RENEWED_ON':
      return t('Reconduction prévue le {{date}}.', { date });
    case 'DECIDE_RENEW_OR_NOTICE':
    case 'QUALIFY_RENEWAL':
    case 'NOTIFY_NOTICE_BEFORE':
      return t('Décision à prendre avant le {{date}} (renouveler ou donner congé).', { date });
    case 'ANSWER_RENEWAL_REQUEST':
      return t('Réponse à la demande de renouvellement attendue avant le {{date}}.', { date });
    case 'AWAIT_RENEWAL_REQUEST':
      return t('Demande de renouvellement du locataire attendue avant le {{date}}.', { date });
    case 'ORGANIZE_EXIT':
      return t('Sortie à organiser avant le {{date}}.', { date });
    default:
      return t('Échéance du bail le {{date}}.', { date: formatDay(candidate.endDate) });
  }
}

/** Libellé du bail : numéro et référence du bien (à défaut son titre). */
export function leaseLabelOf(candidate: LeaseEndingCandidate): string {
  return `${candidate.leaseNumber} — ${candidate.property.internalReference || candidate.property.title}`;
}

/** Bail dont la décision est attendue (récapitulatif hebdomadaire). */
export function awaitsDecision(candidate: LeaseEndingCandidate): boolean {
  if (isOverdueSituation(candidate)) return true;
  return (
    DECISION_ACTIONS.has(candidate.expectedAction.code) || candidate.expectedAction.code === 'ANSWER_RENEWAL_REQUEST'
  );
}

export { isOverdueSituation };
