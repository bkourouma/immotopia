import apiClient, { FILE_DOWNLOAD_TIMEOUT_MS } from '../utils/api-client';
import { filenameFromDisposition } from '../utils/save-blob';
import type { OnlineCheckoutSummary } from './payment-gateway-service';

// Enums matching Prisma schema
export enum RentalLeaseStatus {
  DRAFT = 'DRAFT',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
  ENDED = 'ENDED',
  CANCELED = 'CANCELED'
}

export enum RentalBillingFrequency {
  MONTHLY = 'MONTHLY',
  QUARTERLY = 'QUARTERLY',
  SEMIANNUAL = 'SEMIANNUAL',
  ANNUAL = 'ANNUAL'
}

export enum RentalInstallmentStatus {
  DRAFT = 'DRAFT',
  DUE = 'DUE',
  PARTIAL = 'PARTIAL',
  PAID = 'PAID',
  OVERDUE = 'OVERDUE',
  CANCELED = 'CANCELED'
}

export enum RentalPaymentMethod {
  CASH = 'CASH',
  BANK_TRANSFER = 'BANK_TRANSFER',
  CHECK = 'CHECK',
  MOBILE_MONEY = 'MOBILE_MONEY',
  DIRECT_DEBIT = 'DIRECT_DEBIT',
  CARD = 'CARD',
  OTHER = 'OTHER'
}

export enum RentalPaymentStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  CANCELED = 'CANCELED',
  REFUNDED = 'REFUNDED',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED'
}

export enum RentalPenaltyMode {
  PERCENT_OF_BALANCE = 'PERCENT_OF_BALANCE',
  PERCENT_OF_RENT = 'PERCENT_OF_RENT',
  FIXED_AMOUNT = 'FIXED_AMOUNT'
}

export enum RentalDocumentType {
  LEASE_CONTRACT = 'LEASE_CONTRACT',
  LEASE_ADDENDUM = 'LEASE_ADDENDUM',
  RENT_RECEIPT = 'RENT_RECEIPT',
  RENT_QUITTANCE = 'RENT_QUITTANCE',
  DEPOSIT_RECEIPT = 'DEPOSIT_RECEIPT',
  STATEMENT = 'STATEMENT',
  OTHER = 'OTHER'
}

export enum RentalDocumentStatus {
  DRAFT = 'DRAFT',
  FINAL = 'FINAL',
  VOID = 'VOID'
}

export enum RentalDepositMovementType {
  COLLECT = 'COLLECT',
  HOLD = 'HOLD',
  RELEASE = 'RELEASE',
  REFUND = 'REFUND',
  FORFEIT = 'FORFEIT',
  ADJUSTMENT = 'ADJUSTMENT'
}

export enum PaymentDeclarationStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  CANCELED = 'CANCELED'
}

// Frontend types matching backend
export interface RentalLease {
  id: string;
  tenant_id: string;
  property_id: string;
  primary_renter_client_id: string;
  owner_client_id?: string | null;
  crm_deal_id?: string | null;
  lease_number: string;
  status: RentalLeaseStatus;
  start_date: string;
  end_date?: string | null;
  move_in_date?: string | null;
  move_out_date?: string | null;
  billing_frequency: RentalBillingFrequency;
  due_day_of_month: number;
  currency: string;
  rent_amount: number;
  service_charge_amount: number;
  security_deposit_amount: number;
  penalty_grace_days: number;
  penalty_mode: string;
  penalty_rate: number;
  penalty_fixed_amount: number;
  penalty_cap_amount?: number | null;
  notes?: string | null;
  terms_json?: any;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  property?: {
    id: string;
    internalReference: string;
    address: string;
    title?: string;
    price?: number;
    currency?: string;
    transactionModes?: string[];
    /** Présélectionne le modèle d'état des lieux (spec 040, M1). */
    furnishingStatus?: 'FURNISHED' | 'UNFURNISHED' | 'PARTIALLY_FURNISHED' | null;
  };
  primaryRenter?: {
    id: string;
    userId: string;
    clientType: string;
    crmContactId?: string;
    displayName?: string | null;
    user?: {
      id: string;
      fullName: string;
      email: string;
    };
  };
  ownerClient?: {
    id: string;
    userId: string;
    clientType: string;
    crmContactId?: string;
    displayName?: string | null;
    user?: {
      id: string;
      fullName: string;
      email: string;
    };
  };
  coRenters?: Array<{
    id: string;
    renter_client_id: string;
    renterClient?: {
      id: string;
      userId: string;
      clientType: string;
    };
  }>;
}

