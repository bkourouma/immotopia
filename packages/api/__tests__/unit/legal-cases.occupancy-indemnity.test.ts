/**
 * Indemnité d'occupation (spec 053, H9, H17 ; data-model.md §4.3 ; contracts.md §4 et §9).
 *
 * Prisma simulé par un magasin en mémoire (aucune base) : activation, arrêt et
 * passe quotidienne, avec la contrainte (bail, année, mois) des échéances.
 */
import { Prisma } from '@prisma/client';

type Row = Record<string, any>;

const db = {
  leases: [] as Row[],
  installments: [] as Row[],
  items: [] as Row[],
  movements: [] as Row[],
  revisions: [] as Row[],
  seq: 0
};

const sameLease = (l: Row, where: Row) =>
  (where.id === undefined || l.id === where.id) && (where.tenant_id === undefined || l.tenant_id === where.tenant_id);

const mockPrisma: Row = {
  rentalLease: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const lease = db.leases.find(l => sameLease(l, where));
      return lease ? { ...lease } : null;
    }),
    findMany: jest.fn(async ({ where }: Row) =>
      db.leases
        .filter(
          l =>
            l.tenant_id === where.tenant_id &&
            l.status === where.status &&
            !l.closed_at &&
            l.occupancy_indemnity_enabled_at &&
            !l.occupancy_indemnity_stopped_at
        )
        .map(l => ({ id: l.id }))
    ),
    updateMany: jest.fn(async ({ where, data }: Row) => {
      const lease = db.leases.find(l => sameLease(l, where));
      if (!lease) return { count: 0 };
      if (
        where.OR &&
        !(lease.occupancy_indemnity_enabled_at === null || lease.occupancy_indemnity_stopped_at !== null)
      ) {
        return { count: 0 };
      }
      if (where.occupancy_indemnity_stopped_at === null && lease.occupancy_indemnity_stopped_at) return { count: 0 };
      Object.assign(lease, data);
      return { count: 1 };
    })
  },
  leaseEvent: { findMany: jest.fn(async () => db.revisions) },
  rentalInstallment: {
    findFirst: jest.fn(async ({ where }: Row) => {
      const inst = db.installments.find(
        i =>
          i.tenant_id === where.tenant_id &&
          i.lease_id === where.lease_id &&
          i.period_year === where.period_year &&
          i.period_month === where.period_month
      );
      return inst ? { ...inst } : null;
    }),
    create: jest.fn(async ({ data }: Row) => {
      const clash = db.installments.some(
        i => i.lease_id === data.lease_id && i.period_year === data.period_year && i.period_month === data.period_month
      );
      if (clash) throw new Error('P2002 unique (lease_id, period_year, period_month)');
      const row = { id: `inst-${++db.seq}`, paid_at: null, ...data };
      db.installments.push(row);
      return { id: row.id };
    }),
    update: jest.fn(async ({ where, data }: Row) => {
      const row = db.installments.find(i => i.id === where.id && i.tenant_id === where.tenant_id);
      if (!row) throw new Error('installment not found');
      Object.assign(row, data);
      return { ...row };
    })
  },
  rentalInstallmentItem: {
    findMany: jest.fn(async ({ where }: Row) =>
      db.items.filter(
        it =>
          it.tenant_id === where.tenant_id &&
          it.installment_id === where.installment_id &&
          (where.charge_type === undefined || it.charge_type === where.charge_type)
      )
    ),
    create: jest.fn(async ({ data }: Row) => {
      const row = { id: `item-${++db.seq}`, ...data };
      db.items.push(row);
      return row;
    }),
    deleteMany: jest.fn(async ({ where }: Row) => {
      const before = db.items.length;
      db.items = db.items.filter(
        it => !(it.tenant_id === where.tenant_id && it.installment_id === where.installment_id)
      );
      return { count: before - db.items.length };
    })
  },
  thirdPartyMovement: {
    findFirst: jest.fn(
      async ({ where }: Row) =>
        db.movements.find(
          m => m.tenantId === where.tenantId && m.sourceId === where.sourceId && m.type === where.type
        ) ?? null
    ),
    count: jest.fn(async () => 0)
  },
  $transaction: jest.fn(async (cb: (tx: Row) => Promise<unknown>) => cb(mockPrisma))
};

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, prop) => (mockPrisma as any)[prop] })
}));

