/**
 * ImmoCopilot — `find_records` : étanchéité entre agences, droits et modules
 * par type, échappement des jokers, sortie sans donnée sensible, taille.
 */
const MODELS = [
  'property',
  'rentalLease',
  'crmContact',
  'syndicate',
  'syndicateLot',
  'constructionSite',
  'saleMandate',
  'propertyMandate',
  'supplier',
  'supplierInvoice',
  'syndicProviderInvoice',
  'membership',
  'asset'
] as const;

const mockPrisma: Record<string, { findMany: jest.Mock }> = {};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
const mockEnforcement = jest.fn(() => 'off');
jest.mock('../../src/lib/subscription/enforcement', () => ({
  getSubscriptionEnforcement: () => mockEnforcement()
}));
const mockEntitlements = jest.fn();
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...args: unknown[]) => mockEntitlements(...args)
}));

import { ForbiddenError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext } from '../../src/lib/ai/contracts';
import { FIND_RECORD_TYPES, findRecordsTool, type FindRecordType } from '../../src/lib/ai/tools/find-records';
import { MAX_MODEL_RESULT_BYTES } from '../../src/lib/ai/tools/tool-utils';

const TENANT = 'tenant-a';

const PERMISSION_OF: Record<FindRecordType, string> = {
  property: 'PROPERTIES_VIEW',
  lease: 'RENTAL_LEASES_VIEW',
  contact: 'CRM_CONTACTS_VIEW',
  owner: 'CRM_CONTACTS_VIEW',
  renter: 'CRM_CONTACTS_VIEW',
  syndicate: 'SYNDIC_VIEW',
  syndicate_lot: 'SYNDIC_VIEW',
  construction_site: 'FINANCE_ACCOUNTS_READ',
  sale_mandate: 'CRM_DEALS_VIEW',
  management_mandate: 'PROPERTIES_VIEW',
  supplier: 'FINANCE_ACCOUNTS_READ',
  supplier_invoice: 'FINANCE_ACCOUNTS_READ',
  syndic_invoice: 'SYNDIC_VIEW',
  collaborator: 'USERS_VIEW',
  asset: 'PATRIMOINE_PERSONAL_VIEW'
};

const MODEL_OF: Record<FindRecordType, (typeof MODELS)[number]> = {
  property: 'property',
  lease: 'rentalLease',
  contact: 'crmContact',
  owner: 'crmContact',
  renter: 'crmContact',
  syndicate: 'syndicate',
  syndicate_lot: 'syndicateLot',
  construction_site: 'constructionSite',
  sale_mandate: 'saleMandate',
  management_mandate: 'propertyMandate',
  supplier: 'supplier',
  supplier_invoice: 'supplierInvoice',
  syndic_invoice: 'syndicProviderInvoice',
  collaborator: 'membership',
  asset: 'asset'
};

const ALL_PERMS = [...new Set(Object.values(PERMISSION_OF))];

const ctx = (perms: string[] = ALL_PERMS): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

interface Item {
  type: string;
  id: string;
  label: string;
  href?: string;
  [key: string]: unknown;
}
interface Result {
  items: Item[];
  truncated: boolean;
  moreTypes: string[];
  skipped?: string[];
}

const run = async (input: { q: string; types?: FindRecordType[] }, context = ctx()) =>
  (await findRecordsTool.execute(input, context)).modelResult as unknown as Result;

