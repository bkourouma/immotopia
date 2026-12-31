/**
 * Supprimer un bail reprend ce qu'il avait inscrit au compte du locataire.
 *
 * `deleteLease` refuse un bail qui porte des paiements, mais accepte un bail
 * dont une échéance est facturée et impayée. Ses échéances et ses pénalités
 * partent en cascade : sans contre-écriture, le locataire reste débiteur d'un
 * loyer qui n'existe plus, et le journal de la gestion directe garde le produit.
 *
 * Ni le grand livre (`ledger.ts`), ni la comptabilité de la gestion directe
 * (`rental-direct-ledger.ts`) ne sont simulés : c'est cette dernière qui relit
 * le bail, et qui n'écrit donc plus rien si la reprise passe après la suppression.
 */

type Row = Record<string, any>;

const MODELS = [
  'rentalLease',
  'rentalInstallment',
  'rentalPenalty',
  'rentalPayment',
  'rentalDepositMovement',
  'property',
  'propertyOwnershipShare',
  'partnershipDistribution',
  'thirdPartyAccount',
  'thirdPartyMovement',
  'journalEntry',
  'chartOfAccount'
];
const store: Record<string, Row[]> = {};
let seq = 0;

/** Filtre Prisma minimal : égalité, `in`, `not: null`, `startsWith`. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, expected]) => {
    if (key === 'payments') return false; // aucun paiement alloué dans cette suite
    if (key === 'deposit') return true;
    if (expected === null || typeof expected !== 'object') return row[key] === expected;
    if ('in' in expected) return expected.in.includes(row[key]);
    if ('not' in expected) return row[key] !== expected.not && row[key] !== undefined;
    if ('startsWith' in expected) return String(row[key]).startsWith(expected.startsWith);
    // Clé composée (`sourceType_sourceId_type`…) : ses colonnes, à plat.
    return matches(row, expected);
  });
}

function withPenalties(name: string, row: Row): Row {
  return name === 'rentalInstallment'
    ? { ...row, penalties: store.rentalPenalty.filter(p => p.installment_id === row.id) }
    : { ...row };
}

/** Cascades du schéma : bail -> échéances -> pénalités ; le mouvement perd son bail (`SetNull`). */
function deleteLeaseRow(where: Row): Row {
  const lease = store.rentalLease.find(l => matches(l, where));
  if (!lease) throw new Error('bail introuvable');
  const ids = store.rentalInstallment.filter(i => i.lease_id === lease.id).map(i => i.id);
  store.rentalLease = store.rentalLease.filter(l => l !== lease);
  store.rentalInstallment = store.rentalInstallment.filter(i => !ids.includes(i.id));
  store.rentalPenalty = store.rentalPenalty.filter(p => !ids.includes(p.installment_id));
  store.thirdPartyMovement.forEach(m => m.leaseId === lease.id && (m.leaseId = null));
  return lease;
}

function model(name: string) {
  const all = (where?: Row) => store[name].filter(row => matches(row, where));
  const first = async ({ where }: Row = {}) => (all(where)[0] ? withPenalties(name, all(where)[0]) : null);
  return {
    findMany: jest.fn(async ({ where }: Row = {}) => all(where).map(row => withPenalties(name, row))),
    findFirst: jest.fn(first),
    findUnique: jest.fn(first),
    count: jest.fn(async ({ where }: Row = {}) => all(where).length),
    create: jest.fn(async ({ data }: Row) => {
      // Clé étrangère : un mouvement ne peut pas viser un bail déjà supprimé.
      if (data.leaseId && !store.rentalLease.some(l => l.id === data.leaseId)) throw new Error('P2003 lease_id');
      const row = { id: `${name}-${++seq}`, ...data };
      store[name].push(row);
      return { ...row };
    }),
    update: jest.fn(async ({ where, data }: Row) => Object.assign(all(where)[0], data)),
    delete: jest.fn(async ({ where }: Row) => deleteLeaseRow(where))
  };
}

const mockPrisma: Row = Object.fromEntries(MODELS.map(name => [name, model(name)]));
let mockEnTransaction = false;
// Verrous (`ledger-locks.ts`) : sans objet sur un magasin en mémoire.
mockPrisma.$queryRaw = jest.fn(async () => []);
mockPrisma.$transaction = jest.fn(async (callback: (tx: Row) => Promise<any>) => {
  mockEnTransaction = true;
  const snapshot = Object.fromEntries(MODELS.map(name => [name, store[name].map(row => ({ ...row }))]));
  try {
    return await callback(mockPrisma);
  } catch (error) {
    Object.assign(store, snapshot);
    throw error;
  } finally {
    mockEnTransaction = false;
  }
});

