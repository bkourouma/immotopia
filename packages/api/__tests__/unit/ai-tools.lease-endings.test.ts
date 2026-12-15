/**
 * Lot 8 (spec 053) : outils `lease_endings` et `legal_case_status` de l'assistant.
 * Prisma, lease-facts, service du tableau et calcul de créance sont remplacés.
 */
const mockPrisma = {
  leaseNotice: { findMany: jest.fn() },
  legalCase: { findMany: jest.fn() },
  auditLog: { findFirst: jest.fn(), create: jest.fn() }
};
const mockLoadCandidates = jest.fn();
const mockListLeaseEndings = jest.fn();
const mockComputeClaim = jest.fn();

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
jest.mock('../../src/lib/lease-endings/lease-facts', () => ({
  loadLeaseEndingCandidates: (...a: unknown[]) => mockLoadCandidates(...a)
}));
jest.mock('../../src/services/lease-endings-service', () => ({
  listLeaseEndings: (...a: unknown[]) => mockListLeaseEndings(...a)
}));
jest.mock('../../src/lib/lease-endings/legal/claim', () => ({
  computeLegalClaim: (...a: unknown[]) => mockComputeClaim(...a)
}));

import { ForbiddenError, NotFoundError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext, CopilotToolDefinition } from '../../src/lib/ai/contracts';
import { toolsForUser } from '../../src/lib/ai/tools/registry';
import { leaseEndingsTool, legalCaseStatusTool } from '../../src/lib/ai/tools/lease-endings-tools';

const TENANT = 'tenant-a';
const LEASE_ID = '11111111-1111-4111-8111-111111111111';
const CASE_ID = '22222222-2222-4222-8222-222222222222';
const VIEW = 'RENTAL_LEASES_VIEW';
const LIT = 'RENTAL_LITIGATION_VIEW';

const ctx = (perms: string[] = [VIEW, LIT]): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'r',
  conversationId: 'c',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

async function run(tool: CopilotToolDefinition, raw: unknown, c: CopilotToolContext) {
  return tool.execute(tool.inputSchema.parse(raw), c);
}

const SECRETS = [
  '+22507070707',
  'secret@mail.test',
  'NOTE-INSTRUCTION',
  'NOTE-DOSSIER',
  'Huissier Dupont',
  'PROVISION-999'
];

function row(i: number, situation = 'UPCOMING') {
  return {
    lease: {
      id: `lease-${i}`,
      leaseNumber: `L-${i}`,
      status: 'ACTIVE',
      property: { id: 'p', title: 'Villa', internalReference: 'REF1', address: '1 rue Secrète' },
      renter: { clientId: 'c', name: 'Awa Koné' }
    },
    owner: null,
    manager: null,
    endDate: '2027-01-31',
    daysRemaining: 40,
    noticeDeadline: '2026-12-31',
    situation,
    expectedAction: { code: 'DECIDE_RENEW_OR_NOTICE', deadline: '2026-12-31', overdue: false },
    balanceDue: '0.00',
    currency: 'XOF',
    ownerInstruction: 'NOTE-INSTRUCTION',
    phone: SECRETS[0]
  };
}

const candidate = (over: Record<string, unknown> = {}) => ({
  leaseId: LEASE_ID,
  leaseNumber: 'L-1',
  status: 'ACTIVE',
  leaseType: 'HABITATION',
  renewalMode: 'TACIT',
  endDate: new Date('2027-01-31T00:00:00Z'),
  currency: 'XOF',
  property: { id: 'p', title: 'Villa', internalReference: 'REF1', address: '1 rue Secrète' },
  renter: { clientId: 'c', name: 'Awa Koné' },
  openNotice: { id: 'n1', effectiveDate: new Date('2027-01-31T00:00:00Z') },
  openExitId: 'exit-1',
  openLegalCaseId: CASE_ID,
  ownerInstruction: { value: 'RENEW', note: 'NOTE-INSTRUCTION' },
  termDates: {
    daysRemaining: 40,
    noticeDeadline: new Date('2026-12-31T00:00:00Z'),
    renewalRequestDeadline: null,
    landlordResponseDeadline: null
  },
  situation: 'NOTICE_IN_PROGRESS',
  expectedAction: { code: 'ORGANIZE_EXIT', deadline: '2027-01-31', overdue: false },
  balanceDue: '150.00',
  ...over
});

beforeEach(() => jest.clearAllMocks());

