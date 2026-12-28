/**
 * Isolation de la couche de vues de lecture de l'assistant (schema `assistant_read`),
 * sur une vraie base PostgreSQL DEDIEE aux tests (meme garde que isolation.test.ts :
 * `DATABASE_URL` doit egaler `DATABASE_URL_TEST`, sinon la suite est ignoree).
 *
 * La preparation applique le SQL GENERE par le registre (pas la migration), et se
 * rejoue : elle remplace toutes les vues du schema. Le role
 * `immotopia_assistant_reader` est global au serveur : il est cree s'il manque,
 * jamais supprime et son mot de passe n'est jamais change.
 *
 * Les controles bouclent sur TOUTES les vues de `dataRegistry.entities` : une vue
 * ajoutee est au minimum lue « sans agence » (zero ligne), et la preuve croisee
 * A/B s'applique des qu'elle rend des lignes. Les vues de `MUST_HAVE_ROWS`
 * doivent en rendre.
 */
import { randomUUID } from 'crypto';
import { Prisma, PrismaClient, PropertyOwnershipType, PropertyType } from '@prisma/client';
import { env } from '../../src/config/env';
import { readAssistantSql } from '../../src/lib/ai/assistant-sql-reader';
import { ASSISTANT_ROLE, generateViewSql } from '../../src/lib/ai/data-layer/generate-views';
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';
import type { DataEntity } from '../../src/lib/ai/data-layer/types';
import { computeInstallmentStatus } from '../../src/lib/finance/installment-status';
import { packPaymentMethod } from '../../src/lib/finance/supplier-payment-method';
import { prisma } from '../../src/utils/database';
import { connectReader, execute as executeAs, prepareReader } from '../helpers/assistant-reader';
import {
  cleanupTenants,
  createContactDirect,
  createRentalFixtureDirect,
  createTestTenant,
  TestTenant
} from '../helpers/fixtures';

const HAS_TEST_DATABASE =
  Boolean(process.env.DATABASE_URL_TEST) && process.env.DATABASE_URL === process.env.DATABASE_URL_TEST;
const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

/** Vrai quand le role n'a pas pu se connecter lui-meme : voir `connectReader`. */
let assumedRole = false;

/** Vrai, avec un message visible, quand le test exige la vraie connexion du role et qu'elle est impossible. */
function skippedWithoutReader(): boolean {
  if (!assumedRole) return false;
  // eslint-disable-next-line no-console
  console.warn(
    `TEST IGNORE : ${expect.getState().currentTestName}\nLe role ${ASSISTANT_ROLE} a un autre mot de passe que celui de ` +
      'la fixture sur ce serveur : readAssistantSql n’est pas eprouve ici. Il l’est en CI.'
  );
  return true;
}

/** Vues pivot et location : la preuve croisee A/B est obligatoire. */
const MUST_HAVE_ROWS = [
  'agency_members',
  'clients',
  'contacts',
  'properties',
  'rental_allocations',
  'rental_co_renters',
  'rental_deposit_movements',
  'rental_deposits',
  'rental_documents',
  'rental_inspections',
  'rental_installment_items',
  'rental_installments',
  'rental_lease_events',
  'rental_leases',
  'rental_management_terms',
  'rental_online_payments',
  'rental_payment_declarations',
  'rental_payments',
  'rental_penalties',
  'rental_penalty_rules',
  'rental_receipts',
  'rental_refunds',
  'rental_reminders',
  'rental_withholdings'
];

type Row = Record<string, unknown>;

const execute = (statement: string) => executeAs(prisma, statement);
const prepare = () => prepareReader(prisma);

interface Agency {
  tenant: TestTenant;
  marker: string;
  /** Tous les identifiants crees pour cette agence. */
  ids: Set<string>;
  currency: 'XOF' | 'EUR';
  /** Montant des paiements de l'agence : `rental_receipts` n'a pas d'identifiant. */
  amount: number;
  userId: string;
  propertyId: string;
  renterId: string;
  ownerId: string;
  leaseId: string;
  installmentId: string;
  paymentId: string;
  depositId: string;
}

const userIds: string[] = [];
const orphanPropertyIds: string[] = [];

async function createUser(fullName: string): Promise<string> {
  const user = await prisma.user.create({
    data: {
      email: `${randomUUID()}@views-isolation-test.local`,
      passwordHash: null,
      fullName,
      globalRole: 'USER',
      isActive: true
    }
  });
  userIds.push(user.id);
  return user.id;
}

/** Une chaine locative complete : au moins une ligne par vue pivot et location. */
async function createAgency(marker: string, currency: 'XOF' | 'EUR', amount: number): Promise<Agency> {
  const tenant = await createTestTenant(`Vues-${marker}`);
  const userId = await createUser(`Membre ${marker}`);
  const membership = await prisma.membership.create({ data: { userId, tenantId: tenant.id, status: 'ACTIVE' } });
  const fixture = await createRentalFixtureDirect(tenant.id, userId, marker);
  const lease = await prisma.rentalLease.findFirstOrThrow({ where: { id: fixture.leaseId, tenant_id: tenant.id } });
  userIds.push(
    (
      await prisma.tenantClient.findFirstOrThrow({
        where: { id: lease.primary_renter_client_id, tenantId: tenant.id },
        select: { userId: true }
      })
    ).userId
  );
  const owner = await prisma.tenantClient.create({
    data: { userId: await createUser(`Proprietaire ${marker}`), tenantId: tenant.id, clientType: 'OWNER' }
  });
  const coRenter = await prisma.tenantClient.create({
    data: { userId: await createUser(`Colocataire ${marker}`), tenantId: tenant.id, clientType: 'RENTER' }
  });
  const contactId = await createContactDirect(tenant.id, marker);

  const tenant_id = tenant.id;
  const tenantId = tenant.id;
  const leaseId = lease.id;
  const installmentId = fixture.installmentId;
  const paymentId = fixture.paymentId;
  const at = new Date('2026-01-04T10:00:00.000Z');
  await prisma.rentalLease.update({
    where: { id: leaseId, tenant_id },
    data: { owner_client_id: owner.id, currency, rent_amount: amount }
  });
  await prisma.rentalInstallment.update({
    where: { id: installmentId, tenant_id },
    data: { currency, amount_rent: amount, amount_paid: amount }
  });
  await prisma.rentalPayment.update({
    where: { id: paymentId, tenant_id },
    data: { currency, amount, succeeded_at: at, renter_client_id: lease.primary_renter_client_id }
  });
  const rows = [
    await prisma.rentalLeaseCoRenter.create({ data: { tenant_id, lease_id: leaseId, renter_client_id: coRenter.id } }),
    await prisma.rentalInstallmentItem.create({
      data: {
        tenant_id,
        installment_id: installmentId,
        charge_type: 'RENT',
        label: `Ligne ${marker}`,
        amount,
        currency
      }
    }),
    await prisma.onlinePaymentCheckout.create({
      data: {
        tenantId,
        paymentId,
        leaseId,
        renterClientId: lease.primary_renter_client_id,
        provider: 'PAYSECUREHUB',
        mode: 'SIMULATOR',
        codePaiement: `CODE-${marker}-${randomUUID()}`,
        amount,
        currency
      }
    }),
    await prisma.rentalRefund.create({ data: { tenant_id, payment_id: paymentId, amount, currency } }),
    await prisma.rentalPenalty.create({
      data: {
        tenant_id,
        installment_id: installmentId,
        days_late: 3,
        mode: 'FIXED_AMOUNT',
        amount,
        currency,
        override_reason: `Motif ${marker}`
      }
    }),
    await prisma.rentalPenaltyRule.create({ data: { tenant_id } }),
    await prisma.rentalPaymentReminder.create({
      data: {
        tenant_id,
        installment_id: installmentId,
        lease_id: leaseId,
        level: 1,
        channel: 'EMAIL',
        status: 'SENT',
        sent_by: userId,
        sent_at: at
      }
    }),
    await prisma.rentalPaymentDeclaration.create({
      data: {
        tenant_id,
        lease_id: leaseId,
        installment_id: installmentId,
        declared_by: lease.primary_renter_client_id,
        amount,
        payment_date: at,
        payment_method: 'CASH',
        reviewed_by: userId
      }
    }),
    await prisma.leaseEvent.create({
      data: {
        tenantId,
        leaseId,
        type: 'REVISION',
        effectiveDate: at,
        newRent: amount,
        summary: `Revision ${marker}`,
        createdByUserId: userId
      }
    }),
    await prisma.leaseInspection.create({
      data: {
        tenantId,
        leaseId,
        type: 'ENTRY',
        inspectionDate: at,
        generalComment: `Constat ${marker}`,
        finalizedByUserId: userId
      }
    }),
    await prisma.leaseManagementTerms.create({ data: { tenantId, leaseId, agentUserId: userId } }),
    await prisma.rentWithholding.create({
      data: {
        tenantId,
        allocationId: randomUUID(),
        ownerClientId: owner.id,
        leaseId,
        propertyId: fixture.propertyId,
        collectedAt: at,
        taxStatus: 'INDIVIDUAL',
        baseAmount: amount,
        rate: 10,
        amount: amount / 10
      }
    })
  ];
  const deposit = await prisma.rentalSecurityDeposit.create({
    data: { tenant_id, lease_id: leaseId, target_amount: amount, currency }
  });
  const movement = await prisma.rentalDepositMovement.create({
    data: { tenant_id, deposit_id: deposit.id, type: 'COLLECT', amount, currency, payment_id: paymentId }
  });
  const allocation = await prisma.rentalPaymentAllocation.findFirstOrThrow({
    where: { tenant_id, payment_id: paymentId }
  });

  return {
    tenant,
    marker,
    currency,
    amount,
    userId,
    propertyId: fixture.propertyId,
    renterId: lease.primary_renter_client_id,
    ownerId: owner.id,
    leaseId,
    installmentId,
    paymentId,
    depositId: deposit.id,
    ids: new Set([
      tenant.id,
      userId,
      membership.id,
      fixture.propertyId,
      lease.primary_renter_client_id,
      owner.id,
      coRenter.id,
      contactId,
      leaseId,
      installmentId,
      paymentId,
      fixture.documentId,
      allocation.id,
      deposit.id,
      movement.id,
      ...rows.map(row => row.id)
    ])
  };
}

