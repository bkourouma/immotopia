/**
 * Une échéance de loyer ventile la part des associés quel que soit le chemin
 * qui l'émet.
 *
 * Seule la campagne de facturation ventilait. Une échéance générée en Brouillon
 * et émise autrement (passage quotidien en retard, recalcul, règlement,
 * déclaration approuvée, renouvellement) débitait le locataire sans rien
 * inscrire aux associés, et la campagne l'écartait ensuite comme déjà émise.
 *
 * Grand livre, ventilation et campagne sont réels : seuls Prisma (magasin en
 * mémoire) et les effets de bord sans rapport sont simulés.
 */

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_target, prop) => require('../helpers/partnership-memory-prisma').mockPrisma[prop] })
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/lot-registry-service', () => ({ syncLotActivationsTx: jest.fn() }));
jest.mock('../../src/services/property-status-service', () => ({ updatePropertyStatus: jest.fn() }));
jest.mock('../../src/services/email-service', () => ({ emailService: {} }));
jest.mock('../../src/lib/lease-lifecycle/period-overlap', () => ({ assertNoLeaseOverlapTx: jest.fn() }));
jest.mock('../../src/lib/treasury/accounts', () => ({ assertTreasuryAccountUsableTx: jest.fn() }));
jest.mock('../../src/lib/finance/rental-direct-ledger', () => ({
  ...jest.requireActual('../../src/lib/finance/rental-direct-ledger'),
  syncDirectRentPaymentEntryTx: jest.fn()
}));

import { mockPrisma, resetStore, store, type Row } from '../helpers/partnership-memory-prisma';
import { runRentBilling } from '../../src/lib/finance/billing-run';
import { addPartnershipShareTx, createPartnershipTx } from '../../src/lib/finance/partnerships';
import { renewLease } from '../../src/lib/lease-lifecycle/service';
import {
  markOverdueInstallments,
  recalculateInstallmentStatuses,
  updateInstallmentStatus
} from '../../src/services/rental-installment-service';
import { approvePaymentDeclaration } from '../../src/services/rental-payment-declaration-service';
import { allocatePayment } from '../../src/services/rental-payment-service';

const TENANT = 'agence-A';
const tx = mockPrisma as any;
const noon = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day, 12));
/** Le 10 novembre 2026 : l'échéance du 5 novembre est passée, celle du 5 décembre à venir. */
const NOW = noon(2026, 11, 10);

/** Bail d'une agence, son locataire et son bien (rattaché ou non à une association). */
function creerBail(tenantId: string, suffixe: string, partnershipId: string | null) {
  store.property.push({ id: `bien-${suffixe}`, tenantId, title: `Villa ${suffixe}`, partnershipId });
  store.rentalLease.push({
    id: `bail-${suffixe}`,
    tenant_id: tenantId,
    property_id: `bien-${suffixe}`,
    primary_renter_client_id: `client-${suffixe}`,
    status: 'ACTIVE',
    start_date: noon(2026, 1, 1),
    end_date: noon(2027, 12, 31),
    billing_frequency: 'MONTHLY',
    due_day_of_month: 5,
    currency: 'FCFA',
    rent_amount: 300_000,
    service_charge_amount: 0,
    move_out_date: null
  });
  store.thirdPartyAccount.push({
    id: `cpt-${suffixe}`,
    tenantId,
    kind: 'TENANT',
    tenantClientId: `client-${suffixe}`,
    label: `Locataire ${suffixe}`,
    balance: 0
  });
}

/** Échéance générée, pas encore émise : aucune créance, aucune part. */
function brouillon(month = 11, over: Row = {}) {
  const row = {
    id: `ech-2026-${month}`,
    tenant_id: TENANT,
    lease_id: 'bail-1',
    period_year: 2026,
    period_month: month,
    due_date: noon(2026, month, 5),
    status: 'DRAFT',
    amount_rent: 300_000,
    amount_service: 0,
    amount_other_fees: 0,
    penalty_amount: 0,
    amount_paid: 0,
    currency: 'FCFA',
    ...over
  };
  store.rentalInstallment.push(row);
  return row;
}

