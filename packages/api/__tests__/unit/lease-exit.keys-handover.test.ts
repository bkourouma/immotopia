/**
 * Remise des clés d'un dossier de sortie (spec 053, lot 4, H4, critères 6 et 7).
 * Dépendances simulées : aucune base de données.
 */
const mockTx = {
  leaseExit: { findFirst: jest.fn(), update: jest.fn() },
  leaseExitStep: { updateMany: jest.fn() },
  rentalLease: { findFirst: jest.fn(), update: jest.fn() },
  property: { findUnique: jest.fn() },
  $queryRaw: jest.fn()
};
const mockPrisma = {
  $transaction: jest.fn(),
  rentalLease: { count: jest.fn() }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/utils/property-tenant-guard', () => ({ getPropertyForTenant: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/property-status-service', () => ({ updatePropertyStatus: jest.fn() }));
jest.mock('../../src/services/property-service', () => ({ updateProperty: jest.fn() }));

import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../src/middleware/error-middleware';
import { logger } from '../../src/utils/logger';
import { getPropertyForTenant } from '../../src/utils/property-tenant-guard';
import { recordAuditEvent } from '../../src/services/audit-service';
import { updatePropertyStatus } from '../../src/services/property-status-service';
import { updateProperty } from '../../src/services/property-service';
import {
  addOneCalendarMonthUtc,
  recordKeysHandoverForExit,
  utcDayOf
} from '../../src/lib/lease-endings/exit/keys-handover';
import { EXIT_TX_OPTIONS } from '../../src/lib/lease-endings/exit/deposit-refund';

const TENANT = 'tenant-a';
const EXIT = 'exit-1';
const LEASE = 'lease-1';
const PROPERTY = 'property-1';
const ACTOR = 'user-1';
const NOW = new Date('2026-12-14T10:00:00.000Z');

const getProperty = getPropertyForTenant as jest.Mock;
const setStatus = updatePropertyStatus as jest.Mock;
const editProperty = updateProperty as jest.Mock;
const audit = recordAuditEvent as jest.Mock;
const warn = logger.warn as jest.Mock;

const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const ymd = (date: Date) => date.toISOString().slice(0, 10);

interface ExitRow {
  id: string;
  tenantId: string;
  leaseId: string;
  status: string;
  keysReturnedAt: Date | null;
  keysCount: number | null;
  depositRefundDeadline: Date | null;
  finalStatementLockedAt: Date | null;
  meters: unknown;
  tenantNewAddress: string | null;
}

function setup(
  opts: {
    exit?: Partial<ExitRow>;
    lease?: { closed_at?: Date | null; occupancy_indemnity_stopped_at?: Date | null };
    otherActiveLeases?: number;
    property?: { status: string; availability: string };
  } = {}
) {
  const exit: ExitRow = {
    id: EXIT,
    tenantId: TENANT,
    leaseId: LEASE,
    status: 'OPEN',
    keysReturnedAt: null,
    keysCount: null,
    depositRefundDeadline: null,
    finalStatementLockedAt: null,
    meters: null,
    tenantNewAddress: null,
    ...opts.exit
  };
  const lease = { closed_at: null, occupancy_indemnity_stopped_at: null, ...opts.lease };
  const order: string[] = [];

  mockTx.leaseExit.findFirst.mockImplementation(async ({ where }) =>
    where.id === exit.id && where.tenantId === exit.tenantId ? { ...exit } : null
  );
  mockTx.$queryRaw.mockImplementation(async () => {
    order.push('lock');
    return [{ id: LEASE }];
  });
  mockTx.rentalLease.findFirst.mockImplementation(async ({ where, select }) => {
    if (where.id !== LEASE || where.tenant_id !== TENANT) return null;
    if (select.closed_at) return { closed_at: lease.closed_at };
    return { id: LEASE, property_id: PROPERTY, occupancy_indemnity_stopped_at: lease.occupancy_indemnity_stopped_at };
  });
  mockTx.leaseExit.update.mockResolvedValue({});
  mockTx.leaseExitStep.updateMany.mockResolvedValue({ count: 1 });
  mockTx.rentalLease.update.mockResolvedValue({});
  mockPrisma.$transaction.mockImplementation(async (cb: (tx: typeof mockTx) => unknown) => {
    order.push('tx:start');
    const result = await cb(mockTx);
    order.push('tx:commit');
    return result;
  });
  mockPrisma.rentalLease.count.mockResolvedValue(opts.otherActiveLeases ?? 0);
  const propertyRow = opts.property ?? { status: 'RENTED', availability: 'UNAVAILABLE' };
  getProperty.mockResolvedValue({ id: PROPERTY, ...propertyRow });
  // Relecture du bien SOUS le verrou (libération du bien, G.1).
  mockTx.property.findUnique.mockResolvedValue({ ...propertyRow });
  setStatus.mockImplementation(async () => {
    order.push('updatePropertyStatus');
    return {};
  });
  editProperty.mockResolvedValue({});
  return { exit, order };
}

