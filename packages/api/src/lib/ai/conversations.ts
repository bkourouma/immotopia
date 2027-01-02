import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { t } from '../../i18n';
import { ConflictError, NotFoundError } from '../../middleware/error-middleware';
import { prisma } from '../../utils/database';
import type { ScopePerimeter } from './access-scope';
import { analysisSources, withoutSourceMarkers } from './artifact-sources';
import { buildTurnHistory } from './conversation-history';
import { fallbackConversationTitle } from './conversation-title';
import { COPILOT_MAX_MESSAGES, type ChatRequest, type CopilotSseEvent } from './contracts';

export type AssistantOwner = { tenantId: string; ownerId: string };

const summary = {
  id: true,
  title: true,
  pinned: true,
  archived: true,
  updatedAt: true
} as const;

export const conversationParams = z.object({ id: z.string().guid() });
export const historyQuery = z.object({
  archived: z.enum(['true', 'false']).default('false'),
  q: z.string().trim().max(200).default(''),
  cursor: z.string().guid().optional()
});
export const conversationPatch = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional()
  })
  .strict()
  .refine(value => Object.keys(value).length > 0);

type ResultEvent = Extract<CopilotSseEvent, { type: 'artifact' }>;
type PersistedResult = Extract<CopilotSseEvent, { type: 'artifact' | 'prepared_alert' }>;
type AnalysisTable = Extract<ResultEvent['artifact'], { kind: 'table' }>;
type ArtifactRef = Pick<ResultEvent['artifact'], 'id' | 'kind' | 'title'>;
type SavedFile = { name: string; excerpt: string; artifactId?: string | null };
const fileReference = { name: true, position: true } as const;

export async function getConversationAttachment(
  owner: AssistantOwner,
  conversationId: string,
  turnId: string,
  position: number,
  scopeKey: string
) {
  const file = await prisma.assistantAttachment.findFirst({
    where: { ...owner, turnId, position, turn: { ...owner, conversationId, conversation: { scopeKey } } },
    select: { name: true, bytes: true }
  });
  if (!file) throw new NotFoundError();
  return file;
}

function storedAnalysisTables(results: (Prisma.JsonValue | null)[]): AnalysisTable[] {
  const tables = new Map<string, AnalysisTable>();
  for (const result of results) {
    if (!Array.isArray(result)) continue;
    for (const event of result as unknown as ResultEvent[]) {
      if (event.type !== 'artifact') continue;
      for (const table of analysisSources(event.artifact)) {
        if (!tables.has(table.id)) tables.set(table.id, table);
        if (tables.size === 12) return [...tables.values()];
      }
    }
  }
  return [...tables.values()];
}

function recentArtifactReferences(results: (Prisma.JsonValue | null)[]): ArtifactRef[] {
  const references = new Map<string, ArtifactRef>();
  for (const result of results) {
    if (!Array.isArray(result)) continue;
    for (const event of result as unknown as ResultEvent[]) {
      if (event.type !== 'artifact' || references.has(event.artifact.id)) continue;
      const { id, kind, title } = event.artifact;
      references.set(id, { id, kind, title: title.slice(0, 160) });
      if (references.size === 12) return [...references.values()];
    }
  }
  return [...references.values()];
}

// Les outils de présentation ajoutés ici transforment uniquement des jeux déjà accessibles.
// Leur disponibilité ne change donc pas le périmètre des fils enregistrés.
// Les analyses du parc et des baux suivent les mêmes gardes de lecture que la recherche.
// L’analyse de maintenance applique MAINTENANCE_ADMIN et le module CORE existants.
const PRESENTATION_TOOLS = new Set([
  'show_indicators',
  'pivot_analysis',
  'compose_report',
  'property_portfolio',
  'lease_portfolio',
  'maintenance_overview',
  'propose_follow_up'
]);
const readScopeTools = (toolNames: readonly string[]) => toolNames.filter(name => !PRESENTATION_TOOLS.has(name));

/**
 * Empreinte des droits et des outils, au format des fils antérieurs à la clé
 * de périmètre. Elle sert à les reprendre et à détecter un changement de droits.
 */
export function assistantScope(permissions: Set<string>, toolNames: string[]): string {
  return createHash('sha256')
    .update(JSON.stringify([[...permissions].sort(), readScopeTools(toolNames).sort()]))
    .digest('hex');
}

const SCOPE_PREFIX = 's2:';

