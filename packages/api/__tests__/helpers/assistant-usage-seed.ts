/**
 * Semis des tests d'usage du compilateur de requêtes de l'assistant : deux
 * agences aux données connues (location, patrimoine, stock, chantiers, relevés). Réservé à une base JETABLE : le semis
 * vide les agences et les comptes avant d'écrire.
 */
import type { PrismaClient } from '@prisma/client';

const DAY = 86_400_000;

/** Jour relatif à aujourd'hui (UTC), à midi : indépendant du fuseau du poste. */
export function fromToday(days: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12) + days * DAY);
}

const on = (day: string) => new Date(`${day}T12:00:00.000Z`);

export interface UsageSeed {
  tenantA: string;
  tenantB: string;
}

/** Garde : jamais autre chose qu'une base `ar_lot*` locale. */
function assertDisposable(url: string) {
  const parsed = new URL(url);
  if (!['127.0.0.1', 'localhost'].includes(parsed.hostname) || !/^\/ar_lot\d+(v\d+)?$/.test(parsed.pathname)) {
    throw new Error('ASSISTANT_USAGE_DB_URL doit viser une base locale jetable nommée ar_lot<n> ou ar_lot<n>v<m>.');
  }
}

export async function seedAssistantUsage(db: PrismaClient, url: string): Promise<UsageSeed> {
  assertDisposable(url);
  await db.$executeRawUnsafe('TRUNCATE TABLE "tenants", "users" CASCADE');

  const tenant = async (name: string, slug: string) =>
    (await db.tenant.create({ data: { name, slug, type: 'AGENCY', status: 'ACTIVE' } })).id;
  const tenantA = await tenant('Agence A', 'usage-agence-a');
  const tenantB = await tenant('Agence B', 'usage-agence-b');

  const user = async (key: string, fullName: string) =>
    (await db.user.create({ data: { email: `${key}@usage.test`, fullName } })).id;
  const client = async (tenantId: string, key: string, fullName: string, clientType: 'OWNER' | 'RENTER') =>
    (await db.tenantClient.create({ data: { tenantId, clientType, userId: await user(key, fullName) } })).id;

  const agentA = await user('agent-a', 'Agent A');
  const agentB = await user('agent-b', 'Agent B');
  const aicha = await client(tenantA, 'aicha', 'Aïcha Koné', 'RENTER');
  const bakary = await client(tenantA, 'bakary', 'Bakary Traoré', 'RENTER');
  const emilie = await client(tenantA, 'emilie', "Émilie N'Guessan", 'RENTER');
  const helene = await client(tenantA, 'helene', 'Hélène Bédié', 'OWNER');
  const zoumana = await client(tenantB, 'zoumana', 'Zoumana Ouattara', 'RENTER');

  const property = async (
    tenantId: string,
    internalReference: string,
    data: {
      title: string;
      propertyType: 'MAISON_VILLA' | 'APPARTEMENT' | 'STUDIO' | 'BUREAU' | 'TERRAIN';
      status: 'RENTED' | 'AVAILABLE' | 'DRAFT';
      locationZone?: string;
      price?: number;
      currency?: string;
      surfaceArea?: number;
      bedrooms?: number;
    }
  ) =>
    (
      await db.property.create({
        data: {
          tenantId,
          internalReference,
          ownershipType: 'TENANT',
          description: data.title,
          address: `Adresse ${internalReference}`,
          ...data
        }
      })
    ).id;

  const p1 = await property(tenantA, 'A-001', {
    title: 'Villa Étoile',
    propertyType: 'MAISON_VILLA',
    status: 'RENTED',
    locationZone: 'Cocody',
    price: 150_000_000,
    surfaceArea: 250,
    bedrooms: 4
  });
  const p2 = await property(tenantA, 'A-002', {
    title: 'Appartement Plateau',
    propertyType: 'APPARTEMENT',
    status: 'RENTED',
    locationZone: 'Plateau',
    price: 45_000_000,
    surfaceArea: 80,
    bedrooms: 2
  });
  const p3 = await property(tenantA, 'A-003', {
    title: 'Studio Marcory',
    propertyType: 'STUDIO',
    status: 'AVAILABLE',
    locationZone: 'Marcory',
    price: 12_000_000,
    surfaceArea: 30,
    bedrooms: 1
  });
  const p4 = await property(tenantA, 'A-004', {
    title: 'Bureau des Arcades',
    propertyType: 'BUREAU',
    status: 'AVAILABLE',
    locationZone: 'Plateau',
    price: 200_000,
    currency: 'EUR',
    surfaceArea: 120
  });
  await property(tenantA, 'A-005', { title: 'Terrain Bingerville', propertyType: 'TERRAIN', status: 'DRAFT' });
  const pb = await property(tenantB, 'B-001', {
    title: 'Villa Zéro',
    propertyType: 'MAISON_VILLA',
    status: 'RENTED',
    locationZone: 'Cocody',
    price: 99_000_000,
    surfaceArea: 300,
    bedrooms: 5
  });

  const contact = async (
    tenantId: string,
    email: string,
    data: {
      firstName: string;
      lastName: string;
      status: 'LEAD' | 'ACTIVE_CLIENT' | 'ARCHIVED';
      contactType?: 'PERSON' | 'COMPANY';
      legalName?: string;
      phonePrimary?: string;
    }
  ) => db.crmContact.create({ data: { tenantId, email, ...data } });
  const awa = await contact(tenantA, 'awa@usage.test', { firstName: 'Awa', lastName: 'Diallo', status: 'LEAD' });
  const eric = await contact(tenantA, 'eric@usage.test', {
    firstName: 'Éric',
    lastName: 'Kouassi',
    status: 'ACTIVE_CLIENT'
  });
  await contact(tenantA, 'societe@usage.test', {
    firstName: '',
    lastName: '',
    contactType: 'COMPANY',
    legalName: 'Société Ivoirienne SA',
    status: 'ARCHIVED'
  });
  const beatrice = await contact(tenantB, 'beatrice@usage.test', {
    firstName: 'Béatrice',
    lastName: 'Yao',
    status: 'LEAD'
  });

  const lease = async (data: {
    tenant_id: string;
    property_id: string;
    primary_renter_client_id: string;
    owner_client_id?: string;
    created_by_user_id: string;
    lease_number: string;
    status: 'ACTIVE' | 'ENDED';
    start_date: Date;
    end_date?: Date;
    currency: string;
    rent_amount: number;
    service_charge_amount?: number;
    security_deposit_amount?: number;
  }) => (await db.rentalLease.create({ data })).id;

  const a = { tenant_id: tenantA, created_by_user_id: agentA };
  const l1 = await lease({
    ...a,
    property_id: p1,
    primary_renter_client_id: aicha,
    owner_client_id: helene,
    lease_number: 'BAIL-A-01',
    status: 'ACTIVE',
    start_date: on('2024-01-01'),
    currency: 'FCFA',
    rent_amount: 500_000,
    service_charge_amount: 50_000,
    security_deposit_amount: 1_000_000
  });
  const l2 = await lease({
    ...a,
    property_id: p2,
    primary_renter_client_id: bakary,
    owner_client_id: helene,
    lease_number: 'BAIL-A-02',
    status: 'ACTIVE',
    start_date: on('2024-03-01'),
    end_date: fromToday(45),
    currency: 'XOF',
    rent_amount: 200_000
  });
  const l3 = await lease({
    ...a,
    property_id: p4,
    primary_renter_client_id: emilie,
    lease_number: 'BAIL-A-03',
    status: 'ACTIVE',
    start_date: on('2024-02-01'),
    end_date: fromToday(200),
    currency: 'EUR',
    rent_amount: 1_500,
    service_charge_amount: 100,
    security_deposit_amount: 3_000
  });
  await lease({
    ...a,
    property_id: p3,
    primary_renter_client_id: bakary,
    lease_number: 'BAIL-A-04',
    status: 'ENDED',
    start_date: on('2023-01-01'),
    end_date: on('2024-06-30'),
    currency: 'XOF',
    rent_amount: 90_000
  });
  const lb = await lease({
    tenant_id: tenantB,
    created_by_user_id: agentB,
    property_id: pb,
    primary_renter_client_id: zoumana,
    lease_number: 'BAIL-B-01',
    status: 'ACTIVE',
    start_date: on('2024-01-01'),
    end_date: fromToday(30),
    currency: 'XOF',
    rent_amount: 777_777
  });

  type InstallmentStatus = 'DUE' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'CANCELED';
  const installment = async (
    tenant_id: string,
    lease_id: string,
    due_date: Date,
    status: InstallmentStatus,
    currency: string,
    amounts: { rent: number; service?: number; penalty?: number; paid?: number }
  ) =>
    (
      await db.rentalInstallment.create({
        data: {
          tenant_id,
          lease_id,
          due_date,
          status,
          currency,
          period_year: due_date.getUTCFullYear(),
          period_month: due_date.getUTCMonth() + 1,
          amount_rent: amounts.rent,
          amount_service: amounts.service ?? 0,
          penalty_amount: amounts.penalty ?? 0,
          amount_paid: amounts.paid ?? 0
        }
      })
    ).id;

  const full = { rent: 500_000, service: 50_000 };
  const i1 = await installment(tenantA, l1, on('2024-01-05'), 'PAID', 'FCFA', { ...full, paid: 550_000 });
  const i2 = await installment(tenantA, l1, on('2024-02-05'), 'PAID', 'FCFA', { ...full, paid: 550_000 });
  const i3 = await installment(tenantA, l1, on('2024-03-05'), 'PARTIAL', 'FCFA', { ...full, paid: 300_000 });
  await installment(tenantA, l1, on('2024-04-05'), 'OVERDUE', 'FCFA', { ...full, penalty: 10_000 });
  await installment(tenantA, l1, on('2024-05-05'), 'CANCELED', 'FCFA', full);
  const i6 = await installment(tenantA, l2, on('2024-03-10'), 'PAID', 'XOF', { rent: 200_000, paid: 200_000 });
  const i7 = await installment(tenantA, l2, on('2024-04-10'), 'OVERDUE', 'XOF', { rent: 200_000, paid: 50_000 });
  await installment(tenantA, l2, on('2024-07-10'), 'DUE', 'XOF', { rent: 200_000 });
  const euro = { rent: 1_500, service: 100 };
  const i9 = await installment(tenantA, l3, on('2024-02-01'), 'PAID', 'EUR', { ...euro, paid: 1_600 });
  const i10 = await installment(tenantA, l3, on('2024-05-01'), 'PARTIAL', 'EUR', { ...euro, paid: 600 });
  await installment(tenantA, l3, on('2024-08-01'), 'OVERDUE', 'EUR', euro);
  await installment(tenantA, l2, fromToday(10), 'DUE', 'XOF', { rent: 200_000 });
  await installment(tenantA, l1, fromToday(-20), 'OVERDUE', 'FCFA', full);
  const ib = await installment(tenantB, lb, on('2024-01-05'), 'OVERDUE', 'XOF', { rent: 777_777 });

  let sequence = 0;
  const payment = async (
    tenant_id: string,
    lease_id: string,
    renter_client_id: string,
    method: 'CASH' | 'BANK_TRANSFER' | 'CHECK' | 'MOBILE_MONEY' | 'CARD',
    status: 'SUCCESS' | 'FAILED' | 'CANCELED' | 'PENDING',
    currency: string,
    amount: number,
    at: Date,
    mm_operator?: 'ORANGE' | 'WAVE'
  ) =>
    (
      await db.rentalPayment.create({
        data: {
          tenant_id,
          lease_id,
          renter_client_id,
          method,
          status,
          currency,
          amount,
          mm_operator,
          idempotency_key: `usage-${(sequence += 1)}`,
          initiated_at: at,
          succeeded_at: status === 'SUCCESS' ? at : null,
          failed_at: status === 'FAILED' ? at : null,
          canceled_at: status === 'CANCELED' ? at : null
        }
      })
    ).id;

  const pay1 = await payment(tenantA, l1, aicha, 'CASH', 'SUCCESS', 'FCFA', 550_000, on('2024-01-06'));
  const pay2 = await payment(
    tenantA,
    l1,
    aicha,
    'MOBILE_MONEY',
    'SUCCESS',
    'FCFA',
    550_000,
    on('2024-02-04'),
    'ORANGE'
  );
  const pay3 = await payment(tenantA, l1, aicha, 'BANK_TRANSFER', 'SUCCESS', 'FCFA', 300_000, on('2024-03-08'));
  const pay4 = await payment(tenantA, l2, bakary, 'CASH', 'SUCCESS', 'XOF', 200_000, on('2024-03-12'));
  const pay5 = await payment(tenantA, l2, bakary, 'MOBILE_MONEY', 'SUCCESS', 'XOF', 50_000, on('2024-04-15'), 'WAVE');
  const pay6 = await payment(tenantA, l3, emilie, 'BANK_TRANSFER', 'SUCCESS', 'EUR', 1_600, on('2024-02-02'));
  const pay7 = await payment(tenantA, l3, emilie, 'CHECK', 'SUCCESS', 'EUR', 600, on('2024-05-20'));
  await payment(tenantA, l2, bakary, 'MOBILE_MONEY', 'FAILED', 'XOF', 200_000, on('2024-07-10'), 'ORANGE');
  await payment(tenantA, l1, aicha, 'CARD', 'CANCELED', 'FCFA', 560_000, on('2024-04-06'));
  await payment(tenantA, l1, aicha, 'CASH', 'PENDING', 'FCFA', 100_000, fromToday(0));
  await payment(tenantA, l2, bakary, 'MOBILE_MONEY', 'SUCCESS', 'XOF', 75_000, fromToday(-5), 'WAVE');
  const payB = await payment(tenantB, lb, zoumana, 'CASH', 'SUCCESS', 'XOF', 777_777, on('2024-01-06'));

  const allocations: [string, string, string, number, string][] = [
    [tenantA, pay1, i1, 550_000, 'FCFA'],
    [tenantA, pay2, i2, 550_000, 'FCFA'],
    [tenantA, pay3, i3, 300_000, 'FCFA'],
    [tenantA, pay4, i6, 200_000, 'XOF'],
    [tenantA, pay5, i7, 50_000, 'XOF'],
    [tenantA, pay6, i9, 1_600, 'EUR'],
    [tenantA, pay7, i10, 600, 'EUR'],
    [tenantB, payB, ib, 1, 'XOF']
  ];
  await db.rentalPaymentAllocation.createMany({
    data: allocations.map(([tenant_id, payment_id, installment_id, amount, currency]) => ({
      tenant_id,
      payment_id,
      installment_id,
      amount,
      currency
    }))
  });

  await db.rentalSecurityDeposit.createMany({
    data: [
      {
        tenant_id: tenantA,
        lease_id: l1,
        currency: 'FCFA',
        target_amount: 1_000_000,
        collected_amount: 1_000_000,
        held_amount: 1_000_000
      },
      {
        tenant_id: tenantA,
        lease_id: l3,
        currency: 'EUR',
        target_amount: 3_000,
        collected_amount: 1_500,
        held_amount: 1_500
      },
      { tenant_id: tenantB, lease_id: lb, currency: 'XOF', target_amount: 777_777 }
    ]
  });

  // Patrimoine : un actif par cas. Le total à l’écran ne prend qu’UNE valorisation par actif actif.
  const asset = async (
    tenantId: string,
    name: string,
    data: {
      assetClass: 'REAL_ESTATE' | 'CASH' | 'VEHICLE_EQUIPMENT';
      status?: 'DISPOSED';
      disposedAt?: Date;
      currency?: string;
      propertyId?: string;
    }
  ) => (await db.asset.create({ data: { tenantId, name, ...data } })).id;
  await asset(tenantA, 'Actif A Villa', { assetClass: 'REAL_ESTATE', propertyId: p1 });
  const bank = await asset(tenantA, 'Actif A Compte', { assetClass: 'CASH' });
  const euros = await asset(tenantA, 'Actif A Devises', { assetClass: 'CASH', currency: 'EUR' });
  const car = await asset(tenantA, 'Actif A Camion', {
    assetClass: 'VEHICLE_EQUIPMENT',
    status: 'DISPOSED',
    disposedAt: on('2025-01-15')
  });
  const assetB = await asset(tenantB, 'Actif B Compte', { assetClass: 'CASH' });
  const valuation = (
    tenantId: string,
    target: { propertyId: string } | { assetId: string },
    valuatedAt: Date,
    estimatedValue: number,
    currency = 'XOF'
  ) => ({ tenantId, ...target, valuatedAt, estimatedValue, currency });
  await db.assetValuation.createMany({
    data: [
      valuation(tenantA, { propertyId: p1 }, on('2024-01-15'), 150_000_000),
      valuation(tenantA, { propertyId: p1 }, on('2025-06-15'), 170_000_000),
      // Datée dans le futur : ce n’est pas encore la valeur actuelle.
      valuation(tenantA, { propertyId: p1 }, fromToday(400), 999_000_000),
      valuation(tenantA, { assetId: bank }, on('2025-01-31'), 5_000_000),
      valuation(tenantA, { assetId: bank }, on('2025-07-31'), 8_000_000),
      valuation(tenantA, { assetId: euros }, on('2025-07-31'), 10_000, 'EUR'),
      valuation(tenantA, { assetId: car }, on('2024-12-31'), 20_000_000),
      valuation(tenantB, { assetId: assetB }, on('2025-07-31'), 333_000_000)
    ]
  });
  // La villa n’a pas de valorisation propre : sa valeur est celle du bien A-001.

  // Stock : deux inventaires validés au dépôt central (seul le dernier compte) et un brouillon.
  const location = async (tenantId: string, label: string) =>
    (await db.stockLocation.create({ data: { tenantId, label, kind: 'WAREHOUSE' } })).id;
  const central = await location(tenantA, 'Dépôt Central');
  const north = await location(tenantA, 'Lieu A Nord');
  const centralB = await location(tenantB, 'Dépôt Central');
  const otherB = await location(tenantB, 'Lieu B Sud');
  const count = (tenantId: string, locationId: string, day: string, countedValue: number | null) => ({
    tenantId,
    locationId,
    countedAt: on(day),
    status: countedValue === null ? ('DRAFT' as const) : ('VALIDATED' as const),
    validatedAt: countedValue === null ? null : on(day),
    createdByUserId: tenantId === tenantA ? agentA : agentB,
    countedValue
  });
  await db.stockCount.createMany({
    data: [
      count(tenantA, central, '2025-03-01', 4_000_000),
      count(tenantA, central, '2025-09-01', 4_500_000),
      count(tenantA, central, '2026-01-10', null),
      count(tenantA, north, '2025-08-01', 1_200_000),
      count(tenantB, centralB, '2025-10-01', 7_000_000),
      count(tenantB, otherB, '2025-10-01', 800_000)
    ]
  });

  // Écarts du dernier inventaire central : ciment (90 - 100) × 5 000 = -50 000, fer (43 - 40) × 12 000 = +36 000,
  // soit -14 000. L’inventaire précédent et l’autre agence ne doivent pas compter.
  const item = async (tenantId: string, reference: string) =>
    (await db.stockItem.create({ data: { tenantId, reference, label: reference, unit: 'u' } })).id;
  const cement = await item(tenantA, 'CIMENT');
  const iron = await item(tenantA, 'FER');
  const cementB = await item(tenantB, 'CIMENT');
  const lineOf = async (
    locationId: string,
    day: string,
    itemId: string,
    expected: number,
    counted: number,
    unitCost: number
  ) => ({
    countId: (await db.stockCount.findFirstOrThrow({ where: { locationId, countedAt: on(day) } })).id,
    itemId,
    expectedQuantity: expected,
    countedQuantity: counted,
    unitCostAtValidation: unitCost
  });
  await db.stockCountLine.createMany({
    data: [
      await lineOf(central, '2025-09-01', cement, 100, 90, 5_000),
      await lineOf(central, '2025-09-01', iron, 40, 43, 12_000),
      await lineOf(central, '2025-03-01', cement, 10, 0, 5_000),
      await lineOf(centralB, '2025-10-01', cementB, 500, 0, 9_000)
    ]
  });

  // Chantiers : le premier a trois relevés, les autres un seul.
  const site = async (tenantId: string, name: string, percents: number[]) => {
    const { id } = await db.constructionSite.create({
      data: { tenantId, name, status: 'IN_PROGRESS', progressPercent: percents[percents.length - 1] }
    });
    await db.siteProgressEntry.createMany({
      data: percents.map((percent, index) => ({
        tenantId,
        siteId: id,
        percent,
        entryDate: on(`2025-0${index + 1}-15`),
        createdByUserId: tenantId === tenantA ? agentA : agentB
      }))
    });
  };
  await site(tenantA, 'Chantier A Alpha', [20, 50, 80]);
  await site(tenantA, 'Chantier A Bêta', [30]);
  await site(tenantA, 'Chantier A Gamma', [40]);
  await site(tenantB, 'Chantier B', [5]);

  // Relevés de gérance : les arriérés sont un cumul à la fin de chaque mois.
  const statement = (tenantId: string, ownerContactId: string, period: string, totalArrears: number) => ({
    tenantId,
    ownerContactId,
    period,
    totalArrears,
    totalRevenue: 0,
    totalExpenses: 0,
    netAmount: 0,
    computationVersion: 4
  });
  await db.ownerStatement.createMany({
    data: [
      statement(tenantA, eric.id, '2026-01', 300_000),
      statement(tenantA, eric.id, '2026-02', 450_000),
      statement(tenantA, eric.id, '2026-03', 600_000),
      statement(tenantA, awa.id, '2026-03', 90_000),
      statement(tenantB, beatrice.id, '2026-05', 999_999)
    ]
  });

  // Comptes des propriétaires : solde négatif = l'agence leur doit cette somme.
  const ownerAccount = (tenantId: string, label: string, balance: number) => ({
    tenantId,
    kind: 'OWNER' as const,
    label,
    balance
  });
  await db.thirdPartyAccount.createMany({
    data: [
      ownerAccount(tenantA, 'Compte Hélène', -150_000),
      ownerAccount(tenantA, 'Compte Éric', -50_000),
      ownerAccount(tenantA, 'Compte Awa', 20_000),
      ownerAccount(tenantB, 'Compte B', -900_000)
    ]
  });

  // Dépenses de l'année, ponctuelles et périodiques : chaque ligne est un paiement réel.
  const expense = (category: 'INSURANCE' | 'RENOVATION', amount: number, recurrence: 'ONE_OFF' | 'MONTHLY') => ({
    tenantId: tenantA,
    propertyId: p1,
    category,
    label: category,
    amount,
    recurrence,
    paidAt: fromToday(-5)
  });
  await db.propertyExpense.createMany({
    data: [
      expense('INSURANCE', 40_000, 'MONTHLY'),
      expense('INSURANCE', 60_000, 'ONE_OFF'),
      expense('RENOVATION', 500_000, 'ONE_OFF')
    ]
  });

  return { tenantA, tenantB };
}
