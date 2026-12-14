import apiClient, { FILE_DOWNLOAD_TIMEOUT_MS } from '../utils/api-client';
import type { Day, Currency, Instant, LeaseSituation, Money, RenewalMode, Uuid } from './lease-endings-service';
import type { StepStatus } from './lease-exit-service';
import type { NoticeStatus } from './lease-notices-service';
import type { LegalPhase } from './legal-cases-service';

/**
 * Portails locataire et propriétaire, fin de bail — service (spec 053, contracts.md §10).
 * Pas de tenantId : l'agence vient du jeton. Les `downloadPath` sont relatifs à /api.
 */

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

const TENANT_BASE = '/portal/tenant/lease-ending';
const OWNER_BASE = '/portal/owner';

// ==================== Portail locataire (§10.1) ====================

export type TenantLeaseEndingNotice = {
  id: Uuid;
  kind: 'TENANT_NOTICE';
  status: NoticeStatus;
  requestedEffectiveDate: Day;
  effectiveDate: Day | null;
  isLate: boolean;
  receivedAt: Day | null;
  acknowledgment: { documentId: Uuid; downloadPath: string } | null;
};

export type TenantLeaseEndingExit = {
  status: 'OPEN' | 'COMPLETED';
  exitInspectionAt: Instant | null;
  keysReturnedAt: Instant | null;
  depositRefundDeadline: Day | null;
  endCertificate: { documentId: Uuid; downloadPath: string } | null;
};

export type TenantLeaseEnding = {
  endDate: Day | null;
  renewalMode: RenewalMode | null;
  tenantNoticeMonths: number;
  /** Dépôt au plus tard pour partir au terme. */
  latestNoticeDateForEnd: Day | null;
  notices: TenantLeaseEndingNotice[];
  exit: TenantLeaseEndingExit | null;
  /** false en lecture seule ou si un préavis est en cours. */
  canSubmitNotice: boolean;
};

export type SubmitTenantNoticePayload = {
  requestedEffectiveDate: Day;
  /** ≤ 2000 caractères. */
  reasonDetails?: string | null;
  confirm: true;
};

export async function getTenantLeaseEnding(): Promise<TenantLeaseEnding> {
  const response = await apiClient.get(TENANT_BASE);
  return response.data.data;
}

/** Multipart : champ `payload` (JSON) et `file` facultatif (5 Mo). */
export async function submitTenantNotice(
  file: File | null,
  payload: SubmitTenantNoticePayload
): Promise<TenantLeaseEndingNotice> {
  const form = new FormData();
  if (file) form.append('file', file);
  form.append('payload', JSON.stringify(payload));
  const response = await apiClient.post(`${TENANT_BASE}/notice`, form, MULTIPART);
  return response.data.data;
}

export async function downloadTenantLeaseEndingDocument(documentId: string): Promise<Blob> {
  const response = await apiClient.get(`${TENANT_BASE}/documents/${documentId}/download`, {
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT_MS
  });
  return response.data;
}

// ==================== Portail propriétaire (§10.2) ====================

export type OwnerLeaseEnding = {
  leaseId: Uuid;
  leaseNumber: string;
  propertyTitle: string;
  renterName: string;
  endDate: Day | null;
  daysRemaining: number | null;
  renewalMode: RenewalMode | null;
  situation: LeaseSituation;
  noticeDeadline: Day | null;
  instruction: {
    value: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES';
    at: Instant;
    note: string | null;
  } | null;
  /** Terme à venir, aucune instruction pour ce terme. */
  canInstruct: boolean;
};

export type OwnerConsentStatus = 'NOT_REQUIRED' | 'PENDING' | 'GRANTED' | 'REFUSED';

export type OwnerLegalCase = {
  id: Uuid;
  reference: string;
  leaseNumber: string;
  propertyTitle: string;
  phase: LegalPhase;
  currentStepLabel: string | null;
  nextDeadline: Day | null;
  costsTotal: Money;
  currentClaim: Money;
  currency: Currency;
  ownerConsentStatus: OwnerConsentStatus;
  followupSheet: { documentId: Uuid; downloadPath: string } | null;
};

export type OwnerLegalCaseDetail = OwnerLegalCase & {
  steps: Array<{
    label: string;
    phase: LegalPhase;
    status: StepStatus;
    dueDate: Day | null;
    doneAt: Instant | null;
  }>;
  hearings: Array<{ scheduledAt: Instant; result: string }>;
};

export type OwnerInstructionInput = {
  value: 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES';
  /** ≤ 1000 caractères. */
  note?: string | null;
};

export type OwnerConsentInput = {
  decision: 'GRANTED' | 'REFUSED';
  note?: string | null;
  confirm: true;
};

export async function listOwnerLeaseEndings(): Promise<OwnerLeaseEnding[]> {
  const response = await apiClient.get(`${OWNER_BASE}/lease-endings`);
  return response.data.data;
}

export async function sendOwnerInstruction(leaseId: string, input: OwnerInstructionInput): Promise<OwnerLeaseEnding> {
  const response = await apiClient.post(`${OWNER_BASE}/leases/${leaseId}/instruction`, input);
  return response.data.data;
}

export async function listOwnerLegalCases(): Promise<OwnerLegalCase[]> {
  const response = await apiClient.get(`${OWNER_BASE}/legal-cases`);
  return response.data.data;
}

export async function getOwnerLegalCase(caseId: string): Promise<OwnerLegalCaseDetail> {
  const response = await apiClient.get(`${OWNER_BASE}/legal-cases/${caseId}`);
  return response.data.data;
}

export async function grantOwnerConsent(caseId: string, input: OwnerConsentInput): Promise<OwnerLegalCase> {
  const response = await apiClient.post(`${OWNER_BASE}/legal-cases/${caseId}/consent`, input);
  return response.data.data;
}

export async function downloadOwnerLeaseEndingDocument(documentId: string): Promise<Blob> {
  const response = await apiClient.get(`${OWNER_BASE}/lease-ending/documents/${documentId}/download`, {
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT_MS
  });
  return response.data;
}
