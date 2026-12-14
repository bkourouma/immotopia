import apiClient, { FILE_DOWNLOAD_TIMEOUT_MS } from '../utils/api-client';
import type { Currency, Day, Instant, Money, Uuid } from './lease-endings-service';
import type { LegalPhase } from './legal-cases-service';

/** Calendrier, indicateurs, remise en location anticipée — service (spec 053, contracts.md §8). */

export type LeaseEndingCalendarEventType =
  | 'TERM'
  | 'NOTICE_DEADLINE'
  | 'RENEWAL_REQUEST_DEADLINE'
  | 'HEARING'
  | 'LEGAL_DEADLINE'
  | 'DEPOSIT_REFUND_DEADLINE'
  | 'EXIT_INSPECTION';

export type LeaseEndingCalendarParams = {
  /** Obligatoire. */
  from: Day;
  /** Obligatoire, écart ≤ 366 jours. */
  to: Day;
  types?: LeaseEndingCalendarEventType[];
};

export type LeaseEndingCalendarEvent = {
  id: string;
  type: LeaseEndingCalendarEventType;
  date: Day;
  at: Instant | null;
  title: string;
  leaseId: Uuid;
  legalCaseId: Uuid | null;
  link: string;
};

export type LeaseEndingIndicators = {
  rentAtRisk90d: Money;
  renewalRate12m: number | null;
  plannedVacancyDays90d: number;
  avgDepositRefundDays: number | null;
  /** Vide sans RENTAL_LITIGATION_VIEW. */
  casesByPhase: Partial<Record<LegalPhase, number>>;
  /** `null` sans RENTAL_LITIGATION_VIEW. */
  claimInLitigation: Money | null;
  /** `null` sans RENTAL_LITIGATION_VIEW. */
  avgCaseDurationDays: number | null;
  /** `null` sans RENTAL_LITIGATION_VIEW. */
  avgCaseCost: Money | null;
  currency: Currency;
};

export type EarlyRelistingAvailability = 'AVAILABLE' | 'UNAVAILABLE' | 'SOON_AVAILABLE';

export type EarlyRelistingResult = {
  leaseId: Uuid;
  propertyId: string;
  availableFrom: Day | null;
  availability: EarlyRelistingAvailability;
};

function calendarParams(params: LeaseEndingCalendarParams): Record<string, string | undefined> {
  return {
    from: params.from,
    to: params.to,
    types: params.types && params.types.length > 0 ? params.types.join(',') : undefined
  };
}

function endingsPath(tenantId: string): string {
  return `/tenants/${tenantId}/rental/lease-endings`;
}

export async function getLeaseEndingCalendar(
  tenantId: string,
  params: LeaseEndingCalendarParams
): Promise<LeaseEndingCalendarEvent[]> {
  const response = await apiClient.get(`${endingsPath(tenantId)}/calendar`, { params: calendarParams(params) });
  return response.data.data;
}

/** Fichier `fins-de-bail.ics` (`text/calendar`). */
export async function downloadLeaseEndingsIcs(tenantId: string, params: LeaseEndingCalendarParams): Promise<Blob> {
  const response = await apiClient.get(`${endingsPath(tenantId)}/calendar.ics`, {
    params: calendarParams(params),
    responseType: 'blob',
    timeout: FILE_DOWNLOAD_TIMEOUT_MS
  });
  return response.data;
}

export async function getLeaseEndingIndicators(tenantId: string): Promise<LeaseEndingIndicators> {
  const response = await apiClient.get(`${endingsPath(tenantId)}/indicators`);
  return response.data.data;
}

export async function setEarlyRelisting(
  tenantId: string,
  leaseId: string,
  input: { availableFrom: Day }
): Promise<EarlyRelistingResult> {
  const response = await apiClient.post(`/tenants/${tenantId}/rental/leases/${leaseId}/early-relisting`, input);
  return response.data.data;
}

export async function removeEarlyRelisting(tenantId: string, leaseId: string): Promise<EarlyRelistingResult> {
  const response = await apiClient.delete(`/tenants/${tenantId}/rental/leases/${leaseId}/early-relisting`);
  return response.data.data;
}