export interface CreateLeaseRequest {
  leaseNumber?: string; // Optional - will be auto-generated if not provided
  propertyId: string;
  primaryRenterClientId?: string;
  primaryRenterContactId?: string;
  ownerClientId?: string;
  ownerContactId?: string;
  crmDealId?: string;
  startDate: string;
  endDate?: string;
  moveInDate?: string;
  moveOutDate?: string;
  billingFrequency: RentalBillingFrequency;
  dueDayOfMonth: number;
  currency?: string;
  rentAmount: number;
  serviceChargeAmount?: number;
  securityDepositAmount?: number;
  penaltyGraceDays?: number;
  penaltyMode?: string;
  penaltyRate?: number;
  penaltyFixedAmount?: number;
  penaltyCapAmount?: number;
  notes?: string;
  termsJson?: any;
}

export interface UpdateLeaseRequest {
  /** `null` retire la date (bail sans fin) ; absent la laisse inchangée. */
  endDate?: string | null;
  moveInDate?: string | null;
  moveOutDate?: string | null;
  rentAmount?: number;
  serviceChargeAmount?: number;
  securityDepositAmount?: number;
  billingFrequency?: RentalBillingFrequency;
  notes?: string;
}

export interface LeaseFilters {
  status?: RentalLeaseStatus;
  propertyId?: string;
  primaryRenterClientId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface LeaseListResponse {
  success: boolean;
  data: RentalLease[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface LeaseResponse {
  success: boolean;
  data: RentalLease;
  /** Modification du bail : échéances non commencées recalculées au nouveau loyer. */
  installmentsRepriced?: number;
}

// ==================== LEASES ====================

export async function listLeases(tenantId: string, filters?: LeaseFilters): Promise<LeaseListResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/leases`, {
    params: filters
  });
  return response.data;
}

export async function getLease(tenantId: string, leaseId: string): Promise<LeaseResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/leases/${leaseId}`);
  return response.data;
}

export async function createLease(tenantId: string, data: CreateLeaseRequest): Promise<LeaseResponse> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/leases`, data);
  return response.data;
}

export async function updateLease(tenantId: string, leaseId: string, data: UpdateLeaseRequest): Promise<LeaseResponse> {
  const response = await apiClient.patch(`/tenants/${tenantId}/rental/leases/${leaseId}`, data);
  return response.data;
}

export async function updateLeaseStatus(
  tenantId: string,
  leaseId: string,
  status: RentalLeaseStatus
): Promise<LeaseResponse> {
  const response = await apiClient.patch(`/tenants/${tenantId}/rental/leases/${leaseId}/status`, { status });
  return response.data;
}

export async function deleteLease(tenantId: string, leaseId: string): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.delete(`/tenants/${tenantId}/rental/leases/${leaseId}`);
  return response.data;
}

export async function addCoRenter(tenantId: string, leaseId: string, renterClientId: string): Promise<LeaseResponse> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/leases/${leaseId}/co-renters`, { renterClientId });
  return response.data;
}

export async function removeCoRenter(
  tenantId: string,
  leaseId: string,
  renterClientId: string
): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.delete(`/tenants/${tenantId}/rental/leases/${leaseId}/co-renters/${renterClientId}`);
  return response.data;
}

