/**
 * Ce que l'agence doit aux associés suit le sort du loyer.
 *
 * La campagne de facturation ventile chaque loyer entre les associés du bien
 * (`PartnershipDistribution` + mouvement au compte de l'associé). Quand
 * l'échéance est annulée (résiliation), recalculée (révision, prorata) ou
 * supprimée, la quote-part doit être contre-passée ou ajustée dans la même
 * transaction : sinon l'agence garde une dette pour un loyer qui n'est plus dû.
 *
 * Ni le grand livre (`ledger.ts`), ni la ventilation, ni `annulerPieceTx` ne
 * sont simulés : seuls Prisma (magasin en mémoire) et les effets de bord sans
 * rapport (audit, registre des lots, statut du bien) le sont.
 */

type Row = Record<string, any>;

const store: Record<string, Row[]> = {};
let seq = 0;

/** Filtre Prisma minimal : égalité, `in`, `not`, comparaisons, `startsWith`, OR/AND. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) return true;
    if (key === 'OR') return (expected as Row[]).some(w => matches(row, w));
    if (key === 'AND') return ([] as Row[]).concat(expected).every(w => matches(row, w));
    // Relation : seule celle de la part vers son association sert ici.
    if (key === 'partnership') return store.partnership.some(p => p.id === row.partnershipId && matches(p, expected));
    if (key === 'payments') return store.allocation.some(a => a.installment_id === row.id);
    const actual = row[key];
    if (expected === null || typeof expected !== 'object' || expected instanceof Date) return actual === expected;
    return Object.entries(expected as Row).every(([op, value]) => {
      if (op === 'in') return value.includes(actual);
      if (op === 'notIn') return !value.includes(actual);
      if (op === 'not') return value === null ? actual !== null && actual !== undefined : actual !== value;
      if (op === 'gt') return Number(actual) > Number(value);
      if (op === 'gte') return Number(actual) >= Number(value);
      if (op === 'lte') return Number(actual) <= Number(value);
      if (op === 'startsWith') return String(actual).startsWith(value);
      // Clé composée (`sourceType_sourceId_type`…) : vérifiée à plat par l'appelant.
      throw new Error(`Opérateur non simulé : ${key}.${op}`);
    });
  });
}

/** `where` d'un `findUnique` : une clé composée est un objet de colonnes. */
function flatten(where: Row): Row {
  return Object.entries(where).reduce<Row>(
    (flat, [key, value]) =>
      key.includes('_') && value && typeof value === 'object' ? { ...flat, ...value } : { ...flat, [key]: value },
    {}
  );
}

function sorted(rows: Row[], orderBy: any): Row[] {
  const [field, direction] = Object.entries([].concat(orderBy ?? [])[0] ?? {})[0] ?? [];
  if (!field) return rows;
  const sign = direction === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => sign * (Number(a[field]) - Number(b[field])));
}

function model(name: string) {
  store[name] = [];
  const all = (where?: Row) => store[name].filter(row => matches(row, where));
  return {
    findMany: jest.fn(async ({ where, orderBy }: Row = {}) => sorted(all(where), orderBy).map(row => ({ ...row }))),
    findFirst: jest.fn(async ({ where }: Row = {}) => (all(where)[0] ? { ...all(where)[0] } : null)),
    findUnique: jest.fn(async ({ where }: Row) => (all(flatten(where))[0] ? { ...all(flatten(where))[0] } : null)),
    count: jest.fn(async ({ where }: Row = {}) => all(where).length),
    create: jest.fn(async ({ data }: Row) => {
      seq += 1;
      const row = { id: `${name}-${seq}`, createdAt: new Date(1_700_000_000_000 + seq), ...data };
      store[name].push(row);
      return { ...row };
    }),
    update: jest.fn(async ({ where, data }: Row) => {
      const row = all(where)[0];
      if (!row) throw new Error(`${name} introuvable`);
      Object.entries(data).forEach(([k, v]) => v !== undefined && (row[k] = v));
      return { ...row };
    }),
    updateMany: jest.fn(async ({ where, data }: Row) => {
      const rows = all(where);
      rows.forEach(row => Object.assign(row, data));
      return { count: rows.length };
    }),
    deleteMany: jest.fn(async ({ where }: Row) => {
      const removed = all(where);
      store[name] = store[name].filter(row => !removed.includes(row));
      cascade(name, removed);
      return { count: removed.length };
    }),
    delete: jest.fn(async ({ where }: Row) => {
      const [removed] = all(where);
      store[name] = store[name].filter(row => row !== removed);
      cascade(name, [removed]);
      return removed;
    }),
    aggregate: jest.fn(async ({ where }: Row) => {
      const rows = all(where);
      return { _sum: { credit: rows.length ? rows.reduce((sum, r) => sum + Number(r.credit ?? 0), 0) : null } };
    })
  };
}