/**
 * Éléments du périmètre : chaque droit, outil de lecture et module lu, plus
 * « tous les biens » quand l'agence n'est pas limitée aux siens. Chacun est
 * condensé sur 8 caractères : la clé reste courte, et « ancien périmètre inclus
 * dans l'actuel » se vérifie. Les vues lisibles découlent de ces éléments, leurs
 * noms n'y entrent pas : en ajouter ou en renommer ne change pas la clé.
 */
function scopeElements(permissions: Set<string>, perimeter: ScopePerimeter): string {
  const elements = [
    ...[...permissions].map(name => `permission:${name}`),
    ...readScopeTools(perimeter.readTools).map(name => `tool:${name}`),
    ...perimeter.modules.map(name => `module:${name}`),
    ...(perimeter.ownAssetsOnly ? [] : ['all-assets'])
  ];
  return elements
    .map(element => createHash('sha256').update(element).digest('base64url').slice(0, 8))
    .sort()
    .join(',');
}

export async function resolveSavedAssistantScope(
  owner: AssistantOwner,
  permissions: Set<string>,
  toolNames: string[]
): Promise<string> {
  // Import différé : access-scope charge le registre des outils.
  const { resolveScopePerimeter } = await import('./access-scope');
  const perimeter = await resolveScopePerimeter(owner.tenantId, permissions, toolNames);
  const elements = scopeElements(permissions, perimeter);
  const scopeKey = SCOPE_PREFIX + elements;
  const beforeForecast = toolNames.filter(name => name !== 'rental_forecast');
  const beforeDataLayer = beforeForecast.filter(name => name !== 'describe_data' && name !== 'query_data');
  const beforeEntitySearch = beforeDataLayer.filter(
    name =>
      ![
        'search_syndicates',
        'search_syndicate_lots',
        'search_sale_mandates',
        'search_construction_sites',
        'list_contacts',
        'list_owners',
        'list_renters',
        'list_co_owners',
        'list_users',
        'list_suppliers',
        'list_general_meetings'
      ].includes(name)
  );
  const beforeSaleCommitments = beforeEntitySearch.filter(name => name !== 'sale_commitments');
  const beforeSql = beforeSaleCommitments.filter(
    name => name !== 'rental_receipts_sql' && name !== 'rental_installments_sql'
  );
  const beforeLogAndReservations = beforeSql.filter(
    name => name !== 'maintenance_log' && name !== 'reserved_sale_properties'
  );
  const beforePatrimonyAnalysis = beforeLogAndReservations.filter(
    name => !['patrimony_net_worth', 'patrimony_history', 'owner_balances'].includes(name)
  );
  const beforeMonthlyReview = beforePatrimonyAnalysis.filter(
    name => name !== 'rental_due_comparison' && name !== 'rental_monthly_review'
  );
  const beforeOwnershipAnalysis = beforeMonthlyReview.filter(
    name => name !== 'owner_statements' && name !== 'owner_payouts'
  );
  const beforeCommercialAnalysis = beforeOwnershipAnalysis.filter(
    name => !['crm_pipeline', 'sale_mandates', 'construction_budget'].includes(name)
  );
  const beforeRentalAlerts = beforeCommercialAnalysis.filter(
    name => !['prepare_lease_expiry_alert', 'prepare_declaration_alert', 'prepare_rent_arrears_alert'].includes(name)
  );
  const beforeSiteAlert = beforeRentalAlerts.filter(name => name !== 'prepare_budget_alert');
  const beforeBudget = beforeSiteAlert.filter(name => name !== 'syndicate_budget');
  const previousTools = beforeBudget.filter(name => name !== 'syndicate_charges');
  const originalTools = previousTools.filter(name => name !== 'syndicate_maintenance');
  // Migrate earlier threads without moving them to the top of the history.
  // A thread is resumed only when its perimeter is included in the current one:
  // the perimeter widened, or stayed the same. Losing access never migrates it.
  // Once resumed it carries the wider key, so a later reduction hides it.
  const earlierTools = [
    beforeForecast,
    beforeDataLayer,
    beforeEntitySearch,
    beforeSaleCommitments,
    beforeSql,
    beforeLogAndReservations,
    beforePatrimonyAnalysis,
    beforeMonthlyReview,
    beforeOwnershipAnalysis,
    beforeCommercialAnalysis,
    beforeRentalAlerts,
    beforeSiteAlert,
    beforeBudget,
    previousTools,
    originalTools
  ];
  // Threads written before perimeter keys carry no subscription restriction:
  // never resume them for an agency limited to its own assets.
  const earlierScopes = perimeter.ownAssetsOnly
    ? []
    : [...new Set([toolNames, ...earlierTools].map(tools => assistantScope(permissions, tools)))];
  await prisma.$executeRaw`
    UPDATE assistant_conversations
    SET scope_key = ${scopeKey}
    WHERE tenant_id = ${owner.tenantId} AND owner_id = ${owner.ownerId}
      AND scope_key <> ${scopeKey}
      AND (
        CASE
          WHEN scope_key LIKE ${SCOPE_PREFIX + '%'}
          THEN string_to_array(substr(scope_key, ${SCOPE_PREFIX.length + 1}::int), ',') <@ string_to_array(${elements}, ',')
          ELSE FALSE
        END
        OR scope_key IN (${Prisma.join(earlierScopes.length ? earlierScopes : [''])})
      )
  `;
  return scopeKey;
}

