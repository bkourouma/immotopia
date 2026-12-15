/**
 * Service et contrôleur du dossier de sortie (spec 053, lot 4, contracts.md §3).
 * Dépendances simulées : aucune base de données.
 */
const mockTx = {
  $queryRaw: jest.fn(),
  rentalLease: { findFirst: jest.fn() },
  leaseExit: { findFirst: jest.fn(), update: jest.fn() },
  leaseExitStep: { updateMany: jest.fn(), update: jest.fn() },
  leaseInspection: { findFirst: jest.fn() },
  leaseNotice: { findFirst: jest.fn() }
};
const mockPrisma = {
  $transaction: jest.fn(),
  rentalLease: { findFirst: jest.fn() },
  leaseExit: { findFirst: jest.fn(), findMany: jest.fn() },
  rentalSecurityDeposit: { findMany: jest.fn() }
};
const mockLoadDto = jest.fn();
const mockLoadContexts = jest.fn();
const mockOpenTx = jest.fn();
const mockSetRelisting = jest.fn();
const mockProvisional = jest.fn();
const mockKeys = jest.fn();
const mockRefund = jest.fn();

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/permission-service', () => ({ hasPermission: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ recordAuditEvent: jest.fn() }));
jest.mock('../../src/lib/lease-lifecycle/service', () => ({ getFinalSettlement: jest.fn() }));
jest.mock('../../src/services/rental-deposit-service', () => ({
  createDepositMovement: jest.fn(),
  computeDepositBalance: (d: { collected_amount: unknown; refunded_amount: unknown; forfeited_amount: unknown }) =>
    Number(d.collected_amount) - Number(d.refunded_amount) - Number(d.forfeited_amount)
}));
jest.mock('../../src/lib/lease-endings/exit-open', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/exit-open'),
  openLeaseExitTx: (...args: unknown[]) => mockOpenTx(...args)
}));
jest.mock('../../src/lib/lease-endings/relisting', () => ({
  setRelistingAvailability: (...args: unknown[]) => mockSetRelisting(...args)
}));
jest.mock('../../src/lib/lease-endings/exit/keys-handover', () => ({
  recordKeysHandoverForExit: (...args: unknown[]) => mockKeys(...args)
}));
jest.mock('../../src/lib/lease-endings/exit/deposit-refund', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/exit/deposit-refund'),
  refundDepositForExit: (...args: unknown[]) => mockRefund(...args)
}));
jest.mock('../../src/lib/lease-endings/exit/final-statement', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/exit/final-statement'),
  computeProvisionalStatement: (...args: unknown[]) => mockProvisional(...args)
}));
jest.mock('../../src/lib/lease-endings/exit/exit-dto', () => ({
  ...jest.requireActual('../../src/lib/lease-endings/exit/exit-dto'),
  loadLeaseExitDto: (...args: unknown[]) => mockLoadDto(...args),
  loadLeaseExitListContexts: (...args: unknown[]) => mockLoadContexts(...args),
  loadExitUserRefs: async () => new Map()
}));

import { AppError, NotFoundError } from '../../src/middleware/error-middleware';
import {
  cancelExit,
  completeExit,
  getLeaseExit,
  listExits,
  lockFinalStatement,
  openLeaseExit,
  recordKeysHandover,
  refundDeposit,
  updateExit,
  updateExitStep
} from '../../src/services/lease-exit-service';
import { recordKeysHandoverHandler, updateExitHandler } from '../../src/controllers/lease-exit-controller';

const TENANT = 'tenant-a';
const ACTOR = 'user-1';
const LEASE = '11111111-1111-4111-8111-111111111111';
const EXIT = '22222222-2222-4222-8222-222222222222';
const CODES = [
  'ANNOUNCEMENT',
  'PRE_VISIT',
  'RELETTING',
  'EXIT_INSPECTION',
  'KEYS_HANDOVER',
  'FINAL_STATEMENT',
  'DEPOSIT_REFUND',
  'END_CERTIFICATE',
  'CLOSING'
];

type Overrides = Record<string, unknown>;