export async function listCoRenters(tenantId: string, leaseId: string): Promise<{ success: boolean; data: any[] }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/leases/${leaseId}/co-renters`);
  return response.data;
}

// ==================== INSTALLMENTS ====================

/** Affectation d'un paiement à une échéance, telle que l'API la renvoie dans `payments`. */
export interface AffectationEcheance {
  id: string;
  amount: number | string;
  currency?: string | null;
  created_at: string;
  payment?: {
    id: string;
    method: string;
    status: string;
    currency?: string | null;
    initiated_at?: string | null;
    succeeded_at?: string | null;
  } | null;
}

export interface RentalInstallment {
  id: string;
  tenant_id: string;
  lease_id: string;
  period_year: number;
  period_month: number;
  due_date: string;
  status: RentalInstallmentStatus;
  currency: string;
  amount_rent: number;
  amount_service: number;
  amount_other_fees: number;
  penalty_amount: number;
  amount_paid: number;
  paid_at?: string | null;
  created_at: string;
  updated_at: string;
  /** Paiements affectés à l'échéance (détail uniquement) : affectation et paiement lié. */
  payments?: AffectationEcheance[];
  /** Rattachement renvoye par la liste : bail, bien et locataire principal. */
  lease?: {
    id: string;
    lease_number: string;
    status?: RentalLeaseStatus;
    property?: { id: string; internalReference?: string | null; title?: string | null; address?: string | null } | null;
    primaryRenter?: { id: string; user?: { fullName?: string | null; email?: string | null } | null } | null;
  } | null;
}

export interface InstallmentFilters {
  leaseId?: string;
  /** Locataire principal : filtre a travers le bail, tous contrats confondus. */
  renterClientId?: string;
  status?: RentalInstallmentStatus;
  year?: number;
  month?: number;
  overdue?: boolean;
  page?: number;
  limit?: number;
}

export interface InstallmentListResponse {
  success: boolean;
  data: RentalInstallment[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listInstallments(
  tenantId: string,
  filters?: InstallmentFilters
): Promise<InstallmentListResponse> {
  // Use lease-specific endpoint if leaseId is provided
  if (filters?.leaseId) {
    const { leaseId, ...otherFilters } = filters;
    const response = await apiClient.get(`/tenants/${tenantId}/rental/leases/${leaseId}/installments`, {
      params: otherFilters
    });
    return response.data;
  }

  // Otherwise use generic endpoint
  const response = await apiClient.get(`/tenants/${tenantId}/rental/installments`, {
    params: filters
  });
  return response.data;
}

export async function getInstallment(
  tenantId: string,
  installmentId: string
): Promise<{ success: boolean; data: RentalInstallment }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/installments/${installmentId}`);
  return response.data;
}

export async function generateInstallments(
  tenantId: string,
  leaseId: string
): Promise<{ success: boolean; data: RentalInstallment[]; message: string }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/leases/${leaseId}/installments`);
  return response.data;
}

export async function recalculateInstallmentStatuses(
  tenantId: string,
  leaseId: string
): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/leases/${leaseId}/installments/recalculate`);
  return response.data;
}

export async function deleteAllInstallments(
  tenantId: string,
  leaseId: string
): Promise<{ success: boolean; message: string; data: { deletedCount: number } }> {
  const response = await apiClient.delete(`/tenants/${tenantId}/rental/leases/${leaseId}/installments`);
  return response.data;
}

// ==================== PAYMENTS ====================

export interface RentalPaymentAllocation {
  id: string;
  payment_id: string;
  installment_id: string;
  amount: number;
  currency: string;
  created_at: string;
  installment?: RentalInstallment;
}

export interface RentalPayment {
  id: string;
  tenant_id: string;
  lease_id?: string | null;
  renter_client_id?: string | null;
  invoice_id?: string | null;
  method: RentalPaymentMethod;
  status: RentalPaymentStatus;
  currency: string;
  amount: number;
  mm_operator?: string | null;
  mm_phone?: string | null;
  idempotency_key: string;
  psp_name?: string | null;
  psp_transaction_id?: string | null;
  psp_reference?: string | null;
  /** Compte de trésorerie crédité par l'encaissement (lot 10, conformité SYSCOHADA). */
  treasury_account_id?: string | null;
  initiated_at: string;
  succeeded_at?: string | null;
  failed_at?: string | null;
  canceled_at?: string | null;
  created_by_user_id?: string | null;
  created_at: string;
  updated_at: string;
  allocations?: RentalPaymentAllocation[];
  /** Amounts allocated to deposit (e.g. collect) - used for "Alloué" = allocations + depositMovements */
  depositMovements?: { id: string; amount: number; type?: RentalDepositMovementType; created_at?: string }[];
  /** Rattachement renvoye par la liste : bail, bien et locataire payeur. */
  lease?: {
    id: string;
    lease_number: string;
    property?: { id: string; title?: string | null; address?: string | null; internalReference?: string | null } | null;
    /** Locataire principal du bail : repli d'affichage quand le paiement n'a pas de locataire enregistré. */
    primaryRenter?: { id: string; user?: { fullName?: string | null; email?: string | null } | null } | null;
  } | null;
  renterClient?: { id: string; user?: { fullName?: string | null; email?: string | null } | null } | null;
  /** Paiement en ligne (Lot 7) : `null` si ce paiement n'a pas été initié depuis le portail. */
  onlineCheckout?: OnlineCheckoutSummary | null;
  /**
   * Quittance valide du paiement (liste et fiche), `null` s'il n'en a pas.
   * Absent des paiements imbriqués dans une autre réponse (échéance, par exemple).
   */
  receipt?: PaymentReceiptSummary | null;
}

