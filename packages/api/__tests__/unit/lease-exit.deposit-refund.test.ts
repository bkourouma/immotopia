/**
 * Restitution du dépôt de garantie d'un dossier de sortie (spec 053, lot 4).
 * Base simulée en mémoire : sortie, étape DEPOSIT_REFUND (data JSON copiée à
 * chaque lecture et écriture, comme en base), dépôt et mouvements.
 */
interface Movement {
  id: string;
  type: 'REFUND' | 'FORFEIT';
  amount: number;
  note: string;
}

interface State {
  exit: {
    id: string;
    tenantId: string;
    leaseId: string;
    status: string;
    finalStatementLockedAt: Date | null;
    finalBalance: number | null;
  };
  leaseClosedAt: Date | null;
  step: { id: string; status: string; data: unknown; doneAt: Date | null; doneByUserId: string | null };
  deposit: {
    id: string;
    currency: string;
    collected_amount: number;
    refunded_amount: number;
    forfeited_amount: number;
  } | null;
  movements: Movement[];
}

const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));
let state: State;

const mockTx = {
  leaseExit: {
    findFirst: jest.fn(async ({ where }: { where: { id: string; tenantId: string } }) =>
      where.id === state.exit.id && where.tenantId === state.exit.tenantId ? { ...state.exit } : null
    )
  },
  $queryRaw: jest.fn(async () => [{ id: state.exit.leaseId }]),
  rentalLease: {
    findFirst: jest.fn(async ({ where }: { where: { id: string; tenant_id: string } }) =>
      where.id === state.exit.leaseId && where.tenant_id === state.exit.tenantId
        ? { closed_at: state.leaseClosedAt }
        : null
    )
  },
  leaseExitStep: {
    findFirst: jest.fn(async ({ where }: { where: { tenantId: string; exitId: string; code: string } }) =>
      where.tenantId === state.exit.tenantId && where.exitId === state.exit.id && where.code === 'DEPOSIT_REFUND'
        ? { id: state.step.id, status: state.step.status, data: clone(state.step.data) }
        : null
    ),
    updateMany: jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const next = clone(data);
      state.step = {
        ...state.step,
        ...next,
        data: next.data,
        doneAt: 'doneAt' in data ? (data.doneAt as Date | null) : state.step.doneAt
      };
      return { count: 1 };
    })
  },
  rentalSecurityDeposit: {
    findFirst: jest.fn(async ({ where }: { where: { tenant_id: string; lease_id: string } }) =>
      state.deposit && where.tenant_id === state.exit.tenantId && where.lease_id === state.exit.leaseId
        ? { ...state.deposit }
        : null
    )
  },
  rentalDepositMovement: {
    findFirst: jest.fn(async ({ where }: { where: { type: string; note: { contains: string } } }) => {
      const found = state.movements.find(m => m.type === where.type && m.note.includes(where.note.contains));
      return found ? { id: found.id } : null;
    })
  }
};

const mockPrisma = {
  $transaction: jest.fn(async (cb: (tx: typeof mockTx) => unknown, _options?: unknown) => cb(mockTx))
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/services/audit-service', () => ({ recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/rental-deposit-service', () => ({
  computeDepositBalance: (d: { collected_amount: unknown; refunded_amount: unknown; forfeited_amount: unknown }) =>
    Number(d.collected_amount) - Number(d.refunded_amount) - Number(d.forfeited_amount),
  createDepositMovement: jest.fn()
}));

import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../src/middleware/error-middleware';
import { recordAuditEvent } from '../../src/services/audit-service';
import { createDepositMovement } from '../../src/services/rental-deposit-service';
import { logger } from '../../src/utils/logger';
import {
  DEPOSIT_MOVEMENT_FAILED,
  EXIT_TX_OPTIONS,
  hasEngagedDepositRefund,
  IN_FLIGHT_GRACE_MS,
  refundDepositForExit,
  type DepositRefundStepData
} from '../../src/lib/lease-endings/exit/deposit-refund';

