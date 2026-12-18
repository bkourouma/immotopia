/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Profils d'utilisateurs créés par l'agence (lot 1) : `services/tenant-role-service.ts`.
 *
 * Aucune base : `utils/database` est remplacé par un client minimal et par un
 * faux client de transaction (`mockTx`), sur lequel `$transaction` exécute le
 * callback. La brique `lib/rbac/tenant-roles` reste réelle (périmètre d'agence,
 * génération de clé) sauf `getAssignablePermissionKeys`, remplacée par un
 * `jest.fn`. Le verrou de pack passe par `isTenantOptionAvailable` (mocké),
 * sauf dans le dernier `describe` qui rejoue les modes `enforce` et `warn`.
 */
const mockTx: any = {
  $executeRaw: jest.fn(),
  $queryRaw: jest.fn(),
  role: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    count: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn()
  },
  permission: { findMany: jest.fn() },
  rolePermission: { deleteMany: jest.fn(), createMany: jest.fn() },
  userRole: { count: jest.fn(), findMany: jest.fn() },
  invitation: { count: jest.fn() }
};
const mockPrisma: any = {
  role: { findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn() },
  userRole: { groupBy: jest.fn(), count: jest.fn(), findMany: jest.fn() },
  permission: { findMany: jest.fn() },
  catalogItem: { findMany: jest.fn() },
  $transaction: jest.fn()
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

const mockRecordAudit = jest.fn();
jest.mock('../../src/services/audit-service', () => ({
  ...jest.requireActual('../../src/services/audit-service'),
  recordAuditEvent: (...a: unknown[]) => mockRecordAudit(...a),
  logAuditEvent: jest.fn()
}));

const mockInvalidateCache = jest.fn();
jest.mock('../../src/services/permission-service', () => ({
  invalidatePermissionCache: (...a: unknown[]) => mockInvalidateCache(...a)
}));

const mockIsOptionAvailable = jest.fn();
jest.mock('../../src/lib/subscription/option-access', () => ({
  isTenantOptionAvailable: (...a: unknown[]) => mockIsOptionAvailable(...a)
}));

const mockAssignableKeys = jest.fn();
jest.mock('../../src/lib/rbac/tenant-roles', () => ({
  ...jest.requireActual('../../src/lib/rbac/tenant-roles'),
  getAssignablePermissionKeys: (...a: unknown[]) => mockAssignableKeys(...a)
}));

// Modes réels (dernier describe) : le calcul des droits et le mode d'application sont pilotés ici.
const mockGetEntitlements = jest.fn();
let mockMode: 'off' | 'warn' | 'enforce' = 'enforce';
jest.mock('../../src/lib/subscription/enforcement', () => ({
  ...jest.requireActual('../../src/lib/subscription/enforcement'),
  getSubscriptionEnforcement: () => mockMode
}));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: (...a: unknown[]) => mockGetEntitlements(...a)
}));

import { RoleScope } from '@prisma/client';
import { PERSONAL_SPACE_OWNER_ROLE_KEY } from '../../src/lib/patrimoine/personal-permissions';
import { DEFAULT_CATALOG, PACK } from '../../src/lib/subscription/catalog';
import { MAX_CUSTOM_ROLES_PER_TENANT, tenantRoleScopeWhere } from '../../src/lib/rbac/tenant-roles';
import { createTenantRoleSchema, updateTenantRoleSchema } from '../../src/controllers/tenant-role-controller';
import { AppError, NotFoundError, OptionNotIncludedError } from '../../src/middleware/error-middleware';
import {
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  ROLE_NAME_MIN,
  STANDARD_ROLE_LABELS_FR,
  cleanRoleName,
  createTenantRole,
  deleteTenantRole,
  getTenantRole,
  getTenantRoleCapabilities,
  isValidRoleName,
  listAssignablePermissions,
  listTenantRoles,
  updateTenantRole
} from '../../src/services/tenant-role-service';

const T = 't1';
const ACTOR = 'actor-1';
const ASSIGNABLE = ['A_EDIT', 'A_VIEW', 'B_VIEW', 'C_VIEW'];
const PERM_IDS: Record<string, string> = {
  A_EDIT: 'pid-a-edit',
  A_VIEW: 'pid-a-view',
  B_VIEW: 'pid-b-view',
  C_VIEW: 'pid-c-view',
  TENANT_ROLES_MANAGE: 'pid-roles-manage'
};

const CREATED_AT = new Date('2026-01-02T03:04:05.000Z');
const UPDATED_AT = new Date('2026-02-03T04:05:06.000Z');

/** Ligne de rôle telle que Prisma la renvoie, avec `permissions` et `_count` cohérents. */
function roleRow(
  id: string,
  over: Partial<{
    key: string;
    name: string;
    description: string | null;
    scope: RoleScope;
    tenantId: string | null;
    perms: string[];
  }> = {}
) {
  const perms = over.perms ?? [];
  return {
    id,
    key: over.key ?? `TENANT_CUSTOM_${id.toUpperCase()}`,
    name: over.name ?? `Nom ${id}`,
    description: over.description === undefined ? null : over.description,
    scope: over.scope ?? RoleScope.TENANT,
    tenantId: over.tenantId === undefined ? T : over.tenantId,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    permissions: perms.map(key => ({ permission: { key } })),
    _count: { permissions: perms.length }
  };
}

/** Profil standard (catalogue plateforme). */
function standardRow(key: string, name: string, perms: string[] = []) {
  return roleRow(`std-${key}`, { key, name, tenantId: null, perms });
}

/** Lecture d'un rôle par id : la même réponse hors transaction et dans la transaction. */
function setRoleLookup(row: unknown) {
  mockPrisma.role.findFirst.mockResolvedValue(row);
  mockTx.role.findFirst.mockResolvedValue(row);
}

/** Porteurs du profil (lecture hors transaction et dans la transaction). */
function setHolders(rows: Array<{ userId: string }>) {
  mockPrisma.userRole.findMany.mockResolvedValue(rows);
  mockTx.userRole.findMany.mockResolvedValue(rows);
}

/** Noms des profils déjà présents (standards et de l'agence) : le `where` n'est pas rejoué, sauf « id différent de ». */
function setExistingRoles(rows: Array<{ id: string; name: string; tenantId: string | null; key?: string }>) {
  mockTx.role.findMany.mockImplementation(async (args?: any) => {
    const where = JSON.stringify(args?.where ?? {});
    return rows.filter(r => !where.includes(`"not":"${r.id}"`));
  });
}

/** Les permissions du catalogue, filtrées sur `where.key.in` quand le service le demande. */
const permissionFindMany = async (args?: any) => {
  const wanted: string[] | undefined = args?.where?.key?.in;
  return Object.entries(PERM_IDS)
    .filter(([key]) => !wanted || wanted.includes(key))
    .map(([key, id]) => ({ id, key, description: `Description ${key}` }));
};

async function rejection(promise: Promise<unknown>): Promise<any> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('La promesse aurait dû être rejetée.');
}

