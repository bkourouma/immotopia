/**
 * Lot 2 de l'assistant IA — consignes ajustées :
 * (a) le prompt système ne porte plus la consigne « mots-clés multiples doivent tous correspondre » ;
 * (b) le champ leaseId de propose_rental_document cite find_records ;
 * (c) le refus lease_not_seen renvoie un message qui cite find_records.
 * Mocks copiés de ai.tools.test.ts (Prisma et services remplacés).
 */
const mockPrisma = {
  rentalLease: { findFirst: jest.fn() },
  rentalInstallment: { findFirst: jest.fn() },
  rentalPaymentAllocation: { findMany: jest.fn() },
  rentalDocument: { findFirst: jest.fn() },
  auditLog: { findFirst: jest.fn(), create: jest.fn() }
};
const mockListProperties = jest.fn();
const mockListLeases = jest.fn();
const mockListDocuments = jest.fn();
const mockGetDocuments = jest.fn();
const mockGetPropertyForTenant = jest.fn();
const mockResolveTemplate = jest.fn();
const mockLogAudit = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/property-service', () => ({
  listProperties: (...a: unknown[]) => mockListProperties(...a)
}));
jest.mock('../../src/services/rental-lease-service', () => ({ listLeases: (...a: unknown[]) => mockListLeases(...a) }));
jest.mock('../../src/services/rental-document-service', () => ({
  listDocuments: (...a: unknown[]) => mockListDocuments(...a)
}));
jest.mock('../../src/services/property-document-service', () => ({
  getDocuments: (...a: unknown[]) => mockGetDocuments(...a)
}));
jest.mock('../../src/utils/property-tenant-guard', () => ({
  getPropertyForTenant: (...a: unknown[]) => mockGetPropertyForTenant(...a)
}));
jest.mock('../../src/services/document-template-service', () => ({
  resolveTemplate: (...a: unknown[]) => mockResolveTemplate(...a)
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: (...a: unknown[]) => mockLogAudit(...a) }));
jest.mock('../../src/services/document-generation-service', () => ({ generateDocument: jest.fn() }));

import type { CopilotToolContext, CopilotToolDefinition } from '../../src/lib/ai/contracts';
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt';
import { ALL_TOOLS } from '../../src/lib/ai/tools/registry';

const TENANT = 'tenant-a';
const USER = 'user-1';
const LEASE_ID = '11111111-1111-4111-8111-111111111111';

const ALL_PERMS = [
  'PROPERTIES_VIEW',
  'RENTAL_INSTALLMENTS_VIEW',
  'RENTAL_PAYMENTS_VIEW',
  'MAINTENANCE_ADMIN',
  'SYNDIC_VIEW',
  'RENTAL_LEASES_VIEW',
  'RENTAL_DOCUMENTS_VIEW',
  'RENTAL_DOCUMENTS_GENERATE',
  'CRM_DEALS_VIEW',
  'FINANCE_REPORTS_READ',
  'FINANCE_SITES_MANAGE',
  'FINANCE_ACCOUNTS_READ',
  'OWNER_STATEMENTS_VIEW',
  'PATRIMOINE_PERSONAL_VIEW',
  'CRM_CONTACTS_VIEW',
  'USERS_VIEW'
];

const ctx = (perms: string[] = ALL_PERMS, seen: string[] = [LEASE_ID]): CopilotToolContext => ({
  tenantId: TENANT,
  userId: USER,
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set(seen)
});

const tool = (name: string): CopilotToolDefinition => {
  const found = ALL_TOOLS.find(t => t.name === name);
  if (!found) throw new Error(`outil ${name} absent`);
  return found;
};

describe('lot 2 — consignes de l’assistant', () => {
  it('(a) le prompt système ne contient plus « doivent tous correspondre »', () => {
    expect(buildSystemPrompt('fr')).not.toContain('doivent tous correspondre');
  });

  it('(b) la description du leaseId de propose_rental_document cite find_records', () => {
    const schema = tool('propose_rental_document').jsonSchema as unknown as {
      properties: { leaseId: { description: string } };
    };
    expect(schema.properties.leaseId.description).toContain('find_records');
  });

  it('(c) le refus lease_not_seen indique find_records dans son message', async () => {
    const receiptInput = { docType: 'RENT_RECEIPT', leaseId: LEASE_ID, period: '2026-08' };
    const result = await tool('propose_rental_document').execute(receiptInput, ctx(ALL_PERMS, []));
    expect(result.modelResult).toMatchObject({ status: 'NOT_POSSIBLE', reason: 'lease_not_seen' });
    expect(JSON.stringify(result.modelResult)).toContain('find_records');
  });
});