/** Lignes d'une agence qui pointent vers des objets d'une autre : la base les accepte. */
async function createCrossReferences(owner: Agency, foreign: Agency, orphanPropertyId: string) {
  const tenant_id = owner.tenant.id;
  const tenantId = owner.tenant.id;
  const at = new Date('2026-02-04T10:00:00.000Z');
  const newLease = (property_id: string) =>
    prisma.rentalLease.create({
      data: {
        tenant_id,
        property_id,
        primary_renter_client_id: foreign.renterId,
        owner_client_id: foreign.ownerId,
        lease_number: `CROISE-${owner.marker}-${randomUUID()}`,
        start_date: at,
        rent_amount: 1,
        created_by_user_id: owner.userId
      }
    });
  const lease = await newLease(foreign.propertyId);
  const orphanLease = await newLease(orphanPropertyId);
  const installment = await prisma.rentalInstallment.create({
    data: {
      tenant_id,
      lease_id: foreign.leaseId,
      period_year: 2031,
      period_month: 2,
      due_date: at,
      status: 'DUE',
      amount_rent: 1
    }
  });
  const payment = await prisma.rentalPayment.create({
    data: {
      tenant_id,
      lease_id: foreign.leaseId,
      renter_client_id: foreign.renterId,
      method: 'CASH',
      amount: 1,
      idempotency_key: randomUUID()
    }
  });
  // Le couple (paiement, echeance) est unique : un seul des deux cotes est etranger a chaque fois.
  await prisma.rentalPaymentAllocation.createMany({
    data: [
      { tenant_id, payment_id: payment.id, installment_id: foreign.installmentId, amount: 1 },
      { tenant_id, payment_id: foreign.paymentId, installment_id: installment.id, amount: 1 }
    ]
  });
  await prisma.rentalLeaseCoRenter.create({
    data: { tenant_id, lease_id: foreign.leaseId, renter_client_id: foreign.ownerId }
  });
  await prisma.rentalInstallmentItem.create({
    data: {
      tenant_id,
      installment_id: foreign.installmentId,
      charge_type: 'OTHER',
      label: `Ligne croisee ${owner.marker}`,
      amount: 1
    }
  });
  await prisma.onlinePaymentCheckout.create({
    data: {
      tenantId,
      paymentId: payment.id,
      leaseId: foreign.leaseId,
      renterClientId: foreign.renterId,
      provider: 'PAYSECUREHUB',
      mode: 'SIMULATOR',
      codePaiement: `CROISE-${randomUUID()}`,
      amount: 1
    }
  });
  await prisma.rentalRefund.create({ data: { tenant_id, payment_id: foreign.paymentId, amount: 1 } });
  await prisma.rentalPenalty.create({
    data: { tenant_id, installment_id: foreign.installmentId, days_late: 1, mode: 'FIXED_AMOUNT', amount: 1 }
  });
  await prisma.rentalPaymentReminder.create({
    data: {
      tenant_id,
      installment_id: foreign.installmentId,
      lease_id: foreign.leaseId,
      level: 2,
      channel: 'SMS',
      status: 'SENT',
      sent_by: foreign.userId,
      sent_at: at
    }
  });
  await prisma.rentalPaymentDeclaration.create({
    data: {
      tenant_id,
      lease_id: foreign.leaseId,
      installment_id: foreign.installmentId,
      declared_by: foreign.renterId,
      amount: 1,
      payment_date: at,
      payment_method: 'CASH',
      reviewed_by: foreign.userId
    }
  });
  await prisma.leaseEvent.create({
    data: { tenantId, leaseId: foreign.leaseId, type: 'AMENDMENT', effectiveDate: at, createdByUserId: foreign.userId }
  });
  await prisma.leaseInspection.create({
    data: { tenantId, leaseId: foreign.leaseId, type: 'EXIT', inspectionDate: at, finalizedByUserId: foreign.userId }
  });
  await prisma.leaseManagementTerms.create({ data: { tenantId, leaseId: lease.id, agentUserId: foreign.userId } });
  await prisma.rentalDepositMovement.create({
    data: { tenant_id, deposit_id: foreign.depositId, type: 'HOLD', amount: 1 }
  });
  await prisma.rentalDocument.create({
    data: {
      tenant_id,
      type: 'OTHER',
      lease_id: foreign.leaseId,
      installment_id: foreign.installmentId,
      payment_id: foreign.paymentId,
      document_number: `CROISE-${randomUUID()}`,
      created_by_user_id: owner.userId
    }
  });
  return { leaseId: lease.id, orphanLeaseId: orphanLease.id };
}