function encaissement(amount: number) {
  store.rentalPayment.push({
    id: 'pay-1',
    tenant_id: TENANT,
    lease_id: 'bail-1',
    renter_client_id: 'client-1',
    amount,
    currency: 'FCFA',
    method: 'CASH',
    status: 'SUCCESS',
    succeeded_at: NOW
  });
}

/** La base refuse une seconde échéance de la même période : la campagne reprend alors l'existante. */
function campagne(month = 11) {
  mockPrisma.rentalInstallment.create.mockRejectedValueOnce(Object.assign(new Error('unicité'), { code: 'P2002' }));
  return runRentBilling(TENANT, { periodYear: 2026, periodMonth: month }, 'gestionnaire');
}

const solde = (label: string) => Number(store.thirdPartyAccount.find(a => a.label === label)!.balance);
const soldes = () => ({ locataire: solde('Locataire 1'), awa: solde('Awa'), kofi: solde('Kofi') });
const mouvementsAssocies = () => store.thirdPartyMovement.filter(m => m.sourceType === 'PARTNERSHIP_DISTRIBUTION');
const VENTILE = { awa: 180_000, kofi: 120_000 };
const RIEN = { awa: 0, kofi: 0 };

let association: { id: string };

beforeEach(async () => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
  resetStore();
  association = await createPartnershipTx(tx, TENANT, { label: 'Indivision Cocody' });
  await addPartnershipShareTx(tx, TENANT, { partnershipId: association.id, partnerName: 'Awa', sharePercent: 60 });
  await addPartnershipShareTx(tx, TENANT, { partnershipId: association.id, partnerName: 'Kofi', sharePercent: 40 });
  creerBail(TENANT, '1', association.id);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const payer = (amount: number, month: number) => {
  encaissement(amount);
  return allocatePayment(TENANT, 'pay-1', { installmentIds: [`ech-2026-${month}`] } as any, 'gestionnaire');
};
const approuver = (amount: number, month: number) => {
  store.rentalPaymentDeclaration.push({
    id: 'decl-1',
    tenant_id: TENANT,
    lease_id: 'bail-1',
    installment_id: `ech-2026-${month}`,
    declared_by: 'client-1',
    payment_method: 'CASH',
    amount,
    payment_date: NOW,
    status: 'PENDING'
  });
  return approvePaymentDeclaration(TENANT, 'decl-1', 'gestionnaire');
};

/** Chaque chemin qui émet une échéance en Brouillon, avec le mois visé et le statut obtenu. */
const CHEMINS: Array<[string, number, string, () => Promise<unknown>]> = [
  ['passage quotidien en retard', 11, 'OVERDUE', () => markOverdueInstallments()],
  ['recalcul des statuts du bail', 11, 'OVERDUE', () => recalculateInstallmentStatuses(TENANT, 'bail-1')],
  ['mise à jour du statut', 11, 'OVERDUE', () => updateInstallmentStatus(TENANT, 'ech-2026-11')],
  ['règlement complet, payé d’avance', 12, 'PAID', () => payer(300_000, 12)],
  ['règlement partiel', 12, 'PARTIAL', () => payer(100_000, 12)],
  ['déclaration de paiement approuvée', 12, 'PAID', () => approuver(300_000, 12)]
];

describe.each(CHEMINS)('échéance émise par : %s', (_nom, month, statut, emettre) => {
  const debits = () => store.thirdPartyMovement.filter(m => m.sourceType === 'RENTAL_INSTALLMENT');

  it('inscrit la part des associés avec la créance du locataire', async () => {
    brouillon(month);
    await emettre();

    expect(store.rentalInstallment[0].status).toBe(statut);
    expect(debits().map(m => Number(m.debit))).toEqual([300_000]);
    expect(soldes()).toMatchObject(VENTILE);
    expect(store.partnershipDistribution).toHaveLength(2);
  });

  it('la campagne qui passe ensuite ne ventile pas une seconde fois', async () => {
    brouillon(month);
    await emettre();
    const run = await campagne(month);

    expect(run.summary?.excluded).toEqual([expect.objectContaining({ reason: 'INSTALLMENT_ALREADY_EXISTS' })]);
    expect(soldes()).toMatchObject(VENTILE);
    expect(mouvementsAssocies()).toHaveLength(2);
  });

  it('après la campagne, il ne ventile pas une seconde fois', async () => {
    brouillon(month);
    await campagne(month);
    expect(soldes()).toMatchObject(VENTILE);
    await emettre();

    expect(soldes()).toMatchObject(VENTILE);
    expect(mouvementsAssocies()).toHaveLength(2);
  });

  it('une ventilation impossible annule l’émission entière', async () => {
    brouillon(month);
    mockPrisma.partnershipDistribution.create.mockRejectedValueOnce(new Error('base injoignable'));
    await emettre().catch(() => undefined);

    expect(store.rentalInstallment[0].status).toBe('DRAFT');
    expect(debits()).toHaveLength(0);
    expect(store.rentalPaymentAllocation).toHaveLength(0);
    expect(soldes()).toMatchObject(RIEN);
  });
});

describe('renouvellement du bail', () => {
  it('les périodes déjà échues qu’il crée sont ventilées, les suivantes attendent leur émission', async () => {
    // Bail fini le 30 septembre, renouvelé en retard le 10 novembre.
    store.rentalLease[0].end_date = noon(2026, 9, 30);

    await renewLease(TENANT, 'bail-1', { newEndDate: '2026-12-31' });

    expect(store.rentalInstallment.map(i => [i.period_month, i.status])).toEqual([
      [10, 'OVERDUE'],
      [11, 'OVERDUE'],
      [12, 'DRAFT']
    ]);
    expect(soldes()).toEqual({ locataire: 600_000, awa: 360_000, kofi: 240_000 });
  });
});

describe('ce qui ne doit pas être ventilé', () => {
  it('une échéance à venir reste en Brouillon, sans part', async () => {
    brouillon(12);
    await recalculateInstallmentStatuses(TENANT, 'bail-1');
    expect(soldes()).toEqual({ locataire: 0, ...RIEN });
  });

  it('une échéance déjà émise sans ventilation n’est pas corrigée par un règlement ultérieur', async () => {
    brouillon(11, { status: 'OVERDUE' });
    await payer(300_000, 11);
    expect(store.rentalInstallment[0].status).toBe('PAID');
    expect(soldes()).toMatchObject(RIEN);
  });

  it('un bien sans association n’ajoute aucune lecture de ventilation', async () => {
    store.property[0].partnershipId = null;
    brouillon();
    jest.clearAllMocks();
    await markOverdueInstallments();
    expect(soldes()).toEqual({ locataire: 300_000, ...RIEN });
    expect(mockPrisma.partnershipDistribution.findMany).not.toHaveBeenCalled();
    expect(mockPrisma.partnershipShare.findMany).not.toHaveBeenCalled();
  });

  it('une échéance sans montant n’écrit aucune part', async () => {
    brouillon(11, { amount_rent: 0 });
    await markOverdueInstallments();
    expect(store.partnershipDistribution).toHaveLength(0);
  });
});

describe('cloisonnement entre agences', () => {
  it('le passage quotidien crédite chaque associé dans sa propre agence', async () => {
    const autre = await createPartnershipTx(tx, 'agence-B', { label: 'Indivision Plateau' });
    await addPartnershipShareTx(tx, 'agence-B', { partnershipId: autre.id, partnerName: 'Yao', sharePercent: 50 });
    creerBail('agence-B', '2', autre.id);
    brouillon();
    brouillon(11, { id: 'ech-B', tenant_id: 'agence-B', lease_id: 'bail-2' });

    await markOverdueInstallments();

    expect({ ...soldes(), yao: solde('Yao') }).toEqual({ locataire: 300_000, ...VENTILE, yao: 150_000 });
    expect(store.partnershipDistribution.map(d => d.tenantId)).toEqual([TENANT, TENANT, 'agence-B']);
  });

  it('un bien d’une autre agence n’est jamais ventilé', async () => {
    store.property[0].tenantId = 'agence-B';
    brouillon();
    await markOverdueInstallments();
    expect(soldes()).toEqual({ locataire: 300_000, ...RIEN });
  });
});
