/**
 * Compilateur de requêtes de la couche de données : forme du SQL produit,
 * gardes de devise et de total, refus et messages. Le registre est propre à ce
 * fichier : une vue ajoutée ou renommée dans l'application n'y change rien.
 */
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import { QUERY_MAX_CHARS, QUERY_MAX_COLUMNS, QUERY_MAX_ROWS } from '../../src/lib/ai/data-layer/query/types';
import { buildRegistry, type DataAccess } from '../../src/lib/ai/data-layer/registry';
import type { DataColumn, DataEntity } from '../../src/lib/ai/data-layer/types';
import { BadRequestError } from '../../src/middleware/error-middleware';

const id: DataColumn = { name: 'id', label: 'Identifiant', type: 'string', field: 'id' };
const text = (name: string, label = name): DataColumn => ({ name, label, type: 'string', field: name });
const amount = (name: string, label = name): DataColumn => ({ name, label, type: 'currency', field: name });
const base = { model: 'X', description: '', tenantPath: 'tenantId', feature: 'RENTAL' as DataEntity['feature'] };

const leases: DataEntity = {
  ...base,
  name: 'leases',
  label: 'Baux',
  permissions: ['LEASES'],
  currency: { field: 'currency' },
  recordPath: '/leases/{id}',
  columns: [
    id,
    text('number', 'Numéro'),
    text('home_id'),
    text('zone', 'Zone'),
    amount('rent', 'Loyer'),
    amount('charges', 'Charges'),
    { name: 'surface', label: 'Surface', type: 'number', field: 'surface' },
    { name: 'starts_on', label: 'Début', type: 'date', field: 'startsOn' },
    { name: 'created_at', label: 'Créé le', type: 'datetime', field: 'createdAt' },
    { name: 'is_signed', label: 'Signé', type: 'boolean', field: 'isSigned' },
    {
      name: 'status',
      label: 'Statut',
      type: 'enum',
      field: 'status',
      values: [
        { code: 'ACTIVE', label: 'Actif' },
        { code: 'ENDED', label: 'Terminé' }
      ]
    }
  ],
  relations: [{ name: 'home', view: 'homes', localColumn: 'home_id', remoteColumn: 'id', cardinality: 'many-to-one' }]
};
const payments: DataEntity = {
  ...base,
  name: 'payments',
  label: 'Paiements',
  permissions: ['PAYMENTS'],
  currency: { field: 'currency' },
  recordPath: '/payments/{id}',
  columns: [id, text('lease_id'), text('method'), amount('amount', 'Montant')],
  relations: [
    { name: 'lease', view: 'leases', localColumn: 'lease_id', remoteColumn: 'id', cardinality: 'many-to-one' }
  ]
};
const homes: DataEntity = {
  ...base,
  name: 'homes',
  label: 'Biens',
  permissions: ['HOMES'],
  columns: [id, text('title', 'Titre'), { name: 'rooms', label: 'Pièces', type: 'number', field: 'rooms' }]
};
const fees: DataEntity = {
  ...base,
  name: 'fees',
  label: 'Frais',
  permissions: ['LEASES'],
  currency: { fixed: 'XOF', reason: 'essai' },
  columns: [id, text('lease_id'), amount('fee', 'Frais')],
  relations: [
    { name: 'lease', view: 'leases', localColumn: 'lease_id', remoteColumn: 'id', cardinality: 'many-to-one' }
  ]
};
const registry = buildRegistry(
  [{ key: 'rental', entities: [leases, payments, homes, fees], exclusions: {}, pending: [] }],
  {}
);
const access = (...permissions: string[]): DataAccess => ({
  permissions: new Set(permissions),
  features: null,
  ownAssetsOnly: false
});
const ALL = access('LEASES', 'PAYMENTS', 'HOMES');

const compile = (source: string, who = ALL) => compileDataQuery(source, { access: who, registry });

function refusal(source: string, who = ALL): string {
  try {
    compile(source, who);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestError);
    return (error as Error).message;
  }
  throw new Error(`Requête acceptée à tort : ${source}`);
}

