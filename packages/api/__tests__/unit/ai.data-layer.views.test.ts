import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  generateMigrationSql,
  generateProvisionSql,
  generateViewSql,
  generateViewsSql,
  ident,
  literal,
  viewColumnNames
} from '../../src/lib/ai/data-layer/generate-views';
import { dataRegistry, findEntity } from '../../src/lib/ai/data-layer/registry';
import type { DataColumn, DataEntity, DataExpression, DataNotExists } from '../../src/lib/ai/data-layer/types';

const AGENCY = "nullif(current_setting('immotopia.assistant_tenant', true), '')";
const base: DataEntity = {
  name: 'probe',
  model: 'RentalLease',
  label: 'Essai',
  description: 'Vue d’essai.',
  tenantPath: 'tenant_id',
  feature: 'RENTAL',
  permissions: ['RENTAL_LEASES_VIEW'],
  columns: [{ name: 'id', field: 'id', type: 'string', label: 'Identifiant' }]
};
/** `SELECT *`, `alias.*` ou `, *` : jamais une multiplication, dont l'étoile suit un opérande. */
const GLOBAL_SELECTION = /(?:\bSELECT(?:\s+(?:ALL|DISTINCT))?|[.,])\s*\*/i;
const withField = (field: string) =>
  generateViewSql({ ...base, columns: [{ name: 'value', field, type: 'string', label: 'Valeur' }] });

it('le fichier de mise en service versionné est à jour', () => {
  const file = readFileSync(join(__dirname, '../../scripts/provision-assistant-reader.sql'), 'utf8');
  // À régénérer : npm run assistant:views -w @immotopia/api -- provision
  expect(file.replace(/\r\n/g, '\n')).toBe(generateProvisionSql(dataRegistry));
});

it('la dernière migration des vues suit le registre', () => {
  const folder = join(__dirname, '../../prisma/migrations');
  const last = readdirSync(folder)
    .filter(name => /^\d{14}_/.test(name))
    .sort()
    .map(name => ({ name, sql: readFileSync(join(folder, name, 'migration.sql'), 'utf8').replace(/\r\n/g, '\n') }))
    .filter(({ sql }) => sql.includes('"assistant_read"') || sql.includes('assistant_read.'))
    .pop();
  // Registre ou table lue modifiés : npm run assistant:views -w @immotopia/api -- migration <AAAAMMJJhhmmss_nom>
  // (nouvelle migration si celle-ci est déjà livrée ; voir README.md, « Mise en base »).
  expect(last?.name).toBeDefined();
  const { sql } = last!;
  expect(sql.slice(sql.indexOf('-- Généré par'))).toBe(generateViewsSql(dataRegistry));
});

it('entoure les changements de tables d’une migration, sans jamais les répéter', () => {
  const views = generateViewsSql(dataRegistry);
  expect(generateMigrationSql(dataRegistry)).toBe(views);
  expect(generateMigrationSql(dataRegistry, `${views.slice(0, 200)}\n-- registre plus ancien`)).toBe(views);
  const change = 'ALTER TABLE "suppliers" ALTER COLUMN "name" TYPE VARCHAR(80);';
  const migration = generateMigrationSql(dataRegistry, `-- AlterTable\r\n${change}\r\n`);
  expect(migration.indexOf('DROP VIEW')).toBeLessThan(migration.indexOf(change));
  expect(migration.indexOf(change)).toBeLessThan(migration.indexOf('CREATE VIEW'));
  expect(migration.endsWith(views)).toBe(true);
  expect(generateMigrationSql(dataRegistry, migration)).toBe(migration);
});

it('est déterministe et ferme chaque vue sur l’agence', () => {
  const sql = generateViewsSql(dataRegistry);
  expect(generateViewsSql(dataRegistry)).toBe(sql);
  for (const entity of dataRegistry.entities) {
    const view = generateViewSql(entity);
    expect(sql).toContain(view);
    expect(view).toContain('WITH (security_barrier = true)');
    expect(view).toMatch(/\nWHERE [^\n]+ = nullif\(current_setting\('immotopia\.assistant_tenant', true\), ''\)/);
    expect(sql).toContain(`GRANT SELECT ON "assistant_read"."${entity.name}" TO`);
  }
  expect(sql).not.toMatch(/CASCADE|DROP ROLE/);
  expect(sql).not.toMatch(GLOBAL_SELECTION);
  expect(sql.match(/GRANT /g)).toHaveLength(dataRegistry.entities.length + 1);
});

