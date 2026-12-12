import { isSensitivePath } from '../../src/lib/ai/gateway/path-rules';

/**
 * Profils d'utilisateurs de l'agence : gérer des droits n'est jamais pilotable par l'assistant
 * (risque d'élévation de privilèges par une consigne injectée), en lecture comme en écriture.
 */
describe('passerelle IA : profils d’utilisateurs de l’agence', () => {
  it.each([
    '/api/tenants/:tenantId/roles',
    '/api/tenants/:tenantId/roles/permissions',
    '/api/tenants/:tenantId/roles/capabilities',
    '/api/tenants/:tenantId/roles/:roleId',
    '/api/tenants/:tenantId/Roles/:roleId'
  ])('%s est sensible', path => {
    expect(isSensitivePath(path)).toBe(true);
  });

  it.each([
    '/api/tenants/:tenantId/crm/contacts/:contactId/roles',
    '/api/tenants/:tenantId/users',
    '/api/tenants/:tenantId/members/assignable',
    '/api/roles'
  ])('%s reste ordinaire', path => {
    expect(isSensitivePath(path)).toBe(false);
  });
});
