import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('../../src/utils/property-tenant-guard', () => ({
  getPropertyForTenant: jest.fn()
}));

import { getPropertyForTenant } from '../../src/utils/property-tenant-guard';
import { AppError, NotFoundError } from '../../src/middleware/error-middleware';
import { assertLeaseWritable } from '../../src/lib/lease-endings/lease-guards';
import { openLeaseExitTx } from '../../src/lib/lease-endings/exit-open';
import { setRelistingAvailability } from '../../src/lib/lease-endings/relisting';

const TENANT = 'tenant-a';
const LEASE = '11111111-1111-4111-8111-111111111111';
const getProperty = getPropertyForTenant as jest.Mock;

function makeTx() {
  return {
    rentalLease: { findFirst: jest.fn(), update: jest.fn() },
    leaseExit: { findFirst: jest.fn(), create: jest.fn() },
    leaseNotice: { findFirst: jest.fn(), update: jest.fn() },
    legalCase: { findFirst: jest.fn() },
    property: { update: jest.fn() },
    $queryRaw: jest.fn()
  };
}
type Tx = ReturnType<typeof makeTx>;
const asClient = (tx: Tx) => tx as never;

describe('assertLeaseWritable', () => {
  it('laisse passer un bail ouvert et filtre par agence', async () => {
    const tx = makeTx();
    tx.rentalLease.findFirst.mockResolvedValue({ closed_at: null });
    await expect(assertLeaseWritable(asClient(tx), TENANT, LEASE)).resolves.toBeUndefined();
    expect(tx.rentalLease.findFirst).toHaveBeenCalledWith({
      where: { id: LEASE, tenant_id: TENANT },
      select: { closed_at: true }
    });
  });

  it('refuse un bail clos : 409 LEASE_CLOSED', async () => {
    const tx = makeTx();
    tx.rentalLease.findFirst.mockResolvedValue({ closed_at: new Date() });
    const error = await assertLeaseWritable(asClient(tx), TENANT, LEASE).catch(e => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('LEASE_CLOSED');
    expect(error.message).toBe('Ce bail est clos : il est en lecture seule.');
  });

  it("bail absent ou d'une autre agence : NotFoundError", async () => {
    const tx = makeTx();
    tx.rentalLease.findFirst.mockResolvedValue(null);
    await expect(assertLeaseWritable(asClient(tx), 'tenant-b', LEASE)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('openLeaseExitTx', () => {
  const input = { tenantId: TENANT, leaseId: LEASE, reason: 'LANDLORD_NOTICE' as const, actorUserId: 'u1' };

  function setup() {
    const tx = makeTx();
    tx.$queryRaw.mockResolvedValue([{ id: LEASE }]);
    tx.rentalLease.findFirst.mockResolvedValue({ closed_at: null });
    tx.leaseExit.findFirst.mockResolvedValue(null);
    tx.leaseExit.create.mockImplementation(async ({ data }) => ({ id: 'exit-1', ...data }));
    return tx;
  }

  it("crée la sortie et ses neuf étapes dans l'ordre, toutes à faire sans congé", async () => {
    const tx = setup();
    await openLeaseExitTx(asClient(tx), input);
    const data = tx.leaseExit.create.mock.calls[0][0].data;
    expect(data.tenantId).toBe(TENANT);
    expect(data.status).toBe('OPEN');
    expect(data.openedByUserId).toBe('u1');
    const steps = data.steps.create;
    expect(steps.map((s: { code: string }) => s.code)).toEqual([
      'ANNOUNCEMENT',
      'PRE_VISIT',
      'RELETTING',
      'EXIT_INSPECTION',
      'KEYS_HANDOVER',
      'FINAL_STATEMENT',
      'DEPOSIT_REFUND',
      'END_CERTIFICATE',
      'CLOSING'
    ]);
    expect(steps.map((s: { position: number }) => s.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(steps.every((s: { status: string }) => s.status === 'TODO')).toBe(true);
    expect(tx.leaseNotice.update).not.toHaveBeenCalled();
  });

  it('passe ANNOUNCEMENT à DONE et rattache le congé', async () => {
    const tx = setup();
    tx.leaseNotice.findFirst.mockResolvedValue({ id: 'n1' });
    await openLeaseExitTx(asClient(tx), { ...input, noticeId: 'n1' });
    expect(tx.leaseNotice.findFirst).toHaveBeenCalledWith({
      where: { id: 'n1', tenantId: TENANT, leaseId: LEASE },
      select: { id: true }
    });
    const steps = tx.leaseExit.create.mock.calls[0][0].data.steps.create;
    expect(steps[0]).toMatchObject({ status: 'DONE', doneByUserId: 'u1' });
    expect(steps[0].doneAt).toBeInstanceOf(Date);
    expect(steps[1].status).toBe('TODO');
    expect(tx.leaseNotice.update).toHaveBeenCalledWith({
      where: { id: 'n1', tenantId: TENANT },
      data: { exitId: 'exit-1' }
    });
  });

  it("congé d'un autre bail ou d'une autre agence : NotFoundError, rien créé", async () => {
    const tx = setup();
    tx.leaseNotice.findFirst.mockResolvedValue(null);
    await expect(openLeaseExitTx(asClient(tx), { ...input, noticeId: 'n-autre' })).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(tx.leaseExit.create).not.toHaveBeenCalled();
  });

  it('dossier contentieux hors agence : NotFoundError ; sinon posé sur la sortie', async () => {
    const tx = setup();
    tx.legalCase.findFirst.mockResolvedValue(null);
    await expect(openLeaseExitTx(asClient(tx), { ...input, legalCaseId: 'c1' })).rejects.toBeInstanceOf(NotFoundError);
    tx.legalCase.findFirst.mockResolvedValue({ id: 'c1' });
    await openLeaseExitTx(asClient(tx), { ...input, legalCaseId: 'c1' });
    expect(tx.leaseExit.create.mock.calls[0][0].data.legalCaseId).toBe('c1');
  });

  it('est idempotent : renvoie la sortie déjà ouverte', async () => {
    const tx = setup();
    const open = { id: 'exit-open', steps: [] };
    tx.leaseExit.findFirst.mockResolvedValue(open);
    await expect(openLeaseExitTx(asClient(tx), input)).resolves.toBe(open);
    expect(tx.leaseExit.findFirst.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      leaseId: LEASE,
      status: 'OPEN'
    });
    expect(tx.leaseExit.create).not.toHaveBeenCalled();
  });

  it('verrouille le bail (paramétré par agence) avant de lire puis de créer', async () => {
    const tx = setup();
    const order: string[] = [];
    tx.$queryRaw.mockImplementation(async () => {
      order.push('lock');
      return [{ id: LEASE }];
    });
    tx.leaseExit.findFirst.mockImplementation(async () => {
      order.push('read');
      return null;
    });
    tx.leaseExit.create.mockImplementation(async ({ data }) => {
      order.push('create');
      return { id: 'exit-1', ...data };
    });
    await openLeaseExitTx(asClient(tx), input);
    expect(order).toEqual(['lock', 'read', 'create']);
    const [strings, ...values] = tx.$queryRaw.mock.calls[0];
    expect(strings.join('?')).toMatch(/FROM rental_leases/);
    expect(strings.join('?')).toMatch(/FOR UPDATE/);
    expect(values).toEqual([LEASE, TENANT]);
  });

  it('seconde ouverture : rend la même sortie sans rien créer', async () => {
    const tx = setup();
    const open = { id: 'exit-1', steps: [] };
    tx.leaseExit.findFirst.mockResolvedValueOnce(null).mockResolvedValue(open);
    const first = await openLeaseExitTx(asClient(tx), input);
    expect(first.id).toBe('exit-1');
    tx.leaseExit.create.mockClear();
    await expect(openLeaseExitTx(asClient(tx), input)).resolves.toBe(open);
    expect(tx.leaseExit.create).not.toHaveBeenCalled();
  });

  it("bail introuvable ou d'une autre agence (verrou sans ligne) : NotFoundError, rien lu ni créé", async () => {
    const tx = setup();
    tx.$queryRaw.mockResolvedValue([]);
    await expect(openLeaseExitTx(asClient(tx), { ...input, tenantId: 'tenant-b' })).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(tx.leaseExit.findFirst).not.toHaveBeenCalled();
    expect(tx.leaseExit.create).not.toHaveBeenCalled();
  });

  it("ne rattrape plus P2002 : l'erreur remonte, sans relecture", async () => {
    const tx = setup();
    const error = Object.assign(new Error('Unique'), { code: 'P2002' });
    tx.leaseExit.create.mockRejectedValue(error);
    await expect(openLeaseExitTx(asClient(tx), input)).rejects.toBe(error);
    expect(tx.leaseExit.findFirst).toHaveBeenCalledTimes(1);
  });

  it("n'utilise jamais $queryRawUnsafe", () => {
    const source = readFileSync(join(__dirname, '../../src/lib/lease-endings/exit-open.ts'), 'utf-8');
    expect(source).not.toMatch(/queryRawUnsafe|executeRawUnsafe/);
  });

  it('refuse un bail clos et un bail introuvable', async () => {
    const tx = setup();
    tx.rentalLease.findFirst.mockResolvedValue({ closed_at: new Date() });
    await expect(openLeaseExitTx(asClient(tx), input)).rejects.toMatchObject({ code: 'LEASE_CLOSED' });
    tx.rentalLease.findFirst.mockResolvedValue(null);
    await expect(openLeaseExitTx(asClient(tx), input)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('setRelistingAvailability', () => {
  const from = new Date('2027-02-01');

  function setup(lease: Record<string, unknown>, availability = 'UNAVAILABLE') {
    const tx = makeTx();
    tx.rentalLease.findFirst.mockResolvedValue({ id: LEASE, property_id: 'p1', keys_returned_at: null, ...lease });
    getProperty.mockResolvedValue({ id: 'p1', availability });
    return tx;
  }

  beforeEach(() => getProperty.mockReset());

  it('date : pose la colonne et passe le bien SOON_AVAILABLE', async () => {
    const tx = setup({ status: 'ACTIVE' });
    const result = await setRelistingAvailability(asClient(tx), TENANT, LEASE, from);
    expect(tx.rentalLease.update).toHaveBeenCalledWith({
      where: { id: LEASE, tenant_id: TENANT },
      data: { relisting_available_from: from }
    });
    expect(tx.property.update).toHaveBeenCalledWith({
      where: { id: 'p1', tenantId: TENANT },
      data: { availability: 'SOON_AVAILABLE' }
    });
    expect(result).toEqual({ leaseId: LEASE, propertyId: 'p1', availableFrom: from, availability: 'SOON_AVAILABLE' });
    expect(getProperty).toHaveBeenCalledWith('p1', TENANT);
  });

  it('null, bail qui occupe : colonne à null et bien UNAVAILABLE', async () => {
    const tx = setup({ status: 'ACTIVE' }, 'SOON_AVAILABLE');
    const result = await setRelistingAvailability(asClient(tx), TENANT, LEASE, null);
    expect(tx.rentalLease.update).toHaveBeenCalledWith({
      where: { id: LEASE, tenant_id: TENANT },
      data: { relisting_available_from: null }
    });
    expect(tx.property.update).toHaveBeenCalledWith({
      where: { id: 'p1', tenantId: TENANT },
      data: { availability: 'UNAVAILABLE' }
    });
    expect(result.availability).toBe('UNAVAILABLE');
  });

  it('null, bail ENDED sans clés rendues : le bail occupe encore', async () => {
    const tx = setup({ status: 'ENDED' }, 'SOON_AVAILABLE');
    expect((await setRelistingAvailability(asClient(tx), TENANT, LEASE, null)).availability).toBe('UNAVAILABLE');
  });

  it('null, bail ENDED clés rendues : disponibilité inchangée', async () => {
    const tx = setup({ status: 'ENDED', keys_returned_at: new Date() }, 'AVAILABLE');
    const result = await setRelistingAvailability(asClient(tx), TENANT, LEASE, null);
    expect(tx.property.update).not.toHaveBeenCalled();
    expect(result.availability).toBe('AVAILABLE');
    expect(tx.rentalLease.update).toHaveBeenCalled();
  });

  it("bien d'une autre agence ou bail absent : NotFoundError, rien écrit", async () => {
    const tx = setup({ status: 'ACTIVE' });
    getProperty.mockRejectedValue(new NotFoundError('Bien introuvable.'));
    await expect(setRelistingAvailability(asClient(tx), TENANT, LEASE, from)).rejects.toBeInstanceOf(NotFoundError);
    expect(tx.rentalLease.update).not.toHaveBeenCalled();
    tx.rentalLease.findFirst.mockResolvedValue(null);
    await expect(setRelistingAvailability(asClient(tx), TENANT, LEASE, from)).rejects.toBeInstanceOf(NotFoundError);
  });
});