/** Quittance d'un paiement, telle que l'API la résume dans la liste et la fiche des paiements. */
export interface PaymentReceiptSummary {
  id: string;
  document_number: string | null;
  issued_at: string | null;
}

export interface CreatePaymentRequest {
  leaseId?: string;
  renterClientId?: string;
  invoiceId?: string;
  method: RentalPaymentMethod;
  amount: number;
  currency?: string;
  mmOperator?: string;
  mmPhone?: string;
  pspName?: string;
  pspTransactionId?: string;
  pspReference?: string;
  idempotencyKey?: string;
  /** Date du règlement, `YYYY-MM-DD`. Absente : aujourd'hui. */
  paidAt?: string;
  /** Compte de trésorerie crédité. Absent : compte par défaut du moyen de paiement (lot 10). */
  treasuryAccountId?: string | null;
}

export interface AllocatePaymentRequest {
  installmentIds: string[];
  amounts?: Record<string, number>;
}

export interface PaymentFilters {
  leaseId?: string;
  renterClientId?: string;
  status?: RentalPaymentStatus;
  method?: RentalPaymentMethod;
  startDate?: string;
  endDate?: string;
  receivedFrom?: string;
  receivedTo?: string;
  page?: number;
  limit?: number;
}

export interface PaymentListResponse {
  success: boolean;
  data: RentalPayment[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ==================== QUITTANCE D'UN PAIEMENT ====================

/**
 * Génère la quittance d'un paiement « Réussi » lié à un bail. Idempotent : si la
 * quittance existe déjà, l'API répond 200 avec `created: false` et la renvoie.
 */
export async function generatePaymentReceipt(
  tenantId: string,
  paymentId: string
): Promise<{ success: boolean; data: RentalDocument; created: boolean }> {
  // Génération et conversion PDF côté serveur : délai long, comme `generateDocument`.
  const response = await apiClient.post(
    `/tenants/${tenantId}/rental/payments/${paymentId}/receipt`,
    {},
    { timeout: FILE_DOWNLOAD_TIMEOUT_MS }
  );
  return response.data;
}

export type PaymentReceiptBatchOutcome = 'CREATED' | 'EXISTING' | 'SKIPPED';
export type PaymentReceiptSkipReason = 'NOT_FOUND' | 'NOT_SUCCESS' | 'NO_LEASE' | 'FAILED';

/** Résultat d'un paiement de la génération groupée, dans l'ordre demandé. */
export interface PaymentReceiptBatchResult {
  paymentId: string;
  outcome: PaymentReceiptBatchOutcome;
  reason?: PaymentReceiptSkipReason;
  message?: string;
  document?: PaymentReceiptSummary;
}

/** Nombre maximal de paiements par génération groupée (et de documents par archive). */
export const PAYMENT_RECEIPTS_BATCH_MAX = 50;

export async function generatePaymentReceiptsBatch(
  tenantId: string,
  paymentIds: string[]
): Promise<{ success: boolean; data: { results: PaymentReceiptBatchResult[] } }> {
  const response = await apiClient.post(
    `/tenants/${tenantId}/rental/payments/receipts/batch`,
    { paymentIds },
    { timeout: FILE_DOWNLOAD_TIMEOUT_MS }
  );
  return response.data;
}

/** Archive ZIP des documents choisis (50 au plus). Le nom du fichier vient de `Content-Disposition`. */
export async function downloadDocumentsArchive(
  tenantId: string,
  documentIds: string[]
): Promise<{ blob: Blob; filename: string }> {
  const response = await apiClient.post<Blob>(
    `/tenants/${tenantId}/rental/documents/archive`,
    { documentIds },
    { responseType: 'blob', timeout: FILE_DOWNLOAD_TIMEOUT_MS }
  );
  return {
    blob: response.data,
    filename: filenameFromDisposition(response.headers?.['content-disposition'], 'quittances.zip')
  };
}

// ==================== PAYMENT DECLARATIONS ====================

export interface RentalPaymentDeclaration {
  id: string;
  tenant_id: string;
  lease_id: string;
  installment_id?: string | null;
  declared_by: string;
  amount: number;
  payment_date: string;
  payment_method: RentalPaymentMethod;
  mobile_operator?: string | null;
  reference?: string | null;
  proof_file_url?: string | null;
  status: PaymentDeclarationStatus;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_notes?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
  lease?: {
    id: string;
    lease_number: string;
    property?: {
      id: string;
      title?: string | null;
      address?: string | null;
      internalReference?: string | null;
    };
  };
  installment?: {
    id: string;
    period_year: number;
    period_month: number;
    due_date: string;
  };
  declarer?: {
    id: string;
    user?: {
      fullName: string | null;
      email: string;
    };
  };
  reviewer?: {
    id: string;
    fullName: string | null;
    email: string;
  };
}

export interface PaymentDeclarationFilters {
  status?: PaymentDeclarationStatus;
  leaseId?: string;
  declaredBy?: string;
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}

export interface PaymentDeclarationListResponse {
  success: boolean;
  data: RentalPaymentDeclaration[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface PaymentDeclarationResponse {
  success: boolean;
  data: RentalPaymentDeclaration;
}

export interface ApprovePaymentDeclarationRequest {
  reviewNotes?: string;
  /** Compte de trésorerie crédité par le paiement créé à l'approbation (lot 10). */
  treasuryAccountId?: string | null;
}

export interface RejectPaymentDeclarationRequest {
  reviewNotes: string;
}

export async function listPayments(tenantId: string, filters?: PaymentFilters): Promise<PaymentListResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/payments`, {
    params: filters
  });
  return response.data;
}

export async function getPayment(
  tenantId: string,
  paymentId: string
): Promise<{ success: boolean; data: RentalPayment }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/payments/${paymentId}`);
  return response.data;
}

export async function createPayment(
  tenantId: string,
  data: CreatePaymentRequest
): Promise<{ success: boolean; data: RentalPayment }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/payments`, data);
  return response.data;
}

export async function allocatePayment(
  tenantId: string,
  paymentId: string,
  data: AllocatePaymentRequest
): Promise<{ success: boolean; data: any; message: string }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/payments/${paymentId}/allocate`, data);
  return response.data;
}

