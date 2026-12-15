import {
  LEASE_ENDING_DOC_TYPES,
  LEASE_ENDING_TEMPLATE_META,
  PRACTICE_MENTION,
  type LeaseEndingDocType
} from '../../documents/lease-ending-content/meta';

/**
 * Registre des 20 types de documents de fin de bail (spec 053, data-model.md §6 et
 * contracts.md §5.2) : source requise, visibilité portail, champs saisis, signature.
 * Source unique pour le générateur (rattachements et visibilité), la liste des types
 * (`GET .../types`) et le contrôle des droits. Le titre, l'article et la mention de
 * relecture viennent des métadonnées figées des modèles (`LEASE_ENDING_TEMPLATE_META`).
 */

export type LeaseEndingSourceKind = 'LEASE' | 'NOTICE' | 'EXIT' | 'LEGAL_CASE' | 'PAYMENT_PLAN' | 'LEASE_EVENT';

export type LeaseEndingExtraField =
  | 'meetingAt'
  | 'meetingPlace'
  | 'documentsToBring'
  | 'paymentDeadlineDays'
  | 'attachmentIds'
  | 'recipientPartnerId'
  | 'proposedRent'
  | 'proposedTermMonths'
  | 'vacateBy';

export interface LeaseEndingDocTypeInfo {
  docType: LeaseEndingDocType;
  /** Source principale ; `alsoFrom` liste l'autre source admise (un seul identifiant est lu). */
  source: LeaseEndingSourceKind;
  alsoFrom?: LeaseEndingSourceKind;
  /** Document visible dans le portail du locataire / du propriétaire (toujours posé explicitement). */
  visibleToTenant: boolean;
  visibleToOwner: boolean;
  extraFields: readonly LeaseEndingExtraField[];
  /** Peut partir en signature électronique à la génération (`sendForSignature`). */
  signable: boolean;
  /** Lecture liée à un dossier contentieux (droit `RENTAL_LITIGATION_MANAGE` pour générer). */
  litigationOnly: boolean;
}

const info = (
  docType: LeaseEndingDocType,
  source: LeaseEndingSourceKind,
  visibleToTenant: boolean,
  visibleToOwner: boolean,
  options: Partial<Pick<LeaseEndingDocTypeInfo, 'alsoFrom' | 'extraFields' | 'signable' | 'litigationOnly'>> = {}
): LeaseEndingDocTypeInfo => ({
  docType,
  source,
  visibleToTenant,
  visibleToOwner,
  alsoFrom: options.alsoFrom,
  extraFields: options.extraFields ?? [],
  signable: options.signable ?? false,
  litigationOnly: options.litigationOnly ?? false
});