describe('déclaration des outils', () => {
  it('noms, feature, kind et permissions', () => {
    expect(leaseEndingsTool).toMatchObject({
      name: 'lease_endings',
      feature: 'RENTAL',
      kind: 'read',
      requiredPermission: VIEW
    });
    expect(legalCaseStatusTool).toMatchObject({
      name: 'legal_case_status',
      feature: 'RENTAL',
      kind: 'read',
      requiredPermission: VIEW,
      additionalPermissions: [LIT]
    });
    for (const t of [leaseEndingsTool, legalCaseStatusTool]) {
      expect(JSON.stringify(t.jsonSchema)).not.toMatch(/tenantId|userId/);
    }
  });

  it('toolsForUser respecte permissions et feature', () => {
    const names = (p: string[], f?: ('RENTAL' | 'CORE')[]) => toolsForUser(p, f).map(t => t.name);
    expect(names([])).not.toContain('lease_endings');
    expect(names([VIEW])).toContain('lease_endings');
    expect(names([VIEW])).not.toContain('legal_case_status');
    expect(names([LIT])).not.toContain('legal_case_status');
    expect(names([VIEW, LIT])).toEqual(expect.arrayContaining(['lease_endings', 'legal_case_status']));
    expect(names([VIEW, LIT], ['CORE'])).not.toContain('lease_endings');
    expect(names([VIEW, LIT], ['RENTAL'])).toContain('legal_case_status');
  });

  it('schémas stricts : tenantId refusé', () => {
    expect(() => leaseEndingsTool.inputSchema.parse({ mode: 'upcoming', tenantId: 'x' })).toThrow();
    expect(() => legalCaseStatusTool.inputSchema.parse({ tenantId: 'x' })).toThrow();
  });
});

describe('permissions', () => {
  it('refuse sans RENTAL_LEASES_VIEW', async () => {
    await expect(run(leaseEndingsTool, { mode: 'notices' }, ctx([LIT]))).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockPrisma.leaseNotice.findMany).not.toHaveBeenCalled();
  });
  it('legal_case_status refuse sans RENTAL_LITIGATION_VIEW', async () => {
    await expect(run(legalCaseStatusTool, {}, ctx([VIEW]))).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockPrisma.legalCase.findMany).not.toHaveBeenCalled();
  });
});

describe('lease_endings upcoming', () => {
  const service = (rows: ReturnType<typeof row>[], total = rows.length) =>
    mockListLeaseEndings.mockResolvedValue({
      data: rows,
      pagination: { page: 1, limit: 10, total, totalPages: 1 },
      counters: { overdue: 0 },
      period: { from: '2026-12-15', to: '2027-03-15' }
    });

  it("lit l'agence du contexte, borne à 10 lignes et ne fuit rien", async () => {
    service(
      Array.from({ length: 12 }, (_, i) => row(i)),
      12
    );
    const c = ctx([VIEW]);
    const res = await run(leaseEndingsTool, { mode: 'upcoming', limit: 10 }, c);
    expect(mockListLeaseEndings.mock.calls[0][0]).toBe(TENANT);
    expect(mockListLeaseEndings.mock.calls[0][2]).toEqual({ page: 1, limit: 10 });
    expect(mockListLeaseEndings.mock.calls[0][1]).toMatchObject({ period: '90d', sort: 'priority' });
    const items = res.modelResult.items as { href: string }[];
    expect(items.length).toBeLessThanOrEqual(10);
    expect(res.modelResult).toMatchObject({ total: 12, truncated: true });
    expect(items[0].href).toBe(`/tenant/${TENANT}/rental/leases/lease-0`);
    expect(c.seenLeaseIds.has('lease-0')).toBe(true);
    const json = JSON.stringify(res.modelResult);
    for (const s of SECRETS) expect(json).not.toContain(s);
    expect(json).not.toContain('rue Secrète');
  });

  it('withoutTacitRenewal exclut TACIT_RENEWAL_PLANNED', async () => {
    service([]);
    await run(
      leaseEndingsTool,
      { mode: 'upcoming', withoutTacitRenewal: true, period: 'current_quarter' },
      ctx([VIEW])
    );
    const query = mockListLeaseEndings.mock.calls[0][1];
    expect(query.period).toBe('current_quarter');
    expect(query.situation).not.toContain('TACIT_RENEWAL_PLANNED');
    expect(query.situation).toContain('UPCOMING');
  });
});

describe('lease_endings lease', () => {
  it('bail inexistant ou autre agence : même NotFoundError, tenantId dans la requête', async () => {
    mockLoadCandidates.mockResolvedValue({ candidates: [] });
    await expect(run(leaseEndingsTool, { mode: 'lease', leaseId: LEASE_ID }, ctx([VIEW]))).rejects.toThrow(
      new NotFoundError('Bail introuvable.')
    );
    expect(mockLoadCandidates).toHaveBeenCalledWith(TENANT, { leaseWhere: { id: LEASE_ID }, includeArchived: true });
  });

  it('leaseId obligatoire', async () => {
    await expect(run(leaseEndingsTool, { mode: 'lease' }, ctx([VIEW]))).rejects.toThrow();
  });

  it('id du dossier seulement avec RENTAL_LITIGATION_VIEW, sans fuite', async () => {
    mockLoadCandidates.mockResolvedValue({ candidates: [candidate()] });
    const c1 = ctx([VIEW]);
    const without = await run(leaseEndingsTool, { mode: 'lease', leaseId: LEASE_ID }, c1);
    expect(without.modelResult).toMatchObject({ hasOpenLegalCase: true, hasOpenExit: true, balanceDue: '150.00' });
    expect(without.modelResult).not.toHaveProperty('openLegalCaseId');
    expect(c1.seenLeaseIds.has(LEASE_ID)).toBe(true);
    const withPerm = await run(leaseEndingsTool, { mode: 'lease', leaseId: LEASE_ID }, ctx());
    expect(withPerm.modelResult).toMatchObject({ openLegalCaseId: CASE_ID });
    for (const s of SECRETS) expect(JSON.stringify(withPerm.modelResult)).not.toContain(s);
  });
});

