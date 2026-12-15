import apiClient from '../utils/api-client';
import type { DocumentRef, DocumentType053 } from './lease-attachments-service';
import type { StepStatus } from './lease-exit-service';
import type { Currency, Day, Instant, LeaseRef, Money, Paginated, UserRef, Uuid } from './lease-endings-service';

/** Contentieux, intervenants, échéancier, indemnité d'occupation — service (spec 053, contracts.md §4). */

export type LegalCaseReason = 'UNPAID_RENT' | 'HOLDING_OVER' | 'OTHER_BREACH' | 'ABANDONMENT';
export type LegalCaseTrack = 'HABITATION' | 'PROFESSIONAL' | 'ABANDONMENT';
export type LegalCaseStatus = 'OPEN' | 'CLOSED';
export type LegalPhase = 'AMICABLE' | 'PRELIMINARY' | 'JUDICIAL' | 'ENFORCEMENT' | 'CLOSING';
export type LegalOutcome =
  | 'SETTLED'
  | 'PLAN_HONORED'
  | 'VOLUNTARY_DEPARTURE'
  | 'EVICTION_EXECUTED'
  | 'CLAIM_REJECTED'
  | 'ABANDONED'
  | 'IRRECOVERABLE';
export type OwnerConsentStatus = 'NOT_REQUIRED' | 'PENDING' | 'GRANTED' | 'REFUSED';
export type HearingResult = 'PENDING' | 'POSTPONED' | 'DECIDED' | 'STRUCK_OFF';
export type LegalCostNature = 'BAILIFF_FEES' | 'LAWYER_FEES' | 'COURT_FEES' | 'STORAGE_FEES' | 'OTHER';
export type LegalPartnerKind = 'BAILIFF' | 'LAWYER' | 'OTHER';
export type ExitAction = 'OPEN_EXIT' | 'COMPLETE_EXIT' | 'NONE';

export type ClaimBreakdown = {
  rent: Money;
  charges: Money;
  penalties: Money;
  occupancyIndemnities: Money;
  costs: Money;
  total: Money;
};

export type LegalPartner = {
  id: Uuid;
  kind: LegalPartnerKind;
  name: string;
  contactName: string | null;
  jurisdiction: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  openCasesCount: number;
};

export type LegalCaseSummary = {
  id: Uuid;
  reference: string;
  lease: LeaseRef;
  reason: LegalCaseReason;
  track: LegalCaseTrack;
  status: LegalCaseStatus;
  phase: LegalPhase;
  currentStepCode: string | null;
  /** Libellé français du référentiel, traduit par l'API. */
  currentStepLabel: string | null;
  nextDeadline: Day | null;
  outcome: LegalOutcome | null;
  claimAtOpening: Money;
  currentClaim: Money;
  costsTotal: Money;
  currency: Currency;
  ownerConsentStatus: OwnerConsentStatus;
  bailiff: Pick<LegalPartner, 'id' | 'name'> | null;
  lawyer: Pick<LegalPartner, 'id' | 'name'> | null;
  openedAt: Instant;
  closedAt: Instant | null;
};

export type PaymentPlanStatus = 'ACTIVE' | 'COMPLETED' | 'BROKEN' | 'CANCELED';
export type PaymentPlanLineStatus = 'PENDING' | 'PAID' | 'PARTIAL' | 'LATE';

export type PaymentPlanLine = {
  sequence: number;
  dueDate: Day;
  amount: Money;
  paidAmount: Money;
  status: PaymentPlanLineStatus;
};

export type PaymentPlan = {
  id: Uuid;
  leaseId: Uuid;
  legalCaseId: Uuid | null;
  status: PaymentPlanStatus;
  totalAmount: Money;
  currency: Currency;
  startDate: Day;
  graceDays: number;
  signedAt: Day | null;
  brokenAt: Instant | null;
  notes: string | null;
  paidTotal: Money;
  remaining: Money;
  lines: PaymentPlanLine[];
};

export type LegalCaseStep = {
  id: Uuid;
  code: string;
  label: string;
  phase: LegalPhase;
  position: number;
  optional: boolean;
  status: StepStatus;
  dueDate: Day | null;
  doneAt: Instant | null;
  doneBy: UserRef | null;
  note: string | null;
  data: Record<string, unknown> | null;
  legalRef: string | null;
  suggestedDocTypes: DocumentType053[];
  documents: DocumentRef[];
};

