/**
 * `GET /api/platform/ai-settings/quality` : super-admin seulement, des compteurs, jamais de texte.
 * Prisma est simulé.
 */
import express from 'express';
import request from 'supertest';

jest.mock('../../src/config/env', () => ({ env: {}, isProduction: false, fakeProviderAllowed: () => true }));
jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, res: any, next: any) => {
    if (req.header('x-anon')) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }
    req.user = { userId: 'user-1', email: 'u@example.com' };
    next();
  }
}));
jest.mock('../../src/services/permission-service', () => ({
  hasPermission: async () => true,
  getUserPermissions: jest.fn(),
  hasAnyPermission: jest.fn(),
  hasAllPermissions: jest.fn()
}));
const mockPrisma: any = {
  user: { findUnique: jest.fn() },
  $queryRaw: jest.fn(),
  assistantResponseFeedback: { groupBy: jest.fn() },
  tenant: { findMany: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));

import { assistantQualityReport } from '../../src/lib/ai/quality-report';
import { errorHandler } from '../../src/middleware/error-middleware';
import platformAiSettingsRoutes from '../../src/routes/platform-ai-settings-routes';

const app = express();
app.use('/api/platform/ai-settings', platformAiSettingsRoutes);
app.use(errorHandler);
const url = '/api/platform/ai-settings/quality';

const asRole = (globalRole: string, isActive = true) =>
  mockPrisma.user.findUnique.mockResolvedValue({ globalRole, isActive });

/** Le texte SQL d'un appel `$queryRaw` en gabarit étiqueté, fragments `Prisma.sql` compris. */
const sqlOf = (call: any[]): string => [...call[0], ...call.slice(1).map((value: any) => value?.sql ?? '')].join(' ');

function data(turns: unknown[] = [], tools: unknown[] = [], feedback: unknown[] = [], tenants: unknown[] = []) {
  mockPrisma.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) =>
    strings.join('').includes("'AI_CHAT_TURN'") ? turns : tools
  );
  mockPrisma.assistantResponseFeedback.groupBy.mockResolvedValue(feedback);
  mockPrisma.tenant.findMany.mockResolvedValue(tenants);
}

const noRead = () => {
  expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  expect(mockPrisma.assistantResponseFeedback.groupBy).not.toHaveBeenCalled();
  expect(mockPrisma.tenant.findMany).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  data();
  asRole('SUPER_ADMIN');
});

it('401 sans session, 403 sans rôle super-admin actif, sans aucune lecture', async () => {
  expect((await request(app).get(url).set('x-anon', '1')).status).toBe(401);
  asRole('USER');
  expect((await request(app).get(url)).status).toBe(403);
  asRole('SUPER_ADMIN', false);
  expect((await request(app).get(url)).status).toBe(403);
  noRead();
});

it('agrège totaux, jours (zéros compris), agences, outils et avis', async () => {
  data(
    [
      { tenantId: 't-a', date: '2026-11-01', category: 'answered', turns: 3 },
      { tenantId: 't-a', date: '2026-11-03', category: 'unclassified', turns: 1 },
      { tenantId: 't-b', date: '2026-11-01', category: 'error', turns: 7 }
    ],
    [
      { tool: 'search_leases', calls: 10, failed: 1, denied: 0 },
      { tool: 'call_read', calls: 4, failed: 0, denied: 0 },
      { tool: null, calls: 2, failed: 0, denied: 2 }
    ],
    [
      { tenantId: 't-a', helpful: true, _count: { _all: 2 } },
      { tenantId: 't-c', helpful: false, _count: { _all: 1 } }
    ],
    [
      { id: 't-a', name: 'Agence A' },
      { id: 't-b', name: 'Agence B' }
    ]
  );

  const response = await request(app).get(`${url}?from=2026-11-01&to=2026-11-03`);

  expect(response.status).toBe(200);
  expect(response.headers['cache-control']).toBe('private, no-store');
  const body = response.body.data;
  expect(body).toMatchObject({ from: '2026-11-01', to: '2026-11-03', truncated: false });
  expect(body.totals.turns).toBe(11);
  expect(body.totals.categories).toEqual({
    answered: 3,
    partial: 0,
    clarification_asked: 0,
    tool_failed: 0,
    max_rounds: 0,
    refused: 0,
    error: 7,
    aborted: 0,
    unclassified: 1
  });
  expect(body.daily.map((d: any) => [d.date, d.turns])).toEqual([
    ['2026-11-01', 10],
    ['2026-11-02', 0],
    ['2026-11-03', 1]
  ]);
  expect(Object.keys(body.daily[1].categories)).toHaveLength(9);
  expect(body.agencies.map((a: any) => [a.tenantId, a.agency, a.turns, a.helpful, a.unhelpful])).toEqual([
    ['t-b', 'Agence B', 7, 0, 0],
    ['t-a', 'Agence A', 4, 2, 0],
    ['t-c', null, 0, 0, 1]
  ]);
  expect(body.tools).toEqual([
    { tool: null, calls: 2, failed: 0, denied: 2 },
    { tool: 'search_leases', calls: 10, failed: 1, denied: 0 }
  ]);
  expect(body.feedback).toEqual({ helpful: 2, unhelpful: 1 });
});

