/**
 * A4-02 — `startCheckout` (portail locataire) : verrou consultatif + relecture
 * du chevauchement DANS la transaction de création.
 *
 * Prisma est simulé par un magasin en mémoire dont le verrou consultatif est
 * réellement respecté (file d'attente par clé, libérée en fin de transaction) :
 * sans verrou, deux appels parallèles créent deux checkouts PENDING.
 */

type Row = Record<string, any>;

const TENANT = 'tenant-a';

const store = { checkouts: [] as Row[], payments: [] as Row[], installments: [] as Row[], seq: 0 };
const events: string[] = [];

const tick = () => new Promise<void>(resolve => setImmediate(resolve));

function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    const value = row[key];
    if (condition !== null && typeof condition === 'object' && !(condition instanceof Date)) {
      if ('in' in condition) return condition.in.includes(value);
      if ('gte' in condition) return value >= condition.gte;
      if ('hasSome' in condition) return (value ?? []).some((v: unknown) => condition.hasSome.includes(v));
      return false;
    }
    return value === condition;
  });
}

function delegate(label: string, model: string, collection: () => Row[], defaults: () => Row = () => ({})) {
  return {
    findFirst: jest.fn(async ({ where }: Row = {}) => {
      events.push(`${label}:${model}.findFirst`);
      await tick();
      return collection().find(r => matches(r, where)) ?? null;
    }),
    findMany: jest.fn(async ({ where }: Row = {}) => {
      events.push(`${label}:${model}.findMany`);
      await tick();
      return collection().filter(r => matches(r, where));
    }),
    create: jest.fn(async ({ data }: Row) => {
      events.push(`${label}:${model}.create`);
      await tick();
      const created = { id: `${model}-${++store.seq}`, createdAt: new Date(), ...defaults(), ...data };
      collection().push(created);
      return created;
    }),
    update: jest.fn(async ({ where, data }: Row) => {
      const found = collection().find(r => matches(r, where));
      if (!found) throw new Error('not found');
      Object.assign(found, data);
      return found;
    })
  };
}

// Verrou consultatif : file d'attente par clé, libérée à la fin de la transaction.
const lockQueues = new Map<string, Promise<void>>();

function makeClient(label: string, lock?: (key: string) => Promise<void>): Row {
  return {
    onlinePaymentCheckout: delegate(
      label,
      'checkout',
      () => store.checkouts,
      () => ({ checkoutUrl: null, providerToken: null, status: 'PENDING' })
    ),
    rentalPayment: delegate(label, 'payment', () => store.payments),
    rentalInstallment: delegate(label, 'installment', () => store.installments),
    rentalPaymentDeclaration: delegate(label, 'declaration', () => []),
    tenantClient: delegate(label, 'client', () => []),
    crmContact: delegate(label, 'contact', () => []),
    tenant: { findUnique: jest.fn(async () => ({ status: 'ACTIVE' })) },
    paymentGatewayConfig: {
      findUnique: jest.fn(async () => ({
        tenantId: TENANT,
        provider: 'PAYSECUREHUB',
        mode: 'SIMULATOR',
        isActive: true,
        merchantId: null,
        apiKeyEncrypted: null,
        treasuryAccountId: 'treasury-1'
      }))
    },
    $executeRaw: jest.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      events.push(`${label}:lock`);
      if (lock) await lock(String(values[0]));
      return 1;
    })
  };
}

