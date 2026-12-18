/**
 * Non-escalade des profils personnalisés : `assertActorMayAssignRoles` ne
 * contrôle que les rôles propres à une agence (`tenantId` non nul).
 */
const mockGetUserPermissions = jest.fn();
const mockIsActiveTenantAdmin = jest.fn();
const mockIsSuperAdminUser = jest.fn();

jest.mock('../../src/services/permission-service', () => ({
  getUserPermissions: (...args: unknown[]) => mockGetUserPermissions(...args)
}));
jest.mock('../../src/services/tenant-admin-guard', () => ({
  isActiveTenantAdmin: (...args: unknown[]) => mockIsActiveTenantAdmin(...args),
  isSuperAdminUser: (...args: unknown[]) => mockIsSuperAdminUser(...args)
}));

import {
  actorCoversMemberPermissions,
  actorMayAssignRoles,
  assertActorMayAssignRoles
} from '../../src/services/role-assignment-guard';

const T = 't1';
const MESSAGE = 'Vous ne pouvez pas attribuer un profil qui donne plus de droits que les vôtres.';
const standard = { tenantId: null, permissionKeys: ['PROPERTIES_VIEW', 'USERS_EDIT'] };
const custom = (...permissionKeys: string[]) => ({ tenantId: T, permissionKeys });

beforeEach(() => {
  jest.resetAllMocks();
  mockIsSuperAdminUser.mockResolvedValue(false);
  mockIsActiveTenantAdmin.mockResolvedValue(false);
  mockGetUserPermissions.mockResolvedValue([]);
});

function expectNoActorLookup() {
  expect(mockIsSuperAdminUser).not.toHaveBeenCalled();
  expect(mockIsActiveTenantAdmin).not.toHaveBeenCalled();
  expect(mockGetUserPermissions).not.toHaveBeenCalled();
}

