import apiClient from '../utils/api-client';
import type { DocumentRef } from './lease-attachments-service';
import type { Currency, Day, Instant, LeaseRef, Money, Paginated, UserRef, Uuid } from './lease-endings-service';

/** Dossier de sortie — service (spec 053, contracts.md §3). */

export type ExitStepCode =
  | 'ANNOUNCEMENT'
  | 'PRE_VISIT'
  | 'RELETTING'
  | 'EXIT_INSPECTION'
  | 'KEYS_HANDOVER'
  | 'FINAL_STATEMENT'
  | 'DEPOSIT_REFUND'
  | 'END_CERTIFICATE'
  | 'CLOSING';

export type StepStatus = 'TODO' | 'IN_PROGRESS' | 'DONE' | 'NOT_APPLICABLE';

export type ExitReason =
  | 'LANDLORD_NOTICE'
  | 'TENANT_NOTICE'
  | 'TERMINATION'
  | 'TERM_REACHED'
  | 'EVICTION'
  | 'ABANDONMENT'
  | 'MUTUAL_AGREEMENT';

export type ExitStatus = 'OPEN' | 'COMPLETED' | 'CANCELED';

export type FinalStatementDeduction = {
  label: string;
  amount: Money;
  source: 'INSPECTION' | 'MANUAL';
};

export type FinalStatement = {
  depositHeld: Money;
  arrears: Money;
  deductions: FinalStatementDeduction[];
  deductionsTotal: Money;
  /** > 0 : à restituer ; < 0 : dû par le locataire. */
  balance: Money;
  currency: Currency;
  computedAt: Instant;
};

export type ExitMeters = { electricity?: string; water?: string; gas?: string };

export type ExitStep = {
  id: Uuid;
  code: ExitStepCode;
  position: number;
  status: StepStatus;
  doneAt: Instant | null;
  doneBy: UserRef | null;
  note: string | null;
  data: Record<string, unknown> | null;
  documents: DocumentRef[];
};

export type LeaseExitDossier = {
  id: Uuid;
  lease: LeaseRef;
  reason: ExitReason;
  status: ExitStatus;
  noticeId: Uuid | null;
  legalCaseId: Uuid | null;
  plannedDepartureDate: Day | null;
  availableFrom: Day | null;
  keysReturnedAt: Instant | null;
  keysCount: number | null;
  meters: ExitMeters | null;
  tenantNewAddress: string | null;
  depositRefundDeadline: Day | null;
  /** Négatif = dépassé. */
  depositRefundDaysLeft: number | null;
  /** Décompte arrêté. */
  finalStatement: FinalStatement | null;
  /** Calcul courant. */
  provisionalStatement: FinalStatement;
  finalStatementLockedAt: Instant | null;
  exitInspectionId: Uuid | null;
  steps: ExitStep[];
  openedAt: Instant;
  openedBy: UserRef | null;
  completedAt: Instant | null;
  canceledAt: Instant | null;
  cancelReason: string | null;
};

/** Alias du nom employé dans contracts.md. */
export type LeaseExit = LeaseExitDossier;

/** Ligne de la liste : sans `steps[].documents` ni `provisionalStatement`. */
export type LeaseExitListRow = Omit<LeaseExitDossier, 'provisionalStatement' | 'steps'> & {
  steps: Array<Omit<ExitStep, 'documents'>>;
};

export type OpenExitInput = {
  reason: ExitReason;
  plannedDepartureDate?: Day | null;
  noticeId?: Uuid | null;
};

export type ListExitsParams = {
  status?: ExitStatus[];
  /** Étape courante. */
  step?: ExitStepCode;
  depositOverdue?: boolean;
  search?: string;
  page?: number;
  limit?: number;
};

export type UpdateExitInput = {
  plannedDepartureDate?: Day | null;
  availableFrom?: Day | null;
};

/** Étapes KEYS_HANDOVER, FINAL_STATEMENT, DEPOSIT_REFUND et CLOSING : 400, elles ont leur route. */
export type UpdateExitStepInput = {
  status: StepStatus;
  note?: string | null;
  data?: Record<string, unknown> | null;
};

