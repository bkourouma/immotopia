/**
 * Spec 053, lot R2 (E.5) : `lease-inspection-controller` et `lease-lifecycle-controller`
 * n'acceptent que l'agence posée par `requireTenantAccess` (`req.tenantContext`), jamais
 * `req.params.tenantId`. Handlers appelés directement, services mockés à leur frontière.
 */

jest.mock('../../src/lib/lease-inspections/service', () => ({
  addInspectionPhoto: jest.fn(),
  compareInspectionsForLease: jest.fn(),
  createInspection: jest.fn(),
  deleteInspection: jest.fn(),
  deleteInspectionPhoto: jest.fn(),
  getInspectionPhotoFile: jest.fn(),
  listInspections: jest.fn(),
  updateInspection: jest.fn(),
  finalizeInspection: jest.fn()
}));
jest.mock('../../src/lib/lease-lifecycle/service', () => ({
  getFinalSettlement: jest.fn(),
  getLeaseEvents: jest.fn(),
  recordAmendment: jest.fn(),
  renewLease: jest.fn(),
  reviseRent: jest.fn(),
  terminateLease: jest.fn()
}));

import * as inspectionService from '../../src/lib/lease-inspections/service';
import * as lifecycleService from '../../src/lib/lease-lifecycle/service';
import * as inspectionCtrl from '../../src/controllers/lease-inspection-controller';
import * as lifecycleCtrl from '../../src/controllers/lease-lifecycle-controller';
import { ForbiddenError } from '../../src/middleware/error-middleware';

type Row = Record<string, any>;

const CTX_TENANT = 'tenant-ctx';
const PARAM_TENANT = 'tenant-param';
const LEASE = '22222222-2222-4222-8222-222222222222';

function run(handler: any, req: Row) {
  return new Promise<{ status?: number; body?: any; error?: any }>(resolve => {
    const res: any = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: any) {
        resolve({ status: this.statusCode, body });
      }
    };
    handler({ params: {}, body: {}, query: {}, user: { userId: 'user-1' }, ...req }, res, (error: any) =>
      resolve({ error })
    );
  });
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('états des lieux : agence du contexte uniquement', () => {
  it("sans contexte d'agence : ForbiddenError même si params.tenantId est présent, service non appelé", async () => {
    const out = await run(inspectionCtrl.listInspectionsHandler, {
      params: { tenantId: PARAM_TENANT, leaseId: LEASE }
    });
    expect(out.error).toBeInstanceOf(ForbiddenError);
    expect(out.error.statusCode).toBe(403);
    expect(inspectionService.listInspections).not.toHaveBeenCalled();
  });

  it("avec contexte : l'agence transmise au service est celle du contexte, jamais celle de params", async () => {
    (inspectionService.listInspections as jest.Mock).mockResolvedValue([]);
    const out = await run(inspectionCtrl.listInspectionsHandler, {
      params: { tenantId: PARAM_TENANT, leaseId: LEASE },
      tenantContext: { tenantId: CTX_TENANT }
    });
    expect(out.status).toBe(200);
    expect(inspectionService.listInspections).toHaveBeenCalledWith(CTX_TENANT, LEASE);
  });
});

describe('cycle de vie du bail : agence du contexte uniquement', () => {
  it("sans contexte d'agence : ForbiddenError même si params.tenantId est présent, service non appelé", async () => {
    const out = await run(lifecycleCtrl.getLeaseEventsHandler, {
      params: { tenantId: PARAM_TENANT, leaseId: LEASE }
    });
    expect(out.error).toBeInstanceOf(ForbiddenError);
    expect(out.error.statusCode).toBe(403);
    expect(lifecycleService.getLeaseEvents).not.toHaveBeenCalled();
  });

  it("avec contexte : l'agence transmise au service est celle du contexte, jamais celle de params", async () => {
    (lifecycleService.getLeaseEvents as jest.Mock).mockResolvedValue([]);
    const out = await run(lifecycleCtrl.getLeaseEventsHandler, {
      params: { tenantId: PARAM_TENANT, leaseId: LEASE },
      tenantContext: { tenantId: CTX_TENANT }
    });
    expect(out.status).toBe(200);
    expect(lifecycleService.getLeaseEvents).toHaveBeenCalledWith(CTX_TENANT, LEASE);
  });
});