export async function assertConversation(owner: AssistantOwner, id: string, scopeKey: string) {
  const where = { ...owner, id, scopeKey };
  const conversation = await prisma.assistantConversation.findFirst({ where, select: summary });
  if (!conversation) throw new NotFoundError();
  return conversation;
}

export async function listConversations(owner: AssistantOwner, scopeKey: string, query: z.infer<typeof historyQuery>) {
  const where: Prisma.AssistantConversationWhereInput = { ...owner, scopeKey, archived: query.archived === 'true' };
  if (query.q) {
    // Escape PostgreSQL LIKE wildcards so the query searches for the typed text.
    const contains = query.q.replace(/[\\%_]/g, character => '\\' + character);
    const match = { contains, mode: 'insensitive' as const };
    where.OR = [{ title: match }, { turns: { some: { ...owner, OR: [{ question: match }, { response: match }] } } }];
  }
  if (
    query.cursor &&
    !(await prisma.assistantConversation.findFirst({
      where: { AND: [where, { id: query.cursor }] },
      select: { id: true }
    }))
  )
    throw new NotFoundError();
  const items = await prisma.assistantConversation.findMany({
    where,
    select: summary,
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }, { id: 'desc' }],
    take: 51,
    ...(query.cursor ? { cursor: { id: query.cursor }, skip: 1 } : {})
  });
  return { items: items.slice(0, 50), nextCursor: items.length > 50 ? items[49].id : undefined };
}

/**
 * Volume des résultats renvoyés à l’écran par `getConversation`, en octets JSON.
 * Du tour le plus récent au plus ancien, un résultat reste complet tant qu’il
 * tient dans ce budget (le plus récent le reste toujours). Au-delà, ses grands
 * tableaux sont réduits à leurs premières lignes et marqués `truncated` : la
 * réponse vaut au plus le budget, plus ces aperçus. La base n’est pas modifiée :
 * les routes d’artefact (versions, export, recalcul, partage) relisent tout.
 */
export const CONVERSATION_RESULTS_BUDGET = 5_000_000;
const PREVIEW_ROWS = 20;
// Borne les résultats complets présents en mémoire en même temps.
const RESULT_BATCH = 10;

function previewTable(table: AnalysisTable): AnalysisTable {
  if (!Array.isArray(table.rows) || table.rows.length <= PREVIEW_ROWS) return table;
  return { ...table, rows: table.rows.slice(0, PREVIEW_ROWS), truncated: true };
}

function previewResult(result: Prisma.JsonValue): Prisma.JsonValue {
  if (!Array.isArray(result)) return result;
  return (result as unknown as PersistedResult[]).map(event => {
    if (event.type !== 'artifact') return event;
    const { artifact } = event;
    if (artifact.kind === 'table') return { ...event, artifact: previewTable(artifact) };
    if (artifact.kind !== 'document') return event;
    const blocks = artifact.blocks.map(block =>
      block.kind === 'table' ? { ...block, table: previewTable(block.table) } : block
    );
    return { ...event, artifact: { ...artifact, blocks } };
  }) as unknown as Prisma.JsonValue;
}