export type KeysHandoverInput = {
  keysReturnedAt: Instant;
  keysCount: number;
  meters?: ExitMeters;
  tenantNewAddress?: string | null;
};

/** Issue de la remise en disponibilité du bien après la remise des clés (FAILED : à rejouer). */
export type PropertyRelisting = { status: string; reason?: string };

/** Dossier de sortie renvoyé par la remise des clés, avec l'issue de la remise en disponibilité. */
export type KeysHandoverResponse = LeaseExitDossier & { propertyRelisting?: PropertyRelisting };

export type LockFinalStatementInput = {
  /** Retenues manuelles, ajoutées à celles de l'état des lieux. */
  deductions?: Array<{ label: string; amount: Money }>;
};

export type DepositRefundInput = {
  refundAmount: Money;
  forfeitAmount: Money;
  paidAt: Day;
  method: string;
  reference?: string | null;
};

export type CompleteExitInput = { note?: string | null };

export type CancelExitInput = { reason: string };

function rentalPath(tenantId: string): string {
  return `/tenants/${tenantId}/rental`;
}

/** La sortie ouverte du bail, sinon la plus récente ; `null` si aucune. */
export async function getLeaseExit(tenantId: string, leaseId: string): Promise<LeaseExitDossier | null> {
  const response = await apiClient.get(`${rentalPath(tenantId)}/leases/${leaseId}/exit`);
  return response.data.data;
}

export async function openLeaseExit(
  tenantId: string,
  leaseId: string,
  input: OpenExitInput
): Promise<LeaseExitDossier> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/leases/${leaseId}/exit`, input);
  return response.data.data;
}

export async function listExits(tenantId: string, params: ListExitsParams = {}): Promise<Paginated<LeaseExitListRow>> {
  const { status, ...rest } = params;
  const response = await apiClient.get(`${rentalPath(tenantId)}/exits`, {
    params: { ...rest, status: status && status.length > 0 ? status.join(',') : undefined }
  });
  const { data, pagination } = response.data;
  return { data, pagination };
}

export async function updateExit(tenantId: string, exitId: string, input: UpdateExitInput): Promise<LeaseExitDossier> {
  const response = await apiClient.patch(`${rentalPath(tenantId)}/exits/${exitId}`, input);
  return response.data.data;
}

export async function updateExitStep(
  tenantId: string,
  exitId: string,
  stepCode: ExitStepCode,
  input: UpdateExitStepInput
): Promise<LeaseExitDossier> {
  const response = await apiClient.patch(
    `${rentalPath(tenantId)}/exits/${exitId}/steps/${encodeURIComponent(stepCode)}`,
    input
  );
  return response.data.data;
}

export async function recordKeysHandover(
  tenantId: string,
  exitId: string,
  input: KeysHandoverInput
): Promise<KeysHandoverResponse> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/exits/${exitId}/keys-handover`, input);
  return response.data.data;
}

/** Arrête le décompte final (étape FINAL_STATEMENT). */
export async function lockFinalStatement(
  tenantId: string,
  exitId: string,
  input: LockFinalStatementInput = {}
): Promise<LeaseExitDossier> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/exits/${exitId}/final-statement/lock`, input);
  return response.data.data;
}

export async function refundDeposit(
  tenantId: string,
  exitId: string,
  input: DepositRefundInput
): Promise<LeaseExitDossier> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/exits/${exitId}/deposit-refund`, input);
  return response.data.data;
}

export async function completeExit(
  tenantId: string,
  exitId: string,
  input: CompleteExitInput = {}
): Promise<LeaseExitDossier> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/exits/${exitId}/complete`, input);
  return response.data.data;
}

export async function cancelExit(tenantId: string, exitId: string, input: CancelExitInput): Promise<LeaseExitDossier> {
  const response = await apiClient.post(`${rentalPath(tenantId)}/exits/${exitId}/cancel`, input);
  return response.data.data;
}
