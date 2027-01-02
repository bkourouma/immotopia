/**
 * Outils de listing de personnes de l'assistant (list_contacts, list_owners,
 * list_renters, list_co_owners, list_users) : Prisma est entièrement simulé.
 */
const mockPrisma = {
  crmContact: { findMany: jest.fn(), count: jest.fn() },
  membership: { findMany: jest.fn(), count: jest.fn() },
  userRole: { findMany: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { ForbiddenError } from '../../src/middleware/error-middleware';
import type { CopilotToolContext, CopilotToolDefinition } from '../../src/lib/ai/contracts';
import {
  listCoOwnersTool,
  listContactsTool,
  listOwnersTool,
  listRentersTool,
  listUsersTool
} from '../../src/lib/ai/tools/list-people';

const TENANT = 'tenant-a';

const ctx = (perms: string[]): CopilotToolContext => ({
  tenantId: TENANT,
  userId: 'user-1',
  permissions: new Set(perms),
  requestId: 'req-1',
  conversationId: 'conv-1',
  signal: new AbortController().signal,
  seenLeaseIds: new Set()
});

const contactRow = (n: number) => ({
  id: 'c' + n,
  firstName: 'Awa' + n,
  lastName: 'Koné',
  legalName: null,
  contactType: 'PERSON',
  status: 'ACTIVE_CLIENT',
  roles: [{ role: 'PROPRIETAIRE' }],
  _count: { lotOwnerProfiles: 2 }
});

const membershipRow = (n: number) => ({
  id: 'm' + n,
  status: 'ACTIVE',
  user: { id: 'u' + n, fullName: 'Collab ' + n }
});

interface Case {
  tool: CopilotToolDefinition;
  perm: string;
  feature: string;
  model: 'crmContact' | 'membership';
}

const cases: Case[] = [
  { tool: listContactsTool, perm: 'CRM_CONTACTS_VIEW', feature: 'CORE', model: 'crmContact' },
  { tool: listOwnersTool, perm: 'CRM_CONTACTS_VIEW', feature: 'CORE', model: 'crmContact' },
  { tool: listRentersTool, perm: 'CRM_CONTACTS_VIEW', feature: 'CORE', model: 'crmContact' },
  { tool: listCoOwnersTool, perm: 'SYNDIC_VIEW', feature: 'SYNDIC', model: 'crmContact' },
  { tool: listUsersTool, perm: 'USERS_VIEW', feature: 'CORE', model: 'membership' }
];

const rowsFor = (c: Case, n: number) =>
  Array.from({ length: n }, (_, i) => (c.model === 'crmContact' ? contactRow(i + 1) : membershipRow(i + 1)));

function arrange(c: Case, rows: number, total: number) {
  mockPrisma[c.model].findMany.mockResolvedValue(rowsFor(c, rows));
  mockPrisma[c.model].count.mockResolvedValue(total);
}

const args = (c: Case) => mockPrisma[c.model].findMany.mock.calls[0][0];
const countArgs = (c: Case) => mockPrisma[c.model].count.mock.calls[0][0];

beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.userRole.findMany.mockResolvedValue([]);
});