// Pendant une transaction, passer par `prisma` au lieu de `tx` est une faute : l'écriture survivrait au rollback.
jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (mockEnTransaction) throw new Error(`prisma.${String(prop)} appelé hors de la transaction`);
        return (mockPrisma as any)[prop];
      }
    }
  )
}));
const mockRecordAudit = jest.fn();
jest.mock('../../src/services/audit-service', () => ({
  logAuditEvent: jest.fn(),
  recordAuditEvent: (...args: any[]) => mockRecordAudit(...args)
}));
jest.mock('../../src/services/lot-registry-service', () => ({ syncLotActivationsTx: jest.fn() }));
jest.mock('../../src/services/property-status-service', () => ({ updatePropertyStatus: jest.fn() }));
jest.mock('../../src/lib/signature/cancel', () => ({ cancelOpenRequestsForTarget: jest.fn() }));
jest.mock('../../src/lib/treasury/accounts', () => ({
  ensureChartAccountTx: jest.fn(async (_tx: any, _tenant: string, number: string) => number)
}));
jest.mock('../../src/lib/finance/accounting', () => ({
  ensureOperationalJournalTx: jest.fn(async () => 'journal'),
  postDocumentEntryTx: jest.fn(async (_tx: any, params: Row) => {
    store.journalEntry.push({ id: `ecriture-${++seq}`, ...params });
    return { entryId: `ecriture-${seq}` };
  })
}));

import { appendThirdPartyMovementTx } from '../../src/lib/finance/ledger';
import { contrePasserEcheancesDuBailTx } from '../../src/services/rental-installment-service';
import { deleteLease } from '../../src/services/rental-lease-service';

const TENANT = 'agence-A';
const LEASE = 'bail-1';
const tx = mockPrisma as any;

const inscrire = (type: string, sourceType: string, sourceId: string, montant: number, over: Row = {}) =>
  appendThirdPartyMovementTx(tx, {
    accountId: 'cpt-locataire',
    tenantId: TENANT,
    type: type as any,
    billed: montant > 0 ? montant : undefined,
    settled: montant < 0 ? -montant : undefined,
    label: type,
    sourceType: sourceType as any,
    sourceId,
    leaseId: LEASE,
    ...over
  });

async function facturer(month: number, montant = 300_000) {
  const id = `ech-${month}`;
  store.rentalInstallment.push({
    id,
    tenant_id: TENANT,
    lease_id: LEASE,
    period_year: 2026,
    period_month: month,
    status: 'OVERDUE'
  });
  await inscrire('INSTALLMENT', 'RENTAL_INSTALLMENT', id, montant);
  return id;
}

async function penaliser(installmentId: string, montant: number) {
  const id = `pen-${installmentId}`;
  store.rentalPenalty.push({ id, tenant_id: TENANT, installment_id: installmentId, amount: montant });
  await inscrire('PENALTY', 'RENTAL_PENALTY', id, montant);
  return id;
}

const solde = (id = 'cpt-locataire') => Number(store.thirdPartyAccount.find(a => a.id === id)!.balance);
const mouvements = (type: string) => store.thirdPartyMovement.filter(m => m.type === type);
/** Solde débiteur d'un compte au journal de la gestion directe. */
const journal = (accountId: string) =>
  store.journalEntry
    .flatMap(e => e.lines as Row[])
    .filter(l => l.accountId === accountId)
    .reduce((sum, l) => sum + Number(l.debit ?? 0) - Number(l.credit ?? 0), 0);

beforeEach(() => {
  jest.clearAllMocks();
  MODELS.forEach(name => (store[name] = []));
  seq = 0;
  store.rentalLease.push({
    id: LEASE,
    tenant_id: TENANT,
    property_id: 'bien-1',
    owner_client_id: null,
    primary_renter_client_id: 'client-1',
    lease_number: 'BAIL-2026-0001',
    status: 'ACTIVE',
    signed_at: null
  });
  store.property.push({ id: 'bien-1', tenantId: TENANT, ownershipType: 'TENANT' });
  store.thirdPartyAccount.push(
    { id: 'cpt-locataire', tenantId: TENANT, kind: 'TENANT', tenantClientId: 'client-1', label: 'Awa', balance: 0 },
    { id: 'cpt-autre', tenantId: 'agence-B', kind: 'TENANT', tenantClientId: 'client-1', label: 'Awa', balance: 0 }
  );
});