export async function updatePaymentStatus(
  tenantId: string,
  paymentId: string,
  status: RentalPaymentStatus
): Promise<{ success: boolean; data: RentalPayment }> {
  const response = await apiClient.patch(`/tenants/${tenantId}/rental/payments/${paymentId}/status`, { status });
  return response.data;
}

// ==================== PENALTIES ====================

export interface RentalPenalty {
  id: string;
  tenant_id: string;
  installment_id: string;
  rule_id?: string | null;
  amount: number;
  currency: string;
  days_late: number;
  calculated_at: string;
  /** Montant calculé d'origine d'une pénalité ajustée (`amount` est alors le montant retenu). */
  calculated_amount?: number | null;
  adjusted_amount?: number | null;
  adjustment_reason?: string | null;
  /** Raison de l'ajustement uniquement (jamais le JSON interne du justificatif). */
  override_reason?: string | null;
  /** Justificatif joint : nom et date, sans chemin interne (téléchargement par la route de la pénalité). */
  justification?: { fileName: string | null; uploadedAt: string | null } | null;
  is_manual_override?: boolean;
  created_at: string;
  updated_at: string;
  /** Échéance concernée, quand la liste la joint. */
  installment?: Partial<RentalInstallment> | null;
}

export interface PenaltyFilters {
  leaseId?: string;
  installmentId?: string;
  search?: string;
  from?: string;
  to?: string;
  adjusted?: boolean | string;
  hasJustification?: boolean | string;
  minAmount?: number | string;
  maxAmount?: number | string;
  page?: number | string;
  limit?: number | string;
}

export interface PenaltyListResponse {
  success: boolean;
  data: RentalPenalty[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listPenalties(tenantId: string, filters?: PenaltyFilters): Promise<PenaltyListResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/penalties`, {
    params: filters
  });
  return response.data;
}

export async function getPenalty(
  tenantId: string,
  penaltyId: string
): Promise<{ success: boolean; data: RentalPenalty }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/penalties/${penaltyId}`);
  return response.data;
}

