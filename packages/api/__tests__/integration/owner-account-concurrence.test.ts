/**
 * Comptes de lots (copropriété) — concurrence sur base RÉELLE.
 *
 * Deux gestes simultanés sur le même lot doivent s'additionner dans le solde du
 * compte, au lieu que le second efface le premier. Tous les gestes passent par
 * les fonctions publiques appelées par les contrôleurs.
 *
 * Le croisement est FORCÉ (`enCroisant`), pas laissé au hasard : une session tierce
 * gèle l'écriture des mouvements, chaque geste avance jusqu'à ce qu'il soit
 * arrêté — donc, sans verrou, après avoir lu le solde — puis tout repart.
 *
 * Deux cas tiennent déjà par le verrou du lot (`lockLotTx`) : deux règlements, un
 * règlement et un appel. Ils le gardent ; tous les autres exigent le verrou du
 * compte (`lockLotAccountTx`, `lib/finance/ledger-locks.ts`).
 *
 * Base : DÉDIÉE aux tests, via `DATABASE_URL_TEST` (env.example), comme
 * `ledger-concurrence.test.ts` : absente, ou exécution hors du lanceur
 * (`__tests__/helpers/run-isolation-tests.js`), la suite est ignorée.
 */

import { randomUUID } from 'crypto';

// Les reçus (PDF, e-mail) partent après la validation : hors sujet ici.
jest.mock('../../src/lib/syndics/charge-receipt-delivery', () => ({ scheduleChargeDocumentDelivery: jest.fn() }));

import { prisma } from '../../src/utils/database';
import { recordLotPayment } from '../../src/lib/syndics/charge-allocation';
import {
  createChargeCallAndUpdateStatus,
  createLatePaymentPenaltyForChargeCall,
  createOwnerAccountAdjustmentByLot,
  getOwnerAccountByLot,
  waiveLatePaymentPenaltyByTenant
} from '../../src/lib/syndics/queries';
import { cleanupTenants, createContactDirect, createTestTenant, TestTenant } from '../helpers/fixtures';

const DATABASE_URL_TEST = process.env.DATABASE_URL_TEST;
const HAS_TEST_DATABASE = Boolean(DATABASE_URL_TEST) && process.env.DATABASE_URL === DATABASE_URL_TEST;
const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

if (!HAS_TEST_DATABASE) {
  // eslint-disable-next-line no-console
  console.log(
    'DATABASE_URL_TEST absente (ou execution hors `npm run test:isolation`) : ' +
      'owner-account-concurrence.test.ts est ignoree. Voir env.example et __tests__/helpers/run-isolation-tests.js.'
  );
}

const APPEL = 100_000;
const REGLEMENT = 60_000;
const PENALITE = 5_000;
const AJUSTEMENT = 7_000;
/** Au-delà, un geste n'est pas arrêté là où le test l'attend : il échoue plutôt que de passer à tort. */
const ATTENTE_MAX_MS = 10_000;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function sessionsEnAttente(): Promise<number> {
  const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
  return n;
}

/**
 * Lance les gestes l'un après l'autre pendant que l'écriture des mouvements est
 * gelée (`SHARE` refuse les insertions, pas les lectures), attend que chacun
 * soit arrêté par un verrou, puis dégèle. Rend l'issue de chacun : un
 * interblocage (40P01) est une promesse rejetée.
 */
async function enCroisant(...gestes: Array<() => Promise<unknown>>): Promise<string[]> {
  const enCours: Array<Promise<PromiseSettledResult<unknown>>> = [];
  await prisma.$transaction(
    async tx => {
      await tx.$executeRaw`LOCK TABLE owner_account_transactions IN SHARE MODE`;
      for (const geste of gestes) {
        enCours.push(Promise.allSettled([geste()]).then(([issue]) => issue));
        const limite = Date.now() + ATTENTE_MAX_MS;
        while ((await sessionsEnAttente()) < enCours.length) {
          if (Date.now() > limite) throw new Error(`Le geste ${enCours.length} n’est pas arrêté par un verrou.`);
          await pause(25);
        }
      }
    },
    { timeout: 30_000 }
  );
  const issues = await Promise.all(enCours);
  return issues.map(issue => (issue.status === 'rejected' ? String(issue.reason) : 'ok'));
}