export type LegalCaseHearing = {
  id: Uuid;
  scheduledAt: Instant;
  court: string | null;
  chamber: string | null;
  purpose: string | null;
  result: HearingResult;
  resultNote: string | null;
  postponedFromId: Uuid | null;
};

export type LegalCaseCost = {
  id: Uuid;
  nature: LegalCostNature;
  label: string;
  amount: Money;
  currency: Currency;
  incurredOn: Day;
  advancedBy: 'AGENCY' | 'OWNER';
  recoverableFromTenant: boolean;
  recoveredAmount: Money;
  receiptDocumentId: Uuid | null;
};

export type LegalCaseDetail = LegalCaseSummary & {
  procedureVersion: string;
  claimBreakdownAtOpening: ClaimBreakdown;
  currentClaimBreakdown: ClaimBreakdown;
  sourceInstallmentId: Uuid | null;
  ownerConsent: {
    status: OwnerConsentStatus;
    at: Instant | null;
    via: 'AGENCY' | 'OWNER_PORTAL' | null;
    documentId: Uuid | null;
    note: string | null;
  };
  provision: {
    requestedAmount: Money | null;
    requestedAt: Day | null;
    receivedAmount: Money | null;
    receivedAt: Day | null;
  };
  court: string | null;
  docketNumber: string | null;
  steps: LegalCaseStep[];
  hearings: LegalCaseHearing[];
  costs: LegalCaseCost[];
  costsTotals: { engaged: Money; recoverable: Money; recovered: Money };
  paymentPlans: PaymentPlan[];
  exitId: Uuid | null;
  /** L'écran affiche le rappel : pas de voie de fait. */
  noViolenceNotice: true;
  closingNote: string | null;
};

// ---------- Paramètres et corps ----------

export type LegalCasesSort = 'nextDeadline' | 'openedAt' | 'currentClaim' | 'reference';

export type ListLegalCasesParams = {
  /** Défaut côté API : OPEN. */
  status?: LegalCaseStatus[];
  phase?: LegalPhase[];
  reason?: LegalCaseReason[];
  leaseId?: Uuid;
  propertyId?: string;
  ownerClientId?: string;
  partnerId?: Uuid;
  search?: string;
  sort?: LegalCasesSort;
  order?: 'asc' | 'desc';
  page?: number;
  limit?: number;
};

export type LegalCasesTotals = { openCases: number; claimInLitigation: Money };

export type LegalCasesResponse = Paginated<LegalCaseSummary> & { totals: LegalCasesTotals };

export type OpenLegalCaseInput = {
  reason: LegalCaseReason;
  track?: LegalCaseTrack;
  sourceInstallmentId?: Uuid | null;
  bailiffPartnerId?: Uuid | null;
  lawyerPartnerId?: Uuid | null;
  note?: string | null;
};

export type UpdateLegalCaseInput = {
  bailiffPartnerId?: Uuid | null;
  lawyerPartnerId?: Uuid | null;
  court?: string | null;
  docketNumber?: string | null;
  provisionRequestedAmount?: Money | null;
  provisionRequestedAt?: Day | null;
  provisionReceivedAmount?: Money | null;
  provisionReceivedAt?: Day | null;
};

export type UpdateLegalCaseStepInput = {
  status: StepStatus;
  note?: string | null;
  data?: Record<string, unknown> | null;
  doneAt?: Instant;
};

export type OwnerConsentInput = {
  status: 'GRANTED' | 'REFUSED';
  at: Day;
  /** Pièce déposée du dossier, catégorie OWNER_CONSENT. */
  documentId?: Uuid | null;
  note?: string | null;
};

export type CreateHearingInput = {
  scheduledAt: Instant;
  court?: string | null;
  chamber?: string | null;
  purpose?: string | null;
};

export type UpdateHearingInput = {
  result?: HearingResult;
  resultNote?: string | null;
  scheduledAt?: Instant;
  /** Passe l'audience POSTPONED et crée la suivante. */
  postponeTo?: Instant;
};

export type LegalCostInput = {
  nature: LegalCostNature;
  label: string;
  amount: Money;
  incurredOn: Day;
  advancedBy: 'AGENCY' | 'OWNER';
  recoverableFromTenant?: boolean;
  recoveredAmount?: Money;
  receiptDocumentId?: Uuid | null;
};