/** Enfants d'abord, pour les deux agences : des lignes de l'une pointent vers l'autre. */
async function deleteCrossableRows(tenantIds: string[]): Promise<void> {
  const snake = { tenant_id: { in: tenantIds } };
  const camel = { tenantId: { in: tenantIds } };
  await prisma.rentalDocument.deleteMany({ where: snake });
  await prisma.rentalPaymentReminder.deleteMany({ where: snake });
  await prisma.rentalPaymentDeclaration.deleteMany({ where: snake });
  await prisma.rentalDepositMovement.deleteMany({ where: snake });
  await prisma.rentalPaymentAllocation.deleteMany({ where: snake });
  await prisma.rentalRefund.deleteMany({ where: snake });
  await prisma.rentalPenalty.deleteMany({ where: snake });
  await prisma.onlinePaymentCheckout.deleteMany({ where: camel });
  await prisma.rentalLeaseCoRenter.deleteMany({ where: snake });
  await prisma.rentalInstallmentItem.deleteMany({ where: snake });
  await prisma.leaseEvent.deleteMany({ where: camel });
  await prisma.leaseInspection.deleteMany({ where: camel });
  await prisma.leaseManagementTerms.deleteMany({ where: camel });
  await prisma.rentalPayment.deleteMany({ where: snake });
  await prisma.rentalInstallment.deleteMany({ where: snake });
}