/** Ligne « bavarde » : porte aussi des champs sensibles que l'outil ne doit jamais recopier. */
const row = (id: string) => ({
  id,
  title: 'Villa Palmiers',
  internalReference: 'BIEN-1',
  lease_number: 'L-00012',
  property_id: 'property-1',
  primary_renter_client_id: 'client-1',
  firstName: 'Marie',
  lastName: 'Kouassi',
  legalName: null,
  contactType: 'PERSON',
  name: 'Résidence',
  lotNumber: 'A12',
  syndicate: { id: 'syndicate-1', name: 'Résidence' },
  year: 2026,
  sequence: 7,
  property: { id: 'property-1', title: 'Villa Palmiers' },
  primaryRenter: { user: { fullName: 'Marie Kouassi', email: 'secret@example.com' } },
  owner: { fullName: 'Awa Koné', email: 'secret@example.com' },
  reference: 'F-001',
  supplier: { id: 'supplier-1', name: 'Ciments', contactPhone: '+2250700000000' },
  number: 'FP-9',
  label: 'Ascenseur',
  syndicateId: 'syndicate-1',
  providerId: 'provider-1',
  user: { id, fullName: 'Marie Kouassi', email: 'secret@example.com' },
  email: 'secret@example.com',
  phonePrimary: '+2250700000000',
  identityDocumentNumber: 'CNI-123456',
  rent_amount: 987654,
  amount: 987654
});

beforeEach(() => {
  jest.clearAllMocks();
  mockEnforcement.mockReturnValue('off');
  for (const model of MODELS) mockPrisma[model] = { findMany: jest.fn().mockResolvedValue([row(`${model}-1`)]) };
});

const calledModels = () => MODELS.filter(model => mockPrisma[model].findMany.mock.calls.length > 0);

describe('entrée', () => {
  it('exige un q utile et une liste de types fermée', () => {
    const schema = findRecordsTool.inputSchema;
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ q: '  ' }).success).toBe(false);
    expect(schema.safeParse({ q: '%_' }).success).toBe(false);
    expect(schema.safeParse({ q: '7' }).success).toBe(true);
    expect(schema.safeParse({ q: 'x'.repeat(101) }).success).toBe(false);
    expect(schema.safeParse({ q: 'a', types: ['user'] }).success).toBe(false);
    expect(schema.safeParse({ q: 'a', tenantId: 'tenant-b' }).success).toBe(false);
  });
});

describe('étanchéité entre agences', () => {
  it.each(FIND_RECORD_TYPES)('%s : la requête est filtrée par l’agence de la session', async type => {
    await run({ q: 'Kouassi', types: [type] });
    expect(calledModels()).toEqual([MODEL_OF[type]]);
    const { where } = mockPrisma[MODEL_OF[type]].findMany.mock.calls[0][0];
    if (type === 'lease') expect(where.tenant_id).toBe(TENANT);
    else if (type === 'property') {
      for (const branch of where.OR) expect(JSON.stringify(branch)).toContain(`"tenantId":"${TENANT}"`);
    } else if (type === 'syndicate_lot') expect(where.syndicate.tenantId).toBe(TENANT);
    else expect(where.tenantId).toBe(TENANT);
    // Toute mention d'une agence dans la requête, relations comprises, est celle de la session.
    const mentions = JSON.stringify(where).match(/"(tenantId|tenant_id)":"[^"]*"/g) ?? [];
    expect(mentions.length).toBeGreaterThan(0);
    for (const mention of mentions) expect(mention).toContain(`"${TENANT}"`);
  });
});

/** Évalue un `where` Prisma (le sous-ensemble employé par l'outil) sur une ligne en mémoire. */
function matches(row: any, where: any): boolean {
  return Object.entries<any>(where).every(([key, filter]) => {
    if (filter === undefined) return true;
    if (key === 'AND') return filter.every((f: any) => matches(row, f));
    if (key === 'OR') return filter.some((f: any) => matches(row, f));
    const value = row?.[key];
    if (filter === null || typeof filter !== 'object') return (value ?? null) === filter;
    if ('contains' in filter) {
      const needle = filter.contains.replace(/\\(.)/g, '$1').toLowerCase();
      return typeof value === 'string' && value.toLowerCase().includes(needle);
    }
    if ('equals' in filter) return String(value).toLowerCase() === String(filter.equals).toLowerCase();
    if ('not' in filter) return value !== filter.not;
    if ('some' in filter) return value.some((item: any) => matches(item, filter.some));
    if ('none' in filter) return !value.some((item: any) => matches(item, filter.none));
    return value != null && matches(value, filter);
  });
}