const TENANT = 'tenant-a';
const EXIT = 'exit-1';
const LEASE = 'lease-1';
const DEPOSIT = 'deposit-1';
const ACTOR = 'user-1';
const NOW = new Date('2026-12-20T10:00:00.000Z');

const createMovement = createDepositMovement as jest.Mock;
const audit = recordAuditEvent as jest.Mock;
const warn = logger.warn as jest.Mock;

let movementSeq = 0;
/** Mouvement réussi : écrit le mouvement et met à jour les cumuls du dépôt. */
async function fakeCreateMovement(
  _tenantId: string,
  _depositId: string,
  type: 'REFUND' | 'FORFEIT',
  amount: number,
  _paymentId?: string,
  _installmentId?: string,
  note?: string
) {
  movementSeq += 1;
  const movement = { id: `mvt-${movementSeq}`, type, amount, note: note ?? '' };
  state.movements.push(movement);
  if (state.deposit) {
    if (type === 'REFUND') state.deposit.refunded_amount += amount;
    else state.deposit.forfeited_amount += amount;
  }
  return { id: movement.id };
}

function setup(overrides: Partial<Omit<State, 'exit'>> & { exit?: Partial<State['exit']> } = {}) {
  movementSeq = 0;
  state = {
    leaseClosedAt: null,
    step: { id: 'step-7', status: 'TODO', data: null, doneAt: null, doneByUserId: null },
    deposit: {
      id: DEPOSIT,
      currency: 'FCFA',
      collected_amount: 300000,
      refunded_amount: 0,
      forfeited_amount: 0
    },
    movements: [],
    ...overrides,
    exit: {
      id: EXIT,
      tenantId: TENANT,
      leaseId: LEASE,
      status: 'OPEN',
      finalStatementLockedAt: new Date('2026-12-18T10:00:00.000Z'),
      finalBalance: 250000,
      ...overrides.exit
    }
  };
  createMovement.mockImplementation(fakeCreateMovement);
}

const input = {
  tenantId: TENANT,
  exitId: EXIT,
  actorUserId: ACTOR,
  refundAmount: '250000.00',
  forfeitAmount: '50000.00',
  paidAt: '2026-12-20',
  method: 'BANK_TRANSFER',
  reference: 'VIR-0042',
  now: NOW
};

const stepData = () => state.step.data as DepositRefundStepData;
const isEngagedFree = (plan: DepositRefundStepData['current']) =>
  plan !== null && plan.parts.every(part => part.status === 'PENDING' || part.status === 'SKIPPED');