describe.each(cases)('$tool.name', c => {
  const run = (input: Record<string, unknown> = {}) => c.tool.execute(c.tool.inputSchema.parse(input), ctx([c.perm]));

  it('(h) permission et feature attendues, kind read', () => {
    expect(c.tool.requiredPermission).toBe(c.perm);
    expect(c.tool.feature).toBe(c.feature);
    expect(c.tool.kind).toBe('read');
  });

  it('(a) sans q : pas de filtre texte, tenantId partout, total/truncated/nextOffset, artefact table', async () => {
    arrange(c, 10, 25);
    const res = await run();
    expect(args(c).where.tenantId).toBe(TENANT);
    expect(countArgs(c).where).toEqual(args(c).where);
    expect(args(c).where.AND).toBeUndefined();
    if (c.tool.name !== 'list_co_owners') expect(args(c).where.OR).toBeUndefined();
    expect(args(c).skip).toBe(0);
    expect(args(c).take).toBe(100);
    expect(res.modelResult).toMatchObject({ total: 25, count: 10, truncated: true, nextOffset: 10 });
    expect(res.uiEvent).toMatchObject({ type: 'artifact', artifact: { kind: 'table' } });
    const items = (res.modelResult as { items: Array<{ href: string }> }).items;
    expect(items[0].href).toContain('/tenant/' + TENANT + '/');
  });

  it('(a) dernière page : truncated false, nextOffset null ; liste vide sans artefact', async () => {
    arrange(c, 3, 3);
    const last = await run();
    expect(last.modelResult).toMatchObject({ total: 3, truncated: false, nextOffset: null });
    arrange(c, 0, 0);
    const empty = await run();
    expect(empty.uiEvent).toBeUndefined();
  });

  it('(b) avec q : filtre appliqué à findMany et count', async () => {
    arrange(c, 1, 1);
    await run({ q: 'kon' });
    const filter = JSON.stringify(args(c).where);
    expect(filter).toContain('kon');
    expect(countArgs(c).where).toEqual(args(c).where);
    expect(args(c).where.tenantId).toBe(TENANT);
    expect(filter).not.toMatch(/email/i);
  });

  it('(c) q vide accepté et équivaut à aucun filtre', async () => {
    arrange(c, 1, 1);
    await run({ q: '' });
    expect(args(c).where.AND).toBeUndefined();
    if (c.tool.name === 'list_users') expect(args(c).where.user).toBeUndefined();
  });

  it('(d) JSON schema sans minLength ni required', () => {
    const json = JSON.stringify(c.tool.jsonSchema);
    expect(json).not.toContain('minLength');
    expect(json).not.toContain('required');
    expect(c.tool.jsonSchema.additionalProperties).toBe(false);
    expect(c.tool.description).toContain('SANS q');
    expect(c.tool.inputSchema.safeParse({}).success).toBe(true);
    expect(c.tool.inputSchema.safeParse({ inconnu: 1 }).success).toBe(false);
  });

  it('(e) refus sans permission, sans aucun appel Prisma', async () => {
    await expect(c.tool.execute(c.tool.inputSchema.parse({}), ctx([]))).rejects.toBeInstanceOf(ForbiddenError);
    expect(mockPrisma[c.model].findMany).not.toHaveBeenCalled();
    expect(mockPrisma[c.model].count).not.toHaveBeenCalled();
  });

  it('(g) offset => skip, limit => take', async () => {
    arrange(c, 5, 30);
    const res = await run({ offset: 20, limit: 5 });
    expect(args(c).skip).toBe(20);
    expect(args(c).take).toBe(5);
    expect(res.modelResult).toMatchObject({ offset: 20, truncated: true, nextOffset: 25 });
  });

  it('ne sort ni e-mail ni téléphone', async () => {
    arrange(c, 2, 2);
    const res = await run();
    const json = JSON.stringify([res.modelResult, res.uiEvent]);
    expect(json).not.toMatch(/email|phone|passwordHash/i);
  });
});

