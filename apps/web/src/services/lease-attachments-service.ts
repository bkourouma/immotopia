import apiClient, { FILE_DOWNLOAD_TIMEOUT_MS } from '../utils/api-client';
import type { ExitStepCode } from './lease-exit-service';
import type { Day, Instant, Pagination, UserRef, Uuid } from './lease-endings-service';

/** Pièces déposées — service (spec 053, contracts.md §0 et §5.1). */

export type AttachmentCategory =
  | 'SERVED_ACT'
  | 'COURT_DECISION'
  | 'ACKNOWLEDGMENT_OF_RECEIPT'
  | 'PROOF_OF_DELIVERY'
  | 'INCOMING_LETTER'
  | 'PHOTO'
  | 'OWNER_CONSENT'
  | 'COST_RECEIPT'
  | 'SIGNED_COPY'
  | 'OTHER';

/** Les 20 valeurs de `DocumentType` (data-model.md §3.2). */
export type DocumentType053 =
  | 'LEASE_HABITATION'
  | 'LEASE_COMMERCIAL'
  | 'RENT_RECEIPT'
  | 'RENT_STATEMENT'
  | 'LEASE_END_NOTICE'
  | 'OWNER_END_INSTRUCTION_REQUEST'
  | 'RENEWAL_PROPOSAL'
  | 'RENEWAL_ADDENDUM'
  | 'LANDLORD_REPOSSESSION_NOTICE'
  | 'NON_RENEWAL_NOTICE'
  | 'TENANT_NOTICE_ACKNOWLEDGMENT'
  | 'RENEWAL_REQUEST_RESPONSE'
  | 'EXIT_INSPECTION_CONVOCATION'
  | 'KEYS_HANDOVER_REPORT'
  | 'EXIT_FINAL_STATEMENT'
  | 'DEPOSIT_REFUND_LETTER'
  | 'LEASE_END_CERTIFICATE'
  | 'PAYMENT_FORMAL_NOTICE'
  | 'TERMINATION_REQUEST_LETTER'
  | 'PAYMENT_PLAN_AGREEMENT'
  | 'VACATE_COMMITMENT'
  | 'LEGAL_TRANSMITTAL_SLIP'
  | 'LEGAL_CASE_FOLLOWUP_SHEET'
  | 'LEASE_AMENDMENT';

export type DocumentRef = {
  id: Uuid;
  origin: 'GENERATED' | 'UPLOADED';
  generatedDocType: DocumentType053 | null;
  category: AttachmentCategory | null;
  title: string | null;
  documentNumber: string | null;
  documentDate: Day | null;
  issuedAt: Instant | null;
  mimeType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  fileHash: string | null;
  visibleToTenant: boolean;
  visibleToOwner: boolean;
  createdBy: UserRef | null;
  createdAt: Instant;
  /** Relatif à /api, jamais un chemin disque. */
  downloadPath: string;
};

export type ListAttachmentsParams = {
  origin?: 'GENERATED' | 'UPLOADED' | 'ALL';
  noticeId?: Uuid;
  exitId?: Uuid;
  legalCaseId?: Uuid;
  category?: AttachmentCategory;
  page?: number;
  limit?: number;
};

/** Champ `payload` (JSON) du dépôt multipart (§5.1). */
export type UploadAttachmentPayload = {
  category: AttachmentCategory;
  /** 1..200 caractères. */
  title: string;
  documentDate?: Day | null;
  /** ≤ 2000 caractères. */
  description?: string | null;
  noticeId?: Uuid | null;
  exitId?: Uuid | null;
  /** Exige `exitId`. */
  exitStepCode?: ExitStepCode | null;
  legalCaseId?: Uuid | null;
  /** Exige `legalCaseId`. */
  legalCaseStepCode?: string | null;
  paymentPlanId?: Uuid | null;
  /** Défaut false côté API. */
  visibleToTenant?: boolean;
  /** Défaut false côté API. */
  visibleToOwner?: boolean;
};

/** Pièce déposée seulement ; un document généré répond 400. */
export type UpdateAttachmentInput = {
  title?: string;
  category?: AttachmentCategory;
  documentDate?: Day | null;
  description?: string | null;
  visibleToTenant?: boolean;
  visibleToOwner?: boolean;
};

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

function attachmentsPath(tenantId: string, leaseId: string): string {
  return `/tenants/${tenantId}/rental/leases/${leaseId}/attachments`;
}

export async function listLeaseAttachments(
  tenantId: string,
  leaseId: string,
  params: ListAttachmentsParams = {}
): Promise<{ data: DocumentRef[]; pagination: Pagination }> {
  const response = await apiClient.get(attachmentsPath(tenantId, leaseId), { params });
  return { data: response.data.data, pagination: response.data.pagination };
}

export async function uploadLeaseAttachment(
  tenantId: string,
  leaseId: string,
  file: File,
  payload: UploadAttachmentPayload
): Promise<DocumentRef> {
  const form = new FormData();
  form.append('file', file);
  form.append('payload', JSON.stringify(payload));
  const response = await apiClient.post(attachmentsPath(tenantId, leaseId), form, MULTIPART);
  return response.data.data;
}

export async function updateLeaseAttachment(
  tenantId: string,
  leaseId: string,
  documentId: string,
  input: UpdateAttachmentInput
): Promise<DocumentRef> {
  const response = await apiClient.patch(`${attachmentsPath(tenantId, leaseId)}/${documentId}`, input);
  return response.data.data;
}

export async function downloadLeaseAttachment(tenantId: string, leaseId: string, documentId: string): Promise<Blob> {
  const response = await apiClient.get(`${attachmentsPath(tenantId, leaseId)}/${documentId}/download`, {
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT_MS
  });
  return response.data;
}