function makeExit(
  overrides: Overrides = {},
  statuses: Record<string, string> = {},
  stepData: Record<string, unknown> = {}
) {
  return {
    id: EXIT,
    tenantId: TENANT,
    leaseId: LEASE,
    reason: 'TERMINATION',
    status: 'OPEN',
    legalCaseId: null,
    plannedDepartureDate: null,
    keysReturnedAt: null,
    keysCount: null,
    meters: null,
    tenantNewAddress: null,
    depositRefundDeadline: null,
    finalStatement: null,
    finalStatementLockedAt: null,
    openedAt: new Date('2026-12-01T10:00:00.000Z'),
    openedByUserId: ACTOR,
    completedAt: null,
    canceledAt: null,
    cancelReason: null,
    steps: CODES.map((code, index) => ({
      id: `step-${code}`,
      tenantId: TENANT,
      exitId: EXIT,
      code,
      position: index + 1,
      status: statuses[code] ?? 'TODO',
      doneAt: null,
      doneByUserId: null,
      note: null,
      data: stepData[code] ?? null
    })),
    ...overrides
  };
}

const STATEMENT = {
  depositHeld: '300000.00',
  arrears: '0.00',
  deductions: [] as Array<{ label: string; amount: string; source: 'INSPECTION' | 'MANUAL' }>,
  deductionsTotal: '0.00',
  balance: '300000.00',
  currency: 'FCFA',
  computedAt: '2026-12-14T10:00:00.000Z'
};

const dto = { id: EXIT, status: 'OPEN' };

beforeEach(() => {
  jest.resetAllMocks();
  mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
  mockTx.$queryRaw.mockResolvedValue([{ id: LEASE }]);
  mockTx.rentalLease.findFirst.mockResolvedValue({ status: 'ACTIVE', closed_at: null, relisting_available_from: null });
  mockTx.leaseExit.findFirst.mockResolvedValue(makeExit());
  mockLoadDto.mockResolvedValue(dto);
  mockProvisional.mockResolvedValue({ ...STATEMENT });
});

const updatedStep = (code: string) =>
  mockTx.leaseExitStep.updateMany.mock.calls.find(call => call[0].where.code === code)?.[0];

