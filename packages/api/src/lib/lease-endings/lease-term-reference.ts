/**
 * Référentiel des délais légaux de fin de bail (spec 053, lot 0).
 *
 * Données pures, versionnées : une réforme se traduit par une NOUVELLE version
 * dans `LEASE_TERM_REFERENCE_VERSIONS`, les congés déjà saisis gardent la leur
 * (`LeaseNotice.referenceVersion`). Ce n'est pas un avis juridique : voir
 * specs/053-fin-de-bail-expulsion/research.md (§2 habitation, §3 professionnel),
 * à faire relire par un commissaire de justice ou un avocat avant mise en service.
 *
 * Chaque règle porte :
 *  - `legalRef`  : l'article cité à l'utilisateur ; `null` quand aucun texte n'existe
 *                  (bail « Autre », hypothèse H18) ;
 *  - `textDate`  : la date du texte (AAAA-MM-JJ). Pour une règle sans texte, la date
 *                  de la version du référentiel.
 */
import type { LeaseNoticeKind, LeaseNoticeReason, RentalLeaseType } from '@prisma/client';

export type LeaseTermLeaseType = RentalLeaseType;
export type LeaseTermNoticeKind = LeaseNoticeKind;
export type LeaseTermNoticeReason = LeaseNoticeReason;

/** Avertissement renvoyé à l'écran : codes stables, jamais de texte (contracts.md §0). */
export interface LeaseWarning {
  code: string;
  legalRef: string | null;
  params: Record<string, string | number>;
}

export interface ReferenceRule<T> {
  value: T;
  legalRef: string | null;
  textDate: string;
}

export type ContestationMode =
  { mode: 'DAYS_FROM_RECEIPT'; days: number } | { mode: 'UNTIL_EFFECTIVE_DATE' } | { mode: 'NONE' };

export interface AllowedReasons {
  /** Motifs permis, dans l'ordre d'affichage. Vide = aucun motif pour cette nature. */
  reasons: readonly LeaseNoticeReason[];
  /** Un motif est exigé pour notifier (congé motivé). */
  required: boolean;
}

export interface ReasonWarningRule {
  code: string;
  legalRef: string;
  textDate: string;
}

export interface LeaseTypeTerms {
  /** Préavis légal minimal du bailleur, en mois (0 = aucun minimum légal). */
  minLandlordNoticeMonths: ReferenceRule<number>;
  /** Préavis légal minimal du locataire, en mois (0 = aucun minimum légal). */
  minTenantNoticeMonths: ReferenceRule<number>;
  /**
   * Le minimum du bailleur s'applique-t-il aussi à un bail à terme ?
   * Professionnel : l'art. 125 vise la durée indéterminée ; à terme, la demande
   * de renouvellement et la réponse suivent les art. 124.
   */
  landlordMinimumAppliesToFixedTerm: boolean;
  /** Demande de renouvellement du preneur : au plus tard N mois avant le terme (déchéance). */
  renewalRequestMonthsBefore: ReferenceRule<number> | null;
  /** Réponse du bailleur : au plus tard N mois avant le terme (sinon réputé d'accord). */
  landlordResponseMonthsBefore: ReferenceRule<number> | null;
  /** Durée minimale d'un bail renouvelé, en mois. */
  minRenewalTermMonths: ReferenceRule<number> | null;
  contestation: ReferenceRule<ContestationMode>;
  /** Reprise pour occupation : délai pour occuper après la date d'effet, en mois. */
  occupationDelayMonths: ReferenceRule<number> | null;
  /** Motifs permis par nature de congé. */
  allowedReasons: Record<LeaseNoticeKind, ReferenceRule<AllowedReasons>>;
  /** Avertissements attachés à un motif (permis, mais déconseillé). */
  reasonWarnings: Partial<Record<LeaseNoticeReason, ReasonWarningRule>>;
}

export interface LeaseTermReference {
  version: string;
  types: Record<RentalLeaseType, LeaseTypeTerms>;
}

const CCH = 'CCH';
const CCH_DATE = '2019-06-26'; // loi n° 2019-576 du 26 juin 2019
const AUDCG_DATE = '2010-12-15'; // AUDCG révisé, 15 décembre 2010
const NO_TEXT_DATE = '2026-12-14'; // règle sans texte : date de la version