const mockRecalc = jest.fn(async (..._args: unknown[]) => 0);
const mockSolde = jest.fn(async (..._args: unknown[]) => 0);
jest.mock('../../src/services/rental-installment-service', () => ({
  recalculateInstallmentStatuses: (...args: unknown[]) => mockRecalc(...args),
  compteLocataireDuBailTx: jest.fn(async () => ({ accountId: 'acc-1', tenantClientId: 'client-1' })),
  soldePieceTx: (...args: unknown[]) => mockSolde(...args)
}));

const mockRecordAudit = jest.fn(async (..._args: unknown[]) => undefined);
jest.mock('../../src/services/audit-service', () => ({
  recordAuditEvent: (...args: unknown[]) => mockRecordAudit(...args),
  logAuditEvent: jest.fn()
}));

const mockAppend = jest.fn(async (..._args: unknown[]) => ({ id: 'mvt' }));
jest.mock('../../src/lib/finance/ledger', () => ({
  appendThirdPartyMovementTx: (...args: unknown[]) => mockAppend(...args)
}));

const markers = new Set<string>();
jest.mock('../../src/lib/notification-markers', () => ({
  MARKER_KIND: { leaseIndemnityEndMonthUnbilled: 'LEASE_INDEMNITY_END_MONTH_UNBILLED' },
  alreadyMarkedEntityIds: jest.fn(
    async (tenantId: string, kind: string, entityType: string, ids: string[]) =>
      new Set(ids.filter(id => markers.has(`${tenantId}|${kind}|${entityType}|${id}`)))
  ),
  markNotified: jest.fn(async (tenantId: string, kind: string, entityType: string, entityId: string) => {
    markers.add(`${tenantId}|${kind}|${entityType}|${entityId}`);
  })
}));

const mockLogger = { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() };
jest.mock('../../src/utils/logger', () => ({ logger: mockLogger }));

import {
  enableOccupancyIndemnity,
  generateDueOccupancyIndemnities,
  planOccupancyIndemnitySegments,
  stopOccupancyIndemnity
} from '../../src/lib/lease-endings/legal/occupancy-indemnity';

const T = 'tenant-a';
const LEASE_ID = 'lease-1';
const ACTOR = { userId: 'user-1' };
const NOW = new Date(Date.UTC(2026, 11, 14, 12)); // 14/12/2026
const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);

function seedLease(over: Row = {}): Row {
  const lease = {
    id: LEASE_ID,
    tenant_id: T,
    status: 'ENDED',
    start_date: utc('2026-01-01'),
    end_date: utc('2026-10-15'),
    billing_frequency: 'MONTHLY',
    due_day_of_month: 5,
    currency: 'FCFA',
    rent_amount: new Prisma.Decimal(100000),
    service_charge_amount: new Prisma.Decimal(10000),
    keys_returned_at: null,
    closed_at: null,
    occupancy_indemnity_enabled_at: null,
    occupancy_indemnity_amount: null,
    occupancy_indemnity_enabled_by: null,
    occupancy_indemnity_stopped_at: null,
    ...over
  };
  db.leases.push(lease);
  return lease;
}

function seedInstallment(over: Row): Row {
  const row = {
    id: `seed-${++db.seq}`,
    tenant_id: T,
    lease_id: LEASE_ID,
    kind: 'RENT',
    status: 'DRAFT',
    due_date: new Date(over.period_year, over.period_month - 1, 5),
    currency: 'FCFA',
    amount_rent: new Prisma.Decimal(100000),
    amount_service: new Prisma.Decimal(10000),
    amount_other_fees: new Prisma.Decimal(0),
    penalty_amount: new Prisma.Decimal(0),
    amount_paid: new Prisma.Decimal(0),
    paid_at: null,
    ...over
  };
  db.installments.push(row);
  return row;
}

const findInst = (year: number, month: number) =>
  db.installments.find(i => i.lease_id === LEASE_ID && i.period_year === year && i.period_month === month);
