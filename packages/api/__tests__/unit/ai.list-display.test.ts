/**
 * Listes longues de l'assistant : l'utilisateur voit la page entière (jusqu'à
 * 100 lignes), le modèle n'en lit qu'un échantillon. Données simulées.
 */
const mockPrisma = { crmContact: { findMany: jest.fn(), count: jest.fn() } };
const mockListProperties = jest.fn();
const mockListLeases = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/property-service', () => ({
  listProperties: (...a: unknown[]) => mockListProperties(...a)
}));
jest.mock('../../src/services/rental-lease-service', () => ({ listLeases: (...a: unknown[]) => mockListLeases(...a) }));
jest.mock('../../src/utils/property-tenant-guard', () => ({ getPropertyForTenant: jest.fn() }));

import type { CopilotToolContext, CopilotToolDefinition, CopilotToolOutcome } from '../../src/lib/ai/contracts';
import { listContactsTool } from '../../src/lib/ai/tools/list-people';
import { searchLeasesTool } from '../../src/lib/ai/tools/search-leases';
import { searchPropertiesTool } from '../../src/lib/ai/tools/search-properties';
import { MAX_MODEL_RESULT_BYTES } from '../../src/lib/ai/tools/tool-utils';

const TENANT = 'tenant-a';

const ctx = (): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(['CRM_CONTACTS_VIEW', 'PROPERTIES_VIEW', 'RENTAL_LEASES_VIEW']),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set<string>()
});

const run = (tool: unknown, input: unknown, context = ctx()) => {
  const definition = tool as CopilotToolDefinition;
  return definition.execute(definition.inputSchema.parse(input), context);
};

const table = (result: CopilotToolOutcome) => {
  const event = result.uiEvent;
  if (event?.type !== 'artifact' || event.artifact.kind !== 'table') throw new Error('tableau attendu');
  return event.artifact;
};

const many = <T>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i + 1));

const contact = (n: number) => ({
  id: 'c' + n,
  firstName: 'Awa' + n,
  lastName: 'Koné',
  legalName: null,
  contactType: 'PERSON',
  status: 'ACTIVE_CLIENT',
  roles: []
});

const property = (n: number) => ({
  id: 'p' + n,
  internalReference: 'BIEN-' + n,
  title: 'Appartement ' + n,
  propertyType: 'APPARTEMENT',
  status: 'AVAILABLE',
  locationZone: 'Cocody',
  address: 'Rue ' + n,
  price: 500000,
  currency: 'XOF',
  bedrooms: 3,
  surfaceArea: 80
});

const lease = (n: number, name = 'Awa Koné') => ({
  id: 'l' + n,
  lease_number: 'L-' + n,
  status: 'ACTIVE',
  currency: 'FCFA',
  rent_amount: '250000',
  start_date: '2026-01-01',
  property: { internalReference: 'BIEN-1', title: 'Appartement' },
  primaryRenter: { user: { fullName: name } }
});

beforeEach(() => jest.resetAllMocks());