const baseInput = {
  tenantId: TENANT,
  exitId: EXIT,
  actorUserId: ACTOR,
  keysReturnedAt: new Date('2026-12-14T09:30:00.000Z'),
  keysCount: 3,
  meters: { electricity: '12345', water: '678' },
  tenantNewAddress: 'Cocody, Abidjan',
  now: NOW
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('date limite de restitution du dépôt : +1 mois calendaire', () => {
  it.each([
    ['2026-01-31T15:00:00.000Z', '2026-02-28'],
    ['2028-01-31T08:00:00.000Z', '2028-02-29'],
    ['2026-03-31T00:00:00.000Z', '2026-04-30'],
    ['2026-12-15T23:59:00.000Z', '2027-01-15'],
    ['2026-02-28T12:00:00.000Z', '2026-03-28']
  ])('%s -> %s', (at, expected) => {
    expect(ymd(addOneCalendarMonthUtc(new Date(at)))).toBe(expected);
  });

  it('renvoie un jour UTC à minuit', () => {
    const result = addOneCalendarMonthUtc(new Date('2026-05-10T17:45:12.000Z'));
    expect(result.toISOString()).toBe('2026-06-10T00:00:00.000Z');
    expect(utcDayOf(new Date('2026-05-10T17:45:12.000Z')).toISOString()).toBe('2026-05-10T00:00:00.000Z');
  });
});

describe('recordKeysHandoverForExit', () => {
  it("pose l'étape, les dates de la sortie et du bail, et journalise dans la transaction", async () => {
    setup();
    const result = await recordKeysHandoverForExit(baseInput);

    const exitUpdate = mockTx.leaseExit.update.mock.calls[0][0];
    expect(exitUpdate.where).toEqual({ id: EXIT, tenantId: TENANT });
    expect(exitUpdate.data).toMatchObject({
      keysReturnedAt: baseInput.keysReturnedAt,
      keysCount: 3,
      keysReceivedByUserId: ACTOR,
      meters: { electricity: '12345', water: '678' },
      tenantNewAddress: 'Cocody, Abidjan'
    });
    expect(ymd(exitUpdate.data.depositRefundDeadline)).toBe('2027-01-14');

    expect(mockTx.leaseExitStep.updateMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT, exitId: EXIT, code: 'KEYS_HANDOVER' },
      data: { status: 'DONE', doneAt: NOW, doneByUserId: ACTOR }
    });

    const leaseUpdate = mockTx.rentalLease.update.mock.calls[0][0];
    expect(leaseUpdate.where).toEqual({ id: LEASE, tenant_id: TENANT });
    expect(leaseUpdate.data.keys_returned_at).toEqual(baseInput.keysReturnedAt);
    expect(leaseUpdate.data.occupancy_indemnity_stopped_at).toEqual(day('2026-12-14'));

    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toBe(mockTx);
    expect(audit.mock.calls[0][1]).toMatchObject({
      tenantId: TENANT,
      actionKey: 'LEASE_EXIT_KEYS_HANDOVER',
      entityType: 'LEASE_EXIT',
      entityId: EXIT,
      payload: { correction: false, depositRefundDeadline: '2027-01-14' }
    });

    expect(result).toMatchObject({
      exitId: EXIT,
      leaseId: LEASE,
      propertyId: PROPERTY,
      correction: false,
      replayed: false,
      propertyRelisting: 'AVAILABLE_SET'
    });
    expect(result.propertyRelistingReason).toBeUndefined();
    expect(ymd(result.depositRefundDeadline)).toBe('2027-01-14');
    expect(mockPrisma.$transaction.mock.calls[0][1]).toBe(EXIT_TX_OPTIONS);
  });

  it('verrouille la ligne du bail avant toute écriture', async () => {
    setup();
    await recordKeysHandoverForExit(baseInput);
    const lockOrder = mockTx.$queryRaw.mock.invocationCallOrder[0];
    expect(lockOrder).toBeLessThan(mockTx.leaseExit.update.mock.invocationCallOrder[0]);
    expect(lockOrder).toBeLessThan(mockTx.rentalLease.update.mock.invocationCallOrder[0]);
    const sql = (mockTx.$queryRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('FOR UPDATE');
  });

  it('31 janvier -> date limite au 28 février', async () => {
    setup();
    const result = await recordKeysHandoverForExit({
      ...baseInput,
      keysReturnedAt: new Date('2026-01-31T10:00:00.000Z'),
      now: new Date('2026-02-01T10:00:00.000Z')
    });
    expect(ymd(result.depositRefundDeadline)).toBe('2026-02-28');
  });

  it("libère le bien APRÈS le commit, une seule fois, quand aucun autre bail actif ne l'occupe", async () => {
    const { order } = setup();
    await recordKeysHandoverForExit(baseInput);
    expect(setStatus).toHaveBeenCalledTimes(1);
    expect(setStatus).toHaveBeenCalledWith(PROPERTY, 'AVAILABLE', TENANT, undefined, ACTOR, expect.any(String), mockTx);
    expect(order.indexOf('updatePropertyStatus')).toBeGreaterThan(order.indexOf('tx:commit'));
    expect(mockPrisma.rentalLease.count).toHaveBeenCalledWith({
      where: { tenant_id: TENANT, property_id: PROPERTY, status: 'ACTIVE', id: { not: LEASE } }
    });
  });

  it('G.1 : bail puis bien verrouillés (FOR UPDATE) avant la relecture du statut, transition écrite dans la transaction', async () => {
    const { order } = setup();
    await recordKeysHandoverForExit(baseInput);
    // 1re transaction : remise ; 2e transaction : libération du bien.
    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(2);
    expect(mockPrisma.$transaction.mock.calls[1][1]).toBe(EXIT_TX_OPTIONS);
    const sqls = mockTx.$queryRaw.mock.calls.map(call => (call[0] as string[]).join('?'));
    expect(sqls).toHaveLength(3);
    expect(sqls[1]).toContain('rental_leases');
    expect(sqls[2]).toContain('properties');
    expect(sqls[2]).toContain('FOR UPDATE');
    expect(mockTx.$queryRaw.mock.invocationCallOrder[2]).toBeLessThan(
      mockTx.property.findUnique.mock.invocationCallOrder[0]
    );
    expect(mockTx.property.findUnique.mock.invocationCallOrder[0]).toBeLessThan(setStatus.mock.invocationCallOrder[0]);
    expect(order.filter(entry => entry === 'tx:commit')).toHaveLength(2);
  });

  it('G.1 : statut déjà « Disponible » à la relecture sous verrou (appel simultané gagnant) : aucune seconde transition', async () => {
    setup();
    // Lecture d'accès : encore « loué » ; sous verrou : un autre appel l'a déjà libéré.
    mockTx.property.findUnique.mockResolvedValue({ status: 'AVAILABLE', availability: 'AVAILABLE' });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(setStatus).not.toHaveBeenCalled();
    expect(editProperty).not.toHaveBeenCalled();
    expect(result.propertyRelisting).toBe('ALREADY_AVAILABLE');
  });

  it("ne libère pas le bien quand un autre bail ACTIF l'occupe", async () => {
    setup({ otherActiveLeases: 1 });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(setStatus).not.toHaveBeenCalled();
    expect(editProperty).not.toHaveBeenCalled();
    expect(result.propertyRelisting).toBe('SKIPPED_OTHER_ACTIVE_LEASE');
    expect(result.propertyRelistingReason).toEqual(expect.stringContaining('autre bail actif'));
  });

  it("journalise l'échec de updatePropertyStatus sans annuler la remise des clés", async () => {
    setup();
    setStatus.mockRejectedValueOnce(new Error('Invalid status transition from DRAFT to AVAILABLE'));
    const result = await recordKeysHandoverForExit(baseInput);
    expect(result.propertyRelisting).toBe('FAILED');
    expect(result.propertyRelistingReason).toEqual(expect.any(String));
    expect(result.propertyRelistingReason).not.toContain('Invalid status transition');
    expect(mockTx.leaseExit.update).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      'Could not release property after keys handover',
      expect.objectContaining({ propertyId: PROPERTY, error: 'Invalid status transition from DRAFT to AVAILABLE' })
    );
  });

  it('bien déjà AVAILABLE et « Disponible » : rien à faire', async () => {
    setup({ property: { status: 'AVAILABLE', availability: 'AVAILABLE' } });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(result.propertyRelisting).toBe('ALREADY_AVAILABLE');
    expect(setStatus).not.toHaveBeenCalled();
    expect(editProperty).not.toHaveBeenCalled();
  });

  it('bien AVAILABLE resté « Bientôt disponible » : disponibilité remise par le service du bien', async () => {
    setup({ property: { status: 'AVAILABLE', availability: 'SOON_AVAILABLE' } });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(result.propertyRelisting).toBe('AVAILABLE_SET');
    expect(setStatus).not.toHaveBeenCalled();
    expect(editProperty).toHaveBeenCalledWith(PROPERTY, { availability: 'AVAILABLE' }, TENANT, undefined, ACTOR);
  });

  it('bien archivé : jamais remis en location d’office', async () => {
    setup({ property: { status: 'ARCHIVED', availability: 'UNAVAILABLE' } });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(result.propertyRelisting).toBe('SKIPPED_PROPERTY_STATUS');
    expect(result.propertyRelistingReason).toEqual(expect.stringContaining('archivé ou vendu'));
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("sortie d'une autre agence : NotFoundError, rien n'est écrit", async () => {
    setup({ exit: { tenantId: 'tenant-b' } });
    await expect(recordKeysHandoverForExit(baseInput)).rejects.toBeInstanceOf(NotFoundError);
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('bail clos : 409 LEASE_CLOSED', async () => {
    setup({ lease: { closed_at: new Date('2026-12-01T00:00:00.000Z') } });
    const error = await recordKeysHandoverForExit(baseInput).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it.each(['COMPLETED', 'CANCELED'])('sortie %s : 409', async status => {
    setup({ exit: { status } });
    const error = await recordKeysHandoverForExit(baseInput).catch(e => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toBe('Cette sortie est terminée ou annulée.');
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
  });

  it('décompte arrêté : 409, plus de correction possible', async () => {
    setup({
      exit: { keysReturnedAt: new Date('2026-12-10T10:00:00.000Z'), finalStatementLockedAt: new Date() }
    });
    const error = await recordKeysHandoverForExit(baseInput).catch(e => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.statusCode).toBe(409);
    expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
    expect(setStatus).not.toHaveBeenCalled();
  });

  it('date de remise à plus d’un jour dans le futur : 400', async () => {
    setup();
    await expect(
      recordKeysHandoverForExit({ ...baseInput, keysReturnedAt: new Date('2026-12-16T10:00:00.000Z') })
    ).rejects.toBeInstanceOf(BadRequestError);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it("n'écrase pas une date d'arrêt de l'indemnité posée ailleurs", async () => {
    setup({ lease: { occupancy_indemnity_stopped_at: day('2026-12-01') } });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(mockTx.rentalLease.update.mock.calls[0][0].data.occupancy_indemnity_stopped_at).toEqual(day('2026-12-01'));
    expect(result.occupancyIndemnityStoppedAt).toEqual(day('2026-12-01'));
  });

  it('correction : la date d’arrêt posée par la remise précédente suit la nouvelle date', async () => {
    setup({
      exit: { keysReturnedAt: new Date('2026-12-12T16:00:00.000Z'), keysCount: 2 },
      lease: { occupancy_indemnity_stopped_at: day('2026-12-12') }
    });
    const result = await recordKeysHandoverForExit(baseInput);
    expect(result.correction).toBe(true);
    expect(mockTx.rentalLease.update.mock.calls[0][0].data.occupancy_indemnity_stopped_at).toEqual(day('2026-12-14'));
    expect(audit.mock.calls[0][1].payload).toMatchObject({
      correction: true,
      previous: { keysCount: 2, keysReturnedAt: '2026-12-12T16:00:00.000Z' }
    });
  });

  it('reprise sans compteurs ni adresse : ces champs restent inchangés ; null les efface', async () => {
    setup();
    await recordKeysHandoverForExit({ ...baseInput, meters: undefined, tenantNewAddress: undefined });
    let data = mockTx.leaseExit.update.mock.calls[0][0].data;
    expect('meters' in data).toBe(false);
    expect('tenantNewAddress' in data).toBe(false);

    jest.clearAllMocks();
    setup();
    await recordKeysHandoverForExit({ ...baseInput, meters: null, tenantNewAddress: null });
    data = mockTx.leaseExit.update.mock.calls[0][0].data;
    expect(data.tenantNewAddress).toBeNull();
    expect(data.meters).toBeDefined();
    expect(data.meters).not.toBeNull();
  });

  describe('rejeu identique (H4 : rattrapage de la libération du bien)', () => {
    const recorded = {
      keysReturnedAt: baseInput.keysReturnedAt,
      keysCount: 3,
      meters: { electricity: '12345', water: '678' },
      tenantNewAddress: 'Cocody, Abidjan',
      depositRefundDeadline: day('2027-01-14')
    };
    const expectNothingWritten = () => {
      expect(mockTx.leaseExit.update).not.toHaveBeenCalled();
      expect(mockTx.leaseExitStep.updateMany).not.toHaveBeenCalled();
      expect(mockTx.rentalLease.update).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    };

    it('après arrêt du décompte : rien n’est réécrit, seule la libération du bien est retentée, une fois', async () => {
      setup({
        exit: { ...recorded, finalStatementLockedAt: new Date('2026-12-15T08:00:00.000Z') },
        lease: { occupancy_indemnity_stopped_at: day('2026-12-14') }
      });
      // Premier rejeu : la libération échoue encore.
      setStatus.mockRejectedValueOnce(new Error('panne'));
      const failed = await recordKeysHandoverForExit(baseInput);
      expect(failed).toMatchObject({ replayed: true, correction: false, propertyRelisting: 'FAILED' });
      expect(failed.propertyRelistingReason).toEqual(expect.any(String));
      expect(setStatus).toHaveBeenCalledTimes(1);
      expectNothingWritten();

      // Second rejeu : la libération passe.
      setStatus.mockClear();
      const result = await recordKeysHandoverForExit({ ...baseInput, meters: undefined, tenantNewAddress: undefined });
      expectNothingWritten();
      expect(setStatus).toHaveBeenCalledTimes(1);
      expect(setStatus).toHaveBeenCalledWith(
        PROPERTY,
        'AVAILABLE',
        TENANT,
        undefined,
        ACTOR,
        expect.any(String),
        mockTx
      );
      expect(result).toMatchObject({
        exitId: EXIT,
        leaseId: LEASE,
        propertyId: PROPERTY,
        replayed: true,
        correction: false,
        propertyRelisting: 'AVAILABLE_SET'
      });
      expect(result.propertyRelistingReason).toBeUndefined();
      expect(result.keysReturnedAt).toEqual(baseInput.keysReturnedAt);
      expect(ymd(result.depositRefundDeadline)).toBe('2027-01-14');
      expect(result.occupancyIndemnityStoppedAt).toEqual(day('2026-12-14'));
    });

    it.each([
      ['autre nombre de clés', { keysCount: 4 }],
      ['autre date de remise', { keysReturnedAt: new Date('2026-12-14T09:31:00.000Z') }],
      ['autres compteurs', { meters: { electricity: '99999', water: '678' } }],
      ['autre adresse', { tenantNewAddress: 'Plateau, Abidjan' }],
      ['adresse effacée', { tenantNewAddress: null }]
    ])('après arrêt du décompte, %s : 409, rien n’est écrit ni libéré', async (_label, change) => {
      setup({ exit: { ...recorded, finalStatementLockedAt: new Date('2026-12-15T08:00:00.000Z') } });
      const error = await recordKeysHandoverForExit({ ...baseInput, ...change }).catch(e => e);
      expect(error).toBeInstanceOf(ConflictError);
      expect(error.statusCode).toBe(409);
      expectNothingWritten();
      expect(setStatus).not.toHaveBeenCalled();
    });

    it('avant arrêt du décompte : rejeu identique sans écriture ni audit', async () => {
      setup({ exit: recorded, lease: { occupancy_indemnity_stopped_at: day('2026-12-14') } });
      const result = await recordKeysHandoverForExit({
        ...baseInput,
        meters: { water: '678', electricity: '12345' }
      });
      expect(result).toMatchObject({ replayed: true, correction: false, propertyRelisting: 'AVAILABLE_SET' });
      expectNothingWritten();
      expect(setStatus).toHaveBeenCalledTimes(1);
    });

    it('rejeu sur une sortie terminée : 409 (seule une sortie ouverte se rejoue)', async () => {
      setup({ exit: { ...recorded, status: 'COMPLETED' } });
      await expect(recordKeysHandoverForExit(baseInput)).rejects.toBeInstanceOf(ConflictError);
      expect(setStatus).not.toHaveBeenCalled();
    });
  });
});