it('reconnaît une sélection globale sans la confondre avec un produit', () => {
  for (const sql of [
    'SELECT * FROM x',
    'select\n  * FROM x',
    'SELECT DISTINCT * FROM x',
    'SELECT t.* FROM x t',
    'SELECT "t" . * FROM x t',
    'SELECT t."id", * FROM x t',
    'SELECT t."id",\n  j1.* FROM x t'
  ])
    expect(sql).toMatch(GLOBAL_SELECTION);
  const product = generateViewSql({
    ...base,
    columns: [
      {
        name: 'yearly',
        type: 'number',
        label: 'Par an',
        compute: { op: 'multiply', args: [{ field: 'rent_amount' }, { literal: 12 }] }
      }
    ]
  });
  expect(product).toContain('(t."rent_amount" * 12)');
  expect(product).not.toMatch(GLOBAL_SELECTION);
});

it('retire les tables temporaires au rôle de lecture, sans nommer la base ni léser les autres rôles', () => {
  const sql = generateProvisionSql(dataRegistry);
  const [grant, revoke, check] = [
    `EXECUTE format('GRANT TEMPORARY ON DATABASE %I TO %I', current_database(), holder.rolname)`,
    `EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC, immotopia_assistant_reader', current_database())`,
    `IF has_database_privilege('immotopia_assistant_reader', current_database(), 'TEMPORARY') THEN`
  ].map(part => sql.indexOf(part));
  expect(grant).toBeGreaterThan(0);
  expect(revoke).toBeGreaterThan(grant);
  expect(check).toBeGreaterThan(revoke);
});

it('garde les noms et le sens des deux vues locatives déjà en service', () => {
  expect([...viewColumnNames(findEntity('rental_receipts')!)].sort()).toEqual(
    ['amount', 'currency', 'method', 'received_on'].sort()
  );
  expect([...viewColumnNames(findEntity('rental_installments')!)].sort()).toEqual(
    [
      'allocated_amount',
      'currency',
      'due_on',
      'gross_amount',
      'outstanding_amount',
      'status',
      // Ajoutées pour les jointures et les noms lisibles.
      'id',
      'lease_id',
      'lease_number',
      'period_month',
      'period_year',
      'property_reference',
      'renter_name'
    ].sort()
  );
  const receipts = generateViewSql(findEntity('rental_receipts')!);
  expect(receipts).toContain(`t."status" = 'SUCCESS'`);
  expect(receipts).toContain(`CASE WHEN t."currency" = 'FCFA' THEN 'XOF' ELSE left(t."currency", 12) END`);
  expect(generateViewSql(findEntity('rental_installments')!)).toContain(`t."status" <> 'CANCELED'`);
});

it('filtre aussi la table jointe sur l’agence', () => {
  expect(withField('primaryRenter.id')).toContain(
    `LEFT JOIN public."tenant_clients" j1 ON j1."id" = t."primary_renter_client_id" AND j1."tenant_id" = ${AGENCY}`
  );
  // Fiche client filtrée d'abord, compte ensuite.
  expect(withField('primaryRenter.user.fullName')).toMatch(
    /"tenant_clients" j1 ON [^\n]+ AND j1\."tenant_id" = nullif[^\n]+\nLEFT JOIN public\."users" j2 ON j2\."id" = j1\."user_id"/
  );
});

it('ne nomme un collaborateur que par son appartenance à l’agence', () => {
  const expected = new RegExp(
    String.raw`LEFT JOIN \(public\."memberships" j1 JOIN public\."users" j2 ON [^\n]+ AND j1\."tenant_id" = nullif`
  );
  expect(withField('createdBy.fullName')).toMatch(expected);
  const byId = generateViewSql({
    ...base,
    model: 'Property',
    tenantPath: 'tenantId',
    columns: [{ name: 'author', memberName: 'internalReference', type: 'string', label: 'Auteur' }]
  });
  expect(byId).toMatch(expected);
});