/** Identifiants de permission rattachés au profil créé, par `createMany` ou par création imbriquée. */
function attachedPermissionIds(): string[] {
  const ids: string[] = [];
  for (const [args] of mockTx.rolePermission.createMany.mock.calls) {
    for (const row of args.data) ids.push(row.permissionId);
  }
  const data = mockTx.role.create.mock.calls[0]?.[0]?.data;
  const nested = data?.permissions?.create ?? data?.permissions?.createMany?.data;
  if (nested) {
    for (const row of Array.isArray(nested) ? nested : [nested]) {
      ids.push(row.permissionId ?? row.permission?.connect?.id);
    }
  }
  return ids.sort();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMode = 'enforce';
  mockPrisma.$transaction.mockImplementation(async (cb: (client: unknown) => Promise<unknown>) => cb(mockTx));
  mockIsOptionAvailable.mockResolvedValue(true);
  mockAssignableKeys.mockResolvedValue([...ASSIGNABLE]);
  mockRecordAudit.mockResolvedValue(undefined);
  mockTx.$executeRaw.mockResolvedValue(1);
  mockTx.$queryRaw.mockResolvedValue([{ id: 'r1' }]);
  mockTx.role.count.mockResolvedValue(0);
  mockTx.role.findMany.mockResolvedValue([]);
  mockTx.role.create.mockImplementation(async (args: any) => ({
    ...roleRow('new-1', { key: args?.data?.key, name: args?.data?.name, perms: ['A_VIEW'] })
  }));
  mockTx.role.update.mockImplementation(async (args: any) => ({
    ...roleRow('r1', { name: args?.data?.name ?? 'Régisseur', perms: ['A_VIEW'] })
  }));
  mockTx.role.delete.mockResolvedValue({});
  mockTx.permission.findMany.mockImplementation(permissionFindMany);
  mockPrisma.permission.findMany.mockImplementation(permissionFindMany);
  mockTx.rolePermission.deleteMany.mockResolvedValue({ count: 0 });
  mockTx.rolePermission.createMany.mockResolvedValue({ count: 0 });
  mockTx.userRole.count.mockResolvedValue(0);
  mockTx.invitation.count.mockResolvedValue(0);
  setHolders([]);
  setRoleLookup(null);
  mockPrisma.role.findMany.mockResolvedValue([]);
  mockPrisma.role.count.mockResolvedValue(0);
  mockPrisma.userRole.groupBy.mockResolvedValue([]);
  mockPrisma.userRole.count.mockResolvedValue(0);
  mockPrisma.catalogItem.findMany.mockResolvedValue([]);
});

describe('isValidRoleName et constantes', () => {
  it.each([
    ['Ab'],
    ['Régisseur'],
    ["Chargé d'accueil"],
    ['Équipe – Nord'],
    ['Gestion (A)'],
    ['x'.repeat(ROLE_NAME_MAX)],
    ['مدير\u200Cالمبيعات'],
    ['مدير\u200Dالمبيعات'],
    ['  Chef\u00A0\u00A0 de   chantier  '],
    [`${'x'.repeat(ROLE_NAME_MAX)}${' '.repeat(10)}`],
    [`A${'\u00A0'.repeat(20)}B`]
  ])('accepte %j', name => {
    expect(isValidRoleName(name)).toBe(true);
  });

  it.each([
    ['vide', ''],
    ['un seul caractère', 'A'],
    ['trop long', 'x'.repeat(ROLE_NAME_MAX + 1)],
    ['une virgule', 'a,b'],
    ['un chevron ouvrant', 'a<b'],
    ['un chevron fermant', 'a>b'],
    ['un retour à la ligne', 'a\nb'],
    ['un caractère de contrôle', 'ab\u0007c'],
    ['U+202E (inversion de sens)', 'ab\u202Ec'],
    ['U+200B (espace de largeur nulle)', 'ab\u200Bc'],
    ['U+FEFF en bord', '\uFEFFAdmin'],
    ['U+FEFF final', 'Admin\uFEFF'],
    ['U+200E', 'ab\u200Ec'],
    ['U+200F', 'ab\u200Fc'],
    ['U+202A', 'ab\u202Ac'],
    ['U+2066', 'ab\u2066c'],
    ['U+2069', 'ab\u2069c'],
    ['U+00AD (trait d’union conditionnel, Cf)', 'ab\u00ADc'],
    ['2 caractères d’espace insécable', '\u00A0\u00A0'],
    ['1 caractère plus des espaces', ' A\u00A0 '],
    ['pas une chaîne', 42 as unknown as string],
    ['undefined', undefined as unknown as string]
  ])('refuse un nom : %s', (_label, name) => {
    expect(isValidRoleName(name)).toBe(false);
  });

  it('cleanRoleName réduit toute suite d’espaces Unicode à un espace ordinaire, sans espace de bord', () => {
    expect(cleanRoleName('\u00A0 Chef\u00A0\u00A0de \u2009\u2028 chantier\u3000')).toBe('Chef de chantier');
    expect(cleanRoleName('مدير\u200Cالمبيعات')).toBe('مدير\u200Cالمبيعات');
  });

  it('expose les bornes du nom et de la description', () => {
    expect(ROLE_NAME_MIN).toBe(2);
    expect(ROLE_NAME_MAX).toBe(60);
    expect(ROLE_DESCRIPTION_MAX).toBe(500);
  });

  it('STANDARD_ROLE_LABELS_FR contient les libellés français des profils standards, y compris ceux affichés par le web', () => {
    const labels = [...STANDARD_ROLE_LABELS_FR];
    for (const label of [
      'Administrateur',
      'Gestionnaire',
      'Agent',
      'Comptable',
      'Chef de chantier',
      'Magasinier',
      'Administrateur tenant',
      'Gestionnaire tenant',
      'Agent tenant',
      'Comptable tenant'
    ]) {
      expect(labels).toContain(label);
    }
  });
});

describe('listTenantRoles', () => {
  it('ne demande que le périmètre d’agence, avec le décompte des permissions', async () => {
    await listTenantRoles(T);

    expect(mockPrisma.role.findMany).toHaveBeenCalledTimes(1);
    const args = mockPrisma.role.findMany.mock.calls[0][0];
    expect(args.where).toEqual(tenantRoleScopeWhere(T));
    expect(JSON.stringify(args)).toContain('_count');
    expect(mockIsOptionAvailable).not.toHaveBeenCalled();
  });

  it('ordonne les standards (admin, gestionnaire, agent, comptable, puis les autres par nom) avant les personnalisés par nom', async () => {
    mockPrisma.role.findMany.mockResolvedValue([
      roleRow('c-zeta', { name: 'Zeta', perms: ['A_VIEW'] }),
      standardRow('TENANT_STOREKEEPER', 'Magasinier'),
      standardRow('TENANT_ACCOUNTANT', 'Comptable'),
      roleRow('c-alpha', { name: 'Alpha' }),
      standardRow('TENANT_SITE_MANAGER', 'Chef de chantier'),
      standardRow('TENANT_AGENT', 'Agent'),
      standardRow('TENANT_MANAGER', 'Gestionnaire'),
      standardRow('TENANT_ADMIN', 'Administrateur')
    ]);

    const list = await listTenantRoles(T);

    expect(list.map(r => r.name)).toEqual([
      'Administrateur',
      'Gestionnaire',
      'Agent',
      'Comptable',
      'Chef de chantier',
      'Magasinier',
      'Alpha',
      'Zeta'
    ]);
  });

  it('renseigne isCustom, permissionCount, memberCount (groupBy) et des dates ISO', async () => {
    mockPrisma.role.findMany.mockResolvedValue([
      standardRow('TENANT_AGENT', 'Agent', ['A_VIEW', 'B_VIEW']),
      roleRow('c1', { name: 'Régisseur', description: 'Suivi des loyers', perms: ['A_VIEW'] })
    ]);
    // Les trois formes de décompte usuelles de `_count` : le service lit celle qu'il a demandée.
    mockPrisma.userRole.groupBy.mockResolvedValue([{ roleId: 'c1', _count: { _all: 4, roleId: 4, userId: 4, id: 4 } }]);

    const list = await listTenantRoles(T);

    const agent = list.find(r => r.key === 'TENANT_AGENT')!;
    const custom = list.find(r => r.id === 'c1')!;
    expect(agent).toMatchObject({ isCustom: false, permissionCount: 2, memberCount: 0 });
    expect(custom).toMatchObject({
      isCustom: true,
      permissionCount: 1,
      memberCount: 4,
      description: 'Suivi des loyers',
      createdAt: '2026-01-02T03:04:05.000Z',
      updatedAt: '2026-02-03T04:05:06.000Z'
    });
    // Le décompte des membres reste borné à l'agence.
    expect(JSON.stringify(mockPrisma.userRole.groupBy.mock.calls[0][0])).toContain(`"${T}"`);
  });
});