/** `turnIds` va du plus récent au plus ancien. Chaque lot est allégé avant de lire le suivant. */
async function readDisplayResults(owner: AssistantOwner, conversationId: string, scopeKey: string, turnIds: string[]) {
  const results = new Map<string, Prisma.JsonValue | null>();
  let remaining = CONVERSATION_RESULTS_BUDGET;
  let newest = true;
  for (let start = 0; start < turnIds.length; start += RESULT_BATCH) {
    const ids = turnIds.slice(start, start + RESULT_BATCH);
    const rows = await prisma.assistantTurn.findMany({
      where: { ...owner, conversationId, conversation: { scopeKey }, id: { in: ids } },
      select: { id: true, result: true }
    });
    const batch = new Map(rows.map(row => [row.id, row.result]));
    for (const id of ids) {
      const result = batch.get(id) ?? null;
      if (result === null) continue;
      const size = Buffer.byteLength(JSON.stringify(result));
      const whole = newest || size <= remaining;
      newest = false;
      if (whole) remaining -= size;
      results.set(id, whole ? result : previewResult(result));
    }
  }
  return results;
}

export async function getConversation(owner: AssistantOwner, id: string, scopeKey: string) {
  const conversation = await assertConversation(owner, id, scopeKey);
  const turns = await prisma.assistantTurn.findMany({
    where: { ...owner, conversationId: id, conversation: { scopeKey } },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: 100,
    select: {
      id: true,
      question: true,
      files: true,
      response: true,
      responseRevision: true,
      feedback: {
        where: owner,
        orderBy: { revision: 'desc' },
        take: 1,
        select: { revision: true, helpful: true, comment: true }
      },
      outcome: true,
      followUps: {
        where: owner,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, kind: true, status: true, display: true }
      },
      attachments: { where: owner, select: fileReference, orderBy: { position: 'asc' } }
    }
  });
  const results = await readDisplayResults(
    owner,
    id,
    scopeKey,
    turns.map(turn => turn.id)
  );
  return {
    ...conversation,
    turns: turns.reverse().map(({ feedback, ...turn }) => ({
      ...turn,
      result: results.get(turn.id) ?? null,
      feedback: feedback[0]?.revision === turn.responseRevision ? feedback[0] : null
    }))
  };
}

export async function getConversationArtifactTurns(owner: AssistantOwner, id: string, scopeKey: string) {
  await assertConversation(owner, id, scopeKey);
  const turns = await prisma.assistantTurn.findMany({
    where: { ...owner, conversationId: id, conversation: { scopeKey } },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: 100,
    select: { id: true, startedAt: true, result: true }
  });
  return turns.reverse().map(({ result, ...turn }) => ({
    ...turn,
    artifacts: Array.isArray(result)
      ? (result as unknown as ResultEvent[]).filter(event => event.type === 'artifact').map(event => event.artifact)
      : []
  }));
}

export async function saveResponseFeedback(
  owner: AssistantOwner,
  conversationId: string,
  turnId: string,
  scopeKey: string,
  input: { revision: number; helpful: boolean; comment: string }
) {
  await prisma.$transaction(async tx => {
    const where = { ...owner, id: turnId, conversationId, conversation: { scopeKey }, outcome: 'end_turn' };
    const turn = await tx.assistantTurn.findFirst({ where, select: { id: true } });
    if (!turn) throw new NotFoundError();
    const locked = await tx.assistantTurn.updateMany({
      where: { ...where, responseRevision: input.revision },
      data: { responseRevision: input.revision }
    });
    if (!locked.count) throw new ConflictError(t('La réponse a déjà été modifiée.'));
    const current = await tx.assistantTurn.findFirstOrThrow({ where, select: { response: true } });
    const key = { ...owner, turnId, revision: input.revision };
    const data = {
      helpful: input.helpful,
      comment: input.comment,
      excerpt: withoutSourceMarkers(current.response).slice(0, 300)
    };
    await tx.assistantResponseFeedback.upsert({
      where: { tenantId: owner.tenantId, tenantId_ownerId_turnId_revision: key },
      create: { ...key, ...data },
      update: data
    });
  });
}

export async function getStoredArtifact(owner: AssistantOwner, conversationId: string, id: string, scopeKey: string) {
  const turn = await prisma.assistantTurn.findFirst({
    where: {
      ...owner,
      conversationId,
      conversation: { scopeKey },
      result: { array_contains: [{ type: 'artifact', artifact: { id } }] }
    },
    select: { result: true }
  });
  const events = turn?.result;
  if (Array.isArray(events)) {
    const match = (events as unknown as ResultEvent[]).find(
      event => event.type === 'artifact' && event.artifact.id === id
    );
    if (match) return match.artifact;
  }
  const saved = await prisma.assistantSavedAnalysis.findFirst({
    where: { ...owner, conversationId, artifactId: id, conversation: { scopeKey } },
    select: { original: true }
  });
  if (saved) return saved.original as unknown as ResultEvent['artifact'];
  throw new NotFoundError();
}