/** Échéance attendue : échoue clairement si elle manque. */
const inst = (year: number, month: number): Row => {
  const row = findInst(year, month);
  if (!row) throw new Error(`Échéance ${month}/${year} absente`);
  return row;
};
const itemsOf = (id: string) => db.items.filter(it => it.installment_id === id);

beforeEach(() => {
  db.leases = [];
  db.installments = [];
  db.items = [];
  db.movements = [];
  db.revisions = [];
  db.seq = 0;
  markers.clear();
  jest.clearAllMocks();
  jest.useFakeTimers({
    now: NOW,
    doNotFake: ['nextTick', 'setImmediate', 'setTimeout', 'setInterval', 'queueMicrotask']
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('planOccupancyIndemnitySegments (règle du mois entamé)', () => {
  it('découpe par mois civil, jusqu’au mois en cours inclus', () => {
    expect(planOccupancyIndemnitySegments({ from: '2026-10-16', today: '2026-12-14', limit: null })).toEqual([
      { year: 2026, month: 10, from: '2026-10-16', to: '2026-10-31' },
      { year: 2026, month: 11, from: '2026-11-01', to: '2026-11-30' },
      { year: 2026, month: 12, from: '2026-12-01', to: '2026-12-31' }
    ]);
  });

  it('s’arrête la veille de la limite (remise des clés ou arrêt), jour exclu', () => {
    expect(planOccupancyIndemnitySegments({ from: '2026-11-01', today: '2027-03-01', limit: '2027-01-20' })).toEqual([
      { year: 2026, month: 11, from: '2026-11-01', to: '2026-11-30' },
      { year: 2026, month: 12, from: '2026-12-01', to: '2026-12-31' },
      { year: 2027, month: 1, from: '2027-01-01', to: '2027-01-19' }
    ]);
    expect(
      planOccupancyIndemnitySegments({ from: '2026-11-01', today: '2027-03-01', limit: '2027-01-01' })
    ).toHaveLength(2);
  });

  it('ne génère pas un mois qui n’a pas commencé', () => {
    expect(planOccupancyIndemnitySegments({ from: '2026-12-15', today: '2026-12-14', limit: null })).toEqual([]);
  });
});

describe('enableOccupancyIndemnity — refus', () => {
  it('409 si le bail n’est pas terminé', async () => {
    seedLease({ status: 'ACTIVE' });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.rentalLease.updateMany).not.toHaveBeenCalled();
    expect(db.installments).toHaveLength(0);
  });

  it('409 si les clés sont rendues', async () => {
    seedLease({ keys_returned_at: new Date('2026-11-20T10:00:00Z') });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR)).rejects.toMatchObject({ statusCode: 409 });
    expect(mockPrisma.rentalLease.updateMany).not.toHaveBeenCalled();
  });

  it('404 pour le bail d’une autre agence, comme pour un bail inexistant', async () => {
    seedLease({ tenant_id: 'tenant-b' });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR)).rejects.toMatchObject({ statusCode: 404 });
    await expect(enableOccupancyIndemnity(T, 'absent', {}, ACTOR)).rejects.toMatchObject({ statusCode: 404 });
    expect(db.installments).toHaveLength(0);
  });

  it('409 sur un bail clos (assertLeaseWritable en tête)', async () => {
    seedLease({ closed_at: new Date('2026-12-01T00:00:00Z') });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR)).rejects.toMatchObject({
      statusCode: 409,
      code: 'LEASE_CLOSED'
    });
  });

  it('409 si déjà active', async () => {
    seedLease({ occupancy_indemnity_enabled_at: new Date('2026-11-01T08:00:00Z') });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('400 si `from` précède le lendemain de la fin, est invalide ou postérieur à aujourd’hui', async () => {
    seedLease();
    await expect(enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-10-15' }, ACTOR)).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-11-31' }, ACTOR)).rejects.toMatchObject({
      statusCode: 400
    });
    await expect(enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-12-20' }, ACTOR)).rejects.toMatchObject({
      statusCode: 400
    });
    expect(db.installments).toHaveLength(0);
  });
});