describe('openLeaseExit', () => {
  const input = { reason: 'TERMINATION' as const };

  it('ouvre la sortie sous verrou et renvoie le DTO', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(null);
    mockOpenTx.mockResolvedValue({ id: EXIT });
    await expect(openLeaseExit(TENANT, ACTOR, LEASE, input)).resolves.toBe(dto);
    expect(mockTx.$queryRaw).toHaveBeenCalled();
    expect(mockOpenTx).toHaveBeenCalledWith(mockTx, expect.objectContaining({ tenantId: TENANT, leaseId: LEASE }));
  });

  it('409 EXIT_ALREADY_OPEN si une sortie est ouverte', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue({ id: 'autre' });
    await expect(openLeaseExit(TENANT, ACTOR, LEASE, input)).rejects.toMatchObject({
      statusCode: 409,
      code: 'EXIT_ALREADY_OPEN'
    });
    expect(mockOpenTx).not.toHaveBeenCalled();
  });

  it('400 pour un bail brouillon', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({ status: 'DRAFT', closed_at: null });
    await expect(openLeaseExit(TENANT, ACTOR, LEASE, input)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('409 LEASE_CLOSED pour un bail clos', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({ status: 'ENDED', closed_at: new Date() });
    await expect(openLeaseExit(TENANT, ACTOR, LEASE, input)).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
  });

  it('404 pour un congé d’une autre agence', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(null);
    mockTx.leaseNotice.findFirst.mockResolvedValue(null);
    await expect(
      openLeaseExit(TENANT, ACTOR, LEASE, { ...input, noticeId: '33333333-3333-4333-8333-333333333333' })
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('identifiants et agence', () => {
  it('un identifiant de sortie mal formé répond 404 (contrôleur)', async () => {
    const next = jest.fn();
    const req = { params: { exitId: 'pas-un-uuid' }, body: { plannedDepartureDate: null }, query: {} };
    await (updateExitHandler as unknown as (...a: unknown[]) => Promise<void>)(req, { json: jest.fn() }, next);
    expect(next).toHaveBeenCalledWith(expect.any(NotFoundError));
  });

  it('sortie d’une autre agence = 404 en écriture', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(null);
    await expect(updateExit(TENANT, ACTOR, EXIT, { plannedDepartureDate: null })).rejects.toBeInstanceOf(NotFoundError);
    await expect(cancelExit(TENANT, ACTOR, EXIT, { reason: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('bail d’une autre agence = 404 en lecture, null sans sortie', async () => {
    mockPrisma.rentalLease.findFirst.mockResolvedValue(null);
    await expect(getLeaseExit(TENANT, ACTOR, LEASE)).rejects.toBeInstanceOf(NotFoundError);
    mockPrisma.rentalLease.findFirst.mockResolvedValue({ id: LEASE });
    mockPrisma.leaseExit.findFirst.mockResolvedValue(null);
    await expect(getLeaseExit(TENANT, ACTOR, LEASE)).resolves.toBeNull();
  });

  it('une sortie terminée ou annulée refuse toute écriture (409)', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit({ status: 'COMPLETED' }));
    await expect(completeExit(TENANT, ACTOR, EXIT, {})).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('updateExitStep', () => {
  it.each(['KEYS_HANDOVER', 'FINAL_STATEMENT', 'DEPOSIT_REFUND', 'CLOSING'] as const)('%s : 400', async code => {
    await expect(updateExitStep(TENANT, ACTOR, EXIT, code as never, { status: 'DONE' as never })).rejects.toMatchObject(
      {
        statusCode: 400
      }
    );
  });

  it('EXIT_INSPECTION DONE refusé tant que l’état des lieux n’est pas finalisé', async () => {
    mockTx.leaseInspection.findFirst.mockResolvedValue(null);
    await expect(
      updateExitStep(TENANT, ACTOR, EXIT, 'EXIT_INSPECTION' as never, { status: 'DONE' as never })
    ).rejects.toMatchObject({ statusCode: 409, code: 'EXIT_STEP_ORDER' });
    expect(mockTx.leaseExitStep.update).not.toHaveBeenCalled();
  });

  it('EXIT_INSPECTION DONE accepté une fois finalisé', async () => {
    mockTx.leaseInspection.findFirst.mockResolvedValue({ id: 'insp' });
    await updateExitStep(TENANT, ACTOR, EXIT, 'EXIT_INSPECTION' as never, { status: 'DONE' as never });
    expect(mockTx.leaseInspection.findFirst.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      type: 'EXIT',
      status: 'FINALIZED'
    });
    expect(mockTx.leaseExitStep.update.mock.calls[0][0].data).toMatchObject({ status: 'DONE', doneByUserId: ACTOR });
  });

  it('remet doneAt à null quand l’étape n’est plus DONE', async () => {
    await updateExitStep(TENANT, ACTOR, EXIT, 'PRE_VISIT' as never, { status: 'IN_PROGRESS' as never, note: 'n' });
    expect(mockTx.leaseExitStep.update.mock.calls[0][0].data).toMatchObject({
      status: 'IN_PROGRESS',
      doneAt: null,
      doneByUserId: null,
      note: 'n'
    });
  });
});

describe('updateExit (disponibilité)', () => {
  it('passe par setRelistingAvailability et pose l’étape RELETTING', async () => {
    await updateExit(TENANT, ACTOR, EXIT, { availableFrom: '2027-01-15' });
    expect(mockSetRelisting).toHaveBeenCalledWith(mockTx, TENANT, LEASE, new Date('2027-01-15T00:00:00.000Z'));
    expect(updatedStep('RELETTING').data).toMatchObject({ status: 'DONE' });
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
  });

  it('retire la date : étape RELETTING à TODO', async () => {
    await updateExit(TENANT, ACTOR, EXIT, { availableFrom: null });
    expect(mockSetRelisting).toHaveBeenCalledWith(mockTx, TENANT, LEASE, null);
    expect(updatedStep('RELETTING').data).toMatchObject({ status: 'TODO', doneAt: null });
  });

  it('refusée (409) une fois les clés rendues', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit({ keysReturnedAt: new Date() }));
    await expect(updateExit(TENANT, ACTOR, EXIT, { availableFrom: '2027-01-15' })).rejects.toMatchObject({
      statusCode: 409
    });
    expect(mockSetRelisting).not.toHaveBeenCalled();
  });

  it('la date prévue de départ s’écrit sur la sortie', async () => {
    await updateExit(TENANT, ACTOR, EXIT, { plannedDepartureDate: '2027-02-01' });
    expect(mockTx.leaseExit.update.mock.calls[0][0].data).toEqual({
      plannedDepartureDate: new Date('2027-02-01T00:00:00.000Z')
    });
    expect(mockSetRelisting).not.toHaveBeenCalled();
  });
});

describe('remise des clés et restitution', () => {
  it('recordKeysHandover appelle la lib puis recharge le DTO', async () => {
    mockKeys.mockResolvedValue({});
    await expect(
      recordKeysHandover(TENANT, ACTOR, EXIT, { keysReturnedAt: '2026-12-14T09:00:00.000Z', keysCount: 3 })
    ).resolves.toBe(dto);
    expect(mockKeys).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: TENANT, exitId: EXIT, actorUserId: ACTOR, keysCount: 3 })
    );
    expect(mockLoadDto).toHaveBeenCalledWith(mockPrisma, TENANT, EXIT);
  });

  const keysBody = { keysReturnedAt: '2026-12-14T09:00:00.000Z', keysCount: 3 };

  it('rejeu après arrêt du décompte : aucune vérification amont, statut de libération renvoyé', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit({ finalStatementLockedAt: new Date() }));
    mockKeys.mockResolvedValue({ replayed: true, propertyRelisting: 'AVAILABLE_SET' });
    const response = await recordKeysHandover(TENANT, ACTOR, EXIT, keysBody);
    expect(response).toEqual({ ...dto, propertyRelisting: { status: 'AVAILABLE_SET' } });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('échec de libération du bien : réponse normale avec FAILED et la raison', async () => {
    mockKeys.mockResolvedValue({
      replayed: false,
      propertyRelisting: 'FAILED',
      propertyRelistingReason: 'Statut du bien non modifiable'
    });
    await expect(recordKeysHandover(TENANT, ACTOR, EXIT, keysBody)).resolves.toEqual({
      ...dto,
      propertyRelisting: { status: 'FAILED', reason: 'Statut du bien non modifiable' }
    });
  });

  it('une erreur de la lib (décompte arrêté, dates différentes) remonte telle quelle', async () => {
    mockKeys.mockRejectedValue(new AppError('Décompte arrêté.', 409, 'CONFLICT'));
    await expect(recordKeysHandover(TENANT, ACTOR, EXIT, keysBody)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockLoadDto).not.toHaveBeenCalled();
  });

  it('contrôleur : pas de contexte agence = 403, jamais de repli sur req.params.tenantId', async () => {
    const next = jest.fn();
    const req = { params: { exitId: EXIT, tenantId: TENANT }, body: keysBody, query: {}, user: { userId: ACTOR } };
    await (recordKeysHandoverHandler as unknown as (...a: unknown[]) => Promise<void>)(req, { json: jest.fn() }, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
    expect(mockKeys).not.toHaveBeenCalled();
  });

  it('contrôleur : l’agence du contexte est transmise au service', async () => {
    mockKeys.mockResolvedValue({ replayed: false, propertyRelisting: 'ALREADY_AVAILABLE' });
    const json = jest.fn();
    const req = {
      params: { exitId: EXIT, tenantId: 'autre-agence' },
      body: keysBody,
      query: {},
      user: { userId: ACTOR },
      tenantContext: { tenantId: TENANT }
    };
    await (recordKeysHandoverHandler as unknown as (...a: unknown[]) => Promise<void>)(req, { json }, jest.fn());
    expect(mockKeys).toHaveBeenCalledWith(expect.objectContaining({ tenantId: TENANT }));
    expect(json).toHaveBeenCalledWith({
      success: true,
      data: { ...dto, propertyRelisting: { status: 'ALREADY_AVAILABLE' } }
    });
  });

  it('refundDeposit appelle la lib puis recharge le DTO', async () => {
    mockRefund.mockResolvedValue({});
    await expect(
      refundDeposit(TENANT, ACTOR, EXIT, {
        refundAmount: '100000.00',
        forfeitAmount: '0.00',
        paidAt: '2026-12-20',
        method: 'CASH'
      })
    ).resolves.toBe(dto);
    expect(mockRefund).toHaveBeenCalledWith(
      expect.objectContaining({ refundAmount: '100000.00', reference: null, exitId: EXIT })
    );
  });
});

describe('lockFinalStatement', () => {
  const keysDone = { keysReturnedAt: new Date('2026-12-14T09:00:00.000Z') };

  it('409 EXIT_STEP_ORDER sans remise des clés', async () => {
    await expect(lockFinalStatement(TENANT, ACTOR, EXIT, {})).rejects.toMatchObject({
      statusCode: 409,
      code: 'EXIT_STEP_ORDER'
    });
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
  });

  it('retenues manuelles : solde recalculé, étape DONE', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit(keysDone));
    await lockFinalStatement(TENANT, ACTOR, EXIT, { deductions: [{ label: 'Peinture', amount: '50000' }] });
    const data = mockTx.leaseExit.update.mock.calls[0][0].data;
    expect(data.finalBalance).toBe('250000.00');
    expect(data.finalStatement).toMatchObject({
      deductionsTotal: '50000.00',
      deductions: [{ label: 'Peinture', amount: '50000.00', source: 'MANUAL' }]
    });
    expect(data.finalStatementLockedAt).toBeInstanceOf(Date);
    expect(data.finalStatementLockedBy).toBe(ACTOR);
    expect(updatedStep('FINAL_STATEMENT').data).toMatchObject({ status: 'DONE' });
  });

  it('réarrêt : le corps remplace les retenues manuelles précédentes', async () => {
    const previous = {
      ...STATEMENT,
      deductions: [{ label: 'Ancienne', amount: '10000.00', source: 'MANUAL' }],
      deductionsTotal: '10000.00',
      balance: '290000.00'
    };
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit({ ...keysDone, finalStatement: previous }));
    await lockFinalStatement(TENANT, ACTOR, EXIT, { deductions: [{ label: 'Nouvelle', amount: '20000' }] });
    const data = mockTx.leaseExit.update.mock.calls[0][0].data;
    expect(data.finalStatement.deductions).toEqual([{ label: 'Nouvelle', amount: '20000.00', source: 'MANUAL' }]);
    expect(data.finalBalance).toBe('280000.00');
  });

  it('réarrêt sans `deductions` : retenues manuelles conservées', async () => {
    const previous = {
      ...STATEMENT,
      deductions: [{ label: 'Ancienne', amount: '10000.00', source: 'MANUAL' }],
      deductionsTotal: '10000.00',
      balance: '290000.00'
    };
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit({ ...keysDone, finalStatement: previous }));
    await lockFinalStatement(TENANT, ACTOR, EXIT, {});
    expect(mockTx.leaseExit.update.mock.calls[0][0].data.finalBalance).toBe('290000.00');
  });

  it('réarrêt refusé quand la restitution est DONE', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit(keysDone, { DEPOSIT_REFUND: 'DONE' }));
    await expect(lockFinalStatement(TENANT, ACTOR, EXIT, {})).rejects.toMatchObject({ statusCode: 409 });
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
  });

  it('réarrêt refusé quand une part de la restitution est engagée', async () => {
    const data = {
      kind: 'DEPOSIT_REFUND_PROGRESS',
      history: [],
      current: {
        planId: 'p',
        parts: [
          { type: 'REFUND', status: 'IN_FLIGHT' },
          { type: 'FORFEIT', status: 'PENDING' }
        ]
      }
    };
    mockTx.leaseExit.findFirst.mockResolvedValue(
      makeExit(keysDone, { DEPOSIT_REFUND: 'IN_PROGRESS' }, { DEPOSIT_REFUND: data })
    );
    await expect(lockFinalStatement(TENANT, ACTOR, EXIT, {})).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe('completeExit', () => {
  it('refusé avec une erreur par étape obligatoire manquante', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(
      makeExit({}, { EXIT_INSPECTION: 'DONE', KEYS_HANDOVER: 'DONE', END_CERTIFICATE: 'NOT_APPLICABLE' })
    );
    const error = await completeExit(TENANT, ACTOR, EXIT, {}).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ statusCode: 409, code: 'EXIT_STEP_ORDER' });
    expect(error.errors.map((e: { field: string }) => e.field)).toEqual(['FINAL_STATEMENT', 'DEPOSIT_REFUND']);
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
  });

  it('accepté : CLOSING DONE, sortie COMPLETED', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(
      makeExit(
        {},
        {
          EXIT_INSPECTION: 'DONE',
          KEYS_HANDOVER: 'DONE',
          FINAL_STATEMENT: 'DONE',
          DEPOSIT_REFUND: 'DONE',
          END_CERTIFICATE: 'DONE'
        }
      )
    );
    await expect(completeExit(TENANT, ACTOR, EXIT, { note: 'ok' })).resolves.toBe(dto);
    expect(updatedStep('CLOSING').data).toMatchObject({ status: 'DONE', note: 'ok' });
    expect(mockTx.leaseExit.update.mock.calls[0][0].data).toMatchObject({
      status: 'COMPLETED',
      completedByUserId: ACTOR
    });
  });
});

