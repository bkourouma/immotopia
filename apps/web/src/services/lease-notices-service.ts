import apiClient from '../utils/api-client';
import type { DocumentRef } from './lease-attachments-service';
import type { Day, Instant, LeaseRef, Money, Paginated, UserRef, Uuid, Warning } from './lease-endings-service';

/** Congés et préavis, registre — service (spec 053, contracts.md §2). */

export type NoticeKind =
  'LANDLORD_NOTICE' | 'TENANT_NOTICE' | 'RENEWAL_REQUEST' | 'RENEWAL_RESPONSE' | 'TERMINATION_REQUEST';

export type NoticeReason =
  | 'REPOSSESSION_FOR_OCCUPATION'
  | 'TENANT_BREACH'
  | 'SERIOUS_LEGITIMATE_REASON'
  | 'SALE'
  | 'REFUSAL_WITH_EVICTION_INDEMNITY'
  | 'DEMOLITION_RECONSTRUCTION'
  | 'TENANT_DEPARTURE'
  | 'RENEWAL_ACCEPTED'
  | 'RENEWAL_ACCEPTED_NEW_TERMS'
  | 'RENEWAL_REFUSED'
  | 'UNPAID_RENT'
  | 'OTHER';

export type NoticeDelivery = 'BAILIFF' | 'HAND_DELIVERY_RECEIPT' | 'REGISTERED_LETTER' | 'ACCEPTED_EMAIL' | 'PORTAL';

export type NoticeStatus = 'DRAFT' | 'NOTIFIED' | 'CONTESTED' | 'WITHDRAWN' | 'EFFECTIVE';

export type NoticeOrigin = 'AGENCY' | 'TENANT_PORTAL' | 'OWNER_PORTAL';

export type NoticeInput = {
  kind: NoticeKind;
  reason?: NoticeReason | null;
  reasonDetails?: string | null;
  beneficiaryName?: string | null;
  beneficiaryRelationship?: string | null;
  deliveryMethod?: NoticeDelivery | null;
  sentAt?: Day | null;
  receivedAt?: Day | null;
  requestedEffectiveDate: Day;
  proposedRent?: Money | null;
  proposedTermMonths?: number | null;
  respondsToNoticeId?: Uuid | null;
};

/** Modification : tout est facultatif, `kind` est exclu. */
export type NoticeUpdateInput = Partial<Omit<NoticeInput, 'kind'>>;

export type Notice = NoticeInput & {
  id: Uuid;
  leaseId: Uuid;
  lease: LeaseRef;
  status: NoticeStatus;
  origin: NoticeOrigin;
  effectiveDate: Day | null;
  isLate: boolean;
  contestationDeadline: Day | null;
  occupyByDate: Day | null;
  warnings: Warning[];
  referenceVersion: string;
  notifiedAt: Instant | null;
  contestedAt: Instant | null;
  contestNote: string | null;
  withdrawnAt: Instant | null;
  withdrawnReason: string | null;
  effectiveAt: Instant | null;
  terminationEventId: Uuid | null;
  exitId: Uuid | null;
  documents: DocumentRef[];
  createdBy: UserRef | null;
  createdAt: Instant;
  updatedAt: Instant;
};

export type NoticeCheckResult = {
  isLate: boolean;
  effectiveDate: Day | null;
  contestationDeadline: Day | null;
  occupyByDate: Day | null;
  warnings: Warning[];
};

export type NotifyNoticeInput = {
  deliveryMethod: NoticeDelivery;
  sentAt: Day;
  receivedAt?: Day | null;
};

export type ContestNoticeInput = { contestedAt: Day; note: string };

export type WithdrawNoticeInput = { reason: string };

export type MakeNoticeEffectiveInput = {
  effectiveDate?: Day;
  /** Défaut côté API : true. */
  openExit?: boolean;
  keysReturnedAt?: Instant;
};

export type MakeNoticeEffectiveResult = {
  notice: Notice;
  terminationEventId: Uuid | null;
  renewalEventId: Uuid | null;
  exitId: Uuid | null;
};

/** Ligne du registre : un congé sans `documents`, avec leur nombre. */
export type NoticeRegisterRow = Omit<Notice, 'documents'> & { documentsCount: number };

export type NoticeRegisterSort = 'createdAt' | 'requestedEffectiveDate' | 'receivedAt';

export type NoticeRegisterParams = {
  kind?: NoticeKind[];
  status?: NoticeStatus[];
  leaseId?: Uuid;
  propertyId?: string;
  ownerClientId?: string;
  /** Sur `createdAt`, jours inclus. */
  from?: Day;
  to?: Day;
  search?: string;
  sort?: NoticeRegisterSort;
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
};

function rentalPath(tenantId: string): string {
  return `/tenants/${tenantId}/rental`;
}

function csv<T extends string>(values?: T[]): string | undefined {
  return values && values.length > 0 ? values.join(',') : undefined;
}

export async function listLeaseNotices(tenantId: string, leaseId: string): Promise<Notice[]> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/leases/${leaseId}/notices`);
  return response.data.data;
}

export async function createNotice(tenantId: string, leaseId: string, input: NoticeInput): Promise<Notice> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/${leaseId}/notices`, input);
  return response.data.data;
}

/** Contrôle préalable : ne modifie rien. */
export async function checkNotice(tenantId: string, leaseId: string, input: NoticeInput): Promise<NoticeCheckResult> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/${leaseId}/notices/check`, input);
  return response.data.data;
}

export async function getNotice(tenantId: string, noticeId: string): Promise<Notice> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/notices/${noticeId}`);
  return response.data.data;
}

export async function updateNotice(tenantId: string, noticeId: string, input: NoticeUpdateInput): Promise<Notice> {
  const response = await apiClient.patch(`${rentalPath(tenantId)}/notices/${noticeId}`, input);
  return response.data.data;
}

export async function notifyNotice(tenantId: string, noticeId: string, input: NotifyNoticeInput): Promise<Notice> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/notices/${noticeId}/notify`, input);
  return response.data.data;
}

export async function contestNotice(tenantId: string, noticeId: string, input: ContestNoticeInput): Promise<Notice> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/notices/${noticeId}/contest`, input);
  return response.data.data;
}

export async function withdrawNotice(tenantId: string, noticeId: string, input: WithdrawNoticeInput): Promise<Notice> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/notices/${noticeId}/withdraw`, input);
  return response.data.data;
}

export async function makeNoticeEffective(
  tenantId: string,
  noticeId: string,
  input: MakeNoticeEffectiveInput = {}
): Promise<MakeNoticeEffectiveResult> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/notices/${noticeId}/make-effective`, input);
  return response.data.data;
}

/** Registre des congés, paginé. */
export async function listNotices(
  tenantId: string,
  params: NoticeRegisterParams = {}
): Promise<Paginated<NoticeRegisterRow>> {
  const { kind, status, ...rest } = params;
  const response = await apiClient.get(`${rentalPath(tenantId)}/notices`, {
    params: { ...rest, kind: csv(kind), status: csv(status) }
  });
  const { data, pagination } = response.data;
  return { data, pagination };
}
