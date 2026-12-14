/**
 * Spec 053, lot 0 : garde « bail clos » sur les suppressions et dépôts de fichiers
 * (état des lieux, photos, pénalités) et lecture seule de getDeposit.
 * La vraie garde est utilisée ; seuls la base et le disque sont simulés.
 */
const db = {
  rentalLease: { findFirst: jest.fn() },
  leaseInspection: { findFirst: jest.fn(), delete: jest.fn() },
  leaseInspectionPhoto: { findFirst: jest.fn(), create: jest.fn(), delete: jest.fn() },
  rentalPenalty: { findFirst: jest.fn(), update: jest.fn(), delete: jest.fn() },
  rentalSecurityDeposit: { findUnique: jest.fn(), create: jest.fn(), upsert: jest.fn() },
  $transaction: jest.fn()
};
jest.mock('../../src/utils/database', () => ({ prisma: db }));
jest.mock('fs/promises', () => ({
  mkdir: jest.fn(),
  writeFile: jest.fn(),
  unlink: jest.fn(),
  readFile: jest.fn(),
  access: jest.fn()
}));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));

import * as fs from 'fs/promises';
import { AppError } from '../../src/middleware/error-middleware';
import { cancelOpenRequestsForTarget } from '../../src/lib/signature/cancel';
import { addInspectionPhoto, deleteInspection, deleteInspectionPhoto } from '../../src/lib/lease-inspections/service';
import { deletePenalty, uploadPenaltyJustification } from '../../src/services/rental-penalty-service';
import { getDeposit } from '../../src/services/rental-deposit-service';

const T = 'tenant-a';
const LEASE = 'lease-1';
const CLOSED = { id: LEASE, closed_at: new Date('2026-01-01') };
const OPEN = { id: LEASE, closed_at: null };
const PENALTY = { id: 'pen-1', installment_id: 'inst-1', installment: { lease_id: LEASE, lease: undefined } };

async function expectClosed(promise: Promise<unknown>) {
  const error: any = await promise.catch(e => e);
  expect(error).toBeInstanceOf(AppError);
  expect(error.statusCode).toBe(409);
  expect(error.code).toBe('LEASE_CLOSED');
}

function expectNoWrite() {
  expect(db.leaseInspection.delete).not.toHaveBeenCalled();
  expect(db.leaseInspectionPhoto.create).not.toHaveBeenCalled();
  expect(db.leaseInspectionPhoto.delete).not.toHaveBeenCalled();
  expect(db.rentalPenalty.update).not.toHaveBeenCalled();
  expect(db.rentalPenalty.delete).not.toHaveBeenCalled();
  expect(db.rentalSecurityDeposit.create).not.toHaveBeenCalled();
  expect(db.rentalSecurityDeposit.upsert).not.toHaveBeenCalled();
  expect(db.$transaction).not.toHaveBeenCalled();
  expect(fs.mkdir).not.toHaveBeenCalled();
  expect(fs.writeFile).not.toHaveBeenCalled();
  expect(fs.unlink).not.toHaveBeenCalled();
  expect(cancelOpenRequestsForTarget).not.toHaveBeenCalled();
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('bail clos : écritures refusées avant toute écriture', () => {
  beforeEach(() => {
    db.rentalLease.findFirst.mockResolvedValue(CLOSED);
    db.rentalPenalty.findFirst.mockResolvedValue(PENALTY);
  });

  it('deleteInspection', async () => {
    await expectClosed(deleteInspection(T, LEASE, 'insp-1', 'u1'));
    expectNoWrite();
  });

  it('addInspectionPhoto (rien sur le disque)', async () => {
    const file = { mimetype: 'image/png', size: 10, buffer: Buffer.from([1]), originalname: 'a.png' } as never;
    await expectClosed(addInspectionPhoto(T, LEASE, 'insp-1', file, {}, 'u1'));
    expectNoWrite();
  });

  it('deleteInspectionPhoto', async () => {
    await expectClosed(deleteInspectionPhoto(T, LEASE, 'insp-1', 'photo-1'));
    expectNoWrite();
  });

  it('deletePenalty', async () => {
    await expectClosed(deletePenalty(T, 'pen-1', 'u1'));
    expectNoWrite();
  });

  it('uploadPenaltyJustification (rien sur le disque)', async () => {
    const file = { mimetype: 'application/pdf', buffer: Buffer.from('%PDF-1.4'), originalname: 'j.pdf' } as never;
    await expectClosed(uploadPenaltyJustification(T, 'pen-1', file, 'u1'));
    expectNoWrite();
    expect(db.rentalLease.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: LEASE, tenant_id: T } })
    );
  });
});