export const LEASE_ENDING_DOC_TYPE_INFO: Readonly<Record<LeaseEndingDocType, LeaseEndingDocTypeInfo>> = {
  LEASE_END_NOTICE: info('LEASE_END_NOTICE', 'LEASE', true, true),
  OWNER_END_INSTRUCTION_REQUEST: info('OWNER_END_INSTRUCTION_REQUEST', 'LEASE', false, true),
  RENEWAL_PROPOSAL: info('RENEWAL_PROPOSAL', 'LEASE', true, true, {
    extraFields: ['proposedRent', 'proposedTermMonths']
  }),
  RENEWAL_ADDENDUM: info('RENEWAL_ADDENDUM', 'LEASE_EVENT', true, true, { signable: true }),
  LANDLORD_REPOSSESSION_NOTICE: info('LANDLORD_REPOSSESSION_NOTICE', 'NOTICE', true, true),
  NON_RENEWAL_NOTICE: info('NON_RENEWAL_NOTICE', 'NOTICE', true, true),
  TENANT_NOTICE_ACKNOWLEDGMENT: info('TENANT_NOTICE_ACKNOWLEDGMENT', 'NOTICE', true, true),
  RENEWAL_REQUEST_RESPONSE: info('RENEWAL_REQUEST_RESPONSE', 'NOTICE', true, true),
  EXIT_INSPECTION_CONVOCATION: info('EXIT_INSPECTION_CONVOCATION', 'EXIT', true, false, {
    extraFields: ['meetingAt', 'meetingPlace', 'documentsToBring']
  }),
  KEYS_HANDOVER_REPORT: info('KEYS_HANDOVER_REPORT', 'EXIT', true, true, { signable: true }),
  EXIT_FINAL_STATEMENT: info('EXIT_FINAL_STATEMENT', 'EXIT', true, true),
  DEPOSIT_REFUND_LETTER: info('DEPOSIT_REFUND_LETTER', 'EXIT', true, true),
  LEASE_END_CERTIFICATE: info('LEASE_END_CERTIFICATE', 'EXIT', true, true),
  PAYMENT_FORMAL_NOTICE: info('PAYMENT_FORMAL_NOTICE', 'LEGAL_CASE', true, true, {
    extraFields: ['paymentDeadlineDays'],
    litigationOnly: true
  }),
  TERMINATION_REQUEST_LETTER: info('TERMINATION_REQUEST_LETTER', 'LEGAL_CASE', true, true, { alsoFrom: 'NOTICE' }),
  PAYMENT_PLAN_AGREEMENT: info('PAYMENT_PLAN_AGREEMENT', 'PAYMENT_PLAN', true, true, {
    signable: true,
    litigationOnly: true
  }),
  VACATE_COMMITMENT: info('VACATE_COMMITMENT', 'EXIT', true, true, {
    alsoFrom: 'LEGAL_CASE',
    extraFields: ['vacateBy']
  }),
  LEGAL_TRANSMITTAL_SLIP: info('LEGAL_TRANSMITTAL_SLIP', 'LEGAL_CASE', false, false, {
    extraFields: ['attachmentIds', 'recipientPartnerId'],
    litigationOnly: true
  }),
  LEGAL_CASE_FOLLOWUP_SHEET: info('LEGAL_CASE_FOLLOWUP_SHEET', 'LEGAL_CASE', false, true, { litigationOnly: true }),
  LEASE_AMENDMENT: info('LEASE_AMENDMENT', 'LEASE_EVENT', true, true)
};

export function getLeaseEndingDocTypeInfo(docType: string): LeaseEndingDocTypeInfo | null {
  return (LEASE_ENDING_DOC_TYPE_INFO as Record<string, LeaseEndingDocTypeInfo | undefined>)[docType] ?? null;
}

/** Types qui peuvent partir en signature électronique (sinon `sendForSignature` est refusé). */
export const SIGNABLE_DOC_TYPES: ReadonlySet<string> = new Set(
  LEASE_ENDING_DOC_TYPES.filter(docType => LEASE_ENDING_DOC_TYPE_INFO[docType].signable)
);

/** Types de la génération en lot (avis d'échéance et demande d'instruction : un document par bail). */
export const BULK_DOC_TYPES = ['LEASE_END_NOTICE', 'OWNER_END_INSTRUCTION_REQUEST'] as const;
export type BulkDocType = (typeof BULK_DOC_TYPES)[number];

/** Ligne de `GET .../types` (contracts.md §5.2). */
export interface LeaseEndingDocTypeListItem {
  docType: LeaseEndingDocType;
  label: string;
  source: LeaseEndingSourceKind;
  /** Autre source admise (types à deux sources) ; clé absente pour les autres types. */
  alternativeSources?: LeaseEndingSourceKind[];
  legalRef: string | null;
  reviewRequired: boolean;
  extraFields: string[];
}

export function listLeaseEndingDocTypes(): LeaseEndingDocTypeListItem[] {
  return LEASE_ENDING_DOC_TYPES.map(docType => {
    const meta = LEASE_ENDING_TEMPLATE_META[docType];
    const typeInfo = LEASE_ENDING_DOC_TYPE_INFO[docType];
    return {
      docType,
      label: meta.title,
      source: typeInfo.source,
      ...(typeInfo.alsoFrom ? { alternativeSources: [typeInfo.alsoFrom] } : {}),
      // « Pratique de l'agence » n'est pas une base légale : pas de référence à afficher.
      legalRef: meta.article === PRACTICE_MENTION ? null : meta.article,
      reviewRequired: meta.reviewRequired,
      extraFields: [...typeInfo.extraFields]
    };
  });
}
