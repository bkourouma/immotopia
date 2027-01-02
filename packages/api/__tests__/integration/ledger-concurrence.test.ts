/**
 * Grand livre des comptes de tiers — concurrence sur base RÉELLE.
 *
 * Ce que seuls des verrous PostgreSQL peuvent prouver, et qu'aucun magasin en
 * mémoire ne simule :
 *
 * - deux mouvements simultanés sur un même compte s'additionnent, au lieu que
 *   le second efface le premier du solde ;
 * - une révision, une résiliation ou une suppression d'échéances qui croise un
 *   règlement ou une émission l'attend, au lieu de finir en interblocage
 *   (ordre commun : voir `lib/finance/ledger-locks.ts`) ;
 * - la campagne de facturation n'impute jamais une avance qu'un autre geste est
 *   en train de prendre (affectation, dépôt de garantie, annulation).
 *
 * Les entrelacements sont FORCÉS (`pendantQue`), pas laissés au hasard : sans le
 * verrou, chaque test échoue à tous les coups (sauf mention contraire).
 *
 * Base : DÉDIÉE aux tests, via `DATABASE_URL_TEST` (env.example), comme
 * `stock-concurrence.test.ts` : absente, ou exécution hors du lanceur
 * (`__tests__/helpers/run-isolation-tests.js`), la suite est ignorée.
 */

import { randomUUID } from 'crypto';

import { RentalInstallmentStatus } from '@prisma/client';
import { prisma, type PrismaTransactionClient } from '../../src/utils/database';
import { rentalCollector } from '../../src/lib/direct-debit/collectors/rental';
import { runRentBilling } from '../../src/lib/finance/billing-run';
import { appendThirdPartyMovementTx, getOrCreateTenantAccountTx } from '../../src/lib/finance/ledger';
import { lockLeaseAndInstallmentsTx, lockLeaseForDeletionTx } from '../../src/lib/finance/ledger-locks';
import { repriceUnstartedInstallmentsTx, terminateLease } from '../../src/lib/lease-lifecycle/service';
import { createDepositMovement, retirerAvanceDuDepotTx } from '../../src/services/rental-deposit-service';
import { deleteAllInstallments, inscrireEcheanceFactureeTx } from '../../src/services/rental-installment-service';
import { deleteLease } from '../../src/services/rental-lease-service';
import { approvePaymentDeclaration } from '../../src/services/rental-payment-declaration-service';
import { allocatePaymentTx, updatePaymentStatusTx } from '../../src/services/rental-payment-service';
import {
  cleanupTenants,
  createPropertyDirect,
  createTenantAdminUser,
  createTestTenant,
  TestTenant,
  TestUser
} from '../helpers/fixtures';

const DATABASE_URL_TEST = process.env.DATABASE_URL_TEST;
const HAS_TEST_DATABASE = Boolean(DATABASE_URL_TEST) && process.env.DATABASE_URL === DATABASE_URL_TEST;
const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

if (!HAS_TEST_DATABASE) {
  // eslint-disable-next-line no-console
  console.log(
    'DATABASE_URL_TEST absente (ou execution hors `npm run test:isolation`) : ' +
      'ledger-concurrence.test.ts est ignoree. Voir env.example et __tests__/helpers/run-isolation-tests.js.'
  );
}