/** Les suppressions en cascade du schéma : bail -> échéances -> ventilations. */
function cascade(name: string, removed: Row[]) {
  const ids = removed.map(r => r.id);
  if (name === 'rentalLease') {
    const installments = store.rentalInstallment.filter(i => ids.includes(i.lease_id));
    store.rentalInstallment = store.rentalInstallment.filter(i => !installments.includes(i));
    cascade('rentalInstallment', installments);
  }
  if (name === 'rentalInstallment') {
    store.partnershipDistribution = store.partnershipDistribution.filter(d => !ids.includes(d.rentalInstallmentId));
  }
}

const MODELS = [
  'rentalLease',
  'leaseEvent',
  'rentalInstallment',
  'rentalInstallmentItem',
  'rentalPayment',
  'rentalDepositMovement',
  'allocation',
  'property',
  'partnership',
  'partnershipShare',
  'partnershipDistribution',
  'thirdPartyAccount',
  'thirdPartyMovement',
  'user'
];
const mockPrisma: Row = Object.fromEntries(MODELS.map(name => [name, model(name)]));

// Une transaction en échec ne laisse rien : l'annulation et la contre-passation sont indivisibles.
mockPrisma.$transaction = jest.fn(async (callback: (tx: Row) => Promise<any>) => {
  const snapshot = Object.fromEntries(MODELS.map(name => [name, store[name].map(row => ({ ...row }))]));
  try {
    return await callback(mockPrisma);
  } catch (error) {
    Object.assign(store, snapshot);
    throw error;
  }
});

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_target, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: jest.fn(), recordAuditEvent: jest.fn() }));
jest.mock('../../src/services/lot-registry-service', () => ({ syncLotActivationsTx: jest.fn() }));
jest.mock('../../src/services/property-status-service', () => ({ updatePropertyStatus: jest.fn() }));
jest.mock('../../src/lib/lease-lifecycle/period-overlap', () => ({ assertNoLeaseOverlapTx: jest.fn() }));

import { appendThirdPartyMovementTx } from '../../src/lib/finance/ledger';
import {
  addPartnershipShareTx,
  createPartnershipTx,
  adjustPartnerDistributionsTx,
  distributeInstallmentToPartnersTx,
  getPartnerStatement,
  removePartnershipShareTx,
  reversePartnerDistributionsTx
} from '../../src/lib/finance/partnerships';
import {
  renewLease,
  repriceUnstartedInstallmentsTx,
  reviseRent,
  terminateLease
} from '../../src/lib/lease-lifecycle/service';
import { deleteAllInstallments } from '../../src/services/rental-installment-service';
import { deleteLease } from '../../src/services/rental-lease-service';

const TENANT = 'agence-A';
const LEASE = 'bail-1';
const PROPERTY = 'bien-1';
const NOW = Date.UTC(2026, 10, 3, 12);
const tx = mockPrisma as any;
const noon = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day, 12));

/** Échéance émise par la campagne : créance du locataire ET parts des associés. */
async function factureEcheance(year: number, month: number, rent = 300_000, over: Row = {}) {
  const installment = {
    id: `ech-${year}-${month}`,
    tenant_id: TENANT,
    lease_id: LEASE,
    period_year: year,
    period_month: month,
    due_date: noon(year, month, 5),
    status: 'DUE',
    amount_rent: rent,
    amount_service: 0,
    amount_other_fees: 0,
    penalty_amount: 0,
    amount_paid: 0,
    penalties: [],
    lease: { property: { title: 'Villa Cocody' } },
    ...over
  };
  store.rentalInstallment.push(installment);
  await appendThirdPartyMovementTx(tx, {
    accountId: 'cpt-locataire',
    tenantId: TENANT,
    type: 'INSTALLMENT' as any,
    billed: rent,
    label: 'Loyer',
    sourceType: 'RENTAL_INSTALLMENT',
    sourceId: installment.id,
    leaseId: LEASE,
    movementDate: installment.due_date
  });
  await distributeInstallmentToPartnersTx(tx, TENANT, {
    rentalInstallmentId: installment.id,
    propertyId: PROPERTY,
    amount: rent,
    periodYear: year,
    periodMonth: month
  });
  return installment;
}