describe('list_contacts / owners / renters / co_owners : rôles', () => {
  it('role LOCATAIRE couvre LOCATAIRE et TENANT, actifs, dans l’agence', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([]);
    mockPrisma.crmContact.count.mockResolvedValue(0);
    await listContactsTool.execute(
      listContactsTool.inputSchema.parse({ role: 'LOCATAIRE' }),
      ctx(['CRM_CONTACTS_VIEW'])
    );
    expect(mockPrisma.crmContact.findMany.mock.calls[0][0].where.roles).toEqual({
      some: { tenantId: TENANT, active: true, role: { in: ['LOCATAIRE', 'TENANT'] } }
    });
  });

  it('list_owners filtre PROPRIETAIRE, list_renters LOCATAIRE/TENANT', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([]);
    mockPrisma.crmContact.count.mockResolvedValue(0);
    await listOwnersTool.execute({}, ctx(['CRM_CONTACTS_VIEW']));
    await listRentersTool.execute({}, ctx(['CRM_CONTACTS_VIEW']));
    expect(mockPrisma.crmContact.findMany.mock.calls[0][0].where.roles.some.role.in).toEqual(['PROPRIETAIRE']);
    expect(mockPrisma.crmContact.findMany.mock.calls[1][0].where.roles.some.role.in).toEqual(['LOCATAIRE', 'TENANT']);
  });

  it('contacts : tri stable, société affichée par raison sociale, libellés', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([
      {
        ...contactRow(1),
        contactType: 'COMPANY',
        legalName: 'SCI Soleil',
        roles: [{ role: 'LOCATAIRE' }, { role: 'TENANT' }]
      }
    ]);
    mockPrisma.crmContact.count.mockResolvedValue(1);
    const res = await listContactsTool.execute({}, ctx(['CRM_CONTACTS_VIEW']));
    expect(mockPrisma.crmContact.findMany.mock.calls[0][0].orderBy).toEqual([
      { lastName: 'asc' },
      { firstName: 'asc' },
      { id: 'asc' }
    ]);
    const item = (res.modelResult as { items: Array<Record<string, unknown>> }).items[0];
    expect(item).toMatchObject({
      name: 'SCI Soleil',
      type: 'Société',
      roles: 'Locataire',
      href: '/tenant/tenant-a/crm/contacts/c1'
    });
  });

  it('co-owners : rôle OU profil de lot actif d’une copropriété de l’agence, count filtré', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([contactRow(1)]);
    mockPrisma.crmContact.count.mockResolvedValue(1);
    const res = await listCoOwnersTool.execute({}, ctx(['SYNDIC_VIEW']));
    const call = mockPrisma.crmContact.findMany.mock.calls[0][0];
    expect(call.where.OR).toEqual([
      { roles: { some: { tenantId: TENANT, active: true, role: { in: ['COPROPRIETAIRE', 'COOWNER'] } } } },
      {
        lotOwnerProfiles: {
          some: { isActive: true, lot: { syndicate: { tenantId: TENANT, status: { not: 'IN_LIQUIDATION' } } } }
        }
      }
    ]);
    expect(call.select._count.select.lotOwnerProfiles.where).toEqual({
      isActive: true,
      lot: { syndicate: { tenantId: TENANT, status: { not: 'IN_LIQUIDATION' } } }
    });
    expect((res.modelResult as { items: Array<Record<string, unknown>> }).items[0].activeLots).toBe(2);
  });
});

describe('list_users', () => {
  const perms = ['USERS_VIEW'];

  it('statut ACTIVE par défaut, statut explicite sinon', async () => {
    mockPrisma.membership.findMany.mockResolvedValue([]);
    mockPrisma.membership.count.mockResolvedValue(0);
    await listUsersTool.execute({}, ctx(perms));
    await listUsersTool.execute({ status: 'DISABLED' }, ctx(perms));
    expect(mockPrisma.membership.findMany.mock.calls[0][0].where.status).toBe('ACTIVE');
    expect(mockPrisma.membership.findMany.mock.calls[1][0].where.status).toBe('DISABLED');
  });

  it('(f) select explicite sans passwordHash/email ; résultat sans e-mail ; rôles limités à l’agence', async () => {
    mockPrisma.membership.findMany.mockResolvedValue([
      { ...membershipRow(1), user: { id: 'u1', fullName: 'Collab 1', email: 'secret@example.com', passwordHash: 'x' } }
    ]);
    mockPrisma.membership.count.mockResolvedValue(1);
    mockPrisma.userRole.findMany.mockResolvedValue([{ userId: 'u1', role: { name: 'Gestionnaire' } }]);
    const res = await listUsersTool.execute({ q: 'Col' }, ctx(perms));
    const call = mockPrisma.membership.findMany.mock.calls[0][0];
    expect(call.select).toEqual({ id: true, status: true, user: { select: { id: true, fullName: true } } });
    expect(JSON.stringify(call)).not.toMatch(/passwordHash|email|phone/i);
    expect(call.where.user.fullName.contains).toBe('Col');
    expect(call.orderBy).toEqual([{ user: { fullName: 'asc' } }, { id: 'asc' }]);
    expect(mockPrisma.userRole.findMany.mock.calls[0][0].where).toEqual({ tenantId: TENANT, userId: { in: ['u1'] } });
    const json = JSON.stringify([res.modelResult, res.uiEvent]);
    expect(json).not.toMatch(/secret@example\.com|passwordHash|email/i);
    expect((res.modelResult as { items: Array<Record<string, unknown>> }).items[0]).toMatchObject({
      name: 'Collab 1',
      roles: 'Gestionnaire',
      href: '/tenant/tenant-a/collaborators/u1'
    });
  });
});