describe('getTenantRole', () => {
  it('compose le périmètre d’agence avec l’id (AND) et renvoie les permissions triées', async () => {
    setRoleLookup(roleRow('r1', { name: 'Régisseur', perms: ['C_VIEW', 'A_VIEW', 'B_VIEW'] }));
    mockPrisma.userRole.count.mockResolvedValue(2);

    const detail = await getTenantRole(T, 'r1');

    expect(mockPrisma.role.findFirst.mock.calls[0][0].where).toEqual({
      AND: [tenantRoleScopeWhere(T), { id: 'r1' }]
    });
    expect(detail.permissionKeys).toEqual(['A_VIEW', 'B_VIEW', 'C_VIEW']);
    expect(detail).toMatchObject({ id: 'r1', name: 'Régisseur', isCustom: true, permissionCount: 3 });
    expect(detail.createdAt).toBe('2026-01-02T03:04:05.000Z');
    expect(mockIsOptionAvailable).not.toHaveBeenCalled();
  });

  it('renvoie un profil standard commun', async () => {
    setRoleLookup(standardRow('TENANT_AGENT', 'Agent', ['B_VIEW', 'A_VIEW']));

    const detail = await getTenantRole(T, 'std-TENANT_AGENT');

    expect(detail).toMatchObject({ key: 'TENANT_AGENT', isCustom: false });
    expect(detail.permissionKeys).toEqual(['A_VIEW', 'B_VIEW']);
  });

  it.each([
    ['inexistant, réservé ou de plateforme (exclu par le filtre, null)', null],
    ['d’une autre agence (ligne renvoyée par un mock naïf)', roleRow('r9', { tenantId: 't2' })]
  ])('profil %s : la même NotFoundError « Profil introuvable. »', async (_label, row) => {
    setRoleLookup(row);

    const error = await rejection(getTenantRole(T, 'r9'));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.statusCode).toBe(404);
    expect(error.message).toBe('Profil introuvable.');
  });
});

describe('périmètre de lecture par id', () => {
  it('le filtre exclut les profils réservés et de scope plateforme', async () => {
    setRoleLookup(null);
    await rejection(getTenantRole(T, 'r9'));

    const flat = JSON.stringify(mockPrisma.role.findFirst.mock.calls[0][0].where);
    expect(flat).toContain(`"scope":"${RoleScope.TENANT}"`);
    expect(flat).toContain(PERSONAL_SPACE_OWNER_ROLE_KEY);
    expect(flat).toContain('"notIn"');
  });
});

describe('listAssignablePermissions', () => {
  it('renvoie le catalogue attribuable avec ses descriptions, trié par clé', async () => {
    mockAssignableKeys.mockResolvedValue(['A_VIEW', 'B_VIEW']);
    mockPrisma.permission.findMany.mockResolvedValue([
      { key: 'A_VIEW', description: null },
      { key: 'B_VIEW', description: 'Voir B' }
    ]);

    const list = await listAssignablePermissions();

    expect(list).toEqual([
      { key: 'A_VIEW', description: null },
      { key: 'B_VIEW', description: 'Voir B' }
    ]);
    const args = mockPrisma.permission.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ key: { in: ['A_VIEW', 'B_VIEW'] } });
    expect(args.orderBy).toEqual({ key: 'asc' });
    expect(mockIsOptionAvailable).not.toHaveBeenCalled();
  });
});

describe('getTenantRoleCapabilities', () => {
  it.each([true, false])('customRolesAvailable suit isTenantOptionAvailable (%s)', async available => {
    mockIsOptionAvailable.mockResolvedValue(available);

    const caps = await getTenantRoleCapabilities(T);

    expect(mockIsOptionAvailable).toHaveBeenCalledWith(T, 'CUSTOM_ROLES');
    expect(caps.customRolesAvailable).toBe(available);
  });

  it('liste les packs du catalogue dans l’ordre du catalogue, avec le nom surchargé par la base', async () => {
    mockPrisma.role.count.mockResolvedValue(7);
    const order = (code: string) => DEFAULT_CATALOG.find(item => item.code === code)!.sortOrder;
    mockPrisma.catalogItem.findMany.mockResolvedValue([
      { code: PACK.INTEGRE, name: 'Opérateur intégré', sortOrder: order(PACK.INTEGRE) },
      { code: PACK.PROMOTEUR, name: 'Promoteur', sortOrder: order(PACK.PROMOTEUR) },
      { code: PACK.AGENCE, name: 'Agence Plus', sortOrder: order(PACK.AGENCE) },
      { code: PACK.SYNDIC, name: 'Syndic', sortOrder: order(PACK.SYNDIC) }
    ]);

    const caps = await getTenantRoleCapabilities(T);

    expect(caps.includedInPacks).toEqual(['Agence Plus', 'Syndic', 'Promoteur', 'Opérateur intégré']);
    expect(caps.customRoleCount).toBe(7);
    expect(caps.maxCustomRoles).toBe(MAX_CUSTOM_ROLES_PER_TENANT);
    expect(caps.maxCustomRoles).toBe(50);
    // Le décompte porte sur les profils de CETTE agence.
    expect(JSON.stringify(mockPrisma.role.count.mock.calls[0][0])).toContain(`"${T}"`);
  });

  it('se replie sur les noms du catalogue statique si la lecture du catalogue échoue', async () => {
    mockPrisma.catalogItem.findMany.mockRejectedValue(new Error('base indisponible'));

    const caps = await getTenantRoleCapabilities(T);

    expect(caps.includedInPacks).toEqual(['Agence', 'Syndic', 'Promoteur', 'Opérateur intégré']);
  });

  it('se replie sur les noms statiques pour un pack absent de la base', async () => {
    mockPrisma.catalogItem.findMany.mockResolvedValue([{ code: PACK.SYNDIC, name: 'Syndic Pro', sortOrder: 20 }]);

    const caps = await getTenantRoleCapabilities(T);

    expect(caps.includedInPacks).toEqual(['Agence', 'Syndic Pro', 'Promoteur', 'Opérateur intégré']);
  });
});