describe('cancelExit', () => {
  it('refusée après la remise des clés', async () => {
    mockTx.leaseExit.findFirst.mockResolvedValue(makeExit({ keysReturnedAt: new Date() }));
    await expect(cancelExit(TENANT, ACTOR, EXIT, { reason: 'Erreur' })).rejects.toMatchObject({ statusCode: 409 });
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
  });

  it('remet relisting_available_from à null', async () => {
    mockTx.rentalLease.findFirst.mockResolvedValue({
      status: 'ACTIVE',
      closed_at: null,
      relisting_available_from: new Date('2027-01-01')
    });
    await cancelExit(TENANT, ACTOR, EXIT, { reason: 'Le locataire reste' });
    expect(mockSetRelisting).toHaveBeenCalledWith(mockTx, TENANT, LEASE, null);
    expect(mockTx.leaseExit.update.mock.calls[0][0].data).toMatchObject({
      status: 'CANCELED',
      cancelReason: 'Le locataire reste'
    });
  });

  it('sans date de remise en location, setRelistingAvailability n’est pas appelé', async () => {
    await cancelExit(TENANT, ACTOR, EXIT, { reason: 'Le locataire reste' });
    expect(mockSetRelisting).not.toHaveBeenCalled();
  });
});

describe('listExits', () => {
  const lease = (n: string) => ({
    id: n,
    leaseNumber: `BAIL-${n}`,
    status: 'ACTIVE',
    property: { id: `p${n}`, title: `Villa ${n}`, internalReference: null, address: null },
    renter: { clientId: `c${n}`, name: `Locataire ${n}` }
  });
  const past = new Date(Date.now() - 5 * 86_400_000);
  const future = new Date(Date.now() + 5 * 86_400_000);

  const a = makeExit(
    { id: 'a', leaseId: 'la', depositRefundDeadline: past },
    { KEYS_HANDOVER: 'DONE', EXIT_INSPECTION: 'DONE', RELETTING: 'DONE', PRE_VISIT: 'DONE', ANNOUNCEMENT: 'DONE' }
  );
  const b = makeExit({ id: 'b', leaseId: 'lb', depositRefundDeadline: future }, { ANNOUNCEMENT: 'DONE' });
  const c = makeExit({ id: 'c', leaseId: 'lc', depositRefundDeadline: past }, { ANNOUNCEMENT: 'DONE' });

  beforeEach(() => {
    mockPrisma.leaseExit.findMany.mockResolvedValue([b, a, c]);
    mockLoadContexts.mockResolvedValue(
      new Map([
        ['a', { lease: lease('a'), availableFrom: null, exitInspectionId: null, noticeId: null }],
        ['b', { lease: lease('b'), availableFrom: null, exitInspectionId: null, noticeId: null }],
        ['c', { lease: lease('c'), availableFrom: null, exitInspectionId: null, noticeId: null }]
      ])
    );
  });

  it('statut OPEN par défaut, tri par échéance la plus proche, pagination', async () => {
    const result = await listExits(TENANT, ACTOR, {}, { page: 1, limit: 2 });
    expect(mockPrisma.leaseExit.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      status: { in: ['OPEN'] }
    });
    expect(mockPrisma.leaseExit.findMany.mock.calls[0][0].take).toBe(5000);
    expect(result.items.map(i => i.id)).toEqual(['a', 'c']);
    expect(result.pagination).toEqual({ page: 1, limit: 2, total: 3, totalPages: 2 });
    expect(result.items[0]).not.toHaveProperty('provisionalStatement');
  });

  it('filtre par étape courante', async () => {
    const result = await listExits(TENANT, ACTOR, { step: 'FINAL_STATEMENT' as never });
    expect(result.items.map(i => i.id)).toEqual(['a']);
  });

  it('depositOverdue : échéance dépassée ET dépôt encore détenu', async () => {
    mockPrisma.rentalSecurityDeposit.findMany.mockResolvedValue([
      { lease_id: 'la', collected_amount: 300000, refunded_amount: 300000, forfeited_amount: 0 },
      { lease_id: 'lc', collected_amount: 300000, refunded_amount: 0, forfeited_amount: 0 }
    ]);
    const result = await listExits(TENANT, ACTOR, { depositOverdue: 'true' });
    expect(result.items.map(i => i.id)).toEqual(['c']);
    expect(mockPrisma.rentalSecurityDeposit.findMany.mock.calls[0][0].where.tenant_id).toBe(TENANT);
  });

  it('recherche sur le numéro de bail, le bien ou le locataire', async () => {
    const result = await listExits(TENANT, ACTOR, { search: 'villa b' });
    expect(result.items.map(i => i.id)).toEqual(['b']);
  });
});
