/**
 * Correctifs de la recette du module Patrimoine : plafonds de montants (400 au lieu de 500),
 * dates futures, parts par classe, rendement sans valorisation, biens détenus.
 */
import {
  createValuationSchema,
  updateValuationSchema,
  createLoanSchema,
  createExpenseSchema,
  createWorkProgramSchema
} from '../../src/lib/patrimoine/schemas';
import { taxProfileSchema } from '../../src/lib/patrimoine/tax/schemas';
import {
  createAssetSchema,
  createAssetValuationSchema,
  createDebtSchema,
  disposeAssetSchema
} from '../../src/lib/patrimoine/asset-schemas';
import { computeNetWorth, type NetWorthAssetInput } from '../../src/lib/patrimoine/assets';
import { largestRemainderShares } from '../../src/lib/patrimoine/assets/net-worth';
import { grossYieldOrNull, netYieldOrNull, netNetYield } from '../../src/lib/patrimoine/yield';
import { HELD_PROPERTY_FILTER } from '../../src/lib/patrimoine/held-property';

const messages = (result: { success: boolean; error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map(issue => issue.message) ?? [];

describe('plafonds des montants (Decimal(14,2) / Decimal(6,4))', () => {
  it('valorisation de bien : 1e20 refusé en français, le maximum de la colonne accepté', () => {
    const base = { valuatedAt: '2024-02-01', method: 'MANUAL' };
    const tooBig = createValuationSchema.safeParse({ ...base, estimatedValue: 1e20 });
    expect(tooBig.success).toBe(false);
    expect(messages(tooBig)[0]).toContain('maximum autorisé');
    expect(createValuationSchema.safeParse({ ...base, estimatedValue: 999_999_999_999.99 }).success).toBe(true);
    expect(createValuationSchema.safeParse({ ...base, estimatedValue: 1, acquisitionCost: 1e20 }).success).toBe(false);
    expect(updateValuationSchema.safeParse({ estimatedValue: 1e20 }).success).toBe(false);
  });

  it('prêt, dépense et programme de travaux de bien', () => {
    expect(
      createLoanSchema.safeParse({
        lender: 'Banque',
        capitalAmount: 1e20,
        remainingCapital: 1,
        interestRate: 5,
        monthlyPayment: 1,
        startDate: '2024-01-01',
        endDate: '2030-01-01'
      }).success
    ).toBe(false);
    expect(
      createLoanSchema.safeParse({
        lender: 'Banque',
        capitalAmount: 10,
        remainingCapital: 1,
        interestRate: 1000,
        monthlyPayment: 1,
        startDate: '2024-01-01',
        endDate: '2030-01-01'
      }).success
    ).toBe(false);
    expect(
      createExpenseSchema.safeParse({ category: 'OTHER', label: 'Test', amount: 1e20, paidAt: '2024-01-01' }).success
    ).toBe(false);
    expect(
      createWorkProgramSchema.safeParse({ title: 'Toiture', estimatedCost: 1e20, plannedDate: '2027-01-01' }).success
    ).toBe(false);
    expect(taxProfileSchema.safeParse({ declaredRentalValue: 1e20 }).success).toBe(false);
  });

  it('actif, valorisation d’actif et dette : 1e20 refusé par validation', () => {
    expect(
      createAssetSchema.safeParse({ name: 'Compte', assetClass: 'CASH', details: {}, acquisitionCost: 1e20 }).success
    ).toBe(false);
    expect(createAssetValuationSchema.safeParse({ valuatedAt: '2024-02-01', estimatedValue: 1e20 }).success).toBe(
      false
    );
    expect(
      createDebtSchema.safeParse({
        lender: 'Banque',
        capitalAmount: 1e20,
        remainingCapital: 1,
        interestRate: 5,
        monthlyPayment: 1,
        startDate: '2025-01-01',
        endDate: '2030-01-01'
      }).success
    ).toBe(false);
  });
});

describe('dates futures', () => {
  it('valorisation de bien datée du futur : refus en français, à la création et à la mise à jour', () => {
    const future = createValuationSchema.safeParse({ valuatedAt: '2030-01-01', estimatedValue: 1000 });
    expect(future.success).toBe(false);
    expect(messages(future)).toContain('La date de valorisation ne peut pas être dans le futur.');
    expect(updateValuationSchema.safeParse({ valuatedAt: '2030-01-01' }).success).toBe(false);
    expect(createValuationSchema.safeParse({ valuatedAt: '2024-02-01', estimatedValue: 1000 }).success).toBe(true);
    expect(updateValuationSchema.safeParse({ notes: 'ok' }).success).toBe(true);
  });

  it('cession d’actif datée du futur : refusée ; passée ou du jour acceptée', () => {
    const future = disposeAssetSchema.safeParse({ disposedAt: '2099-06-01' });
    expect(future.success).toBe(false);
    expect(messages(future)).toContain('La date de cession ne peut pas être dans le futur.');
    expect(disposeAssetSchema.safeParse({ disposedAt: '2026-03-01' }).success).toBe(true);
    expect(disposeAssetSchema.safeParse({ disposedAt: new Date().toISOString().slice(0, 10) }).success).toBe(true);
  });

  it('la valorisation d’un ACTIF multi-actifs datée du futur reste acceptée', () => {
    expect(createAssetValuationSchema.safeParse({ valuatedAt: '2030-01-01', estimatedValue: 1000 }).success).toBe(true);
  });
});

describe('parts par classe : plus fort reste', () => {
  it('trois tiers : la somme fait exactement 100,00', () => {
    const shares = largestRemainderShares([1, 1, 1], 3);
    expect(shares.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
    expect(shares.slice().sort()).toEqual([33.33, 33.33, 33.34]);
  });

  it('une répartition quelconque somme à 100 et garde 2 décimales', () => {
    const values = [2_217_800_000, 43_500_000, 12_345_678, 987_654, 5];
    const total = values.reduce((a, b) => a + b, 0);
    const shares = largestRemainderShares(values, total);
    expect(Math.round(shares.reduce((a, b) => a + b, 0) * 100)).toBe(10_000);
    for (const share of shares) expect(Math.round(share * 100)).toBeCloseTo(share * 100, 6);
  });

  it('total nul : parts à 0', () => {
    expect(largestRemainderShares([0, 0], 0)).toEqual([0, 0]);
  });

  it('computeNetWorth : byClass somme à 100,00 avec trois classes à parts égales', () => {
    const mk = (id: string, assetClass: NetWorthAssetInput['assetClass']): NetWorthAssetInput => ({
      id,
      name: id,
      assetClass,
      status: 'ACTIVE',
      currency: 'XOF',
      exchangeRateToXof: null,
      disposedAt: null,
      valuations: [{ valuatedAt: new Date('2026-01-01T00:00:00Z'), estimatedValue: 100, currency: 'XOF' }]
    });
    const result = computeNetWorth(
      [mk('a', 'REAL_ESTATE'), mk('b', 'CASH'), mk('c', 'VEHICLE_EQUIPMENT')],
      [],
      new Date('2026-09-29T00:00:00Z')
    );
    const sum = result.byClass.reduce((acc, item) => acc + Math.round(item.share * 100), 0);
    expect(sum).toBe(10_000);
  });
});

describe('rendement sans valorisation', () => {
  const empty = { annualRent: 0, currentValue: 0, costBasis: 0, annualExpenses: 0, annualLoanPayments: 0 };

  it('brut et net valent null sans valeur courante, comme le net-net', () => {
    expect(grossYieldOrNull(empty)).toBeNull();
    expect(netYieldOrNull(empty)).toBeNull();
    expect(netNetYield(empty)).toBeNull();
  });

  it('avec une valeur courante, le rendement est calculé', () => {
    const input = { ...empty, currentValue: 10_000_000, annualRent: 1_000_000, annualExpenses: 200_000 };
    expect(grossYieldOrNull(input)).toBe(10);
    expect(netYieldOrNull(input)).toBe(8);
  });
});

describe('biens détenus', () => {
  it('exclut les biens vendus/archivés et ceux dont l’actif est cédé ou archivé, garde ceux sans actif', () => {
    expect(HELD_PROPERTY_FILTER.status.notIn).toEqual(['SOLD', 'ARCHIVED']);
    expect(HELD_PROPERTY_FILTER.OR).toEqual([{ asset: { is: null } }, { asset: { is: { status: 'ACTIVE' } } }]);
  });
});
