import apiClient, { FILE_DOWNLOAD_TIMEOUT_MS } from '../utils/api-client';
import type { Day, Instant, LeaseRef, Money, Paginated } from './lease-endings-service';

/** Clôture, archivage, réouverture, export du dossier — service (spec 053, contracts.md §7). */

export type ClosureBlockerCode =
  'EXIT_NOT_COMPLETED' | 'BALANCE_NOT_ZERO' | 'LEGAL_CASE_OPEN' | 'NOT_ENDED' | 'ALREADY_CLOSED';

export type ClosureBlocker = { code: ClosureBlockerCode; message: string };

export type ClosureCheck = {
  closable: boolean;
  blockers: ClosureBlocker[];
  balance: Money;
  irrecoverable: boolean;
};

export type CloseLeaseInput = {
  note?: string | null;
  /** Défaut true côté API. */
  archive?: boolean;
};

export type ReopenLeaseInput = {
  /** 10..1000 caractères. */
  reason: string;
};

export type RetentionStatus = 'expired' | 'upcoming' | 'all';

export type ListRetentionParams = {
  /** Défaut côté API : `expired`. */
  status?: RetentionStatus;
  page?: number;
  limit?: number;
};

export type RetentionRow = {
  lease: LeaseRef;
  closedAt: Instant;
  retentionUntil: Day;
  /** false si un dossier contentieux est encore OPEN (H10). */
  purgeable: boolean;
};

function leasePath(tenantId: string, leaseId: string): string {
  return `/tenants/${tenantId}/rental/leases/${leaseId}`;
}

export async function getLeaseClosureCheck(tenantId: string, leaseId: string): Promise<ClosureCheck> {
  const response = await apiClient.get(`${leasePath(tenantId, leaseId)}/closure-check`);
  return response.data.data;
}

/** La forme de la réponse de clôture, d'archivage et de réouverture n'est pas fixée par le contrat (§7). */
export async function closeLease(tenantId: string, leaseId: string, input: CloseLeaseInput = {}): Promise<unknown> {
  const response = await apiClient.post(`${leasePath(tenantId, leaseId)}/close`, input);
  return response.data.data;
}

export async function archiveLease(tenantId: string, leaseId: string): Promise<unknown> {
  const response = await apiClient.post(`${leasePath(tenantId, leaseId)}/archive`);
  return response.data.data;
}

export async function unarchiveLease(tenantId: string, leaseId: string): Promise<unknown> {
  const response = await apiClient.post(`${leasePath(tenantId, leaseId)}/unarchive`);
  return response.data.data;
}

export async function reopenLease(tenantId: string, leaseId: string, input: ReopenLeaseInput): Promise<unknown> {
  const response = await apiClient.post(`${leasePath(tenantId, leaseId)}/reopen`, input);
  return response.data.data;
}

/** Archive ZIP `dossier-bail-<leaseNumber>-<AAAAMMJJ>.zip`. */
export async function downloadLeaseDossierExport(tenantId: string, leaseId: string): Promise<Blob> {
  const response = await apiClient.get(`${leasePath(tenantId, leaseId)}/dossier-export`, {
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT_MS
  });
  return response.data;
}

export async function listRetention(
  tenantId: string,
  params: ListRetentionParams = {}
): Promise<Paginated<RetentionRow>> {
  const response = await apiClient.get(`/tenants/${tenantId}/rental/leases/retention`, { params });
  return { data: response.data.data, pagination: response.data.pagination };
}