const solde = (label: string) => Number(store.thirdPartyAccount.find(a => a.label === label)!.balance);
const soldes = () => ({ locataire: solde('Locataire'), awa: solde('Awa'), kofi: solde('Kofi') });
const mouvementsAssocies = () => store.thirdPartyMovement.filter(m => m.sourceType === 'PARTNERSHIP_DISTRIBUTION');
const part = (name: string) => store.partnershipShare.find(s => s.partnerName === name)!;
const resilier = (effectiveDate: string) =>
  terminateLease(TENANT, LEASE, { noticeDate: '2026-11-03', effectiveDate, initiatedBy: 'TENANT' });

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  MODELS.forEach(name => (store[name] = []));
  seq = 0;

  store.rentalLease.push({
    id: LEASE,
    tenant_id: TENANT,
    property_id: PROPERTY,
    primary_renter_client_id: 'client-1',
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
    id: 'cpt-locataire',
    tenantId: TENANT,
    kind: 'TENANT',
    tenantClientId: 'client-1',
    label: 'Locataire',
    balance: 0
  });
  const association = await createPartnershipTx(tx, TENANT, { label: 'Indivision Cocody' });
  await addPartnershipShareTx(tx, TENANT, { partnershipId: association.id, partnerName: 'Awa', sharePercent: 60 });
  await addPartnershipShareTx(tx, TENANT, { partnershipId: association.id, partnerName: 'Kofi', sharePercent: 40 });
  store.property.push({ id: PROPERTY, tenantId: TENANT, title: 'Villa Cocody', partnershipId: association.id });
});

afterEach(() => jest.restoreAllMocks());

describe('résiliation du bail', () => {
  it('contre-passe la part des associés sur les échéances annulées, et elles seules', async () => {
    await factureEcheance(2026, 11);
    await factureEcheance(2026, 12);
    await factureEcheance(2027, 1);
    expect(soldes()).toEqual({ locataire: 900_000, awa: 540_000, kofi: 360_000 });

    await resilier('2026-11-30');

    expect(store.rentalInstallment.map(i => i.status)).toEqual(['DUE', 'CANCELED', 'CANCELED']);
    expect(soldes()).toEqual({ locataire: 300_000, awa: 180_000, kofi: 120_000 });
    // Par contre-écriture : les six mouvements d'origine restent, quatre s'y ajoutent.
    const mouvements = mouvementsAssocies();
    expect(mouvements.filter(m => m.type === 'INSTALLMENT')).toHaveLength(6);
    expect(mouvements.filter(m => m.type === 'VOID').map(m => Number(m.credit))).toEqual([
      180_000, 120_000, 180_000, 120_000
    ]);
  });

  it('ramène la part des associés au prorata du mois de fin', async () => {
    await factureEcheance(2026, 11);

    await resilier('2026-11-15');

    expect(soldes()).toEqual({ locataire: 150_000, awa: 90_000, kofi: 60_000 });
  });

  it('ne touche pas la part d’une échéance déjà réglée après la fin', async () => {
    await factureEcheance(2026, 12, 300_000, { status: 'PAID', amount_paid: 300_000 });

    await resilier('2026-11-30');

    expect(soldes()).toMatchObject({ awa: 180_000, kofi: 120_000 });
  });

  it('part déjà versée : le compte passe en trop-perçu, et la contre-écriture n’est pas un reversement', async () => {
    await factureEcheance(2026, 12);
    await appendThirdPartyMovementTx(tx, {
      accountId: part('Awa').partnerAccountId,
      tenantId: TENANT,
      type: 'PAYMENT' as any,
      settled: 180_000,
      label: 'Reversement',
      sourceType: 'SUPPLIER_PAYMENT',
      sourceId: 'versement-1'
    });

    await resilier('2026-11-30');

    expect(soldes()).toMatchObject({ awa: -180_000, kofi: 0 });
    const awa = await getPartnerStatement(TENANT, part('Awa').id);
    expect(awa).toMatchObject({ totalShare: 0, totalPaidOut: 180_000, accountBalance: -180_000 });
    const kofi = await getPartnerStatement(TENANT, part('Kofi').id);
    expect(kofi).toMatchObject({ totalShare: 0, totalPaidOut: 0, accountBalance: 0 });
    expect(kofi.lines).toEqual([expect.objectContaining({ periodMonth: 12, rentBilled: 0, partnerShare: 0 })]);
  });

  it('échoue en bloc : une contre-passation impossible n’annule ni l’échéance ni la créance', async () => {
    await factureEcheance(2026, 12);
    const compteKofi = part('Kofi').partnerAccountId;
    store.thirdPartyAccount = store.thirdPartyAccount.filter(a => a.id !== compteKofi);

    await expect(resilier('2026-11-30')).rejects.toThrow(/associé/);

    expect(store.rentalInstallment[0].status).toBe('DUE');
    expect(solde('Locataire')).toBe(300_000);
    expect(solde('Awa')).toBe(180_000);
  });
});