it('ne demande à la base ni texte ni payload entier, et efface les noms d’outil hors registre', async () => {
  await request(app).get(url);

  const statements = mockPrisma.$queryRaw.mock.calls.map(sqlOf);
  expect(statements).toHaveLength(2);
  for (const sql of statements) {
    expect(sql).not.toMatch(/payload(?!->>'(category|tool|status|reason)')/);
    expect(sql).not.toMatch(/comment|excerpt|actor_|ip_address|user_agent|changes/);
  }
  expect(statements.join(' ')).toContain("IS DISTINCT FROM 'UNKNOWN_TOOL'");
  const [{ by, where, _count, ...rest }] = mockPrisma.assistantResponseFeedback.groupBy.mock.calls[0];
  expect([by, Object.keys(where), _count, rest]).toEqual([['tenantId', 'helpful'], ['updatedAt'], { _all: true }, {}]);
});

it('prend par défaut les 30 derniers jours UTC et borne les avis sur la même période', async () => {
  const report = await assistantQualityReport({}, 100, new Date('2026-11-30T23:59:59Z'));
  expect([report.from, report.to, report.daily.length]).toEqual(['2026-11-01', '2026-11-30', 30]);
  expect(mockPrisma.assistantResponseFeedback.groupBy.mock.calls[0][0].where.updatedAt).toEqual({
    gte: new Date('2026-11-01T00:00:00Z'),
    lt: new Date('2026-12-01T00:00:00Z')
  });
  expect(mockPrisma.tenant.findMany).not.toHaveBeenCalled();
});

it('lit une ligne de plus que le plafond et ne signale qu’une vraie coupe', async () => {
  const query = { from: '2026-11-01', to: '2026-11-01' };
  const turn = { tenantId: 't-a', date: '2026-11-01', category: 'answered', turns: 5, cut: false };
  data([turn], [{ tool: 'call_read', calls: 5, failed: 0, denied: 0, cut: false }]);
  expect((await assistantQualityReport(query, 5)).truncated).toBe(false);
  // Valeurs liées de la requête des tours : la borne de lecture est le plafond + 1.
  expect(mockPrisma.$queryRaw.mock.calls[0].slice(1)).toContain(6);

  // La ligne en trop forme son propre groupe : coupe signalée, ni jour ni agence en plus.
  data([turn, { tenantId: 't-b', date: '2026-11-01', category: 'error', turns: 0, cut: true }]);
  const report = await assistantQualityReport(query, 5);
  expect([report.truncated, report.totals.turns, report.agenciesTotal]).toEqual([true, 5, 1]);

  data([], [{ tool: 'call_read', calls: 5, failed: 0, denied: 0, cut: true }]);
  expect((await assistantQualityReport(query, 5)).truncated).toBe(true);
});

it('signale la coupe des listes et garde les agences sans tour en dernier', async () => {
  const turns = Array.from({ length: 100 }, (_, index) => ({
    tenantId: `t-${index}`,
    date: '2026-11-01',
    category: 'answered',
    turns: 1,
    cut: false
  }));
  const tools = Array.from({ length: 23 }, (_, index) => ({
    tool: `outil_${index}`,
    calls: 1,
    failed: 1,
    denied: 0,
    cut: false
  }));
  data(turns, tools, [{ tenantId: 'a-avis-seuls', helpful: true, _count: { _all: 9 } }]);

  const report = await assistantQualityReport({ from: '2026-11-01', to: '2026-11-01' });

  expect([report.agencies.length, report.agenciesTotal]).toEqual([100, 101]);
  expect(report.agencies.map(agency => agency.tenantId)).not.toContain('a-avis-seuls');
  expect([report.tools.length, report.toolsTotal]).toEqual([20, 23]);
});

it('accepte 92 jours inclus', async () => {
  const response = await request(app).get(`${url}?from=2026-09-01&to=2026-12-01`);
  expect(response.status).toBe(200);
  expect(response.body.data.daily).toHaveLength(92);
});

it.each([
  ['from=2026-09-01&to=2026-12-02', 'La période demandée ne peut pas dépasser 92 jours.'],
  ['from=2026-12-02&to=2026-12-01', 'La période demandée est invalide.'],
  ['from=2026-02-30', undefined],
  ['to=0000-01-01', undefined],
  ['to=9999-12-31', undefined],
  ['from=9999-12-31&to=9999-12-31', undefined],
  ['tenantId=x', undefined]
])('400 pour %s, sans lecture', async (query, message) => {
  const response = await request(app).get(`${url}?${query}`);
  expect(response.status).toBe(400);
  if (message) expect(response.body.message).toBe(message);
  noRead();
});
