import apiClient from '../utils/api-client';

/**
 * Fins de bail — service (spec 053, contracts.md §0 et §1).
 *
 * Ce fichier exporte aussi les types partagés du §0, importés par les autres
 * services de la spec 053. Montants en chaîne décimale (`Money`), dates en
 * chaînes (`Day` = AAAA-MM-JJ, `Instant` = ISO 8601 UTC).
 */

// ==================== Types partagés (§0) ====================

export type Uuid = string;
export type Day = string;
export type Instant = string;
export type Money = string;
export type Currency = string;

export type UserRef = { id: Uuid; fullName: string | null };

export type LeaseRef = {
  id: Uuid;
  leaseNumber: string;
  status: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'ENDED' | 'CANCELED';
  property: {
    id: string;
    title: string;
    internalReference: string | null;
    address: string | null;
  };
  renter: { clientId: string; name: string };
};

export type Warning = {
  code: string;
  legalRef: string | null;
  params: Record<string, string | number>;
};

export type Pagination = { page: number; limit: number; total: number; totalPages: number };

export type Paginated<T> = { data: T[]; pagination: Pagination };

export type LeaseType = 'HABITATION' | 'PROFESSIONAL' | 'OTHER';
export type RenewalMode = 'TACIT' | 'EXPRESS_AGREEMENT' | 'NON_RENEWABLE';

// ==================== Types §1 ====================

export type LeaseEndingPeriod = '30d' | '60d' | '90d' | 'current_quarter' | 'next_quarter' | 'current_year' | 'custom';

export type LeaseEndingCounterKey =
  'overdue' | 'actionRequired' | 'tacitRenewalPlanned' | 'noticesInProgress' | 'exitsInProgress' | 'inLitigation';

export type LeaseEndingSort =
  | 'priority'
  | 'endDate'
  | 'daysRemaining'
  | 'deadline'
  | 'leaseNumber'
  | 'property'
  | 'renter'
  | 'owner'
  | 'leaseType'
  | 'renewalMode'
  | 'situation'
  | 'balanceDue'
  | 'manager';

export type LeaseSituation =
  | 'UPCOMING'
  | 'TACIT_RENEWAL_PLANNED'
  | 'NOTICE_IN_PROGRESS'
  | 'OVERDUE'
  | 'ENDED'
  | 'HOLDING_OVER'
  | 'EXIT_IN_PROGRESS'
  | 'IN_LITIGATION'
  | 'CLOSED'
  | 'OPEN_ENDED';

export type ExpectedActionCode =
  | 'NOTIFY_NOTICE_BEFORE'
  | 'DECIDE_RENEW_OR_NOTICE'
  | 'WILL_BE_RENEWED_ON'
  | 'AWAIT_RENEWAL_REQUEST'
  | 'ANSWER_RENEWAL_REQUEST'
  | 'ORGANIZE_EXIT'
  | 'REGULARIZE'
  | 'QUALIFY_RENEWAL'
  | 'NONE';

export type ExpectedAction = { code: ExpectedActionCode; deadline: Day | null; overdue: boolean };

export type OwnerInstructionValue = 'RENEW' | 'REPOSSESS' | 'AGENCY_DECIDES';

export type AutoRenewalBlockedReason = 'OVERLAP' | 'AUTO_RENEWAL_DISABLED' | 'PENDING_NOTICE';

export type LeaseEndingsParams = {
  period?: LeaseEndingPeriod;
  /** Obligatoires si `period = custom`. */
  from?: Day;
  to?: Day;
  counter?: LeaseEndingCounterKey;
  renewalMode?: Array<RenewalMode | 'UNSET'>;
  leaseType?: LeaseType[];
  situation?: LeaseSituation[];
  ownerClientId?: string;
  propertyId?: string;
  managerUserId?: Uuid;
  search?: string;
  sort?: LeaseEndingSort;
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
};

export type LeaseEndingRow = {
  lease: LeaseRef;
  owner: { clientId: string; name: string } | null;
  manager: UserRef | null;
  leaseType: LeaseType;
  renewalMode: RenewalMode | null;
  startDate: Day;
  endDate: Day | null;
  /** Négatif = jours de retard. */
  daysRemaining: number | null;
  noticeDeadline: Day | null;
  renewalRequestDeadline: Day | null;
  landlordResponseDeadline: Day | null;
  renewalsCount: number;
  situation: LeaseSituation;
  expectedAction: ExpectedAction;
  balanceDue: Money;
  currency: Currency;
  autoRenewalBlockedReason: AutoRenewalBlockedReason | null;
  openNoticeId: Uuid | null;
  openExitId: Uuid | null;
  openLegalCaseId: Uuid | null;
  ownerInstruction: OwnerInstructionValue | null;
};

export type LeaseEndingCounters = Record<LeaseEndingCounterKey, number>;

export type LeaseEndingPeriodRange = { from: Day; to: Day };

export type LeaseEndingsResponse = Paginated<LeaseEndingRow> & {
  counters: LeaseEndingCounters;
  period: LeaseEndingPeriodRange;
};

export type LeaseEndingCountersParams = {
  period?: LeaseEndingPeriod;
  from?: Day;
  to?: Day;
};

