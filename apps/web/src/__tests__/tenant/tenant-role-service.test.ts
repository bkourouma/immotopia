import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

import apiClient from '../../utils/api-client';
import {
  createTenantRole,
  deleteTenantRole,
  getTenantRole,
  getTenantRoleCapabilities,
  listAssignablePermissions,
  listTenantRoles,
  updateTenantRole
} from '../../services/tenant-role-service';

const get = apiClient.get as unknown as ReturnType<typeof vi.fn>;
const post = apiClient.post as unknown as ReturnType<typeof vi.fn>;
const patch = apiClient.patch as unknown as ReturnType<typeof vi.fn>;
const del = apiClient.delete as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => {
  [get, post, patch, del].forEach(fn => fn.mockReset());
});

describe('tenant-role-service', () => {
  it('listTenantRoles : GET /tenants/:id/roles', async () => {
    get.mockResolvedValue({ data: { success: true, data: [{ id: 'r1' }] } });
    expect(await listTenantRoles('t1')).toEqual([{ id: 'r1' }]);
    expect(get).toHaveBeenCalledWith('/tenants/t1/roles');
  });

  it('listAssignablePermissions : GET /tenants/:id/roles/permissions', async () => {
    get.mockResolvedValue({ data: { data: [{ key: 'CRM_VIEW', description: null }] } });
    expect(await listAssignablePermissions('t1')).toEqual([{ key: 'CRM_VIEW', description: null }]);
    expect(get).toHaveBeenCalledWith('/tenants/t1/roles/permissions');
  });

  it('getTenantRole : GET /tenants/:id/roles/:roleId', async () => {
    get.mockResolvedValue({ data: { data: { id: 'r1', permissionKeys: ['A'] } } });
    expect(await getTenantRole('t1', 'r1')).toEqual({ id: 'r1', permissionKeys: ['A'] });
    expect(get).toHaveBeenCalledWith('/tenants/t1/roles/r1');
  });

  it('createTenantRole : POST /tenants/:id/roles avec le corps', async () => {
    const input = { name: 'Négociateur', description: null, permissionKeys: ['CRM_VIEW'] };
    post.mockResolvedValue({ data: { data: { id: 'r2', ...input } } });
    expect(await createTenantRole('t1', input)).toEqual({ id: 'r2', ...input });
    expect(post).toHaveBeenCalledWith('/tenants/t1/roles', input);
  });

  it('updateTenantRole : PATCH /tenants/:id/roles/:roleId avec le corps', async () => {
    patch.mockResolvedValue({ data: { data: { id: 'r2', name: 'Autre' } } });
    expect(await updateTenantRole('t1', 'r2', { name: 'Autre' })).toEqual({ id: 'r2', name: 'Autre' });
    expect(patch).toHaveBeenCalledWith('/tenants/t1/roles/r2', { name: 'Autre' });
  });

  it('getTenantRoleCapabilities : GET /tenants/:id/roles/capabilities', async () => {
    const caps = { customRolesAvailable: false, includedInPacks: ['Agence'], customRoleCount: 1, maxCustomRoles: 50 };
    get.mockResolvedValue({ data: { data: caps } });
    expect(await getTenantRoleCapabilities('t1')).toEqual(caps);
    expect(get).toHaveBeenCalledWith('/tenants/t1/roles/capabilities');
  });

  it('deleteTenantRole : DELETE /tenants/:id/roles/:roleId, ne renvoie rien', async () => {
    del.mockResolvedValue({ data: { success: true } });
    expect(await deleteTenantRole('t1', 'r2')).toBeUndefined();
    expect(del).toHaveBeenCalledWith('/tenants/t1/roles/r2');
  });
});