describe('échéance recalculée', () => {
  it('révision du loyer : l’écart suit les quotes-parts, à la hausse puis à la baisse', async () => {
    await factureEcheance(2026, 12);
    await factureEcheance(2027, 1);

    await reviseRent(TENANT, LEASE, { effectiveMonth: '2026-12', newRent: 350_000 });
    expect(soldes()).toEqual({ locataire: 700_000, awa: 420_000, kofi: 280_000 });

    await reviseRent(TENANT, LEASE, { effectiveMonth: '2027-01', newRent: 250_000 });
    expect(soldes()).toEqual({ locataire: 600_000, awa: 360_000, kofi: 240_000 });
    const awa = await getPartnerStatement(TENANT, part('Awa').id);
    expect(awa).toMatchObject({ totalShare: 360_000, totalPaidOut: 0, accountBalance: 360_000 });
  });

  it('révision puis résiliation : l’annulation reprend l’ajustement avec la part d’origine', async () => {
    await factureEcheance(2026, 12);
    await reviseRent(TENANT, LEASE, { effectiveMonth: '2026-12', newRent: 350_000 });

    await resilier('2026-11-30');

    expect(soldes()).toEqual({ locataire: 0, awa: 0, kofi: 0 });
  });

  it('garde le même arrondi qu’une ventilation neuve', async () => {
    await factureEcheance(2026, 12, 300_000);
    await reviseRent(TENANT, LEASE, { effectiveMonth: '2026-12', newRent: 333_331 });

    // 333 331 à 60 / 40 : 199 998,6 et 133 332,4 -> 199 999 et 133 332.
    expect(soldes()).toEqual({ locataire: 333_331, awa: 199_999, kofi: 133_332 });
  });

  it('renouvellement : le mois de l’ancienne fin complété complète aussi les parts', async () => {
    store.rentalLease[0].end_date = noon(2026, 12, 15);
    await factureEcheance(2026, 12, 145_161);

    await renewLease(TENANT, LEASE, { newEndDate: '2026-12-31' });

    expect(soldes()).toEqual({ locataire: 300_000, awa: 180_000, kofi: 120_000 });
  });
});

describe('échéance recalculée par la fiche du bail', () => {
  it('la part des associés suit le nouveau loyer', async () => {
    await factureEcheance(2026, 12);
    await repriceUnstartedInstallmentsTx(tx, {
      tenantId: TENANT,
      leaseId: LEASE,
      rent: 350_000,
      charges: 0,
      now: new Date(NOW)
    });
    expect(soldes()).toEqual({ locataire: 350_000, awa: 210_000, kofi: 140_000 });
  });
});

describe('échéances supprimées', () => {
  it('contre-passe les parts, puis une refacturation de la même période repart de zéro', async () => {
    await factureEcheance(2026, 11);
    await factureEcheance(2026, 12);

    await deleteAllInstallments(TENANT, LEASE, 'gestionnaire');

    expect(store.rentalInstallment).toHaveLength(0);
    expect(store.partnershipDistribution).toHaveLength(0);
    expect(soldes()).toEqual({ locataire: 0, awa: 0, kofi: 0 });
    expect(mouvementsAssocies()).toHaveLength(8);

    await factureEcheance(2026, 11, 300_000, { id: 'ech-2026-11-bis' });
    expect(soldes()).toEqual({ locataire: 300_000, awa: 180_000, kofi: 120_000 });
  });

  it('suppression du bail : les parts de ses échéances sont contre-passées avant la cascade', async () => {
    await factureEcheance(2026, 11);

    await deleteLease(TENANT, LEASE, 'gestionnaire');

    expect(store.partnershipDistribution).toHaveLength(0);
    expect(soldes()).toEqual({ locataire: 0, awa: 0, kofi: 0 });
  });
});

