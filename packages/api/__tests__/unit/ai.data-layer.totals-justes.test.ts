/**
 * Les faux totaux relevés à la vérification de l'assistant : une requête qui les demandait est refusée (ou perd sa
 * ligne « Total »), et la requête juste passe. Registre réel : ces défauts venaient de son classement.
 */
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import type { DataAccess } from '../../src/lib/ai/data-layer/registry';
import { BadRequestError } from '../../src/middleware/error-middleware';

const access: DataAccess = {
  permissions: new Set(dataRegistry.entities.flatMap(entity => [...entity.permissions, 'PATRIMOINE_PERSONAL_VIEW'])),
  features: null,
  ownAssetsOnly: false
};
const compile = (source: string) => compileDataQuery(source, { access, registry: dataRegistry });

function refusal(source: string): string {
  try {
    compile(source);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestError);
    return (error as Error).message;
  }
  throw new Error(`Aurait dû être refusée : ${source}`);
}

const totalled = (source: string): string[] => (compile(source).summaryColumns ?? []).map(column => column.key);

describe('colonnes qui ne s’additionnent qu’à l’intérieur d’un groupe', () => {
  it.each([
    ['owner_statement_items', 'amount', 'nature', "nature = 'RENT_COLLECTED'"],
    ['rental_leases', 'rent_amount', 'billing_frequency', "billing_frequency = 'MONTHLY'"],
    ['third_party_accounts', 'balance', 'kind', "kind = 'TENANT'"],
    ['rental_deposit_movements', 'amount', 'movement_type', "movement_type = 'COLLECT'"],
    ['syndic_fund_movements', 'amount', 'direction', "direction = 'CREDIT'"],
    ['syndic_votes', 'general_shares', 'resolution_id', "resolution_id = 'r'"],
    ['syndic_attendances', 'general_shares', 'meeting_id', "meeting_id = 'm'"]
  ])('%s.%s : refus, puis accepté filtré ou groupé par %s', (view, column, group, filter) => {
    expect(refusal(`SELECT SUM(${column}) AS total FROM ${view}`)).toContain(`« ${group} »`);
    expect(() => compile(`SELECT AVG(${column}) AS total FROM ${view}`)).toThrow(BadRequestError);
    expect(() => compile(`SELECT SUM(${column}) AS total FROM ${view} WHERE ${filter}`)).not.toThrow();
    expect(() => compile(`SELECT ${group}, SUM(${column}) AS total FROM ${view} GROUP BY ${group}`)).not.toThrow();
    // La ligne « Total » d'une liste ne les additionne pas davantage.
    expect(totalled(`SELECT ${group}, ${column} FROM ${view}`)).not.toContain(column);
  });

  it('cite le montant déjà comparable, et le laisse s’additionner', () => {
    expect(refusal('SELECT SUM(rent_amount) FROM rental_leases')).toContain('monthly_rent_amount');
    expect(refusal('SELECT SUM(amount) FROM owner_statement_items')).toContain('signed_amount');
    for (const [view, column] of [
      ['rental_leases', 'monthly_rent_amount'],
      ['owner_statement_items', 'signed_amount'],
      ['rental_deposit_movements', 'signed_amount'],
      ['syndic_fund_movements', 'signed_amount'],
      ['stock_movement_values', 'signed_value']
    ])
      expect(() => compile(`SELECT SUM(${column}) AS total FROM ${view}`)).not.toThrow();
  });

  it('ne perd aucune décimale dans l’équivalent mensuel', () => {
    const { sql, values } = compile('SELECT SUM(monthly_rent_amount) AS total FROM rental_leases').sql;
    expect(`${sql} ${values}`).not.toContain('round');
  });

  it('suit la règle à travers une sous-requête', () => {
    expect(refusal('SELECT SUM(a) FROM (SELECT amount AS a FROM syndic_fund_movements) AS s')).toContain('direction');
    expect(() =>
      compile("SELECT SUM(a) FROM (SELECT amount AS a FROM syndic_fund_movements WHERE direction = 'DEBIT') AS s")
    ).not.toThrow();
  });
});

describe('barèmes et propositions concurrentes : moyenne permise, somme refusée', () => {
  it.each([
    ['rental_leases', 'penalty_fixed_amount'],
    ['rental_penalty_rules', 'cap_amount'],
    ['rental_management_terms', 'fee_fixed_amount'],
    ['sale_offers', 'amount'],
    ['deals', 'budget_max']
  ])('%s.%s', (view, column) => {
    expect(() => compile(`SELECT SUM(${column}) FROM ${view}`)).toThrow(BadRequestError);
    expect(() => compile(`SELECT AVG(${column}) FROM ${view}`)).not.toThrow();
  });
});