export async function updateConversation(
  owner: AssistantOwner,
  id: string,
  scopeKey: string,
  data: z.infer<typeof conversationPatch>
) {
  const result = await prisma.assistantConversation.updateMany({
    where: { ...owner, id, scopeKey },
    data: { ...data, ...(data.title !== undefined && { titlePending: false }) }
  });
  if (result.count === 0) throw new NotFoundError();
}

export async function finalizeConversationTitle(owner: AssistantOwner, id: string, scopeKey: string, title: string) {
  const result = await prisma.assistantConversation.updateMany({
    where: { ...owner, id, scopeKey, titlePending: true, archived: false },
    data: { title, titlePending: false }
  });
  return result.count === 1;
}

export async function readPendingConversationTitle(owner: AssistantOwner, id: string, scopeKey: string) {
  return prisma.assistantConversation.findFirst({
    where: { ...owner, id, scopeKey, archived: false, titlePending: true },
    select: { title: true }
  });
}

export async function deleteConversation(owner: AssistantOwner, id: string) {
  // The owner can remove obsolete threads even after their permissions shrink.
  const result = await prisma.assistantConversation.deleteMany({ where: { ...owner, id } });
  if (result.count === 0) throw new NotFoundError();
}

const TURN_ORDER = [{ startedAt: 'desc' }, { id: 'desc' }] satisfies Prisma.AssistantTurnOrderByWithRelationInput[];

async function* previousSuccessfulTurns(
  db: Pick<typeof prisma, 'assistantTurn'>,
  owner: AssistantOwner,
  conversationId: string,
  scopeKey: string,
  before?: { startedAt: Date; id: string }
) {
  // Charge seulement les textes, par lots. Les résultats JSON et les fichiers
  // sont lus séparément avec leurs propres plafonds.
  const batchSize = 16;
  for (;;) {
    const rows = await db.assistantTurn.findMany({
      where: {
        ...owner,
        conversationId,
        conversation: { scopeKey, archived: false },
        outcome: 'end_turn',
        OR: before
          ? [{ startedAt: { lt: before.startedAt } }, { startedAt: before.startedAt, id: { lt: before.id } }]
          : undefined
      },
      orderBy: TURN_ORDER,
      take: batchSize,
      select: { id: true, startedAt: true, question: true, response: true }
    });
    yield* rows;
    if (rows.length < batchSize) return;
    before = rows.at(-1)!;
  }
}

export async function beginAssistantTurn(
  owner: AssistantOwner,
  scopeKey: string,
  input: {
    conversationId?: string;
    turnId: string;
    question: string;
    focus?: ChatRequest['focus'];
    files?: Array<SavedFile & { bytes: Buffer }>;
  }
): Promise<{
  conversationId: string;
  messages: ChatRequest['messages'];
  analysisTables: AnalysisTable[];
  artifactReferences: ArtifactRef[];
  priorExtracts: SavedFile[];
}> {
  return prisma.$transaction(
    async tx => {
      let conversationId = input.conversationId;
      if (conversationId) {
        // Hold the parent row lock until the new turn is reserved. This serializes callers for a single thread.
        const result = await tx.assistantConversation.updateMany({
          where: { ...owner, id: conversationId, archived: false, scopeKey },
          data: { updatedAt: new Date() }
        });
        if (result.count === 0) throw new NotFoundError();
      } else {
        const conversation = await tx.assistantConversation.create({
          data: { ...owner, scopeKey, title: fallbackConversationTitle(input.question), titlePending: true },
          select: { id: true }
        });
        conversationId = conversation.id;
      }

      const recent = await tx.assistantTurn.findMany({
        where: { ...owner, conversationId },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: Math.floor((COPILOT_MAX_MESSAGES - 1) / 2),
        select: { id: true, outcome: true, startedAt: true }
      });
      const latest = recent[0];
      if (latest && latest.outcome === null && Date.now() - latest.startedAt.getTime() < 310_000) {
        throw new ConflictError(t('Une réponse est déjà en cours dans cette conversation.'));
      }

      const inserted = await tx.assistantTurn.createMany({
        data: {
          ...owner,
          conversationId,
          id: input.turnId,
          question: input.question,
          focus: input.focus,
          files: input.files?.map(file => file.name)
        },
        skipDuplicates: true
      });
      if (inserted.count === 0) throw new ConflictError(t('Ce message a déjà été envoyé.'));

      if (input.files?.length) {
        await tx.assistantAttachment.createMany({
          data: input.files.map((file, position) => ({ ...owner, ...file, position, turnId: input.turnId }))
        });
      }
      const priorExtracts = recent.length
        ? await tx.assistantAttachment.findMany({
            where: { ...owner, turnId: { in: recent.map(turn => turn.id) }, turn: { ...owner, conversationId } },
            select: { name: true, excerpt: true, artifactId: true },
            orderBy: [{ turn: { startedAt: 'desc' } }, { turnId: 'desc' }, { position: 'asc' }],
            take: 5
          })
        : [];
      const messages = await buildTurnHistory(
        input.question,
        previousSuccessfulTurns(tx, owner, conversationId, scopeKey)
      );
      const related = await tx.assistantTurn.findMany({
        where: { ...owner, conversationId, outcome: 'end_turn', result: { not: Prisma.DbNull } },
        orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        take: 6,
        select: { result: true }
      });
      const results = related.map(row => row.result);
      return {
        conversationId,
        messages,
        priorExtracts,
        analysisTables: storedAnalysisTables(results),
        artifactReferences: recentArtifactReferences(results)
      };
    },
    { timeout: input.files?.length ? 30_000 : undefined }
  );
}

