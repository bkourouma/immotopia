import apiClient from '../utils/api-client';

/** Qualité de l'assistant (super-admin) : des compteurs seulement, jamais de texte de conversation. */

export const QUALITY_CATEGORIES = [
  'answered',
  'partial',
  'clarification_asked',
  'tool_failed',
  'max_rounds',
  'refused',
  'error',
  'aborted',
  'unclassified'
] as const;

export type QualityCategory = (typeof QUALITY_CATEGORIES)[number];
export type QualityCategories = Record<QualityCategory, number>;

export interface QualityTurns {
  turns: number;
  categories: QualityCategories;
}

export interface QualityDay extends QualityTurns {
  date: string;
}

export interface QualityAgency extends QualityTurns {
  tenantId: string;
  agency: string | null;
  helpful: number;
  unhelpful: number;
}

export interface QualityTool {
  /** `null` : outil non identifié. */
  tool: string | null;
  calls: number;
  failed: number;
  denied: number;
}

export interface AssistantQualityReport {
  from: string;
  to: string;
  truncated: boolean;
  totals: QualityTurns;
  daily: QualityDay[];
  agencies: QualityAgency[];
  tools: QualityTool[];
  /** Nombres avant coupe des listes `agencies` et `tools`. */
  agenciesTotal: number;
  toolsTotal: number;
  feedback: { helpful: number; unhelpful: number };
}

export interface QualityPeriod {
  from?: string;
  to?: string;
}

export async function getAssistantQuality(period: QualityPeriod, signal: AbortSignal): Promise<AssistantQualityReport> {
  const response = await apiClient.get('/platform/ai-settings/quality', { params: { ...period }, signal });
  return (response.data as { data: AssistantQualityReport }).data;
}