export type CloseLegalCaseInput = {
  outcome: LegalOutcome;
  closingNote?: string | null;
  exitAction: ExitAction;
};

export type CloseLegalCaseResult = { legalCase: LegalCaseDetail; exitId: Uuid | null };

export type LegalJournalEntry = {
  id: Uuid;
  occurredAt: Instant;
  kind: string;
  label: string;
  data: Record<string, unknown> | null;
  user: UserRef | null;
};

export type LegalJournalParams = { page?: number; limit?: number };

export type LegalProcedureDeadline = {
  from: string;
  days?: number;
  months?: number;
  kind: 'min' | 'max' | 'exact';
};

export type LegalProcedureStepReference = {
  code: string;
  label: string;
  phase: LegalPhase;
  optional: boolean;
  /** Étape qui exige l'accord du propriétaire (H7). */
  requiresOwnerConsent?: boolean;
  legalRef: string | null;
  deadline: LegalProcedureDeadline | null;
  suggestedDocTypes: DocumentType053[];
};

export type LegalProcedureReference = {
  version: string;
  textDate: Day;
  tracks: Record<LegalCaseTrack, LegalProcedureStepReference[]>;
};

export type CreatePaymentPlanInput = {
  legalCaseId?: Uuid | null;
  startDate: Day;
  graceDays?: number;
  notes?: string | null;
  /** 1..60 lignes, dates croissantes. */
  lines: Array<{ dueDate: Day; amount: Money }>;
};

export type UpdatePaymentPlanInput = {
  status?: 'CANCELED';
  signedAt?: Day | null;
  notes?: string | null;
};

export type LegalPartnersParams = {
  kind?: LegalPartnerKind;
  /** Défaut côté API : true. */
  active?: boolean | 'all';
  search?: string;
  page?: number;
  limit?: number;
};

export type LegalPartnerInput = {
  kind: LegalPartnerKind;
  name: string;
  contactName?: string | null;
  jurisdiction?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  isActive?: boolean;
};

export type OccupancyIndemnityInput = { amount?: Money; from?: Day };

export type OccupancyIndemnityResult = {
  enabledAt: Instant | null;
  amount: Money | null;
  stoppedAt: Day | null;
  generatedInstallmentIds: Uuid[];
  /** Périodes non facturées automatiquement (seulement s'il y en a). */
  unbilledPeriods?: Array<{ periodFrom: Day; periodTo: Day; amount: Money }>;
};

// ---------- Fonctions ----------

function rentalPath(tenantId: string): string {
  return `/tenants/${tenantId}/rental`;
}

function casePath(tenantId: string, caseId: string): string {
  return `${rentalPath(tenantId)}/legal-cases/${caseId}`;
}

function csv<T extends string>(values?: T[]): string | undefined {
  return values && values.length > 0 ? values.join(',') : undefined;
}

export async function listLegalCases(tenantId: string, params: ListLegalCasesParams = {}): Promise<LegalCasesResponse> {
  const { status, phase, reason, ...rest } = params;
  const response = await apiClient.get(`${rentalPath(tenantId)}/legal-cases`, {
    params: { ...rest, status: csv(status), phase: csv(phase), reason: csv(reason) }
  });
  const { data, pagination, totals } = response.data;
  return { data, pagination, totals };
}