describe('list_contacts : listes longues', () => {
  const arrange = (rows: number, total: number) => {
    mockPrisma.crmContact.findMany.mockResolvedValue(many(rows, contact));
    mockPrisma.crmContact.count.mockResolvedValue(total);
  };

  it('45 contacts sans filtre : 45 lignes affichées, 10 lues par le modèle', async () => {
    arrange(45, 45);
    const result = await run(listContactsTool, {});
    expect(table(result).rows).toHaveLength(45);
    expect(table(result).page).toEqual({ total: 45, offset: 0 });
    expect(table(result).truncated).toBe(false);
    expect(result.modelResult).toMatchObject({
      total: 45,
      count: 10,
      displayed: 45,
      truncated: false,
      nextOffset: null
    });
    expect(result.modelResult.items).toHaveLength(10);
    expect(result.modelResult.note).toContain('45 lignes');
    expect(Buffer.byteLength(JSON.stringify(result.modelResult))).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
  });

  it('page de 100 sur 245 : nextOffset 100, agence filtrée partout', async () => {
    arrange(100, 245);
    const result = await run(listContactsTool, {});
    expect(mockPrisma.crmContact.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 100 });
    expect(mockPrisma.crmContact.findMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(mockPrisma.crmContact.count.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(result.modelResult).toMatchObject({ total: 245, truncated: true, nextOffset: 100 });
    expect(table(result).truncated).toBe(true);
    for (const row of table(result).rows) expect(String(row.href).startsWith('/tenant/' + TENANT + '/')).toBe(true);
  });
});

describe('search_properties : tableau au-delà de 10 biens', () => {
  it('45 biens : tableau avec liens et total', async () => {
    mockListProperties.mockResolvedValue({ properties: many(45, property), total: 45 });
    const result = await run(searchPropertiesTool, {});
    expect(mockListProperties.mock.calls[0][0]).toBe(TENANT);
    expect(table(result).page).toEqual({ total: 45, offset: 0 });
    expect(table(result).rows).toHaveLength(45);
    expect(table(result).rows[0]).toMatchObject({
      reference: 'BIEN-1',
      status: 'Disponible',
      href: '/tenant/' + TENANT + '/properties/p1'
    });
    expect(result.modelResult).toMatchObject({ total: 45, count: 10, displayed: 45, nextPage: null });
  });

  it('10 biens : cartes avec le total', async () => {
    mockListProperties.mockResolvedValue({ properties: many(10, property), total: 10 });
    const result = await run(searchPropertiesTool, {});
    expect(result.uiEvent).toMatchObject({ type: 'property_results', total: 10 });
    expect(result.modelResult).not.toHaveProperty('note');
  });
});

describe('search_leases : tableau au-delà de 10 baux', () => {
  it('page 2 sur 245 baux : tableau, et seuls les baux lus par le modèle sont vus', async () => {
    mockListLeases.mockResolvedValue({ data: many(100, n => lease(n + 100)), pagination: { total: 245 } });
    const context = ctx();
    const result = await run(searchLeasesTool, { page: 2 }, context);
    expect(mockListLeases).toHaveBeenCalledWith(TENANT, expect.any(Object), { page: 2, limit: 100 });
    expect(table(result).page).toEqual({ total: 245, offset: 100 });
    expect(table(result).rows[0].href).toBe('/tenant/' + TENANT + '/rental/leases/l101');
    expect(result.modelResult).toMatchObject({ total: 245, count: 10, truncated: true, nextPage: 3 });
    expect(context.seenLeaseIds.size).toBe(10);
  });

  it('10 baux : cartes', async () => {
    mockListLeases.mockResolvedValue({ data: many(10, n => lease(n)), pagination: { total: 10 } });
    const result = await run(searchLeasesTool, {});
    expect(result.uiEvent?.type).toBe('lease_results');
  });

  it('filtre locataire : toutes les correspondances comptées au-delà de la page', async () => {
    mockListLeases.mockResolvedValue({ data: many(30, n => lease(n)), pagination: { total: 30, totalPages: 1 } });
    const result = await run(searchLeasesTool, { renterName: 'kone', limit: 20 });
    expect(table(result).page).toEqual({ total: 30, offset: 0 });
    expect(result.modelResult).toMatchObject({ total: 30, displayed: 20, nextPage: 2 });
    expect(result.modelResult).not.toHaveProperty('totalIsMinimum');
  });

  it('parcours incomplet : total annoncé comme minimum, pas de total dans le tableau', async () => {
    mockListLeases.mockResolvedValue({ data: many(12, n => lease(n)), pagination: { totalPages: 50 } });
    const result = await run(searchLeasesTool, { renterName: 'kone' });
    expect(mockListLeases).toHaveBeenCalledTimes(10);
    for (const call of mockListLeases.mock.calls) expect(call[0]).toBe(TENANT);
    expect(result.modelResult).toMatchObject({ total: 120, totalIsMinimum: true, truncated: true });
    expect(table(result).page).toBeUndefined();
    expect(table(result).truncated).toBe(true);
  });
});