describe('enableOccupancyIndemnity — génération à l’activation', () => {
  function seedTerminatedLease() {
    seedLease();
    // Mois de fin, ramené au prorata par la résiliation (15/31) : reste un loyer.
    const october = seedInstallment({
      period_year: 2026,
      period_month: 10,
      status: 'OVERDUE',
      amount_rent: new Prisma.Decimal(48387),
      amount_service: new Prisma.Decimal(4839)
    });
    // Mois suivant annulé par la résiliation, sans paiement.
    const november = seedInstallment({ period_year: 2026, period_month: 11, status: 'CANCELED' });
    db.items.push({
      id: 'old-item',
      tenant_id: T,
      installment_id: november.id,
      charge_type: 'RENT',
      label: 'Loyer',
      amount: new Prisma.Decimal(100000),
      metadata: null
    });
    return { october, november };
  }

  it('ajoute le reste du mois de fin en ligne, réactive le mois annulé, crée le mois sans échéance', async () => {
    const { october, november } = seedTerminatedLease();

    const view = await enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR);

    // Mois de fin : ligne supplémentaire au prorata (16/31 de 100 000 = 51 613), toujours RENT.
    const oct = inst(2026, 10);
    expect(oct.kind).toBe('RENT');
    expect(Number(oct.amount_rent)).toBe(48387 + 51613);
    const octLines = itemsOf(october.id);
    expect(octLines).toHaveLength(1);
    expect(octLines[0]).toMatchObject({
      charge_type: 'RENT',
      label: "Indemnité d'occupation",
      metadata: { kind: 'OCCUPANCY_INDEMNITY', periodFrom: '2026-10-16', periodTo: '2026-10-31' }
    });
    expect(Number(octLines[0].amount)).toBe(51613);

    // Mois suivant annulé : réactivé, montants et lignes remplacés, ancien état au journal.
    const nov = inst(2026, 11);
    expect(nov).toMatchObject({ id: november.id, kind: 'OCCUPANCY_INDEMNITY', status: 'DRAFT' });
    expect(Number(nov.amount_rent)).toBe(100000);
    expect(Number(nov.amount_service)).toBe(0);
    expect(itemsOf(november.id)).toEqual([
      expect.objectContaining({
        charge_type: 'RENT',
        label: "Indemnité d'occupation",
        metadata: { kind: 'OCCUPANCY_INDEMNITY', periodFrom: '2026-11-01', periodTo: '2026-11-30' }
      })
    ]);
    const reactivationAudit = mockRecordAudit.mock.calls
      .map(call => call[1] as Row)
      .find(entry => entry.actionKey === 'LEASE_OCCUPANCY_INDEMNITY_REACTIVATED');
    expect(reactivationAudit).toMatchObject({
      tenantId: T,
      entityType: 'RENTAL_INSTALLMENT',
      entityId: november.id,
      payload: {
        before: {
          kind: 'RENT',
          status: 'CANCELED',
          amountRent: '100000.00',
          amountService: '10000.00',
          items: [expect.objectContaining({ label: 'Loyer', amount: '100000.00' })]
        }
      }
    });

    // Mois sans échéance : créé, une seule ligne RENT avec ses métadonnées.
    const dec = inst(2026, 12);
    expect(dec).toMatchObject({ kind: 'OCCUPANCY_INDEMNITY', status: 'DRAFT', currency: 'FCFA' });
    expect(Number(dec.amount_rent)).toBe(100000);
    expect(Number(dec.amount_service)).toBe(0);
    expect(dec.due_date.getMonth()).toBe(11);
    expect(dec.due_date.getDate()).toBe(5);
    expect(itemsOf(dec.id)).toEqual([
      expect.objectContaining({
        charge_type: 'RENT',
        label: "Indemnité d'occupation",
        metadata: { kind: 'OCCUPANCY_INDEMNITY', periodFrom: '2026-12-01', periodTo: '2026-12-31' }
      })
    ]);

    // Bail et réponse.
    const lease = db.leases[0];
    expect(lease.occupancy_indemnity_enabled_by).toBe('user-1');
    expect(Number(lease.occupancy_indemnity_amount)).toBe(100000);
    expect(view).toEqual({
      enabledAt: NOW.toISOString(),
      amount: '100000.00',
      stoppedAt: null,
      generatedInstallmentIds: [october.id, november.id, dec.id]
    });

    // Statuts recalculés après le commit, par le service existant.
    expect(mockRecalc).toHaveBeenCalledTimes(1);
    expect(mockRecalc).toHaveBeenCalledWith(T, LEASE_ID);
    // Jamais facturées : rien d'écrit ici au grand livre (le recalcul s'en charge).
    expect(mockAppend).not.toHaveBeenCalled();
  });

  it('prend le loyer effectif révisé et un montant ou un début choisis', async () => {
    seedLease();
    db.revisions = [
      {
        effectiveDate: utc('2026-06-01'),
        newRent: 120000,
        newCharges: null,
        previousRent: 100000,
        previousCharges: null
      }
    ];
    const byDefault = await enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-12-01' }, ACTOR);
    expect(byDefault.amount).toBe('120000.00');
    expect(db.installments.map(i => [i.period_year, i.period_month])).toEqual([[2026, 12]]);
    expect(Number(inst(2026, 12).amount_rent)).toBe(120000);

    db.leases = [];
    db.installments = [];
    seedLease();
    const chosen = await enableOccupancyIndemnity(T, LEASE_ID, { amount: '90000.50', from: '2026-12-10' }, ACTOR);
    expect(chosen.amount).toBe('90000.50');
    // Prorata du 10 au 31 décembre : 22/31 de 90 000,50 (FCFA : à l'unité).
    expect(Number(inst(2026, 12).amount_rent)).toBe(63871);
  });

  it('réactive une échéance déjà facturée puis contre-passée en l’inscrivant par ajustement', async () => {
    seedLease({ end_date: utc('2026-10-31') });
    const november = seedInstallment({ period_year: 2026, period_month: 11, status: 'CANCELED' });
    db.movements.push({ tenantId: T, sourceId: november.id, type: 'INSTALLMENT' });
    mockSolde.mockResolvedValueOnce(0);

    await enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-11-01' }, ACTOR);

    // Échéance du 05/11 déjà passée : émise en retard, et la créance inscrite ici.
    expect(inst(2026, 11)).toMatchObject({ kind: 'OCCUPANCY_INDEMNITY', status: 'OVERDUE' });
    expect(mockAppend).toHaveBeenCalledTimes(1);
    expect(mockAppend.mock.calls[0][1]).toMatchObject({
      type: 'ADJUSTMENT',
      billed: 100000,
      sourceType: 'LEASE_REVISION',
      sourceId: `${november.id}:OCCUPANCY_INDEMNITY`,
      leaseId: LEASE_ID
    });
  });

  it('saute un mois dont l’échéance de loyer n’est pas annulée, ou annulée après paiement', async () => {
    seedLease({ end_date: utc('2026-10-31') });
    const november = seedInstallment({ period_year: 2026, period_month: 11, status: 'DUE' });
    const december = seedInstallment({
      period_year: 2026,
      period_month: 12,
      status: 'CANCELED',
      amount_paid: new Prisma.Decimal(5000)
    });

    const view = await enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR);

    expect(view.generatedInstallmentIds).toEqual([]);
    expect(inst(2026, 11)).toMatchObject({ kind: 'RENT', status: 'DUE' });
    expect(inst(2026, 12)).toMatchObject({ kind: 'RENT', status: 'CANCELED' });
    expect(itemsOf(november.id)).toHaveLength(0);
    expect(itemsOf(december.id)).toHaveLength(0);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      "Indemnité d'occupation : mois sauté",
      expect.objectContaining({ periodMonth: 11, reason: 'RENT_INSTALLMENT_NOT_CANCELED' })
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      "Indemnité d'occupation : mois sauté",
      expect.objectContaining({ periodMonth: 12, reason: 'CANCELED_WITH_PAYMENT' })
    );
    expect(mockRecalc).not.toHaveBeenCalled();
  });

  it('ne touche pas une échéance du mois de fin déjà réglée', async () => {
    seedLease();
    const october = seedInstallment({
      period_year: 2026,
      period_month: 10,
      status: 'PAID',
      amount_paid: new Prisma.Decimal(53226)
    });
    await enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-10-16' }, ACTOR);
    expect(itemsOf(october.id)).toHaveLength(0);
    expect(Number(inst(2026, 10).amount_rent)).toBe(100000);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('mois de fin déjà réglée'),
      expect.objectContaining({ installmentId: october.id })
    );
  });

  it('signale le reste du mois de fin non facturé (unbilledPeriods) et ne le journalise qu’une fois', async () => {
    seedLease();
    seedInstallment({ period_year: 2026, period_month: 10, status: 'PAID', amount_paid: new Prisma.Decimal(53226) });
    const settledWarnings = () =>
      mockLogger.warn.mock.calls.filter(call => String(call[0]).includes('mois de fin déjà réglée'));

    const view = await enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR);

    // 16/31 de 100 000 (du 16 au 31 octobre), jamais ajouté à l'échéance.
    expect(view.unbilledPeriods).toEqual([{ periodFrom: '2026-10-16', periodTo: '2026-10-31', amount: '51613.00' }]);
    expect(settledWarnings()).toHaveLength(1);

    // Passes quotidiennes successives : même cas, aucun journal de plus.
    await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 11, 15)) });
    await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 11, 16)) });
    expect(settledWarnings()).toHaveLength(1);
    // La marque anti-doublon posée est bien celle déclarée dans MARKER_KIND.
    expect([...markers].some(key => key.split('|')[1] === 'LEASE_INDEMNITY_END_MONTH_UNBILLED')).toBe(true);
  });

  it('deux passes quotidiennes successives sur un mois de fin réglé : un seul journal', async () => {
    seedLease({
      occupancy_indemnity_enabled_at: new Date('2026-10-16T08:00:00Z'),
      occupancy_indemnity_amount: new Prisma.Decimal(100000)
    });
    seedInstallment({ period_year: 2026, period_month: 10, status: 'PAID', amount_paid: new Prisma.Decimal(53226) });
    const settledWarnings = () =>
      mockLogger.warn.mock.calls.filter(call => String(call[0]).includes('mois de fin déjà réglée'));

    await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 9, 17)) });
    await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 9, 18)) });
    expect(settledWarnings()).toHaveLength(1);
  });

  it('sans cas particulier, la réponse ne porte pas unbilledPeriods', async () => {
    seedLease();
    const view = await enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-12-01' }, ACTOR);
    expect(view).not.toHaveProperty('unbilledPeriods');
  });

  it('remet l’arrêt à zéro à la réactivation et ne recrée pas les mois déjà émis', async () => {
    seedLease({
      occupancy_indemnity_enabled_at: new Date('2026-10-20T08:00:00Z'),
      occupancy_indemnity_amount: new Prisma.Decimal(100000),
      occupancy_indemnity_stopped_at: utc('2026-11-10')
    });
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    seedInstallment({ period_year: 2026, period_month: 10, status: 'PAID', amount_paid: new Prisma.Decimal(48387) });

    const view = await enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR);

    expect(view.stoppedAt).toBeNull();
    expect(db.leases[0].occupancy_indemnity_stopped_at).toBeNull();
    // Novembre (déjà une indemnité) n'est pas dupliqué ; seul décembre est créé.
    expect(db.installments.filter(i => i.period_month === 11)).toHaveLength(1);
    expect(view.generatedInstallmentIds).toEqual([inst(2026, 12).id]);
    // Départ par défaut = jour de la réactivation (14/12) : décembre au prorata 18/31,
    // et la période d'arrêt (octobre réglé, novembre) n'est pas refacturée.
    expect(Number(inst(2026, 12).amount_rent)).toBe(58065);
    expect(itemsOf(inst(2026, 12).id)[0].metadata).toMatchObject({ periodFrom: '2026-12-14', periodTo: '2026-12-31' });
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  describe('départ à la réactivation', () => {
    const stoppedLease = () =>
      seedLease({
        occupancy_indemnity_enabled_at: new Date('2026-10-20T08:00:00Z'),
        occupancy_indemnity_amount: new Prisma.Decimal(100000),
        occupancy_indemnity_stopped_at: utc('2026-11-10')
      });

    it('un `from` antérieur fourni reste possible', async () => {
      stoppedLease();
      const view = await enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-12-01' }, ACTOR);
      expect(view.generatedInstallmentIds).toEqual([inst(2026, 12).id]);
      expect(Number(inst(2026, 12).amount_rent)).toBe(100000);
      expect(findInst(2026, 11)).toBeUndefined();
    });

    it('400 si `from` précède le lendemain de la fin du bail', async () => {
      stoppedLease();
      await expect(enableOccupancyIndemnity(T, LEASE_ID, { from: '2026-10-15' }, ACTOR)).rejects.toMatchObject({
        statusCode: 400
      });
      expect(db.installments).toHaveLength(0);
    });

    it('première activation : le départ par défaut reste le lendemain de la fin', async () => {
      seedLease();
      await enableOccupancyIndemnity(T, LEASE_ID, {}, ACTOR);
      expect(db.installments.map(i => [i.period_year, i.period_month])).toEqual([
        [2026, 10],
        [2026, 11],
        [2026, 12]
      ]);
      expect(itemsOf(inst(2026, 10).id)[0].metadata).toMatchObject({ periodFrom: '2026-10-16' });
    });
  });
});