it('remonte jusqu’à l’agence quand la table jointe n’en porte pas', () => {
  const sql = generateViewSql({
    ...base,
    model: 'LotTenantAssignment',
    tenantPath: 'lot.syndicate.tenantId',
    columns: [{ name: 'lot_id', field: 'lot.id', type: 'string', label: 'Lot' }]
  });
  expect(sql).toMatch(
    /LEFT JOIN \(public\."syndicate_lots" j1 JOIN public\."syndicates" j2 ON [^\n]+"tenant_id" = nullif/
  );
  expect(sql).toMatch(/WHERE j\d\."tenant_id" = nullif/);
});

it('ferme les lignes réservées quand les variables de session manquent', () => {
  const sql = generateViewSql({
    ...base,
    model: 'CashSession',
    tenantPath: 'tenantId',
    rowRestriction: { permission: 'FINANCE_ACCOUNTS_READ', orWhen: [{ field: 'cashierUserId', op: 'isCurrentUser' }] }
  });
  expect(sql).toContain(
    `AND ('FINANCE_ACCOUNTS_READ' = ANY (string_to_array(current_setting('immotopia.assistant_row_permissions', true), ','))` +
      ` OR t."cashier_user_id"::text = nullif(current_setting('immotopia.assistant_user', true), ''));`
  );
});

describe('règle des biens', () => {
  const mandate = (alias: string, active: boolean) =>
    `EXISTS (SELECT 1 FROM public."property_mandates" m WHERE m."property_id" = ${alias}."id" AND m."tenant_id" = ${AGENCY}` +
    `${active ? ' AND m."is_active" = true' : ''})`;
  const listed = (alias: string) =>
    `((${alias}."ownership_type" = 'TENANT' AND ${alias}."tenant_id" = ${AGENCY})` +
    ` OR (${alias}."ownership_type" = 'CLIENT' AND (${alias}."tenant_id" = ${AGENCY} OR ${alias}."tenant_id" IS NULL) AND ${mandate(alias, true)})` +
    ` OR (${alias}."ownership_type" = 'CLIENT' AND ${alias}."tenant_id" = ${AGENCY} AND NOT ${mandate(alias, false)}))`;
  const label = (alias: string) =>
    `(${alias}."tenant_id" = ${AGENCY} OR (${alias}."tenant_id" IS NULL AND ${alias}."ownership_type" = 'CLIENT' AND ${mandate(alias, true)}))`;

  it('s’applique à toute vue bâtie sur un bien, sans que le module la demande', () => {
    expect(generateViewSql({ ...base, model: 'Property', tenantPath: 'tenantId' })).toContain(
      `\nWHERE ${listed('t')};`
    );
  });

  it('s’applique à un bien lu par une relation ; seul son libellé survit à la liste', () => {
    const on = 'LEFT JOIN public."properties" j1 ON j1."id" = t."property_id" AND ';
    expect(withField('property.address')).toContain(on + listed('j1'));
    for (const field of ['internalReference', 'title'])
      expect(withField(`property.${field}`)).toContain(on + label('j1'));
    // Les deux dans une même vue : deux jointures, aucune ne prête sa règle à l'autre.
    const both = generateViewSql({
      ...base,
      columns: [
        { name: 'reference', field: 'property.internalReference', type: 'string', label: 'Référence' },
        { name: 'address', field: 'property.address', type: 'string', label: 'Adresse' }
      ]
    });
    expect(both).toContain(`j1."internal_reference"::text AS "reference"`);
    expect(both).toContain(`j2."address"::text AS "address"`);
    expect(both).toContain(`j2."id" = t."property_id" AND ${listed('j2')}`);
    // Un bien traversé pour aller plus loin suit la règle stricte.
    expect(withField('property.containerParent.title')).toContain(on + listed('j1'));
  });

  it('n’élargit pas un modèle rattaché à l’agence par son bien', () => {
    const sql = generateViewSql({ ...base, model: 'PropertyQualityScore', tenantPath: 'property.tenantId' });
    expect(sql).toContain(`AND ${listed('j1')}`);
    expect(sql).toContain(`\nWHERE j1."tenant_id" = ${AGENCY};`);
  });
});

describe('lignes enfants', () => {
  const computed = (model: string, tenantPath: string, compute: DataExpression) =>
    generateViewSql({
      ...base,
      model,
      tenantPath,
      columns: [{ name: 'total', type: 'number', label: 'Total', compute }]
    });

  it('rend une somme corrélée, filtrée sur l’agence, à zéro sans enfant', () => {
    expect(
      computed('SaleCommission', 'tenantId', {
        op: 'sumOf',
        relation: 'payments',
        field: 'amount',
        where: [{ field: 'status', op: 'eq', value: 'POSTED' }]
      })
    ).toContain(
      `coalesce((SELECT sum(c1."amount") FROM public."sale_commission_payments" c1` +
        ` WHERE c1."commission_id" = t."id" AND c1."tenant_id" = ${AGENCY} AND c1."status" = 'POSTED'), 0) AS "total"`
    );
  });

  it('remonte à l’agence quand l’enfant n’en porte pas, et passe par une relation vers-un', () => {
    expect(computed('ChargeCall', 'syndicate.tenantId', { op: 'countOf', relation: 'allocations' })).toMatch(
      /\(SELECT count\(1\)::int FROM public\."charge_payment_allocations" c1 LEFT JOIN \(?public\."charge_calls" c1_j1 .+ WHERE c1\."charge_call_id" = t\."id" AND c1_j\d\."tenant_id" = nullif/
    );
    const treasury = computed('TreasuryAccount', 'tenantId', {
      op: 'subtract',
      args: ['debit', 'credit'].map(field => ({ op: 'sumOf', relation: 'chartOfAccount.journalLines', field }))
    } as DataExpression);
    expect(treasury).toContain('LEFT JOIN public."chart_of_accounts" j1 ON');
    expect(treasury).toMatch(
      /sum\(c1\."debit"\).+c1\."account_id" = j1\."id".+ - .+sum\(c2\."credit"\).+c2\."account_id" = j1\."id"/
    );
  });

  it('rend la dernière ligne de l’agence, toujours la même à égalité', () => {
    const compute = {
      op: 'latestOf',
      relation: 'counts',
      field: 'countedValue',
      orderBy: ['countedAt', 'createdAt'],
      where: [{ field: 'countedAt', op: 'beforeNow' }]
    } as const;
    expect(computed('StockLocation', 'tenantId', compute)).toContain(
      `  (SELECT c1."counted_value" FROM public."stock_counts" c1 WHERE c1."location_id" = t."id"` +
        ` AND c1."tenant_id" = ${AGENCY} AND c1."counted_at" < (now() AT TIME ZONE 'UTC')` +
        ` ORDER BY c1."counted_at" DESC, c1."created_at" DESC, c1."id" DESC LIMIT 1) AS "total"`
    );
    expect(() => computed('StockLocation', 'tenantId', { ...compute, orderBy: [] as never })).toThrow('sans ordre');
  });

  it('donne à la valeur actuelle la devise de la même ligne', () => {
    const sql = generateViewSql(findEntity('property_current_values')!);
    const lineOf = (name: string) => sql.split('\n').find(line => line.includes(` AS "${name}"`)) ?? '';
    const from = /FROM public\."asset_valuations" c\d (WHERE .+ LIMIT 1)\)/;
    const [currency, value] = ['currency', 'current_value'].map(name =>
      from.exec(lineOf(name))?.[1].replace(/c\d/g, 'c')
    );
    expect(currency).toBeTruthy();
    expect(currency).toBe(value);
    expect(lineOf('currency')).toMatch(/, t\."currency"\), 'FCFA'\), 'XOF'\), 12\) AS "currency"/);
  });

  it('ne tient jamais une jointure vide pour une absence', () => {
    const view = (where: DataNotExists['where']) =>
      generateViewSql({
        ...base,
        model: 'StockBalance',
        tenantPath: 'tenantId',
        rowRestriction: {
          permission: 'STOCK_COUNT_VALIDATE',
          orWhen: [{ op: 'notExists', relation: 'location.counts', where }]
        }
      });
    expect(view([{ field: 'status', op: 'eq', value: 'DRAFT' }])).toContain(
      ` OR (${AGENCY} IS NOT NULL AND j1."id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."stock_counts" c1` +
        ` WHERE c1."location_id" = j1."id" AND c1."tenant_id" = ${AGENCY} AND c1."status" = 'DRAFT')));`
    );
    expect(() => view([{ field: 'location.label', op: 'eq', value: 'x' }])).toThrow('champs de l');
  });
});