maybeDescribe('Comptes de lots — concurrence sur base réelle', () => {
  jest.setTimeout(60_000);

  let tenant: TestTenant;
  let syndicateId: string;
  let contactId: string;

  interface Lot {
    lotId: string;
    appelId: string;
    penaliteId: string;
  }

  /** Un lot avec son compte, un appel ouvert de 100 000 et une pénalité de 5 000 : solde de départ 105 000. */
  async function nouveauLot(): Promise<Lot> {
    const lot = await prisma.syndicateLot.create({
      data: {
        syndicateId,
        lotNumber: `L-${randomUUID().slice(0, 8)}`,
        lotType: 'APARTMENT',
        generalShares: 100,
        ownerContactId: contactId
      }
    });
    await appeler([lot.id])();
    const appel = await prisma.chargeCall.findFirstOrThrow({ where: { lotId: lot.id, syndicateId } });
    const penalite = await penaliser(appel.id)();
    return { lotId: lot.id, appelId: appel.id, penaliteId: penalite.id };
  }

  const appeler = (lotIds: string[]) => () =>
    createChargeCallAndUpdateStatus(tenant.id, {
      syndicateId,
      lotIds,
      period: '2026-T1',
      amount: APPEL,
      currency: 'XOF',
      dueDate: new Date('2026-01-31')
    });

  const penaliser = (appelId: string) => () =>
    createLatePaymentPenaltyForChargeCall(tenant.id, syndicateId, appelId, {
      daysLate: 10,
      penaltyRate: 10,
      penaltyAmount: PENALITE
    });

  const regler =
    ({ lotId }: Lot) =>
    () =>
      recordLotPayment({
        tenantId: tenant.id,
        syndicateId,
        lotId,
        amount: REGLEMENT,
        paidAt: new Date('2026-02-01')
      });

  const remettre =
    ({ penaliteId }: Lot) =>
    () =>
      waiveLatePaymentPenaltyByTenant(tenant.id, syndicateId, penaliteId, 'Remise de test');

  const ajuster =
    (direction: 'DEBIT' | 'CREDIT') =>
    ({ lotId }: Lot) =>
    () =>
      createOwnerAccountAdjustmentByLot(tenant.id, syndicateId, lotId, {
        direction,
        amount: AJUSTEMENT,
        label: 'Ajustement de test'
      });

  /** Ouvrir le compte y inscrit les appels anciens restés sans mouvement. */
  const rapprocher =
    ({ lotId }: Lot) =>
    async () => {
      await prisma.chargeCall.create({
        data: { syndicateId, lotId, period: '2025-T4', amount: APPEL, dueDate: new Date('2025-10-31') }
      });
      return getOwnerAccountByLot(tenant.id, syndicateId, lotId);
    };

  async function lireCompte(lotId: string) {
    const compte = await prisma.ownerAccount.findFirstOrThrow({
      where: { lotId, syndicate: { tenantId: tenant.id } },
      include: { transactions: { orderBy: { createdAt: 'asc' } } }
    });
    return {
      solde: Number(compte.balance),
      somme: compte.transactions.reduce((total, m) => total + Number(m.debit ?? 0) - Number(m.credit ?? 0), 0),
      nombre: compte.transactions.length
    };
  }

  beforeAll(async () => {
    tenant = await createTestTenant('Comptes de lots concurrence');
    contactId = await createContactDirect(tenant.id, 'Coproprietaire');
    const syndicate = await prisma.syndicate.create({
      data: { tenantId: tenant.id, name: 'Copro concurrence', address: '1 rue du Test' }
    });
    syndicateId = syndicate.id;
  });

  afterAll(async () => {
    // Un filtre indéfini effacerait toute la table.
    if (!tenant || !syndicateId) return;
    await prisma.syndicChargeReceipt.deleteMany({ where: { tenantId: tenant.id } });
    await prisma.journalEntryLine.deleteMany({ where: { entry: { tenantId: tenant.id } } });
    await prisma.chargePayment.deleteMany({ where: { lot: { syndicateId } } });
    await prisma.chargeCall.deleteMany({ where: { syndicateId } });
    await prisma.ownerAccount.deleteMany({ where: { syndicateId } });
    await prisma.syndicateLot.deleteMany({ where: { syndicateId } });
    await cleanupTenants([tenant.id]);
    await prisma.$disconnect();
  });

  const DEPART = APPEL + PENALITE;

  it.each<[string, (lot: Lot) => () => Promise<unknown>, (lot: Lot) => () => Promise<unknown>, number]>([
    // Verrou du lot.
    ['deux règlements', regler, regler, -2 * REGLEMENT],
    ['un règlement et un appel de charges', regler, lot => appeler([lot.lotId]), APPEL - REGLEMENT],
    // Verrou du compte.
    ['une pénalité et un règlement', lot => penaliser(lot.appelId), regler, PENALITE - REGLEMENT],
    ['une remise de pénalité et un règlement', remettre, regler, -PENALITE - REGLEMENT],
    ['un ajustement au crédit et un règlement', ajuster('CREDIT'), regler, -AJUSTEMENT - REGLEMENT],
    ['un ajustement au crédit et un appel', ajuster('CREDIT'), lot => appeler([lot.lotId]), APPEL - AJUSTEMENT],
    ['deux ajustements au crédit', ajuster('CREDIT'), ajuster('CREDIT'), -2 * AJUSTEMENT],
    ['un ajustement au débit et une pénalité', ajuster('DEBIT'), lot => penaliser(lot.appelId), AJUSTEMENT + PENALITE],
    ['un règlement et un rapprochement du compte', regler, rapprocher, APPEL - REGLEMENT]
  ])('additionne %s simultanés', async (_nom, premier, second, variation) => {
    const lot = await nouveauLot();
    expect(await lireCompte(lot.lotId)).toMatchObject({ solde: DEPART, somme: DEPART });

    expect(await enCroisant(premier(lot), second(lot))).toEqual(['ok', 'ok']);

    const { solde, somme } = await lireCompte(lot.lotId);
    expect({ solde, somme }).toEqual({ solde: DEPART + variation, somme: DEPART + variation });
  });

  it('émet deux appels sur les mêmes lots en ordre inverse, avec un ajustement, sans interblocage', async () => {
    const [a, b] = [await nouveauLot(), await nouveauLot()];

    const issues = await enCroisant(ajuster('CREDIT')(b), appeler([a.lotId, b.lotId]), appeler([b.lotId, a.lotId]));

    expect(issues).toEqual(['ok', 'ok', 'ok']);
    const attenduA = DEPART + 2 * APPEL;
    const attenduB = DEPART + 2 * APPEL - AJUSTEMENT;
    expect(await lireCompte(a.lotId)).toMatchObject({ solde: attenduA, somme: attenduA });
    expect(await lireCompte(b.lotId)).toMatchObject({ solde: attenduB, somme: attenduB });
  });
});
