import { setTimeout as delay } from 'node:timers/promises';
import { env } from '../../config/env';
import { currentAssistantLanguage, t } from '../../i18n';
import { AppError, ForbiddenError } from '../../middleware/error-middleware';
import { logAuditEvent } from '../../services/audit-service';
import { AuditActionKey } from '../../types/audit-types';
import { logger } from '../../utils/logger';
import { analysisSources, withAnalysisProvenance, withoutSourceMarkers } from './artifact-sources';
import { withDatasetCatalog } from './tools/list-datasets';
import type {
  ChatRequest,
  CopilotErrorCode,
  CopilotSseEvent,
  CopilotArtifact,
  CopilotToolContext,
  CopilotToolDefinition,
  LlmMessage,
  LlmProvider,
  LlmTurnResult
} from './contracts';
import {
  formatContextBlock,
  formatHelpBlock,
  type ResolvedHelpContext,
  type ResolvedPageContext
} from './page-context';
import { isAbortError, LlmProviderError } from './providers';
import { redactSecrets } from './gateway/sanitize';
import { buildSystemPrompt } from './system-prompt';
import { ALL_TOOLS, findTool, toLlmToolSpecs, type ToolFeature } from './tools/registry';
import { visibleIssues } from '../zod-compat';

/**
 * Orchestrateur du chat ImmoCopilot (docs/architecture/PLAN_IMMOCOPILOT.md,
 * lot E). Boucle : le modèle répond, demande des outils, l'orchestrateur les
 * exécute et rend les résultats, jusqu'à une réponse finale.
 *
 * GARANTIE CENTRALE : aucun chemin du chat vers une écriture. Ce module
 * n'importe ni `executeRentalDocument`, ni `executeCapability`, ni `generateDocument`. Les seuls outils
 * joignables sont ceux du registre autorisé pour l'utilisateur (lecture, ou
 * proposition sans effet métier : `propose_rental_document`, `plan_write`, `propose_follow_up`) ; la génération n'existe que derrière la route
 * HTTP de confirmation, avec un jeton signé.
 *
 * Tout ce qui vient du modèle est non fiable : un nom d'outil hors registre
 * autorisé est refusé et audité, chaque entrée est validée par le schéma Zod
 * strict de l'outil, `tenantId` et `userId` viennent du contexte de la requête.
 */

/** Plafond d'appels d'outils par requête (plan, décision 4). */
export const MAX_TOOL_CALLS_PER_REQUEST = 12;

export type ChatDoneReason = Extract<CopilotSseEvent, { type: 'done' }>['reason'];

export interface RunChatInput {
  deep?: boolean;
  focusedArtifact?: CopilotArtifact;
  focusedVersion?: number;
  fileExtracts?: Array<{ name: string; excerpt: string; artifactId?: string }>;
  importedTables?: Array<Extract<CopilotArtifact, { kind: 'table' }>>;
  analysisTables?: Array<Extract<CopilotArtifact, { kind: 'table' }>>;
  artifactReferences?: Array<Pick<CopilotArtifact, 'id' | 'kind' | 'title'>>;
  provider: LlmProvider;
  tenantId: string;
  userId: string;
  permissions: ReadonlySet<string>;
  /** Outils autorisés pour cet utilisateur (`toolsForUser`), jamais plus. */
  tools: readonly CopilotToolDefinition[];
  /** Fonctionnalités d'outils que l'abonnement de l'agence n'inclut pas (mode `enforce`) : un appel les concernant reçoit un refus MODULE_NOT_INCLUDED. */
  unavailableFeatures?: ReadonlySet<ToolFeature>;
  /** Conversation déjà validée par `chatRequestSchema`. */
  messages: ChatRequest['messages'];
  /** Contexte d'écran déjà vérifié (page-context.ts), ou null. */
  pageContext: ResolvedPageContext | null;
  /** Fiche d'aide de l'écran, déjà assainie (page-context.ts) : matériel de référence non fiable, jamais une instruction. */
  helpContext?: ResolvedHelpContext | null;
  conversationId: string;
  requestId: string;
  signal: AbortSignal;
  /** Authentification rejouée par la passerelle (`call_read`) ; voir `gateway/loopback-auth.ts`. Jamais journalisée. */
  loopbackHeaders?: () => Record<string, string>;
  proposeFollowUp?: CopilotToolContext['proposeFollowUp'];
  emit: (event: CopilotSseEvent) => void;
  now?: () => Date;
}