export async function calculatePenalties(
  tenantId: string,
  installmentId?: string
): Promise<{ success: boolean; data: RentalPenalty[]; message: string }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/penalties/calculate`, {
    installmentId
  });
  return response.data;
}

export async function updatePenalty(
  tenantId: string,
  penaltyId: string,
  adjustedAmount: number,
  adjustmentReason: string
): Promise<{ success: boolean; data: RentalPenalty }> {
  const response = await apiClient.patch(`/tenants/${tenantId}/rental/penalties/${penaltyId}`, {
    amount: adjustedAmount,
    reason: adjustmentReason
  });
  return response.data;
}

export async function deletePenalty(
  tenantId: string,
  penaltyId: string
): Promise<{ success: boolean; message: string }> {
  const response = await apiClient.delete(`/tenants/${tenantId}/rental/penalties/${penaltyId}`);
  return response.data;
}

export async function uploadPenaltyJustification(
  tenantId: string,
  penaltyId: string,
  file: File
): Promise<{ success: boolean; data: any }> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await apiClient.post(`/tenants/${tenantId}/rental/penalties/${penaltyId}/justification`, formData, {
    headers: {
      'Content-Type': 'multipart/form-data'
    }
  });
  return response.data;
}

// ==================== SECURITY DEPOSITS ====================

/** Retenues du dernier état des lieux de sortie finalisé, à imputer sur le dépôt. */
export interface ExitInspectionDeductions {
  inspectionId: string;
  inspectionDate: string;
  total: number;
  /** Un mouvement du dépôt porte déjà cet état des lieux. */
  applied: boolean;
}

export interface RentalSecurityDeposit {
  id: string;
  tenant_id: string;
  lease_id: string;
  target_amount: number;
  currency: string;
  current_balance: number;
  /** `null` : pas d'état des lieux de sortie finalisé avec retenues. */
  exit_inspection_deductions?: ExitInspectionDeductions | null;
  created_at: string;
  updated_at: string;
}

export interface ApplyInspectionDeductionsResult {
  movement: RentalDepositMovement;
  appliedAmount: number;
  /** Part des retenues que le dépôt ne couvrait pas. */
  uncoveredAmount: number;
}

export interface RentalDepositMovement {
  id: string;
  tenant_id: string;
  deposit_id: string;
  type: string;
  amount: number;
  currency: string;
  payment_id?: string | null;
  installment_id?: string | null;
  note?: string | null;
  metadata?: any;
  created_by_user_id: string;
  created_at: string;
  /** Compte de trésorerie mouvementé (lot 10, SYSCOHADA) — surtout pour un remboursement. */
  treasuryAccountId?: string | null;
}

export interface CreateDepositMovementRequest {
  type: string;
  amount: number;
  paymentId?: string;
  installmentId?: string;
  note?: string;
  metadata?: any;
  /** Compte de trésorerie mouvementé (lot 10, SYSCOHADA) — surtout pour un remboursement. */
  treasuryAccountId?: string | null;
}

export async function getDeposit(
  tenantId: string,
  leaseId: string
): Promise<{ success: boolean; data: RentalSecurityDeposit }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/leases/${leaseId}/deposit`);
  return response.data;
}

export async function createDeposit(
  tenantId: string,
  leaseId: string,
  targetAmount: number,
  currency: string
): Promise<{ success: boolean; data: RentalSecurityDeposit }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/leases/${leaseId}/deposit`, {
    targetAmount,
    currency
  });
  return response.data;
}

export async function createDepositMovement(
  tenantId: string,
  depositId: string,
  data: CreateDepositMovementRequest
): Promise<{ success: boolean; data: RentalDepositMovement }> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/deposits/${depositId}/movements`, data);
  return response.data;
}

/** Impute sur le dépôt les retenues de l'état des lieux de sortie (retenue définitive). */
export async function applyInspectionDeductions(
  tenantId: string,
  leaseId: string,
  inspectionId: string
): Promise<{ success: boolean; data: ApplyInspectionDeductionsResult }> {
  const response = await apiClient.post(
    `/tenants/${tenantId}/rental/leases/${leaseId}/deposit/apply-inspection-deductions`,
    { inspectionId }
  );
  return response.data;
}