function rule<T>(value: T, legalRef: string | null, textDate: string): ReferenceRule<T> {
  return { value, legalRef, textDate };
}

const cch = (value: number, art: string) => rule(value, `${CCH} art. ${art}`, CCH_DATE);
const audcg = (value: number, art: string) => rule(value, `AUDCG art. ${art}`, AUDCG_DATE);

function reasons(
  list: readonly LeaseNoticeReason[],
  required: boolean,
  legalRef: string | null,
  textDate: string
): ReferenceRule<AllowedReasons> {
  return rule({ reasons: list, required }, legalRef, textDate);
}

const NONE_REASONS = (legalRef: string | null, textDate: string) => reasons([], false, legalRef, textDate);

const RENEWAL_RESPONSE_BASE: readonly LeaseNoticeReason[] = [
  'RENEWAL_ACCEPTED',
  'RENEWAL_ACCEPTED_NEW_TERMS',
  'RENEWAL_REFUSED'
];

const HABITATION: LeaseTypeTerms = {
  minLandlordNoticeMonths: cch(3, '440'),
  minTenantNoticeMonths: cch(3, '442'),
  landlordMinimumAppliesToFixedTerm: true,
  renewalRequestMonthsBefore: null,
  landlordResponseMonthsBefore: null,
  minRenewalTermMonths: null,
  contestation: rule<ContestationMode>({ mode: 'DAYS_FROM_RECEIPT', days: 30 }, `${CCH} art. 444`, CCH_DATE),
  occupationDelayMonths: cch(3, '440'),
  allowedReasons: {
    // Art. 439 : trois motifs d'opposition ; « vente » est permis mais signalé.
    LANDLORD_NOTICE: reasons(
      ['REPOSSESSION_FOR_OCCUPATION', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'SALE'],
      true,
      `${CCH} art. 439`,
      CCH_DATE
    ),
    TENANT_NOTICE: reasons(['TENANT_DEPARTURE'], false, `${CCH} art. 442`, CCH_DATE),
    RENEWAL_REQUEST: NONE_REASONS(null, NO_TEXT_DATE),
    RENEWAL_RESPONSE: reasons(RENEWAL_RESPONSE_BASE, true, `${CCH} art. 439`, CCH_DATE),
    TERMINATION_REQUEST: reasons(
      ['UNPAID_RENT', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'OTHER'],
      true,
      `${CCH} art. 443`,
      CCH_DATE
    )
  },
  reasonWarnings: {
    SALE: { code: 'SALE_NOT_A_GROUND', legalRef: `${CCH} art. 439`, textDate: CCH_DATE }
  }
};

const PROFESSIONAL: LeaseTypeTerms = {
  minLandlordNoticeMonths: audcg(6, '125'),
  // Aucun texte lu sur le préavis du preneur (research.md §3) : pas de minimum.
  minTenantNoticeMonths: rule(0, null, NO_TEXT_DATE),
  landlordMinimumAppliesToFixedTerm: false,
  renewalRequestMonthsBefore: audcg(3, '124'),
  landlordResponseMonthsBefore: audcg(1, '124'),
  minRenewalTermMonths: audcg(36, '123'),
  contestation: rule<ContestationMode>({ mode: 'UNTIL_EFFECTIVE_DATE' }, 'AUDCG art. 125', AUDCG_DATE),
  occupationDelayMonths: null,
  allowedReasons: {
    LANDLORD_NOTICE: reasons(
      ['REFUSAL_WITH_EVICTION_INDEMNITY', 'DEMOLITION_RECONSTRUCTION', 'SERIOUS_LEGITIMATE_REASON', 'TENANT_BREACH'],
      false,
      'AUDCG art. 126, 127',
      AUDCG_DATE
    ),
    TENANT_NOTICE: reasons(['TENANT_DEPARTURE'], false, null, NO_TEXT_DATE),
    RENEWAL_REQUEST: NONE_REASONS('AUDCG art. 124', AUDCG_DATE),
    RENEWAL_RESPONSE: reasons(
      [
        ...RENEWAL_RESPONSE_BASE,
        'REFUSAL_WITH_EVICTION_INDEMNITY',
        'DEMOLITION_RECONSTRUCTION',
        'SERIOUS_LEGITIMATE_REASON'
      ],
      true,
      'AUDCG art. 124, 126, 127',
      AUDCG_DATE
    ),
    TERMINATION_REQUEST: reasons(
      ['UNPAID_RENT', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'OTHER'],
      true,
      'AUDCG art. 133',
      AUDCG_DATE
    )
  },
  reasonWarnings: {}
};

