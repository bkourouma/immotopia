import { DocumentType, type RentalDocument } from '@prisma/client';
import { AppError } from '../../../middleware/error-middleware';
import { t } from '../../../i18n';

/**
 * Spec 053, partie G : les 20 modèles de fin de bail. Le générateur lui-même est
 * écrit au lot 5 ; ce fichier fige son point d'entrée pour que le pipeline
 * existant (numérotation, régénération, route générique) puisse le câbler dès
 * le lot 0.
 */
export const LEASE_ENDING_DOC_TYPES = [
  DocumentType.LEASE_END_NOTICE,
  DocumentType.OWNER_END_INSTRUCTION_REQUEST,
  DocumentType.RENEWAL_PROPOSAL,
  DocumentType.RENEWAL_ADDENDUM,
  DocumentType.LANDLORD_REPOSSESSION_NOTICE,
  DocumentType.NON_RENEWAL_NOTICE,
  DocumentType.TENANT_NOTICE_ACKNOWLEDGMENT,
  DocumentType.RENEWAL_REQUEST_RESPONSE,
  DocumentType.EXIT_INSPECTION_CONVOCATION,
  DocumentType.KEYS_HANDOVER_REPORT,
  DocumentType.EXIT_FINAL_STATEMENT,
  DocumentType.DEPOSIT_REFUND_LETTER,
  DocumentType.LEASE_END_CERTIFICATE,
  DocumentType.PAYMENT_FORMAL_NOTICE,
  DocumentType.TERMINATION_REQUEST_LETTER,
  DocumentType.PAYMENT_PLAN_AGREEMENT,
  DocumentType.VACATE_COMMITMENT,
  DocumentType.LEGAL_TRANSMITTAL_SLIP,
  DocumentType.LEGAL_CASE_FOLLOWUP_SHEET,
  DocumentType.LEASE_AMENDMENT
] as const satisfies readonly DocumentType[];

export type LeaseEndingDocType = (typeof LEASE_ENDING_DOC_TYPES)[number];

const LEASE_ENDING_DOC_TYPE_SET: ReadonlySet<DocumentType> = new Set<DocumentType>(LEASE_ENDING_DOC_TYPES);

/** Vrai pour l'un des 20 types de la spec 053. */
export function isLeaseEndingDocType(docType: DocumentType | string | null | undefined): docType is LeaseEndingDocType {
  return !!docType && LEASE_ENDING_DOC_TYPE_SET.has(docType as DocumentType);
}

/** Champs saisis à la génération (contracts.md §5.2). */
export interface LeaseEndingDocumentExtra {
  meetingAt?: string | Date;
  meetingPlace?: string;
  documentsToBring?: string;
  paymentDeadlineDays?: number;
  attachmentIds?: string[];
  recipientPartnerId?: string;
  proposedRent?: number | string;
  proposedTermMonths?: number;
  vacateBy?: string;
}

/** Source d'un document de fin de bail : le bail, plus au plus une source propre au type. */
export interface LeaseEndingDocumentSource {
  leaseId: string;
  noticeId?: string | null;
  exitId?: string | null;
  legalCaseId?: string | null;
  paymentPlanId?: string | null;
  leaseEventId?: string | null;
  extra?: LeaseEndingDocumentExtra;
}

export interface GenerateLeaseEndingDocumentInput extends LeaseEndingDocumentSource {
  tenantId: string;
  actorUserId: string;
  docType: LeaseEndingDocType;
  templateId?: string | null;
  sendForSignature?: boolean;
}

/** Document rendu : la ligne `RentalDocument`, avec les relations que le lot 5 choisira d'inclure. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type LeaseEndingGeneratedDocument = RentalDocument & Record<string, any>;

export interface GenerateLeaseEndingDocumentResult {
  document: LeaseEndingGeneratedDocument;
  signatureRequestId: string | null;
}

/** Lot 5 : génération des documents de fin de bail. Le squelette du lot 0 répond 501. */
export async function generateLeaseEndingDocument(
  _input: GenerateLeaseEndingDocumentInput
): Promise<GenerateLeaseEndingDocumentResult> {
  throw new AppError(t('Fonction non disponible.'), 501, 'NOT_IMPLEMENTED');
}
