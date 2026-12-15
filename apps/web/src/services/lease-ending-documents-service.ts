import apiClient from '../utils/api-client';
import type { DocumentRef, DocumentType053 } from './lease-attachments-service';
import type { Day, Instant, Money, Uuid } from './lease-endings-service';

/** Génération des documents de fin de bail — service (spec 053, contracts.md §5.2). */

export type GenerateLeaseEndingDocumentExtra = {
  /** EXIT_INSPECTION_CONVOCATION. */
  meetingAt?: Instant;
  /** ≤ 500 caractères. */
  meetingPlace?: string;
  /** ≤ 2000 caractères. */
  documentsToBring?: string;
  /** PAYMENT_FORMAL_NOTICE (défaut : réglage de l'agence). */
  paymentDeadlineDays?: number;
  /** LEGAL_TRANSMITTAL_SLIP : pièces listées (≤ 100). */
  attachmentIds?: Uuid[];
  /** LEGAL_TRANSMITTAL_SLIP. */
  recipientPartnerId?: Uuid;
  /** RENEWAL_PROPOSAL. */
  proposedRent?: Money;
  /** RENEWAL_PROPOSAL. */
  proposedTermMonths?: number;
  /** VACATE_COMMITMENT. */
  vacateBy?: Day;
};

export type GenerateLeaseEndingDocumentBody = {
  docType: DocumentType053;
  leaseId: Uuid;
  noticeId?: Uuid | null;
  exitId?: Uuid | null;
  legalCaseId?: Uuid | null;
  paymentPlanId?: Uuid | null;
  /** RENEWAL_ADDENDUM, LEASE_AMENDMENT. */
  leaseEventId?: Uuid | null;
  /** Étape de procédure que le document accompagne : une étape du dossier de contentieux du bail (404 sinon). */
  legalCaseStepId?: Uuid | null;
  /** Modèle de l'agence, sinon modèle par défaut. */
  templateId?: Uuid | null;
  extra?: GenerateLeaseEndingDocumentExtra;
  /** RENEWAL_ADDENDUM, PAYMENT_PLAN_AGREEMENT, KEYS_HANDOVER_REPORT. */
  sendForSignature?: boolean;
};

export type GenerateLeaseEndingDocumentResult = {
  document: DocumentRef;
  signatureRequestId: string | null;
};

export type LeaseEndingDocumentSource = 'LEASE' | 'NOTICE' | 'EXIT' | 'LEGAL_CASE' | 'PAYMENT_PLAN' | 'LEASE_EVENT';

export type LeaseEndingDocumentTypeInfo = {
  docType: DocumentType053;
  label: string;
  source: LeaseEndingDocumentSource;
  legalRef: string | null;
  /** Modèle à faire relire par un juriste. */
  reviewRequired: boolean;
  extraFields: string[];
  /** Autre source admise (TERMINATION_REQUEST_LETTER : NOTICE ; VACATE_COMMITMENT : LEGAL_CASE). */
  alternativeSources?: LeaseEndingDocumentSource[];
};

export type BulkGenerateBody = {
  docType: 'LEASE_END_NOTICE' | 'OWNER_END_INSTRUCTION_REQUEST';
  /** 1..200. */
  leaseIds: Uuid[];
};

export type BulkGenerateResult = {
  generated: Array<{ leaseId: Uuid; documentId: Uuid }>;
  failed: Array<{ leaseId: Uuid; message: string }>;
};

function basePath(tenantId: string): string {
  return `/tenants/${tenantId}/rental/lease-ending-documents`;
}

export async function generateLeaseEndingDocument(
  tenantId: string,
  body: GenerateLeaseEndingDocumentBody
): Promise<GenerateLeaseEndingDocumentResult> {
  const response = await apiClient.post(basePath(tenantId), body);
  return response.data.data;
}

export async function listLeaseEndingDocumentTypes(tenantId: string): Promise<LeaseEndingDocumentTypeInfo[]> {
  const response = await apiClient.get(`${basePath(tenantId)}/types`);
  return response.data.data;
}

export async function bulkGenerateLeaseEndingDocuments(
  tenantId: string,
  body: BulkGenerateBody
): Promise<BulkGenerateResult> {
  const response = await apiClient.post(`${basePath(tenantId)}/bulk`, body);
  return response.data.data;
}