maybeDescribe('Assistant : isolation des vues de lecture', () => {
  jest.setTimeout(180000);

  let a: Agency;
  let b: Agency;
  let reader: PrismaClient;
  let readerUrl: string;
  let previousUrl: string | undefined;
  const tenantIds: string[] = [];

  const viewNames = dataRegistry.entities.map(entity => entity.name);
  const viewSql = (name: string) => `assistant_read."${name}"`;
  const signal = () => new AbortController().signal;
  const read = (tenantId: string, name: string): Promise<Row[]> =>
    assumedRole
      ? readAsRole(`SELECT * FROM ${viewSql(name)}`, { 'immotopia.assistant_tenant': tenantId })
      : readAssistantSql(tenantId, Prisma.raw(`SELECT * FROM ${viewSql(name)}`), signal());
  const text = (rows: Row[]) => JSON.stringify(rows).toUpperCase();

  /** Lecture directe par le role, avec les variables de session voulues. */
  function readAsRole(sql: string, settings: Record<string, string> = {}): Promise<Row[]> {
    return reader.$transaction(async tx => {
      for (const [key, value] of Object.entries(settings)) {
        await tx.$queryRaw`SELECT set_config(${key}, ${value}, true)`;
      }
      return tx.$queryRawUnsafe<Row[]>(sql);
    });
  }

  beforeAll(async () => {
    await prepare();
    ({ client: reader, url: readerUrl, assumed: assumedRole } = await connectReader(env.DATABASE_URL));
    previousUrl = env.AI_ASSISTANT_SQL_URL;
    env.AI_ASSISTANT_SQL_URL = readerUrl;
    // Jamais en superutilisateur : la suite passerait sans rien prouver des droits du role.
    expect(await reader.$queryRaw`SELECT current_user::text AS name, current_setting('is_superuser') AS super`).toEqual(
      [{ name: ASSISTANT_ROLE, super: 'off' }]
    );
    a = await createAgency('MARQUEA', 'XOF', 111000);
    tenantIds.push(a.tenant.id);
    b = await createAgency('MARQUEB', 'EUR', 777000);
    tenantIds.push(b.tenant.id);
  });

  afterAll(async () => {
    env.AI_ASSISTANT_SQL_URL = previousUrl;
    await reader?.$disconnect();
    await deleteCrossableRows(tenantIds);
    await cleanupTenants(tenantIds);
    await prisma.property.deleteMany({ where: { id: { in: orphanPropertyIds }, tenantId: null } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.$disconnect();
  });

  it('se rejoue sans rien casser et expose exactement les vues du registre', async () => {
    await prepare();
    const views = await prisma.$queryRaw<{ name: string }[]>`
      SELECT c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'assistant_read' AND c.relkind = 'v' ORDER BY 1`;
    expect(views.map(view => view.name).sort()).toEqual([...viewNames].sort());
    expect(viewNames).toEqual(expect.arrayContaining(MUST_HAVE_ROWS));
  });

  it('ne rend aucune ligne sans agence, pour toutes les vues', async () => {
    // Connexion neuve : la variable n'a jamais ete posee (NULL), puis posee vide.
    const fresh = new PrismaClient({ datasourceUrl: readerUrl, log: [] });
    try {
      for (const name of viewNames) {
        const unset = await fresh.$queryRawUnsafe<Row[]>(`SELECT * FROM ${viewSql(name)}`);
        expect({ name, rows: unset }).toEqual({ name, rows: [] });
        const empty = await readAsRole(`SELECT * FROM ${viewSql(name)}`, { 'immotopia.assistant_tenant': '' });
        expect({ name, rows: empty }).toEqual({ name, rows: [] });
        await expect(fresh.$queryRawUnsafe(`SELECT * FROM ${viewSql(name)} LIMIT 0`)).resolves.toEqual([]);
      }
    } finally {
      await fresh.$disconnect();
    }
  });

  it('ne rend a chaque agence que ses propres lignes, pour toutes les vues', async () => {
    const empty: string[] = [];
    for (const name of viewNames) {
      for (const [own, other] of [
        [a, b],
        [b, a]
      ]) {
        const rows = await read(own.tenant.id, name);
        if (!rows.length) {
          empty.push(`${name}/${own.marker}`);
          continue;
        }
        const values = rows.flatMap(row => Object.values(row)).filter((v): v is string => typeof v === 'string');
        expect({ name, leaked: values.filter(value => other.ids.has(value)) }).toEqual({ name, leaked: [] });
        expect({ name, marked: text(rows).includes(other.marker) }).toEqual({ name, marked: false });
        if (!MUST_HAVE_ROWS.includes(name)) continue;
        for (const row of rows) {
          if ('id' in row) expect({ name, own: own.ids.has(String(row.id)) }).toEqual({ name, own: true });
        }
      }
    }
    expect(empty.filter(entry => MUST_HAVE_ROWS.includes(entry.split('/')[0]))).toEqual([]);

    // Sans identifiant dans la vue : le montant et la devise designent l'agence.
    for (const own of [a, b]) {
      const receipts = await read(own.tenant.id, 'rental_receipts');
      expect(receipts.map(row => [row.currency, Number(row.amount)])).toEqual([[own.currency, own.amount]]);
    }
  });

  it('readAssistantSql ne rend que l’agence passee, meme si la requete nomme l’autre', async () => {
    if (skippedWithoutReader()) return;
    const query = (id: string) => Prisma.sql`SELECT id FROM assistant_read.rental_leases WHERE id = ${id}`;
    await expect(readAssistantSql(a.tenant.id, query(a.leaseId), signal())).resolves.toEqual([{ id: a.leaseId }]);
    await expect(readAssistantSql(a.tenant.id, query(b.leaseId), signal())).resolves.toEqual([]);
    await expect(readAssistantSql(b.tenant.id, query(b.leaseId), signal())).resolves.toEqual([{ id: b.leaseId }]);
  });

  it('ne laisse sortir aucun libelle d’une autre agence par une reference croisee ou un bien sans agence', async () => {
    const orphan = await prisma.property.create({
      data: {
        tenantId: null,
        internalReference: `REF-ORPHELIN-${randomUUID()}`,
        propertyType: PropertyType.APPARTEMENT,
        ownershipType: PropertyOwnershipType.TENANT,
        title: 'Bien ORPHELIN',
        description: 'Bien ORPHELIN',
        address: 'Adresse ORPHELIN'
      }
    });
    orphanPropertyIds.push(orphan.id);
    const cross = await createCrossReferences(a, b, orphan.id);

    for (const name of viewNames) {
      const rowsA = await read(a.tenant.id, name);
      expect({ name, foreign: text(rowsA).includes(b.marker) }).toEqual({ name, foreign: false });
      expect({ name, orphan: text(rowsA).includes('ORPHELIN') }).toEqual({ name, orphan: false });
      // La devise d'un bail etranger ne passe pas non plus.
      expect({ name, currency: rowsA.some(row => row.currency === b.currency) }).toEqual({ name, currency: false });
      const rowsB = await read(b.tenant.id, name);
      expect({ name, foreign: text(rowsB).includes(a.marker) }).toEqual({ name, foreign: false });
      expect({ name, orphan: text(rowsB).includes('ORPHELIN') }).toEqual({ name, orphan: false });
    }

    // Les lignes croisees de A sont bien lues : ce sont leurs libelles qui sont vides.
    const leases = await read(a.tenant.id, 'rental_leases');
    expect(leases.find(row => row.id === cross.leaseId)).toMatchObject({
      property_reference: null,
      renter_name: null,
      owner_name: null
    });
    expect(leases.find(row => row.id === cross.orphanLeaseId)).toMatchObject({ property_reference: null });
    const reminders = await read(a.tenant.id, 'rental_reminders');
    expect(reminders.find(row => row.level === 2)).toMatchObject({
      lease_number: null,
      renter_name: null,
      sent_by_name: null
    });
    const items = await read(a.tenant.id, 'rental_installment_items');
    expect(items.find(row => row.label === `Ligne croisee ${a.marker}`)).toMatchObject({ lease_number: null });
  });

  it('refuse au role lecteur les tables et toute ecriture', async () => {
    await expect(readAsRole('SELECT id FROM public.rental_leases')).rejects.toThrow(/permission denied/);
    // La lecture seule par defaut ne doit pas etre la seule protection : on la leve.
    const write = (sql: string) =>
      reader.$transaction(async tx => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ WRITE');
        await tx.$queryRaw`SELECT set_config('immotopia.assistant_tenant', ${a.tenant.id}, true)`;
        await tx.$executeRawUnsafe(sql);
      });
    // Une vue a une seule table est modifiable par PostgreSQL : seul le droit manquant l'en empeche
    // (`is_active` est la colonne lue telle quelle, `id` est converti en texte).
    for (const relation of ['public.rental_penalty_rules', 'assistant_read.rental_penalty_rules']) {
      await expect(write(`INSERT INTO ${relation} (is_active) VALUES (true)`)).rejects.toThrow(/permission denied/);
      await expect(write(`UPDATE ${relation} SET is_active = false`)).rejects.toThrow(/permission denied/);
      await expect(write(`DELETE FROM ${relation}`)).rejects.toThrow(/permission denied/);
    }
    const writable = await prisma.$queryRaw<{ name: string }[]>`
      SELECT c.relname::text AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname IN ('public', 'assistant_read') AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
        AND has_table_privilege('immotopia_assistant_reader', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')`;
    expect(writable).toEqual([]);
  });

  it('refuse au role lecteur toute table temporaire, meme en ecriture', async () => {
    const rights = await prisma.$queryRaw`
      SELECT has_database_privilege(${ASSISTANT_ROLE}::name, current_database(), 'TEMPORARY') AS reader,
             has_database_privilege(current_user, current_database(), 'TEMPORARY') AS admin`;
    expect(rights).toEqual([{ reader: false, admin: true }]);
    await expect(
      reader.$transaction(async tx => {
        await tx.$executeRawUnsafe('SET TRANSACTION READ WRITE');
        await tx.$executeRawUnsafe('CREATE TEMPORARY TABLE zz_temporaire (id int)');
      })
    ).rejects.toThrow(/permission denied/);
  });

  it('repond 503 si le role lit hors du registre ou si l’agence est vide', async () => {
    if (skippedWithoutReader()) return;
    const query = Prisma.sql`SELECT id FROM assistant_read.rental_leases`;
    const unavailable = { statusCode: 503 };
    await expect(readAssistantSql('', query, signal())).rejects.toMatchObject(unavailable);
    await expect(readAssistantSql('   ', query, signal())).rejects.toMatchObject(unavailable);

    await execute(`GRANT SELECT ON public.rental_payments TO ${ASSISTANT_ROLE}`);
    try {
      await expect(readAssistantSql(a.tenant.id, query, signal())).rejects.toMatchObject(unavailable);
    } finally {
      await execute(`REVOKE SELECT ON public.rental_payments FROM ${ASSISTANT_ROLE}`);
    }
    // Mise en service jamais lancee, ou oubliee apres une restauration : ferme, sans erreur technique.
    const [{ base }] = await prisma.$queryRaw<{ base: string }[]>`SELECT quote_ident(current_database()) AS base`;
    await execute(`GRANT TEMPORARY ON DATABASE ${base} TO PUBLIC`);
    try {
      await expect(readAssistantSql(a.tenant.id, query, signal())).rejects.toMatchObject(unavailable);
    } finally {
      await execute(`REVOKE TEMPORARY ON DATABASE ${base} FROM PUBLIC`);
    }
    try {
      await execute('CREATE OR REPLACE VIEW assistant_read.zz_hors_registre AS SELECT 1 AS one');
      await execute(`GRANT SELECT ON assistant_read.zz_hors_registre TO ${ASSISTANT_ROLE}`);
      await expect(readAssistantSql(a.tenant.id, query, signal())).rejects.toMatchObject(unavailable);
    } finally {
      await execute('DROP VIEW IF EXISTS assistant_read.zz_hors_registre');
    }
    await expect(readAssistantSql(a.tenant.id, query, signal())).resolves.not.toHaveLength(0);
  });

  /** Cree la vue d'une entite synthetique le temps de `run`. */
  async function withView(
    entity: DataEntity,
    run: (rows: (tenantId: string, settings?: Record<string, string>) => Promise<Row[]>) => Promise<void>
  ): Promise<void> {
    try {
      await execute(generateViewSql(entity).replace(/;$/, ''));
      await execute(`GRANT SELECT ON ${viewSql(entity.name)} TO ${ASSISTANT_ROLE}`);
      expect(await readAsRole(`SELECT * FROM ${viewSql(entity.name)}`)).toEqual([]);
      await run((tenantId, settings = {}) =>
        readAsRole(`SELECT * FROM ${viewSql(entity.name)}`, { 'immotopia.assistant_tenant': tenantId, ...settings })
      );
    } finally {
      await execute(`DROP VIEW IF EXISTS ${viewSql(entity.name)}`);
    }
  }
  const synthetic = (entity: Pick<DataEntity, 'name' | 'model' | 'tenantPath' | 'columns'> & Partial<DataEntity>) =>
    ({
      label: 'Essai',
      description: 'Entite de test.',
      feature: 'CORE',
      permissions: ['PROPERTIES_VIEW'],
      ...entity
    }) as DataEntity;
  const idColumn = { name: 'id', field: 'id', type: 'string', label: 'Identifiant' } as const;

  describe('regle des biens', () => {
    type Mandate = { agency: Agency; isActive: boolean };
    const made: Record<string, string> = {};
    let ownerUserId: string;

    async function createProperty(
      key: string,
      agency: Agency | null,
      ownershipType: PropertyOwnershipType,
      mandates: Mandate[] = []
    ): Promise<void> {
      const property = await prisma.property.create({
        data: {
          tenantId: agency?.tenant.id ?? null,
          internalReference: `REF-${key}-${randomUUID()}`,
          propertyType: PropertyType.APPARTEMENT,
          ownershipType,
          isPublished: true,
          title: `Bien ${key}`,
          description: `Bien ${key}`,
          address: `Adresse ${key}`,
          mandates: {
            create: mandates.map(({ agency: { tenant }, isActive }) => ({
              tenantId: tenant.id,
              ownerUserId,
              startDate: new Date('2026-01-01T00:00:00.000Z'),
              isActive
            }))
          }
        }
      });
      made[key] = property.id;
      orphanPropertyIds.push(property.id);
      await prisma.propertyQualityScore.create({ data: { propertyId: property.id, score: 50, suggestions: [] } });
      // Chaque agence a un bail sur le bien : seule la regle decide de ce qui se lit a travers lui.
      for (const owner of [a, b])
        await prisma.rentalLease.create({
          data: {
            tenant_id: owner.tenant.id,
            property_id: property.id,
            primary_renter_client_id: owner.renterId,
            owner_client_id: owner.ownerId,
            lease_number: `BIEN-${key}-${owner.marker}-${randomUUID()}`,
            start_date: new Date('2026-01-01T00:00:00.000Z'),
            rent_amount: 1,
            created_by_user_id: owner.userId
          }
        });
    }

    /** Cles des biens d'essai retenus parmi des lignes. */
    const keysOf = (ids: unknown[]) =>
      Object.keys(made)
        .filter(key => ids.includes(made[key]))
        .sort();

    beforeAll(async () => {
      ownerUserId = await createUser('Proprietaire des biens confies');
      const { TENANT, CLIENT, PUBLIC } = PropertyOwnershipType;
      await createProperty('AGENCE', a, TENANT);
      await createProperty('CONFIE', null, CLIENT, [{ agency: a, isActive: true }]);
      await createProperty('PARTAGE', null, CLIENT, [
        { agency: a, isActive: true },
        { agency: b, isActive: true }
      ]);
      await createProperty('REVOQUE', a, CLIENT, [{ agency: a, isActive: false }]);
      await createProperty('REVOQUE_LIBRE', null, CLIENT, [{ agency: a, isActive: false }]);
      await createProperty('RENOUVELE', a, CLIENT, [
        { agency: a, isActive: false },
        { agency: a, isActive: true }
      ]);
      await createProperty('SANS_MANDAT', a, CLIENT);
      await createProperty('SANS_MANDAT_LIBRE', null, CLIENT);
      await createProperty('AUTRE_AGENCE', b, CLIENT, [{ agency: a, isActive: true }]);
      await createProperty('ANNONCE', null, PUBLIC);
      await createProperty('ANNONCE_MANDAT', null, PUBLIC, [{ agency: a, isActive: true }]);
    });

    afterAll(async () => {
      await prisma.rentalLease.deleteMany({ where: { property_id: { in: Object.values(made) } } });
      await prisma.property.deleteMany({ where: { id: { in: Object.values(made) } } });
    });

    // AUTRE_AGENCE est un bien de B : le mandat de A n'y change rien, et B le garde faute de mandat a elle.
    const LISTED = {
      a: ['AGENCE', 'CONFIE', 'PARTAGE', 'RENOUVELE', 'SANS_MANDAT'],
      b: ['AUTRE_AGENCE', 'PARTAGE']
    };
    const LABELLED = { a: [...LISTED.a, 'REVOQUE'].sort(), b: LISTED.b };

    it('suit la liste de l’application, bien par bien', async () => {
      expect(keysOf((await read(a.tenant.id, 'properties')).map(row => row.id))).toEqual(LISTED.a);
      expect(keysOf((await read(b.tenant.id, 'properties')).map(row => row.id))).toEqual(LISTED.b);
      for (const { tenant } of [a, b]) {
        const tenantId = tenant.id;
        // Memes branches que `listProperties` (services/property-service.ts), sans les annonces publiques.
        const listed = await prisma.property.findMany({
          where: {
            OR: [
              { ownershipType: 'TENANT', tenantId },
              {
                ownershipType: 'CLIENT',
                OR: [{ tenantId }, { tenantId: null }],
                mandates: { some: { tenantId, isActive: true } }
              },
              { ownershipType: 'CLIENT', tenantId, mandates: { none: { tenantId } } }
            ]
          },
          select: { id: true }
        });
        const seen = await read(tenantId, 'properties');
        expect(seen.map(row => row.id).sort()).toEqual(listed.map(row => row.id).sort());
      }
    });

    it('garde le libelle d’un bien rattache a l’agence, jamais celui d’un autre', async () => {
      for (const [own, labelled] of [
        [a, LABELLED.a],
        [b, LABELLED.b]
      ] as const) {
        const leases = (await read(own.tenant.id, 'rental_leases')).filter(row =>
          String(row.lease_number).startsWith('BIEN-')
        );
        // Le bail lui-meme reste toujours lisible : il est a l'agence.
        expect(leases).toHaveLength(Object.keys(made).length);
        expect(text(leases)).not.toContain(own === a ? b.marker : a.marker);
        const named = leases.filter(row => row.property_reference !== null);
        expect(keysOf(named.map(row => row.property_id))).toEqual(labelled);
      }
    });

    it('ne lit rien d’autre d’un bien sorti de la liste', () =>
      withView(
        synthetic({
          name: 'zz_adresse_du_bien',
          model: 'RentalLease',
          tenantPath: 'tenant_id',
          columns: [
            { name: 'property_id', field: 'property_id', type: 'string', label: 'Bien' },
            { name: 'title', field: 'property.title', type: 'string', label: 'Titre' },
            { name: 'address', field: 'property.address', type: 'string', label: 'Adresse' }
          ]
        }),
        async rows => {
          const seen = await rows(a.tenant.id);
          const having = (column: string) =>
            keysOf(seen.filter(row => row[column] !== null).map(row => row.property_id));
          expect(having('title')).toEqual(LABELLED.a);
          expect(having('address')).toEqual(LISTED.a);
        }
      ));

    it('ne montre a chaque agence que ses mandats, et aucun score d’un bien sans agence', async () => {
      await withView(
        synthetic({
          name: 'zz_mandats',
          model: 'PropertyMandate',
          tenantPath: 'tenantId',
          columns: [
            { name: 'property_id', field: 'propertyId', type: 'string', label: 'Bien' },
            { name: 'tenant_id', field: 'tenantId', type: 'string', label: 'Agence' }
          ]
        }),
        async rows => {
          for (const own of [a, b]) {
            const seen = await rows(own.tenant.id);
            expect(new Set(seen.map(row => row.tenant_id))).toEqual(new Set([own.tenant.id]));
            expect(seen.filter(row => row.property_id === made.PARTAGE)).toHaveLength(1);
          }
        }
      );
      await withView(
        synthetic({
          name: 'zz_scores',
          model: 'PropertyQualityScore',
          tenantPath: 'property.tenantId',
          columns: [{ name: 'property_id', field: 'propertyId', type: 'string', label: 'Bien' }]
        }),
        async rows => {
          const seen = async (own: Agency) => keysOf((await rows(own.tenant.id)).map(row => row.property_id));
          expect(await seen(a)).toEqual(['AGENCE', 'RENOUVELE', 'SANS_MANDAT']);
          expect(await seen(b)).toEqual(['AUTRE_AGENCE']);
        }
      );
    });
  });

  it('additionne et compte les seuls enfants de l’agence, a zero sans enfant', async () => {
    const at = new Date('2026-03-04T10:00:00.000Z');
    const payment = (agency: Agency, amount: number, leaseId: string) =>
      prisma.rentalPayment.create({
        data: {
          tenant_id: agency.tenant.id,
          lease_id: leaseId,
          renter_client_id: agency.renterId,
          method: 'CASH',
          amount,
          idempotency_key: randomUUID(),
          status: amount > 1000 ? 'SUCCESS' : 'PENDING'
        }
      });
    const lease = await prisma.rentalLease.create({
      data: {
        tenant_id: a.tenant.id,
        property_id: a.propertyId,
        primary_renter_client_id: a.renterId,
        owner_client_id: a.ownerId,
        lease_number: `SOMME-${randomUUID()}`,
        start_date: at,
        rent_amount: 5000,
        created_by_user_id: a.userId
      }
    });
    const childless = await prisma.rentalLease.create({
      data: {
        tenant_id: a.tenant.id,
        property_id: a.propertyId,
        primary_renter_client_id: a.renterId,
        owner_client_id: a.ownerId,
        lease_number: `VIDE-${randomUUID()}`,
        start_date: at,
        rent_amount: 5000,
        created_by_user_id: a.userId
      }
    });
    await payment(a, 1500.25, lease.id);
    await payment(a, 2000, lease.id);
    await payment(a, 40, lease.id);
    // Paiement de B rattache au bail de A : la base l'accepte, la somme l'ignore.
    await payment(b, 900000, lease.id);
    await payment(b, 900000, childless.id);
    const success = [{ field: 'status', op: 'eq', value: 'SUCCESS' }] as const;
    await withView(
      synthetic({
        name: 'zz_sommes',
        model: 'RentalLease',
        tenantPath: 'tenant_id',
        currency: { field: 'currency' },
        columns: [
          idColumn,
          {
            name: 'total',
            type: 'currency',
            label: 'Total',
            compute: { op: 'sumOf', relation: 'payments', field: 'amount' }
          },
          {
            name: 'outstanding',
            type: 'currency',
            label: 'Reste',
            compute: {
              op: 'subtract',
              args: [{ field: 'rent_amount' }, { op: 'sumOf', relation: 'payments', field: 'amount', where: success }]
            }
          },
          { name: 'payments', type: 'number', label: 'Paiements', compute: { op: 'countOf', relation: 'payments' } },
          {
            name: 'dated',
            type: 'number',
            label: 'Paiements dates',
            compute: { op: 'countOf', relation: 'payments', field: 'succeeded_at' }
          }
        ]
      }),
      async rows => {
        const seen = await rows(a.tenant.id);
        const row = (id: string) => {
          const found = seen.find(item => item.id === id);
          return found && [found.total, found.outstanding, found.payments, found.dated].map(Number);
        };
        expect(row(lease.id)).toEqual([3540.25, 1499.75, 3, 0]);
        expect(row(childless.id)).toEqual([0, 5000, 0, 0]);
        expect(row(a.leaseId)).toEqual([a.amount, 0, 1, 1]);
        // Un compte reste un nombre ordinaire : un bigint casserait la mise en JSON.
        expect(() => JSON.stringify(seen)).not.toThrow();
        expect((await rows(b.tenant.id)).map(item => item.id)).not.toContain(lease.id);
      }
    );
  });

  it('calcule le solde de tresorerie et le reste du fournisseur comme l’application', async () => {
    const tenantId = a.tenant.id;
    const at = new Date('2026-03-04T10:00:00.000Z');
    const account = (accountNumber: string, own = tenantId) =>
      prisma.chartOfAccount.create({
        data: {
          tenantId: own,
          scope: 'OPERATIONS',
          accountNumber,
          accountName: `Compte ${accountNumber}`,
          accountClass: 5,
          accountType: 'ASSET'
        }
      });
    const [bank, empty] = [await account('521'), await account('571')];
    const journalOf = (own: string) =>
      prisma.accountingJournal.create({
        data: { tenantId: own, scope: 'OPERATIONS', journalType: 'BANK', label: 'Banque', code: 'BQ', fiscalYear: 2026 }
      });
    const [journal, foreignJournal] = [await journalOf(tenantId), await journalOf(b.tenant.id)];
    const entry = (lines: { debit?: number; credit?: number }[], voids?: string, own = tenantId) =>
      prisma.journalEntry.create({
        data: {
          tenantId: own,
          journalId: own === tenantId ? journal.id : foreignJournal.id,
          entryDate: at,
          reference: `ECR-${randomUUID()}`,
          description: 'Ecriture',
          sourceType: 'MANUAL',
          voidedByEntryId: voids,
          lines: { create: lines.map(line => ({ ...line, accountId: bank.id, label: 'Ligne' })) }
        }
      });
    await entry([{ debit: 10000 }, { credit: 2500.5 }]);
    // Ecriture de B sur le compte de A : ignoree.
    await entry([{ debit: 777777 }], undefined, b.tenant.id);
    const accounts = [];
    for (const [chart, label] of [
      [bank, 'Banque'],
      [empty, 'Caisse']
    ] as const)
      accounts.push(
        await prisma.treasuryAccount.create({
          data: { tenantId, kind: 'BANK', label, chartOfAccountId: chart.id, accountNumber: chart.accountNumber }
        })
      );

    const thirdParty = await prisma.thirdPartyAccount.create({
      data: { tenantId, kind: 'SUPPLIER', label: 'Fournisseur' }
    });
    const supplier = await prisma.supplier.create({
      data: { tenantId, name: 'Fournisseur', kind: 'MATERIALS', thirdPartyAccountId: thirdParty.id }
    });
    const invoice = await prisma.supplierInvoice.create({
      data: {
        tenantId,
        supplierId: supplier.id,
        invoiceDate: at,
        reference: 'F-1',
        amount: 1000,
        status: 'VALIDATED',
        createdByUserId: a.userId
      }
    });
    // Regle, brouillon, puis annule : l'ecriture d'annulation pointe vers celle du reglement.
    const settle = async (amount: number, state: 'valide' | 'brouillon' | 'annule') => {
      const posted = state === 'brouillon' ? undefined : await entry([]);
      if (posted && state === 'annule') await entry([], posted.id);
      await prisma.supplierPayment.create({
        data: {
          tenantId,
          supplierId: supplier.id,
          paymentDate: at,
          amount,
          method: 'CASH',
          createdByUserId: a.userId,
          journalEntryId: posted?.id,
          validatedAt: posted ? at : null,
          allocations: { create: { invoiceId: invoice.id, amount } }
        }
      });
    };
    await settle(300, 'valide');
    await settle(50, 'brouillon');
    await settle(200, 'annule');

    const xof = { fixed: 'XOF', reason: 'Essai en francs CFA.' } as const;
    const lines = (field: string) => ({ op: 'sumOf' as const, relation: 'chartOfAccount.journalLines', field });
    try {
      await withView(
        synthetic({
          name: 'zz_tresorerie',
          model: 'TreasuryAccount',
          tenantPath: 'tenantId',
          currency: xof,
          columns: [
            { name: 'label', field: 'label', type: 'string', label: 'Compte' },
            {
              name: 'balance',
              type: 'currency',
              label: 'Solde',
              compute: { op: 'subtract', args: [lines('debit'), lines('credit')] }
            }
          ]
        }),
        async rows => {
          const seen = await rows(tenantId);
          expect(Object.fromEntries(seen.map(row => [row.label, Number(row.balance)]))).toEqual({
            Banque: 7499.5,
            Caisse: 0
          });
          expect(await rows(b.tenant.id)).toEqual([]);
        }
      );
      await withView(
        synthetic({
          name: 'zz_factures',
          model: 'SupplierInvoice',
          tenantPath: 'tenantId',
          currency: { field: 'currency' },
          columns: [
            {
              name: 'remaining',
              type: 'currency',
              label: 'Reste',
              compute: {
                op: 'subtract',
                args: [
                  { field: 'amount' },
                  {
                    op: 'sumOf',
                    relation: 'paymentAllocations',
                    field: 'amount',
                    where: [
                      { field: 'payment.validatedAt', op: 'isNotNull' },
                      { op: 'notExists', relation: 'payment.journalEntry.voidsEntries' }
                    ]
                  }
                ]
              }
            }
          ]
        }),
        async rows => expect((await rows(tenantId)).map(row => Number(row.remaining))).toEqual([700])
      );
    } finally {
      await prisma.supplierPaymentAllocation.deleteMany({ where: { invoiceId: invoice.id } });
      await prisma.supplierPayment.deleteMany({ where: { supplierId: supplier.id, tenantId } });
      await prisma.supplierInvoice.deleteMany({ where: { supplierId: supplier.id, tenantId } });
      await prisma.treasuryAccount.deleteMany({ where: { id: { in: accounts.map(item => item.id) }, tenantId } });
      await prisma.journalEntryLine.deleteMany({ where: { accountId: { in: [bank.id, empty.id] } } });
    }
  });

  it('donne aux echeances le statut que l’application affiche', async () => {
    const tenantId = a.tenant.id;
    const day = 86_400_000;
    const now = new Date();
    // La vue compte en jours UTC, l'application en jours du serveur : meme regle si le serveur est en UTC.
    expect({ conseil: 'lancer avec TZ=UTC', decalage: now.getTimezoneOffset() }).toEqual({
      conseil: 'lancer avec TZ=UTC',
      decalage: 0
    });
    const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const dates = { hier: midnight - 1000, aujourdhui: midnight, demain: midnight + day };
    const cases = (['DRAFT', 'DUE', 'PARTIAL', 'PAID', 'OVERDUE'] as const).flatMap(status =>
      Object.values(dates).flatMap(due =>
        [
          { amount_rent: 100, penalty_amount: 0.3, amount_paid: 0 },
          { amount_rent: 100, penalty_amount: 0.3, amount_paid: 100 },
          { amount_rent: 100, penalty_amount: 0.3, amount_paid: 100.3 },
          { amount_rent: 0, penalty_amount: 0, amount_paid: 0 }
        ].map(amounts => ({ status, due_date: new Date(due), ...amounts }))
      )
    );
    await prisma.rentalInstallment.createMany({
      data: cases.map((item, index) => ({
        ...item,
        tenant_id: tenantId,
        lease_id: a.leaseId,
        period_year: 2100 + index,
        period_month: 1
      }))
    });
    // Ligne de A sur une echeance de B : la base l'accepte.
    const stray = await prisma.rentalInstallmentItem.create({
      data: {
        tenant_id: tenantId,
        installment_id: b.installmentId,
        charge_type: 'OTHER',
        label: `Ligne egaree ${a.marker}`,
        amount: 1
      }
    });
    try {
      const stored = await prisma.rentalInstallment.findMany({
        where: { tenant_id: tenantId, period_year: { gte: 2100 } }
      });
      expect(stored).toHaveLength(60);
      const seen = new Map((await read(tenantId, 'rental_installments')).map(row => [row.id, row.status]));
      const expected = stored.map(item => [item.id, computeInstallmentStatus(item, now)]);
      expect(stored.map(item => [item.id, seen.get(item.id)])).toEqual(expected);
      expect(new Set(expected.map(([, status]) => status))).toEqual(
        new Set(['DRAFT', 'DUE', 'PARTIAL', 'PAID', 'OVERDUE'])
      );
      // Echeance d'une autre agence : son statut reste vide, il ne devient pas « A payer ».
      const crossed = (await read(tenantId, 'rental_installment_items')).filter(row => row.id === stray.id);
      expect(crossed).toEqual([expect.objectContaining({ lease_number: null, installment_status: null })]);
    } finally {
      await prisma.rentalInstallmentItem.deleteMany({ where: { id: stray.id, tenant_id: tenantId } });
      await prisma.rentalInstallment.deleteMany({ where: { tenant_id: tenantId, period_year: { gte: 2100 } } });
    }
  });

  it('reprend le nom de la fiche CRM quand le compte n’en a pas, jamais celle d’une autre agence', async () => {
    const contact = (agency: Agency, extra: object) =>
      prisma.crmContact.create({
        data: {
          tenantId: agency.tenant.id,
          firstName: ' Awa ',
          lastName: `Fiche ${agency.marker}`,
          email: `${randomUUID()}@views-isolation-test.local`,
          ...extra
        }
      });
    const person = await contact(a, {});
    const company = await contact(a, { contactType: 'COMPANY', legalName: `Societe ${a.marker}` });
    const untitled = await contact(a, { contactType: 'COMPANY' });
    const foreign = await contact(b, {});
    const leaseOf = async (fullName: string, details?: object | string) => {
      const client = await prisma.tenantClient.create({
        data: { userId: await createUser(fullName), tenantId: a.tenant.id, clientType: 'RENTER', details }
      });
      const lease = await prisma.rentalLease.create({
        data: {
          tenant_id: a.tenant.id,
          property_id: a.propertyId,
          primary_renter_client_id: client.id,
          owner_client_id: client.id,
          lease_number: `NOM-${randomUUID()}`,
          start_date: new Date('2026-01-01T00:00:00.000Z'),
          rent_amount: 1,
          created_by_user_id: a.userId
        }
      });
      return lease.id;
    };
    const expected: [string, string | null][] = [
      [await leaseOf('Compte nomme', { crmContactId: person.id }), 'Compte nomme'],
      [await leaseOf('  ', { crmContactId: person.id }), `Awa Fiche ${a.marker}`],
      [await leaseOf('', { crmContactId: company.id }), `Societe ${a.marker}`],
      [await leaseOf('', { crmContactId: untitled.id }), null],
      // Lien croise : la fiche existe, mais dans l'agence B.
      [await leaseOf('', { crmContactId: foreign.id }), null],
      [await leaseOf('', { crmContactId: 12 }), null],
      [await leaseOf('', 'texte'), null],
      [await leaseOf(''), null]
    ];
    const rows = await read(a.tenant.id, 'rental_leases');
    const named = (column: string) =>
      expected.map(([leaseId]) => [leaseId, rows.find(row => row.id === leaseId)?.[column]]);
    expect(named('renter_name')).toEqual(expected);
    expect(named('owner_name')).toEqual(expected);
    expect(text(rows)).not.toContain(b.marker);
    // Une fiche liee ne multiplie pas les baux.
    expect(new Set(rows.map(row => row.id)).size).toBe(rows.length);
  });

  it('coupe un texte au separateur et rend nulle, sur demande, une valeur hors liste', async () => {
    const tenantId = a.tenant.id;
    const account = await prisma.thirdPartyAccount.create({ data: { tenantId, kind: 'SUPPLIER', label: 'Modes' } });
    const supplier = await prisma.supplier.create({
      data: { tenantId, name: 'Modes', kind: 'MATERIALS', thirdPartyAccountId: account.id }
    });
    const stored = [packPaymentMethod('CASH', randomUUID()), 'CHECK', 'PENDING:ACCEPTED', '@seul', ''];
    await prisma.supplierPayment.createMany({
      data: stored.map((method, index) => ({
        tenantId,
        supplierId: supplier.id,
        paymentDate: new Date('2026-03-04T10:00:00.000Z'),
        amount: index,
        method,
        createdByUserId: a.userId
      }))
    });
    const values = [
      { code: 'CASH', label: 'Especes' },
      { code: 'CHECK', label: 'Cheque' }
    ];
    const compute = { op: 'before', field: 'method', separator: '@' } as const;
    try {
      await withView(
        synthetic({
          name: 'zz_modes',
          model: 'SupplierPayment',
          tenantPath: 'tenantId',
          columns: [
            { name: 'position', field: 'amount', type: 'number', label: 'Rang' },
            { name: 'method', compute, type: 'enum', label: 'Mode', values },
            { name: 'listed', compute, type: 'enum', label: 'Mode', values, unlisted: 'NULL' },
            { name: 'raw', field: 'method', type: 'enum', label: 'Mode', values, unlisted: 'NULL' }
          ]
        }),
        async rows => {
          const seen = (await rows(tenantId)).sort((x, y) => Number(x.position) - Number(y.position));
          expect(seen.map(row => [row.method, row.listed, row.raw])).toEqual([
            ['CASH', 'CASH', null],
            ['CHECK', 'CHECK', 'CHECK'],
            ['PENDING:ACCEPTED', null, null],
            [null, null, null],
            [null, null, null]
          ]);
        }
      );
    } finally {
      await prisma.supplierPayment.deleteMany({ where: { supplierId: supplier.id, tenantId } });
      await prisma.supplier.deleteMany({ where: { id: supplier.id, tenantId } });
    }
  });

  it('filtre a travers une relation, et ecarte aussi les valeurs vides', async () => {
    const lot = async (
      agency: Agency,
      lotNumber: string,
      status: 'ACTIVE' | 'IN_LIQUIDATION',
      registrationNo?: string
    ) =>
      prisma.syndicate.create({
        data: {
          tenantId: agency.tenant.id,
          name: lotNumber,
          address: 'Adresse',
          status,
          registrationNo,
          lots: { create: { lotNumber, lotType: 'PARKING', generalShares: 1 } }
        }
      });
    await lot(a, 'ACTIF', 'ACTIVE', 'R1');
    await lot(a, 'SANS_NUMERO', 'ACTIVE');
    await lot(a, 'LIQUIDATION', 'IN_LIQUIDATION', 'R2');
    await lot(b, 'AILLEURS', 'ACTIVE', 'R3');
    const lots = async (where: DataEntity['where']) => {
      let seen: unknown[] = [];
      await withView(
        synthetic({
          name: 'zz_lots',
          model: 'SyndicateLot',
          tenantPath: 'syndicate.tenantId',
          columns: [{ name: 'lot', field: 'lotNumber', type: 'string', label: 'Lot' }],
          where
        }),
        async rows => {
          seen = (await rows(a.tenant.id)).map(row => row.lot).sort();
        }
      );
      return seen;
    };
    try {
      expect(await lots([{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }])).toEqual([
        'ACTIF',
        'SANS_NUMERO'
      ]);
      // Le piege des nuls : `ne` et `notIn` ecartent aussi le champ vide.
      for (const filter of [
        { field: 'syndicate.registrationNo', op: 'ne', value: 'R2' },
        { field: 'syndicate.registrationNo', op: 'notIn', values: ['R2'] }
      ] as const)
        expect(await lots([filter])).toEqual(['ACTIF']);
    } finally {
      await prisma.syndicate.deleteMany({ where: { tenantId: { in: [a.tenant.id, b.tenant.id] } } });
    }
  });

  it('masque les lieux en comptage a qui ne valide pas les inventaires', async () => {
    const tenantId = a.tenant.id;
    const at = new Date('2026-03-04T10:00:00.000Z');
    const item = await prisma.stockItem.create({ data: { tenantId, reference: 'CIM', label: 'Ciment', unit: 'sac' } });
    const place = async (label: string, statuses: ('DRAFT' | 'COUNTED' | 'CANCELLED')[], countedBy = a) => {
      const location = await prisma.stockLocation.create({ data: { tenantId, kind: 'WAREHOUSE', label } });
      await prisma.stockBalance.create({ data: { tenantId, itemId: item.id, locationId: location.id, quantity: 12 } });
      for (const status of statuses)
        await prisma.stockCount.create({
          data: {
            tenantId: countedBy.tenant.id,
            locationId: location.id,
            countedAt: at,
            status,
            createdByUserId: countedBy.userId
          }
        });
    };
    await place('LIBRE', []);
    await place('CLOS', ['COUNTED', 'CANCELLED']);
    await place('EN_COMPTAGE', ['CANCELLED', 'DRAFT']);
    // Inventaire d'une autre agence sur ce lieu : comme `loadBlindLocationIds`, il n'aveugle pas.
    await place('INVENTAIRE_AILLEURS', ['DRAFT'], b);
    // Solde de A sur un lieu de B : la jointure est vide, l'absence d'inventaire n'est pas prouvee.
    const foreign = await prisma.stockLocation.create({
      data: { tenantId: b.tenant.id, kind: 'WAREHOUSE', label: 'LIEU_DE_B' }
    });
    await prisma.stockBalance.create({ data: { tenantId, itemId: item.id, locationId: foreign.id, quantity: 99 } });

    const entity = synthetic({
      name: 'zz_soldes',
      model: 'StockBalance',
      tenantPath: 'tenantId',
      permissions: ['STOCK_VIEW'],
      columns: [
        { name: 'location', field: 'location.label', type: 'string', label: 'Lieu' },
        { name: 'quantity', field: 'quantity', type: 'number', label: 'Quantite' }
      ],
      rowRestriction: {
        permission: 'STOCK_COUNT_VALIDATE',
        orWhen: [
          { op: 'notExists', relation: 'location.counts', where: [{ field: 'status', op: 'eq', value: 'DRAFT' }] }
        ]
      }
    });
    try {
      await withView(entity, async rows => {
        const places = async (settings?: Record<string, string>) =>
          (await rows(tenantId, settings)).map(row => row.location).sort();
        const open = ['CLOS', 'INVENTAIRE_AILLEURS', 'LIBRE'];
        expect(await places()).toEqual(open);
        expect(await places({ 'immotopia.assistant_row_permissions': 'STOCK_VIEW' })).toEqual(open);
        const all = await places({ 'immotopia.assistant_row_permissions': 'STOCK_COUNT_VALIDATE' });
        // Le validateur voit tout ; le nom du lieu de B reste masque.
        expect(all).toHaveLength(5);
        expect(all).toEqual(expect.arrayContaining([...open, 'EN_COMPTAGE', null]));
        expect(await rows('', { 'immotopia.assistant_row_permissions': 'STOCK_COUNT_VALIDATE' })).toEqual([]);
        expect(await rows(b.tenant.id)).toEqual([]);
      });
    } finally {
      await prisma.stockBalance.deleteMany({ where: { tenantId, itemId: item.id } });
      await prisma.stockCount.deleteMany({ where: { tenantId: { in: [tenantId, b.tenant.id] } } });
      await prisma.stockLocation.deleteMany({ where: { tenantId: { in: [tenantId, b.tenant.id] } } });
    }
  });

  it('reserve les lignes d’une vue a restriction (entite synthetique, aucune au registre)', async () => {
    const entity: DataEntity = {
      name: 'zz_restriction_lignes',
      model: 'RentalLease',
      label: 'Restriction',
      description: 'Entite de test.',
      tenantPath: 'tenant_id',
      feature: 'RENTAL',
      permissions: ['RENTAL_LEASES_VIEW'],
      columns: [{ name: 'id', field: 'id', type: 'string', label: 'Identifiant' }],
      rowRestriction: {
        permission: 'TEST_LIGNES_RESERVEES',
        orWhen: [{ field: 'created_by_user_id', op: 'isCurrentUser' }]
      }
    };
    const ids = async (settings: Record<string, string>) =>
      (await readAsRole(`SELECT id FROM ${viewSql(entity.name)}`, settings)).map(row => String(row.id));
    const agency = { 'immotopia.assistant_tenant': a.tenant.id };
    const granted = { 'immotopia.assistant_row_permissions': 'AUTRE,TEST_LIGNES_RESERVEES' };
    try {
      await execute(generateViewSql(entity).replace(/;$/, ''));
      await execute(`GRANT SELECT ON ${viewSql(entity.name)} TO ${ASSISTANT_ROLE}`);
      expect(await ids(agency)).toEqual([]);
      expect(await ids({ ...agency, 'immotopia.assistant_row_permissions': 'AUTRE' })).toEqual([]);
      expect(await ids({ ...agency, 'immotopia.assistant_user': b.userId })).toEqual([]);
      expect(await ids({ ...agency, 'immotopia.assistant_user': a.userId })).toContain(a.leaseId);
      const visible = await ids({ ...agency, ...granted });
      expect(visible).toContain(a.leaseId);
      expect(visible).not.toContain(b.leaseId);
      // La permission seule n'ouvre rien sans agence.
      expect(await ids({ ...granted, 'immotopia.assistant_tenant': '' })).toEqual([]);
    } finally {
      await execute(`DROP VIEW IF EXISTS ${viewSql(entity.name)}`);
    }
  });
});
