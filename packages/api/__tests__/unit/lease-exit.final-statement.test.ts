import { centsToMoney, moneyToCents, numberToMoney, storedMoneyToCents } from '../../src/lib/lease-endings/exit/money';
import {
  buildLockedStatement,
  computeProvisionalStatement,
  type FinalStatement
} from '../../src/lib/lease-endings/exit/final-statement';
import { BadRequestError, NotFoundError } from '../../src/middleware/error-middleware';

const mockGetFinalSettlement = jest.fn();
const mockLeaseFindFirst = jest.fn();

jest.mock('../../src/lib/lease-lifecycle/service', () => ({
  getFinalSettlement: (...args: unknown[]) => mockGetFinalSettlement(...args)
}));
jest.mock('../../src/utils/database', () => ({
  prisma: { rentalLease: { findFirst: (...args: unknown[]) => mockLeaseFindFirst(...args) } }
}));

const TENANT = 'tenant-a';
const LEASE = '11111111-1111-4111-8111-111111111111';

beforeEach(() => {
  jest.clearAllMocks();
});

describe('money', () => {
  it('convertit une chaîne Money en centimes entiers', () => {
    expect(moneyToCents('150000.00')).toBe(15000000);
    expect(moneyToCents('150000')).toBe(15000000);
    expect(moneyToCents('0.5')).toBe(50);
    expect(moneyToCents('0.05')).toBe(5);
    expect(moneyToCents('10.10')).toBe(1010);
  });

  it.each(['', '-1.00', '1.234', '1,50', ' 1.00', '1.', '.5', 'abc', '1e3', '+1'])('refuse %p (400)', value => {
    expect(() => moneyToCents(value)).toThrow(BadRequestError);
  });

  it('refuse un montant hors des entiers sûrs', () => {
    expect(() => moneyToCents('99999999999999999999.00')).toThrow(BadRequestError);
  });

  it('formate des centimes en Money, négatif compris', () => {
    expect(centsToMoney(15000000)).toBe('150000.00');
    expect(centsToMoney(5)).toBe('0.05');
    expect(centsToMoney(0)).toBe('0.00');
    expect(centsToMoney(-150000)).toBe('-1500.00');
    expect(centsToMoney(-5)).toBe('-0.05');
    expect(() => centsToMoney(1.5)).toThrow();
  });

  it('convertit un nombre en Money sans bruit de flottant', () => {
    expect(numberToMoney(150000)).toBe('150000.00');
    expect(numberToMoney(1.005)).toBe('1.01');
    expect(numberToMoney(0.1 + 0.2)).toBe('0.30');
    expect(numberToMoney(-12.5)).toBe('-12.50');
    expect(() => numberToMoney(Number.NaN)).toThrow();
  });

  it('relit un montant signé stocké', () => {
    expect(storedMoneyToCents('-1500.00')).toBe(-150000);
    expect(storedMoneyToCents('12.30')).toBe(1230);
    expect(() => storedMoneyToCents('--1.00')).toThrow(BadRequestError);
  });

  it('aller-retour sans perte', () => {
    for (const cents of [0, 1, 99, 100, 123456789, -42]) {
      expect(storedMoneyToCents(centsToMoney(cents))).toBe(cents);
    }
  });
});

const provisional: FinalStatement = {
  depositHeld: '300000.00',
  arrears: '50000.00',
  deductions: [{ label: 'Peinture', amount: '20000.00', source: 'INSPECTION' }],
  deductionsTotal: '20000.00',
  balance: '230000.00',
  currency: 'FCFA',
  computedAt: '2026-12-14T09:00:00.000Z'
};

