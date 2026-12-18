/**
 * Générateur de documents : sélecteurs et relecture d'entités (lot 0).
 * Point critique : isolation entre agences. Une entité d'une autre agence et une entité
 * inexistante lèvent la MÊME NotFoundError ; chaque requête nomme l'agence dans son `where`.
 */
const delegates: Record<string, { findFirst: jest.Mock; findMany: jest.Mock }> = {};
const makeDelegate = () => ({ findFirst: jest.fn(), findMany: jest.fn() });
for (const name of [
  'property',
  'rentalLease',
  'crmContact',
  'tenantClient',
  'maintenanceVendor',
  'syndicate',
  'syndicateLot',
  'maintenanceTicket',
  'membership'
]) {
  delegates[name] = makeDelegate();
}

jest.mock('../../src/utils/database', () => ({ prisma: delegates }));

import { BadRequestError, NotFoundError } from '../../src/middleware/error-middleware';
import { listEntities, resolveEntities, resolveEntity } from '../../src/services/document-generator/entity-resolvers';
import type { DocumentDefinition, EntityKind } from '../../src/services/document-generator/types';

const TENANT_A = 'tenant-a';
const TENANT_B = 'tenant-b';
const UUID_A = '11111111-1111-4111-8111-111111111111'; // chez A
const UUID_B = '22222222-2222-4222-8222-222222222222'; // chez B
const UUID_MISSING = '33333333-3333-4333-8333-333333333333';

interface KindCase {
  kind: EntityKind;
  delegate: string;
  tenantField: string;
  ownId: string;
  otherId: string;
  missingId: string;
}

const KINDS: KindCase[] = [
  { kind: 'property', delegate: 'property', tenantField: 'tenantId', ownId: 'p-a', otherId: 'p-b', missingId: 'p-x' },
  {
    kind: 'lease',
    delegate: 'rentalLease',
    tenantField: 'tenant_id',
    ownId: UUID_A,
    otherId: UUID_B,
    missingId: UUID_MISSING
  },
  { kind: 'contact', delegate: 'crmContact', tenantField: 'tenantId', ownId: 'c-a', otherId: 'c-b', missingId: 'c-x' },
  { kind: 'owner', delegate: 'tenantClient', tenantField: 'tenantId', ownId: 'o-a', otherId: 'o-b', missingId: 'o-x' },
  {
    kind: 'tenantClient',
    delegate: 'tenantClient',
    tenantField: 'tenantId',
    ownId: 'tc-a',
    otherId: 'tc-b',
    missingId: 'tc-x'
  },
  {
    kind: 'vendor',
    delegate: 'maintenanceVendor',
    tenantField: 'tenant_id',
    ownId: UUID_A,
    otherId: UUID_B,
    missingId: UUID_MISSING
  },
  {
    kind: 'syndicate',
    delegate: 'syndicate',
    tenantField: 'tenantId',
    ownId: UUID_A,
    otherId: UUID_B,
    missingId: UUID_MISSING
  },
  {
    kind: 'coOwner',
    delegate: 'crmContact',
    tenantField: 'tenantId',
    ownId: 'co-a',
    otherId: 'co-b',
    missingId: 'co-x'
  },
  {
    kind: 'maintenanceTicket',
    delegate: 'maintenanceTicket',
    tenantField: 'tenant_id',
    ownId: UUID_A,
    otherId: UUID_B,
    missingId: UUID_MISSING
  },
  { kind: 'user', delegate: 'membership', tenantField: 'tenantId', ownId: 'u-a', otherId: 'u-b', missingId: 'u-x' }
];

/** Ligne « en base » : le where doit nommer le bon tenantId ET le bon id, sinon rien. */
function seed(
  delegate: string,
  tenantField: string,
  rows: Array<{ id: string; tenant: string; data: Record<string, unknown> }>
) {
  const idField = delegate === 'membership' ? 'userId' : 'id';
  delegates[delegate].findFirst.mockImplementation(async ({ where }: any) => {
    const row = rows.find(r => where?.[idField] === r.id && where?.[tenantField] === r.tenant);
    return row ? { id: row.id, ...row.data } : null;
  });
}