const LOYER = 100_000;
/** Au-delà, la seconde transaction n'est ni bloquée ni finie : le test échoue plutôt que de passer à tort. */
const ATTENTE_MAX_MS = 10_000;

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Une session de la base attend-elle un verrou tenu par une autre ? */
async function uneSessionAttend(): Promise<boolean> {
  const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0`;
  return n > 0;
}

/**
 * Ouvre une transaction, y joue `debut`, lance `autre` en parallèle, attend
 * qu'il soit bloqué par un verrou (ou fini), puis joue `fin` et valide.
 *
 * Rend l'issue des deux — un interblocage est une promesse rejetée, d'un côté ou
 * de l'autre — et si `autre` a réellement attendu : sans attente, il n'y a pas eu
 * de croisement et le test ne prouverait rien.
 */
async function pendantQue(
  debut: (tx: PrismaTransactionClient) => Promise<unknown>,
  autre: () => Promise<unknown>,
  fin: (tx: PrismaTransactionClient) => Promise<unknown> = async () => undefined
) {
  let seconde: Promise<PromiseSettledResult<unknown>> | undefined;
  let aAttendu = false;
  const [premiere] = await Promise.allSettled([
    prisma.$transaction(
      async tx => {
        await debut(tx);
        let finie = false;
        seconde = Promise.allSettled([autre()]).then(([issue]) => {
          finie = true;
          return issue;
        });
        const limite = Date.now() + ATTENTE_MAX_MS;
        while (!finie && !(aAttendu = await uneSessionAttend())) {
          if (Date.now() > limite) throw new Error('La seconde transaction n’est ni bloquée ni finie.');
          await pause(25);
        }
        await fin(tx);
      },
      { timeout: 20_000 }
    )
  ]);
  const issues = [premiere, await seconde].map(i => (i?.status === 'rejected' ? String(i.reason) : 'ok'));
  return { issues, aAttendu };
}

/** Les deux gestes aboutissent, le second ayant attendu le premier. */
const L_UN_APRES_L_AUTRE = { issues: ['ok', 'ok'], aAttendu: true };

maybeDescribe('Comptes de tiers — concurrence sur base réelle', () => {
  jest.setTimeout(60_000);

  let tenant: TestTenant;
  let user: TestUser;
  const locataires: string[] = [];

  /** Un locataire, un bien en association (deux associés à 30 %), un bail actif. */
  async function nouveauBail() {
    const suffixe = randomUUID().slice(0, 8);
    const propertyId = await createPropertyDirect(tenant.id, `Bien ${suffixe}`);
    const association = await prisma.partnership.create({ data: { tenantId: tenant.id, label: `Assoc ${suffixe}` } });
    await prisma.property.update({
      where: { id: propertyId, tenantId: tenant.id },
      data: { partnershipId: association.id }
    });
    const associes: string[] = [];
    for (const nom of ['Awa', 'Koffi']) {
      const compte = await prisma.thirdPartyAccount.create({
        data: { tenantId: tenant.id, kind: 'PARTNER', label: `${nom} ${suffixe}` }
      });
      await prisma.partnershipShare.create({
        data: { partnershipId: association.id, partnerAccountId: compte.id, partnerName: nom, sharePercent: 30 }
      });
      associes.push(compte.id);
    }
    const locataire = await prisma.user.create({
      data: { email: `loc-${suffixe}@isolation-test.local`, fullName: `Locataire ${suffixe}`, globalRole: 'USER' }
    });
    locataires.push(locataire.id);
    const client = await prisma.tenantClient.create({
      data: { userId: locataire.id, tenantId: tenant.id, clientType: 'RENTER' }
    });
    const debut = new Date(Date.UTC(new Date().getUTCFullYear() - 1, 0, 1));
    const bail = await prisma.rentalLease.create({
      data: {
        tenant_id: tenant.id,
        property_id: propertyId,
        primary_renter_client_id: client.id,
        lease_number: `BAIL-${suffixe}`,
        status: 'ACTIVE',
        start_date: debut,
        rent_amount: LOYER,
        currency: 'XOF',
        created_by_user_id: user.id
      }
    });
    const compteLocataire = await prisma.$transaction(tx => getOrCreateTenantAccountTx(tx, tenant.id, client.id));
    return { bailId: bail.id, clientId: client.id, compteId: compteLocataire!.id, associes };
  }

  /** Échéance émise (créance et part des associés inscrites), `mois` mois après le mois courant. */
  async function echeanceEmise(bailId: string, mois: number) {
    const date = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + mois, 5));
    return prisma.$transaction(async tx => {
      const echeance = await tx.rentalInstallment.create({
        data: {
          tenant_id: tenant.id,
          lease_id: bailId,
          period_year: date.getUTCFullYear(),
          period_month: date.getUTCMonth() + 1,
          due_date: date,
          status: RentalInstallmentStatus.DUE,
          currency: 'XOF',
          amount_rent: LOYER
        }
      });
      await inscrireEcheanceFactureeTx(tx, tenant.id, echeance, RentalInstallmentStatus.DRAFT);
      return echeance.id;
    });
  }

  function paiement(
    bailId: string | null,
    clientId: string,
    amount: number,
    status: 'SUCCESS' | 'PENDING' = 'SUCCESS',
    db: PrismaTransactionClient = prisma
  ) {
    return db.rentalPayment.create({
      data: {
        tenant_id: tenant.id,
        lease_id: bailId,
        renter_client_id: clientId,
        method: 'CASH',
        status,
        currency: 'XOF',
        amount,
        idempotency_key: randomUUID(),
        succeeded_at: status === 'SUCCESS' ? new Date() : null
      }
    });
  }

  function mouvement(tx: PrismaTransactionClient, accountId: string, billed: number, sourceId: string = randomUUID()) {
    return appendThirdPartyMovementTx(tx, {
      accountId,
      tenantId: tenant.id,
      type: 'ADJUSTMENT',
      billed,
      label: 'Mouvement de test',
      sourceType: 'RENTAL_PAYMENT',
      sourceId
    });
  }

  function resilier(bailId: string) {
    const jour = new Date().toISOString().slice(0, 10);
    return terminateLease(tenant.id, bailId, { noticeDate: jour, effectiveDate: jour, initiatedBy: 'TENANT' }, user.id);
  }

  /** Le même verrou que l'affectation d'un règlement pose sur l'échéance qu'il solde. */
  const verrouEcheance = (tx: PrismaTransactionClient, id: string) =>
    tx.$queryRaw`SELECT id FROM rental_installments WHERE id = ${id}::uuid AND tenant_id = ${tenant.id} FOR UPDATE`;

  async function lireCompte(accountId: string) {
    const compte = await prisma.thirdPartyAccount.findFirstOrThrow({ where: { id: accountId, tenantId: tenant.id } });
    const mouvements = await prisma.thirdPartyMovement.findMany({ where: { accountId, tenantId: tenant.id } });
    return {
      solde: Number(compte.balance),
      somme: mouvements.reduce((total, m) => total + Number(m.debit ?? 0) - Number(m.credit ?? 0), 0),
      nombre: mouvements.length,
      soldesProgressifs: mouvements.map(m => Number(m.balanceAfter)).sort((a, b) => a - b)
    };
  }

  async function attendreComptesJustes(accountIds: string[]) {
    for (const id of accountIds) {
      const { solde, somme } = await lireCompte(id);
      expect(solde).toBe(somme);
    }
  }

  beforeAll(async () => {
    tenant = await createTestTenant('Grand livre concurrence');
    user = await createTenantAdminUser(tenant, 'ledger-concurrence');
  });

  afterAll(async () => {
    if (!tenant) return;
    const tenantId = tenant.id;
    await prisma.partnershipDistribution.deleteMany({ where: { tenantId } });
    await prisma.partnershipShare.deleteMany({ where: { partnership: { tenantId } } });
    await prisma.thirdPartyMovement.deleteMany({ where: { tenantId } });
    await cleanupTenants([tenantId]);
    await prisma.user.deleteMany({ where: { id: { in: [...locataires, user.id] } } });
    await prisma.$disconnect();
  });

  describe('solde', () => {
    it('additionne deux mouvements simultanés, soldes progressifs compris', async () => {
      const { compteId } = await nouveauBail();

      const resultat = await pendantQue(
        tx => mouvement(tx, compteId, 1_000),
        () => prisma.$transaction(tx => mouvement(tx, compteId, 500))
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await lireCompte(compteId)).toEqual({
        solde: 1_500,
        somme: 1_500,
        nombre: 2,
        soldesProgressifs: [1_000, 1_500]
      });
    });

    it('garde les deux règlements simultanés d’un locataire sur deux échéances', async () => {
      const { bailId, clientId, compteId } = await nouveauBail();
      const echeances = [await echeanceEmise(bailId, -2), await echeanceEmise(bailId, -1)];
      const paiements = [await paiement(bailId, clientId, 60_000), await paiement(bailId, clientId, 40_000)];
      const affecter = (tx: PrismaTransactionClient, i: number) =>
        allocatePaymentTx(tx, tenant.id, paiements[i].id, { installmentIds: [echeances[i]] }, user.id);

      const resultat = await pendantQue(
        tx => affecter(tx, 0),
        () => prisma.$transaction(tx => affecter(tx, 1))
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      const compte = await lireCompte(compteId);
      expect(compte.somme).toBe(2 * LOYER - 100_000);
      expect(compte.solde).toBe(compte.somme);
    });

    it('n’inscrit qu’une fois une même pièce envoyée deux fois en même temps', async () => {
      const { compteId } = await nouveauBail();
      const piece = randomUUID();

      const resultat = await pendantQue(
        tx => mouvement(tx, compteId, 1_000, piece),
        () => prisma.$transaction(tx => mouvement(tx, compteId, 1_000, piece))
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await lireCompte(compteId)).toMatchObject({ solde: 1_000, nombre: 1 });
    });

    it('ne fait pas attendre une écriture qui ne fait que désigner le compte', async () => {
      const { compteId } = await nouveauBail();

      const resultat = await pendantQue(
        tx => mouvement(tx, compteId, 1_000),
        // Même verrou que la clé étrangère d'une ligne de journal vers le compte.
        () => prisma.$executeRaw`SELECT id FROM third_party_accounts WHERE id = ${compteId}::uuid FOR KEY SHARE`
      );

      expect(resultat).toEqual({ issues: ['ok', 'ok'], aAttendu: false });
    });
  });

  describe('ordre des verrous', () => {
    it('la révision du loyer attend une émission en cours, sans interblocage', async () => {
      const { bailId, compteId, associes } = await nouveauBail();
      await echeanceEmise(bailId, 2);

      // Émission : le compte du locataire, puis celui d'un associé.
      const resultat = await pendantQue(
        tx => mouvement(tx, compteId, 1_000),
        () =>
          prisma.$transaction(tx =>
            repriceUnstartedInstallmentsTx(tx, { tenantId: tenant.id, leaseId: bailId, rent: 120_000, charges: 0 })
          ),
        tx => mouvement(tx, associes[1], 300)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      await attendreComptesJustes([compteId, ...associes]);
      expect((await lireCompte(compteId)).solde).toBe(121_000);
    });

    // Un règlement verrouille son échéance, puis le compte du locataire et celui des associés.
    it.each<[string, (bailId: string) => Promise<unknown>]>([
      [
        'la révision du loyer',
        bailId =>
          prisma.$transaction(tx =>
            repriceUnstartedInstallmentsTx(tx, { tenantId: tenant.id, leaseId: bailId, rent: 120_000, charges: 0 })
          )
      ],
      ['la résiliation', bailId => resilier(bailId)],
      ['la suppression des échéances', bailId => deleteAllInstallments(tenant.id, bailId, user.id)]
    ])('%s attend un règlement en cours, sans interblocage', async (_nom, geste) => {
      const { bailId, compteId, associes } = await nouveauBail();
      const ids = [await echeanceEmise(bailId, 2), await echeanceEmise(bailId, 3), await echeanceEmise(bailId, 4)];

      const resultat = await pendantQue(
        tx => verrouEcheance(tx, ids[2]),
        () => geste(bailId),
        async tx => {
          await mouvement(tx, compteId, 1_000);
          await mouvement(tx, associes[0], 300);
        }
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      await attendreComptesJustes([compteId, ...associes]);
    });

    it('la résiliation attend un paiement en ligne confirmé puis affecté, sans interblocage', async () => {
      const { bailId, clientId, compteId, associes } = await nouveauBail();
      const id = await echeanceEmise(bailId, 2);
      const enAttente = await paiement(bailId, clientId, LOYER, 'PENDING');

      // Même enchaînement que la confirmation d'un paiement en ligne ou d'un prélèvement.
      const resultat = await pendantQue(
        tx => updatePaymentStatusTx(tx, tenant.id, enAttente.id, 'SUCCESS'),
        () => resilier(bailId),
        tx => allocatePaymentTx(tx, tenant.id, enAttente.id, { installmentIds: [id] }, user.id)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      await attendreComptesJustes([compteId, ...associes]);
      // Réglée entre-temps : la résiliation ne l'annule pas.
      const echeance = await prisma.rentalInstallment.findFirstOrThrow({ where: { id, tenant_id: tenant.id } });
      expect(echeance.status).toBe('PAID');
    });

    it('la résiliation attend une modification du bail en cours, sans interblocage', async () => {
      const { bailId } = await nouveauBail();
      const id = await echeanceEmise(bailId, 2);

      // Révision ou fiche du bail : le bail, puis ses échéances.
      const resultat = await pendantQue(
        tx => tx.rentalLease.update({ where: { id: bailId, tenant_id: tenant.id }, data: { notes: 'Révision' } }),
        () => resilier(bailId),
        tx => verrouEcheance(tx, id)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
    });

    it('la suppression du bail attend un règlement en cours, sans interblocage', async () => {
      const { bailId, compteId, associes } = await nouveauBail();
      const id = await echeanceEmise(bailId, 2);

      const resultat = await pendantQue(
        tx => verrouEcheance(tx, id),
        () => deleteLease(tenant.id, bailId, user.id),
        tx => mouvement(tx, associes[0], 300)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      await attendreComptesJustes([compteId, ...associes]);
    });
  });

  describe('avances imputées par la campagne de facturation', () => {
    const AVANCE = 60_000;
    const periode = { periodYear: new Date().getUTCFullYear(), periodMonth: new Date().getUTCMonth() + 1 };
    const echeanceDuMois = (bailId: string) => ({
      tenant_id: tenant.id,
      lease_id: bailId,
      period_year: periode.periodYear,
      period_month: periode.periodMonth
    });

    /** Un bail seul actif de l'agence : la campagne ne facture que lui. */
    async function bailAFacturer() {
      const bail = await nouveauBail();
      await prisma.rentalLease.updateMany({
        where: { tenant_id: tenant.id, id: { not: bail.bailId } },
        data: { status: 'SUSPENDED' }
      });
      return bail;
    }

    /** Avance encaissée et portée au compte, comme à la saisie d'un règlement. */
    async function avanceEncaissee(bailId: string, clientId: string, montant = AVANCE) {
      const regle = await paiement(bailId, clientId, montant, 'PENDING');
      await prisma.$transaction(tx => updatePaymentStatusTx(tx, tenant.id, regle.id, 'SUCCESS'));
      return regle.id;
    }

    /** Une émission en échec est isolée dans `summary.failed` : la relever, un interblocage passerait inaperçu. */
    async function campagne() {
      const { summary } = await runRentBilling(tenant.id, periode, user.id);
      if (summary?.failed?.length) throw new Error(JSON.stringify(summary.failed));
    }

    /** Ce qui a été pris sur un règlement : loyers et dépôt de garantie. */
    async function pris(paymentId: string) {
      const ou = { payment_id: paymentId, tenant_id: tenant.id };
      const [affectations, depots] = await Promise.all([
        prisma.rentalPaymentAllocation.findMany({ where: ou }),
        prisma.rentalDepositMovement.findMany({ where: ou })
      ]);
      return [...affectations, ...depots].reduce((total, l) => total + Number(l.amount), 0);
    }

    const verrouPaiement = (tx: PrismaTransactionClient, id: string) =>
      tx.$queryRaw`SELECT id FROM rental_payments WHERE id = ${id}::uuid AND tenant_id = ${tenant.id} FOR UPDATE`;

    it('attend une affectation qui commence, sans interblocage ni double imputation', async () => {
      const { bailId, clientId, compteId, associes } = await bailAFacturer();
      const ancienne = await echeanceEmise(bailId, -1);
      const avance = await avanceEncaissee(bailId, clientId);

      // L'affectation tient le paiement, pas encore le compte.
      const resultat = await pendantQue(
        tx => verrouPaiement(tx, avance),
        campagne,
        tx => allocatePaymentTx(tx, tenant.id, avance, { installmentIds: [ancienne] }, user.id)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await pris(avance)).toBe(AVANCE);
      await attendreComptesJustes([compteId, ...associes]);
    });

    // Vrai aussi sans le verrou des règlements : l'affectation tient déjà le compte, la campagne l'y attend.
    it('n’impute que le reliquat laissé par une affectation déjà écrite, non validée', async () => {
      const { bailId, clientId, compteId, associes } = await bailAFacturer();
      const ancienne = await echeanceEmise(bailId, -1);
      const avance = await avanceEncaissee(bailId, clientId);

      const resultat = await pendantQue(
        tx =>
          allocatePaymentTx(
            tx,
            tenant.id,
            avance,
            { installmentIds: [ancienne], amounts: { [ancienne]: 45_000 } },
            user.id
          ),
        campagne
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await pris(avance)).toBe(AVANCE);
      const duMois = await prisma.rentalInstallment.findFirstOrThrow({ where: echeanceDuMois(bailId) });
      expect(Number(duMois.amount_paid)).toBe(15_000);
      await attendreComptesJustes([compteId, ...associes]);
    });

    it('n’impute pas une avance en train de devenir un dépôt de garantie', async () => {
      const { bailId, clientId, compteId, associes } = await bailAFacturer();
      const avance = await avanceEncaissee(bailId, clientId);
      const depot = await prisma.rentalSecurityDeposit.create({
        data: { tenant_id: tenant.id, lease_id: bailId, currency: 'XOF', target_amount: AVANCE }
      });

      // Mêmes écritures, dans le même ordre, que l'encaissement d'un dépôt (`createDepositMovement`).
      const resultat = await pendantQue(
        tx =>
          tx.rentalDepositMovement.create({
            data: {
              tenant_id: tenant.id,
              deposit_id: depot.id,
              type: 'COLLECT',
              currency: 'XOF',
              amount: AVANCE,
              payment_id: avance
            }
          }),
        campagne,
        tx => retirerAvanceDuDepotTx(tx, tenant.id, avance)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await pris(avance)).toBe(AVANCE);
      await attendreComptesJustes([compteId, ...associes]);
    });

    it('n’impute pas un règlement en cours d’annulation', async () => {
      const { bailId, clientId } = await bailAFacturer();
      // Encaissé avant le grand livre : l'annuler n'écrit rien au compte, dont le verrou ne protège pas.
      const ancien = await paiement(bailId, clientId, AVANCE);

      const resultat = await pendantQue(tx => updatePaymentStatusTx(tx, tenant.id, ancien.id, 'CANCELED'), campagne);

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await pris(ancien.id)).toBe(0);
      const duMois = await prisma.rentalInstallment.findFirstOrThrow({ where: echeanceDuMois(bailId) });
      expect(Number(duMois.amount_paid)).toBe(0);
    });

    it('ne reprend pas une échéance en Brouillon qu’un paiement en ligne est en train de solder', async () => {
      const { bailId, clientId, compteId, associes } = await bailAFacturer();
      const brouillon = await prisma.rentalInstallment.create({
        data: { ...echeanceDuMois(bailId), due_date: new Date(), status: 'DRAFT', currency: 'XOF', amount_rent: LOYER }
      });
      const avance = await avanceEncaissee(bailId, clientId);
      const enLigne = await paiement(bailId, clientId, LOYER, 'PENDING');

      const resultat = await pendantQue(
        tx => updatePaymentStatusTx(tx, tenant.id, enLigne.id, 'SUCCESS'),
        campagne,
        tx => allocatePaymentTx(tx, tenant.id, enLigne.id, { installmentIds: [brouillon.id] }, user.id)
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
      expect(await pris(avance)).toBe(0);
      const soldee = await prisma.rentalInstallment.findFirstOrThrow({
        where: { id: brouillon.id, tenant_id: tenant.id }
      });
      expect({ statut: soldee.status, regle: Number(soldee.amount_paid) }).toEqual({ statut: 'PAID', regle: LOYER });
      await attendreComptesJustes([compteId, ...associes]);
    });
  });

  // Le contrôle « aucun paiement » se joue avant l'attente du verrou : il ne voit
  // pas le règlement en cours. Sans second contrôle, la suppression emporte
  // l'affectation en cascade et le paiement redevient affectable.
  describe('suppression face à un règlement encore invisible', () => {
    /** Rien n'a été supprimé ni contre-passé. */
    async function attendreRienDeSupprime(bailId: string, echeanceId: string, comptes: string[]) {
      const echeance = await prisma.rentalInstallment.findFirst({ where: { id: echeanceId, tenant_id: tenant.id } });
      expect(echeance?.lease_id).toBe(bailId);
      expect(
        await prisma.thirdPartyMovement.count({
          where: { tenantId: tenant.id, accountId: { in: comptes }, type: 'VOID' }
        })
      ).toBe(0);
      await attendreComptesJustes(comptes);
    }

    it.each<[string, (bailId: string) => Promise<unknown>, string]>([
      [
        'des échéances',
        bailId => deleteAllInstallments(tenant.id, bailId, user.id),
        'ConflictError: Impossible de supprimer les échéances : certaines échéances ont des paiements alloués.'
      ],
      [
        'du bail',
        bailId => deleteLease(tenant.id, bailId, user.id),
        'BadRequestError: Impossible de supprimer le bail : certaines échéances ont des paiements alloués.'
      ]
    ])('la suppression %s est refusée quand une échéance vient d’être réglée', async (_nom, supprimer, refus) => {
      const { bailId, clientId, compteId, associes } = await nouveauBail();
      const id = await echeanceEmise(bailId, 2);
      // Encaissé hors bail, puis rattaché dans la transaction : seule l'affectation peut arrêter la suppression.
      const regle = await paiement(null, clientId, 60_000);

      const resultat = await pendantQue(
        async tx => {
          await tx.rentalPayment.update({ where: { id: regle.id, tenant_id: tenant.id }, data: { lease_id: bailId } });
          await allocatePaymentTx(tx, tenant.id, regle.id, { installmentIds: [id] }, user.id);
        },
        () => supprimer(bailId)
      );

      expect(resultat).toEqual({ issues: ['ok', expect.stringContaining(refus)], aAttendu: true });
      const affectations = await prisma.rentalPaymentAllocation.findMany({
        where: { payment_id: regle.id, tenant_id: tenant.id }
      });
      expect(affectations.map(a => [a.installment_id, Number(a.amount)])).toEqual([[id, 60_000]]);
      await attendreRienDeSupprime(bailId, id, [compteId, ...associes]);
      expect((await lireCompte(compteId)).solde).toBe(LOYER - 60_000);
    });

    it('la suppression du bail est refusée quand un paiement non affecté vient d’y être enregistré', async () => {
      const { bailId, clientId, compteId, associes } = await nouveauBail();
      const id = await echeanceEmise(bailId, 2);
      let paiementId = '';

      // Même enchaînement que `createPayment` : le paiement, puis le compte du locataire.
      const resultat = await pendantQue(
        async tx => {
          paiementId = (await paiement(bailId, clientId, 60_000, 'SUCCESS', tx)).id;
        },
        () => deleteLease(tenant.id, bailId, user.id),
        tx => mouvement(tx, compteId, 1_000)
      );

      expect(resultat).toEqual({
        issues: [
          'ok',
          expect.stringContaining('BadRequestError: Impossible de supprimer le bail : des paiements y sont')
        ],
        aAttendu: true
      });
      const enregistre = await prisma.rentalPayment.findFirst({ where: { id: paiementId, tenant_id: tenant.id } });
      expect(enregistre?.lease_id).toBe(bailId);
      await attendreRienDeSupprime(bailId, id, [compteId, ...associes]);
    });
  });

  describe('dépôt de garantie', () => {
    const DEPOT = 60_000;

    const nouveauDepot = (bailId: string) =>
      prisma.rentalSecurityDeposit.create({
        data: { tenant_id: tenant.id, lease_id: bailId, currency: 'XOF', target_amount: DEPOT }
      });

    /** Le vrai service, celui de l'écran. */
    const mouvementDepot = (depotId: string, type: 'COLLECT' | 'REFUND', paymentId: string) =>
      createDepositMovement(tenant.id, depotId, type, DEPOT, paymentId, undefined, undefined, user.id);

    it('refuse d’encaisser un règlement qu’une affectation non validée vient de prendre', async () => {
      const { bailId, clientId, compteId, associes } = await nouveauBail();
      const id = await echeanceEmise(bailId, -1);
      const regle = await paiement(bailId, clientId, DEPOT);
      const depot = await nouveauDepot(bailId);

      const resultat = await pendantQue(
        tx => allocatePaymentTx(tx, tenant.id, regle.id, { installmentIds: [id] }, user.id),
        () => mouvementDepot(depot.id, 'COLLECT', regle.id)
      );

      expect(resultat).toEqual({
        issues: ['ok', expect.stringContaining("ConflictError: Ce paiement n'est plus assez disponible")],
        aAttendu: true
      });
      expect(await prisma.rentalDepositMovement.count({ where: { deposit_id: depot.id, tenant_id: tenant.id } })).toBe(
        0
      );
      await attendreComptesJustes([compteId, ...associes]);
    });

    it('la restitution attend l’annulation du règlement qui a financé le dépôt, sans interblocage', async () => {
      const { bailId, clientId } = await nouveauBail();
      const regle = await paiement(bailId, clientId, DEPOT);
      const depot = await nouveauDepot(bailId);
      await mouvementDepot(depot.id, 'COLLECT', regle.id);

      // L'annulation tient le paiement, puis défait la collecte et met le dépôt à jour.
      const resultat = await pendantQue(
        tx => tx.$queryRaw`SELECT id FROM rental_payments WHERE id = ${regle.id}::uuid FOR UPDATE`,
        () => mouvementDepot(depot.id, 'REFUND', regle.id),
        tx => updatePaymentStatusTx(tx, tenant.id, regle.id, 'CANCELED')
      );

      expect(resultat).toEqual({
        issues: ['ok', expect.stringMatching(/^(BadRequest|Conflict)Error: /)],
        aAttendu: true
      });
      const relu = await prisma.rentalSecurityDeposit.findFirstOrThrow({
        where: { id: depot.id, tenant_id: tenant.id }
      });
      expect([Number(relu.collected_amount), Number(relu.refunded_amount)]).toEqual([0, 0]);
    });

    it('l’annulation du règlement est refusée quand son dépôt vient d’être restitué', async () => {
      const { bailId, clientId } = await nouveauBail();
      const regle = await paiement(bailId, clientId, DEPOT);
      const depot = await nouveauDepot(bailId);
      await mouvementDepot(depot.id, 'COLLECT', regle.id);

      // Restitution sans paiement désigné, comme à l'écran : seul le dépôt est verrouillé.
      const resultat = await pendantQue(
        async tx => {
          await tx.$queryRaw`SELECT id FROM rental_security_deposits WHERE id = ${depot.id}::uuid FOR UPDATE`;
          await tx.rentalDepositMovement.create({
            data: { tenant_id: tenant.id, deposit_id: depot.id, type: 'REFUND', currency: 'XOF', amount: DEPOT }
          });
        },
        () => prisma.$transaction(tx => updatePaymentStatusTx(tx, tenant.id, regle.id, 'CANCELED'))
      );

      expect(resultat).toEqual({ issues: ['ok', expect.stringMatching(/^ConflictError: /)], aAttendu: true });
      const relu = await prisma.rentalPayment.findFirstOrThrow({ where: { id: regle.id, tenant_id: tenant.id } });
      expect(relu.status).toBe('SUCCESS');
    });

    it('la suppression du bail est refusée quand un dépôt vient d’être encaissé', async () => {
      const { bailId, clientId } = await nouveauBail();
      // Règlement sans bail : seul le mouvement de dépôt peut arrêter la suppression.
      const regle = await paiement(null, clientId, DEPOT);
      const depot = await nouveauDepot(bailId);

      const resultat = await pendantQue(
        async tx => {
          await tx.$queryRaw`SELECT id FROM rental_security_deposits WHERE id = ${depot.id}::uuid FOR UPDATE`;
          await tx.rentalDepositMovement.create({
            data: {
              tenant_id: tenant.id,
              deposit_id: depot.id,
              type: 'COLLECT',
              currency: 'XOF',
              amount: DEPOT,
              payment_id: regle.id
            }
          });
        },
        () => deleteLease(tenant.id, bailId, user.id)
      );

      expect(resultat).toEqual({ issues: ['ok', expect.stringMatching(/^BadRequestError: /)], aAttendu: true });
      expect(await prisma.rentalDepositMovement.count({ where: { deposit_id: depot.id, tenant_id: tenant.id } })).toBe(
        1
      );
    });

    it('la suppression du bail attend une modification de son dépôt, sans interblocage', async () => {
      const { bailId } = await nouveauBail();
      await nouveauDepot(bailId);

      // Fiche du bail (`updateLease`) : le dépôt suit le montant du bail, puis le bail.
      const resultat = await pendantQue(
        tx =>
          tx.rentalSecurityDeposit.updateMany({
            where: { lease_id: bailId, tenant_id: tenant.id },
            data: { target_amount: 70_000 }
          }),
        () => deleteLease(tenant.id, bailId, user.id),
        tx => tx.rentalLease.update({ where: { id: bailId, tenant_id: tenant.id }, data: { notes: 'Dépôt relevé' } })
      );

      expect(resultat).toEqual(L_UN_APRES_L_AUTRE);
    });
  });

  // Ces règlements naissent dans la transaction qui verrouille ensuite l'échéance : créés
  // avant ce verrou, ils tenaient le bail (clé étrangère) face à une suppression en cours.
  describe('règlement créé pendant la suppression du bail', () => {
    /** Les verrous de la suppression, puis la suppression elle-même. */
    const supprimerPendant = (bailId: string, autre: () => Promise<unknown>) =>
      pendantQue(
        tx => lockLeaseAndInstallmentsTx(tx, tenant.id, bailId),
        autre,
        async tx => {
          await lockLeaseForDeletionTx(tx, tenant.id, bailId);
          await tx.rentalLease.delete({ where: { id: bailId, tenant_id: tenant.id } });
        }
      );

    it('la déclaration approuvée attend, puis constate que le bail n’existe plus', async () => {
      const { bailId, clientId } = await nouveauBail();
      const declaration = await prisma.rentalPaymentDeclaration.create({
        data: {
          tenant_id: tenant.id,
          lease_id: bailId,
          installment_id: await echeanceEmise(bailId, 2),
          declared_by: clientId,
          payment_method: 'CASH',
          amount: LOYER,
          payment_date: new Date()
        }
      });

      const resultat = await supprimerPendant(bailId, () =>
        approvePaymentDeclaration(tenant.id, declaration.id, user.id)
      );

      expect(resultat).toEqual({ issues: ['ok', expect.stringMatching(/^ConflictError: /)], aAttendu: true });
      expect(await prisma.rentalPayment.count({ where: { tenant_id: tenant.id, renter_client_id: clientId } })).toBe(0);
    });

    it('le prélèvement constaté attend, puis constate que le bail n’existe plus', async () => {
      const { bailId, clientId } = await nouveauBail();
      const ligne = {
        id: randomUUID(),
        leaseId: bailId,
        installmentId: await echeanceEmise(bailId, 2),
        amount: LOYER,
        reference: 'PRLV-TEST',
        treasuryAccountId: null
      } as unknown as Parameters<typeof rentalCollector.settleTx>[2];

      const resultat = await supprimerPendant(bailId, () =>
        prisma.$transaction(tx =>
          rentalCollector.settleTx(
            tx as unknown as Parameters<typeof rentalCollector.settleTx>[0],
            { tenantId: tenant.id, actorUserId: user.id, now: new Date() },
            ligne,
            new Date()
          )
        )
      );

      expect(resultat).toEqual({ issues: ['ok', expect.stringMatching(/^NotFoundError: /)], aAttendu: true });
      expect(await prisma.rentalPayment.count({ where: { tenant_id: tenant.id, renter_client_id: clientId } })).toBe(0);
    });
  });
});
