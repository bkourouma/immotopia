/**
 * Spec 053, R2 E.3 : le contrôleur du tableau des fins de bail ne transmet l'identifiant
 * du dossier de contentieux qu'avec `RENTAL_LITIGATION_VIEW`.
 */
const mockHasPermission = jest.fn();
const mockList = jest.fn();

jest.mock('../../src/services/permission-service', () => ({
  hasPermission: (...args: unknown[]) => mockHasPermission(...args)
}));
jest.mock('../../src/services/lease-endings-service', () => ({
  bulkUpdateEndingTerms: jest.fn(),
  getLeaseEndingCounters: jest.fn(),
  getLeaseEndingSettingsData: jest.fn(),
  getLeaseEndingTerms: jest.fn(),
  listLeaseEndings: (...args: unknown[]) => mockList(...args),
  updateLeaseEndingSettings: jest.fn(),
  updateLeaseEndingTerms: jest.fn()
}));

import { listLeaseEndingsHandler } from '../../src/controllers/lease-endings-controller';

const makeReq = (): any => ({ query: {}, tenantContext: { tenantId: 'tenant-a' }, user: { userId: 'u1' } });
const makeRes = (): any => ({ json: jest.fn() });

beforeEach(() => {
  jest.resetAllMocks();
  mockList.mockResolvedValue({ data: [], pagination: {}, counters: {}, period: {} });
});

describe('listLeaseEndingsHandler : droit de contentieux', () => {
  it.each([true, false])('RENTAL_LITIGATION_VIEW = %s est transmis au service', async granted => {
    mockHasPermission.mockResolvedValue(granted);
    await listLeaseEndingsHandler(makeReq(), makeRes(), jest.fn());
    expect(mockHasPermission).toHaveBeenCalledWith('u1', 'RENTAL_LITIGATION_VIEW', 'tenant-a');
    expect(mockList.mock.calls[0][0]).toBe('tenant-a');
    expect(mockList.mock.calls[0][3]).toEqual({ canViewLitigation: granted });
  });
});