describe('createTenantRole', () => {
  const input = { name: 'Régisseur', description: 'Suivi des loyers', permissionKeys: ['A_VIEW', 'B_VIEW'] };

  it('crée un profil personnalisé : clé générée, scope TENANT, agence, permissions rattachées', async () => {
    const result = await createTenantRole(T, ACTOR, {
      ...input,
      key: 'TENANT_ADMIN',
      tenantId: 't2',
      scope: 'PLATFORM'
    } as any);

    expect(mockTx.role.create).toHaveBeenCalledTimes(1);
    const data = mockTx.role.create.mock.calls[0][0].data;
    expect(data.key).toMatch(/^TENANT_CUSTOM_[0-9A-F]{32}$/);
    expect(data).toMatchObject({ name: 'Régisseur', scope: 'TENANT', tenantId: T });
    expect(attachedPermissionIds()).toEqual([PERM_IDS.A_VIEW, PERM_IDS.B_VIEW].sort());
    expect(result).toMatchObject({ isCustom: true });
    expect(result.permissionKeys).toEqual(expect.any(Array));
  });

  it('écrit l’audit TENANT_ROLE_CREATED dans la transaction, tx en premier argument', async () => {
    await createTenantRole(T, ACTOR, input);

    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    const [client, entry] = mockRecordAudit.mock.calls[0];
    expect(client).toBe(mockTx);
    expect(entry).toMatchObject({ actionKey: 'TENANT_ROLE_CREATED', tenantId: T, actorUserId: ACTOR });
    const flat = JSON.stringify(entry.changes.permissionKeys);
    expect(flat).toContain('A_VIEW');
    expect(flat).toContain('B_VIEW');
  });

  it('prend le verrou consultatif de l’agence avant les vérifications', async () => {
    await createTenantRole(T, ACTOR, input);

    expect(mockTx.$executeRaw).toHaveBeenCalled();
    const lockOrder = mockTx.$executeRaw.mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(mockTx.role.findMany.mock.invocationCallOrder[0]);
    expect(lockOrder).toBeLessThan(mockTx.role.count.mock.invocationCallOrder[0]);
    expect(lockOrder).toBeLessThan(mockTx.role.create.mock.invocationCallOrder[0]);
    // Le verrou porte la clé `tenant-roles:<tenantId>`.
    expect(JSON.stringify(mockTx.$executeRaw.mock.calls[0])).toContain(`tenant-roles:${T}`);
  });

  it.each([
    ['trop court', 'A'],
    ['trop long', 'x'.repeat(61)],
    ['une virgule', 'a,b'],
    ['un chevron', 'a<b'],
    ['un caractère de contrôle', 'ab\u0007c']
  ])('refuse un nom invalide (%s) : 400, aucune création', async (_label, name) => {
    const error = await rejection(createTenantRole(T, ACTOR, { ...input, name }));

    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(400);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('refuse un nom déjà pris dans l’agence sans tenir compte de la casse ni des espaces de bord : 409', async () => {
    setExistingRoles([{ id: 'x1', name: '  RÉGISSEUR ', tenantId: T }]);

    const error = await rejection(createTenantRole(T, ACTOR, { ...input, name: 'régisseur' }));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Un profil porte déjà ce nom.');
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('refuse le nom d’un profil standard présent en base : 409', async () => {
    setExistingRoles([{ id: 's1', name: 'Agent terrain', tenantId: null, key: 'TENANT_AGENT' }]);

    const error = await rejection(createTenantRole(T, ACTOR, { ...input, name: ' agent TERRAIN ' }));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Un profil porte déjà ce nom.');
  });

  it.each([
    'Administrateur',
    'gestionnaire',
    'AGENT',
    ' Comptable ',
    'Chef de chantier',
    'magasinier',
    'Administrateur tenant',
    'Gestionnaire tenant',
    'Agent tenant',
    'agent TENANT',
    'Comptable tenant'
  ])('refuse le libellé français d’un profil standard « %s » : 409', async name => {
    setExistingRoles([]);

    const error = await rejection(createTenantRole(T, ACTOR, { ...input, name }));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Un profil porte déjà ce nom.');
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it.each(['administrator', ' SITE   manager ', 'Storekeeper', 'مدير', 'رئيس موقع', 'أمين المخزن'])(
    'refuse le libellé anglais ou arabe d’un profil standard « %s » : 409',
    async name => {
      setExistingRoles([]);

      const error = await rejection(createTenantRole(T, ACTOR, { ...input, name }));

      expect(error.statusCode).toBe(409);
      expect(error.message).toBe('Un profil porte déjà ce nom.');
      expect(mockTx.role.create).not.toHaveBeenCalled();
    }
  );

  it('refuse le nom d’un rôle de plateforme présent en base : 409', async () => {
    setExistingRoles([{ id: 'p1', name: 'Support plateforme', tenantId: null, key: 'PLATFORM_SUPPORT' }]);

    const error = await rejection(createTenantRole(T, ACTOR, { ...input, name: 'support PLATEFORME' }));

    expect(error.statusCode).toBe(409);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  describe('squelette de comparaison : accents, marques et caractères invisibles', () => {
    const conflict = async (name: string) => {
      const error = await rejection(createTenantRole(T, ACTOR, { ...input, name }));
      expect(error.statusCode).toBe(409);
      expect(error.message).toBe('Un profil porte déjà ce nom.');
      expect(mockTx.role.create).not.toHaveBeenCalled();
    };

    it.each([
      ['İ turc (ADMİNİSTRATEUR)', 'ADMİNİSTRATEUR'],
      ['U+034F (combining grapheme joiner)', 'Administrateur\u034F'],
      ['U+FE0F (sélecteur de variation)', 'Administrateur\uFE0F'],
      ['U+180B (sélecteur mongol)', 'Administrateur\u180B'],
      ['marque combinante', 'Administrateur\u0301'],
      ['accent décomposé', 'Admini\u0301strateur'],
      ['marque au milieu', 'Admin\u034Fistrateur']
    ])('homographe d’un profil standard : %s -> 409', async (_label, name) => {
      setExistingRoles([]);
      await conflict(name);
    });

    it('« Gerant » alors que « Gérant » existe dans l’agence : 409', async () => {
      setExistingRoles([{ id: 'c1', name: 'Gérant', tenantId: T }]);
      await conflict('Gerant');
    });

    it('« Gérant » alors que « Gerant » existe dans l’agence : 409 (sens inverse)', async () => {
      setExistingRoles([{ id: 'c1', name: 'Gerant', tenantId: T }]);
      await conflict('GÉRANT');
    });

    it.each(['Chef d’équipe', 'Équipe', 'Régisseur'])('« %s » reste créable et stocké avec ses accents', async name => {
      setExistingRoles([]);
      await createTenantRole(T, ACTOR, { ...input, name });
      expect(mockTx.role.create.mock.calls[0][0].data.name).toBe(name);
    });

    it('un nom arabe avec voyelles brèves reste créable, stocké tel quel', async () => {
      setExistingRoles([]);
      const name = 'مُشْرِفُ الصِّيَانَةِ';
      await createTenantRole(T, ACTOR, { ...input, name });
      expect(mockTx.role.create.mock.calls[0][0].data.name).toBe(name);
    });

    it.each([
      ['U+3164', 'Chef\u3164'],
      ['U+2800', 'Chef\u2800'],
      ['U+115F', 'Ch\u115Fef'],
      ['U+1160', 'Ch\u1160ef'],
      ['U+FFA0', 'Ch\uFFA0ef']
    ])('blanc invisible refusé à la saisie (%s) : 400', async (_label, name) => {
      setExistingRoles([]);
      const error = await rejection(createTenantRole(T, ACTOR, { ...input, name }));
      expect(error.statusCode).toBe(400);
      expect(mockTx.role.create).not.toHaveBeenCalled();
    });
  });

  it('lit les profils standards sans filtre de scope (tenantId null ou agence)', async () => {
    await createTenantRole(T, ACTOR, input);

    const args = mockTx.role.findMany.mock.calls[0][0];
    expect(args.where).toEqual({ OR: [{ tenantId: null }, { tenantId: T }] });
    expect(args.where).not.toHaveProperty('scope');
    expect(args.select).toEqual({ id: true, name: true, tenantId: true });
  });

  it('refuse la clé USERS_EDIT (hors liste attribuable) : 400', async () => {
    // La liste attribuable est mockée sans USERS_CREATE / USERS_EDIT / USERS_DISABLE.
    expect(ASSIGNABLE).not.toContain('USERS_EDIT');
    const error = await rejection(createTenantRole(T, ACTOR, { ...input, permissionKeys: ['A_VIEW', 'USERS_EDIT'] }));

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('refuse une permission hors du catalogue attribuable : 400', async () => {
    const error = await rejection(
      createTenantRole(T, ACTOR, { ...input, permissionKeys: ['A_VIEW', 'N_IMPORTE_QUOI'] })
    );

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('refuse TENANT_ROLES_MANAGE (jamais attribuable) : 400', async () => {
    const error = await rejection(createTenantRole(T, ACTOR, { ...input, permissionKeys: ['TENANT_ROLES_MANAGE'] }));

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('refuse une liste de permissions vide : 400', async () => {
    const error = await rejection(createTenantRole(T, ACTOR, { ...input, permissionKeys: [] }));

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('refuse au plafond de 50 profils (revérifié dans la transaction) : 409, sans création', async () => {
    mockTx.role.count.mockResolvedValue(MAX_CUSTOM_ROLES_PER_TENANT);

    const error = await rejection(createTenantRole(T, ACTOR, input));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Nombre maximal de profils atteint.');
    expect(mockTx.role.create).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
  });

  it('accepte quand il reste de la place (49 profils)', async () => {
    mockTx.role.count.mockResolvedValue(MAX_CUSTOM_ROLES_PER_TENANT - 1);

    await createTenantRole(T, ACTOR, input);

    expect(mockTx.role.create).toHaveBeenCalledTimes(1);
  });

  it('verrou de pack : sans l’option CUSTOM_ROLES, OptionNotIncludedError et aucune transaction ouverte', async () => {
    mockIsOptionAvailable.mockResolvedValue(false);

    const error = await rejection(createTenantRole(T, ACTOR, input));

    expect(mockIsOptionAvailable).toHaveBeenCalledWith(T, 'CUSTOM_ROLES');
    expect(error).toBeInstanceOf(OptionNotIncludedError);
    expect(error.statusCode).toBe(403);
    expect(error.code).toBe('OPTION_NOT_INCLUDED');
    expect(error.data).toEqual({ option: 'CUSTOM_ROLES', extensionCode: null });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('verrou de pack : avec l’option, la création passe', async () => {
    mockIsOptionAvailable.mockResolvedValue(true);

    await createTenantRole(T, ACTOR, input);

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockTx.role.create).toHaveBeenCalledTimes(1);
  });
});

describe('updateTenantRole', () => {
  const CURRENT = () => roleRow('r1', { name: 'Régisseur', perms: ['B_VIEW', 'A_VIEW'] });

  beforeEach(() => {
    setRoleLookup(CURRENT());
    setExistingRoles([
      { id: 'r1', name: 'Régisseur', tenantId: T },
      { id: 'r2', name: 'Comptable senior', tenantId: T }
    ]);
    setHolders([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u1' }]);
  });

  it('modifie le nom, la description et remplace les permissions (deleteMany puis createMany)', async () => {
    const result = await updateTenantRole(T, 'r1', ACTOR, {
      name: 'Régisseur senior',
      description: 'Nouvelle description',
      permissionKeys: ['C_VIEW', 'A_VIEW']
    });

    const updateArgs = mockTx.role.update.mock.calls[0][0];
    expect(updateArgs.where).toMatchObject({ id: 'r1' });
    expect(updateArgs.data).toMatchObject({ name: 'Régisseur senior', description: 'Nouvelle description' });
    expect(mockTx.rolePermission.deleteMany).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mockTx.rolePermission.deleteMany.mock.calls[0][0])).toContain('r1');
    expect(mockTx.rolePermission.createMany).toHaveBeenCalledTimes(1);
    const rows = mockTx.rolePermission.createMany.mock.calls[0][0].data;
    expect(rows.map((r: any) => r.permissionId).sort()).toEqual([PERM_IDS.A_VIEW, PERM_IDS.C_VIEW].sort());
    expect(rows.every((r: any) => r.roleId === 'r1')).toBe(true);
    expect(mockTx.rolePermission.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      mockTx.rolePermission.createMany.mock.invocationCallOrder[0]
    );
    expect(result.id).toBe('r1');
  });

  it('appelle toujours role.update, même pour un changement de permissions seul', async () => {
    await updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['A_VIEW'] });

    expect(mockTx.role.update).toHaveBeenCalledTimes(1);
  });

  it('écrit l’audit TENANT_ROLE_UPDATED avec avant/après triés et les clés ajoutées et retirées', async () => {
    await updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['C_VIEW', 'A_VIEW'] });

    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    const [client, entry] = mockRecordAudit.mock.calls[0];
    expect(client).toBe(mockTx);
    expect(entry).toMatchObject({ actionKey: 'TENANT_ROLE_UPDATED', tenantId: T, actorUserId: ACTOR });
    expect(entry.changes.permissionKeys).toEqual({
      before: ['A_VIEW', 'B_VIEW'],
      after: ['A_VIEW', 'C_VIEW']
    });
    expect(entry.payload).toMatchObject({ added: ['C_VIEW'], removed: ['B_VIEW'] });
  });

  it('invalide le cache de CHAQUE porteur distinct quand les permissions changent', async () => {
    await updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['A_VIEW', 'C_VIEW'] });

    expect(mockInvalidateCache).toHaveBeenCalledTimes(2);
    expect(mockInvalidateCache).toHaveBeenCalledWith('u1', T);
    expect(mockInvalidateCache).toHaveBeenCalledWith('u2', T);
  });

  it('n’invalide rien si seul le nom change', async () => {
    await updateTenantRole(T, 'r1', ACTOR, { name: 'Régisseur principal' });

    expect(mockTx.role.update).toHaveBeenCalledTimes(1);
    expect(mockTx.rolePermission.deleteMany).not.toHaveBeenCalled();
    expect(mockTx.rolePermission.createMany).not.toHaveBeenCalled();
    expect(mockInvalidateCache).not.toHaveBeenCalled();
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
  });

  it('n’invalide rien si l’ensemble de permissions est identique (autre ordre)', async () => {
    await updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['A_VIEW', 'B_VIEW'] });

    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });

  describe('modification sans changement réel', () => {
    it('même nom, même description, mêmes permissions (autre ordre) : aucune écriture, audit ni invalidation, détail courant', async () => {
      setRoleLookup(roleRow('r1', { name: 'Régisseur', description: 'Desc', perms: ['B_VIEW', 'A_VIEW'] }));
      mockTx.userRole.count.mockResolvedValue(3);

      const result = await updateTenantRole(T, 'r1', ACTOR, {
        name: '  Régisseur\u00A0 ',
        description: ' Desc ',
        permissionKeys: ['B_VIEW', 'A_VIEW', 'A_VIEW']
      });

      expect(mockTx.role.update).not.toHaveBeenCalled();
      expect(mockTx.rolePermission.deleteMany).not.toHaveBeenCalled();
      expect(mockTx.rolePermission.createMany).not.toHaveBeenCalled();
      expect(mockRecordAudit).not.toHaveBeenCalled();
      expect(mockInvalidateCache).not.toHaveBeenCalled();
      expect(result).toMatchObject({
        id: 'r1',
        name: 'Régisseur',
        description: 'Desc',
        memberCount: 3,
        permissionCount: 2
      });
    });

    it('corps vide de changement (nom seul identique) : aucune écriture', async () => {
      await updateTenantRole(T, 'r1', ACTOR, { name: 'Régisseur' });

      expect(mockTx.role.update).not.toHaveBeenCalled();
      expect(mockRecordAudit).not.toHaveBeenCalled();
    });

    it('un changement de casse du nom est un vrai changement', async () => {
      setRoleLookup(roleRow('r1', { name: 'Comptable senior', perms: ['A_VIEW', 'B_VIEW'] }));
      setExistingRoles([{ id: 'r1', name: 'Comptable senior', tenantId: T }]);

      await updateTenantRole(T, 'r1', ACTOR, { name: 'comptable senior' });

      expect(mockTx.role.update).toHaveBeenCalledTimes(1);
      expect(mockRecordAudit).toHaveBeenCalledTimes(1);
    });

    it('une description qui change est un vrai changement', async () => {
      await updateTenantRole(T, 'r1', ACTOR, { description: 'Nouvelle' });

      expect(mockTx.role.update).toHaveBeenCalledTimes(1);
    });

    it('identique mais hors pack : refus de pack comme avant', async () => {
      mockIsOptionAvailable.mockResolvedValue(false);

      const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { name: 'Régisseur' }));

      expect(error).toBeInstanceOf(OptionNotIncludedError);
      expect(mockTx.role.update).not.toHaveBeenCalled();
    });

    it('identique sur un profil standard : 403', async () => {
      setRoleLookup(standardRow('TENANT_AGENT', 'Agent'));

      const error = await rejection(updateTenantRole(T, 'std-TENANT_AGENT', ACTOR, { name: 'Agent' }));

      expect(error.statusCode).toBe(403);
    });

    it('permissions hors catalogue restent refusées même sans autre changement : 400', async () => {
      const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['HORS_CATALOGUE'] }));

      expect(error.statusCode).toBe(400);
    });
  });

  it('refuse un profil standard : 403 « Les profils standards ne sont pas modifiables. »', async () => {
    setRoleLookup(standardRow('TENANT_AGENT', 'Agent'));

    const error = await rejection(updateTenantRole(T, 'std-TENANT_AGENT', ACTOR, { name: 'Autre' }));

    expect(error.statusCode).toBe(403);
    expect(error.code).toBe('FORBIDDEN');
    expect(error.message).toBe('Les profils standards ne sont pas modifiables.');
    expect(mockTx.role.update).not.toHaveBeenCalled();
  });

  it.each([
    ['inexistant', null],
    ['d’une autre agence', roleRow('r9', { tenantId: 't2' })]
  ])('profil %s : 404 « Profil introuvable. »', async (_label, row) => {
    setRoleLookup(row);

    const error = await rejection(updateTenantRole(T, 'r9', ACTOR, { name: 'Autre' }));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe('Profil introuvable.');
    expect(mockTx.role.update).not.toHaveBeenCalled();
  });

  it('autorise le renommage vers son propre nom', async () => {
    await updateTenantRole(T, 'r1', ACTOR, { name: ' régisseur ', description: 'Mise à jour' });

    expect(mockTx.role.update).toHaveBeenCalledTimes(1);
  });

  it('refuse le renommage vers le nom d’un autre profil de l’agence : 409', async () => {
    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { name: 'comptable SENIOR' }));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Un profil porte déjà ce nom.');
    expect(mockTx.role.update).not.toHaveBeenCalled();
  });

  it('refuse le renommage vers le libellé français d’un profil standard : 409', async () => {
    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { name: 'Magasinier' }));

    expect(error.statusCode).toBe(409);
  });

  it('refuse un nom invalide : 400', async () => {
    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { name: 'a,b' }));

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.update).not.toHaveBeenCalled();
  });

  it('refuse des permissions hors du catalogue : 400, aucune écriture', async () => {
    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['A_VIEW', 'HORS_CATALOGUE'] }));

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.update).not.toHaveBeenCalled();
    expect(mockTx.rolePermission.deleteMany).not.toHaveBeenCalled();
  });

  it('verrou de pack refusé : 403 OPTION_NOT_INCLUDED, aucune écriture', async () => {
    mockIsOptionAvailable.mockResolvedValue(false);

    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { permissionKeys: ['C_VIEW'] }));

    expect(error).toBeInstanceOf(OptionNotIncludedError);
    expect(error.code).toBe('OPTION_NOT_INCLUDED');
    expect(error.data).toEqual({ option: 'CUSTOM_ROLES', extensionCode: null });
    expect(mockTx.role.update).not.toHaveBeenCalled();
    expect(mockTx.rolePermission.deleteMany).not.toHaveBeenCalled();
    expect(mockTx.rolePermission.createMany).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });

  it('ordre des refus : 404 avant le verrou de pack', async () => {
    mockIsOptionAvailable.mockResolvedValue(false);
    setRoleLookup(roleRow('r9', { tenantId: 't2' }));

    const error = await rejection(updateTenantRole(T, 'r9', ACTOR, { name: 'Autre' }));

    expect(error).toBeInstanceOf(NotFoundError);
  });

  it('ordre des refus : 403 « profil standard » avant le verrou de pack', async () => {
    mockIsOptionAvailable.mockResolvedValue(false);
    setRoleLookup(standardRow('TENANT_AGENT', 'Agent'));

    const error = await rejection(updateTenantRole(T, 'std-TENANT_AGENT', ACTOR, { name: 'Autre' }));

    expect(error.code).toBe('FORBIDDEN');
    expect(error.message).toBe('Les profils standards ne sont pas modifiables.');
  });

  it('rôle supprimé entre la lecture et le verrou : 404', async () => {
    mockPrisma.role.findFirst.mockResolvedValue(CURRENT());
    mockTx.role.findFirst.mockResolvedValue(null);

    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { name: 'Autre nom' }));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(mockTx.role.update).not.toHaveBeenCalled();
  });
});