const FIXTURES: Record<string, Record<string, unknown>> = {
  property: { title: 'Villa', internalReference: 'R1', address: 'Rue 1', propertyType: 'MAISON_VILLA' },
  rentalLease: { lease_number: 'B-1', property_id: 'p-a', primaryRenter: null, ownerClient: null, coRenters: [] },
  crmContact: { firstName: 'Awa', lastName: 'Traoré' },
  tenantClient: { clientType: 'OWNER', details: null, user: { fullName: 'Kofi', email: 'k@x.ci' } },
  maintenanceVendor: { name: 'Plombi' },
  syndicate: { name: 'Résidence' },
  maintenanceTicket: { title: 'Fuite', property_id: 'p-a', lease_id: null },
  membership: { user: { id: 'u-a', fullName: 'Admin', email: 'a@x.ci' } }
};

beforeEach(() => {
  jest.resetAllMocks();
  for (const d of Object.values(delegates)) {
    d.findFirst.mockResolvedValue(null);
    d.findMany.mockResolvedValue([]);
  }
});

describe('resolveEntity : isolation entre agences', () => {
  it.each(KINDS)('$kind : autre agence et inexistant = même NotFoundError', async c => {
    seed(c.delegate, c.tenantField, [
      { id: c.ownId, tenant: TENANT_A, data: FIXTURES[c.delegate] },
      { id: c.otherId, tenant: TENANT_B, data: FIXTURES[c.delegate] }
    ]);
    // coOwner : le contact doit posséder un lot de l'agence.
    delegates.syndicateLot.findMany.mockResolvedValue([
      { lotNumber: 'A1', syndicateId: UUID_A, syndicate: { name: 'R' } }
    ]);

    const otherAgency = await resolveEntity(TENANT_A, c.kind, c.otherId).catch(e => e);
    const missing = await resolveEntity(TENANT_A, c.kind, c.missingId).catch(e => e);

    expect(otherAgency).toBeInstanceOf(NotFoundError);
    expect(missing).toBeInstanceOf(NotFoundError);
    expect(otherAgency.message).toBe(missing.message);
    expect(otherAgency.statusCode).toBe(404);

    // Chez soi : trouvé, et la requête porte bien l'agence.
    const own = await resolveEntity(TENANT_A, c.kind, c.ownId);
    expect(own.kind).toBe(c.kind);
    for (const call of delegates[c.delegate].findFirst.mock.calls) {
      expect(call[0].where[c.tenantField]).toBe(TENANT_A);
      expect(call[0].select).toBeDefined();
    }
  });

  it("un identifiant mal formé pour une colonne uuid lève la même NotFoundError (pas d'erreur Prisma)", async () => {
    const reference = await resolveEntity(TENANT_A, 'lease', UUID_MISSING).catch(e => e);
    for (const kind of ['lease', 'vendor', 'syndicate', 'maintenanceTicket'] as EntityKind[]) {
      const error = await resolveEntity(TENANT_A, kind, 'pas-un-uuid').catch(e => e);
      expect(error).toBeInstanceOf(NotFoundError);
      expect(error.message).toBe(reference.message);
    }
    expect(delegates.rentalLease.findFirst).toHaveBeenCalledTimes(1); // seulement l'appel de référence
    expect(delegates.maintenanceVendor.findFirst).not.toHaveBeenCalled();
  });

  it('identifiant vide, non texte ou démesuré : NotFoundError, aucune requête', async () => {
    for (const bad of ['', '   ', 'x'.repeat(500), 42 as unknown as string, undefined as unknown as string]) {
      await expect(resolveEntity(TENANT_A, 'property', bad)).rejects.toBeInstanceOf(NotFoundError);
    }
    expect(delegates.property.findFirst).not.toHaveBeenCalled();
  });

  it('un propriétaire doit être un client de type OWNER ; un locataire/tenantClient non filtré par type', async () => {
    await resolveEntity(TENANT_A, 'owner', 'o-a').catch(() => undefined);
    expect(delegates.tenantClient.findFirst.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT_A,
      clientType: 'OWNER'
    });
    await resolveEntity(TENANT_A, 'tenantClient', 'tc-a').catch(() => undefined);
    expect(delegates.tenantClient.findFirst.mock.calls[1][0].where.clientType).toBeUndefined();
  });

  it("un utilisateur n'est résolu que s'il est membre ACTIF de l'agence, sans passwordHash", async () => {
    seed('membership', 'tenantId', [{ id: 'u-a', tenant: TENANT_A, data: FIXTURES.membership }]);
    const entity = await resolveEntity(TENANT_A, 'user', 'u-a');
    const where = delegates.membership.findFirst.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: TENANT_A, status: 'ACTIVE', userId: 'u-a' });
    expect(entity.record).toEqual({ id: 'u-a', fullName: 'Admin', email: 'a@x.ci' });
    expect(JSON.stringify(delegates.membership.findFirst.mock.calls[0][0].select)).not.toMatch(/passwordHash/);
  });

  it("coOwner : un contact de l'agence qui ne possède aucun lot est introuvable ; les lots sont filtrés par agence", async () => {
    seed('crmContact', 'tenantId', [{ id: 'co-a', tenant: TENANT_A, data: FIXTURES.crmContact }]);
    delegates.syndicateLot.findMany.mockResolvedValue([]);
    await expect(resolveEntity(TENANT_A, 'coOwner', 'co-a')).rejects.toBeInstanceOf(NotFoundError);
    expect(delegates.syndicateLot.findMany.mock.calls[0][0].where.syndicate).toEqual({ tenantId: TENANT_A });
  });

  it("le bail relit la fiche CRM du client DANS l'agence (crmContactId d'une autre agence ignoré)", async () => {
    delegates.rentalLease.findFirst.mockResolvedValue({
      id: UUID_A,
      property_id: 'p-a',
      primaryRenter: {
        id: 'tc',
        details: { crmContactId: 'crm-autre-agence' },
        user: { fullName: 'L', email: 'l@x.ci' }
      },
      ownerClient: null,
      coRenters: []
    });
    delegates.crmContact.findFirst.mockImplementation(async ({ where }: any) =>
      where.tenantId === TENANT_B ? { id: where.id } : null
    );
    const entity = await resolveEntity(TENANT_A, 'lease', UUID_A);
    expect(delegates.crmContact.findFirst.mock.calls[0][0].where).toEqual({
      id: 'crm-autre-agence',
      tenantId: TENANT_A
    });
    expect(entity.record.renterCrm).toBeNull();
  });
});