describe('lease_endings notices', () => {
  it('filtre par agence, borne et exclut les textes libres', async () => {
    const rows = Array.from({ length: 11 }, (_, i) => ({
      id: `n${i}`,
      kind: 'LANDLORD_NOTICE',
      status: 'NOTIFIED',
      reason: 'SALE',
      effectiveDate: new Date('2027-02-01T00:00:00Z'),
      isLate: false,
      contestationDeadline: new Date('2027-01-05T00:00:00Z'),
      reasonDetails: SECRETS[2],
      contestNote: SECRETS[3],
      lease: {
        id: `l${i}`,
        lease_number: `L-${i}`,
        property: { internalReference: 'R', title: 'Villa' },
        primaryRenter: { user: { fullName: 'Awa Koné' } }
      }
    }));
    mockPrisma.leaseNotice.findMany.mockResolvedValue(rows);
    const c = ctx([VIEW]);
    const res = await run(leaseEndingsTool, { mode: 'notices' }, c);
    const arg = mockPrisma.leaseNotice.findMany.mock.calls[0][0];
    expect(arg.where.tenantId).toBe(TENANT);
    expect(arg.where.lease.tenant_id).toBe(TENANT);
    expect(arg.take).toBe(11);
    expect((res.modelResult.items as unknown[]).length).toBe(10);
    expect(res.modelResult.truncated).toBe(true);
    for (const s of SECRETS) expect(JSON.stringify(res.modelResult)).not.toContain(s);
    expect(c.seenLeaseIds.size).toBe(10);
  });
});

describe('legal_case_status', () => {
  const caseRow = (i: number) => ({
    id: `case-${i}`,
    reference: `CTX-2026-${i}`,
    leaseId: LEASE_ID,
    reason: 'UNPAID_RENT',
    track: 'HABITATION',
    procedureVersion: 'inconnue',
    phase: 'AMICABLE',
    status: 'OPEN',
    outcome: null,
    currentStepCode: 'STEP_X',
    nextDeadline: new Date('2027-01-10T00:00:00Z'),
    ownerConsentStatus: 'PENDING',
    ownerConsentNote: SECRETS[2],
    closingNote: SECRETS[3],
    bailiff: { name: SECRETS[4] },
    provisionRequestedAmount: SECRETS[5],
    lease: {
      lease_number: 'L-1',
      currency: 'XOF',
      property: { internalReference: 'R', title: 'Villa' },
      primaryRenter: { user: { fullName: 'Awa Koné' } }
    },
    hearings: [{ scheduledAt: new Date('2027-01-20T09:00:00Z') }]
  });

  it('défaut OPEN, tenantId, borne à 10, aucune fuite', async () => {
    mockPrisma.legalCase.findMany.mockResolvedValue(Array.from({ length: 11 }, (_, i) => caseRow(i)));
    mockComputeClaim.mockResolvedValue({ total: '500.00' });
    const c = ctx();
    const res = await run(legalCaseStatusTool, {}, c);
    const arg = mockPrisma.legalCase.findMany.mock.calls[0][0];
    expect(arg.where).toMatchObject({ tenantId: TENANT, status: 'OPEN', lease: { tenant_id: TENANT } });
    expect(arg.take).toBe(11);
    expect(mockComputeClaim).toHaveBeenCalledTimes(10);
    expect(mockComputeClaim.mock.calls[0].slice(1, 3)).toEqual([TENANT, LEASE_ID]);
    const items = res.modelResult.items as Record<string, unknown>[];
    expect(items).toHaveLength(10);
    expect(items[0]).toMatchObject({
      currentStep: 'STEP_X',
      nextHearing: '2027-01-20',
      currentClaim: '500.00',
      ownerConsent: 'PENDING'
    });
    expect(res.modelResult.truncated).toBe(true);
    for (const s of SECRETS) expect(JSON.stringify(res.modelResult)).not.toContain(s);
    expect(c.seenLeaseIds.has(LEASE_ID)).toBe(true);
  });

  it('caseId inconnu ou d une autre agence : NotFoundError', async () => {
    mockPrisma.legalCase.findMany.mockResolvedValue([]);
    await expect(run(legalCaseStatusTool, { caseId: CASE_ID }, ctx())).rejects.toBeInstanceOf(NotFoundError);
    const where = mockPrisma.legalCase.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: TENANT, id: CASE_ID });
    expect(where).not.toHaveProperty('status');
  });

  it('leaseId inconnu : liste vide', async () => {
    mockPrisma.legalCase.findMany.mockResolvedValue([]);
    const res = await run(legalCaseStatusTool, { leaseId: LEASE_ID }, ctx());
    expect(res.modelResult).toMatchObject({ count: 0, items: [] });
  });
});