describe('rejeu et cloisonnement', () => {
  const annuler = (tenantId = TENANT) =>
    reversePartnerDistributionsTx(tx, tenantId, { rentalInstallmentIds: ['ech-2026-12'], reason: 'essai' });
  const ajuster = (over: Row = {}) =>
    adjustPartnerDistributionsTx(tx, TENANT, {
      rentalInstallmentId: 'ech-2026-12',
      amountBefore: 300_000,
      amountAfter: 350_000,
      reason: 'rev-1',
      label: 'Révision du loyer',
      ...over
    });

  it('annuler deux fois ne contre-passe qu’une fois', async () => {
    await factureEcheance(2026, 12);
    await annuler();
    await annuler();
    expect(soldes()).toMatchObject({ awa: 0, kofi: 0 });
    expect(mouvementsAssocies()).toHaveLength(4);
  });

  it('rejouer le même recalcul n’ajuste qu’une fois', async () => {
    await factureEcheance(2026, 12);
    await ajuster();
    await ajuster();
    expect(soldes()).toMatchObject({ awa: 210_000, kofi: 140_000 });
    expect(store.partnershipDistribution.map(d => d.amount)).toEqual([210_000, 140_000]);
  });

  it('ne ventile pas des frais ajoutés après la facturation', async () => {
    await factureEcheance(2026, 12);
    // 5 000 de frais de rejet, jamais ventilés, présents avant et après la révision.
    await ajuster({ amountBefore: 305_000, amountAfter: 355_000 });
    expect(soldes()).toMatchObject({ awa: 210_000, kofi: 140_000 });
  });

  it('un associé entré depuis la facturation ne reçoit rien', async () => {
    store.partnershipShare.find(s => s.partnerName === 'Kofi')!.sharePercent = 20;
    await factureEcheance(2026, 12);
    const associationId = store.partnership[0].id;
    await addPartnershipShareTx(tx, TENANT, { partnershipId: associationId, partnerName: 'Yao', sharePercent: 20 });
    await ajuster();
    expect(solde('Yao')).toBe(0);
    expect(soldes()).toMatchObject({ awa: 210_000, kofi: 70_000 });
  });

  it('trois associés à 33,33 % : le reliquat reste au premier, le reste à l’entreprise', async () => {
    store.partnershipShare.forEach(s => (s.sharePercent = 33.33));
    const associationId = store.partnership[0].id;
    await addPartnershipShareTx(tx, TENANT, { partnershipId: associationId, partnerName: 'Yao', sharePercent: 33.33 });
    await factureEcheance(2026, 12, 100_000);
    await ajuster({ amountBefore: 100_000, amountAfter: 100_001 });
    // 99,99 % de 100 001 = 99 991 ; 33 330 chacun, le franc de reliquat au premier.
    expect(soldes()).toMatchObject({ awa: 33_331, kofi: 33_330 });
    expect(solde('Yao')).toBe(33_330);
  });

  it('un associé au solde non nul ne se retire pas, même sans ventilation restante', async () => {
    await factureEcheance(2026, 12);
    await appendThirdPartyMovementTx(tx, {
      accountId: part('Awa').partnerAccountId,
      tenantId: TENANT,
      type: 'PAYMENT' as any,
      settled: 180_000,
      label: 'Reversement',
      sourceType: 'SUPPLIER_PAYMENT',
      sourceId: 'versement-1'
    });
    await deleteAllInstallments(TENANT, LEASE, 'gestionnaire');

    await expect(removePartnershipShareTx(tx, TENANT, part('Awa').id)).rejects.toThrow(/soldé/);
    await expect(removePartnershipShareTx(tx, TENANT, part('Kofi').id)).resolves.toBeDefined();
  });

  it('une échéance jamais ventilée n’écrit rien', async () => {
    await annuler();
    await ajuster();
    expect(mouvementsAssocies()).toHaveLength(0);
  });

  it('ne touche jamais la ventilation d’une autre agence', async () => {
    await factureEcheance(2026, 12);
    await annuler('agence-B');
    await adjustPartnerDistributionsTx(tx, 'agence-B', {
      rentalInstallmentId: 'ech-2026-12',
      amountBefore: 300_000,
      amountAfter: 350_000,
      reason: 'rev-1',
      label: 'Révision du loyer'
    });
    expect(soldes()).toMatchObject({ awa: 180_000, kofi: 120_000 });
    expect(mouvementsAssocies()).toHaveLength(2);
  });
});