describe('assertActorMayAssignRoles', () => {
  it('liste vide : aucun contrôle', async () => {
    await expect(assertActorMayAssignRoles('actor', T, [])).resolves.toBeUndefined();
    expectNoActorLookup();
  });

  it('profils standards seuls : aucun contrôle de permission', async () => {
    await expect(assertActorMayAssignRoles('actor', T, [standard, standard])).resolves.toBeUndefined();
    expectNoActorLookup();
  });

  it('acteur absent avec un profil personnalisé : refusé', async () => {
    await expect(assertActorMayAssignRoles(undefined, T, [custom('A')])).rejects.toMatchObject({
      statusCode: 403,
      message: MESSAGE
    });
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it('super-admin : accepté sans lire ses permissions', async () => {
    mockIsSuperAdminUser.mockResolvedValue(true);
    await expect(assertActorMayAssignRoles('actor', T, [custom('A')])).resolves.toBeUndefined();
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it("administrateur actif de l'agence : accepté sans lire ses permissions", async () => {
    mockIsActiveTenantAdmin.mockResolvedValue(true);
    await expect(assertActorMayAssignRoles('actor', T, [custom('A')])).resolves.toBeUndefined();
    expect(mockIsActiveTenantAdmin).toHaveBeenCalledWith('actor', T);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it('gestionnaire qui détient toutes les permissions : accepté, lecture fraîche', async () => {
    mockGetUserPermissions.mockResolvedValue(['A', 'B', 'C']);
    await expect(assertActorMayAssignRoles('actor', T, [custom('A', 'B')])).resolves.toBeUndefined();
    expect(mockGetUserPermissions).toHaveBeenCalledWith('actor', T, { fresh: true });
  });

  it('gestionnaire à qui il manque une permission : 403 au message exact', async () => {
    mockGetUserPermissions.mockResolvedValue(['A']);
    await expect(assertActorMayAssignRoles('actor', T, [custom('A', 'B')])).rejects.toMatchObject({
      statusCode: 403,
      message: MESSAGE
    });
    expect(mockGetUserPermissions).toHaveBeenCalledWith('actor', T, { fresh: true });
  });

  it('plusieurs profils dont un seul dépasse : refusé', async () => {
    mockGetUserPermissions.mockResolvedValue(['A', 'B']);
    await expect(
      assertActorMayAssignRoles('actor', T, [standard, custom('A'), custom('B', 'Z')])
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('profil personnalisé sans permission : accepté', async () => {
    await expect(assertActorMayAssignRoles('actor', T, [custom()])).resolves.toBeUndefined();
  });
});

describe('actorMayAssignRoles (variante booléenne)', () => {
  it('renvoie un booléen, sans lever, pour les mêmes cas', async () => {
    await expect(actorMayAssignRoles('actor', T, [standard])).resolves.toBe(true);
    await expect(actorMayAssignRoles(undefined, T, [custom('A')])).resolves.toBe(false);
    mockGetUserPermissions.mockResolvedValue(['A']);
    await expect(actorMayAssignRoles('actor', T, [custom('A')])).resolves.toBe(true);
    await expect(actorMayAssignRoles('actor', T, [custom('A', 'B')])).resolves.toBe(false);
    mockIsActiveTenantAdmin.mockResolvedValue(true);
    await expect(actorMayAssignRoles('actor', T, [custom('A', 'B')])).resolves.toBe(true);
  });
});

describe('actorCoversMemberPermissions', () => {
  function perms(map: Record<string, string[]>) {
    mockGetUserPermissions.mockImplementation(async (userId: string) => map[userId] ?? []);
  }

  it('acteur absent : faux, sans aucune lecture', async () => {
    await expect(actorCoversMemberPermissions(undefined, 'target', T)).resolves.toBe(false);
    expectNoActorLookup();
  });

  it('acteur qui agit sur lui-même : vrai, sans aucune lecture', async () => {
    await expect(actorCoversMemberPermissions('actor', 'actor', T)).resolves.toBe(true);
    expectNoActorLookup();
  });

  it('super-admin : vrai sans lire les permissions', async () => {
    mockIsSuperAdminUser.mockResolvedValue(true);
    perms({ target: ['A', 'Z'] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(true);
    expect(mockIsSuperAdminUser).toHaveBeenCalledWith('actor');
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it("administrateur actif de l'agence : vrai sans lire les permissions", async () => {
    mockIsActiveTenantAdmin.mockResolvedValue(true);
    perms({ target: ['A', 'Z'] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(true);
    expect(mockIsActiveTenantAdmin).toHaveBeenCalledWith('actor', T);
    expect(mockGetUserPermissions).not.toHaveBeenCalled();
  });

  it('droits de la cible tous détenus par l’acteur : vrai, lectures fraîches de la cible puis de l’acteur', async () => {
    perms({ target: ['A', 'B'], actor: ['A', 'B', 'C'] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(true);
    expect(mockGetUserPermissions.mock.calls).toEqual([
      ['target', T, { fresh: true }],
      ['actor', T, { fresh: true }]
    ]);
  });

  it('droits identiques : vrai', async () => {
    perms({ target: ['A', 'B'], actor: ['B', 'A'] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(true);
  });

  it('une seule permission de la cible manque à l’acteur : faux', async () => {
    perms({ target: ['A', 'B', 'Z'], actor: ['A', 'B', 'C'] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(false);
  });

  it('acteur sans permission face à une cible qui en a : faux', async () => {
    perms({ target: ['A'] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(false);
  });

  it('cible sans permission effective : vrai, l’acteur n’est pas relu', async () => {
    perms({ target: [] });
    await expect(actorCoversMemberPermissions('actor', 'target', T)).resolves.toBe(true);
    expect(mockGetUserPermissions).toHaveBeenCalledTimes(1);
    expect(mockGetUserPermissions).toHaveBeenCalledWith('target', T, { fresh: true });
  });
});
