/** Contrôleur d'imputation des retenues d'état des lieux : corps strict, auth, réponse. */
jest.mock('../../src/utils/database', () => ({ prisma: {} }));

const mockApply = jest.fn();
const mockExit = jest.fn();
const mockGetDeposit = jest.fn();
jest.mock('../../src/services/rental-deposit-inspection-service', () => ({
  applyInspectionDeductionsToDeposit: (...a: unknown[]) => mockApply(...a),
  getExitInspectionDeductions: (...a: unknown[]) => mockExit(...a)
}));
jest.mock('../../src/services/rental-deposit-service', () => ({
  createDeposit: jest.fn(),
  getDeposit: (...a: unknown[]) => mockGetDeposit(...a),
  createDepositMovement: jest.fn(),
  listDepositMovements: jest.fn(),
  computeDepositBalance: () => 123
}));

import { ZodError } from 'zod';
import { applyInspectionDeductionsHandler, getDepositHandler } from '../../src/controllers/rental-deposit-controller';
import { UnauthorizedError } from '../../src/middleware/error-middleware';

const UUID = '11111111-1111-4111-8111-111111111111';

async function run(handler: any, opts: { body?: any; user?: boolean } = {}) {
  const req: any = {
    params: { leaseId: 'lease-1' },
    body: opts.body ?? {},
    query: {},
    headers: {},
    tenantContext: { tenantId: 'tenant-a' },
    user: opts.user === false ? undefined : { userId: 'u1' }
  };
  const res: any = { statusCode: 200, body: undefined };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: any) => ((res.body = b), res);
  const next = jest.fn();
  await handler(req, res, next);
  return { res, next };
}

beforeEach(() => jest.clearAllMocks());

describe('applyInspectionDeductionsHandler', () => {
  it('appelle le service avec l’agence, le bail, l’état des lieux et l’acteur', async () => {
    mockApply.mockResolvedValue({ movement: { id: 'm1' }, appliedAmount: 10, uncoveredAmount: 0 });
    const { res } = await run(applyInspectionDeductionsHandler, { body: { inspectionId: UUID } });
    expect(mockApply).toHaveBeenCalledWith('tenant-a', 'lease-1', UUID, 'u1');
    expect(res.statusCode).toBe(201);
    expect(res.body.data.appliedAmount).toBe(10);
  });

  it.each([[{}], [{ inspectionId: 'pas-un-uuid' }], [{ inspectionId: UUID, extra: 1 }]])(
    'corps invalide %j : 400 via ZodError, service non appelé',
    async body => {
      const { next } = await run(applyInspectionDeductionsHandler, { body });
      expect(next.mock.calls[0][0]).toBeInstanceOf(ZodError);
      expect(mockApply).not.toHaveBeenCalled();
    }
  );

  it('sans utilisateur : 401', async () => {
    const { next } = await run(applyInspectionDeductionsHandler, { body: { inspectionId: UUID }, user: false });
    expect(next.mock.calls[0][0]).toBeInstanceOf(UnauthorizedError);
  });

  it('propage les erreurs typées du service', async () => {
    const err = new Error('boom');
    mockApply.mockRejectedValue(err);
    const { next } = await run(applyInspectionDeductionsHandler, { body: { inspectionId: UUID } });
    expect(next).toHaveBeenCalledWith(err);
  });
});

describe('getDepositHandler', () => {
  it('ajoute exit_inspection_deductions à la réponse', async () => {
    mockGetDeposit.mockResolvedValue({ id: 'dep-1' });
    const info = { inspectionId: UUID, inspectionDate: new Date(), total: 5, applied: false };
    mockExit.mockResolvedValue(info);
    const { res } = await run(getDepositHandler);
    expect(mockExit).toHaveBeenCalledWith('tenant-a', 'lease-1', 'dep-1');
    expect(res.body.data.exit_inspection_deductions).toBe(info);
    expect(res.body.data.current_balance).toBe(123);
  });
});