describe('périmètre des biens, deux agences', () => {
  const OTHER = 'tenant-b';
  const mandate = (tenantId: string, isActive = true) => ({ tenantId, isActive });
  const property = (
    id: string,
    ownershipType: string,
    tenantId: string | null,
    mandates: ReturnType<typeof mandate>[] = [],
    status = 'AVAILABLE'
  ) => ({
    id,
    title: `Villa ${id}`,
    internalReference: `REF-${id}`,
    address: '',
    ownershipType,
    tenantId,
    mandates,
    status
  });

  const allowed = [
    property('a-propre', 'TENANT', TENANT),
    property('a-client-mandat', 'CLIENT', TENANT, [mandate(TENANT)]),
    property('sans-agence-mandat', 'CLIENT', null, [mandate(TENANT)]),
    property('a-client-sans-mandat', 'CLIENT', TENANT)
  ];
  const hidden = [
    property('b-propre', 'TENANT', OTHER),
    property('b-client', 'CLIENT', OTHER, [mandate(OTHER)]),
    property('b-client-mandat-a', 'CLIENT', OTHER, [mandate(TENANT)]),
    property('public', 'PUBLIC', null),
    property('sans-agence-sans-mandat', 'CLIENT', null),
    property('a-client-revoque', 'CLIENT', TENANT, [mandate(TENANT, false)]),
    property('sans-agence-revoque', 'CLIENT', null, [mandate(TENANT, false)]),
    property('a-archive', 'TENANT', TENANT, [], 'ARCHIVED')
  ];
  const all = [...allowed, ...hidden];
  const byId = (id: string) => all.find(p => p.id === id)!;

  const fake = (model: (typeof MODELS)[number], rows: any[]) =>
    mockPrisma[model].findMany.mockImplementation(({ where, take }) =>
      Promise.resolve(rows.filter(r => matches(r, where)).slice(0, take))
    );
  const ids = async (q: string, type: FindRecordType) => (await run({ q, types: [type] })).items.map(i => i.id);

  it('biens : seuls les cas permis sortent', async () => {
    fake('property', all);
    for (const p of allowed) expect(await ids(p.internalReference, 'property')).toEqual([p.id]);
    for (const p of hidden) expect(await ids(p.internalReference, 'property')).toEqual([]);
  });

  it('bail : le numéro suffit toujours, le titre retrouve le bien de l’agence, jamais l’autre agence', async () => {
    const lease = (id: string, tenant_id: string, propertyId: string) => ({
      ...row(id),
      tenant_id,
      lease_number: `L-${id}`,
      property: byId(propertyId),
      primaryRenter: null
    });
    fake('rentalLease', [
      lease('archive', TENANT, 'a-archive'),
      lease('revoque', TENANT, 'a-client-revoque'),
      lease('actif', TENANT, 'a-propre'),
      lease('bien-b', TENANT, 'b-propre'),
      lease('etranger', OTHER, 'a-archive')
    ]);
    for (const id of ['archive', 'revoque', 'actif']) expect(await ids(`L-${id}`, 'lease')).toEqual([id]);
    expect(await ids('L-etranger', 'lease')).toEqual([]);
    expect(await ids('a-propre', 'lease')).toEqual(['actif']);
    // Ancien locataire : bien archivé ou mandat révoqué, rattaché à l'agence.
    expect(await ids('a-archive', 'lease')).toEqual(['archive']);
    expect(await ids('a-client-revoque', 'lease')).toEqual(['revoque']);
    // Le titre d'un bien d'une autre agence ne sert jamais.
    expect(await ids('b-propre', 'lease')).toEqual([]);
  });

  it('lot : trouvable par son numéro et par son bien archivé, jamais par le bien d’une autre agence', async () => {
    const lot = (id: string, lotNumber: string, tenantId: string, propertyId: string) => ({
      id,
      lotNumber,
      syndicate: { id: `s-${id}`, name: 'Résidence', tenantId, status: 'ACTIVE' },
      property: byId(propertyId)
    });
    fake('syndicateLot', [
      lot('lot-1', 'A12', TENANT, 'a-archive'),
      lot('lot-2', 'A13', TENANT, 'a-client-revoque'),
      lot('lot-3', 'A14', TENANT, 'b-propre'),
      lot('lot-4', 'A15', OTHER, 'a-archive')
    ]);
    expect(await ids('A12', 'syndicate_lot')).toEqual(['lot-1']);
    expect(await ids('a-archive', 'syndicate_lot')).toEqual(['lot-1']);
    expect(await ids('a-client-revoque', 'syndicate_lot')).toEqual(['lot-2']);
    expect(await ids('b-propre', 'syndicate_lot')).toEqual([]);
  });

  it('la fiche « bien » garde le périmètre strict', async () => {
    fake('property', all);
    expect(await ids('REF-a-archive', 'property')).toEqual([]);
    expect(await ids('REF-a-client-revoque', 'property')).toEqual([]);
  });

  it('chantier : trouvable par son nom, la référence du bien suit le périmètre', async () => {
    fake('constructionSite', [
      { id: 'c-1', tenantId: TENANT, name: 'Riviera', zone: null, property: byId('a-archive') },
      { id: 'c-2', tenantId: TENANT, name: 'Plateau', zone: null, property: byId('sans-agence-mandat') }
    ]);
    expect(await ids('Riviera', 'construction_site')).toEqual(['c-1']);
    expect(await ids('REF-a-archive', 'construction_site')).toEqual([]);
    expect(await ids('REF-sans-agence-mandat', 'construction_site')).toEqual(['c-2']);
  });

  it('mandat de vente : le numéro suffit, le bien d’une autre agence ne sort jamais', async () => {
    const sale = (id: string, sequence: number, propertyId: string) => ({
      id,
      tenantId: TENANT,
      year: 2026,
      sequence,
      property: byId(propertyId)
    });
    fake('saleMandate', [sale('v-1', 1, 'a-archive'), sale('v-2', 2, 'b-propre')]);
    expect(await ids('MV-2026-0001', 'sale_mandate')).toEqual(['v-1']);
    expect(await ids('a-archive', 'sale_mandate')).toEqual([]);
    expect(await ids('MV-2026-0002', 'sale_mandate')).toEqual([]);
  });

  it('mandat de gestion : actifs seulement', async () => {
    const management = (id: string, propertyId: string, isActive: boolean) => ({
      id,
      tenantId: TENANT,
      isActive,
      property: byId(propertyId),
      owner: { fullName: 'Awa Koné' }
    });
    fake('propertyMandate', [
      management('g-actif', 'sans-agence-mandat', true),
      management('g-revoque', 'sans-agence-revoque', false)
    ]);
    expect(await ids('Koné', 'management_mandate')).toEqual(['g-actif']);
    expect(await ids('sans-agence-mandat', 'management_mandate')).toEqual(['g-actif']);
    expect(await ids('sans-agence-revoque', 'management_mandate')).toEqual([]);
  });

  it('factures de prestataires : copropriété en liquidation exclue', async () => {
    const invoice = (id: string, status: string) => ({
      ...row(id),
      tenantId: TENANT,
      number: `FP-${id}`,
      syndicate: { tenantId: TENANT, status },
      provider: { tenantId: TENANT, name: 'Otis' }
    });
    fake('syndicProviderInvoice', [invoice('ok', 'ACTIVE'), invoice('liq', 'IN_LIQUIDATION')]);
    expect(await ids('Otis', 'syndic_invoice')).toEqual(['ok']);
  });
});