const mockPrisma: Row = {
  ...makeClient('prisma'),
  $transaction: jest.fn(async (arg: unknown) => {
    if (Array.isArray(arg)) return Promise.all(arg);
    let release: () => void = () => undefined;
    const tx = makeClient('tx', async key => {
      const previous = lockQueues.get(key) ?? Promise.resolve();
      const mine = new Promise<void>(resolve => {
        release = resolve;
      });
      lockQueues.set(
        key,
        previous.then(() => mine)
      );
      await previous;
    });
    try {
      return await (arg as (tx: Row) => Promise<unknown>)(tx);
    } finally {
      events.push('tx:end');
      release();
    }
  })
};

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_target, prop) => (mockPrisma as any)[prop] })
}));
jest.mock('../../src/services/rental-payment-service', () => ({
  updatePaymentStatusTx: jest.fn(),
  allocatePaymentTx: jest.fn()
}));
jest.mock('../../src/services/subscription-v2-service', () => ({
  getEntitlements: jest.fn(async () => ({
    enforcement: 'enforce',
    moduleAccess: { MODULE_AGENCY: 'FULL' },
    readOnly: false
  }))
}));
jest.mock('../../src/lib/treasury/accounts', () => ({ ensureChartAccountTx: jest.fn(async () => 'chart-5525') }));
const buildAway = jest.fn();
jest.mock('../../src/lib/payment-gateway/paysecurehub', () => ({
  gatewayClientForMode: () => ({ buildAway, getStatus: jest.fn() })
}));

import { startCheckout } from '../../src/lib/payment-gateway/checkout';

function seedInstallment(): Row {
  const installment = {
    id: 'inst-1',
    tenant_id: TENANT,
    lease_id: 'lease-a',
    status: 'DUE',
    amount_rent: 150000,
    amount_service: 0,
    amount_other_fees: 0,
    penalty_amount: 0,
    amount_paid: 0,
    payments: []
  };
  store.installments.push(installment);
  return installment;
}

beforeEach(() => {
  store.checkouts = [];
  store.payments = [];
  store.installments = [];
  store.seq = 0;
  events.length = 0;
  lockQueues.clear();
  jest.clearAllMocks();
  buildAway.mockImplementation(async () => {
    events.push('provider:buildAway');
    return { url: 'https://pay.provider.example/hosted/abc', tokens: 'tok', code: '00', message: 'ok' };
  });
});

describe('startCheckout — verrou et chevauchement dans la transaction (A4-02)', () => {
  it('prend le verrou consultatif avant de relire le chevauchement et de créer, le tout via tx', async () => {
    const inst = seedInstallment();

    await startCheckout(TENANT, 'client-a', 'lease-a', [inst.id], 'user-a');

    const lockAt = events.indexOf('tx:lock');
    const overlapAt = events.indexOf('tx:checkout.findFirst');
    const createAt = events.indexOf('tx:checkout.create');
    expect(lockAt).toBeGreaterThanOrEqual(0);
    expect(overlapAt).toBeGreaterThan(lockAt);
    expect(createAt).toBeGreaterThan(overlapAt);
    // Aucune relecture du chevauchement hors transaction.
    expect(events).not.toContain('prisma:checkout.findFirst');
    expect(events).not.toContain('prisma:checkout.findMany');
    expect(events).not.toContain('prisma:checkout.create');
  });

  it('n’appelle le fournisseur de paiement qu’APRÈS la fin de la transaction qui tient le verrou', async () => {
    const inst = seedInstallment();

    await startCheckout(TENANT, 'client-a', 'lease-a', [inst.id], 'user-a');

    const order = ['tx:lock', 'tx:checkout.findFirst', 'tx:checkout.create', 'tx:end', 'provider:buildAway'];
    const positions = order.map(name => events.indexOf(name));
    positions.forEach(position => expect(position).toBeGreaterThanOrEqual(0));
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    // Un seul appel fournisseur, et aucun avant la fin de la transaction.
    expect(events.filter(e => e === 'provider:buildAway')).toHaveLength(1);
    expect(events.slice(0, events.indexOf('tx:end')).some(e => e.startsWith('provider:'))).toBe(false);
  });

  it('sérialise deux appels simultanés : un seul checkout PENDING, le second reçoit 409', async () => {
    const inst = seedInstallment();

    const results = await Promise.allSettled([
      startCheckout(TENANT, 'client-a', 'lease-a', [inst.id], 'user-a'),
      startCheckout(TENANT, 'client-a', 'lease-a', [inst.id], 'user-a')
    ]);

    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(rejected.reason.message).toBe('Un paiement en ligne est déjà en cours pour ces échéances.');
    expect(store.checkouts.filter(c => c.status === 'PENDING')).toHaveLength(1);
    expect(store.payments).toHaveLength(1);
  });
});