type ToolResultBlock = Extract<LlmMessage['content'][number], { type: 'tool_result' }>;

const KNOWN_TOOL_NAMES: ReadonlySet<string> = new Set([...ALL_TOOLS.map(tool => tool.name), 'list_datasets']);
const MAX_ISSUES_REPORTED = 5;

function errorResult(
  toolUseId: string,
  error: string,
  message: string,
  extra?: Record<string, unknown>
): ToolResultBlock {
  return { type: 'tool_result', toolUseId, isError: true, content: JSON.stringify({ error, message, ...extra }) };
}

/** Refus poli, traduit, d'un outil dont le module n'est pas dans l'abonnement. */
export function moduleNotIncludedMessage(feature: ToolFeature): string {
  return feature === 'RENTAL'
    ? t("La gestion locative n'est pas comprise dans votre abonnement.")
    : t("Cette fonctionnalité n'est pas comprise dans votre abonnement.");
}

/** Messages de la conversation : rôles alternés, premier message utilisateur (exigence des fournisseurs). */
const MAX_PLAN_ISSUES = 10;
const MAX_PLAN_ISSUE_CHARS = 200;

/** Erreurs de champ de `plan_write` seulement : 10 au plus, messages tronqués, secrets masqués. */
function planWriteIssues(errors: Array<{ field: string; message: string }>): unknown[] {
  return errors.slice(0, MAX_PLAN_ISSUES).map(issue => {
    const safe = redactSecrets(issue) as { message?: unknown };
    return typeof safe.message === 'string' ? { ...safe, message: safe.message.slice(0, MAX_PLAN_ISSUE_CHARS) } : safe;
  });
}

function toLlmMessages(messages: ChatRequest['messages'], contextBlock: string): LlmMessage[] {
  const out: LlmMessage[] = [];
  const lastIndex = messages.length - 1;
  messages.forEach((message, index) => {
    if (out.length === 0 && message.role !== 'user') return;
    // Le bloc d'écran ouvre le DERNIER message utilisateur : c'est une donnée, séparée du texte par une ligne vide.
    const content = message.role === 'assistant' ? withoutSourceMarkers(message.content) : message.content;
    const text = index === lastIndex ? `${contextBlock}\n\n${content}` : content;
    const previous = out[out.length - 1];
    if (previous && previous.role === message.role) {
      previous.content.push({ type: 'text', text });
    } else {
      out.push({ role: message.role, content: [{ type: 'text', text }] });
    }
  });
  return out;
}

function toSseError(error: unknown): { code: CopilotErrorCode; message: string; retryable: boolean } {
  if (error instanceof LlmProviderError) {
    return { code: error.copilotCode, message: error.message, retryable: error.retryable };
  }
  if (error instanceof AppError) {
    return { code: 'INTERNAL', message: t(error.message), retryable: false };
  }
  // Erreur non typée : jamais son message brut (chemin, requête SQL, clé…).
  return { code: 'INTERNAL', message: t('Une erreur est survenue. Réessayez dans un instant.'), retryable: true };
}

const PROVIDER_RETRY_DELAYS_MS = [2_000, 4_000, 8_000];

async function runProviderStep(
  provider: LlmProvider,
  request: Parameters<LlmProvider['runTurn']>[0],
  emit: RunChatInput['emit'],
  signal: AbortSignal
): Promise<LlmTurnResult> {
  for (let attempt = 0; ; attempt += 1) {
    let textSent = false;
    try {
      return await provider.runTurn(
        request,
        text => {
          if (!text || signal.aborted) return;
          textSent = true;
          emit({ type: 'text_delta', text });
        },
        signal
      );
    } catch (error) {
      const backoff = PROVIDER_RETRY_DELAYS_MS[attempt];
      if (
        signal.aborted ||
        textSent ||
        backoff === undefined ||
        !(error instanceof LlmProviderError && error.automaticRetry)
      ) {
        throw error;
      }
      await delay(Math.round(backoff * (0.75 + Math.random() * 0.5)), undefined, { signal });
    }
  }
}