describe('createTenantRole : nom durci', () => {
  beforeEach(() => {
    mockTx.permission.findMany.mockImplementation(permissionFindMany);
    setExistingRoles([
      { id: 'std-1', name: 'Chef de chantier', tenantId: null },
      { id: 'std-2', name: 'Administrateur', tenantId: null },
      { id: 'r2', name: 'Comptable senior', tenantId: T }
    ]);
  });

  const create = (name: string) => createTenantRole(T, ACTOR, { name, permissionKeys: ['A_VIEW'] });

  it('« Chef de chantier » avec espace insécable : 409', async () => {
    const error = await rejection(create('Chef\u00A0de chantier'));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe('Un profil porte déjà ce nom.');
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('« ADMINISTRATEUR » en pleine chasse : 409', async () => {
    const error = await rejection(
      create('\uFF21\uFF24\uFF2D\uFF29\uFF2E\uFF29\uFF33\uFF34\uFF32\uFF21\uFF34\uFF25\uFF35\uFF32')
    );

    expect(error.statusCode).toBe(409);
  });

  it('un nom de l’agence masqué par U+200C ou U+200D : 409', async () => {
    const error = await rejection(create('Comptable\u200C senior'));
    expect(error.statusCode).toBe(409);
    const error2 = await rejection(create('Compt\u200Dable senior'));
    expect(error2.statusCode).toBe(409);
  });

  it.each([
    ['U+202E', 'Agent\u202Ex'],
    ['U+200B', 'Agent\u200Bx'],
    ['U+FEFF en bord', '\uFEFFAgent X']
  ])('%s dans le nom : 400, aucune création', async (_label, name) => {
    const error = await rejection(create(name));

    expect(error.statusCode).toBe(400);
    expect(mockTx.role.create).not.toHaveBeenCalled();
  });

  it('accepte un nom arabe avec U+200C et le conserve tel quel', async () => {
    await create('مدير\u200Cالمبيعات');

    expect(mockTx.role.create.mock.calls[0][0].data.name).toBe('مدير\u200Cالمبيعات');
  });

  it('enregistre le nom nettoyé : suite d’espaces (insécables compris) réduite à un espace', async () => {
    await create('  Chef\u00A0\u00A0 \u2009 adjoint\u00A0 ');

    expect(mockTx.role.create.mock.calls[0][0].data.name).toBe('Chef adjoint');
  });

  it('juge la longueur sur le nom nettoyé : 2 caractères plus des espaces accepté, trop d’espaces réduits OK', async () => {
    await create(' \u00A0Ab\u00A0 \u00A0');
    expect(mockTx.role.create.mock.calls[0][0].data.name).toBe('Ab');

    const long = `${'a'.repeat(30)}${' '.repeat(10)}${'b'.repeat(29)}`;
    expect(long.length).toBeGreaterThan(ROLE_NAME_MAX);
    await create(long);
    expect(mockTx.role.create.mock.calls[1][0].data.name).toBe(`${'a'.repeat(30)} ${'b'.repeat(29)}`);
  });

  it('un seul caractère entouré d’espaces : 400', async () => {
    const error = await rejection(create('\u00A0A\u00A0\u00A0'));

    expect(error.statusCode).toBe(400);
  });
});

describe('schémas zod du nom de profil', () => {
  const body = (name: unknown) => ({ name, permissionKeys: ['A_VIEW'] });
  const MSG_CHARS = 'Le nom du profil ne doit contenir ni virgule, ni « < », ni « > », ni caractère invisible.';

  it('accepte et nettoie le nom (espaces Unicode réduits)', () => {
    const parsed = createTenantRoleSchema.parse(body('  Chef\u00A0\u00A0 de chantier\u00A0'));

    expect(parsed.name).toBe('Chef de chantier');
  });

  it('accepte un nom arabe avec U+200C et U+200D', () => {
    expect(createTenantRoleSchema.parse(body('مدير\u200Cالمبيعات\u200Dx')).name).toBe('مدير\u200Cالمبيعات\u200Dx');
  });

  it.each([
    ['U+202E', 'ab\u202Ec'],
    ['U+200B', 'ab\u200Bc'],
    ['U+FEFF en bord', '\uFEFFAdmin'],
    ['U+FEFF final', 'Admin\uFEFF'],
    ['virgule', 'a,b'],
    ['chevron', 'a<b'],
    ['contrôle', 'a\nb'],
    ['U+3164 (Hangul filler)', 'Chef\u3164'],
    ['U+2800 (Braille vide)', 'Chef\u2800'],
    ['U+115F', 'Ch\u115Fef'],
    ['U+1160', 'Ch\u1160ef'],
    ['U+FFA0', 'Ch\uFFA0ef']
  ])('refuse %s avec le message des caractères interdits', (_label, name) => {
    const result = createTenantRoleSchema.safeParse(body(name));

    expect(result.success).toBe(false);
    expect(result.error?.issues.map(issue => issue.message)).toContain(MSG_CHARS);
  });

  it('juge la longueur sur le nom nettoyé', () => {
    expect(createTenantRoleSchema.safeParse(body(' \u00A0Ab\u00A0 ')).success).toBe(true);
    expect(createTenantRoleSchema.safeParse(body(`${'a'.repeat(30)}${' '.repeat(10)}${'b'.repeat(29)}`)).success).toBe(
      true
    );

    const short = createTenantRoleSchema.safeParse(body('\u00A0A\u00A0\u00A0'));
    expect(short.error?.issues.map(i => i.message)).toContain('Le nom du profil doit contenir au moins 2 caractères.');

    const long = createTenantRoleSchema.safeParse(body('x'.repeat(61)));
    expect(long.error?.issues.map(i => i.message)).toContain('Le nom du profil ne doit pas dépasser 60 caractères.');
  });

  it('updateTenantRoleSchema : nom optionnel, nettoyé, et refus d’un champ inconnu', () => {
    expect(updateTenantRoleSchema.parse({ description: 'x' })).toEqual({ description: 'x' });
    expect(updateTenantRoleSchema.parse({ name: 'A\u00A0\u00A0B' }).name).toBe('A B');
    expect(updateTenantRoleSchema.safeParse({ name: '\uFEFFAdmin' }).success).toBe(false);
    expect(updateTenantRoleSchema.safeParse({ name: 'Ab', key: 'X' }).success).toBe(false);
    expect(updateTenantRoleSchema.safeParse({}).success).toBe(false);
  });
});

describe('deleteTenantRole', () => {
  beforeEach(() => {
    setRoleLookup(roleRow('r1', { name: 'Régisseur', perms: ['A_VIEW'] }));
  });

  it('supprime un profil sans membre ni invitation et écrit l’audit TENANT_ROLE_DELETED', async () => {
    await deleteTenantRole(T, 'r1', ACTOR);

    expect(mockTx.role.delete).toHaveBeenCalledTimes(1);
    expect(mockTx.role.delete.mock.calls[0][0].where).toMatchObject({ id: 'r1' });
    const [client, entry] = mockRecordAudit.mock.calls[0];
    expect(client).toBe(mockTx);
    expect(entry).toMatchObject({ actionKey: 'TENANT_ROLE_DELETED', tenantId: T, actorUserId: ACTOR });
  });

  it('prend le verrou de ligne (FOR UPDATE) et le verrou consultatif de l’agence', async () => {
    await deleteTenantRole(T, 'r1', ACTOR);

    expect(mockTx.$queryRaw).toHaveBeenCalled();
    expect(mockTx.$executeRaw).toHaveBeenCalled();
    expect(mockTx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(mockTx.role.delete.mock.invocationCallOrder[0]);
  });

  it('invalide le cache des porteurs relevés avant la suppression', async () => {
    setHolders([{ userId: 'u1' }, { userId: 'u2' }, { userId: 'u1' }]);

    await deleteTenantRole(T, 'r1', ACTOR);

    expect(mockInvalidateCache).toHaveBeenCalledTimes(2);
    expect(mockInvalidateCache).toHaveBeenCalledWith('u1', T);
    expect(mockInvalidateCache).toHaveBeenCalledWith('u2', T);
  });

  it('n’invalide rien quand personne ne porte le profil', async () => {
    await deleteTenantRole(T, 'r1', ACTOR);

    expect(mockInvalidateCache).not.toHaveBeenCalled();
  });

  it('refuse (409) tant qu’un membre porte le profil, sans rien supprimer', async () => {
    mockTx.userRole.count.mockResolvedValue(3);

    const error = await rejection(deleteTenantRole(T, 'r1', ACTOR));

    expect(error.statusCode).toBe(409);
    expect(error.message).toContain('3');
    expect(mockTx.role.delete).not.toHaveBeenCalled();
    expect(mockRecordAudit).not.toHaveBeenCalled();
    expect(mockInvalidateCache).not.toHaveBeenCalled();
    expect(mockTx.userRole.count.mock.calls[0][0].where).toMatchObject({ roleId: 'r1', tenantId: T });
  });

  it('refuse (409) tant qu’une invitation PENDING non expirée cite le profil, filtre vérifié', async () => {
    mockTx.invitation.count.mockResolvedValue(2);

    const error = await rejection(deleteTenantRole(T, 'r1', ACTOR));

    expect(error.statusCode).toBe(409);
    expect(error.message).toContain('2');
    expect(mockTx.role.delete).not.toHaveBeenCalled();
    expect(mockTx.invitation.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        tenantId: T,
        status: 'PENDING',
        expiresAt: { gt: expect.any(Date) },
        roleIds: { has: 'r1' }
      })
    });
  });

  // P6-08 : le message garde les deux décomptes et nomme les porteurs.
  it('le message de refus donne les décomptes ET nomme le porteur', async () => {
    mockTx.userRole.count.mockResolvedValue(1);
    mockTx.userRole.findMany.mockResolvedValue([{ user: { fullName: 'Awa Koné', email: 'awa@t.test' } }]);

    const error = await rejection(deleteTenantRole(T, 'r1', ACTOR));

    expect(error.statusCode).toBe(409);
    expect(error.message).toBe(
      "Ce profil est encore utilisé : 1 collaborateur(s) (Awa Koné) et 0 invitation(s) en attente. Retirez-le d'abord."
    );
    expect(mockTx.userRole.findMany.mock.calls[0][0].where).toMatchObject({ roleId: 'r1', tenantId: T });
  });

  it('le message de refus nomme trois porteurs au plus puis « et N autre(s) »', async () => {
    mockTx.userRole.count.mockResolvedValue(5);
    mockTx.invitation.count.mockResolvedValue(2);
    mockTx.userRole.findMany.mockResolvedValue([
      { user: { fullName: 'Awa Koné', email: 'awa@t.test' } },
      { user: { fullName: null, email: 'bob@t.test' } },
      { user: { fullName: 'Chloé Diallo', email: 'c@t.test' } }
    ]);

    const error = await rejection(deleteTenantRole(T, 'r1', ACTOR));

    expect(error.message).toBe(
      "Ce profil est encore utilisé : 5 collaborateur(s) (Awa Koné, bob@t.test, Chloé Diallo et 2 autre(s)) et 2 invitation(s) en attente. Retirez-le d'abord."
    );
  });

  it('le message de refus donne les DEUX décomptes', async () => {
    mockTx.userRole.count.mockResolvedValue(3);
    mockTx.invitation.count.mockResolvedValue(5);

    const error = await rejection(deleteTenantRole(T, 'r1', ACTOR));

    expect(error.statusCode).toBe(409);
    expect(error.message).toContain('3');
    expect(error.message).toContain('5');
  });

  it('refuse un profil standard : 403', async () => {
    setRoleLookup(standardRow('TENANT_AGENT', 'Agent'));

    const error = await rejection(deleteTenantRole(T, 'std-TENANT_AGENT', ACTOR));

    expect(error.statusCode).toBe(403);
    expect(error.message).toBe('Les profils standards ne sont pas modifiables.');
    expect(mockTx.role.delete).not.toHaveBeenCalled();
  });

  it.each([
    ['inexistant', null],
    ['d’une autre agence', roleRow('r9', { tenantId: 't2' })]
  ])('profil %s : 404 « Profil introuvable. »', async (_label, row) => {
    setRoleLookup(row);

    const error = await rejection(deleteTenantRole(T, 'r9', ACTOR));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error.message).toBe('Profil introuvable.');
    expect(mockTx.role.delete).not.toHaveBeenCalled();
  });

  it('rôle supprimé entre la lecture et le verrou de ligne : 404', async () => {
    mockPrisma.role.findFirst.mockResolvedValue(roleRow('r1'));
    mockTx.role.findFirst.mockResolvedValue(null);

    const error = await rejection(deleteTenantRole(T, 'r1', ACTOR));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(mockTx.role.delete).not.toHaveBeenCalled();
  });

  it('reste permise quand le pack n’inclut pas l’option : le verrou de pack n’est même pas consulté', async () => {
    mockIsOptionAvailable.mockResolvedValue(false);

    await deleteTenantRole(T, 'r1', ACTOR);

    expect(mockTx.role.delete).toHaveBeenCalledTimes(1);
    expect(mockIsOptionAvailable).not.toHaveBeenCalled();
  });
});

