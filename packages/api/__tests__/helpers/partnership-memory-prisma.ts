/**
 * Prisma en mémoire pour les tests qui veulent le vrai grand livre et la vraie
 * ventilation des associés : seule la base est remplacée. Une clé `where` ou un
 * opérateur non simulé lève, plutôt que de filtrer de travers en silence.
 */

export type Row = Record<string, any>;

export const store: Record<string, Row[]> = {};
let seq = 0;

/** Relations lues par `select`/`include`, toujours jointes : le magasin ne projette pas les colonnes. */
const RELATIONS: Record<string, (row: Row) => Row> = {
  rentalLease: row => ({ property: store.property.find(p => p.id === row.property_id) ?? null }),
  rentalPayment: row => ({ allocations: store.rentalPaymentAllocation.filter(a => a.payment_id === row.id) })
};

/** Filtre Prisma minimal : égalité, `in`, `not`, comparaisons, `startsWith`, OR/AND. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (expected === undefined) return true;
    if (key === 'OR') return (expected as Row[]).some(w => matches(row, w));
    if (key === 'AND') return ([] as Row[]).concat(expected).every(w => matches(row, w));
    // Relation : seule celle de la part vers son association sert ici.
    if (key === 'partnership') return store.partnership.some(p => p.id === row.partnershipId && matches(p, expected));
    if (key === 'payments') return store.rentalPaymentAllocation.some(a => a.installment_id === row.id);
    const actual = row[key];
    if (expected === null || typeof expected !== 'object' || expected instanceof Date) return actual === expected;
    return Object.entries(expected as Row).every(([op, value]) => {
      if (op === 'in') return value.includes(actual);
      if (op === 'notIn') return !value.includes(actual);
      if (op === 'not') return value === null ? actual !== null && actual !== undefined : actual !== value;
      if (op === 'lt') return Number(actual) < Number(value);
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
  const read = (row?: Row) => (row ? { ...row, ...RELATIONS[name]?.(row) } : null);
  return {
    findMany: jest.fn(async ({ where, orderBy }: Row = {}) => sorted(all(where), orderBy).map(row => read(row)!)),
    findFirst: jest.fn(async ({ where }: Row = {}) => read(all(where)[0])),
    findUnique: jest.fn(async ({ where }: Row) => read(all(flatten(where))[0])),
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

export const MODELS = [
  'rentalLease',
  'leaseEvent',
  'rentalInstallment',
  'rentalInstallmentItem',
  'rentalPayment',
  'rentalDepositMovement',
  'rentalPaymentAllocation',
  'rentalPaymentDeclaration',
  'rentBillingRun',
  'property',
  'partnership',
  'partnershipShare',
  'partnershipDistribution',
  'thirdPartyAccount',
  'thirdPartyMovement',
  'user'
];
export const mockPrisma: Row = Object.fromEntries(MODELS.map(name => [name, model(name)]));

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
// Verrous de ligne (`SELECT … FOR UPDATE`) : sans effet sur un magasin à un seul fil.
mockPrisma.$queryRaw = jest.fn(async () => []);

/** Vide le magasin ; à appeler dans `beforeEach`. */
export function resetStore() {
  MODELS.forEach(name => (store[name] = []));
  seq = 0;
}