/**
 * Exécute un tour de chat complet et l'émet en événements. Se termine toujours
 * par un événement `done` ; ne lève pas d'erreur (elles deviennent `error`).
 */
export async function runChat(input: RunChatInput): Promise<ChatDoneReason> {
  const { provider, tenantId, userId, signal, emit } = input;
  const startedAt = Date.now();
  const maxToolCalls = input.deep ? 30 : MAX_TOOL_CALLS_PER_REQUEST;
  const maxRounds = input.deep ? 30 : env.AI_MAX_TOOL_ROUNDS;
  const maxOutputTokens =
    input.deep && provider.id === 'anthropic'
      ? Math.min(64_000, 2 * env.AI_MAX_OUTPUT_TOKENS)
      : env.AI_MAX_OUTPUT_TOKENS;

  const tools = withDatasetCatalog(input.tools);
  const system = buildSystemPrompt(currentAssistantLanguage(), tools);
  const analysisTables = new Map(
    [...(input.analysisTables ?? []), ...(input.importedTables ?? [])].map(table => [
      table.id,
      withAnalysisProvenance(table, 'agency')
    ])
  );
  const focus = input.focusedArtifact;
  const focusedSources = focus ? analysisSources(withAnalysisProvenance(focus, 'agency')) : [];
  for (const table of focusedSources) analysisTables.set(table.id, table);
  const sourceRefs = [...analysisTables.values()].map(table => ({
    id: table.id,
    version: focusedSources.includes(table) ? input.focusedVersion : undefined,
    title: table.title.slice(0, 160),
    period: table.provenance?.period,
    source: table.provenance?.source.slice(0, 160),
    columns: table.columns.map(column => column.key),
    availableRows: table.rows.length,
    truncated: table.truncated ?? false
  }));
  const screenContext = formatContextBlock(input.pageContext, input.now?.());
  const contextBlocks = [screenContext];
  // Bloc d'aide : donnée placée avec <screen_context> dans le dernier message utilisateur, jamais dans le prompt système.
  if (input.helpContext) contextBlocks.push(formatHelpBlock(input.helpContext));
  if (sourceRefs.length) {
    contextBlocks.push(
      '<analysis_sources>' + JSON.stringify(sourceRefs).replace(/</g, '\\u003c') + '</analysis_sources>'
    );
  }
  if (input.proposeFollowUp && input.artifactReferences?.length) {
    contextBlocks.push(
      '<recent_results>' + JSON.stringify(input.artifactReferences).replace(/</g, '\\u003c') + '</recent_results>'
    );
  }
  if (focus) {
    let omittedItems = false;
    const serialized = JSON.stringify(focus, (key, value: unknown) => {
      if (!['rows', 'data', 'cards', 'blocks'].includes(key) || !Array.isArray(value) || value.length <= 12)
        return value;
      omittedItems = true;
      return value.slice(0, 12);
    });
    const snapshot = JSON.stringify({
      id: focus.id,
      version: input.focusedVersion,
      kind: focus.kind,
      title: focus.title.slice(0, 160),
      preview: serialized.slice(0, 8_000),
      truncated: omittedItems || serialized.length > 8_000
    }).replace(/</g, '\\u003c');
    contextBlocks.push('<focused_result>' + snapshot + '</focused_result>');
  }
  if (input.fileExtracts?.length) {
    const excerpts = JSON.stringify(input.fileExtracts).replace(/</g, '\\u003c');
    contextBlocks.push('<file_extracts>' + excerpts + '</file_extracts>');
  }
  const messages = toLlmMessages(input.messages, contextBlocks.join('\n'));
  const toolSpecs = toLlmToolSpecs(tools);
  const ctx: CopilotToolContext = {
    tenantId,
    userId,
    permissions: input.permissions,
    requestId: input.requestId,
    conversationId: input.conversationId,
    signal,
    proposeFollowUp: input.proposeFollowUp,
    loopbackHeaders: input.loopbackHeaders,
    writePlansIssued: 0,
    analysisTables,
    // Bail de l'écran vérifié côté serveur : seule source de confiance hors résultats d'outils.
    seenLeaseIds: new Set(
      input.pageContext && 'entityType' in input.pageContext && input.pageContext.entityType === 'LEASE'
        ? [input.pageContext.entityId]
        : []
    )
  };

  let rounds = 0;
  let toolCalls = 0;
  let outcome: ChatDoneReason = 'end_turn';
  let errorCode: CopilotErrorCode | undefined;

  const fail = (code: CopilotErrorCode, message: string, retryable: boolean): void => {
    errorCode = code;
    emit({ type: 'error', code, message, retryable });
  };

  emit({ type: 'meta', conversationId: input.conversationId, requestId: input.requestId });
  for (const artifact of input.importedTables ?? []) emit({ type: 'artifact', artifact });

  try {
    for (;;) {
      if (signal.aborted) {
        outcome = 'aborted';
        break;
      }

      const turn = await runProviderStep(
        provider,
        {
          system,
          messages,
          tools: toolSpecs,
          maxOutputTokens,
          ...(input.deep ? { deep: true } : {})
        },
        emit,
        signal
      );

      // Le contenu assistant est rejoué tel quel (blocs opaques compris).
      messages.push({ role: 'assistant', content: turn.assistantContent });

      // Refus et coupure AVANT toute exécution d'outil : un appel d'outil
      // tronqué (max_tokens) ou issu d'un refus n'est jamais exécuté.
      if (turn.stopReason === 'refusal') {
        outcome = 'refusal';
        fail('PROVIDER_REFUSAL', t("L'assistant ne peut pas répondre à cette demande."), false);
        break;
      }
      if (turn.stopReason === 'max_tokens') {
        outcome = 'error';
        fail('INTERNAL', t('La réponse a été interrompue car elle est trop longue. Précisez votre demande.'), true);
        break;
      }
      if (turn.stopReason !== 'tool_use' || turn.toolCalls.length === 0) {
        outcome = 'end_turn';
        break;
      }

      if (rounds >= maxRounds || toolCalls + turn.toolCalls.length > maxToolCalls) {
        outcome = 'max_rounds';
        fail('MAX_ROUNDS', t("La demande a nécessité trop d'étapes. Reformulez-la plus simplement."), false);
        break;
      }
      rounds += 1;

      const results: ToolResultBlock[] = [];
      for (const call of turn.toolCalls) {
        toolCalls += 1;
        results.push(await runToolCall(call, input, ctx, tools));
        if (signal.aborted) break;
      }
      if (signal.aborted) {
        outcome = 'aborted';
        break;
      }
      // Tous les tool_result dans UN SEUL message utilisateur.
      messages.push({ role: 'user', content: results });
    }
  } catch (error) {
    if (signal.aborted || isAbortError(error)) {
      outcome = 'aborted';
    } else {
      outcome = 'error';
      const sse = toSseError(error);
      if (!(error instanceof AppError)) {
        logger.error('ImmoCopilot : erreur inattendue pendant le chat', {
          tenantId,
          requestId: input.requestId,
          error
        });
      }
      fail(sse.code, sse.message, sse.retryable);
    }
  }

  // Journal du tour : jamais le texte des messages ni des réponses.
  logAuditEvent({
    actorUserId: userId,
    tenantId,
    actionKey: AuditActionKey.AI_CHAT_TURN,
    entityType: 'AI_CONVERSATION',
    // Identifiant généré par le serveur pour cette requête : le conversationId du client
    // n'est qu'un écho pour l'interface et ne sert jamais de clé d'audit.
    entityId: input.requestId,
    payload: {
      requestId: input.requestId,
      provider: provider.id,
      outcome,
      ...(errorCode ? { errorCode } : {}),
      rounds,
      toolCalls,
      messageCount: input.messages.length,
      durationMs: Date.now() - startedAt
    }
  });

  emit({ type: 'done', reason: outcome });
  return outcome;
}

