import apiClient from '../utils/api-client';
import { filenameFromDisposition } from '../utils/save-blob';
import type {
  DocumentCatalog,
  DocumentFormat,
  DownloadedDocument,
  EntityOption,
  EntitySearchParams,
  EntitySelection,
  EntityKind,
  GenerateRequest,
  GenerateResult,
  GeneratedDocumentRow,
  GeneratedDocumentStatus,
  HistoryPage,
  HistoryParams,
  PrefillResult
} from '../types/document-generator';

/**
 * Générateur de documents — client de `/api/tenants/:tenantId/document-generator/...`
 * (contrat : `.orchestration/2026-12-15-generateur-documents/CONTRAT.md`).
 *
 * Réseau uniquement via `apiClient`. Les réponses sont lues avec tolérance :
 * l'enveloppe `{ success, data }` des autres routes est retirée si elle est
 * présente, sinon le corps est pris tel quel (le contrat décrit le contenu,
 * pas l'enveloppe).
 */

const base = (tenantId: string) => `/tenants/${tenantId}/document-generator`;

type Envelope<T> = T | { success?: boolean; data: T };

/** Retire l'enveloppe `{ success, data }` quand elle existe. */
export function unwrap<T>(body: Envelope<T>): T {
  if (body && typeof body === 'object' && 'data' in body && !Array.isArray(body)) {
    const inner = (body as { data: T }).data;
    if (inner !== undefined) return inner;
  }
  return body as T;
}

/** Paramètres d'URL sans valeur vide. */
function definedParams<T extends object>(params: T): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    out[key] = value as string | number;
  }
  return out;
}

// ---------------------------------------------------------------- catalogue

export async function getCatalog(tenantId: string): Promise<DocumentCatalog> {
  const response = await apiClient.get<Envelope<DocumentCatalog>>(`${base(tenantId)}/catalog`);
  const catalog = unwrap(response.data);
  return {
    categories: catalog?.categories ?? [],
    types: catalog?.types ?? []
  };
}

// ---------------------------------------------------------------- entités

export async function searchEntities(
  tenantId: string,
  entity: EntityKind,
  params: EntitySearchParams = {},
  options: { signal?: AbortSignal } = {}
): Promise<EntityOption[]> {
  const response = await apiClient.get<Envelope<{ items: EntityOption[] }>>(
    `${base(tenantId)}/entities/${encodeURIComponent(entity)}`,
    { params: definedParams(params), signal: options.signal }
  );
  return unwrap(response.data)?.items ?? [];
}

// ---------------------------------------------------------------- prefill / generate

export async function prefill(tenantId: string, typeKey: string, entities: EntitySelection): Promise<PrefillResult> {
  const response = await apiClient.post<Envelope<PrefillResult>>(`${base(tenantId)}/prefill`, { typeKey, entities });
  const result = unwrap(response.data);
  return {
    values: result?.values ?? {},
    summary: result?.summary ?? [],
    ...(typeof result?.currency === 'string' && result.currency ? { currency: result.currency } : {})
  };
}

export async function generateDocument(tenantId: string, request: GenerateRequest): Promise<GenerateResult> {
  const body: GenerateRequest = { ...request };
  if (!body.title?.trim()) delete body.title;
  const response = await apiClient.post<Envelope<GenerateResult>>(`${base(tenantId)}/generate`, body);
  return unwrap(response.data);
}

// ---------------------------------------------------------------- historique

/** Forme brute tolérée pour une ligne d'historique (le contrat n'en fixe pas tous les champs). */
interface RawHistoryItem {
  id: string;
  number?: string | null;
  typeKey: string;
  categoryKey?: string | null;
  title?: string | null;
  format?: string | null;
  status?: string | null;
  propertyId?: string | null;
  propertyLabel?: string | null;
  canVoid?: boolean | null;
  property?: { title?: string | null; name?: string | null } | null;
  createdAt: string;
  createdByName?: string | null;
  createdBy?: {
    id?: string;
    fullName?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    name?: string | null;
  } | null;
}

export function normalizeHistoryItem(raw: RawHistoryItem): GeneratedDocumentRow {
  // L'API renvoie `createdBy: { id, fullName }` ; prénom/nom séparés et `name` restent tolérés.
  const authorFromParts = [raw.createdBy?.firstName, raw.createdBy?.lastName].filter(Boolean).join(' ').trim();
  return {
    id: raw.id,
    number: raw.number ?? '',
    typeKey: raw.typeKey,
    categoryKey: raw.categoryKey ?? null,
    title: raw.title ?? '',
    format: (raw.format === 'docx' ? 'docx' : 'pdf') as DocumentFormat,
    status: (raw.status === 'VOID' ? 'VOID' : 'FINAL') as GeneratedDocumentStatus,
    propertyId: raw.propertyId ?? null,
    propertyLabel:
      [raw.propertyLabel, raw.property?.title, raw.property?.name].find(
        (label): label is string => typeof label === 'string' && label.trim() !== ''
      ) ?? null,
    // Prudence : « Annuler » n'est proposé que sur confirmation explicite du serveur.
    canVoid: raw.canVoid === true,
    createdAt: raw.createdAt,
    createdByName:
      raw.createdByName ?? (raw.createdBy?.fullName?.trim() || authorFromParts || raw.createdBy?.name || null)
  };
}

interface RawHistoryPage {
  items?: RawHistoryItem[];
  data?: RawHistoryItem[];
  documents?: RawHistoryItem[];
  total?: number;
  page?: number;
  pageSize?: number;
  pagination?: { total?: number; page?: number; pageSize?: number; limit?: number };
}

export async function listHistory(tenantId: string, params: HistoryParams = {}): Promise<HistoryPage> {
  const response = await apiClient.get<Envelope<RawHistoryPage> | RawHistoryItem[]>(`${base(tenantId)}/history`, {
    params: definedParams(params)
  });
  const body = response.data as unknown;
  const raw: RawHistoryPage = Array.isArray(body)
    ? { items: body as RawHistoryItem[] }
    : (() => {
        const first = body as RawHistoryPage & { data?: RawHistoryPage | RawHistoryItem[] };
        // `{ success, data: { items, total } }` ou `{ success, data: [..], pagination }`.
        if (first && !Array.isArray(first.data) && first.data && typeof first.data === 'object') {
          return first.data as RawHistoryPage;
        }
        return first;
      })();
  const list = raw.items ?? raw.documents ?? raw.data ?? [];
  const pagination = raw.pagination;
  return {
    items: list.map(normalizeHistoryItem),
    total: raw.total ?? pagination?.total ?? list.length,
    page: raw.page ?? pagination?.page ?? params.page ?? 1,
    pageSize: raw.pageSize ?? pagination?.pageSize ?? pagination?.limit ?? params.pageSize ?? list.length
  };
}

/** Fichier privé lu en blob (jamais un lien direct vers le stockage). */
export async function downloadGeneratedDocument(
  tenantId: string,
  id: string,
  fallbackName = 'document'
): Promise<DownloadedDocument> {
  const response = await apiClient.get<Blob>(`${base(tenantId)}/history/${encodeURIComponent(id)}/download`, {
    responseType: 'blob'
  });
  const headers = (response.headers ?? {}) as Record<string, unknown>;
  return {
    blob: response.data,
    filename: filenameFromDisposition(headers['content-disposition'], fallbackName)
  };
}

/** Annulation : le document passe au statut VOID, sans suppression physique. */
export async function voidGeneratedDocument(tenantId: string, id: string): Promise<void> {
  await apiClient.delete(`${base(tenantId)}/history/${encodeURIComponent(id)}`);
}