describe('permissions', () => {
  // PROPERTIES_VIEW est le socle de l'outil (refus global ci-dessous) : ses types ne sont pas retirables seuls.
  const removable = FIND_RECORD_TYPES.filter(type => PERMISSION_OF[type] !== 'PROPERTIES_VIEW');

  it.each(removable)('%s sans sa permission : modèle jamais interrogé, type signalé', async type => {
    const context = ctx(ALL_PERMS.filter(p => p !== PERMISSION_OF[type]));
    const result = await run({ q: 'Kouassi', types: [type] }, context);
    expect(result.items).toEqual([]);
    expect(result.skipped).toEqual([type]);
    expect(calledModels()).toEqual([]);
  });

  it('sans PROPERTIES_VIEW : refus avant tout accès base', async () => {
    await expect(run({ q: 'x' }, ctx(['CRM_CONTACTS_VIEW']))).rejects.toBeInstanceOf(ForbiddenError);
    expect(calledModels()).toEqual([]);
  });

  it('sans filtre : seuls les types permis, sans liste skipped', async () => {
    const result = await run({ q: 'Villa' }, ctx(['PROPERTIES_VIEW']));
    expect(calledModels()).toEqual(['property', 'propertyMandate']);
    expect(result.skipped).toBeUndefined();
  });

  it('les actifs personnels exigent PATRIMOINE_PERSONAL_VIEW', async () => {
    await run({ q: 'Terrain' }, ctx(ALL_PERMS.filter(p => p !== 'PATRIMOINE_PERSONAL_VIEW')));
    expect(mockPrisma.asset.findMany).not.toHaveBeenCalled();
  });
});