describe('listEntities', () => {
  it('borne limit (défaut 20, min 1, max 50) et search (100 caractères, insensible à la casse)', async () => {
    await listEntities(TENANT_A, 'property', {});
    expect(delegates.property.findMany.mock.calls[0][0].take).toBe(20);
    await listEntities(TENANT_A, 'property', { limit: 9999 });
    expect(delegates.property.findMany.mock.calls[1][0].take).toBe(50);
    await listEntities(TENANT_A, 'property', { limit: -3 });
    expect(delegates.property.findMany.mock.calls[2][0].take).toBe(1);
    await listEntities(TENANT_A, 'property', { limit: Number.NaN });
    expect(delegates.property.findMany.mock.calls[3][0].take).toBe(20);

    await listEntities(TENANT_A, 'property', { search: `  ${'a'.repeat(300)}  ` });
    const search = delegates.property.findMany.mock.calls[4][0].where.OR[0].title;
    expect(search.contains).toHaveLength(100);
    expect(search.mode).toBe('insensitive');

    await listEntities(TENANT_A, 'property', { search: '   ' });
    expect(delegates.property.findMany.mock.calls[5][0].where.OR).toBeUndefined();
  });

  it.each(KINDS.filter(c => c.kind !== 'coOwner'))('$kind : la requête de liste filtre par agence', async c => {
    await listEntities(TENANT_A, c.kind, { search: 'a' });
    const call = delegates[c.delegate].findMany.mock.calls[0][0];
    const tenantValue = c.kind === 'user' ? call.where.tenantId : call.where[c.tenantField];
    expect(tenantValue).toBe(TENANT_A);
    expect(call.take).toBe(20);
  });

  it("coOwner : fiches CRM de l'agence propriétaires de lots de l'agence", async () => {
    await listEntities(TENANT_A, 'coOwner', {});
    const where = delegates.crmContact.findMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe(TENANT_A);
    expect(JSON.stringify(where)).toContain(`"syndicate":{"tenantId":"${TENANT_A}"}`);
  });

  it('user : membres ACTIFS seulement, select explicite sans passwordHash', async () => {
    delegates.membership.findMany.mockResolvedValue([{ user: { id: 'u1', fullName: 'Awa', email: 'a@x.ci' } }]);
    const result = await listEntities(TENANT_A, 'user', {});
    const call = delegates.membership.findMany.mock.calls[0][0];
    expect(call.where).toMatchObject({ tenantId: TENANT_A, status: 'ACTIVE' });
    expect(JSON.stringify(call.select)).not.toMatch(/passwordHash/);
    expect(result.items).toEqual([{ id: 'u1', label: 'Awa', sublabel: 'a@x.ci' }]);
  });

  it("lease et ticket : propertyId / leaseId sont vérifiés dans l'agence, sinon NotFoundError", async () => {
    delegates.property.findFirst.mockResolvedValue(null);
    await expect(listEntities(TENANT_A, 'lease', { propertyId: 'p-b' })).rejects.toBeInstanceOf(NotFoundError);
    expect(delegates.property.findFirst.mock.calls[0][0].where).toMatchObject({ id: 'p-b', tenantId: TENANT_A });
    expect(delegates.rentalLease.findMany).not.toHaveBeenCalled();

    delegates.rentalLease.findFirst.mockResolvedValue(null);
    await expect(listEntities(TENANT_A, 'maintenanceTicket', { leaseId: UUID_B })).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(delegates.rentalLease.findFirst.mock.calls[0][0].where).toEqual({ id: UUID_B, tenant_id: TENANT_A });
    await expect(listEntities(TENANT_A, 'maintenanceTicket', { leaseId: 'pas-un-uuid' })).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(delegates.maintenanceTicket.findMany).not.toHaveBeenCalled();
  });

  it('lease : propertyId vérifié puis appliqué ; libellé = n° de bail + locataire', async () => {
    delegates.property.findFirst.mockResolvedValue({ id: 'p-a' });
    delegates.rentalLease.findMany.mockResolvedValue([
      {
        id: UUID_A,
        lease_number: 'B-2026-001',
        status: 'ACTIVE',
        primaryRenter: { user: { fullName: 'Awa Traoré', email: 'a@x.ci' } },
        property: { title: 'Villa Cocody' }
      }
    ]);
    const result = await listEntities(TENANT_A, 'lease', { propertyId: 'p-a' });
    expect(delegates.rentalLease.findMany.mock.calls[0][0].where).toMatchObject({
      tenant_id: TENANT_A,
      property_id: 'p-a'
    });
    expect(result.items).toEqual([{ id: UUID_A, label: 'B-2026-001 — Awa Traoré', sublabel: 'Villa Cocody · Actif' }]);
  });

  describe('owner / tenantClient filtrés par bail (leaseId)', () => {
    const lease = {
      primary_renter_client_id: 'tc-locataire',
      owner_client_id: 'tc-bailleur',
      coRenters: [{ renter_client_id: 'tc-co' }]
    };
    const clientRows = [{ id: 'tc-locataire', clientType: 'TENANT', user: { fullName: 'Awa', email: 'a@x.ci' } }];

    it('tenantClient : liste restreinte au locataire principal, au bailleur et aux colocataires du bail', async () => {
      delegates.rentalLease.findFirst.mockResolvedValue(lease); // appartenance puis lecture des parties
      delegates.tenantClient.findMany.mockResolvedValue(clientRows);
      const result = await listEntities(TENANT_A, 'tenantClient', { leaseId: UUID_A });
      expect(delegates.rentalLease.findFirst.mock.calls[1][0].where).toEqual({ id: UUID_A, tenant_id: TENANT_A });
      const where = delegates.tenantClient.findMany.mock.calls[0][0].where;
      expect(where.tenantId).toBe(TENANT_A);
      expect(where.id).toEqual({ in: ['tc-locataire', 'tc-bailleur', 'tc-co'] });
      expect(where.clientType).toBeUndefined();
      expect(result.items).toHaveLength(1);
    });

    it('owner : seulement le bailleur du bail, parmi les propriétaires de l’agence', async () => {
      delegates.rentalLease.findFirst.mockResolvedValue(lease);
      await listEntities(TENANT_A, 'owner', { leaseId: UUID_A });
      const where = delegates.tenantClient.findMany.mock.calls[0][0].where;
      expect(where).toMatchObject({ tenantId: TENANT_A, clientType: 'OWNER', id: { in: ['tc-bailleur'] } });
    });

    it('owner : un bail sans bailleur ne restreint pas la liste des propriétaires', async () => {
      delegates.rentalLease.findFirst.mockResolvedValue({ ...lease, owner_client_id: null });
      await listEntities(TENANT_A, 'owner', { leaseId: UUID_A });
      const where = delegates.tenantClient.findMany.mock.calls[0][0].where;
      expect(where.id).toBeUndefined();
      expect(where).toMatchObject({ tenantId: TENANT_A, clientType: 'OWNER' });
    });

    it.each(['owner', 'tenantClient'] as const)(
      '%s : bail d’une autre agence → NotFoundError, aucune liste lue',
      async kind => {
        delegates.rentalLease.findFirst.mockImplementation(async ({ where }: any) =>
          where.tenant_id === TENANT_B ? { id: where.id } : null
        );
        await expect(listEntities(TENANT_A, kind, { leaseId: UUID_B })).rejects.toBeInstanceOf(NotFoundError);
        expect(delegates.tenantClient.findMany).not.toHaveBeenCalled();
      }
    );
  });

  it('sans agence : BadRequestError, aucune requête', async () => {
    await expect(listEntities('', 'property', {})).rejects.toBeInstanceOf(BadRequestError);
    expect(delegates.property.findMany).not.toHaveBeenCalled();
  });
});