describe('buildLockedStatement', () => {
  it('ajoute les retenues manuelles et recalcule total et solde', () => {
    const locked = buildLockedStatement(provisional, [
      { label: 'Serrure', amount: '15000.50' },
      { label: 'Nettoyage', amount: '5000' }
    ]);
    expect(locked.deductions).toEqual([
      { label: 'Peinture', amount: '20000.00', source: 'INSPECTION' },
      { label: 'Serrure', amount: '15000.50', source: 'MANUAL' },
      { label: 'Nettoyage', amount: '5000.00', source: 'MANUAL' }
    ]);
    expect(locked.deductionsTotal).toBe('40000.50');
    expect(locked.balance).toBe('209999.50');
    expect(locked.depositHeld).toBe('300000.00');
    expect(locked.arrears).toBe('50000.00');
    expect(locked.currency).toBe('FCFA');
    expect(locked.computedAt).toBe(provisional.computedAt);
  });

  it('ne modifie pas le décompte provisoire (pur)', () => {
    const before = JSON.parse(JSON.stringify(provisional));
    buildLockedStatement(provisional, [{ label: 'Serrure', amount: '1.00' }]);
    expect(provisional).toEqual(before);
  });

  it('sans retenue manuelle : recalcule à l’identique', () => {
    const locked = buildLockedStatement(provisional, []);
    expect(locked.deductionsTotal).toBe('20000.00');
    expect(locked.balance).toBe('230000.00');
  });

  it('solde négatif = dû par le locataire', () => {
    const locked = buildLockedStatement({ ...provisional, depositHeld: '10000.00' }, [
      { label: 'Porte', amount: '40000.00' }
    ]);
    expect(locked.balance).toBe('-100000.00');
  });

  it('dépôt à zéro : solde = − arriérés − retenues', () => {
    const locked = buildLockedStatement(
      {
        ...provisional,
        depositHeld: '0.00',
        arrears: '0.00',
        deductions: [],
        deductionsTotal: '0.00',
        balance: '0.00'
      },
      []
    );
    expect(locked.balance).toBe('0.00');
    expect(locked.deductionsTotal).toBe('0.00');
  });

  it('refuse un montant manuel invalide', () => {
    expect(() => buildLockedStatement(provisional, [{ label: 'x', amount: '-5.00' }])).toThrow(BadRequestError);
  });

  it('compte au centime près (pas de dérive de flottant)', () => {
    const locked = buildLockedStatement(
      {
        ...provisional,
        depositHeld: '0.30',
        arrears: '0.00',
        deductions: [],
        deductionsTotal: '0.00',
        balance: '0.30'
      },
      [
        { label: 'a', amount: '0.10' },
        { label: 'b', amount: '0.20' }
      ]
    );
    expect(locked.deductionsTotal).toBe('0.30');
    expect(locked.balance).toBe('0.00');
  });
});

describe('computeProvisionalStatement', () => {
  const now = new Date('2026-12-14T10:00:00.000Z');

  it('reprend getFinalSettlement, devise du bail, retenues INSPECTION', async () => {
    mockGetFinalSettlement.mockResolvedValue({
      depositHeld: 300000,
      arrears: 50000.1,
      deductions: [{ label: 'Peinture', amount: 20000 }],
      deductionsTotal: 20000,
      balanceToRefund: 229999.9,
      exitInspectionStatus: 'FINALIZED'
    });
    mockLeaseFindFirst.mockResolvedValue({ currency: 'XOF' });

    const result = await computeProvisionalStatement(TENANT, LEASE, now);

    expect(mockGetFinalSettlement).toHaveBeenCalledWith(TENANT, LEASE);
    expect(mockLeaseFindFirst).toHaveBeenCalledWith({
      where: { id: LEASE, tenant_id: TENANT },
      select: { currency: true }
    });
    expect(result).toEqual({
      depositHeld: '300000.00',
      arrears: '50000.10',
      deductions: [{ label: 'Peinture', amount: '20000.00', source: 'INSPECTION' }],
      deductionsTotal: '20000.00',
      balance: '229999.90',
      currency: 'XOF',
      computedAt: '2026-12-14T10:00:00.000Z'
    });
  });

  it('solde négatif conservé tel quel', async () => {
    mockGetFinalSettlement.mockResolvedValue({
      depositHeld: 0,
      arrears: 100000,
      deductions: [],
      deductionsTotal: 0,
      balanceToRefund: -100000,
      exitInspectionStatus: 'NONE'
    });
    mockLeaseFindFirst.mockResolvedValue({ currency: 'FCFA' });
    const result = await computeProvisionalStatement(TENANT, LEASE, now);
    expect(result.balance).toBe('-100000.00');
    expect(result.depositHeld).toBe('0.00');
  });

  it("bail absent de l'agence : NotFoundError", async () => {
    mockGetFinalSettlement.mockResolvedValue({
      depositHeld: 0,
      arrears: 0,
      deductions: [],
      deductionsTotal: 0,
      balanceToRefund: 0,
      exitInspectionStatus: 'NONE'
    });
    mockLeaseFindFirst.mockResolvedValue(null);
    await expect(computeProvisionalStatement(TENANT, LEASE, now)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('propage l’erreur de getFinalSettlement', async () => {
    mockGetFinalSettlement.mockRejectedValue(new NotFoundError('Bail introuvable.'));
    await expect(computeProvisionalStatement('tenant-b', LEASE, now)).rejects.toBeInstanceOf(NotFoundError);
    expect(mockLeaseFindFirst).not.toHaveBeenCalled();
  });
});