describe('bail ouvert : la garde laisse passer', () => {
  beforeEach(() => {
    db.rentalLease.findFirst.mockResolvedValue(OPEN);
  });

  it.each([
    ['deleteInspection', () => deleteInspection(T, LEASE, 'insp-1')],
    ['addInspectionPhoto', () => addInspectionPhoto(T, LEASE, 'insp-1', undefined, {}, 'u1')],
    ['deleteInspectionPhoto', () => deleteInspectionPhoto(T, LEASE, 'insp-1', 'photo-1')]
  ])("%s poursuit jusqu'à la recherche de l'état des lieux", async (_name, run) => {
    db.leaseInspection.findFirst.mockResolvedValue(null);
    const error: any = await run().catch(e => e);
    expect(error.code).not.toBe('LEASE_CLOSED');
    expect(db.leaseInspection.findFirst).toHaveBeenCalled();
  });

  it("deletePenalty poursuit jusqu'à la transaction", async () => {
    db.rentalPenalty.findFirst.mockResolvedValue(PENALTY);
    db.$transaction.mockRejectedValue(new Error('stop'));
    await expect(deletePenalty(T, 'pen-1', 'u1')).rejects.toThrow('stop');
    expect(db.$transaction).toHaveBeenCalled();
  });

  it("uploadPenaltyJustification poursuit jusqu'à la validation du fichier", async () => {
    db.rentalPenalty.findFirst.mockResolvedValue(PENALTY);
    const file = { mimetype: 'text/plain', buffer: Buffer.from('x'), originalname: 'j.txt' } as never;
    const error: any = await uploadPenaltyJustification(T, 'pen-1', file, 'u1').catch(e => e);
    expect(error.code).not.toBe('LEASE_CLOSED');
    expect(error.statusCode).toBe(400);
  });
});

describe('getDeposit', () => {
  const withAmount = { id: LEASE, currency: 'XOF', security_deposit_amount: 500000 };

  it('bail clos sans dépôt : aucune création, résultat vide (null)', async () => {
    db.rentalLease.findFirst.mockResolvedValue({ ...withAmount, closed_at: new Date() });
    db.rentalSecurityDeposit.findUnique.mockResolvedValue(null);
    await expect(getDeposit(T, LEASE, 'u1')).resolves.toBeNull();
    expect(db.rentalSecurityDeposit.create).not.toHaveBeenCalled();
    expect(db.rentalSecurityDeposit.upsert).not.toHaveBeenCalled();
  });

  it('bail clos avec dépôt : rendu tel quel', async () => {
    const deposit = { id: 'dep-1' };
    db.rentalLease.findFirst.mockResolvedValue({ ...withAmount, closed_at: new Date() });
    db.rentalSecurityDeposit.findUnique.mockResolvedValue(deposit);
    await expect(getDeposit(T, LEASE)).resolves.toBe(deposit);
    expect(db.rentalSecurityDeposit.create).not.toHaveBeenCalled();
  });

  it('bail ouvert sans dépôt : création à la volée comme avant', async () => {
    const created = { id: 'dep-new', target_amount: 500000 };
    db.rentalLease.findFirst.mockResolvedValue({ ...withAmount, closed_at: null });
    db.rentalSecurityDeposit.findUnique.mockResolvedValue(null);
    db.rentalSecurityDeposit.create.mockResolvedValue(created);
    await expect(getDeposit(T, LEASE)).resolves.toBe(created);
    expect(db.rentalSecurityDeposit.create).toHaveBeenCalledTimes(1);
  });
});
