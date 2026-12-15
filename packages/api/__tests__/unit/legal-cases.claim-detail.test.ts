/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Créance détaillée d'un bail (spec 053, raccord R1) : un seul calcul, celui du lot 3
 * (`computeLegalClaimDetail`), partagé par les actes judiciaires et les documents.
 * Les cas ci-dessous échouaient avec l'ancien calcul local des documents (borne = instant exact,
 * pénalités d'indemnité classées en pénalités).
 */
import { AGENCY, IDS, createLeaseEndingDb, day, seedLeaseEndingData } from '../helpers/lease-ending-db';

const mockDb = createLeaseEndingDb();

jest.mock('../../src/utils/database', () => ({ prisma: mockDb }));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
jest.mock('../../src/lib/lease-endings/legal/claim', () => {
  const actual = jest.requireActual('../../src/lib/lease-endings/legal/claim');
  return { ...actual, computeLegalClaimDetail: jest.fn(actual.computeLegalClaimDetail) };
});

import { computeLegalClaimDetail } from '../../src/lib/lease-endings/legal/claim';
import { formatMoney, loadDocumentClaim } from '../../src/lib/lease-endings/documents/context-helpers';
import { buildLeaseEndingContextDetailed } from '../../src/lib/lease-endings/documents/context';

const LEASE = 'lease-claim-detail';
const CASE = 'case-claim-detail';
const ASOF = new Date('2026-12-14T10:00:00.000Z');

function installment(id: string, over: Record<string, any>) {
  mockDb.rentalInstallment.rows.push({
    id,
    tenant_id: AGENCY,
    lease_id: LEASE,
    period_year: 2026,
    period_month: 9,
    due_date: day('2026-09-05'),
    status: 'OVERDUE',
    currency: 'FCFA',
    amount_rent: 100000,
    amount_service: 0,
    amount_other_fees: 0,
    penalty_amount: 0,
    amount_paid: 0,
    kind: 'RENT',
    ...over
  });
}

beforeEach(() => {
  mockDb.rentalInstallment.rows.length = 0;
  mockDb.legalCaseCost.rows.length = 0;
});

describe('loadDocumentClaim (créance des documents)', () => {
  it('compte une échéance du jour même, plus tard que l’instant courant', async () => {
    installment('i-today-late', { due_date: new Date('2026-12-14T18:00:00.000Z'), period_month: 12 });
    const claim = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF });
    expect(claim.rent).toBe(100000);
    expect(claim.total).toBe(100000);
    expect(claim.lines).toHaveLength(1);
    expect(claim.lines[0]).toMatchObject({ label: 'Loyer et charges de décembre 2026', dueDate: '14/12/2026' });
  });

  it('ne compte jamais une échéance d’un jour futur', async () => {
    installment('i-tomorrow', { due_date: day('2026-12-15'), period_month: 12 });
    installment('i-past', {});
    const claim = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF });
    expect(claim.total).toBe(100000);
    expect(claim.lines.map(l => l.dueDate)).toEqual(['05/09/2026']);
  });

  it('classe les pénalités d’une indemnité d’occupation dans les indemnités', async () => {
    installment('i-indemnity', {
      kind: 'OCCUPANCY_INDEMNITY',
      period_month: 11,
      due_date: day('2026-11-05'),
      penalty_amount: 20000
    });
    installment('i-rent', { penalty_amount: 5000 });
    const claim = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF });
    expect(claim.occupancyIndemnities).toBe(120000);
    expect(claim.penalties).toBe(5000);
    expect(claim.rent).toBe(100000);
    expect(claim.total).toBe(225000);
    expect(claim.lines.map(l => l.label)).toEqual([
      'Loyer et charges de septembre 2026',
      'Indemnité d’occupation de novembre 2026'
    ]);
    expect(claim.lines[1].remaining).toBe(formatMoney(120000, 'FCFA'));
  });

  it('ignore les échéances annulées et soldées', async () => {
    installment('i-canceled', { status: 'CANCELED' });
    installment('i-paid', { status: 'PAID', amount_paid: 100000, period_month: 10 });
    const claim = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF });
    expect(claim.total).toBe(0);
    expect(claim.lines).toEqual([]);
  });

  it('ajoute les frais récupérables non récupérés, listés dans costLines', async () => {
    installment('i-past', {});
    const cost = (id: string, over: Record<string, any>) =>
      mockDb.legalCaseCost.rows.push({
        id,
        tenantId: AGENCY,
        legalCaseId: CASE,
        label: 'Sommation',
        amount: 50000,
        currency: 'FCFA',
        incurredOn: day('2026-12-05'),
        recoverableFromTenant: true,
        recoveredAmount: 0,
        ...over
      });
    cost('c-1', { recoveredAmount: 10000 });
    cost('c-2', { label: 'Frais non récupérables', recoverableFromTenant: false });
    cost('c-3', { label: 'Soldé', recoveredAmount: 50000 });
    cost('c-4', { legalCaseId: 'autre-dossier', label: 'Autre dossier' });

    const claim = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF, legalCaseId: CASE });
    expect(claim.costs).toBe(40000);
    expect(claim.total).toBe(140000);
    expect(claim.costLines).toEqual([{ label: 'Sommation', remaining: formatMoney(40000, 'FCFA') }]);

    const without = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF });
    expect(without.costs).toBe(0);
    expect(without.costLines).toEqual([]);
  });

  it('n’expose rien d’une autre agence', async () => {
    installment('i-foreign', { tenant_id: 'agency-2' });
    const claim = await loadDocumentClaim(AGENCY, LEASE, { asOf: ASOF });
    expect(claim.total).toBe(0);
  });
});

describe('computeLegalClaimDetail (lignes et centimes)', () => {
  it('renvoie des centimes entiers, des lignes triées et la devise', async () => {
    installment('i-b', { period_month: 10, due_date: day('2026-10-05'), amount_paid: 40000 });
    installment('i-a', {});
    const detail = await computeLegalClaimDetail(mockDb as any, AGENCY, LEASE, { asOf: ASOF });
    expect(detail.totalCents).toBe(16000000);
    expect(detail.lines.map(l => [l.periodMonth, l.remainingCents])).toEqual([
      [9, 10000000],
      [10, 6000000]
    ]);
    expect(detail.currency).toBe('FCFA');
  });
});

describe('contextes des documents : un seul calcul', () => {
  it('la mise en demeure passe par computeLegalClaimDetail, une fois', async () => {
    const db = mockDb as any;
    seedLeaseEndingData(db);
    (computeLegalClaimDetail as jest.Mock).mockClear();
    const result = await buildLeaseEndingContextDetailed(AGENCY, 'PAYMENT_FORMAL_NOTICE' as any, {
      leaseId: IDS.lease,
      legalCaseId: IDS.legalCase
    });
    expect(computeLegalClaimDetail).toHaveBeenCalledTimes(1);
    expect((computeLegalClaimDetail as jest.Mock).mock.calls[0].slice(1, 3)).toEqual([AGENCY, IDS.lease]);
    expect(result.context.DETTE_TOTAL).toBeDefined();
  });
});