export async function listDepositMovements(
  tenantId: string,
  depositId: string
): Promise<{ success: boolean; data: RentalDepositMovement[] }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/deposits/${depositId}/movements`);
  return response.data;
}

// ==================== DOCUMENTS ====================

export interface RentalDocument {
  id: string;
  tenant_id: string;
  type: RentalDocumentType;
  status: RentalDocumentStatus;
  lease_id?: string | null;
  installment_id?: string | null;
  payment_id?: string | null;
  document_number: string;
  title?: string | null;
  description?: string | null;
  issued_at: string;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
  /** Renvoyé par l'API : faux quand aucun fichier n'existe ou que le document est annulé. */
  downloadable?: boolean;
  download_url?: string | null;
}

export interface GenerateDocumentRequest {
  type: RentalDocumentType;
  leaseId?: string;
  installmentId?: string;
  paymentId?: string;
  title?: string;
  description?: string;
  templateId?: string;
  /** Période du relevé (AAAA-MM-JJ), requise pour le type STATEMENT. */
  startDate?: string;
  endDate?: string;
}

export interface DocumentFilters {
  type?: RentalDocumentType;
  status?: RentalDocumentStatus;
  leaseId?: string;
  installmentId?: string;
  paymentId?: string;
  page?: number;
  limit?: number;
}

export interface DocumentListResponse {
  success: boolean;
  data: RentalDocument[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listDocuments(tenantId: string, filters?: DocumentFilters): Promise<DocumentListResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/documents`, {
    params: filters
  });
  return response.data;
}

export async function getDocument(
  tenantId: string,
  documentId: string
): Promise<{ success: boolean; data: RentalDocument }> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/documents/${documentId}`);
  return response.data;
}

export async function generateDocument(
  tenantId: string,
  data: GenerateDocumentRequest
): Promise<{ success: boolean; data: RentalDocument; message: string }> {
  console.log('🔵 [rental-service] generateDocument called', {
    tenantId,
    data
  });

  // Map RentalDocumentType to DocumentType for new API
  const docTypeMap: Record<RentalDocumentType, string> = {
    // L'API choisit le modele (habitation ou commercial) d'apres le type du bien.
    LEASE_CONTRACT: 'LEASE_CONTRACT',
    LEASE_ADDENDUM: 'LEASE_ADDENDUM',
    RENT_RECEIPT: 'RENT_RECEIPT',
    // Pas de générateur : envoyés tels quels, l'API les refuse par une 400 explicite
    // (ils ne doivent plus être ramenés en silence à un reçu de loyer).
    RENT_QUITTANCE: 'RENT_QUITTANCE',
    DEPOSIT_RECEIPT: 'DEPOSIT_RECEIPT',
    STATEMENT: 'RENT_STATEMENT',
    OTHER: 'OTHER'
  };

  const docType = docTypeMap[data.type] || 'RENT_RECEIPT';

  // Determine sourceKey based on document type
  // Un reçu porte sur un paiement (à défaut, l'API prend le dernier paiement encaissé du bail).
  const sourceKey =
    (docType === 'RENT_RECEIPT' ? data.paymentId || data.leaseId : data.leaseId || data.paymentId) || '';
  if (!sourceKey) {
    console.error('❌ [rental-service] generateDocument: Missing sourceKey', { data });
    throw new Error('leaseId or paymentId is required');
  }

  // Use new document generation API
  const requestBody: any = {
    docType,
    sourceKey,
    templateId: data.templateId,
    installmentId: data.installmentId,
    title: data.title,
    description: data.description,
    ...(docType === 'RENT_STATEMENT' ? { startDate: data.startDate, endDate: data.endDate } : {})
  };

  console.log('🔵 [rental-service] generateDocument: Sending request', {
    url: `/tenants/${tenantId}/documents/generate`,
    requestBody
  });

  try {
    // Génération et conversion PDF côté serveur : délai long (BUG-2026-11-04-042).
    const response = await apiClient.post(`/tenants/${tenantId}/documents/generate`, requestBody, {
      timeout: FILE_DOWNLOAD_TIMEOUT_MS
    });

    console.log('✅ [rental-service] generateDocument: Success', {
      success: response.data.success,
      documentId: response.data.data?.id,
      documentNumber: response.data.data?.document_number
    });

    return response.data;
  } catch (error: any) {
    console.error('❌ [rental-service] generateDocument: Error', {
      error: error.message,
      response: error.response?.data,
      status: error.response?.status
    });
    throw error;
  }
}

export async function updateDocumentStatus(
  tenantId: string,
  documentId: string,
  status: RentalDocumentStatus
): Promise<{ success: boolean; data: RentalDocument }> {
  const response = await apiClient.patch(`/tenants/${tenantId}/rental/documents/${documentId}`, { status });
  return response.data;
}

export async function regenerateDocument(
  tenantId: string,
  documentId: string,
  templateId?: string
): Promise<{ success: boolean; data: RentalDocument; message: string }> {
  const response = await apiClient.post(
    `/tenants/${tenantId}/documents/${documentId}/regenerate`,
    { templateId },
    { timeout: FILE_DOWNLOAD_TIMEOUT_MS }
  );
  return response.data;
}

/**
 * Télécharge un document généré.
 *
 * Passe par `apiClient` et non par un `fetch` brut, comme le faisait l'écran.
 * La différence n'est pas cosmétique : `fetch` ignore le délai maximal, le
 * rafraîchissement de session sur 401 et les nouvelles tentatives. Une session
 * expirée pendant un téléchargement donnait donc « Failed to download document:
 * 401 Unauthorized » au lieu de se renouveler silencieusement.
 *
 * Le nom de fichier vient de l'en-tête `Content-Disposition` quand le serveur
 * le fournit. L'écran forçait l'extension `.docx` pour tous les documents, y
 * compris ceux rendus en PDF : le fichier arrivait alors avec une extension qui
 * ne correspondait pas à son contenu, et ne s'ouvrait pas.
 */
export async function downloadDocument(
  tenantId: string,
  documentId: string,
  fallbackName: string
): Promise<{ blob: Blob; filename: string }> {
  const response = await apiClient.get<Blob>(`/tenants/${tenantId}/documents/${documentId}/download`, {
    responseType: 'blob'
  });

  const disposition = String(response.headers?.['content-disposition'] ?? '');
  // `filename*=UTF-8''nom%20accentue.pdf` d'abord — c'est la forme qui porte
  // les accents —, `filename="nom.pdf"` ensuite.
  const etendu = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  const simple = disposition.match(/filename="?([^";]+)"?/i);

  let filename = fallbackName;
  if (etendu?.[1]) {
    try {
      filename = decodeURIComponent(etendu[1]);
    } catch {
      filename = etendu[1];
    }
  } else if (simple?.[1]) {
    filename = simple[1];
  }

  return { blob: response.data, filename };
}

// ==================== PAYMENT DECLARATIONS ====================

export async function listPaymentDeclarations(
  tenantId: string,
  filters?: PaymentDeclarationFilters
): Promise<PaymentDeclarationListResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/payment-declarations`, {
    params: filters
  });
  return response.data;
}