describe('modules d’abonnement', () => {
  const only = (moduleKey: string) => ({ moduleAccess: { [moduleKey]: 'FULL' }, readOnly: false });

  it('en enforce, un module non compris n’est pas interrogé', async () => {
    mockEnforcement.mockReturnValue('enforce');
    mockEntitlements.mockResolvedValue(only('MODULE_SYNDIC'));
    const result = await run({ q: 'Villa', types: ['syndicate', 'lease', 'construction_site', 'asset'] });
    expect(calledModels()).toEqual(['syndicate']);
    expect(result.skipped).toEqual(['lease', 'construction_site', 'asset']);
  });

  it('en warn, aucun filtre de module', async () => {
    mockEnforcement.mockReturnValue('warn');
    await run({ q: 'Villa', types: ['lease'] });
    expect(mockEntitlements).not.toHaveBeenCalled();
    expect(mockPrisma.rentalLease.findMany).toHaveBeenCalled();
  });

  it('droits illisibles : échoue fermé', async () => {
    mockEnforcement.mockReturnValue('enforce');
    mockEntitlements.mockRejectedValue(new Error('panne'));
    await expect(run({ q: 'Villa' })).rejects.toMatchObject({ statusCode: 503 });
    expect(calledModels()).toEqual([]);
  });
});