describe('ligne « Total » automatique', () => {
  it('n’apparaît que si les statuts qui ne comptent pas sont écartés', () => {
    expect(totalled('SELECT id, amount FROM rental_payments')).toEqual([]);
    expect(totalled("SELECT id, amount FROM rental_payments WHERE status = 'SUCCESS'")).toEqual(['amount']);
    expect(totalled("SELECT id, amount FROM rental_payments WHERE status IN ('SUCCESS', 'PENDING')")).toEqual([]);
    expect(totalled('SELECT a FROM (SELECT amount AS a FROM rental_payments) AS s')).toEqual([]);
  });

  it('n’apparaît pas quand la requête porte un LIMIT ou un OFFSET', () => {
    const list = "SELECT id, amount FROM rental_payments WHERE status = 'SUCCESS'";
    expect(totalled(`${list} LIMIT 1`)).toEqual([]);
    expect(totalled(`${list} LIMIT 10 OFFSET 1`)).toEqual([]);
    expect(totalled(`SELECT amount FROM (${list} ORDER BY amount LIMIT 3) AS s`)).toEqual([]);
  });
});

describe('quantité × prix', () => {
  it.each([
    "SELECT SUM(quantity) * AVG(unit_price) AS total FROM purchase_order_lines WHERE label = 'x'",
    "SELECT AVG(unit_price) * SUM(quantity) AS total FROM purchase_order_lines WHERE label = 'x'",
    "SELECT q * p AS total FROM (SELECT SUM(quantity) AS q, AVG(unit_price) AS p FROM purchase_order_lines WHERE label = 'x') AS s",
    "SELECT SUM(q) * AVG(p) AS total FROM (SELECT quantity AS q, unit_price AS p FROM purchase_order_lines WHERE label = 'x') AS s"
  ])('refuse %s', source => {
    expect(refusal(source)).toMatch(/SUM\((quantity|q) \* unit_price\)/);
  });

  it('accepte le produit ligne par ligne, tous articles confondus', () => {
    expect(() => compile('SELECT SUM(quantity * unit_price) AS total FROM purchase_order_lines')).not.toThrow();
  });
});

describe('valeur du portefeuille', () => {
  it('écarte comme l’écran un bien vendu, archivé ou dont l’actif est cédé', () => {
    const { sql, values } = compile(
      "SELECT SUM(current_value) AS total FROM property_current_values WHERE in_portfolio = 'YES'"
    ).sql;
    expect(sql).toContain('in_portfolio');
    expect(values).toContain('YES');
    expect(totalled('SELECT id, current_value FROM property_current_values')).toEqual([]);
  });
});

describe('avertissement sur un total qui compte tous les statuts', () => {
  const warned = (source: string) => compile(source).notices.filter(notice => notice.includes('ce total compte'));

  it.each([
    'SELECT SUM(amount) FROM rental_payments',
    'SELECT AVG(amount) FROM rental_payments',
    'SELECT SUM(amount), AVG(amount) FROM rental_payments',
    'SELECT SUM(a) FROM (SELECT amount AS a FROM rental_payments) AS s'
  ])('avertit une fois : %s', source => {
    expect(warned(source)).toHaveLength(1);
  });

  it.each([
    "SELECT SUM(amount) FROM rental_payments WHERE status = 'SUCCESS'",
    "SELECT SUM(amount) FROM rental_payments WHERE status <> 'CANCELED'",
    'SELECT status, SUM(amount) FROM rental_payments GROUP BY status',
    "SELECT SUM(a) FROM (SELECT amount AS a, status FROM rental_payments) AS s WHERE status = 'SUCCESS'",
    "SELECT SUM(a) FROM (SELECT amount AS a FROM rental_payments WHERE status = 'SUCCESS') AS s",
    'SELECT COUNT(*) FROM rental_payments',
    'SELECT id, amount FROM rental_payments'
  ])('n’avertit pas : %s', source => {
    expect(warned(source)).toEqual([]);
  });

  it('avertit aussi quand aucune colonne ne permet d’écarter les pièces', () => {
    expect(warned('SELECT SUM(amount) FROM cash_vouchers')).toHaveLength(1);
  });
});

describe('retouches de la contre-vérification', () => {
  it.each([
    'SELECT SUM(amount) FROM property_expenses',
    'SELECT SUM(balance) FROM owner_accounts WHERE balance < 0',
    'SELECT SUM(debit), SUM(credit) FROM owner_account_movements'
  ])('accepte du premier coup : %s', source => {
    expect(() => compile(source)).not.toThrow();
  });

  it('quantité × coût lève l’article, jamais le sens ni le type de mouvement', () => {
    const join = 'FROM stock_movements m JOIN stock_movement_values v ON v.id = m.id';
    expect(refusal(`SELECT SUM(m.quantity * v.total_value) ${join}`)).toContain('movement_type');
    expect(refusal('SELECT SUM(quantity * total_value) FROM stock_movement_values')).toContain('movement_type');
  });
});