// « Autre » : aucun texte applicable (hypothèse H18) ; tout est permis, rien n'est exigé.
const OTHER: LeaseTypeTerms = {
  minLandlordNoticeMonths: rule(0, null, NO_TEXT_DATE),
  minTenantNoticeMonths: rule(0, null, NO_TEXT_DATE),
  landlordMinimumAppliesToFixedTerm: true,
  renewalRequestMonthsBefore: null,
  landlordResponseMonthsBefore: null,
  minRenewalTermMonths: null,
  contestation: rule<ContestationMode>({ mode: 'NONE' }, null, NO_TEXT_DATE),
  occupationDelayMonths: null,
  allowedReasons: {
    LANDLORD_NOTICE: reasons(
      ['REPOSSESSION_FOR_OCCUPATION', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'SALE', 'OTHER'],
      false,
      null,
      NO_TEXT_DATE
    ),
    TENANT_NOTICE: reasons(['TENANT_DEPARTURE', 'OTHER'], false, null, NO_TEXT_DATE),
    RENEWAL_REQUEST: NONE_REASONS(null, NO_TEXT_DATE),
    RENEWAL_RESPONSE: reasons(RENEWAL_RESPONSE_BASE, false, null, NO_TEXT_DATE),
    TERMINATION_REQUEST: reasons(
      ['UNPAID_RENT', 'TENANT_BREACH', 'SERIOUS_LEGITIMATE_REASON', 'OTHER'],
      false,
      null,
      NO_TEXT_DATE
    )
  },
  reasonWarnings: {}
};

export const LEASE_TERM_REFERENCE_VERSIONS: Record<string, LeaseTermReference> = {
  '2026-12-14': {
    version: '2026-12-14',
    types: { HABITATION, PROFESSIONAL, OTHER }
  }
};

export const CURRENT_LEASE_TERM_REFERENCE = '2026-12-14';

/** Version demandée, sinon la version courante. Version inconnue : erreur (donnée corrompue). */
export function getLeaseTermReference(version: string = CURRENT_LEASE_TERM_REFERENCE): LeaseTermReference {
  const found = LEASE_TERM_REFERENCE_VERSIONS[version];
  if (!found) {
    throw new Error(`Version du référentiel des délais de bail inconnue : ${version}`);
  }
  return found;
}

export function allowedReasonsFor(
  leaseType: RentalLeaseType,
  kind: LeaseNoticeKind,
  reference: LeaseTermReference = getLeaseTermReference()
): readonly LeaseNoticeReason[] {
  return reference.types[leaseType].allowedReasons[kind].value.reasons;
}

/** Un motif est exigé pour notifier ce type de congé ? */
export function isReasonRequired(
  leaseType: RentalLeaseType,
  kind: LeaseNoticeKind,
  reference: LeaseTermReference = getLeaseTermReference()
): boolean {
  return reference.types[leaseType].allowedReasons[kind].value.required;
}

/**
 * Le motif est-il permis pour ce type de bail et cette nature de congé ?
 * Une absence de motif (null/undefined) n'est jamais « non permise » : l'exigence
 * d'un motif se lit par `isReasonRequired` (un brouillon peut être incomplet).
 */
export function isReasonAllowed(
  leaseType: RentalLeaseType,
  kind: LeaseNoticeKind,
  reason: LeaseNoticeReason | null | undefined,
  reference: LeaseTermReference = getLeaseTermReference()
): boolean {
  if (reason === null || reason === undefined) return true;
  return allowedReasonsFor(leaseType, kind, reference).includes(reason);
}