describe('stopOccupancyIndemnity', () => {
  it('pose la date d’arrêt sans supprimer ni modifier aucune échéance', async () => {
    seedLease({
      occupancy_indemnity_enabled_at: new Date('2026-11-02T08:00:00Z'),
      occupancy_indemnity_amount: new Prisma.Decimal(100000)
    });
    seedInstallment({ period_year: 2026, period_month: 12, kind: 'OCCUPANCY_INDEMNITY' });

    const view = await stopOccupancyIndemnity(T, LEASE_ID, ACTOR);

    expect(view).toEqual({
      enabledAt: '2026-11-02T08:00:00.000Z',
      amount: '100000.00',
      stoppedAt: '2026-12-14',
      generatedInstallmentIds: []
    });
    expect(db.leases[0].occupancy_indemnity_stopped_at).toEqual(utc('2026-12-14'));
    expect(db.installments).toHaveLength(1);
    expect(mockPrisma.rentalInstallment.update).not.toHaveBeenCalled();
    expect(mockPrisma.rentalInstallmentItem.deleteMany).not.toHaveBeenCalled();
    expect(mockRecordAudit).toHaveBeenCalledWith(
      mockPrisma,
      expect.objectContaining({
        actionKey: 'LEASE_OCCUPANCY_INDEMNITY_STOPPED',
        payload: { stoppedAt: '2026-12-14' }
      })
    );

    // Idempotent : un second arrêt ne change rien.
    const again = await stopOccupancyIndemnity(T, LEASE_ID, ACTOR);
    expect(again.stoppedAt).toBe('2026-12-14');
    expect(mockRecordAudit).toHaveBeenCalledTimes(1);
  });

  it('409 si l’indemnité n’est pas activée, 404 pour une autre agence', async () => {
    seedLease();
    await expect(stopOccupancyIndemnity(T, LEASE_ID, ACTOR)).rejects.toMatchObject({ statusCode: 409 });
    await expect(stopOccupancyIndemnity('tenant-b', LEASE_ID, ACTOR)).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('generateDueOccupancyIndemnities (tâche quotidienne)', () => {
  const enabledLease = (over: Row = {}) =>
    seedLease({
      occupancy_indemnity_enabled_at: new Date('2026-11-02T08:00:00Z'),
      occupancy_indemnity_amount: new Prisma.Decimal(100000),
      ...over
    });

  it('crée le mois entamé, puis ne crée plus rien en relançant (idempotence)', async () => {
    enabledLease();
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    seedInstallment({ period_year: 2026, period_month: 12, kind: 'OCCUPANCY_INDEMNITY' });
    const today = new Date(Date.UTC(2027, 0, 1));

    expect(await generateDueOccupancyIndemnities({ tenantId: T, today })).toEqual({ count: 1 });
    const january = inst(2027, 1);
    expect(january).toMatchObject({ kind: 'OCCUPANCY_INDEMNITY', status: 'DRAFT' });
    expect(itemsOf(january.id)[0].metadata).toEqual({
      kind: 'OCCUPANCY_INDEMNITY',
      periodFrom: '2027-01-01',
      periodTo: '2027-01-31'
    });
    expect(mockRecalc).toHaveBeenCalledWith(T, LEASE_ID);

    mockRecalc.mockClear();
    expect(await generateDueOccupancyIndemnities({ tenantId: T, today })).toEqual({ count: 0 });
    expect(await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2027, 0, 20)) })).toEqual({
      count: 0
    });
    expect(db.installments).toHaveLength(3);
    expect(mockRecalc).not.toHaveBeenCalled();
  });

  it('s’arrête à la remise des clés (veille comprise, prorata du dernier mois)', async () => {
    enabledLease({ keys_returned_at: new Date('2027-01-20T10:00:00Z') });
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    seedInstallment({ period_year: 2026, period_month: 12, kind: 'OCCUPANCY_INDEMNITY' });

    expect(await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2027, 2, 3)) })).toEqual({
      count: 1
    });
    const january = inst(2027, 1);
    // Du 1er au 19 janvier : 19/31 de 100 000.
    expect(Number(january.amount_rent)).toBe(61290);
    expect(itemsOf(january.id)[0].metadata).toMatchObject({ periodTo: '2027-01-19' });
    expect(findInst(2027, 2)).toBeUndefined();
    expect(findInst(2027, 3)).toBeUndefined();
  });

  it('ne génère plus rien après la date d’arrêt', async () => {
    enabledLease({ occupancy_indemnity_stopped_at: utc('2026-12-20') });
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    seedInstallment({ period_year: 2026, period_month: 12, kind: 'OCCUPANCY_INDEMNITY' });

    expect(await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2027, 1, 3)) })).toEqual({
      count: 0
    });
    expect(db.installments).toHaveLength(2);
    expect(mockPrisma.rentalLease.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenant_id: T, occupancy_indemnity_stopped_at: null })
      })
    );
  });

  it('ne revient pas sur une indemnité annulée par le gestionnaire', async () => {
    enabledLease();
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    seedInstallment({ period_year: 2026, period_month: 12, kind: 'OCCUPANCY_INDEMNITY', status: 'CANCELED' });

    expect(await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 11, 20)) })).toEqual({
      count: 0
    });
    expect(inst(2026, 12)).toMatchObject({ kind: 'OCCUPANCY_INDEMNITY', status: 'CANCELED' });
  });

  it('tolère un bail en échec : il est journalisé et les autres continuent', async () => {
    seedLease({
      id: 'lease-broken',
      occupancy_indemnity_enabled_at: new Date('2026-11-02T08:00:00Z'),
      occupancy_indemnity_amount: new Prisma.Decimal(100000)
    });
    enabledLease();
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    const realFindFirst = mockPrisma.rentalLease.findFirst.getMockImplementation();
    mockPrisma.rentalLease.findFirst.mockImplementation(async (args: Row) => {
      if (args.where.id === 'lease-broken') throw new Error('panne simulée');
      return realFindFirst(args);
    });

    const result = await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 11, 14)) });

    expect(result).toEqual({ count: 1 });
    expect(inst(2026, 12)).toMatchObject({ kind: 'OCCUPANCY_INDEMNITY' });
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('échec de génération'),
      expect.objectContaining({ leaseId: 'lease-broken', error: 'panne simulée' })
    );
    mockPrisma.rentalLease.findFirst.mockImplementation(realFindFirst);
  });

  it('tolère l’échec du recalcul des statuts après le commit', async () => {
    enabledLease();
    seedInstallment({ period_year: 2026, period_month: 11, kind: 'OCCUPANCY_INDEMNITY' });
    mockRecalc.mockRejectedValueOnce(new Error('recalcul indisponible'));

    expect(await generateDueOccupancyIndemnities({ tenantId: T, today: new Date(Date.UTC(2026, 11, 14)) })).toEqual({
      count: 1
    });
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('recalcul des statuts différé'),
      expect.objectContaining({ leaseId: LEASE_ID })
    );
  });
});