describe('deleteLease : compte du locataire', () => {
  it('contre-passe une échéance facturée et impayée, par contre-écriture', async () => {
    const id = await facturer(10);
    expect(solde()).toBe(300_000);

    await deleteLease(TENANT, LEASE, 'gestionnaire');

    expect(store.rentalLease).toHaveLength(0);
    expect(solde()).toBe(0);
    // L'écriture d'origine reste ; la contre-écriture s'y ajoute.
    expect(mouvements('INSTALLMENT')).toHaveLength(1);
    expect(mouvements('VOID')).toEqual([
      expect.objectContaining({
        sourceType: 'RENTAL_INSTALLMENT',
        sourceId: id,
        credit: 300_000,
        label: "Annulation du loyer d'octobre 2026"
      })
    ]);
  });

  it('reprend chaque échéance avec ses révisions de loyer et ses pénalités', async () => {
    const octobre = await facturer(10);
    const novembre = await facturer(11);
    await inscrire('ADJUSTMENT', 'LEASE_REVISION', `${novembre}:rev-1`, 50_000);
    const penalite = await penaliser(octobre, 9_000);
    // Complément d'une pénalité revue à la hausse (clé suffixée).
    await inscrire('PENALTY', 'RENTAL_PENALTY', `${penalite}:1`, 1_000);
    expect(solde()).toBe(660_000);

    await deleteLease(TENANT, LEASE, 'gestionnaire');

    expect(solde()).toBe(0);
    expect(mouvements('VOID').map(m => m.credit)).toEqual([300_000, 350_000]);
    expect(mouvements('WAIVER').map(m => m.credit)).toEqual([10_000]);
  });

  it('solde aussi le journal de la gestion directe, qui relit le bail', async () => {
    await penaliser(await facturer(10), 9_000);
    expect([journal('411'), journal('7083'), journal('7088')]).toEqual([309_000, -300_000, -9_000]);

    await deleteLease(TENANT, LEASE, 'gestionnaire');

    expect(store.journalEntry).toHaveLength(4);
    expect([journal('411'), journal('7083'), journal('7088')]).toEqual([0, 0, 0]);
  });

  it('n’écrit rien pour une échéance en brouillon ou déjà annulée au compte', async () => {
    store.rentalInstallment.push({ id: 'brouillon', tenant_id: TENANT, lease_id: LEASE, status: 'DRAFT' });
    const id = await facturer(10);
    await inscrire('VOID', 'RENTAL_INSTALLMENT', id, -300_000);

    await deleteLease(TENANT, LEASE, 'gestionnaire');

    expect(solde()).toBe(0);
    expect(store.thirdPartyMovement).toHaveLength(2);
  });

  it('un bail jamais facturé se supprime sans ouvrir de compte au locataire', async () => {
    store.thirdPartyAccount = [];
    store.rentalInstallment.push({ id: 'brouillon', tenant_id: TENANT, lease_id: LEASE, status: 'DRAFT' });
    await deleteLease(TENANT, LEASE, 'gestionnaire');
    expect(store.rentalLease).toHaveLength(0);
    expect(store.thirdPartyAccount).toHaveLength(0);
  });

  it('échoue en bloc : si la suppression n’aboutit pas, la créance reste', async () => {
    await facturer(10);
    mockRecordAudit.mockRejectedValueOnce(new Error('audit indisponible'));

    await expect(deleteLease(TENANT, LEASE, 'gestionnaire')).rejects.toThrow('audit indisponible');

    expect(store.rentalLease).toHaveLength(1);
    expect(solde()).toBe(300_000);
    expect(mouvements('VOID')).toHaveLength(0);
  });

  it('une autre agence ne supprime pas le bail et ne contre-passe rien', async () => {
    await facturer(10);

    await expect(deleteLease('agence-B', LEASE, 'intrus')).rejects.toThrow('Bail introuvable');
    // La reprise elle-même est cloisonnée, sans compter sur le contrôle de `deleteLease`.
    await contrePasserEcheancesDuBailTx(tx, 'agence-B', LEASE, 'essai');

    expect([solde(), solde('cpt-autre')]).toEqual([300_000, 0]);
    expect(store.thirdPartyMovement).toHaveLength(1);
  });

  it('même client dans deux agences : seul le compte de l’agence du bail est crédité', async () => {
    store.thirdPartyAccount.reverse();
    await facturer(10);
    await deleteLease(TENANT, LEASE, 'gestionnaire');
    expect([solde(), solde('cpt-autre')]).toEqual([0, 0]);
    expect(mouvements('VOID').map(m => m.accountId)).toEqual(['cpt-locataire']);
  });
});
