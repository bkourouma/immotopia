/**
 * Compilateur de requêtes de la couche de données : forme du SQL produit,
 * gardes de devise et de total, refus et messages. Le registre est propre à ce
 * fichier : une vue ajoutée ou renommée dans l'application n'y change rien.
 */
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import { QUERY_MAX_CHARS, QUERY_MAX_COLUMNS, QUERY_MAX_ROWS } from '../../src/lib/ai/data-layer/query/types';
import { buildRegistry, type DataAccess } from '../../src/lib/ai/data-layer/registry';
import { averageOnly, noTotal, perSnapshot, type DataColumn, type DataEntity } from '../../src/lib/ai/data-layer/types';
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
      'SELECT number, rent, rent / surface AS m2 FROM leases ORDER BY rent'
    );
    // Un LIMIT écrit par le modèle : la ligne « Total » porterait sur d'autres lignes que celles rendues.
    expect(compile('SELECT number, rent FROM leases ORDER BY rent LIMIT 5').summarySql).toBeUndefined();
    expect(summaryColumns).toEqual([{ key: 'rent', label: 'Loyer', type: 'currency' }]);
    expect(summarySql?.text).toMatch(
      /^SELECT pg_catalog\.left\("r"\."currency", 201\) AS "currency", ?pg_catalog\.sum\("r"\."rent"\)::numeric\(38,10\) AS "rent" FROM \(/
    );
    // Seul le nombre de devises est borné : le total porte sur tout le résultat.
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

describe('colonnes qui ne s’additionnent pas', () => {
  const number = (name: string): DataColumn => ({ name, label: name, type: 'number', field: name });
  /** Lignes d'inventaire : un article une seule fois par inventaire. */
  const lines: DataEntity = {
    ...base,
    name: 'lines',
    label: 'Lignes d’inventaire',
    permissions: ['COUNTS'],
    currency: { field: 'currency' },
    snapshot: { columns: ['count_id'], current: 'stock.on_hand' },
    columns: [
      id,
      text('count_id', 'Identifiant de l’inventaire'),
      text('item'),
      perSnapshot(number('counted')),
      perSnapshot(amount('worth')),
      noTotal(amount('balance')),
      averageOnly(amount('unit_price')),
      amount('paid'),
      number('weight')
    ],
    relations: [
      { name: 'count', view: 'counts', localColumn: 'count_id', remoteColumn: 'id', cardinality: 'many-to-one' },
      { name: 'twin', view: 'lines', localColumn: 'id', remoteColumn: 'id', cardinality: 'one-to-one' },
      { name: 'article', view: 'items', localColumn: 'item', remoteColumn: 'id', cardinality: 'many-to-one' }
    ]
  };
  /** Article : son prix se lit par la jointure vers-un d'une ligne. */
  const items: DataEntity = {
    ...base,
    name: 'items',
    label: 'Articles',
    permissions: ['COUNTS'],
    currency: { field: 'currency' },
    columns: [id, averageOnly(amount('price')), number('pack')]
  };
  const counts: DataEntity = { ...base, name: 'counts', label: 'Inventaires', permissions: ['COUNTS'], columns: [id] };
  const stock: DataEntity = {
    ...base,
    name: 'stock',
    label: 'Stock',
    permissions: ['STOCK'],
    columns: [id, number('on_hand')]
  };
  /** Photo à deux colonnes, dont un nombre ; et une photo d'un jour. */
  const statements: DataEntity = {
    ...base,
    name: 'statements',
    label: 'Relevés',
    permissions: ['COUNTS'],
    snapshot: { columns: ['period', 'version'] },
    columns: [id, text('period', 'Période'), noTotal(number('version')), perSnapshot(number('arrears'))]
  };
  const daily: DataEntity = {
    ...base,
    name: 'daily',
    label: 'Relevés du jour',
    permissions: ['COUNTS'],
    snapshot: { columns: ['taken_on'] },
    columns: [
      id,
      { name: 'taken_on', label: 'Relevé le', type: 'date', field: 'takenOn' },
      { name: 'taken_at', label: 'Heure', type: 'datetime', field: 'takenAt' },
      perSnapshot(number('level'))
    ]
  };
  /** Photo oubliée : le contrôle du registre la refuse, le compilateur n'additionne pas pour autant. */
  const undeclared: DataEntity = {
    ...base,
    name: 'undeclared',
    label: 'Sans photo',
    permissions: ['COUNTS'],
    columns: [id, perSnapshot(number('level'))]
  };
  const totalsRegistry = buildRegistry(
    [
      {
        key: 'rental',
        entities: [lines, items, counts, stock, statements, daily, undeclared],
        exclusions: {},
        pending: []
      }
    ],
    {}
  );
  const BOTH = access('COUNTS', 'STOCK');
  const run = (source: string, who = BOTH) => compileDataQuery(source, { access: who, registry: totalsRegistry });
  function refused(source: string, who = BOTH): string {
    try {
      run(source, who);
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestError);
      return (error as Error).message;
    }
    throw new Error(`Requête acceptée à tort : ${source}`);
  }

  const SNAPSHOT = '« counted » est un état par inventaire : filtrer count_id = … ou grouper par count_id.';
  const CURRENT = 'Pour la situation actuelle, utiliser stock.on_hand.';
  const SAME = 'FROM lines a JOIN lines b ON b.id = a.id';
  const HEADER = 'FROM lines l JOIN counts c ON c.id = l.count_id';

  describe('messages', () => {
    it('dit comment fixer la photo, et où lire la situation actuelle', () => {
      expect(refused('SELECT sum(counted) AS q FROM lines')).toBe(`${SNAPSHOT} ${CURRENT}`);
      expect(refused('SELECT avg(counted) AS q FROM lines')).toBe(`${SNAPSHOT} ${CURRENT}`);
    });

    it('ne nomme pas la vue de la situation actuelle à qui ne peut pas la lire', () => {
      expect(refused('SELECT sum(counted) AS q FROM lines', access('COUNTS'))).toBe(SNAPSHOT);
      expect(refused('SELECT sum(x.c) AS q FROM (SELECT counted AS c FROM lines) x', access('COUNTS'))).not.toContain(
        'stock'
      );
    });

    it('cite la photo sous le nom qu’elle porte dans la requête', () => {
      expect(refused(`SELECT sum(l.counted) AS q ${HEADER}`)).toContain(
        'filtrer l.count_id = … ou grouper par l.count_id.'
      );
      expect(refused('SELECT sum(x.q) AS s FROM (SELECT count_id AS photo, counted AS q FROM lines) x')).toContain(
        'filtrer photo = … ou grouper par photo.'
      );
    });

    it('envoie dans la sous-requête quand elle ne rend pas la photo', () => {
      expect(refused('SELECT sum(x.q) AS s FROM (SELECT counted AS q FROM lines) x')).toContain(
        'filtrer count_id = … dans la sous-requête « x », ou garder count_id dans son résultat'
      );
    });

    it('explique que FILTER ne suffit pas', () => {
      expect(refused("SELECT sum(counted) FILTER (WHERE count_id = 'a') AS q FROM lines")).toBe(
        `${SNAPSHOT} Le filtre va dans WHERE : FILTER ne suffit pas. ${CURRENT}`
      );
    });

    it('ne cite que les colonnes de la photo encore libres', () => {
      expect(refused('SELECT sum(arrears) AS q FROM statements')).toBe(
        '« arrears » est un état par période + version : filtrer period = … AND version = … ou grouper par period, version.'
      );
      expect(refused("SELECT sum(arrears) AS q FROM statements WHERE period = '2026-03'")).toContain(
        'filtrer version = … ou grouper par version.'
      );
    });

    it('dit quoi faire des deux autres natures', () => {
      const never = refused('SELECT sum(balance) AS q FROM lines');
      expect(never).toMatch(/^« balance » ne s’additionne pas et n’a pas de moyenne.*COUNT, MIN ou MAX/);
      expect(refused('SELECT avg(balance) AS q FROM lines')).toBe(never);
      expect(refused('SELECT sum(unit_price) AS q FROM lines')).toMatch(
        /^« unit_price » ne s’additionne pas.*Utiliser AVG, MIN ou MAX/
      );
    });
  });

  describe('NEVER et AVERAGE_ONLY', () => {
    it.each([
      'SELECT avg(unit_price) AS m FROM lines',
      'SELECT item, avg(unit_price) AS m FROM lines GROUP BY item HAVING avg(unit_price) > 5 ORDER BY avg(unit_price)',
      'SELECT avg(unit_price * weight) AS m FROM lines',
      'SELECT avg(x.m) AS m FROM (SELECT item, currency, avg(unit_price) AS m FROM lines GROUP BY item, currency) x',
      'SELECT min(balance) AS a, max(balance) AS b, count(balance) AS n, count(DISTINCT balance) AS d FROM lines',
      'SELECT balance, unit_price, balance - unit_price AS x FROM lines WHERE balance > 0 ORDER BY balance',
      'SELECT balance, count(*) AS n FROM lines GROUP BY balance',
      'SELECT sum(paid) AS s FROM lines WHERE balance > 0 AND unit_price > 5',
      'SELECT sum(paid) FILTER (WHERE balance > 0) AS s FROM lines',
      'SELECT sum(x.n) AS s FROM (SELECT item, count(balance) AS n FROM lines GROUP BY item) x'
    ])('accepte %s', source => expect(() => run(source)).not.toThrow());

    it.each(['sum', 'avg'])('refuse %s d’une colonne NEVER, sous toutes ses formes', fn => {
      for (const expr of [
        'balance',
        '-balance',
        'balance * 1',
        'balance / 2',
        'paid + balance',
        'paid - balance',
        'round(balance, 2)',
        'coalesce(balance, 0)',
        'coalesce(paid, balance)',
        'nullif(balance, 0)',
        'weight * balance',
        'paid / balance'
      ])
        expect(refused(`SELECT ${fn}(${expr}) AS q FROM lines`)).toContain('« balance » ne s’additionne pas');
      // Fixer la photo de la vue n'y change rien.
      refused(`SELECT ${fn}(balance) AS q FROM lines WHERE count_id = 'a'`);
      refused(`SELECT ${fn}(balance) AS q FROM lines GROUP BY balance`);
      refused(`SELECT ${fn}(balance) FILTER (WHERE balance > 0) AS q FROM lines`);
      refused(`SELECT ${fn}(level) AS q FROM undeclared`);
      refused(`SELECT ${fn}(level) AS q FROM undeclared WHERE id = 'a'`);
    });

    it.each([
      'SELECT sum(coalesce(unit_price, 0)) AS q FROM lines',
      'SELECT item FROM lines GROUP BY item HAVING sum(unit_price) > 5',
      'SELECT item FROM lines GROUP BY item ORDER BY sum(unit_price)',
      'SELECT sum(paid) / sum(unit_price) AS q FROM lines',
      'SELECT count(*) AS n FROM lines WHERE id IN (SELECT id FROM lines GROUP BY id HAVING sum(unit_price) > 5)',
      'SELECT sum(x.m) AS q FROM (SELECT item, currency, avg(unit_price) AS m FROM lines GROUP BY item, currency) x',
      'SELECT sum(x.m) AS q FROM (SELECT item, currency, max(unit_price) AS m FROM lines GROUP BY item, currency) x',
      'SELECT sum(y.b) AS q FROM (SELECT x.a AS b, x.currency FROM (SELECT unit_price AS a, currency FROM lines) x) y'
    ])('refuse %s', source => expect(refused(source)).toContain('« unit_price »'));

    it.each([
      'SELECT sum(x.m) AS q FROM (SELECT item, currency, max(balance) AS m FROM lines GROUP BY item, currency) x',
      'SELECT sum(x.b) AS q FROM (SELECT DISTINCT item, balance AS b, currency FROM lines) x',
      'SELECT avg(x.d) AS q FROM (SELECT id, paid - balance AS d, currency FROM lines) x',
      `SELECT sum(a.paid - b.balance) AS q ${SAME} AND b.currency = a.currency`
    ])('suit un solde partagé : %s', source => expect(refused(source)).toContain('« balance »'));
  });

  describe('quantité × prix unitaire', () => {
    const PRICED = 'FROM lines l JOIN items i ON i.id = l.item';

    it.each([
      'SELECT sum(weight * unit_price) AS q, avg(unit_price * weight) AS m FROM lines',
      'SELECT item, sum(weight * unit_price) AS q FROM lines GROUP BY item',
      'SELECT sum(round(coalesce(weight, 0) * (unit_price * 1.18), 0)) AS q FROM lines',
      'SELECT sum(paid / unit_price) AS q, avg(paid / unit_price) AS m FROM lines',
      'SELECT sum(weight * unit_price - paid) AS q FROM lines',
      "SELECT sum((counted - weight) * unit_price) AS q FROM lines WHERE count_id = 'a'",
      'SELECT count_id, sum(counted * unit_price) AS q FROM lines GROUP BY count_id',
      `SELECT sum(l.weight * i.price) AS q ${PRICED}`,
      'SELECT sum(l.weight * i.price) AS q FROM items i JOIN lines l ON l.item = i.id',
      'SELECT sum(x.v) AS q FROM (SELECT weight * unit_price AS v, currency FROM lines) x'
    ])('accepte %s', source => expect(() => run(source)).not.toThrow());

    it.each([
      'unit_price',
      'unit_price * 2',
      'unit_price / 2',
      'unit_price / weight',
      'unit_price * (unit_price / paid)',
      'weight * unit_price + unit_price',
      'weight * unit_price - unit_price',
      'coalesce(paid, unit_price) * 2',
      '(paid + unit_price) * 2'
    ])('refuse la somme de %s', expr =>
      expect(refused(`SELECT sum(${expr}) AS q FROM lines`)).toContain('« unit_price »')
    );

    it('garde les refus NEVER et de photo dans un produit', () => {
      expect(refused('SELECT sum(balance * unit_price) AS q FROM lines')).toContain('Deux montants');
      expect(refused('SELECT sum(balance / unit_price) AS q FROM lines')).toContain('« balance »');
      expect(refused('SELECT avg(weight * balance) AS q FROM lines')).toContain('« balance »');
      expect(refused('SELECT sum(counted * unit_price) AS q FROM lines')).toBe(`${SNAPSHOT} ${CURRENT}`);
      expect(refused('SELECT sum(x.v) AS q FROM (SELECT counted * unit_price AS v, currency FROM lines) x')).toContain(
        '« counted » est un état'
      );
    });

    it('ne laisse pas une jointure répéter le facteur additif', () => {
      for (const source of [
        `SELECT sum(i.pack * l.unit_price) AS q ${PRICED}`,
        `SELECT avg(i.pack * l.unit_price) AS q ${PRICED}`,
        'SELECT sum(i.pack * l.unit_price) AS q FROM items i JOIN lines l ON l.item = i.id',
        `SELECT sum(i.pack * i.price) AS q ${PRICED}`
      ])
        expect(refused(source)).toContain('compterait plusieurs fois');
    });

    it('ne mélange pas deux devises', () => {
      expect(refused(`SELECT sum(l.weight * i.price - l.paid) AS q ${PRICED}`)).toContain('devises');
      const { columns } = run(`SELECT sum(l.weight * i.price) AS q ${PRICED}`);
      expect(columns.map(column => column.type)).toEqual(['currency', 'string']);
      expect(columns[0].currencyKey).toBe(columns[1].key);
    });
  });

  describe('nature des colonnes du résultat', () => {
    const natures = (source: string) => run(source).columns.map(column => column.totals ?? '-');

    it('la porte sur les lignes lues telles quelles', () => {
      expect(natures('SELECT paid, unit_price, balance, counted, weight * unit_price AS v FROM lines')).toEqual([
        '-',
        'AVERAGE_ONLY',
        'NEVER',
        'NEVER',
        '-',
        '-'
      ]);
      expect(natures("SELECT counted FROM lines WHERE count_id = 'a'")).toEqual(['-']);
    });

    it('distingue un total juste d’une moyenne ou d’un taux', () => {
      expect(
        natures(
          'SELECT item, sum(weight) AS w, count(*) AS n, avg(weight) AS m, sum(weight) / count(*) AS r FROM lines GROUP BY item'
        )
      ).toEqual(['-', '-', '-', 'AVERAGE_ONLY', 'AVERAGE_ONLY']);
      expect(natures('SELECT max(unit_price) AS p, max(balance) AS b FROM lines')).toEqual([
        'AVERAGE_ONLY',
        'NEVER',
        '-'
      ]);
    });

    it('un total par photo ne s’additionne pas d’une photo à l’autre', () => {
      expect(natures('SELECT count_id, sum(counted) AS q FROM lines GROUP BY count_id')).toEqual(['-', 'NEVER']);
    });

    it('une valeur répétée par la jointure ne s’additionne pas', () => {
      expect(natures('SELECT l.paid, i.pack FROM lines l JOIN items i ON i.id = l.item')).toEqual(['-', 'NEVER', '-']);
    });
  });

  describe('PER_SNAPSHOT', () => {
    it.each([
      "SELECT sum(counted) AS q, avg(counted) AS m FROM lines WHERE count_id = 'a'",
      "SELECT sum(counted) AS q FROM lines WHERE 'a' = count_id AND (item = 'x' OR item = 'y')",
      "SELECT sum(counted) AS q FROM lines WHERE item = 'x' AND (count_id = 'a' AND weight > 1)",
      "SELECT sum(counted) AS q FROM lines WHERE count_id IN ('a')",
      'SELECT count_id, sum(counted) AS q FROM lines GROUP BY count_id',
      'SELECT count_id AS photo, sum(counted) AS q FROM lines GROUP BY photo',
      'SELECT count_id, sum(counted) AS q FROM lines GROUP BY 1',
      'SELECT item, sum(counted) AS q FROM lines GROUP BY item, count_id',
      'SELECT item FROM lines GROUP BY item, count_id HAVING sum(counted) > 5 ORDER BY sum(counted)',
      "SELECT sum(counted * weight) AS q, sum(-counted) AS r FROM lines WHERE count_id = 'a'",
      "SELECT sum(counted) FILTER (WHERE item = 'x') AS q FROM lines WHERE count_id = 'a'",
      "SELECT c.id, sum(l.counted) AS q FROM lines l JOIN counts c ON c.id = l.count_id WHERE l.count_id = 'a' GROUP BY c.id",
      // Lire, comparer, compter, MIN et MAX ne demandent rien.
      'SELECT min(counted) AS a, max(counted) AS b, count(counted) AS n FROM lines',
      'SELECT item, counted FROM lines WHERE counted > 5 ORDER BY counted DESC',
      'SELECT sum(weight) AS w FROM lines WHERE counted > 0',
      'SELECT sum(weight) FILTER (WHERE counted > 0) AS w FROM lines',
      'SELECT sum(x.n) AS n FROM (SELECT item, count(counted) AS n FROM lines GROUP BY item) x',
      // Photo fixée à l'intérieur : elle l'est aussi dehors.
      "SELECT sum(x.q) AS s FROM (SELECT counted AS q FROM lines WHERE count_id = 'a') x",
      "SELECT sum(x.m) AS s FROM (SELECT item, max(counted) AS m FROM lines WHERE count_id = 'a' GROUP BY item) x",
      "SELECT avg(x.s) AS m FROM (SELECT item, sum(counted) AS s FROM lines WHERE count_id = 'a' GROUP BY item) x",
      // Photo rendue par la sous-requête, puis fixée ou groupée dehors.
      'SELECT x.c, sum(x.q) AS s FROM (SELECT count_id AS c, counted AS q FROM lines) x GROUP BY x.c',
      "SELECT sum(x.q) AS s FROM (SELECT count_id AS c, counted AS q FROM lines) x WHERE x.c = 'a'",
      "SELECT sum(x.s) AS t FROM (SELECT count_id, item, sum(counted) AS s FROM lines GROUP BY count_id, item) x WHERE x.count_id = 'a'",
      'SELECT x.count_id, avg(x.s) AS t FROM (SELECT count_id, item, sum(counted) AS s FROM lines GROUP BY count_id, item) x GROUP BY x.count_id',
      "SELECT sum(x.q) AS s FROM (SELECT count_id AS c, count_id AS d, counted AS q FROM lines) x WHERE x.d = 'a'",
      "SELECT sum(y.q) AS s FROM (SELECT x.c AS k, x.q FROM (SELECT count_id AS c, counted AS q FROM lines) x) y WHERE y.k = 'a'",
      // Deux alias, chacun à sa photo.
      `SELECT sum(a.counted - b.counted) AS ecart ${SAME} WHERE a.count_id = 'a' AND b.count_id = 'b'`,
      `SELECT sum(a.counted - b.counted) AS ecart ${SAME} WHERE a.count_id = 'a' GROUP BY b.count_id`,
      // Photo à plusieurs colonnes, nombre et date compris.
      "SELECT sum(arrears) AS q FROM statements WHERE period = '2026-03' AND version = 4",
      "SELECT version, sum(arrears) AS q FROM statements WHERE period = '2026-03' GROUP BY version",
      "SELECT sum(level) AS q FROM daily WHERE taken_on = '2026-03-01'",
      "SELECT sum(level) AS q FROM daily WHERE taken_on = DATE '2026-03-01'",
      'SELECT sum(level) AS q FROM daily WHERE taken_on = CURRENT_DATE'
    ])('accepte %s', source => expect(() => run(source)).not.toThrow());

    it.each([
      ...[
        "count_id = 'a' OR count_id = 'b'",
        "count_id = 'a' OR item = 'x'",
        "(count_id = 'a' OR item = 'x') AND weight > 1",
        "NOT (count_id = 'a')",
        "NOT (NOT (count_id = 'a'))",
        "NOT (count_id <> 'a')",
        "count_id <> 'a'",
        "count_id IN ('a', 'b')",
        "count_id NOT IN ('a')",
        "count_id >= 'a' AND count_id <= 'a'",
        "count_id BETWEEN 'a' AND 'a'",
        "count_id LIKE 'a'",
        "coalesce(count_id, 'a') = 'a'",
        'count_id = item',
        'count_id = count_id',
        'count_id IS NOT NULL',
        'count_id IN (SELECT id FROM counts)',
        "count_id IN (SELECT id FROM counts WHERE id = 'a')",
        "EXISTS (SELECT 1 FROM counts c WHERE c.id = lines.count_id AND c.id = 'a')",
        "id = 'a'",
        "item = 'a'"
      ].map(condition => `SELECT sum(counted) AS q FROM lines WHERE ${condition}`),
      'SELECT item, sum(counted) AS q FROM lines GROUP BY item',
      "SELECT coalesce(count_id, '?') AS c, sum(counted) AS q FROM lines GROUP BY coalesce(count_id, '?')",
      'SELECT sum(coalesce(counted, 0)) AS q FROM lines',
      'SELECT sum(coalesce(weight, counted)) AS q FROM lines',
      'SELECT sum(counted / 1) AS q FROM lines',
      'SELECT sum(weight - counted) AS q FROM lines',
      'SELECT item FROM lines GROUP BY item HAVING sum(counted) > 5',
      'SELECT item FROM lines GROUP BY item ORDER BY sum(counted) DESC',
      'SELECT sum(weight) / sum(counted) AS q FROM lines',
      "SELECT sum(counted) FILTER (WHERE count_id = 'a') AS q FROM lines",
      'SELECT id FROM counts WHERE id IN (SELECT count_id FROM lines GROUP BY count_id, item HAVING sum(counted) > 5) AND id IN (SELECT item FROM lines GROUP BY item HAVING sum(counted) > 5)',
      // La photo d'une autre source, même jointe par égalité, ne fixe rien.
      `SELECT sum(l.counted) AS q ${HEADER} WHERE c.id = 'a'`,
      `SELECT c.id, sum(l.counted) AS q ${HEADER} GROUP BY c.id`,
      `SELECT sum(l.counted) AS q ${HEADER} AND l.count_id = 'a'`,
      `SELECT sum(l.counted) AS q ${HEADER} WHERE l.count_id = c.id AND c.id = 'a'`,
      `SELECT sum(b.counted) AS q ${SAME} WHERE a.count_id = 'a'`,
      `SELECT a.count_id, sum(b.counted) AS q ${SAME} GROUP BY a.count_id`,
      `SELECT sum(a.counted - b.counted) AS q ${SAME} WHERE a.count_id = 'a'`,
      `SELECT sum(a.counted - b.counted) AS q ${SAME} AND b.count_id = a.count_id WHERE a.count_id = 'a'`,
      // Sous-requêtes : photo perdue, remplacée, ou réadditionnée.
      'SELECT sum(x.q) AS s FROM (SELECT count_id, counted AS q FROM lines) x',
      'SELECT sum(x.s) AS t FROM (SELECT count_id, sum(counted) AS s FROM lines GROUP BY count_id) x',
      'SELECT avg(x.s) AS t FROM (SELECT count_id, sum(counted) AS s FROM lines GROUP BY count_id) x',
      'SELECT sum(x.s) AS t FROM (SELECT sum(counted) AS s FROM lines GROUP BY count_id) x',
      'SELECT x.item, sum(x.s) AS t FROM (SELECT item, count_id, sum(counted) AS s FROM lines GROUP BY item, count_id) x GROUP BY x.item',
      'SELECT sum(x.m) AS s FROM (SELECT item, max(counted) AS m FROM lines GROUP BY item) x',
      'SELECT sum(x.m) AS s FROM (SELECT item, min(counted) AS m FROM lines GROUP BY item) x',
      'SELECT sum(x.q) AS s FROM (SELECT DISTINCT count_id, item, id, counted AS q FROM lines) x',
      'SELECT sum(x.q) AS s FROM (SELECT counted AS q FROM lines ORDER BY counted LIMIT 5) x',
      "SELECT sum(x.m) AS s FROM (SELECT item, max(count_id) AS count_id, max(counted) AS m FROM lines GROUP BY item) x WHERE x.count_id = 'a'",
      "SELECT sum(x.q) AS s FROM (SELECT coalesce(count_id, 'a') AS count_id, counted AS q FROM lines) x WHERE x.count_id = 'a'",
      "SELECT sum(x.q) AS s FROM (SELECT item AS count_id, counted AS q FROM lines) x WHERE x.count_id = 'a'",
      `SELECT sum(x.q) AS s FROM (SELECT a.count_id, b.counted AS q ${SAME}) x WHERE x.count_id = 'a'`,
      'SELECT sum(z.m) AS s FROM (SELECT y.item, max(y.s) AS m FROM (SELECT item, count_id, sum(counted) AS s FROM lines GROUP BY item, count_id) y GROUP BY y.item) z',
      "SELECT sum(x.q) AS s FROM (SELECT count_id, counted AS q FROM lines) x WHERE x.count_id IN ('a', 'b')",
      "SELECT sum(arrears) AS q FROM statements WHERE period = '2026-03'",
      'SELECT period, sum(arrears) AS q FROM statements GROUP BY period',
      "SELECT sum(arrears) AS q FROM statements WHERE period LIKE '2026-%' AND version = 4",
      "SELECT sum(level) AS q FROM daily WHERE taken_at = '2026-03-01'",
      "SELECT date_trunc('month', taken_on) AS mois, sum(level) AS q FROM daily GROUP BY mois",
      'SELECT extract(year FROM taken_on) AS an, sum(level) AS q FROM daily GROUP BY an'
    ])('refuse %s', source => expect(refused(source)).toMatch(/est un état par/));
  });

  describe('sous-requête DISTINCT', () => {
    // Sans la clé, le refus vient d'abord du dédoublonnage : des lignes sont fusionnées.
    it('sans la clé, refuse le total de lignes fusionnées', () => {
      expect(refused('SELECT sum(x.q) AS s FROM (SELECT DISTINCT counted AS q FROM lines) x')).toMatch(
        /^SUM compterait plusieurs fois.*répété ou fusionné « q »/
      );
    });
  });

  describe('totaux automatiques d’une liste', () => {
    const totals = (source: string) => run(source).summaryColumns.map(({ key }) => key);

    it('ne paraissent que si le SUM équivalent serait accepté', () => {
      expect(totals('SELECT item, paid, worth, balance, unit_price FROM lines')).toEqual(['paid']);
      expect(totals("SELECT item, paid, worth, balance, unit_price FROM lines WHERE count_id = 'a'")).toEqual([
        'paid',
        'worth'
      ]);
      expect(totals("SELECT item, worth FROM lines WHERE count_id IN ('a', 'b')")).toEqual([]);
      expect(totals('SELECT item, worth FROM lines ORDER BY count_id')).toEqual([]);
      expect(totals("SELECT paid - worth AS x, paid + unit_price AS y FROM lines WHERE count_id = 'a'")).toEqual(['x']);
      expect(run('SELECT item, worth FROM lines').summarySql).toBeUndefined();
    });

    it('suivent la photo à travers une sous-requête', () => {
      const nested = (inside: string, outside: string) =>
        `SELECT x.i, x.w, x.currency FROM (SELECT id AS i, count_id AS c, worth AS w, currency FROM lines${inside}) x${outside}`;
      expect(totals(nested('', ''))).toEqual([]);
      expect(totals(nested(" WHERE count_id = 'a'", ''))).toEqual(['w']);
      expect(totals(nested('', " WHERE x.c = 'a'"))).toEqual(['w']);
      expect(
        totals(
          'SELECT x.w, x.currency FROM (SELECT count_id, currency, sum(worth) AS w FROM lines GROUP BY count_id, currency) x'
        )
      ).toEqual([]);
    });
  });
});