function currentPlan() {
  const plan = stepData().current;
  if (!plan) throw new Error("aucun plan de restitution dans l'étape");
  return plan;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('refundDepositForExit : refus', () => {
  it('décompte non arrêté : 409 EXIT_STEP_ORDER, aucun mouvement', async () => {
    setup({ exit: { finalStatementLockedAt: null } });
    const error = await refundDepositForExit(input).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('EXIT_STEP_ORDER');
    expect(createMovement).not.toHaveBeenCalled();
  });

  it('restitution + retenue au-delà du dépôt détenu : 400', async () => {
    setup({ exit: { finalBalance: 400000 } });
    const error = await refundDepositForExit({ ...input, refundAmount: '260000.00', forfeitAmount: '50000.00' }).catch(
      e => e
    );
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toContain('dépasse le dépôt détenu (300000.00)');
    expect(createMovement).not.toHaveBeenCalled();
  });

  it('restitution au-delà du solde arrêté : 400', async () => {
    setup({ exit: { finalBalance: 200000 } });
    const error = await refundDepositForExit({ ...input, refundAmount: '200000.01', forfeitAmount: '0' }).catch(e => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toContain('solde du décompte arrêté');
    expect(createMovement).not.toHaveBeenCalled();
  });

  it('solde arrêté négatif : aucune restitution possible (400), la retenue seule passe', async () => {
    setup({ exit: { finalBalance: -10000 } });
    await expect(refundDepositForExit({ ...input, refundAmount: '1.00', forfeitAmount: '0' })).rejects.toBeInstanceOf(
      BadRequestError
    );
    const result = await refundDepositForExit({ ...input, refundAmount: '0', forfeitAmount: '300000.00' });
    expect(result.stepStatus).toBe('DONE');
    expect(createMovement).toHaveBeenCalledTimes(1);
    expect(createMovement.mock.calls[0][2]).toBe('FORFEIT');
  });

  it('montant négatif ou mal formé : 400', async () => {
    setup();
    await expect(refundDepositForExit({ ...input, refundAmount: '-5.00' })).rejects.toBeInstanceOf(BadRequestError);
    await expect(refundDepositForExit({ ...input, forfeitAmount: 'abc' })).rejects.toBeInstanceOf(BadRequestError);
    await expect(refundDepositForExit({ ...input, paidAt: '2026-02-30' })).rejects.toBeInstanceOf(BadRequestError);
    expect(createMovement).not.toHaveBeenCalled();
  });

  it('centimes sur un dépôt en FCFA : 400 AVANT tout mouvement', async () => {
    setup();
    const error = await refundDepositForExit({ ...input, refundAmount: '100.00', forfeitAmount: '0.50' }).catch(e => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toBe('Le montant doit être un nombre entier en FCFA.');
    expect(createMovement).not.toHaveBeenCalled();
  });

  it("sortie d'une autre agence : NotFoundError", async () => {
    setup({ exit: { tenantId: 'tenant-b' } });
    await expect(refundDepositForExit(input)).rejects.toBeInstanceOf(NotFoundError);
    expect(createMovement).not.toHaveBeenCalled();
  });

  it('bail clos : 409 LEASE_CLOSED', async () => {
    setup({ leaseClosedAt: new Date('2026-12-19T00:00:00.000Z') });
    const error = await refundDepositForExit(input).catch(e => e);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(createMovement).not.toHaveBeenCalled();
  });

  it('sortie annulée : 409', async () => {
    setup({ exit: { status: 'CANCELED' } });
    await expect(refundDepositForExit(input)).rejects.toBeInstanceOf(ConflictError);
  });

  it('retenue au-delà de ce que le décompte met à la charge du locataire : 400, réarrêt demandé', async () => {
    // Détenu 300 000, solde arrêté 250 000 : à la charge du locataire = 50 000.
    setup({ exit: { finalBalance: 250000 } });
    const error = await refundDepositForExit({ ...input, refundAmount: '200000.00', forfeitAmount: '100000.00' }).catch(
      e => e
    );
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toContain('met à la charge du locataire (50000.00)');
    expect(error.message).toContain('arrêtez de nouveau le décompte avec cette retenue et son motif');
    expect(createMovement).not.toHaveBeenCalled();
    expect(state.step.data).toBeNull();

    // Exactement la part à sa charge : accepté.
    const result = await refundDepositForExit({ ...input, refundAmount: '200000.00', forfeitAmount: '50000.00' });
    expect(result.stepStatus).toBe('IN_PROGRESS');
    expect(result.depositHeldAfter).toBe('50000.00');
  });

  it('retenue plafonnée en tenant compte de ce qui reste à restituer après une première restitution', async () => {
    setup({ exit: { finalBalance: 250000 } });
    await refundDepositForExit({ ...input, refundAmount: '100000.00', forfeitAmount: '0' });
    // Détenu 200 000, reste à restituer 150 000 : retenue possible 50 000.
    await expect(
      refundDepositForExit({ ...input, refundAmount: '0', forfeitAmount: '50000.01', reference: 'VIR-2' })
    ).rejects.toBeInstanceOf(BadRequestError);
    const result = await refundDepositForExit({
      ...input,
      refundAmount: '150000.00',
      forfeitAmount: '50000.00',
      reference: 'VIR-2'
    });
    expect(result.stepStatus).toBe('DONE');
  });
});

describe('refundDepositForExit : mouvements', () => {
  it('REFUND puis FORFEIT, notes identifiant la sortie, étape DONE quand le détenu tombe à 0', async () => {
    setup();
    const result = await refundDepositForExit(input);

    // Toutes les transactions courtes portent les options du lot.
    expect(mockPrisma.$transaction.mock.calls.length).toBeGreaterThan(0);
    for (const call of mockPrisma.$transaction.mock.calls) {
      expect(call[1]).toBe(EXIT_TX_OPTIONS);
    }
    expect(EXIT_TX_OPTIONS).toEqual({ timeout: 15000, maxWait: 10000 });

    expect(createMovement).toHaveBeenCalledTimes(2);
    const [refundCall, forfeitCall] = createMovement.mock.calls;
    expect(refundCall.slice(0, 4)).toEqual([TENANT, DEPOSIT, 'REFUND', 250000]);
    expect(forfeitCall.slice(0, 4)).toEqual([TENANT, DEPOSIT, 'FORFEIT', 50000]);
    expect(createMovement.mock.invocationCallOrder[0]).toBeLessThan(createMovement.mock.invocationCallOrder[1]);
    for (const call of [refundCall, forfeitCall]) {
      expect(call[6]).toContain(EXIT);
      expect(call[6]).toContain('2026-12-20');
      expect(call[6]).toContain('virement');
      expect(call[6]).toContain('VIR-0042');
      expect(call[7]).toBe(ACTOR);
      expect(call[9]).toBe('BANK_TRANSFER');
    }

    expect(result).toEqual({
      exitId: EXIT,
      leaseId: LEASE,
      depositId: DEPOSIT,
      stepStatus: 'DONE',
      refundMovementId: 'mvt-1',
      forfeitMovementId: 'mvt-2',
      depositHeldAfter: '0.00',
      replayed: false
    });
    expect(state.step.status).toBe('DONE');
    expect(state.step.doneByUserId).toBe(ACTOR);
    const plan = currentPlan();
    expect(plan.parts.map(p => [p.type, p.status, p.movementId, p.amount])).toEqual([
      ['REFUND', 'DONE', 'mvt-1', '250000.00'],
      ['FORFEIT', 'DONE', 'mvt-2', '50000.00']
    ]);
    expect(plan.completedAt).toBe(NOW.toISOString());
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][1]).toMatchObject({
      actionKey: 'RENTAL_LEASE_UPDATED',
      entityType: 'LEASE_EXIT',
      entityId: EXIT,
      payload: { kind: 'LEASE_EXIT_DEPOSIT_REFUND', refundMovementId: 'mvt-1', forfeitMovementId: 'mvt-2' }
    });
  });

  it('écrit la progression AVANT le mouvement (part réservée) et APRÈS (id du mouvement)', async () => {
    setup();
    const seen: string[] = [];
    createMovement.mockImplementation(async (...args: Parameters<typeof fakeCreateMovement>) => {
      const part = currentPlan().parts.find(p => p.type === args[2]) ?? currentPlan().parts[0];
      seen.push(`${part.type}:${part.status}`);
      expect(args[6]).toContain(`${part.type}#${part.attemptId}`);
      return fakeCreateMovement(...args);
    });
    await refundDepositForExit(input);
    expect(seen).toEqual(['REFUND:IN_FLIGHT', 'FORFEIT:IN_FLIGHT']);
  });

  it("un montant nul n'appelle rien pour cette part", async () => {
    setup();
    await refundDepositForExit({ ...input, refundAmount: '250000.00', forfeitAmount: '0.00' });
    expect(createMovement).toHaveBeenCalledTimes(1);
    expect(createMovement.mock.calls[0][2]).toBe('REFUND');

    jest.clearAllMocks();
    // Solde arrêté nul : tout le dépôt est à la charge du locataire.
    setup({ exit: { finalBalance: 0 } });
    await refundDepositForExit({ ...input, refundAmount: '0', forfeitAmount: '300000.00' });
    expect(createMovement).toHaveBeenCalledTimes(1);
    expect(createMovement.mock.calls[0][2]).toBe('FORFEIT');
  });

  it('détenu restant > 0 : étape IN_PROGRESS', async () => {
    setup();
    const result = await refundDepositForExit({ ...input, refundAmount: '200000.00', forfeitAmount: '50000.00' });
    expect(result.stepStatus).toBe('IN_PROGRESS');
    expect(result.depositHeldAfter).toBe('50000.00');
    expect(state.step.status).toBe('IN_PROGRESS');
    expect(state.step.doneAt).toBeNull();
  });

  it('dépôt absent : 0/0 accepté, étape DONE sans mouvement ; montant non nul = 400', async () => {
    setup({ deposit: null, exit: { finalBalance: 0 } });
    await expect(refundDepositForExit({ ...input, refundAmount: '0', forfeitAmount: '10.00' })).rejects.toBeInstanceOf(
      BadRequestError
    );
    const result = await refundDepositForExit({ ...input, refundAmount: '0.00', forfeitAmount: '0.00' });
    expect(result).toMatchObject({ depositId: null, stepStatus: 'DONE', depositHeldAfter: '0.00' });
    expect(createMovement).not.toHaveBeenCalled();
    expect(state.step.status).toBe('DONE');
  });

  it('dépôt détenu à 0 : 0/0 accepté, étape DONE sans mouvement', async () => {
    setup({ exit: { finalBalance: 0 } });
    if (state.deposit) state.deposit.refunded_amount = 300000;
    const result = await refundDepositForExit({ ...input, refundAmount: '0', forfeitAmount: '0' });
    expect(result.stepStatus).toBe('DONE');
    expect(createMovement).not.toHaveBeenCalled();
  });
});

describe('refundDepositForExit : reprise et concurrence', () => {
  it('échec du second mouvement : la relance reprend sans doubler le premier', async () => {
    setup();
    createMovement.mockImplementationOnce(fakeCreateMovement).mockImplementationOnce(async () => {
      throw new BadRequestError('Solde du dépôt insuffisant');
    });

    await expect(refundDepositForExit(input)).rejects.toThrow('Solde du dépôt insuffisant');
    let plan = currentPlan();
    expect(plan.parts[0]).toMatchObject({ status: 'DONE', movementId: 'mvt-1' });
    expect(plan.parts[1]).toMatchObject({ status: 'PENDING', lastErrorCode: DEPOSIT_MOVEMENT_FAILED });
    // Jamais le message brut dans la progression (elle ressort par le DTO) ; le détail va au journal.
    expect(plan.parts[1].lastError).toEqual(expect.any(String));
    expect(plan.parts[1].lastError).not.toContain('Solde du dépôt insuffisant');
    expect(JSON.stringify(state.step.data)).not.toContain('Solde du dépôt insuffisant');
    expect(warn).toHaveBeenCalledWith(
      'Deposit refund movement failed',
      expect.objectContaining({ exitId: EXIT, type: 'FORFEIT', error: 'Solde du dépôt insuffisant' })
    );
    expect(state.step.status).toBe('IN_PROGRESS');

    createMovement.mockImplementation(fakeCreateMovement);
    const result = await refundDepositForExit(input);

    const types = createMovement.mock.calls.map(call => call[2]);
    expect(types).toEqual(['REFUND', 'FORFEIT', 'FORFEIT']);
    expect(state.movements.filter(m => m.type === 'REFUND')).toHaveLength(1);
    plan = currentPlan();
    expect(plan.parts.map(p => p.status)).toEqual(['DONE', 'DONE']);
    expect(plan.parts[1]).toMatchObject({ lastError: null, lastErrorCode: null });
    expect(result).toMatchObject({ stepStatus: 'DONE', refundMovementId: 'mvt-1', forfeitMovementId: 'mvt-2' });
  });

  it('aucune part engagée puis décompte réarrêté plus bas : la relance identique est revalidée (400, aucun mouvement)', async () => {
    // Arrêt à 100 000, restitution de 100 000 dont le mouvement échoue.
    setup({
      exit: { finalBalance: 100000 },
      deposit: { id: DEPOSIT, currency: 'FCFA', collected_amount: 100000, refunded_amount: 0, forfeited_amount: 0 }
    });
    const request = { ...input, refundAmount: '100000.00', forfeitAmount: '0' };
    createMovement.mockImplementationOnce(async () => {
      throw new Error('panne');
    });
    await expect(refundDepositForExit(request)).rejects.toThrow('panne');
    expect(currentPlan().parts[0].status).toBe('PENDING');
    // Rien d'engagé : le réarrêt du décompte reste permis.
    expect(hasEngagedDepositRefund(state.step.data)).toBe(false);

    // Réarrêt avec une retenue de 50 000 : solde 50 000.
    state.exit.finalBalance = 50000;
    createMovement.mockClear();

    const error = await refundDepositForExit(request).catch(e => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toContain('solde du décompte arrêté');
    expect(createMovement).not.toHaveBeenCalled();
    expect(state.movements).toHaveLength(0);
    expect(state.deposit?.refunded_amount).toBe(0);
  });

  it('aucune part engagée, relance identique encore valide : plan neuf (jamais repris), revalidé puis exécuté', async () => {
    setup();
    createMovement.mockImplementationOnce(async () => {
      throw new Error('panne');
    });
    await expect(refundDepositForExit(input)).rejects.toThrow('panne');
    const abandoned = currentPlan();
    expect(isEngagedFree(abandoned)).toBe(true);

    const result = await refundDepositForExit(input);
    expect(result).toMatchObject({ stepStatus: 'DONE', replayed: false });
    expect(currentPlan().planId).not.toBe(abandoned.planId);
    expect(state.movements.map(m => m.type)).toEqual(['REFUND', 'FORFEIT']);
    expect(stepData().history).toHaveLength(0);
  });

  it('part PENDING dont le mouvement a quand même été validé : rapprochée, plan repris et jamais jeté', async () => {
    setup();
    // Le mouvement REFUND remonte une erreur mais finit validé plus tard (marque présente).
    let lateNote = '';
    createMovement.mockImplementationOnce(async (...args: Parameters<typeof fakeCreateMovement>) => {
      lateNote = args[6] ?? '';
      throw new Error('délai dépassé');
    });
    await expect(refundDepositForExit(input)).rejects.toThrow('délai dépassé');
    expect(currentPlan().parts[0].status).toBe('PENDING');
    state.movements.push({ id: 'mvt-late', type: 'REFUND', amount: 250000, note: lateNote });
    if (state.deposit) state.deposit.refunded_amount += 250000;

    // Montants différents : le plan est engagé, 409.
    await expect(
      refundDepositForExit({ ...input, refundAmount: '100000.00', forfeitAmount: '0' })
    ).rejects.toBeInstanceOf(ConflictError);

    createMovement.mockClear();
    const result = await refundDepositForExit(input);
    expect(createMovement.mock.calls.map(call => call[2])).toEqual(['FORFEIT']);
    expect(result).toMatchObject({ stepStatus: 'DONE', refundMovementId: 'mvt-late' });
    expect(state.movements.filter(m => m.type === 'REFUND')).toHaveLength(1);
  });

  it('relance avec des montants différents de ceux déjà engagés : 409', async () => {
    setup();
    createMovement.mockImplementationOnce(fakeCreateMovement).mockImplementationOnce(async () => {
      throw new Error('panne');
    });
    await expect(refundDepositForExit(input)).rejects.toThrow('panne');

    createMovement.mockImplementation(fakeCreateMovement);
    const error = await refundDepositForExit({ ...input, refundAmount: '200000.00' }).catch(e => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain('relancez-la avec les mêmes montants');
    expect(createMovement).toHaveBeenCalledTimes(2);
  });

  it('mouvement passé mais progression perdue (part IN_FLIGHT) : rapproché par sa marque, jamais refait', async () => {
    setup();
    // Premier passage : le REFUND est créé, puis l'écriture de la progression échoue.
    let txCount = 0;
    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockTx) => unknown) => {
      txCount += 1;
      if (txCount === 3) throw new Error('connexion perdue');
      return cb(mockTx);
    });
    await expect(refundDepositForExit(input)).rejects.toThrow('connexion perdue');
    expect(currentPlan().parts[0].status).toBe('IN_FLIGHT');
    expect(state.movements).toHaveLength(1);

    mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockTx) => unknown) => cb(mockTx));
    const result = await refundDepositForExit(input);
    expect(createMovement.mock.calls.map(call => call[2])).toEqual(['REFUND', 'FORFEIT']);
    expect(result).toMatchObject({ stepStatus: 'DONE', refundMovementId: 'mvt-1', forfeitMovementId: 'mvt-2' });
  });

  it('part réservée par une requête concurrente (IN_FLIGHT récent, aucun mouvement) : 409 « en cours »', async () => {
    setup();
    let release!: () => void;
    createMovement.mockImplementationOnce(
      (...args: Parameters<typeof fakeCreateMovement>) =>
        new Promise(resolve => {
          release = () => resolve(fakeCreateMovement(...args));
        })
    );
    const first = refundDepositForExit(input);
    await new Promise(resolve => setImmediate(resolve));
    expect(currentPlan().parts[0].status).toBe('IN_FLIGHT');

    const second = await refundDepositForExit(input).catch(e => e);
    expect(second).toBeInstanceOf(ConflictError);
    expect(second.message).toContain('en cours');

    release();
    const result = await first;
    expect(result.stepStatus).toBe('DONE');
    expect(state.movements.map(m => m.type)).toEqual(['REFUND', 'FORFEIT']);
  });

  it('part IN_FLIGHT abandonnée depuis plus que le délai de grâce, sans mouvement : nouvelle tentative', async () => {
    setup();
    createMovement.mockImplementationOnce(() => new Promise(() => undefined)); // ne répond jamais
    void refundDepositForExit(input);
    await new Promise(resolve => setImmediate(resolve));
    const stale = currentPlan().parts[0];
    expect(stale.status).toBe('IN_FLIGHT');

    const later = new Date(NOW.getTime() + IN_FLIGHT_GRACE_MS + 1000);
    const result = await refundDepositForExit({ ...input, now: later });
    expect(result.stepStatus).toBe('DONE');
    expect(state.movements.map(m => m.type)).toEqual(['REFUND', 'FORFEIT']);
    expect(currentPlan().parts[0].attemptId).not.toBe(stale.attemptId);
  });

  it('relance identique d’une restitution achevée : aucune écriture, replayed', async () => {
    setup();
    await refundDepositForExit(input);
    audit.mockClear();
    const result = await refundDepositForExit(input);
    expect(result).toMatchObject({ replayed: true, stepStatus: 'DONE', refundMovementId: 'mvt-1' });
    expect(createMovement).toHaveBeenCalledTimes(2);
    expect(audit).not.toHaveBeenCalled();
  });

  it('restitution terminée puis demande différente : 409', async () => {
    setup();
    await refundDepositForExit(input);
    await expect(refundDepositForExit({ ...input, reference: 'AUTRE' })).rejects.toBeInstanceOf(ConflictError);
    expect(createMovement).toHaveBeenCalledTimes(2);
  });

  it('restitution en deux fois : le cumul restitué reste plafonné par le solde arrêté', async () => {
    setup({ exit: { finalBalance: 250000 } });
    await refundDepositForExit({ ...input, refundAmount: '200000.00', forfeitAmount: '0' });
    expect(state.step.status).toBe('IN_PROGRESS');
    await expect(
      refundDepositForExit({ ...input, refundAmount: '60000.00', forfeitAmount: '0', reference: 'VIR-2' })
    ).rejects.toBeInstanceOf(BadRequestError);
    const result = await refundDepositForExit({
      ...input,
      refundAmount: '50000.00',
      forfeitAmount: '50000.00',
      reference: 'VIR-2'
    });
    expect(result.stepStatus).toBe('DONE');
    expect(stepData().history).toHaveLength(1);
  });
});