describe('lecture et pack', () => {
  it('lister et lire ne sont jamais bloqués par l’absence de l’option', async () => {
    mockIsOptionAvailable.mockResolvedValue(false);
    mockPrisma.role.findMany.mockResolvedValue([roleRow('c1', { name: 'Régisseur', perms: ['A_VIEW'] })]);
    setRoleLookup(roleRow('c1', { name: 'Régisseur', perms: ['A_VIEW'] }));

    await expect(listTenantRoles(T)).resolves.toHaveLength(1);
    await expect(getTenantRole(T, 'c1')).resolves.toMatchObject({ id: 'c1' });
    expect(mockIsOptionAvailable).not.toHaveBeenCalled();
  });
});

describe('verrou de pack : modes d’application réels (option-access non mocké)', () => {
  const actual = jest.requireActual('../../src/lib/subscription/option-access');

  beforeEach(() => {
    mockIsOptionAvailable.mockImplementation((...a: unknown[]) => actual.isTenantOptionAvailable(...a));
    mockGetEntitlements.mockReset();
  });

  const input = { name: 'Régisseur', permissionKeys: ['A_VIEW'] };

  it('enforce : l’agence sans l’option est refusée', async () => {
    mockMode = 'enforce';
    mockGetEntitlements.mockResolvedValue({ tenantId: T, features: ['CORE'], enforcement: 'enforce' });

    const error = await rejection(createTenantRole(T, ACTOR, input));

    expect(error).toBeInstanceOf(OptionNotIncludedError);
    expect(error.data).toEqual({ option: 'CUSTOM_ROLES', extensionCode: null });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('enforce : l’agence qui a l’option est autorisée', async () => {
    mockMode = 'enforce';
    mockGetEntitlements.mockResolvedValue({ tenantId: T, features: ['CORE', 'CUSTOM_ROLES'], enforcement: 'enforce' });

    await createTenantRole(T, ACTOR, input);

    expect(mockTx.role.create).toHaveBeenCalledTimes(1);
  });

  it('warn : l’agence sans l’option est autorisée (le refus évité est seulement journalisé)', async () => {
    mockMode = 'warn';
    mockGetEntitlements.mockResolvedValue({ tenantId: T, features: ['CORE'], enforcement: 'warn' });

    await createTenantRole(T, ACTOR, input);

    expect(mockTx.role.create).toHaveBeenCalledTimes(1);
  });

  it('off : autorisé sans lire les droits', async () => {
    mockMode = 'off';

    await createTenantRole(T, ACTOR, input);

    expect(mockGetEntitlements).not.toHaveBeenCalled();
    expect(mockTx.role.create).toHaveBeenCalledTimes(1);
  });

  it('enforce : une modification est refusée sans l’option, mais une suppression passe', async () => {
    mockMode = 'enforce';
    mockGetEntitlements.mockResolvedValue({ tenantId: T, features: ['CORE'], enforcement: 'enforce' });
    setRoleLookup(roleRow('r1', { name: 'Régisseur', perms: ['A_VIEW'] }));

    const error = await rejection(updateTenantRole(T, 'r1', ACTOR, { name: 'Autre nom' }));
    expect(error).toBeInstanceOf(OptionNotIncludedError);

    await deleteTenantRole(T, 'r1', ACTOR);
    expect(mockTx.role.delete).toHaveBeenCalledTimes(1);
  });
});