describe('recherche dans un texte plus long que ce que LIKE lit', () => {
  const where = (condition: string) => compile(`SELECT number FROM leases WHERE ${condition}`);

  it('ne tient pour vrai, sur un texte coupé, qu’un motif ouvert trouvé dans le début', () => {
    expect(where("zone LIKE '%a%'").sql.text).toContain('THEN TRUE WHEN NOT (pg_catalog.octet_length(');
    for (const anchored of ['%a', 'a', '%a\\%'])
      expect(where(`zone LIKE '${anchored}'`).sql.text).not.toContain('THEN TRUE');
    expect(where("zone NOT LIKE '%a'").sql.text).toContain('(NOT (CASE WHEN NOT (pg_catalog.octet_length(');
  });

  it('ne cherche les textes trop longs que si la requête cherche un texte', () => {
    expect(where("zone = 'a'").longTextSql).toBeUndefined();
    const { longTextSql } = where("number = 'N1' AND zone LIKE '%a%' AND (surface > 1 OR zone ILIKE 'b%')");
    // Les conditions sans recherche bornent les lignes examinées ; les autres sont retirées.
    expect(longTextSql!.text).toContain('WHERE (("leases"."number" = $1::text) AND (pg_catalog.octet_length(');
    expect(longTextSql!.text).not.toMatch(/LIKE|surface/);
    expect(longTextSql!.values).toEqual(['N1']);
  });
});