/** Exécute un appel d'outil demandé par le modèle ; renvoie toujours un `tool_result`. */
async function runToolCall(
  call: LlmTurnResult['toolCalls'][number],
  input: RunChatInput,
  ctx: CopilotToolContext,
  tools: readonly CopilotToolDefinition[]
): Promise<ToolResultBlock> {
  const { tenantId, userId, emit } = input;
  const tool = findTool(tools, call.name);
  const known = KNOWN_TOOL_NAMES.has(call.name);

  const audit = (actionKey: AuditActionKey, payload: Record<string, unknown>): void =>
    logAuditEvent({
      actorUserId: userId,
      tenantId,
      actionKey,
      entityType: 'AI_TOOL',
      entityId: input.requestId,
      payload: { tool: String(call.name).slice(0, 64), ...payload }
    });

  // Hors du registre autorisé : refusé, jamais exécuté, audité.
  if (!tool) {
    if (known) emit({ type: 'tool_status', tool: call.name as CopilotToolDefinition['name'], status: 'forbidden' });
    const definition = known ? ALL_TOOLS.find(candidate => candidate.name === call.name) : undefined;
    if (definition && input.unavailableFeatures?.has(definition.feature)) {
      // Module non souscrit (modèle qui hallucine un outil, réponse forgée) : refus poli, jamais exécuté.
      audit(AuditActionKey.AI_TOOL_DENIED, { reason: 'MODULE_NOT_INCLUDED', feature: definition.feature });
      return errorResult(call.id, 'MODULE_NOT_INCLUDED', moduleNotIncludedMessage(definition.feature));
    }
    audit(AuditActionKey.AI_TOOL_DENIED, { reason: known ? 'NOT_PERMITTED' : 'UNKNOWN_TOOL' });
    return errorResult(call.id, 'TOOL_FORBIDDEN', "Cet outil n'est pas disponible.");
  }

  const startedAt = Date.now();
  emit({ type: 'tool_status', tool: tool.name, status: 'started' });

  const parsed = tool.inputSchema.safeParse(call.input);
  if (!parsed.success) {
    emit({ type: 'tool_status', tool: tool.name, status: 'failed' });
    audit(AuditActionKey.AI_TOOL_CALLED, { status: 'invalid_input', durationMs: Date.now() - startedAt });
    const issues = visibleIssues(parsed.error.issues)
      .slice(0, MAX_ISSUES_REPORTED)
      .map(issue => ({
        path: issue.path.join('.'),
        message: issue.message.slice(0, 200)
      }));
    return errorResult(call.id, 'INVALID_INPUT', "Les paramètres de l'outil sont invalides.", { issues });
  }

  try {
    const result = await tool.execute(parsed.data, ctx);
    if (result.uiEvent?.type === 'artifact') {
      const artifact = withAnalysisProvenance(result.uiEvent.artifact, 'agency');
      for (const table of analysisSources(artifact)) ctx.analysisTables?.set(table.id, table);
      emit({ ...result.uiEvent, artifact });
    } else if (result.uiEvent) emit(result.uiEvent);
    emit({ type: 'tool_status', tool: tool.name, status: 'succeeded' });
    audit(AuditActionKey.AI_TOOL_CALLED, { status: 'ok', durationMs: Date.now() - startedAt });
    return { type: 'tool_result', toolUseId: call.id, content: JSON.stringify(result.modelResult) };
  } catch (error) {
    if (ctx.signal.aborted || isAbortError(error)) throw error;
    const denied = error instanceof ForbiddenError;
    emit({ type: 'tool_status', tool: tool.name, status: denied ? 'forbidden' : 'failed' });
    audit(denied ? AuditActionKey.AI_TOOL_DENIED : AuditActionKey.AI_TOOL_CALLED, {
      status: 'error',
      ...(denied ? { reason: 'PERMISSION' } : {}),
      durationMs: Date.now() - startedAt
    });
    if (error instanceof AppError) {
      // Message d'une erreur typée : rédigé pour l'utilisateur (« Bail introuvable. »), sans détail interne.
      return errorResult(
        call.id,
        error.code ?? 'ERROR',
        error.message,
        tool.name === 'plan_write' && error.errors ? { issues: planWriteIssues(error.errors) } : undefined
      );
    }
    logger.error('ImmoCopilot : échec inattendu d’un outil', { tenantId, tool: tool.name, error });
    return errorResult(call.id, 'INTERNAL', "L'outil a rencontré une erreur.");
  }
}