describe('textes et statuts calculés', () => {
  const view = (column: object, extra: Partial<DataEntity> = {}) =>
    generateViewSql({ ...base, columns: [{ name: 'v', label: 'V', ...column } as DataColumn], ...extra });
  const payments = { model: 'SupplierPayment', tenantPath: 'tenantId' };
  const values = [
    { code: 'CASH', label: 'Espèces' },
    { code: "L'AUTRE", label: 'Autre' }
  ];

  it('rend le début d’un texte et une énumération, nulle hors liste sur demande', () => {
    const compute = { op: 'before', field: 'method', separator: '@' };
    const before = `nullif(split_part(t."method", '@', 1), '')`;
    expect(view({ type: 'string', compute }, payments)).toContain(`  ${before}::text AS "v"`);
    expect(view({ type: 'enum', values, compute }, payments)).toContain(`  ${before}::text AS "v"`);
    expect(view({ type: 'enum', values, compute, unlisted: 'NULL' }, payments)).toContain(
      `CASE WHEN ${before}::text IN ('CASH', 'L''AUTRE') THEN ${before}::text END AS "v"`
    );
    expect(view({ type: 'enum', values, field: 'method' }, payments)).toContain('  t."method"::text AS "v"');
    expect(view({ type: 'string', compute: { ...compute, separator: "'" } }, payments)).toContain(`"method", '''', 1)`);
    for (const separator of ['', '@@', '\\'])
      expect(() => view({ type: 'string', compute: { ...compute, separator } }, payments)).toThrow();
  });

  it('reprend le nom de la fiche CRM, filtrée sur l’agence', () => {
    const sql = view({ type: 'string', compute: { op: 'clientName', client: 'primaryRenter' } });
    expect(sql).toContain(
      `LEFT JOIN public."crm_contacts" j3 ON j3."id" = (j1."details" ->> 'crmContactId') AND j3."tenant_id" = ${AGENCY}`
    );
    expect(sql).toContain(
      `coalesce(nullif(btrim(j2."full_name"), ''), CASE WHEN j3."contact_type" = 'COMPANY'` +
        ` THEN nullif(btrim(j3."legal_name"), '') ELSE nullif(concat_ws(' ', nullif(btrim(j3."first_name"), ''),` +
        ` nullif(btrim(j3."last_name"), '')), '') END)::text AS "v"`
    );
    // Deux noms du même client : une seule jointure.
    const compute = { op: 'clientName', client: 'primaryRenter' } as const;
    const twice = view({}, { columns: ['x', 'y'].map(name => ({ name, type: 'string', label: name, compute })) });
    expect(twice.match(/"crm_contacts"/g)).toHaveLength(1);
    expect(() => view({ type: 'string', compute: { op: 'clientName', client: 'property' } })).toThrow('client');
  });

  it('rend un statut calculé, nul si aucune règle n’est vraie', () => {
    const compute = {
      op: 'firstMatch',
      rules: [
        { when: [{ op: 'gte', left: { field: 'amount_paid' }, right: { field: 'amount_rent' } }], then: 'CASH' },
        {
          when: [
            { field: 'due_date', op: 'beforeToday' },
            { field: 'status', op: 'ne', value: 'DRAFT' }
          ],
          then: "L'AUTRE"
        }
      ]
    };
    const installments = { model: 'RentalInstallment', tenantPath: 'tenant_id' };
    expect(view({ type: 'enum', values, compute }, installments)).toContain(
      `(CASE WHEN t."amount_paid" >= t."amount_rent" THEN 'CASH' WHEN t."due_date"::date < (now() AT TIME ZONE 'UTC')::date` +
        ` AND t."status" <> 'DRAFT' THEN 'L''AUTRE' END)::text AS "v"`
    );
    // « Expiré dès le jour même » : une date sans heure vaut minuit, déjà passé.
    const passed = { op: 'firstMatch', rules: [{ when: [{ field: 'due_date', op: 'beforeNow' }], then: 'CASH' }] };
    expect(view({ type: 'enum', values, compute: passed }, installments)).toContain(
      `(CASE WHEN t."due_date" < (now() AT TIME ZONE 'UTC') THEN 'CASH' END)::text AS "v"`
    );
    for (const rules of [[], [{ when: [], then: 'CASH' }]])
      expect(() => view({ type: 'enum', values, compute: { op: 'firstMatch', rules } }, installments)).toThrow();
  });
});