export async function getPaymentDeclaration(
  tenantId: string,
  declarationId: string
): Promise<PaymentDeclarationResponse> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/payment-declarations/${declarationId}`);
  return response.data;
}

export async function approvePaymentDeclaration(
  tenantId: string,
  declarationId: string,
  data: ApprovePaymentDeclarationRequest
): Promise<PaymentDeclarationResponse> {
  const response = await apiClient.post(
    `/tenants/${tenantId}/rental/payment-declarations/${declarationId}/approve`,
    data
  );
  return response.data;
}

export async function rejectPaymentDeclaration(
  tenantId: string,
  declarationId: string,
  data: RejectPaymentDeclarationRequest
): Promise<PaymentDeclarationResponse> {
  const response = await apiClient.post(
    `/tenants/${tenantId}/rental/payment-declarations/${declarationId}/reject`,
    data
  );
  return response.data;
}

/**
 * Preuve jointe par un locataire à une déclaration de paiement. Jamais servie
 * en statique (`/uploads/portal/payments` répond 404) : la route vérifie
 * l'agence et la permission `RENTAL_PAYMENTS_VIEW`.
 */
export async function fetchPaymentDeclarationProof(
  tenantId: string,
  declarationId: string
): Promise<{ blob: Blob; filename: string }> {
  const response = await apiClient.get<Blob>(
    `/tenants/${tenantId}/rental/payment-declarations/${encodeURIComponent(declarationId)}/proof`,
    { responseType: 'blob' }
  );
  return {
    blob: response.data,
    filename: filenameFromDisposition(response.headers?.['content-disposition'], 'preuve-de-paiement')
  };
}

/**
 * Justificatif d'une pénalité ajustée. Jamais servi en statique
 * (`/uploads/rental/penalties` répond 404) : la route vérifie l'agence et la
 * permission `RENTAL_PENALTIES_VIEW`.
 */
export async function downloadPenaltyJustification(
  tenantId: string,
  penaltyId: string,
  fallbackName: string
): Promise<{ blob: Blob; filename: string }> {
  const response = await apiClient.get<Blob>(
    `/tenants/${tenantId}/rental/penalties/${encodeURIComponent(penaltyId)}/justification`,
    { responseType: 'blob' }
  );
  return {
    blob: response.data,
    filename: filenameFromDisposition(response.headers?.['content-disposition'], fallbackName)
  };
}