export type LeaseEndingCountersData = {
  counters: LeaseEndingCounters;
  period: LeaseEndingPeriodRange;
};

export type LeaseEndingTerms = {
  leaseId: Uuid;
  leaseType: LeaseType;
  durationMonths: number | null;
  openEnded: boolean;
  renewalMode: RenewalMode | null;
  renewalTermMonths: number | null;
  landlordNoticeMonths: number | null;
  tenantNoticeMonths: number | null;
  effectiveLandlordNoticeMonths: number;
  effectiveTenantNoticeMonths: number;
  terminationClause: boolean;
  operationStartDate: Day | null;
  computed: {
    daysRemaining: number | null;
    noticeDeadline: Day | null;
    renewalRequestDeadline: Day | null;
    landlordResponseDeadline: Day | null;
    renewalsCount: number;
    situation: LeaseSituation;
    expectedAction: ExpectedAction;
    keysReturnedAt: Instant | null;
    holdingOver: boolean;
  };
  ownerInstruction: {
    value: OwnerInstructionValue;
    forEndDate: Day;
    at: Instant;
    note: string | null;
  } | null;
  warnings: Warning[];
  referenceVersion: string;
};

/** Tous les champs sont facultatifs, au moins un est exigé par l'API. */
export type UpdateLeaseEndingTermsInput = {
  leaseType?: LeaseType;
  durationMonths?: number | null;
  renewalMode?: RenewalMode | null;
  renewalTermMonths?: number | null;
  landlordNoticeMonths?: number | null;
  tenantNoticeMonths?: number | null;
  terminationClause?: boolean;
  operationStartDate?: Day | null;
  ownerInstruction?: { value: OwnerInstructionValue; note?: string | null } | null;
};

export type BulkEndingTermsInput = {
  leaseIds: Uuid[];
  renewalMode: RenewalMode;
  renewalTermMonths?: number | null;
};

export type BulkEndingTermsSkipReason = 'NOT_FOUND' | 'LEASE_CLOSED' | 'NOT_ACTIVE';

export type BulkEndingTermsResult = {
  updated: number;
  skipped: Array<{ leaseId: Uuid; reason: BulkEndingTermsSkipReason }>;
};

export type LeaseEndingNoticeMonths = { landlord: number; tenant: number };

export type LeaseEndingSettings = {
  autoTacitRenewal: boolean;
  alertDaysBefore: number[];
  weeklyOverdueAlert: boolean;
  noticeDeadlineAlertDays: number;
  alertTenant: boolean;
  alertOwner: boolean;
  weeklyDigestEnabled: boolean;
  weeklyDigestWeekday: number;
  retentionYears: number;
  formalNoticeDays: number;
  depositRefundAlertDays: number;
  noticeMonths: Record<LeaseType, LeaseEndingNoticeMonths>;
};

export type LeaseEndingSettingsData = {
  settings: LeaseEndingSettings;
  isDefault: boolean;
  warnings: Warning[];
  updatedAt: Instant | null;
};

// ==================== Fonctions ====================

function csv<T extends string>(values?: T[]): string | undefined {
  return values && values.length > 0 ? values.join(',') : undefined;
}

function rentalPath(tenantId: string): string {
  return `/tenants/${tenantId}/rental`;
}

/** Liste des fins de bail : lignes, compteurs de la période et bornes réelles de la période. */
export async function getLeaseEndings(
  tenantId: string,
  params: LeaseEndingsParams = {}
): Promise<LeaseEndingsResponse> {
  const { renewalMode, leaseType, situation, ...rest } = params;
  const response = await apiClient.get(`${rentalPath(tenantId)}/lease-endings`, {
    params: {
      ...rest,
      renewalMode: csv(renewalMode),
      leaseType: csv(leaseType),
      situation: csv(situation)
    }
  });
  const { data, pagination, counters, period } = response.data;
  return { data, pagination, counters, period };
}

export async function getLeaseEndingCounters(
  tenantId: string,
  params: LeaseEndingCountersParams = {}
): Promise<LeaseEndingCountersData> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/lease-endings/counters`, { params });
  return response.data.data;
}

export async function getLeaseEndingTerms(tenantId: string, leaseId: string): Promise<LeaseEndingTerms> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/leases/${leaseId}/ending-terms`);
  return response.data.data;
}

export async function updateLeaseEndingTerms(
  tenantId: string,
  leaseId: string,
  input: UpdateLeaseEndingTermsInput
): Promise<LeaseEndingTerms> {
  const response = await apiClient.patch(`${rentalPath(tenantId)}/leases/${leaseId}/ending-terms`, input);
  return response.data.data;
}

export async function bulkUpdateLeaseEndingTerms(
  tenantId: string,
  input: BulkEndingTermsInput
): Promise<BulkEndingTermsResult> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/ending-terms/bulk`, input);
  return response.data.data;
}

export async function getLeaseEndingSettings(tenantId: string): Promise<LeaseEndingSettingsData> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/settings/lease-endings`);
  return response.data.data;
}

export async function saveLeaseEndingSettings(
  tenantId: string,
  settings: LeaseEndingSettings
): Promise<LeaseEndingSettingsData> {
  const response = await apiClient.put(`${rentalPath(tenantId)}/settings/lease-endings`, settings);
  return response.data.data;
}
