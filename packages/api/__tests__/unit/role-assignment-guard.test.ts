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

import { actorMayAssignRoles, assertActorMayAssignRoles } from '../../src/services/role-assignment-guard';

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