describe('coordonnées sur demande (contactDetails)', () => {
  const withDetails = (n: number) => ({
    ...contactRow(n),
    phonePrimary: '+225 07 00 00 00 0' + n,
    whatsappNumber: '+225 05 00 00 00 0' + n,
    email: 'awa' + n + '@example.com'
  });
  const contactPerms = (c: Case) => [c.perm, 'CRM_CONTACTS_VIEW'];
  const CONTACT_SELECT = { phonePrimary: true, whatsappNumber: true, email: true };
  const detailColumns = [
    { key: 'phone', label: 'Téléphone' },
    { key: 'whatsapp', label: 'WhatsApp' },
    { key: 'email', label: 'E-mail' }
  ];
  const items = (res: { modelResult: Record<string, unknown> }) =>
    res.modelResult.items as Array<Record<string, unknown>>;
  const artifact = (res: { uiEvent?: unknown }) =>
    (res.uiEvent as { artifact: { columns: Array<{ key: string }>; rows: Array<Record<string, unknown>> } }).artifact;

  describe.each(cases.filter(c => c.model === 'crmContact'))('$tool.name', c => {
    beforeEach(() => {
      mockPrisma.crmContact.findMany.mockResolvedValue([withDetails(1)]);
      mockPrisma.crmContact.count.mockResolvedValue(1);
    });

    it('avec contactDetails : select, enregistrements et colonnes portent les coordonnées', async () => {
      const res = await c.tool.execute(c.tool.inputSchema.parse({ contactDetails: true }), ctx(contactPerms(c)));
      expect(args(c).select).toMatchObject(CONTACT_SELECT);
      expect(Object.keys(args(c).select)).not.toEqual(expect.arrayContaining(['address']));
      expect(args(c).where.tenantId).toBe(TENANT);
      expect(countArgs(c).where).toEqual(args(c).where);
      const expected = { phone: '+225 07 00 00 00 01', whatsapp: '+225 05 00 00 00 01', email: 'awa1@example.com' };
      expect(items(res)[0]).toMatchObject(expected);
      expect(artifact(res).rows[0]).toMatchObject(expected);
      expect(artifact(res).columns.slice(-3)).toEqual(detailColumns);
      expect(res.modelResult).not.toHaveProperty('contactDetails');
      expect(JSON.stringify(args(c))).not.toMatch(/passwordHash/);
    });

    it('avec contactDetails et valeurs absentes : null', async () => {
      mockPrisma.crmContact.findMany.mockResolvedValue([
        { ...contactRow(1), phonePrimary: null, whatsappNumber: '', email: null }
      ]);
      const res = await c.tool.execute(c.tool.inputSchema.parse({ contactDetails: true }), ctx(contactPerms(c)));
      expect(items(res)[0]).toMatchObject({ phone: null, whatsapp: null, email: null });
    });

    it.each([{}, { contactDetails: false }])('avec %j : rien n’est lu ni rendu', async input => {
      const res = await c.tool.execute(c.tool.inputSchema.parse(input), ctx(contactPerms(c)));
      for (const key of Object.keys(CONTACT_SELECT)) expect(args(c).select).not.toHaveProperty(key);
      expect(JSON.stringify([res.modelResult, res.uiEvent])).not.toMatch(/email|phone|whatsapp|contactDetails/i);
    });

    it('annonce le paramètre au modèle', () => {
      expect(c.tool.jsonSchema.properties).toHaveProperty('contactDetails.type', 'boolean');
      expect(c.tool.description).toContain('contactDetails: true');
      expect(c.tool.inputSchema.safeParse({ contactDetails: 'oui' }).success).toBe(false);
    });
  });

  it('list_co_owners sans CRM_CONTACTS_VIEW : liste ordinaire, NOT_ALLOWED, aucune coordonnée lue', async () => {
    mockPrisma.crmContact.findMany.mockResolvedValue([withDetails(1)]);
    mockPrisma.crmContact.count.mockResolvedValue(1);
    const res = await listCoOwnersTool.execute({ contactDetails: true }, ctx(['SYNDIC_VIEW']));
    const call = mockPrisma.crmContact.findMany.mock.calls[0][0];
    expect(JSON.stringify(call.select)).not.toMatch(/email|phone|whatsapp/i);
    expect(call.where.tenantId).toBe(TENANT);
    expect(res.modelResult).toMatchObject({ contactDetails: 'NOT_ALLOWED', total: 1 });
    expect(items(res)[0]).toMatchObject({ activeLots: 2 });
    expect(JSON.stringify([items(res), res.uiEvent])).not.toMatch(/email|phone|whatsapp|@example|\+225/i);
  });

  describe('list_users', () => {
    const user = (email: string | null) => ({
      ...membershipRow(1),
      user: { id: 'u1', fullName: 'Collab 1', email, passwordHash: 'x' }
    });
    const run = (input: Record<string, unknown>) =>
      listUsersTool.execute(listUsersTool.inputSchema.parse(input), ctx(['USERS_VIEW']));

    beforeEach(() => {
      mockPrisma.membership.count.mockResolvedValue(1);
    });

    it('avec contactDetails : e-mail seul, select explicite, jamais passwordHash ni téléphone', async () => {
      mockPrisma.membership.findMany.mockResolvedValue([user('collab@example.com')]);
      const res = await run({ contactDetails: true });
      const call = mockPrisma.membership.findMany.mock.calls[0][0];
      expect(call.select).toEqual({
        id: true,
        status: true,
        user: { select: { id: true, fullName: true, email: true } }
      });
      expect(call.where.tenantId).toBe(TENANT);
      expect(items(res)[0]).toMatchObject({ email: 'collab@example.com' });
      expect(artifact(res).columns.map(column => column.key)).toEqual(['name', 'status', 'roles', 'email']);
      expect(JSON.stringify([res.modelResult, res.uiEvent])).not.toMatch(/passwordHash|phone/i);
    });

    it('avec contactDetails et e-mail absent : null', async () => {
      mockPrisma.membership.findMany.mockResolvedValue([user(null)]);
      expect(items(await run({ contactDetails: true }))[0].email).toBeNull();
    });

    it('avec contactDetails false : e-mail ni lu ni rendu', async () => {
      mockPrisma.membership.findMany.mockResolvedValue([user('collab@example.com')]);
      const res = await run({ contactDetails: false });
      expect(mockPrisma.membership.findMany.mock.calls[0][0].select.user.select).toEqual({ id: true, fullName: true });
      expect(JSON.stringify([res.modelResult, res.uiEvent])).not.toMatch(/email|@example/i);
    });
  });
});
