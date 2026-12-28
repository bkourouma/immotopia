/**
 * Volume relu quand une conversation porte de grands tableaux (jusqu'à
 * 1 000 lignes, environ 500 Ko chacun) : réponse de `getConversation`,
 * requête envoyée au modèle, et routes d'artefact qui gardent tout.
 * Prisma est simulé : chaque lecture de `result` repasse par `JSON.parse`,
 * comme le pilote de base. Aucune base, aucun fournisseur d'IA.
 */
const mockPrisma = {
  $transaction: jest.fn(),
  assistantConversation: { findFirst: jest.fn(), updateMany: jest.fn() },
  assistantTurn: { findMany: jest.fn(), createMany: jest.fn() },
  assistantAttachment: { findMany: jest.fn(), createMany: jest.fn() },
  auditLog: { findFirst: jest.fn(), create: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/property-service', () => ({ listProperties: jest.fn() }));
jest.mock('../../src/services/rental-lease-service', () => ({ listLeases: jest.fn() }));
jest.mock('../../src/services/rental-document-service', () => ({ listDocuments: jest.fn() }));
jest.mock('../../src/services/property-document-service', () => ({ getDocuments: jest.fn() }));
jest.mock('../../src/utils/property-tenant-guard', () => ({ getPropertyForTenant: jest.fn() }));
jest.mock('../../src/services/document-template-service', () => ({ resolveTemplate: jest.fn() }));
jest.mock('../../src/services/document-generation-service', () => ({ generateDocument: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn() }));

import { beginAssistantTurn, getConversation, getConversationArtifactTurns } from '../../src/lib/ai/conversations';
import { runChat } from '../../src/lib/ai/orchestrator';
import { FakeProvider } from '../../src/lib/ai/providers';

const OWNER = { tenantId: 'tenant-a', ownerId: 'user-1' };
const CONVERSATION = '22222222-2222-4222-8222-222222222222';
const uuid = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

const columns = Array.from({ length: 20 }, (_, i) => ({ key: `c${i}`, label: `Colonne ${i}`, type: 'text' }));
const rowsOf = (count: number) =>
  Array.from({ length: count }, (_, r) =>
    Object.fromEntries(columns.map((column, c) => [column.key, `valeur-${r}-${c}`]))
  );

const provenance = {
  source: 'Baux',
  period: '2026',
  calculatedAt: '2026-12-28T00:00:00.000Z',
  href: '/x',
  rules: ['Règle']
};

function tableTurn(index: number, rowsJson: string): string {
  const id = uuid(1000 + index);
  return `[{"type":"artifact","artifact":{"kind":"table","id":"${id}","title":"Tableau ${index}","columns":${JSON.stringify(
    columns
  )},"provenance":${JSON.stringify(provenance)},"rows":${rowsJson}}}]`;
}

interface FakeTurn {
  id: string;
  startedAt: Date;
  result: string;
}
let turns: FakeTurn[] = [];
let rowsLoaded = 0;

/** Du plus ancien (index 0) au plus récent. */
function seed(count: number, rows: number) {
  const rowsJson = JSON.stringify(rowsOf(rows));
  turns = Array.from({ length: count }, (_, i) => ({
    id: uuid(i),
    startedAt: new Date(2026, 0, 1, 0, i),
    result: tableTurn(i, rowsJson)
  }));
}

function parseResult(turn: FakeTurn) {
  const result = JSON.parse(turn.result);
  for (const event of result) rowsLoaded += event.artifact.rows.length;
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
  rowsLoaded = 0;
  mockPrisma.assistantConversation.findFirst.mockResolvedValue({
    id: CONVERSATION,
    title: 'Fil',
    pinned: false,
    archived: false,
    updatedAt: new Date(2026, 0, 2)
  });
  mockPrisma.assistantTurn.findMany.mockImplementation(async ({ where, select, take }) => {
    expect(where).toMatchObject(OWNER);
    let found = [...turns].reverse();
    if (where.id?.in) found = found.filter(turn => where.id.in.includes(turn.id));
    return found.slice(0, take ?? found.length).map(turn => ({
      id: turn.id,
      startedAt: turn.startedAt,
      ...(select.question && { question: 'Question', response: 'Réponse' }),
      ...(select.outcome && { outcome: 'end_turn' }),
      ...(select.feedback && { files: null, responseRevision: 0, feedback: [], followUps: [], attachments: [] }),
      ...(select.result && { result: parseResult(turn) })
    }));
  });
});

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const tableOf = (turn: { result: unknown }) =>
  (turn.result as Array<{ artifact: { rows: unknown[]; truncated?: boolean; columns: unknown[] } }>)[0].artifact;

describe('getConversation avec de grands tableaux', () => {
  it('borne la réponse sur 100 tableaux de 1 000 lignes et garde les plus récents complets', async () => {
    seed(100, 1_000);
    const started = performance.now();
    const conversation = await getConversation(OWNER, CONVERSATION, 'scope');
    const duration = performance.now() - started;
    const size = bytes(conversation);
    const returned = conversation.turns.reduce((total, turn) => total + tableOf(turn).rows.length, 0);
    process.stdout.write(
      `MESURE getConversation : ${size} octets renvoyés, ${returned} lignes renvoyées, ` +
        `${rowsLoaded} lignes lues en base, ${Math.round(duration)} ms\n`
    );

    expect(conversation.turns).toHaveLength(100);
    expect(conversation.turns[0].id).toBe(uuid(0));
    expect(size).toBeLessThan(7_000_000);

    const newest = tableOf(conversation.turns[99]);
    expect(newest.rows).toHaveLength(1_000);
    expect(newest.truncated).toBeUndefined();

    const complete = conversation.turns.map(turn => tableOf(turn).rows.length === 1_000);
    expect(complete.filter(Boolean).length).toBeGreaterThanOrEqual(5);
    // Les tableaux complets forment la fin du fil, sans trou.
    expect(complete.slice(complete.indexOf(true)).every(Boolean)).toBe(true);

    const oldest = tableOf(conversation.turns[0]);
    expect(oldest.truncated).toBe(true);
    expect(oldest.rows).toHaveLength(20);
    expect(oldest.columns).toHaveLength(20);
  });

  it('lit les résultats par lots filtrés par agence, propriétaire et fil', async () => {
    seed(100, 5);
    await getConversation(OWNER, CONVERSATION, 'scope');
    const reads = mockPrisma.assistantTurn.findMany.mock.calls.map(([args]) => args);
    expect(reads[0].select.result).toBeUndefined();
    const batches = reads.slice(1);
    expect(batches).toHaveLength(10);
    for (const args of batches) {
      expect(args.where).toMatchObject({
        ...OWNER,
        conversationId: CONVERSATION,
        conversation: { scopeKey: 'scope' }
      });
      expect(args.where.id.in).toHaveLength(10);
    }
  });

  it('laisse une conversation courante strictement identique', async () => {
    seed(100, 10);
    const conversation = await getConversation(OWNER, CONVERSATION, 'scope');
    conversation.turns.forEach((turn, index) => expect(turn.result).toEqual(JSON.parse(turns[index].result)));
  });

  it('allège aussi un tableau ancien placé dans un document, sans toucher aux autres blocs', async () => {
    seed(30, 1_000);
    const [{ artifact }] = JSON.parse(turns[0].result);
    turns[0].result = JSON.stringify([
      {
        type: 'artifact',
        artifact: {
          kind: 'document',
          id: uuid(5000),
          title: 'Rapport',
          blocks: [
            { kind: 'text', content: 'Synthèse' },
            { kind: 'table', table: artifact }
          ]
        }
      }
    ]);
    mockPrisma.assistantTurn.findMany.mockImplementation(async ({ where, select }) =>
      [...turns]
        .reverse()
        .filter(turn => !where.id?.in || where.id.in.includes(turn.id))
        .map(turn => ({
          id: turn.id,
          ...(select.feedback && { feedback: [], responseRevision: 0 }),
          ...(select.result && { result: JSON.parse(turn.result) })
        }))
    );
    const conversation = await getConversation(OWNER, CONVERSATION, 'scope');
    const [event] = conversation.turns[0].result as unknown as Array<{
      artifact: { blocks: Array<{ content?: string; table?: { rows: unknown[]; truncated?: boolean } }> };
    }>;
    expect(event.artifact.blocks[0].content).toBe('Synthèse');
    expect(event.artifact.blocks[1].table?.rows).toHaveLength(20);
    expect(event.artifact.blocks[1].table?.truncated).toBe(true);
  });

  it('garde toutes les lignes pour les routes d’artefact', async () => {
    seed(100, 1_000);
    const all = await getConversationArtifactTurns(OWNER, CONVERSATION, 'scope');
    expect(all).toHaveLength(100);
    for (const turn of all) {
      expect((turn.artifacts[0] as { rows: unknown[] }).rows).toHaveLength(1_000);
    }
  });
});

describe('ce qui part au modèle', () => {
  it('ne met aucune ligne des anciens tableaux dans la requête, et garde les lignes pour les calculs', async () => {
    seed(12, 1_000);
    mockPrisma.$transaction.mockImplementation(async run => run(mockPrisma));
    mockPrisma.assistantConversation.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.assistantTurn.createMany.mockResolvedValue({ count: 1 });
    mockPrisma.assistantAttachment.findMany.mockResolvedValue([]);

    const saved = await beginAssistantTurn(OWNER, 'scope', {
      conversationId: CONVERSATION,
      turnId: uuid(9000),
      question: 'Suite ?'
    });

    // Seuls les 6 derniers résultats sont relus : pivot, graphique, indicateurs et rapport calculent sur ces lignes.
    expect(rowsLoaded).toBe(6_000);
    expect(saved.analysisTables).toHaveLength(6);
    expect(saved.analysisTables[0].rows).toHaveLength(1_000);
    expect(JSON.stringify(saved.messages)).not.toContain('valeur-');

    const requests: string[] = [];
    const inner = new FakeProvider([{ text: 'Bien.' }]);
    await runChat({
      provider: {
        id: inner.id,
        runTurn: (request, onText, signal) => {
          requests.push(JSON.stringify(request));
          return inner.runTurn(request, onText, signal);
        }
      },
      tenantId: OWNER.tenantId,
      userId: OWNER.ownerId,
      permissions: new Set(),
      tools: [],
      messages: saved.messages,
      analysisTables: saved.analysisTables,
      artifactReferences: saved.artifactReferences,
      pageContext: null,
      conversationId: saved.conversationId,
      requestId: uuid(9001),
      signal: new AbortController().signal,
      loopbackHeaders: () => ({}),
      proposeFollowUp: async () => {
        throw new Error('inutilisé');
      },
      emit: () => {}
    });

    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain('availableRows\\":1000');
    expect(requests[0]).not.toContain('valeur-');
    expect(requests[0].length).toBeLessThan(100_000);
  });
});