it('filtre à travers une relation : la table jointe reste celle de l’agence', () => {
  const sql = generateViewSql({
    ...base,
    model: 'SyndicateLot',
    tenantPath: 'syndicate.tenantId',
    where: [{ field: 'syndicate.status', op: 'ne', value: 'IN_LIQUIDATION' }]
  });
  expect(sql).toMatch(/LEFT JOIN public\."syndicates" j1 ON [^\n]+ AND j1\."tenant_id" = nullif/);
  expect(sql).toContain(`\n  AND j1."status" <> 'IN_LIQUIDATION';`);
});

it('échappe les noms et les valeurs, et refuse ce qui ne s’échappe pas sûrement', () => {
  expect(ident('a"b')).toBe('"a""b"');
  expect(literal("l'agence'; DROP TABLE x --")).toBe("'l''agence''; DROP TABLE x --'");
  expect(literal(-1)).toBe('(-1)');
  expect(() => literal('a\\')).toThrow();
  expect(() => literal(Number.NaN)).toThrow();
  expect(() => ident('')).toThrow();
});

it.each([
  ['un chemin d’agence détourné', { tenantPath: 'property.tenantId' }],
  ['un montant sans devise', { columns: [{ name: 'rent', field: 'rent_amount', type: 'currency', label: 'Loyer' }] }],
  ['une jointure hors agence', { columns: [{ name: 'x', field: 'inconnue.id', type: 'string', label: 'X' }] }]
])('refuse de produire le SQL avec %s', (_case, extra) => {
  expect(() => generateViewSql({ ...base, ...extra } as DataEntity)).toThrow();
});
