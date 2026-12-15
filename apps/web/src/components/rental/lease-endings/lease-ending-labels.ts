import type {
  ExpectedAction,
  LeaseEndingCounterKey,
  LeaseEndingTerms,
  UpdateLeaseEndingTermsInput,
  LeaseSituation,
  LeaseType,
  OwnerInstructionValue,
  RenewalMode,
  Warning
} from '../../../services/lease-endings-service';
import { activeLocale } from '../../../i18n/format';
import { t } from '../../../i18n/t';

/**
 * Libellés et calculs purs des données de fin de bail (spec 053, partie A).
 * Les textes sont résolus à l'appel (jamais à l'import) pour suivre la langue active.
 */

/** Plafond de la génération en lot des avis d'échéance (contrat du serveur, contracts.md §5.2). */
export const BULK_DOCUMENTS_MAX_LEASES = 200;

export function bulkDocumentsLimitMessage(): string {
  return t("Sélectionnez au plus {{count}} baux pour générer les avis d'échéance.", {
    count: BULK_DOCUMENTS_MAX_LEASES
  });
}

export const LEASE_TYPES: LeaseType[] = ['HABITATION', 'PROFESSIONAL', 'OTHER'];
export const RENEWAL_MODES: RenewalMode[] = ['TACIT', 'EXPRESS_AGREEMENT', 'NON_RENEWABLE'];

export function leaseTypeLabel(type: LeaseType): string {
  switch (type) {
    case 'HABITATION':
      return t('Habitation');
    case 'PROFESSIONAL':
      return t('Professionnel');
    default:
      return t('Autre');
  }
}

/** `null` = reconduction non qualifiée (baux existants, H2). */
export function renewalModeLabel(mode: RenewalMode | null | undefined): string {
  switch (mode) {
    case 'TACIT':
      return t('Tacite');
    case 'EXPRESS_AGREEMENT':
      return t('Sur accord exprès');
    case 'NON_RENEWABLE':
      return t('Non renouvelable');
    default:
      return t('À préciser');
  }
}

/** Reconduction proposée à la création d'un bail (H2). */
export function suggestedRenewalMode(type: LeaseType | undefined): RenewalMode | null {
  if (type === 'HABITATION') return 'TACIT';
  if (type === 'PROFESSIONAL') return 'EXPRESS_AGREEMENT';
  return null;
}

export function ownerInstructionLabel(value: OwnerInstructionValue): string {
  switch (value) {
    case 'RENEW':
      return t('Renouveler');
    case 'REPOSSESS':
      return t('Reprendre');
    default:
      return t("Laisser l'agence décider");
  }
}

/** Libellé des six compteurs du tableau, du tableau de bord et des indicateurs. */
export function counterLabel(key: LeaseEndingCounterKey): string {
  switch (key) {
    case 'overdue':
      return t('Échus à régulariser');
    case 'actionRequired':
      return t('Action requise avant le terme');
    case 'tacitRenewalPlanned':
      return t('Reconduction tacite prévue');
    case 'noticesInProgress':
      return t('Congés et préavis en cours');
    case 'exitsInProgress':
      return t('Sorties en cours');
    default:
      return t('En contentieux');
  }
}

export function situationLabel(situation: LeaseSituation): string {
  switch (situation) {
    case 'UPCOMING':
      return t('Échéance à venir');
    case 'TACIT_RENEWAL_PLANNED':
      return t('Reconduction tacite prévue');
    case 'NOTICE_IN_PROGRESS':
      return t('Congé ou préavis en cours');
    case 'OVERDUE':
      return t('Échu, à régulariser');
    case 'ENDED':
      return t('Terminé');
    case 'HOLDING_OVER':
      return t('Maintien dans les lieux');
    case 'EXIT_IN_PROGRESS':
      return t('Sortie en cours');
    case 'IN_LITIGATION':
      return t('En contentieux');
    case 'CLOSED':
      return t('Clos');
    default:
      return t('Durée indéterminée');
  }
}

/** Date AAAA-MM-JJ (ou ISO complet) affichée selon la langue, sans décalage de fuseau. */
export function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return '—';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(activeLocale());
}

export function expectedActionLabel(action: ExpectedAction): string {
  const date = action.deadline ? formatDay(action.deadline) : null;
  switch (action.code) {
    case 'NOTIFY_NOTICE_BEFORE':
      return date ? t('Notifier le congé avant le {{date}}', { date }) : t('Notifier le congé');
    case 'DECIDE_RENEW_OR_NOTICE':
      return t('Décider : renouveler ou donner congé');
    case 'WILL_BE_RENEWED_ON':
      return date ? t('Sera reconduit le {{date}}', { date }) : t('Sera reconduit');
    case 'AWAIT_RENEWAL_REQUEST':
      return date
        ? t('Demande de renouvellement attendue du preneur avant le {{date}}', { date })
        : t('Demande de renouvellement attendue du preneur');
    case 'ANSWER_RENEWAL_REQUEST':
      return date ? t('Répondre à la demande avant le {{date}}', { date }) : t('Répondre à la demande');
    case 'ORGANIZE_EXIT':
      return t('Organiser la sortie');
    case 'REGULARIZE':
      return t('Régulariser');
    case 'QUALIFY_RENEWAL':
      return t('Reconduction à préciser');
    default:
      return t('Aucune action attendue');
  }
}

