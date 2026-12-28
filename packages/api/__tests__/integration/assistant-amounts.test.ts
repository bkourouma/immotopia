/**
 * Justesse : les montants et statuts calcules par les vues de l'assistant, compares a ceux que rendent les
 * fonctions de l'application, sur les memes pieces saisies, validees et annulees par ces fonctions.
 *
 * Joue sur une copie jetable de la base de test : l'application est chargee apres le changement de base.
 */
import type { Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import { SESSION_ROW_PERMISSIONS, SESSION_TENANT } from '../../src/lib/ai/data-layer/generate-views';
import { findEntity, rowPermissionKeys } from '../../src/lib/ai/data-layer/registry';
import { connectReader, prepareReader, Reader } from '../helpers/assistant-reader';
import { Owner, Row, SchemaRows } from '../helpers/schema-rows';
import { createScratchDatabase } from '../helpers/scratch-database';

const HAS_TEST_DATABASE =
  Boolean(process.env.DATABASE_URL_TEST) && process.env.DATABASE_URL === process.env.DATABASE_URL_TEST;
const maybeDescribe = HAS_TEST_DATABASE ? describe : describe.skip;

const loadApp = async () => ({
  database: (await import('../../src/utils/database')).prisma,
  accounting: await import('../../src/lib/finance/accounting'),
  budgetAlerts: await import('../../src/lib/finance/budget-alerts'),
  budgets: await import('../../src/lib/finance/budgets'),
  commissions: await import('../../src/lib/sales/commissions'),
  deposits: await import('../../src/services/rental-deposit-service'),
  installments: await import('../../src/lib/finance/installment-status'),
  mandates: await import('../../src/lib/sales/mandates'),
  owners: await import('../../src/lib/owner-account/service'),
  progress: await import('../../src/lib/finance/site-progress'),
  wealth: await import('../../src/services/patrimoine-assets-service'),
  overview: await import('../../src/lib/patrimoine/queries'),
  orders: await import('../../src/lib/finance/purchase-orders'),
  properties: await import('../../src/services/property-service'),
  retentions: await import('../../src/lib/finance/retentions'),
  sites: await import('../../src/lib/finance/sites'),
  suppliers: await import('../../src/lib/finance/suppliers'),
  suppliersScreen: await import('../../src/controllers/finance-suppliers-controller'),
  syndics: await import('../../src/lib/syndics/queries'),
  treasury: await import('../../src/lib/treasury/service'),
  funding: await import('../../src/lib/treasury/funding')
});

maybeDescribe('Assistant : montants des vues et montants de l’application', () => {
  jest.setTimeout(300_000);
  const previousUrl = process.env.DATABASE_URL;
  const at = new Date('2026-03-04T10:00:00.000Z');
  const later = new Date(Date.now() + 90 * 86_400_000);
  let scratch: Awaited<ReturnType<typeof createScratchDatabase>>;
  let admin: PrismaClient;
  let reader: Reader;
  let app: Awaited<ReturnType<typeof loadApp>>;
  let rows: SchemaRows;
  let agency: Owner;
  let userId: string;

  /** Lecture par le role de l'assistant, dans l'agence, avec les droits de lignes. */
  const query = (sql: string, owner = agency): Promise<Row[]> =>
    reader.client.$transaction(async tx => {
      await tx.$queryRaw`SELECT set_config(${SESSION_TENANT}, ${owner.tenantId}, true),
                                set_config(${SESSION_ROW_PERMISSIONS}, ${rowPermissionKeys().join(',')}, true)`;
      return tx.$queryRawUnsafe<Row[]>(sql);
    });
  /** Colonnes d'une vue, par identifiant de ligne ; montants en nombres. */
  const view = async (name: string, ...columns: string[]) => {
    const seen = await query(`SELECT id, ${columns.join(', ')} FROM assistant_read.${name}`);
    return new Map(
      seen.map(row => [
        row.id,
        columns.map(column => (typeof row[column] === 'string' ? row[column] : Number(row[column])))
      ])
    );
  };

  beforeAll(async () => {
    scratch = await createScratchDatabase(process.env.DATABASE_URL_TEST as string, 'assistant_montants');
    process.env.DATABASE_URL = scratch.url;
    admin = new PrismaClient({ datasourceUrl: scratch.url, log: [] });
    await prepareReader(admin);
    reader = await connectReader(scratch.url);
    app = await loadApp();
    rows = await SchemaRows.open(admin);
    const tenant = await admin.tenant.create({ data: { name: 'Agence', slug: 'montants', type: 'AGENCY' } });
    agency = { tenantId: tenant.id, marker: 'MARQUEA', scale: 1_000, currency: 'XOF' };
    userId = (await rows.make(agency, 'User')).id as string;
  });

  afterAll(async () => {
    process.env.DATABASE_URL = previousUrl;
    await app?.database.$disconnect();
    await reader?.client.$disconnect();
    await admin?.$disconnect();
    await scratch?.drop();
  });

  it('fournisseurs, chantiers, bons de commande, budgets et tresorerie', async () => {
    const { tenantId } = agency;
    const tx = <T>(work: (client: never) => Promise<T>) => app.database.$transaction(client => work(client as never));
    const [bank] = (await app.treasury.listAccounts(tenantId)).filter(account => account.kind === 'BANK');
    await app.funding.createFunding(tenantId, userId, {
      treasuryAccountId: bank.id,
      kind: 'OPENING_BALANCE',
      amount: 5_000_000,
      fundedAt: '2026-01-05'
    });

    const [category, other] = await app.sites.listCostCategories(tenantId);
    const site = await app.sites.createConstructionSite(tenantId, { name: 'Chantier' });
    await app.sites.createConstructionSite(tenantId, { name: 'Chantier sans depense' });
    const [supplier, advanced] = [
      await tx(client => app.suppliers.createSupplierTx(client, tenantId, { name: 'Fournisseur', kind: 'MATERIALS' })),
      await tx(client => app.suppliers.createSupplierTx(client, tenantId, { name: 'Avance', kind: 'MATERIALS' }))
    ];
    const order = async (reference: string, amounts: number[], issue = true) => {
      const { id } = await tx(client =>
        app.orders.createPurchaseOrderTx(client, tenantId, {
          siteId: site.id,
          supplierId: supplier.id,
          reference,
          orderDate: at,
          lines: amounts.map(amount => ({ costCategoryId: category.id, label: reference, amount })),
          createdByUserId: userId
        })
      );
      if (issue) await tx(client => app.orders.issuePurchaseOrderTx(client, tenantId, id, userId));
      return id;
    };
    const bill = async (reference: string, amount: number, validate = true, orderId?: string) => {
      const invoice = await tx(client =>
        app.suppliers.createSupplierInvoiceTx(client, tenantId, {
          supplierId: supplier.id,
          invoiceDate: at,
          reference,
          lines: [{ label: reference, amount }],
          allocations: [{ siteId: site.id, costCategoryId: category.id, amount }],
          createdByUserId: userId
        })
      );
      if (orderId) await tx(client => app.orders.linkInvoiceToPurchaseOrderTx(client, tenantId, invoice.id, orderId));
      if (validate) await tx(client => app.suppliers.validateSupplierInvoiceTx(client, tenantId, invoice.id, userId));
      return invoice.id;
    };
    const pay = async (amount: number, invoiceId?: string, validate = true) => {
      const payment = await tx(client =>
        app.suppliers.createSupplierPaymentTx(client, tenantId, {
          supplierId: invoiceId ? supplier.id : advanced.id,
          paymentDate: at,
          amount,
          method: 'TRANSFER',
          treasuryAccountId: bank.id,
          allocations: invoiceId ? [{ invoiceId, amount }] : [],
          createdByUserId: userId
        })
      );
      if (validate) await tx(client => app.suppliers.validateSupplierPaymentTx(client, tenantId, payment.id, userId));
      return payment.id;
    };
    const cancel = (documentType: 'SUPPLIER_INVOICE' | 'SUPPLIER_PAYMENT', documentId: string) =>
      tx(client =>
        app.accounting.voidDocumentTx(client, {
          tenantId,
          documentType,
          documentId,
          reason: 'Essai',
          voidedByUserId: userId
        })
      );
    const retain = (sourceId: string) =>
      tx(client =>
        app.retentions.createRetentionTx(client, tenantId, {
          sourceType: 'SUPPLIER_INVOICE',
          sourceId,
          ratePercent: 10,
          plannedReleaseDate: later,
          createdByUserId: userId
        })
      );

    // Bons de commande : facture en partie, depasse, facture en brouillon seulement, jamais emis.
    const [partial, exceeded, pending] = [
      await order('BC-1', [90_000, 60_000]),
      await order('BC-2', [50_000]),
      await order('BC-3', [12_000])
    ];
    await order('BC-4', [33_000], false);

    // Sans retenue : regle en partie, regle puis annule, brouillon de reglement, solde, brouillon, annulee.
    const plain = await bill('F-1', 100_000, true, partial);
    await pay(30_000, plain);
    await cancel('SUPPLIER_PAYMENT', await pay(20_000, plain));
    await pay(5_000, plain, false);
    await pay(40_000, await bill('F-2', 40_000));
    await bill('F-3', 7_000, false, pending);
    await cancel('SUPPLIER_INVOICE', await bill('F-4', 9_000));
    // Avec retenue : detenue, puis liberee ; solde hors retenue.
    const held = await bill('F-5', 200_000);
    await retain(held);
    await pay(50_000, held);
    const released = await bill('F-6', 80_000, true, exceeded);
    const { id: retentionId } = await retain(released);
    await tx(client => app.retentions.releaseRetentionTx(client, tenantId, retentionId, userId));
    const settled = await bill('F-7', 60_000);
    await retain(settled);
    await pay(54_000, settled);
    // Avance sans facture : le solde change de signe.
    await pay(15_000);

    // Budgets : deux avenants valides et un brouillon ; un budget sans avenant.
    const budget = async (label: string) =>
      tx(client =>
        app.budgets.createSiteBudgetTx(client, tenantId, {
          siteId: site.id,
          label,
          lines: [
            { costCategoryId: category.id, label: 'Un', amountForecast: 1_000_000 },
            { costCategoryId: other.id, label: 'Deux', amountForecast: 250_000 }
          ]
        })
      );
    const amended = await budget('Budget amende');
    await tx(client => app.budgets.validateSiteBudgetTx(client, tenantId, amended.id, userId));
    for (const [deltas, validate] of [
      [[300_000, -50_000], true],
      [[-100_000], true],
      [[777_777], false]
    ] as const) {
      const amendment = await tx(client =>
        app.budgets.createBudgetAmendmentTx(client, tenantId, {
          budgetId: amended.id,
          amendmentDate: at,
          reason: 'Essai',
          lines: deltas.map((amountDelta, index) => ({ costCategoryId: [category, other][index].id, amountDelta })),
          createdByUserId: userId
        })
      );
      if (validate) await tx(client => app.budgets.validateBudgetAmendmentTx(client, tenantId, amendment.id, userId));
    }
    const untouched = await budget('Budget sans avenant');

    // 1. Reste du d'une facture : la formule que la description donne au modele.
    const heldJoin =
      "LEFT JOIN (SELECT source_id, currency, SUM(amount) AS held FROM retention_guarantees WHERE source_type = 'SUPPLIER_INVOICE' AND status = 'HELD' GROUP BY source_id, currency) r ON r.source_id = i.id AND r.currency = i.currency";
    expect(findEntity('supplier_invoices')?.description).toContain(heldJoin);
    expect(findEntity('supplier_invoices')?.description).toContain(
      'i.outstanding_before_retention - COALESCE(r.held, 0)'
    );
    const due = await query(
      `SELECT i.id, i.outstanding_before_retention - COALESCE(r.held, 0) AS due FROM assistant_read.supplier_invoices i ${heldJoin.replace('retention_guarantees', 'assistant_read.retention_guarantees')} WHERE i.status = 'VALIDATED'`
    );
    const screen = await new Promise<{ id: string; reference: string; remainingPayable: number | null }[]>(
      (resolve, reject) => {
        const response = { status: () => response, json: (body: { data: never }) => resolve(body.data) };
        app.suppliersScreen.listSupplierInvoicesHandler(
          {
            params: { supplierId: supplier.id },
            query: {},
            tenantContext: { tenantId },
            user: { userId }
          } as unknown as Request,
          response as unknown as Response,
          reject
        );
      }
    );
    const shown = screen.filter(invoice => invoice.remainingPayable !== null);
    expect(new Map(due.map(row => [row.id, Number(row.due)]))).toEqual(
      new Map(shown.map(invoice => [invoice.id, invoice.remainingPayable]))
    );
    expect(Object.fromEntries(shown.map(invoice => [invoice.reference, invoice.remainingPayable]))).toEqual({
      'F-1': 70_000,
      'F-2': 0,
      'F-5': 130_000,
      'F-6': 80_000,
      'F-7': 0
    });

    // 2. Solde d'un fournisseur, et son sens.
    const balances = await app.suppliers.getSuppliersBalance(tenantId, {});
    const suppliers = await view('suppliers', 'balance', 'agency_owes', 'advance_paid');
    expect(balances.lines.find(line => line.supplierId === supplier.id)?.balance).toBeGreaterThan(0);
    expect(balances.lines.find(line => line.supplierId === advanced.id)?.balance).toBe(-15_000);
    expect(suppliers).toEqual(
      new Map(
        balances.lines.map(line => [
          line.supplierId,
          [line.balance, Math.max(line.balance, 0), Math.max(-line.balance, 0)]
        ])
      )
    );

    // 3. Cout reel d'un chantier.
    const { sites } = await app.sites.listConstructionSites(tenantId);
    expect(await view('construction_sites', 'actual_cost')).toEqual(
      new Map(sites.map(row => [row.id, [row.actualCost]]))
    );
    expect(sites.map(row => row.actualCost).sort()).toEqual([0, 480_000]);

    // 4. Bon de commande : total, facture, reste a facturer. Puis engage du chantier.
    const orders = await app.orders.listPurchaseOrders(tenantId, {});
    expect(await view('purchase_orders', 'total_amount', 'invoiced_amount', 'remaining_amount')).toEqual(
      new Map(orders.map(row => [row.id, [row.totalAmount, row.invoicedAmount, row.remainingAmount]]))
    );
    expect(orders.map(row => row.remainingAmount).sort()).toEqual([0, 12_000, 33_000, 50_000]);
    const [open] = await query(
      `SELECT SUM(remaining_amount) AS open FROM assistant_read.purchase_orders WHERE status = 'ISSUED' AND site_id = '${site.id}'`
    );
    expect(Number(open.open)).toBe((await app.orders.getSiteEngagement(tenantId, site.id)).openCommitments);

    // 5. Budget revise : meme demarche que pour le reste du.
    const deltaJoin =
      "LEFT JOIN (SELECT budget_id, currency, SUM(total_delta) AS delta FROM budget_amendments WHERE status = 'VALIDATED' GROUP BY budget_id, currency) a ON a.budget_id = b.id AND a.currency = b.currency";
    expect(findEntity('site_budgets')?.description).toContain(deltaJoin);
    expect(findEntity('site_budgets')?.description).toContain('b.initial_total + COALESCE(a.delta, 0)');
    const revised = await query(
      `SELECT b.id, b.initial_total, b.initial_total + COALESCE(a.delta, 0) AS revised FROM assistant_read.site_budgets b ${deltaJoin.replace('budget_amendments', 'assistant_read.budget_amendments')}`
    );
    const totals = await tx(client =>
      app.budgetAlerts.getRevisedBudgetTotals(client, tenantId, [amended.id, untouched.id])
    );
    expect(
      new Map(
        revised.map(row => [row.id, { initialTotal: Number(row.initial_total), revisedTotal: Number(row.revised) }])
      )
    ).toEqual(totals);
    expect([...totals.values()].map(total => total.revisedTotal).sort()).toEqual([1_250_000, 1_400_000]);

    // 6. Solde de tresorerie.
    const accounts = await app.treasury.listAccounts(tenantId);
    expect(await view('treasury_accounts', 'balance')).toEqual(new Map(accounts.map(row => [row.id, [row.balance]])));
    expect(accounts.map(row => row.balance)).toContain(5_000_000 - 30_000 - 40_000 - 50_000 - 54_000 - 15_000);
  });

  it('commissions de vente', async () => {
    const commission = await rows.make(agency, 'SaleCommission', {
      values: { amountInclTax: 118_000, amountExclTax: 100_000 }
    });
    for (const [amount, status] of [
      [50_000, 'POSTED'],
      [8_000, 'POSTED'],
      [60_000, 'VOIDED']
    ] as const)
      await rows.make(agency, 'SaleCommissionPayment', { values: { commissionId: commission.id, amount, status } });
    await rows.make(agency, 'SaleCommission', { variant: 'sparse', values: { amountInclTax: 23_600 } });
    const { items } = await app.commissions.listCommissions(agency.tenantId, {});
    expect(items.map(item => item.remainingAmount).sort()).toEqual([23_600, 60_000]);
    expect(await view('sale_commissions', 'amount_incl_tax', 'paid_amount', 'remaining_amount')).toEqual(
      new Map(items.map(item => [item.id, [item.amountInclTax, item.paidAmount, item.remainingAmount]]))
    );
  });

  it('depots de garantie et echeances', async () => {
    await rows.make(agency, 'RentalSecurityDeposit', {
      values: { collected_amount: 300_000.1, refunded_amount: 100_000, forfeited_amount: 45_000, held_amount: 12_000 }
    });
    const deposits = await admin.rentalSecurityDeposit.findMany({ where: { tenant_id: agency.tenantId } });
    expect(await view('rental_deposits', 'current_balance')).toEqual(
      new Map(deposits.map(row => [row.id, [app.deposits.computeDepositBalance(row)]]))
    );
    expect(deposits.map(app.deposits.computeDepositBalance)).toEqual([155_000.1]);

    for (const [index, values] of [
      { status: 'DRAFT', due_date: later, amount_paid: 0 },
      { status: 'DUE', due_date: at, amount_paid: 0 },
      { status: 'DUE', due_date: at, amount_paid: 10 },
      { status: 'OVERDUE', due_date: at, amount_paid: 9_999_999 }
    ].entries())
      await rows.make(agency, 'RentalInstallment', {
        values: { ...values, period_year: 2100 + index, period_month: 1 }
      });
    const now = new Date();
    const installments = await admin.rentalInstallment.findMany({ where: { tenant_id: agency.tenantId } });
    const statuses = new Map(installments.map(row => [row.id, [app.installments.computeInstallmentStatus(row, now)]]));
    expect(new Set([...statuses.values()].flat())).toEqual(new Set(['DRAFT', 'OVERDUE', 'PARTIAL', 'PAID']));
    expect(await view('rental_installments', 'status')).toEqual(statuses);

    // « Les impayes » : le filtre donne par la description prend aussi l'echeance echue et payee en partie.
    const rule = 'due_on < CURRENT_DATE AND outstanding_amount > 0';
    expect(findEntity('rental_installments')?.description).toContain(rule);
    const unpaid = await query(`SELECT status FROM assistant_read.rental_installments WHERE ${rule}`);
    expect(unpaid.map(row => row.status).sort()).toEqual(['OVERDUE', 'PARTIAL']);
  });

  it('compte partage : le total juste se lit sur le compte, pas sur les fiches', async () => {
    const account = await rows.make(agency, 'ThirdPartyAccount', {
      salt: 'salaires',
      values: { kind: 'EMPLOYEE', balance: 90_000 }
    });
    for (const salt of ['un', 'deux'])
      await rows.make(agency, 'Employee', { salt, values: { thirdPartyAccountId: account.id } });
    const balances = [...(await view('employees', 'balance')).values()];
    expect(balances).toEqual([[90_000], [90_000]]);
    const [total] = await query(
      `SELECT SUM(balance) AS total FROM assistant_read.third_party_accounts WHERE kind = 'EMPLOYEE' AND balance > 0`
    );
    expect(Number(total.total)).toBe(90_000);
  });

  it('appels de charges : regle, reste du et statut', async () => {
    const lot = await rows.make(agency, 'SyndicateLot');
    const syndicateId = lot.syndicateId as string;
    await admin.syndicate.update({ where: { id: syndicateId }, data: { status: 'ACTIVE' } });
    const now = Date.now();
    for (const [index, [amount, status, dueDate, paid]] of (
      [
        [100_000, 'PENDING', now + 3_600_000, []],
        [100_000, 'PENDING', now - 60_000, []],
        [100_000.5, 'PARTIAL', now - 60_000, [40_000, 10_000.25]],
        [100_000, 'PARTIAL', now + 86_400_000, [1]],
        [100_000, 'PAID', now - 86_400_000, [100_000]],
        [100_000, 'PAID', now - 86_400_000, [100_000, 500]]
      ] as const
    ).entries()) {
      const call = await rows.make(agency, 'ChargeCall', {
        salt: `appel ${index}`,
        values: { syndicateId, lotId: lot.id, amount, status, dueDate: new Date(dueDate) }
      });
      for (const part of paid)
        await rows.make(agency, 'ChargePaymentAllocation', {
          salt: `part ${index} ${part}`,
          values: { chargeCallId: call.id, amount: part }
        });
    }
    const calls = await app.syndics.listChargeCallsBySyndicate(agency.tenantId, syndicateId, {
      pagination: { page: 1, limit: 100 }
    });
    const expected = new Map(calls.map(call => [call.id, [call.paidAmount, call.outstandingAmount, call.status]]));
    expect(new Set(calls.map(call => call.status))).toEqual(new Set(['PENDING', 'PARTIAL', 'PAID', 'OVERDUE']));
    const seen = await view('syndic_charge_calls', 'paid_amount', 'outstanding_amount', 'status');
    expect(new Map([...seen].filter(([id]) => expected.has(id as string)))).toEqual(expected);
  });

  const newAgency = async (slug: string): Promise<Owner> => {
    const { id } = await admin.tenant.create({ data: { name: slug, slug, type: 'AGENCY' } });
    return { tenantId: id, marker: 'MARQUEA', scale: 1_000, currency: 'XOF' };
  };
  const dayOf = (value: unknown) => (value ? new Date(value as string).toISOString().slice(0, 10) : null);

  it('valeur actuelle des actifs et des biens : celle de l’application, et des totaux qui s’additionnent', async () => {
    const owner = await newAgency('montants-patrimoine');
    const { tenantId } = owner;
    const future = new Date(Date.now() + 30 * 86_400_000);
    const asset = async (name: string, values: Row = {}) => {
      const row = await rows.make(owner, 'Asset', {
        salt: name,
        variant: 'sparse',
        values: {
          name,
          assetClass: 'VEHICLE_EQUIPMENT',
          status: 'ACTIVE',
          currency: 'XOF',
          propertyId: null,
          ...values
        }
      });
      return row.id as string;
    };
    let entered = 0;
    const value = (target: Row, on: string | Date, estimatedValue: number, currency = 'XOF') => {
      entered += 1;
      return rows.make(owner, 'AssetValuation', {
        salt: String(entered),
        variant: 'sparse',
        values: {
          propertyId: null,
          ...target,
          valuatedAt: new Date(on),
          // Saisies dans l'ordre du test : c'est ce qui departage deux estimations du meme jour.
          createdAt: new Date(Date.UTC(2026, 5, 1, 0, entered)),
          estimatedValue,
          currency
        }
      });
    };
    const property = async (salt: string, values: Row = {}) =>
      (await rows.make(owner, 'Property', { salt, values: { status: 'AVAILABLE', currency: 'XOF', ...values } })).id;

    const car = await asset('voiture');
    await value({ assetId: car }, '2026-03-01', 9_000_000);
    await value({ assetId: car }, '2026-05-01', 7_000_000);
    await value({ assetId: car }, '2026-05-01', 7_500_000);
    await value({ assetId: car }, '2026-04-01', 8_000_000);
    await value({ assetId: car }, future, 1);
    const fund = await asset('fonds', { currency: 'EUR', exchangeRateToXof: 655.957 });
    await value({ assetId: fund }, '2026-01-01', 5_000_000, 'XOF');
    await value({ assetId: fund }, '2026-02-01', 10_000, 'EUR');
    const mixed = await asset('mixte', { currency: 'EUR', exchangeRateToXof: 655.957 });
    await value({ assetId: mixed }, '2026-01-01', 10_000, 'EUR');
    await value({ assetId: mixed }, '2026-02-01', 4_000_000, 'XOF');
    const home = await property('maison');
    const linked = await asset('maison', { assetClass: 'REAL_ESTATE', propertyId: home });
    await value({ propertyId: home }, '2026-01-10', 40_000_000);
    await value({ propertyId: home }, '2026-02-10', 45_000_000);
    // Rattachee par erreur a l'actif : l'application ne lit que celles du bien.
    await value({ assetId: linked }, '2026-06-10', 3);
    await asset('jamais estime');
    for (const [name, values] of [
      ['archive', { status: 'ARCHIVED' }],
      ['cede', { status: 'DISPOSED', disposedAt: new Date('2026-01-01') }],
      ['cede plus tard', { status: 'DISPOSED', disposedAt: future }]
    ] as const)
      await value({ assetId: await asset(name, values) }, '2026-02-01', 1_000_000);

    const seen = await query('SELECT * FROM assistant_read.asset_current_values', owner);
    expect(seen).toHaveLength(8);
    for (const row of seen) {
      const { currentValue } = await app.wealth.getAsset(tenantId, row.id as string);
      expect([row.name, row.current_value && Number(row.current_value), dayOf(row.valued_on)]).toEqual([
        row.name,
        currentValue?.amount ?? null,
        dayOf(currentValue?.valuatedAt)
      ]);
      if (currentValue) expect([row.name, row.currency]).toEqual([row.name, currentValue.currency]);
    }
    expect(Number(seen.find(row => row.id === car)?.current_value)).toBe(7_500_000);
    expect(Number(seen.find(row => row.id === linked)?.current_value)).toBe(45_000_000);

    // « Valeur totale de mon patrimoine » : la somme par devise, puis en francs CFA comme a l'ecran.
    const held = `WHERE status = 'ACTIVE' OR (status = 'DISPOSED' AND disposed_at > CURRENT_DATE)`;
    const totals = await query(
      `SELECT currency, SUM(current_value) AS total FROM assistant_read.asset_current_values ${held} GROUP BY currency`,
      owner
    );
    expect(new Map(totals.map(row => [row.currency, Number(row.total)]))).toEqual(
      new Map([
        ['XOF', 7_500_000 + 4_000_000 + 45_000_000 + 1_000_000],
        ['EUR', 10_000]
      ])
    );
    const [converted] = await query(
      `SELECT SUM(ROUND(current_value * CASE WHEN currency = 'XOF' THEN 1 ELSE exchange_rate_to_xof END)) AS total
         FROM assistant_read.asset_current_values ${held}`,
      owner
    );
    expect(Number(converted.total)).toBe((await app.wealth.getNetWorth(tenantId, {})).totalAssets);
    // Le faux total, lui, aurait compte chaque estimation.
    const [history] = await query('SELECT SUM(estimated_value) AS total FROM assistant_read.asset_valuations', owner);
    expect(Number(history.total)).toBeGreaterThan(100_000_000);

    const sold = await property('vendue', { status: 'SOLD' });
    await value({ propertyId: sold }, '2026-02-10', 20_000_000);
    const land = await property('terrain');
    await value({ propertyId: land }, '2026-02-10', 6_000_000);
    await value({ propertyId: land }, '2026-02-10', 6_500_000);
    await property('jamais estimee');
    const [portfolio] = await query(
      `SELECT SUM(current_value) AS total FROM assistant_read.property_current_values
        WHERE ownership_type = 'TENANT' AND status NOT IN ('SOLD', 'ARCHIVED')`,
      owner
    );
    expect(Number(portfolio.total)).toBe(51_500_000);
    expect(Number(portfolio.total)).toBe((await app.overview.getPatrimoineOverview(tenantId)).totalEstimatedValue);
  });

  it('dernier releve d’un chantier, dernier inventaire d’un lieu, derniere offre et dernier reversement', async () => {
    const owner = await newAgency('montants-derniers');
    const { tenantId } = owner;
    const progress = async (salt: string, entries: readonly (readonly [string, number])[]) => {
      const site = await app.sites.createConstructionSite(tenantId, { name: salt });
      for (const [entryDate, percent] of entries)
        await app.database.$transaction(tx =>
          app.progress.recordSiteProgressTx(tx as never, tenantId, {
            siteId: site.id,
            entryDate: new Date(entryDate),
            percent,
            createdByUserId: userId
          } as never)
        );
    };
    await progress('avance', [
      ['2026-02-01', 20],
      ['2026-04-01', 60],
      ['2026-03-01', 40]
    ]);
    await progress('demarre', [['2026-03-15', 10]]);
    await progress('sans releve', []);
    const board = await app.progress.listSitesProgressBoard(tenantId);
    for (const name of ['construction_sites', 'construction_sites_progress_board']) {
      const seen = await query(`SELECT * FROM assistant_read.${name}`, owner);
      expect(seen.map(row => [row.id, row.progress_percent, dayOf(row.last_progress_on)]).sort()).toEqual(
        board.map(row => [row.id, row.progressPercent, dayOf(row.lastEntryDate)]).sort()
      );
    }

    const location = async (salt: string, counts: readonly (readonly [string, string, number | null])[]) => {
      const { id } = await rows.make(owner, 'StockLocation', { salt, variant: 'sparse' });
      const made: unknown[] = [];
      for (const [countedAt, status, countedValue] of counts)
        made.push(
          (
            await rows.make(owner, 'StockCount', {
              salt: `${salt} ${countedAt}`,
              variant: 'sparse',
              values: {
                locationId: id,
                countedAt: new Date(countedAt),
                // Le service pose la date de validation : c’est elle qui désigne le dernier inventaire.
                validatedAt: status === 'VALIDATED' ? new Date(countedAt) : null,
                status,
                countedValue,
                kind: 'REGULAR'
              }
            })
          ).id
        );
      return { id, made };
    };
    const main = await location('magasin', [
      ['2026-01-31', 'VALIDATED', 900_000],
      ['2026-02-28', 'VALIDATED', 700_000],
      // Plus recents, mais ni definitifs ni valorises.
      ['2026-03-31', 'CANCELLED', null],
      ['2026-04-30', 'COUNTED', null]
    ]);
    const other = await location('depot', [['2026-01-15', 'VALIDATED', 300_000]]);
    const empty = await location('neuf', []);
    const counted = await query('SELECT * FROM assistant_read.stock_location_last_counts', owner);
    expect(
      new Map(
        counted.map(row => [row.id, [row.last_count_id, dayOf(row.last_counted_on), Number(row.last_counted_value)]])
      )
    ).toEqual(
      new Map<unknown, unknown>([
        [main.id, [main.made[1], '2026-02-28', 700_000]],
        [other.id, [other.made[0], '2026-01-15', 300_000]],
        [empty.id, [null, null, 0]]
      ])
    );

    const mandates = [];
    for (const [salt, offers] of [
      [
        'acceptee',
        [
          [50, null, 'ACCEPTED'],
          [90, null, 'SUBMITTED']
        ]
      ],
      [
        'negociee',
        [
          [50, 65, 'ACCEPTED'],
          [40, null, 'REJECTED']
        ]
      ],
      [
        'recue',
        [
          [30, null, 'REJECTED'],
          [35, 45, 'COUNTERED']
        ]
      ],
      ['aucune', []]
    ] as const) {
      const { id } = await rows.make(owner, 'SaleMandate', { salt });
      mandates.push(id as string);
      for (const [index, [amount, counterAmount, status]] of offers.entries())
        await rows.make(owner, 'SaleOffer', {
          salt: `${salt} ${index}`,
          values: { mandateId: id, amount, counterAmount, status, createdAt: new Date(Date.UTC(2026, 1, 1 + index)) }
        });
    }
    const seenOffers = new Map(
      (await query('SELECT id, last_offer_amount FROM assistant_read.sale_mandates', owner)).map(row => [
        row.id,
        row.last_offer_amount === null ? null : Number(row.last_offer_amount)
      ])
    );
    for (const id of mandates) {
      const { offers } = await app.mandates.getMandateDetail(tenantId, id);
      // Meme choix que la fiche du bien (PropertySaleCard).
      const shown = offers.find(offer => offer.status === 'ACCEPTED') ?? offers[0];
      expect(seenOffers.get(id)).toBe(shown ? (shown.agreedPrice ?? shown.amount) : null);
    }
    expect(mandates.map(id => seenOffers.get(id))).toEqual([50, 65, 35, null]);

    const client = await rows.make(owner, 'TenantClient', { salt: 'mandant', values: { clientType: 'OWNER' } });
    const account = await rows.make(owner, 'ThirdPartyAccount', {
      salt: 'mandant',
      values: { kind: 'OWNER', tenantClientId: client.id, balance: 0 }
    });
    for (const [index, [paidAt, amount, status]] of (
      [
        ['2026-03-05', 100, 'VALIDATED'],
        ['2026-04-05', 200, 'VALIDATED'],
        ['2026-05-05', 300, 'VOIDED'],
        ['2026-02-05', 400, 'VALIDATED']
      ] as const
    ).entries())
      await rows.make(owner, 'OwnerPayout', {
        salt: `reversement ${index}`,
        values: {
          ownerClientId: client.id,
          accountId: account.id,
          paidAt: new Date(paidAt),
          amount,
          status,
          statementId: null
        }
      });
    const listed = (await app.owners.listOwnerAccounts(tenantId)).find(item => item.ownerClientId === client.id);
    const [seenAccount] = (await query('SELECT * FROM assistant_read.owner_accounts', owner)).filter(
      row => row.client_id === client.id
    );
    expect([dayOf(seenAccount.last_payout_on), Number(seenAccount.last_payout_amount)]).toEqual(['2026-04-05', 200]);
    expect([dayOf(seenAccount.last_payout_on), Number(seenAccount.last_payout_amount)]).toEqual([
      dayOf(listed?.lastPayout?.paidAt),
      listed?.lastPayout?.amount
    ]);
    expect(dayOf(seenAccount.last_movement_on)).toBe(dayOf(listed?.lastMovementAt));
  });

  it('perimetre des biens', async () => {
    const { tenantId } = agency;
    const elsewhere = await admin.tenant.create({ data: { name: 'Autre', slug: 'montants-autre', type: 'AGENCY' } });
    const other: Owner = { tenantId: elsewhere.id, marker: 'MARQUEB', scale: 1_000, currency: 'XOF' };
    const mandates = {
      active: [[tenantId, true]],
      revoked: [[tenantId, false]],
      foreign: [[other.tenantId, true]],
      none: []
    };
    for (const ownershipType of ['TENANT', 'CLIENT', 'PUBLIC'])
      for (const status of ['AVAILABLE', 'ARCHIVED'])
        for (const holder of [tenantId, other.tenantId, null])
          for (const [name, wanted] of Object.entries(mandates)) {
            const salt = [ownershipType, status, holder, name].join(' ');
            const { id } = await rows.make(agency, 'Property', {
              salt,
              values: { ownershipType, status, isPublished: true }
            });
            await admin.property.update({ where: { id: id as string }, data: { tenantId: holder } });
            for (const [mandatee, isActive] of wanted)
              await rows.make(mandatee === tenantId ? agency : other, 'PropertyMandate', {
                salt,
                values: { propertyId: id, isActive }
              });
          }
    const list = async (status?: 'ARCHIVED') =>
      (await app.properties.listProperties(tenantId, null, { excludePublicListings: true, status, limit: 1_000 }))
        .properties;
    const expected = [...(await list()), ...(await list('ARCHIVED'))].map(property => property.id).sort();
    expect(expected.length).toBeGreaterThan(10);
    expect([...(await view('properties', 'status')).keys()].sort()).toEqual(expected);
  });
});
