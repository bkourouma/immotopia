/**
 * Imputation des retenues de l'état des lieux de sortie sur le dépôt de
 * garantie : contrôles d'appartenance, d'état, d'idempotence, plafonnement au
 * solde, et lecture `exit_inspection_deductions` du dépôt.
 */

type Row = Record<string, any>;

const db = {
  lease: { id: 'lease-1' } as Row | null,
  inspection: null as Row | null,
  deposit: null as Row | null,
  applied: null as Row | null
};

const mockPrisma: Row = {
  rentalLease: { findFirst: jest.fn(async () => db.lease) },
  leaseInspection: { findFirst: jest.fn(async () => db.inspection) },
  rentalSecurityDeposit: { findFirst: jest.fn(async () => db.deposit) },
  rentalDepositMovement: { findFirst: jest.fn(async () => db.applied) }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

const mockCreateMovement = jest.fn();
jest.mock('../../src/services/rental-deposit-service', () => ({
  computeDepositBalance: (d: Row) =>
    Number(d.collected_amount) - Number(d.refunded_amount) - Number(d.forfeited_amount),
  createDepositMovement: (...a: unknown[]) => mockCreateMovement(...a)
}));

import {
  applyInspectionDeductionsToDeposit,
  getExitInspectionDeductions,
  sumInspectionDeductions
} from '../../src/services/rental-deposit-inspection-service';
import { BadRequestError, ConflictError, NotFoundError } from '../../src/middleware/error-middleware';

const TENANT = 'tenant-A';
const DATE = new Date('2026-12-05T00:00:00.000Z');

const exitInspection = (over: Row = {}): Row => ({
  id: 'insp-1',
  leaseId: 'lease-1',
  type: 'EXIT',
  status: 'FINALIZED',
  inspectionDate: DATE,
  deductions: [
    { id: 'd1', label: 'Mur', amount: 30000 },
    { id: 'd2', label: 'Clés', amount: 20000 },
    { id: 'd3', label: 'Nul', amount: 0 }
  ],
  ...over
});

beforeEach(() => {
  jest.clearAllMocks();
  db.lease = { id: 'lease-1' };
  db.inspection = exitInspection();
  db.applied = null;
  db.deposit = {
    id: 'dep-1',
    collected_amount: 400000,
    refunded_amount: 0,
    forfeited_amount: 0,
    held_amount: 0
  };
  mockCreateMovement.mockImplementation(async (...a: any[]) => ({ id: 'mv-1', type: a[2], amount: a[3] }));
});

const apply = () => applyInspectionDeductionsToDeposit(TENANT, 'lease-1', 'insp-1', 'u-1');

describe('sumInspectionDeductions', () => {
  it('additionne les seuls montants positifs', () => {
    expect(sumInspectionDeductions([{ amount: 100 }, { amount: -5 }, { amount: 0 }, { amount: 'x' }])).toBe(100);
    expect(sumInspectionDeductions(null)).toBe(0);
  });
});

describe('applyInspectionDeductionsToDeposit', () => {
  it('crée une retenue définitive du total, avec la provenance et une note datée', async () => {
    const result = await apply();
    expect(result).toEqual({
      movement: { id: 'mv-1', type: 'FORFEIT', amount: 50000 },
      appliedAmount: 50000,
      uncoveredAmount: 0
    });
    const args = mockCreateMovement.mock.calls[0];
    expect(args[0]).toBe(TENANT);
    expect(args[1]).toBe('dep-1');
    expect(args[2]).toBe('FORFEIT');
    expect(args[3]).toBe(50000);
    expect(args[6]).toContain("Retenues de l'état des lieux de sortie du");
    expect(args[6]).toContain('05/12/2026');
    expect(args[7]).toBe('u-1');
    expect(args[10]).toEqual({ source: 'LEASE_INSPECTION', inspectionId: 'insp-1' });
  });

  it('bail d’une autre agence : introuvable', async () => {
    db.lease = null;
    await expect(apply()).rejects.toBeInstanceOf(NotFoundError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('état des lieux d’une autre agence ou inexistant : introuvable', async () => {
    db.inspection = null;
    await expect(apply()).rejects.toBeInstanceOf(NotFoundError);
  });

  it('état des lieux d’un autre bail : refusé', async () => {
    db.inspection = exitInspection({ leaseId: 'lease-2' });
    await expect(apply()).rejects.toBeInstanceOf(BadRequestError);
  });

  it('état des lieux d’entrée : refusé', async () => {
    db.inspection = exitInspection({ type: 'ENTRY' });
    await expect(apply()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('état des lieux non finalisé : refusé', async () => {
    db.inspection = exitInspection({ status: 'DRAFT' });
    await expect(apply()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('aucune retenue : refusé', async () => {
    db.inspection = exitInspection({ deductions: [{ id: 'd', label: 'x', amount: 0 }] });
    await expect(apply()).rejects.toBeInstanceOf(BadRequestError);
    db.inspection = exitInspection({ deductions: null });
    await expect(apply()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('déjà imputé : conflit (409), aucun mouvement', async () => {
    db.applied = { id: 'mv-0' };
    await expect(apply()).rejects.toBeInstanceOf(ConflictError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('retenues supérieures au solde : le solde est imputé et le reliquat renvoyé', async () => {
    db.deposit = { ...db.deposit, collected_amount: 400000, refunded_amount: 380000 };
    const result = await apply();
    expect(result.appliedAmount).toBe(20000);
    expect(result.uncoveredAmount).toBe(30000);
    expect(mockCreateMovement.mock.calls[0][3]).toBe(20000);
  });

  it('solde nul : refusé', async () => {
    db.deposit = { ...db.deposit, refunded_amount: 400000 };
    await expect(apply()).rejects.toBeInstanceOf(BadRequestError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('dépôt absent : introuvable', async () => {
    db.deposit = null;
    await expect(apply()).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('applyInspectionDeductionsToDeposit — revue', () => {
  it('un ancien état des lieux de sortie (pas le dernier finalisé) : conflit, aucun mouvement', async () => {
    mockPrisma.leaseInspection.findFirst
      .mockImplementationOnce(async () => db.inspection)
      .mockImplementationOnce(async () => ({ id: 'insp-recent' }));
    await expect(apply()).rejects.toBeInstanceOf(ConflictError);
    expect(mockCreateMovement).not.toHaveBeenCalled();
  });

  it('retenues avec centimes sur un dépôt en FCFA : montant entier imputé, centimes en reliquat', async () => {
    db.inspection = exitInspection({ deductions: [{ id: 'd1', label: 'Mur', amount: 12500.5 }] });
    db.deposit = { ...db.deposit, currency: 'XOF' };
    const r = await apply();
    expect(mockCreateMovement.mock.calls[0][3]).toBe(12500);
    expect(r.uncoveredAmount).toBe(0.5);
  });
});

describe('getExitInspectionDeductions', () => {
  it('null sans état des lieux de sortie finalisé', async () => {
    db.inspection = null;
    expect(await getExitInspectionDeductions(TENANT, 'lease-1', 'dep-1')).toBeNull();
  });

  it('null quand le total est nul', async () => {
    db.inspection = exitInspection({ deductions: [] });
    expect(await getExitInspectionDeductions(TENANT, 'lease-1', 'dep-1')).toBeNull();
  });

  it('total à imputer, puis imputé quand un mouvement porte l’identifiant', async () => {
    expect(await getExitInspectionDeductions(TENANT, 'lease-1', 'dep-1')).toEqual({
      inspectionId: 'insp-1',
      inspectionDate: DATE,
      total: 50000,
      applied: false
    });
    db.applied = { id: 'mv-1' };
    expect((await getExitInspectionDeductions(TENANT, 'lease-1', 'dep-1'))?.applied).toBe(true);
  });

  it('ne lit que le dernier état des lieux de sortie finalisé de l’agence et du bail', async () => {
    await getExitInspectionDeductions(TENANT, 'lease-1', 'dep-1');
    const arg = mockPrisma.leaseInspection.findFirst.mock.calls[0][0];
    expect(arg.where).toEqual({ tenantId: TENANT, leaseId: 'lease-1', type: 'EXIT', status: 'FINALIZED' });
  });
});