const keys = (source: string) => compile(source).columns.map(column => column.key);
const ADDED = /devise a été ajoutée/;
const SPLIT = /séparés par devise/;

describe('SQL produit', () => {
  it('reconstruit la requête, lie chaque valeur et borne le résultat', () => {
    const { sql, countSql, rowLimit, views } = compile(
      "select L.number AS numero from leases l where l.number = 'x''; DROP' and l.surface > 12.5 order by numero desc limit 20 offset 40".replace(
        'L.number',
        'l.number'
      )
    );
    const size = (alias: string) =>
      `coalesce(pg_catalog.octet_length("${alias}"."numero"), 0) + coalesce(pg_catalog.octet_length("${alias}"."__link0_id"), 0)`;
    expect(sql.text).toBe(
      'SELECT "t"."numero","t"."__link0_id", ("t"."__total" > 2000000) AS "__cut" FROM (' +
        `SELECT "s"."numero","s"."__link0_id", (${size('s')}) AS "__size", ` +
        `pg_catalog.sum(${size('s')}) OVER "w" AS "__total" FROM (` +
        'SELECT pg_catalog.left("r"."numero", 201) AS "numero",pg_catalog.left("r"."__link0_id", 201) AS "__link0_id" FROM (' +
        'SELECT "l"."number" AS "numero","l"."id" AS "__link0_id" FROM assistant_read."leases" AS "l" ' +
        'WHERE (("l"."number" = $1::text) AND ("l"."surface" > $2::numeric)) ' +
        'ORDER BY "numero" DESC LIMIT $3::integer OFFSET $4::integer' +
        ') AS "r") AS "s" WINDOW "w" AS (ROWS UNBOUNDED PRECEDING)) AS "t" ' +
        'WHERE "t"."__total" - "t"."__size" <= 2000000'
    );
    expect(sql.values.map(String)).toEqual(["x'; DROP", '12.5', '21', '40']);
    expect(countSql.text).toMatch(/^SELECT pg_catalog\.count\(\*\) AS "total" FROM \(SELECT /);
    expect(countSql.text).not.toMatch(/LIMIT|OFFSET|ORDER BY/);
    expect(rowLimit).toBe(20);
    expect(views.map(view => view.name)).toEqual(['leases']);
  });

  it('plafonne LIMIT et le dit ; sans LIMIT, prend le plafond', () => {
    expect(compile('SELECT number FROM leases').rowLimit).toBe(QUERY_MAX_ROWS);
    const { rowLimit, notices } = compile('SELECT number FROM leases LIMIT 5000');
    expect(rowLimit).toBe(QUERY_MAX_ROWS);
    expect(notices.join()).toMatch(/limité à 1000/);
  });

  it('cherche un texte sans tenir compte des accents ni de la casse', () => {
    const { sql } = compile("SELECT number FROM leases WHERE zone ILIKE '%Bouaké%'");
    expect(sql.text.match(/pg_catalog\.lower\(pg_catalog\.translate\(/g)).toHaveLength(2);
    expect(sql.values[0]).toBe('%Bouaké%');
  });

  it('calcule les périodes et les dates sans dépendre du fuseau de la session', () => {
    const { sql } = compile(
      "SELECT date_trunc('month', created_at) AS mois, extract(year FROM starts_on) AS annee FROM leases WHERE starts_on >= CURRENT_DATE - INTERVAL '3 months'"
    );
    expect(sql.text).toContain('pg_catalog.date_trunc(\'month\', ("leases"."created_at")::timestamp)::date');
    expect(sql.text).toContain('pg_catalog.date_part(\'year\', ("leases"."starts_on")::timestamp)::integer');
    expect(sql.text).toContain(
      "((pg_catalog.now() AT TIME ZONE 'UTC')::date - pg_catalog.make_interval(months => $1::integer))::date"
    );
  });

  it('protège la division et regroupe par position une expression qui lie une valeur', () => {
    expect(compile('SELECT surface / surface AS r FROM leases').sql.text).toContain(
      'nullif(("leases"."surface")::numeric, 0)'
    );
    expect(
      compile("SELECT coalesce(zone, '?') AS z, count(*) FROM leases GROUP BY coalesce(zone, '?')").sql.text
    ).toContain('GROUP BY 1');
  });

  it('regroupe chaque colonne qui répète une expression liée', () => {
    const { sql } = compile(
      "SELECT coalesce(zone, '?') AS a, coalesce(zone, '?') AS b, count(*) FROM leases GROUP BY a, b"
    );
    expect(sql.text).toContain('GROUP BY 1,2 LIMIT');
  });

  it('compare deux colonnes de nombres, mais pas un nombre et un montant', () => {
    const query = (column: string) =>
      `SELECT l.number FROM leases l JOIN homes h ON h.id = l.home_id WHERE h.rooms = l.${column}`;
    expect(() => compile(query('surface'))).not.toThrow();
    expect(refusal(query('rent'))).toMatch(/nombre et montant/);
  });

  it('réécrit EXISTS en IN et écarte les valeurs nulles', () => {
    const { sql, views } = compile(
      "SELECT l.number FROM leases l WHERE NOT EXISTS (SELECT 1 FROM payments p WHERE p.lease_id = l.id AND p.method = 'CASH')"
    );
    expect(sql.text).toContain('(NOT ("l"."id" IS NOT NULL AND ("l"."id" IN (SELECT "r"."lease_id" FROM (');
    expect(sql.text).toContain('WHERE "r"."lease_id" IS NOT NULL');
    expect(views.map(view => view.name)).toEqual(['leases', 'payments']);
  });

  it.each([
    'SELECT count(*), count(DISTINCT zone), min(rent), max(starts_on) FROM leases',
    "SELECT zone, count(*) FILTER (WHERE status = 'ACTIVE') AS n FROM leases GROUP BY zone HAVING count(*) > 2 ORDER BY 2 DESC NULLS LAST",
    'SELECT DISTINCT zone FROM leases ORDER BY zone',
    "SELECT number FROM leases WHERE status IN ('ACTIVE', 'ENDED') AND zone IS NOT NULL OR NOT is_signed",
    "SELECT number FROM leases WHERE starts_on BETWEEN '2024-01-01' AND DATE '2024-12-31'",
    'SELECT number FROM leases WHERE home_id NOT IN (SELECT id FROM homes WHERE rooms = 3)',
    'SELECT x.zone, x.n FROM (SELECT zone, count(*) AS n FROM leases GROUP BY zone) x WHERE x.n > 1',
    'SELECT a.number FROM leases a JOIN homes h ON h.rooms = a.surface AND h.id = a.home_id',
    'SELECT h.title FROM homes h LEFT JOIN leases l ON h.id = l.home_id WHERE l.id IS NULL'
  ])('accepte %s', source => expect(() => compile(source)).not.toThrow());
});

describe('colonnes et liens', () => {
  it('décrit les colonnes et cache celles des liens', () => {
    const { columns, links } = compile(
      'SELECT l.status, l.number, p.amount AS verse FROM payments p JOIN leases l ON l.id = p.lease_id'
    );
    expect(columns.map(({ key, label, type }) => [key, label, type])).toEqual([
      ['status', 'Statut', 'enum'],
      ['number', 'Numéro', 'string'],
      ['verse', 'Verse', 'currency'],
      ['currency', 'Devise', 'string']
    ]);
    expect(columns[0].values?.map(value => value.code)).toEqual(['ACTIVE', 'ENDED']);
    expect(columns[2].currencyKey).toBe('currency');
    expect(links).toEqual([
      { columnKey: 'verse', recordPath: '/payments/{id}', params: { id: '__link0_id' } },
      { columnKey: 'number', recordPath: '/leases/{id}', params: { id: '__link1_id' } }
    ]);
  });

  it.each([
    'SELECT DISTINCT number FROM leases',
    'SELECT number, count(*) FROM leases GROUP BY number',
    'SELECT x.number FROM (SELECT number FROM leases) x'
  ])('ne pose aucun lien quand une ligne n’est plus une fiche : %s', source => {
    const { links, sql } = compile(source);
    expect(links).toEqual([]);
    expect(sql.text).not.toContain('__link');
  });
});

describe('garde de devise', () => {
  it('sépare un total par devise et le signale', () => {
    const { sql, columns, notices } = compile('SELECT sum(rent) AS total FROM leases');
    expect(sql.text).toContain('GROUP BY "leases"."currency"');
    expect(columns.map(column => column.key)).toEqual(['total', 'currency']);
    expect(notices.join()).toMatch(SPLIT);
  });

  it.each(["currency = 'XOF'", "currency IN ('XOF')", "zone = 'a' AND 'XOF' = currency"])(
    'garde un seul total quand la devise est fixée : %s',
    condition => {
      const { sql, columns, notices } = compile(`SELECT sum(rent) AS total FROM leases WHERE ${condition}`);
      expect(sql.text).not.toContain('GROUP BY');
      expect(columns).toEqual([expect.objectContaining({ key: 'total', currencyCode: 'XOF' })]);
      expect(notices).toEqual([]);
    }
  );

  it.each([
    "currency = 'XOF' OR zone = 'a'",
    "NOT (currency = 'XOF')",
    "currency <> 'XOF'",
    "currency IN ('XOF', 'EUR')",
    "currency LIKE 'XOF'"
  ])('ne croit pas un filtre qui laisse passer plusieurs devises : %s', condition => {
    expect(compile(`SELECT sum(rent) FROM leases WHERE ${condition}`).sql.text).toContain(
      'GROUP BY "leases"."currency"'
    );
  });

  it.each([
    'SELECT zone FROM leases GROUP BY zone HAVING sum(rent) > 5',
    'SELECT zone FROM leases GROUP BY zone ORDER BY max(rent)',
    'SELECT sum(rent) / sum(charges) AS part FROM leases',
    'SELECT number FROM leases WHERE id IN (SELECT lease_id FROM payments GROUP BY lease_id HAVING sum(amount) > 5)'
  ])('groupe aussi un montant qui n’est pas affiché : %s', source => {
    expect(compile(source).sql.text).toMatch(/GROUP BY [^)]*"currency"/);
  });

  it('ajoute la devise à une liste, sans doubler celle qui y est déjà', () => {
    expect(keys('SELECT rent, charges FROM leases')).toEqual(['rent', 'charges', 'currency']);
    expect(compile('SELECT rent FROM leases').notices.join()).toMatch(ADDED);
    expect(keys('SELECT currency AS devise, rent FROM leases')).toEqual(['devise', 'rent']);
    expect(keys('SELECT l.rent, p.amount FROM payments p JOIN leases l ON l.id = p.lease_id')).toEqual([
      'rent',
      'amount',
      'currency',
      'currency_2'
    ]);
  });

  it('refuse de combiner deux vues tant que leurs devises ne sont pas égales', () => {
    const query = (on: string) =>
      `SELECT l.rent - p.amount AS ecart FROM payments p JOIN leases l ON l.id = p.lease_id${on}`;
    expect(refusal(query(''))).toContain('a.currency = b.currency');
    expect(() => compile(query(' AND l.currency = p.currency'))).not.toThrow();
    expect(
      refusal('SELECT l.number FROM payments p JOIN leases l ON l.id = p.lease_id WHERE l.rent > p.amount')
    ).toContain('devises');
    // La vue `fees` est toujours en XOF : il suffit de fixer l'autre.
    const withFees = 'SELECT l.rent + f.fee AS total FROM fees f JOIN leases l ON l.id = f.lease_id';
    expect(refusal(withFees)).toContain('devises');
    expect(() => compile(`${withFees} WHERE l.currency = 'XOF'`)).not.toThrow();
  });

  it('suit la devise à travers une sous-requête', () => {
    const { sql } = compile(
      'SELECT avg(x.t) AS m FROM (SELECT lease_id, sum(amount) AS t FROM payments GROUP BY lease_id) x'
    );
    expect(sql.text).toContain('GROUP BY "payments"."lease_id","payments"."currency") AS "x" GROUP BY "x"."currency"');
  });

  it('refuse de cacher une autre valeur sous le nom de la devise', () => {
    expect(refusal('SELECT zone AS currency, rent FROM leases')).toContain('réservé');
    expect(refusal("SELECT number FROM leases WHERE currency = 'FCFA'")).toContain('XOF');
  });
});

describe('garde des totaux gonflés', () => {
  const JOINED = 'FROM leases l JOIN payments p ON p.lease_id = l.id';

  it.each([
    `SELECT sum(l.rent) ${JOINED}`,
    `SELECT avg(l.rent) ${JOINED}`,
    `SELECT sum(l.surface) ${JOINED}`,
    `SELECT sum(l.rent * h.rooms) ${JOINED} JOIN homes h ON h.id = l.home_id`,
    `SELECT sum(coalesce(l.rent, 0)) ${JOINED}`,
    'SELECT sum(l.rent) FROM leases l LEFT JOIN payments p ON p.lease_id = l.id',
    'SELECT sum(p.amount) FROM leases l JOIN payments p ON p.lease_id = l.id JOIN fees f ON f.lease_id = l.id',
    'SELECT sum(l.rent) FROM leases l JOIN (SELECT lease_id, method, sum(amount) AS t FROM payments GROUP BY lease_id, method) x ON x.lease_id = l.id',
    'SELECT sum(l.rent) FROM leases l JOIN (SELECT lease_id, sum(amount) AS t FROM payments GROUP BY lease_id) x ON x.lease_id = l.id',
    `SELECT sum(x.rent) FROM (SELECT l.rent, p.method ${JOINED}) x`,
    `SELECT sum(x.rent) FROM (SELECT DISTINCT l.rent, p.method ${JOINED}) x`,
    `SELECT sum(x.r) FROM (SELECT p.method, max(l.rent) AS r ${JOINED} GROUP BY p.method) x`
  ])('refuse %s', source => expect(refusal(source)).toContain('compterait plusieurs fois'));

  it.each([
    `SELECT sum(p.amount) ${JOINED}`,
    'SELECT sum(l.rent) FROM leases l JOIN homes h ON h.id = l.home_id',
    'SELECT sum(l.rent) FROM leases l JOIN (SELECT lease_id, currency, sum(amount) AS t FROM payments GROUP BY lease_id, currency) x ON x.lease_id = l.id AND x.currency = l.currency',
    `SELECT sum(x.rent) FROM (SELECT DISTINCT l.id, l.rent ${JOINED}) x`,
    'SELECT sum(rent) FROM leases WHERE id IN (SELECT lease_id FROM payments)'
  ])('accepte %s', source => expect(() => compile(source)).not.toThrow());

  it('explique quoi écrire à la place', () => {
    expect(refusal(`SELECT sum(l.rent) ${JOINED}`)).toMatch(/« l »[\s\S]*sous-requête/);
  });

  it('signale un COUNT qui compte des lignes répétées', () => {
    expect(compile(`SELECT count(l.id) ${JOINED}`).notices.join()).toContain('COUNT(DISTINCT');
    expect(compile(`SELECT count(DISTINCT l.id) ${JOINED}`).notices).toEqual([]);
    expect(compile(`SELECT count(p.id) ${JOINED}`).notices).toEqual([]);
  });

  it('totalise une liste par devise, sauf les montants répétés et les quotients', () => {
    const { summarySql, summaryColumns } = compile(
      'SELECT number, rent, rent / surface AS m2 FROM leases ORDER BY rent LIMIT 5'
    );
    expect(summaryColumns).toEqual([{ key: 'rent', label: 'Loyer', type: 'currency' }]);
    expect(summarySql?.text).toMatch(
      /^SELECT pg_catalog\.left\("r"\."currency", 201\) AS "currency", ?pg_catalog\.sum\("r"\."rent"\)::numeric\(38,10\) AS "rent" FROM \(/
    );
    // Seul le nombre de devises est borné : le total porte sur tout le résultat, sans le LIMIT 5 écrit.
    expect(summarySql?.text).toMatch(
      /\) AS "r" GROUP BY pg_catalog\.left\("r"\."currency", 201\) ORDER BY pg_catalog\.left\("r"\."currency", 201\) LIMIT 21$/
    );
    expect(summarySql?.text.match(/LIMIT/g)).toHaveLength(1);
    expect(compile(`SELECT l.rent, p.amount ${JOINED}`).summaryColumns.map(column => column.key)).toEqual(['amount']);
    expect(compile(`SELECT l.rent, p.method ${JOINED}`).summarySql).toBeUndefined();
    expect(compile('SELECT zone, sum(rent) FROM leases GROUP BY zone').summarySql).toBeUndefined();
  });
});

describe('permissions', () => {
  const LIMITED = access('LEASES');

  it.each([
    'SELECT amount FROM payments',
    'SELECT l.number FROM leases l JOIN payments p ON p.lease_id = l.id',
    'SELECT number FROM leases WHERE id IN (SELECT lease_id FROM payments)',
    'SELECT number FROM leases l WHERE EXISTS (SELECT 1 FROM payments p WHERE p.lease_id = l.id)',
    'SELECT x.amount FROM (SELECT amount FROM payments) x'
  ])('refuse une vue interdite comme une vue inexistante : %s', source => {
    const message = refusal(source, LIMITED);
    expect(message).toContain('« payments » inconnue ou non autorisée');
    expect(message.replace('payments', 'nowhere')).toBe(refusal(source.replace(/\bpayments\b/g, 'nowhere'), LIMITED));
    expect(message).toMatch(/Vues disponibles : fees, leases\.$/);
  });

  it('ne nomme pas une vue interdite dans les jointures proposées', () => {
    expect(refusal('SELECT l.number FROM leases l JOIN fees f ON f.id = l.id', LIMITED)).toContain('f.lease_id = l.id');
    expect(refusal('SELECT number FROM leases', access())).not.toContain('disponibles');
  });
});

describe('refus et messages', () => {
  it.each([
    ['SELECT * FROM leases', /COUNT\(\*\)/],
    ['SELECT rnt FROM leases', /« rnt » inconnue.*rent/],
    ["SELECT number FROM leases WHERE status = 'Actif'", /ACTIVE \(Actif\), ENDED \(Terminé\)/],
    ['SELECT zone, rent FROM leases GROUP BY zone', /« rent » doit figurer dans GROUP BY/],
    ['SELECT id FROM leases l JOIN homes h ON h.id = l.home_id', /ambiguë.*l\.id, h\.id/],
    ['SELECT l.number FROM leases l JOIN homes h ON h.title = l.number', /h\.id = l\.home_id/],
    ['SELECT p.id FROM payments p JOIN homes h ON h.id = p.id', /Aucune relation/],
    ['SELECT l.number FROM leases l, homes h', /JOIN/],
    ['SELECT number AS n, zone AS n FROM leases', /s’appellent « n »/],
    ['SELECT number AS "Total du mois" FROM leases', /Alias/],
    ['SELECT sum(zone) FROM leases', /pas à : texte/],
    ['SELECT number FROM leases WHERE starts_on = 12', /date et nombre/],
    ["SELECT number FROM leases WHERE starts_on = '2024-02-31'", /AAAA-MM-JJ/],
    ['SELECT rent + 1 AS x FROM leases', /même devise/],
    ['SELECT rent * charges AS x FROM leases', /ne se multiplient pas/],
    ['SELECT surface / 0 AS x FROM leases', /Division par zéro/],
    ["SELECT number FROM leases WHERE zone LIKE 'a\\'", /ne peut pas finir/],
    ['SELECT number FROM leases WHERE zone = NULL', /IS NULL/],
    ['SELECT sum(rent) FROM leases WHERE sum(rent) > 5', /HAVING/],
    ['SELECT sum(max(rent)) FROM leases', /sous-requête FROM/],
    ['SELECT zone::text FROM leases', /CAST, ::/],
    ["SELECT CAST('2024-01-01' AS date) FROM leases", /CAST, ::/],
    ['SELECT rank() OVER (ORDER BY rent) FROM leases', /fenêtres/],
    ['WITH x AS (SELECT id FROM leases) SELECT id FROM x', /SELECT|WITH/],
    ['SELECT id FROM leases UNION SELECT id FROM homes', /UNION/],
    ['SELECT id FROM leases FOR UPDATE', /FOR/],
    ['SELECT l.id FROM leases l RIGHT JOIN homes h ON h.id = l.home_id', /INNER JOIN et LEFT JOIN/],
    ['SELECT id FROM public.leases', /schéma/],
    ['SELECT id FROM leases; SELECT id FROM homes', /Une seule instruction/],
    ['SELECT id FROM leases -- tout', /commentaires/],
    ['SELECT id FROM leases LIMIT 5 LIMIT 6', /une fois/],
    ['SELECT DISTINCT ON (zone) id FROM leases', /DISTINCT/],
    ['DELETE FROM leases', /seul SELECT/],
    ['SELECT id FROM', /Syntaxe/],
    ['', /seul SELECT/]
  ])('%s', (source, message) => expect(refusal(source)).toMatch(message));

  it.each([
    "set_config('immotopia.assistant_tenant', 'b', false)",
    "current_setting('immotopia.assistant_tenant')",
    "pg_read_file('/etc/passwd')",
    'pg_sleep(9)',
    "pg_catalog.set_config('a', 'b', true)",
    "lower('a')"
  ])('refuse la fonction %s partout', fn => {
    refusal(`SELECT ${fn} AS x FROM leases`);
    refusal(`SELECT id FROM leases WHERE zone = ${fn}`);
    refusal(`SELECT id FROM leases ORDER BY ${fn}`);
    refusal(`SELECT count(*) FILTER (WHERE zone = ${fn}) FROM leases`);
    refusal(`SELECT l.id FROM leases l JOIN homes h ON h.id = l.home_id AND h.title = ${fn}`);
  });

  it('refuse ce qui dépasse les bornes, vite et sans erreur brute', () => {
    const nested = (open: string, depth: number) => open.repeat(depth) + '1' + ')'.repeat(depth);
    const started = Date.now();
    for (const source of [
      `SELECT id FROM leases WHERE zone = '${'a'.repeat(QUERY_MAX_CHARS)}'`,
      `SELECT id FROM leases WHERE surface = ${nested('(', 500)}`,
      `SELECT id FROM leases WHERE id IN (${nested('values (', 9)})`,
      `SELECT id FROM leases WHERE surface IN (${Array(101).fill('1').join()})`,
      `SELECT ${Array.from({ length: QUERY_MAX_COLUMNS + 1 }, (_, i) => `zone AS z${i}`).join()} FROM leases`,
      'SELECT id FROM leases OFFSET 10001',
      "SELECT id FROM leases WHERE zone = 'a\0'",
      'SELECT id FROM leases WHERE surface = 12345678901234567',
      `SELECT a.id FROM (((((SELECT id FROM leases))))) a`
    ])
      refusal(source);
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it('ferme la porte sans détail si une erreur interne survient', () => {
    const broken = {
      ...registry,
      get entities(): never {
        throw new TypeError('secret interne');
      }
    };
    expect(() => compileDataQuery('SELECT id FROM leases', { access: ALL, registry: broken })).toThrow(
      new BadRequestError('Requête non comprise : simplifie-la.')
    );
  });
});
