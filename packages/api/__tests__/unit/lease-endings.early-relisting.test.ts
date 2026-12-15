import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../src/middleware/error-middleware';

const tx = {
  $queryRaw: jest.fn(),
  rentalLease: { findFirst: jest.fn() },
  leaseNotice: { findFirst: jest.fn() },
  leaseExit: { findFirst: jest.fn() },
  leaseExitStep: { updateMany: jest.fn() }
};
const mockTransaction = jest.fn((callback: (client: typeof tx) => unknown, _options?: unknown) => callback(tx));

jest.mock('../../src/utils/database', () => ({
  prisma: {
    $transaction: (callback: (client: unknown) => unknown, options?: unknown) =>
      mockTransaction(callback as never, options as never)
  }
}));
jest.mock('../../src/lib/lease-endings/relisting', () => ({ setRelistingAvailability: jest.fn() }));
jest.mock('../../src/lib/lease-endings/lease-guards', () => ({ assertLeaseWritable: jest.fn() }));
jest.mock('../../src/services/audit-service', () => ({ recordAuditEvent: jest.fn() }));

import { assertLeaseWritable } from '../../src/lib/lease-endings/lease-guards';
import { setRelistingAvailability } from '../../src/lib/lease-endings/relisting';
import { clearEarlyRelisting, setEarlyRelisting } from '../../src/lib/lease-endings/insights/early-relisting';
import { recordAuditEvent } from '../../src/services/audit-service';

const TENANT = 'tenant-a';
const ACTOR = 'user-1';
const LEASE = '11111111-1111-4111-8111-111111111111';
const AVAILABLE = new Date('2027-03-15T00:00:00.000Z');

const setRelisting = setRelistingAvailability as jest.Mock;
const guard = assertLeaseWritable as jest.Mock;
const audit = recordAuditEvent as jest.Mock;

const lease = (overrides: Record<string, unknown> = {}) => ({
  id: LEASE,
  status: 'ACTIVE',
  keys_returned_at: null,
  ...overrides
});

beforeEach(() => {
  jest.clearAllMocks();
  tx.$queryRaw.mockResolvedValue([{ id: LEASE }]);
  tx.rentalLease.findFirst.mockResolvedValue(lease());
  tx.leaseNotice.findFirst.mockResolvedValue({ effectiveDate: new Date('2027-03-01T00:00:00.000Z') });
  tx.leaseExit.findFirst.mockResolvedValue(null);
  tx.leaseExitStep.updateMany.mockResolvedValue({ count: 1 });
  guard.mockResolvedValue(undefined);
  audit.mockResolvedValue(undefined);
  setRelisting.mockImplementation(async (_tx, _tenant, leaseId: string, date: Date | null) => ({
    leaseId,
    propertyId: 'prop-1',
    availableFrom: date,
    availability: date ? 'SOON_AVAILABLE' : 'UNAVAILABLE'
  }));
});