export async function finishAssistantTurn(
  owner: AssistantOwner,
  id: string,
  data: { response: string; result: PersistedResult[]; outcome: Extract<CopilotSseEvent, { type: 'done' }>['reason'] }
): Promise<void> {
  await prisma.assistantTurn.updateMany({
    where: { ...owner, id, outcome: null },
    data: { ...data, result: data.result as unknown as Prisma.InputJsonValue }
  });
}

export async function prepareRegeneration(owner: AssistantOwner, conversationId: string, id: string, scopeKey: string) {
  const parent = await assertConversation(owner, conversationId, scopeKey);
  if (parent.archived) throw new NotFoundError();
  const recent = await prisma.assistantTurn.findMany({
    where: { ...owner, conversationId, conversation: { scopeKey, archived: false } },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: Math.floor((COPILOT_MAX_MESSAGES + 1) / 2),
    select: {
      id: true,
      startedAt: true,
      question: true,
      outcome: true,
      responseRevision: true,
      focus: true,
      result: true,
      attachments: {
        where: owner,
        select: { name: true, excerpt: true, artifactId: true },
        orderBy: { position: 'asc' }
      }
    }
  });
  const [turn, ...history] = recent;
  if (turn?.id !== id || turn.outcome === null) {
    throw new ConflictError(t('Seule la dernière réponse terminée peut être régénérée.'));
  }
  const importedIds = new Set(turn.attachments.map(file => file.artifactId));
  const importedTables = storedAnalysisTables([turn.result]).filter(table => importedIds.has(table.id));
  return {
    revision: turn.responseRevision,
    focus: turn.focus as ChatRequest['focus'] | null,
    messages: await buildTurnHistory(
      turn.question,
      previousSuccessfulTurns(prisma, owner, conversationId, scopeKey, turn)
    ),
    analysisTables: storedAnalysisTables(
      history
        .filter(row => row.outcome === 'end_turn')
        .slice(0, 6)
        .map(row => row.result)
    ),
    importedTables,
    extracts: recent.flatMap(row => row.attachments).slice(0, 5)
  };
}

export async function replaceLatestResponse(
  owner: AssistantOwner,
  conversationId: string,
  id: string,
  scopeKey: string,
  revision: number,
  response: string,
  result: PersistedResult[]
) {
  await prisma.$transaction(async tx => {
    const parent = await tx.assistantConversation.updateMany({
      where: { ...owner, id: conversationId, scopeKey, archived: false },
      data: { updatedAt: new Date() }
    });
    if (!parent.count) throw new NotFoundError();
    const latest = await tx.assistantTurn.findFirst({
      where: { ...owner, conversationId },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: { id: true }
    });
    if (latest?.id !== id) throw new ConflictError(t('Seule la dernière réponse terminée peut être régénérée.'));
    const written = await tx.assistantTurn.updateMany({
      where: { ...owner, id, conversationId, responseRevision: revision },
      data: {
        response,
        result: result as unknown as Prisma.InputJsonValue,
        outcome: 'end_turn',
        responseRevision: { increment: 1 }
      }
    });
    if (!written.count) throw new ConflictError(t('La réponse a déjà été modifiée.'));
  });
}