describe('resolveEntities', () => {
  const def = (steps: any[]): DocumentDefinition =>
    ({
      key: 'k',
      categoryKey: 'c',
      label: 'L',
      description: '',
      keywords: [],
      requiredPermission: 'P',
      formats: ['pdf'],
      source: 'engine',
      steps,
      template: { title: 't', sections: [] }
    }) as DocumentDefinition;

  const steps = [
    { kind: 'entity', key: 'property', entity: 'property', label: 'Bien', required: true },
    { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: false, dependsOn: 'property' }
  ];

  function seedPropertyAndLease(leasePropertyId: string) {
    delegates.property.findFirst.mockResolvedValue({ id: 'p-a', title: 'Villa' });
    delegates.rentalLease.findFirst.mockResolvedValue({
      id: UUID_A,
      property_id: leasePropertyId,
      primary_renter_client_id: 'tc',
      primaryRenter: null,
      ownerClient: null,
      coRenters: []
    });
  }

  it('résout chaque étape renseignée par sa clé', async () => {
    seedPropertyAndLease('p-a');
    const resolved = await resolveEntities(TENANT_A, def(steps), { property: 'p-a', lease: UUID_A });
    expect(Object.keys(resolved)).toEqual(['property', 'lease']);
    expect(resolved.lease.kind).toBe('lease');
  });

  it("bail d'un autre bien : BadRequestError « Ces éléments ne sont pas liés entre eux. »", async () => {
    seedPropertyAndLease('p-autre');
    const error = await resolveEntities(TENANT_A, def(steps), { property: 'p-a', lease: UUID_A }).catch(e => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toBe('Ces éléments ne sont pas liés entre eux.');
  });

  it('étape facultative vide ou clé inconnue : ignorées sans requête', async () => {
    delegates.property.findFirst.mockResolvedValue({ id: 'p-a' });
    const resolved = await resolveEntities(TENANT_A, def(steps), { property: 'p-a', lease: '  ', inconnue: 'x' });
    expect(Object.keys(resolved)).toEqual(['property']);
    expect(delegates.rentalLease.findFirst).not.toHaveBeenCalled();
  });

  it("une étape d'une autre agence fait échouer toute la résolution en NotFoundError", async () => {
    delegates.property.findFirst.mockResolvedValue(null);
    await expect(resolveEntities(TENANT_A, def(steps), { property: 'p-b' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('ticket rattaché à un autre bail : BadRequestError', async () => {
    delegates.rentalLease.findFirst.mockResolvedValue({
      id: UUID_A,
      property_id: 'p-a',
      primaryRenter: null,
      ownerClient: null,
      coRenters: []
    });
    delegates.maintenanceTicket.findFirst.mockResolvedValue({ id: UUID_B, property_id: 'p-a', lease_id: UUID_MISSING });
    const ticketSteps = [
      { kind: 'entity', key: 'lease', entity: 'lease', label: 'Bail', required: true },
      {
        kind: 'entity',
        key: 'ticket',
        entity: 'maintenanceTicket',
        label: 'Ticket',
        required: true,
        dependsOn: 'lease'
      }
    ];
    await expect(resolveEntities(TENANT_A, def(ticketSteps), { lease: UUID_A, ticket: UUID_B })).rejects.toBeInstanceOf(
      BadRequestError
    );
  });
});