describe('setEarlyRelisting', () => {
  it('réussit avec un congé notifié et ne passe jamais le bien Disponible', async () => {
    const result = await setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE);
    expect(result).toEqual({
      leaseId: LEASE,
      propertyId: 'prop-1',
      availableFrom: '2027-03-15',
      availability: 'SOON_AVAILABLE'
    });
    expect(setRelisting).toHaveBeenCalledWith(tx, TENANT, LEASE, AVAILABLE);
    expect(tx.leaseExitStep.updateMany).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        tenantId: TENANT,
        actorUserId: ACTOR,
        entityType: 'RENTAL_LEASE',
        entityId: LEASE,
        payload: expect.objectContaining({ kind: 'LEASE_EARLY_RELISTING_SET', availableFrom: '2027-03-15' })
      })
    );
  });

  it("accepte une date égale à la date d'effet", async () => {
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, new Date('2027-03-01T00:00:00.000Z'))).resolves.toMatchObject({
      availableFrom: '2027-03-01'
    });
  });

  it("réussit avec une sortie ouverte seule et passe l'étape RELETTING à DONE", async () => {
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    tx.leaseExit.findFirst.mockResolvedValue({
      id: 'exit-1',
      plannedDepartureDate: new Date('2027-03-10T00:00:00.000Z')
    });
    await setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE);
    expect(tx.leaseExitStep.updateMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT, exitId: 'exit-1', code: 'RELETTING' },
      data: { status: 'DONE', doneAt: expect.any(Date), doneByUserId: ACTOR }
    });
  });

  it('accepte une sortie ouverte sans départ prévu (aucune borne)', async () => {
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    tx.leaseExit.findFirst.mockResolvedValue({ id: 'exit-1', plannedDepartureDate: null });
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, new Date('2020-01-01T00:00:00.000Z'))).resolves.toBeTruthy();
  });

  it("refuse une date antérieure à la date d'effet du congé (400) en citant la date", async () => {
    const error = await setEarlyRelisting(TENANT, ACTOR, LEASE, new Date('2027-02-28T00:00:00.000Z')).catch(e => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toContain('(01/03/2027)');
    expect(setRelisting).not.toHaveBeenCalled();
  });

  it('refuse une date antérieure au départ prévu de la sortie', async () => {
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    tx.leaseExit.findFirst.mockResolvedValue({
      id: 'exit-1',
      plannedDepartureDate: new Date('2027-03-20T00:00:00.000Z')
    });
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE)).rejects.toThrow('(20/03/2027)');
  });

  it("un congé tardif, brouillon ou contesté n'est pas éligible : la requête ne retient que les congés notifiés non tardifs", async () => {
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE)).rejects.toBeInstanceOf(ConflictError);
    expect(tx.leaseNotice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: TENANT,
          leaseId: LEASE,
          status: 'NOTIFIED',
          isLate: false,
          effectiveDate: { not: null },
          kind: { in: ['LANDLORD_NOTICE', 'TENANT_NOTICE', 'TERMINATION_REQUEST'] }
        })
      })
    );
    expect(setRelisting).not.toHaveBeenCalled();
  });

  it('refuse sans congé ni sortie (409)', async () => {
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    const error = await setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE).catch(e => e);
    expect(error.statusCode).toBe(409);
    expect(error.message).toContain('exige un congé ou préavis notifié');
  });

  it("propage le refus LEASE_CLOSED d'un bail clos", async () => {
    guard.mockRejectedValue(new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED'));
    const error = await setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE).catch(e => e);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(setRelisting).not.toHaveBeenCalled();
  });

  it("bail d'une autre agence ou inexistant : NotFoundError (verrou vide)", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE)).rejects.toBeInstanceOf(NotFoundError);
    expect(setRelisting).not.toHaveBeenCalled();
  });

  it('bail introuvable à la relecture : NotFoundError', async () => {
    tx.rentalLease.findFirst.mockResolvedValue(null);
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('refuse quand les clés sont rendues (409)', async () => {
    tx.rentalLease.findFirst.mockResolvedValue(lease({ status: 'ENDED', keys_returned_at: new Date() }));
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE)).rejects.toThrow('Les clés sont déjà rendues');
  });

  it.each(['DRAFT', 'CANCELED'])('refuse un bail %s (409)', async status => {
    tx.rentalLease.findFirst.mockResolvedValue(lease({ status }));
    const error = await setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE).catch(e => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect(error.message).toContain("n'est pas en cours");
  });

  it.each(['ACTIVE', 'SUSPENDED', 'ENDED'])('accepte un bail %s', async status => {
    tx.rentalLease.findFirst.mockResolvedValue(lease({ status }));
    await expect(setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE)).resolves.toBeTruthy();
  });

  it("porte l'agence dans chaque requête", async () => {
    tx.leaseExit.findFirst.mockResolvedValue({ id: 'exit-1', plannedDepartureDate: null });
    await setEarlyRelisting(TENANT, ACTOR, LEASE, AVAILABLE);
    expect(tx.$queryRaw.mock.calls[0]).toContain(TENANT);
    expect(guard).toHaveBeenCalledWith(tx, TENANT, LEASE);
    expect(tx.rentalLease.findFirst.mock.calls[0][0].where).toEqual({ id: LEASE, tenant_id: TENANT });
    expect(tx.leaseNotice.findFirst.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(tx.leaseExit.findFirst.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(tx.leaseExitStep.updateMany.mock.calls[0][0].where.tenantId).toBe(TENANT);
  });
});

describe('clearEarlyRelisting', () => {
  it("remet la date à null et ré-ouvre l'étape RELETTING", async () => {
    tx.leaseExit.findFirst.mockResolvedValue({ id: 'exit-1' });
    const result = await clearEarlyRelisting(TENANT, ACTOR, LEASE);
    expect(result).toEqual({ leaseId: LEASE, propertyId: 'prop-1', availableFrom: null, availability: 'UNAVAILABLE' });
    expect(setRelisting).toHaveBeenCalledWith(tx, TENANT, LEASE, null);
    expect(tx.leaseExitStep.updateMany).toHaveBeenCalledWith({
      where: { tenantId: TENANT, exitId: 'exit-1', code: 'RELETTING' },
      data: { status: 'TODO', doneAt: null, doneByUserId: null }
    });
    expect(tx.leaseExit.findFirst.mock.calls[0][0].where.tenantId).toBe(TENANT);
    expect(audit).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        entityType: 'RENTAL_LEASE',
        payload: expect.objectContaining({ kind: 'LEASE_EARLY_RELISTING_CLEARED' })
      })
    );
  });

  it("n'exige aucune éligibilité et ne touche aucune étape sans sortie", async () => {
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    await expect(clearEarlyRelisting(TENANT, ACTOR, LEASE)).resolves.toMatchObject({ availableFrom: null });
    expect(tx.leaseNotice.findFirst).not.toHaveBeenCalled();
    expect(tx.leaseExitStep.updateMany).not.toHaveBeenCalled();
  });

  it('refuse quand les clés sont rendues', async () => {
    tx.rentalLease.findFirst.mockResolvedValue(lease({ keys_returned_at: new Date() }));
    await expect(clearEarlyRelisting(TENANT, ACTOR, LEASE)).rejects.toThrow('Les clés sont déjà rendues');
    expect(setRelisting).not.toHaveBeenCalled();
  });

  it("propage un bail clos et un bail d'une autre agence", async () => {
    guard.mockRejectedValue(new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED'));
    await expect(clearEarlyRelisting(TENANT, ACTOR, LEASE)).rejects.toMatchObject({ code: 'LEASE_CLOSED' });
    guard.mockResolvedValue(undefined);
    tx.$queryRaw.mockResolvedValue([]);
    await expect(clearEarlyRelisting(TENANT, ACTOR, LEASE)).rejects.toBeInstanceOf(NotFoundError);
  });
});