export async function openLegalCase(
  tenantId: string,
  leaseId: string,
  input: OpenLegalCaseInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/${leaseId}/legal-cases`, input);
  return response.data.data;
}

export async function getLegalCase(tenantId: string, caseId: string): Promise<LegalCaseDetail> {
  const response = await apiClient.get(casePath(tenantId, caseId));
  return response.data.data;
}

export async function updateLegalCase(
  tenantId: string,
  caseId: string,
  input: UpdateLegalCaseInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.patch(casePath(tenantId, caseId), input);
  return response.data.data;
}

export async function updateLegalCaseStep(
  tenantId: string,
  caseId: string,
  stepCode: string,
  input: UpdateLegalCaseStepInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.patch(`${casePath(tenantId, caseId)}/steps/${encodeURIComponent(stepCode)}`, input);
  return response.data.data;
}

export async function recordOwnerConsent(
  tenantId: string,
  caseId: string,
  input: OwnerConsentInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.post(`${casePath(tenantId, caseId)}/owner-consent`, input);
  return response.data.data;
}

export async function createHearing(
  tenantId: string,
  caseId: string,
  input: CreateHearingInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.post(`${casePath(tenantId, caseId)}/hearings`, input);
  return response.data.data;
}

export async function updateHearing(
  tenantId: string,
  caseId: string,
  hearingId: string,
  input: UpdateHearingInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.patch(`${casePath(tenantId, caseId)}/hearings/${hearingId}`, input);
  return response.data.data;
}

export async function createLegalCost(
  tenantId: string,
  caseId: string,
  input: LegalCostInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.post(`${casePath(tenantId, caseId)}/costs`, input);
  return response.data.data;
}

export async function updateLegalCost(
  tenantId: string,
  caseId: string,
  costId: string,
  input: LegalCostInput
): Promise<LegalCaseDetail> {
  const response = await apiClient.patch(`${casePath(tenantId, caseId)}/costs/${costId}`, input);
  return response.data.data;
}

/** Répond 204 : relire le dossier ensuite. */
export async function deleteLegalCost(tenantId: string, caseId: string, costId: string): Promise<void> {
  await apiClient.delete(`${casePath(tenantId, caseId)}/costs/${costId}`);
}

export async function closeLegalCase(
  tenantId: string,
  caseId: string,
  input: CloseLegalCaseInput
): Promise<CloseLegalCaseResult> {
  const response = await apiClient.post(`${casePath(tenantId, caseId)}/close`, input);
  return response.data.data;
}

export async function getLegalCaseJournal(
  tenantId: string,
  caseId: string,
  params: LegalJournalParams = {}
): Promise<Paginated<LegalJournalEntry>> {
  const response = await apiClient.get(`${casePath(tenantId, caseId)}/journal`, { params });
  const { data, pagination } = response.data;
  return { data, pagination };
}

export async function getLegalProcedureReference(tenantId: string, version?: string): Promise<LegalProcedureReference> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/legal-procedure-reference`, {
    params: { version }
  });
  return response.data.data;
}

// ---------- Échéancier amiable ----------

export async function createPaymentPlan(
  tenantId: string,
  leaseId: string,
  input: CreatePaymentPlanInput
): Promise<PaymentPlan> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/${leaseId}/payment-plans`, input);
  return response.data.data;
}

export async function listPaymentPlans(tenantId: string, leaseId: string): Promise<PaymentPlan[]> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/leases/${leaseId}/payment-plans`);
  return response.data.data;
}

export async function updatePaymentPlan(
  tenantId: string,
  planId: string,
  input: UpdatePaymentPlanInput
): Promise<PaymentPlan> {
  const response = await apiClient.patch(`${rentalPath(tenantId)}/payment-plans/${planId}`, input);
  return response.data.data;
}

// ---------- Intervenants ----------

export async function listLegalPartners(
  tenantId: string,
  params: LegalPartnersParams = {}
): Promise<Paginated<LegalPartner>> {
  const { active, ...rest } = params;
  const response = await apiClient.get(`${rentalPath(tenantId)}/legal-partners`, {
    params: { ...rest, active: active === undefined ? undefined : String(active) }
  });
  const { data, pagination } = response.data;
  return { data, pagination };
}

export async function createLegalPartner(tenantId: string, input: LegalPartnerInput): Promise<LegalPartner> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/legal-partners`, input);
  return response.data.data;
}

export async function updateLegalPartner(
  tenantId: string,
  partnerId: string,
  input: LegalPartnerInput
): Promise<LegalPartner> {
  const response = await apiClient.patch(`${rentalPath(tenantId)}/legal-partners/${partnerId}`, input);
  return response.data.data;
}

// ---------- Indemnité d'occupation ----------

export async function enableOccupancyIndemnity(
  tenantId: string,
  leaseId: string,
  input: OccupancyIndemnityInput = {}
): Promise<OccupancyIndemnityResult> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/${leaseId}/occupancy-indemnity`, input);
  return response.data.data;
}

/** Arrête la génération sans supprimer les échéances émises. */
export async function stopOccupancyIndemnity(tenantId: string, leaseId: string): Promise<OccupancyIndemnityResult> {
  const response = await apiClient.delete(`${rentalPath(tenantId)}/leases/${leaseId}/occupancy-indemnity`);
  return response.data.data;
}