describe('recherche', () => {
  const whereOf = (model: string) => mockPrisma[model].findMany.mock.calls[0][0].where;

  it('échappe % et _', async () => {
    await run({ q: 'lot_7%', types: ['property'] });
    expect(whereOf('property').AND[0].OR[0].title.contains).toBe('lot\\_7\\%');
  });

  it('plusieurs mots : chacun doit correspondre', async () => {
    await run({ q: 'Kouassi Marie', types: ['contact'] });
    const { AND } = whereOf('crmContact');
    expect(AND).toHaveLength(2);
    expect(AND[1].OR).toContainEqual({ firstName: { contains: 'Marie', mode: 'insensitive' } });
  });

  it.each([
    ['lot A12', 'A12'],
    ['chantier Riviera', 'Riviera'],
    ['le bail de l’immeuble', 'immeuble'],
    ["facture d'Orange", 'Orange'],
    ['contact', 'contact']
  ])('les mots de nature et les élisions sont ignorés : « %s »', async (q, word) => {
    await run({ q, types: ['property'] });
    const { AND } = whereOf('property');
    expect(AND).toHaveLength(1);
    expect(AND[0].OR[0].title.contains).toBe(word);
  });

  it('« mandat MV-AAAA-NNNN » reste cherché par son numéro', async () => {
    await run({ q: 'mandat MV-2026-0007', types: ['sale_mandate'] });
    expect(whereOf('saleMandate')).toMatchObject({ year: 2026, sequence: 7 });
  });

  it('un téléphone est cherché tel quel, collé et groupé par paires', async () => {
    await run({ q: '07.08.09.10.11', types: ['contact'] });
    const { AND } = whereOf('crmContact');
    expect(AND).toHaveLength(1);
    const phones = AND[0].OR.map((c: { phonePrimary?: { contains: string } }) => c.phonePrimary?.contains).filter(
      Boolean
    );
    expect(phones).toEqual(['07.08.09.10.11', '0708091011', '07 08 09 10 11']);
  });

  it('un numéro de mandat MV-AAAA-NNNN se cherche par année et séquence', async () => {
    await run({ q: 'MV-2026-0007', types: ['sale_mandate'] });
    expect(whereOf('saleMandate')).toMatchObject({ tenantId: TENANT, year: 2026, sequence: 7 });
  });

  it('les propriétaires sont filtrés par rôle actif de l’agence', async () => {
    await run({ q: 'Kouassi', types: ['owner'] });
    expect(whereOf('crmContact').roles).toEqual({
      some: { tenantId: TENANT, active: true, role: { in: ['PROPRIETAIRE'] } }
    });
  });
});

describe('sortie', () => {
  it('liens de fiche, parents et aucune donnée sensible', async () => {
    const context = ctx();
    const result = await run({ q: 'Kouassi', types: ['lease', 'syndicate_lot', 'collaborator'] }, context);
    expect(result.items.map(item => item.href)).toEqual([
      '/tenant/tenant-a/rental/leases/rentalLease-1',
      '/tenant/tenant-a/syndics/syndicate-1/lots',
      '/tenant/tenant-a/collaborators/membership-1'
    ]);
    expect(result.items[1].syndicateId).toBe('syndicate-1');
    expect([...context.seenLeaseIds]).toEqual(['rentalLease-1']);

    const all = JSON.stringify(await run({ q: 'Kouassi' }));
    for (const leak of ['secret@example.com', '+2250700000000', 'CNI-123456', '987654']) {
      expect(all).not.toContain(leak);
    }
  });

  it('les collaborateurs sont des membres actifs, lus par un select sur User', async () => {
    await run({ q: 'Marie', types: ['collaborator'] });
    const args = mockPrisma.membership.findMany.mock.calls[0][0];
    expect(args.where.status).toBe('ACTIVE');
    expect(args.include).toBeUndefined();
    expect(args.select).toEqual({ user: { select: { id: true, fullName: true } } });
  });

  it('signale qu’il y en a d’autres', async () => {
    mockPrisma.property.findMany.mockResolvedValue(Array.from({ length: 6 }, (_, i) => row(`p-${i}`)));
    const result = await run({ q: 'Villa', types: ['property'] });
    expect(result.items).toHaveLength(5);
    expect(result).toMatchObject({ truncated: true, moreTypes: ['property'] });
  });

  it('reste sous le plafond sans faire disparaître un type', async () => {
    const long = 'é'.repeat(300);
    for (const model of MODELS) {
      mockPrisma[model].findMany.mockResolvedValue(
        Array.from({ length: 6 }, (_, i) => ({
          ...row(`${model}-${i}`),
          title: long,
          name: long,
          label: long,
          lastName: long,
          lotNumber: long,
          user: { id: `u-${i}`, fullName: long }
        }))
      );
    }
    const result = await run({ q: 'é' });
    expect(Buffer.byteLength(JSON.stringify(result), 'utf8')).toBeLessThanOrEqual(MAX_MODEL_RESULT_BYTES);
    expect(new Set(result.items.map(item => item.type)).size).toBe(FIND_RECORD_TYPES.length - 2);
    expect(result.truncated).toBe(true);
  });
});