/** Jours restants (négatif = retard) sous forme de phrase courte. */
export function daysRemainingLabel(days: number): string {
  if (days === 0) return t("Échéance aujourd'hui");
  if (days === 1) return t('Dans 1 jour');
  if (days > 1) return t('Dans {{n}} jours', { n: days });
  if (days === -1) return t('1 jour de retard');
  return t('{{n}} jours de retard', { n: Math.abs(days) });
}

/** Avertissements de l'API (H5) en phrases françaises ; un code inconnu reste lisible. */
export function warningText(warning: Warning): string {
  const params = warning.params ?? {};
  const ref = warning.legalRef;
  switch (warning.code) {
    case 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM': {
      const party = params.party === 'tenant' ? t('du locataire') : t('du bailleur');
      const values = { party, months: params.months, minimum: params.minimumMonths };
      return ref
        ? t('Le préavis {{party}} ({{months}} mois) est inférieur au minimum légal de {{minimum}} mois ({{ref}}).', {
            ...values,
            ref
          })
        : t('Le préavis {{party}} ({{months}} mois) est inférieur au minimum légal de {{minimum}} mois.', values);
    }
    case 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM': {
      const values = { months: params.months, minimum: params.minimumMonths };
      return ref
        ? t(
            'La durée de reconduction ({{months}} mois) est inférieure au minimum légal de {{minimum}} mois ({{ref}}).',
            {
              ...values,
              ref
            }
          )
        : t('La durée de reconduction ({{months}} mois) est inférieure au minimum légal de {{minimum}} mois.', values);
    }
    default:
      return ref
        ? t('Avertissement {{code}} ({{ref}}).', { code: warning.code, ref })
        : t('Avertissement {{code}}.', { code: warning.code });
  }
}

/**
 * Durée en mois : mois entiers entre le début et le lendemain de la fin
 * (du 1er janvier au 31 décembre = 12 mois). `null` sans date de fin ou si les
 * dates sont illisibles.
 */
export function computeDurationMonths(start: string | null | undefined, end: string | null | undefined): number | null {
  if (!start || !end) return null;
  const s = /^(\d{4})-(\d{2})-(\d{2})/.exec(start);
  const e = /^(\d{4})-(\d{2})-(\d{2})/.exec(end);
  if (!s || !e) return null;
  const next = new Date(Date.UTC(Number(e[1]), Number(e[2]) - 1, Number(e[3]) + 1));
  const sy = Number(s[1]);
  const sm = Number(s[2]);
  const sd = Number(s[3]);
  let months = (next.getUTCFullYear() - sy) * 12 + (next.getUTCMonth() + 1 - sm);
  if (next.getUTCDate() < sd) months -= 1;
  return months >= 0 ? months : null;
}

/** Jours entre aujourd'hui et un jour donné (négatif = dépassé), en jours calendaires. */
export function daysUntil(day: string | null | undefined, now: Date = new Date()): number | null {
  if (!day) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return null;
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - today) / 86_400_000);
}

const TERM_FIELDS = [
  'leaseType',
  'durationMonths',
  'renewalMode',
  'renewalTermMonths',
  'landlordNoticeMonths',
  'tenantNoticeMonths',
  'terminationClause',
  'operationStartDate'
] as const;

/** Valeurs modifiables d'un bail, telles que le formulaire les affiche. */
export function termsToInput(terms: LeaseEndingTerms): UpdateLeaseEndingTermsInput {
  return {
    leaseType: terms.leaseType,
    durationMonths: terms.durationMonths,
    renewalMode: terms.renewalMode,
    renewalTermMonths: terms.renewalTermMonths,
    landlordNoticeMonths: terms.landlordNoticeMonths,
    tenantNoticeMonths: terms.tenantNoticeMonths,
    terminationClause: terms.terminationClause,
    operationStartDate: terms.operationStartDate
  };
}

/** Champs de `next` qui diffèrent de `base` : le corps du PATCH. Vide = rien à envoyer. */
export function diffTerms(
  base: UpdateLeaseEndingTermsInput,
  next: UpdateLeaseEndingTermsInput
): UpdateLeaseEndingTermsInput {
  const out: Record<string, unknown> = {};
  for (const key of TERM_FIELDS) {
    if (next[key] !== undefined && next[key] !== base[key]) out[key] = next[key];
  }
  return out as UpdateLeaseEndingTermsInput;
}
