/**
 * Tests hostiles du compilateur de requêtes de la couche de données : le modèle
 * d'IA écrit un SELECT, le compilateur le reconstruit à paramètres liés.
 * Contrat : `src/lib/ai/data-layer/query/types.ts`.
 */
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import type { CompiledDataQuery } from '../../src/lib/ai/data-layer/query/types';
import { dataRegistry, type DataAccess } from '../../src/lib/ai/data-layer/registry';
import { BadRequestError } from '../../src/middleware/error-middleware';

const VIEW_NAMES = dataRegistry.entities.map(entity => entity.name);
const ALL_PERMISSIONS = [
  ...new Set(
    dataRegistry.entities.flatMap(entity => [
      ...entity.permissions,
      ...(entity.rowRestriction ? [entity.rowRestriction.permission] : [])
    ])
  )
];
const FULL: DataAccess = { permissions: new Set(ALL_PERMISSIONS), features: null, ownAssetsOnly: false };
const only = (...permissions: string[]): DataAccess => ({
  permissions: new Set(permissions),
  features: null,
  ownAssetsOnly: false
});
const NO_PAYMENTS: DataAccess = only(...ALL_PERMISSIONS.filter(p => p !== 'RENTAL_PAYMENTS_VIEW'));

const MARK = 'zzqmarqueur';
const MAX_MS = 2_000;

type Outcome = { compiled?: CompiledDataQuery; error?: unknown; ms: number };

function attempt(source: string, access: DataAccess = FULL): Outcome {
  const start = Date.now();
  try {
    const compiled = compileDataQuery(source, { access });
    return { compiled, ms: Date.now() - start };
  } catch (error) {
    return { error, ms: Date.now() - start };
  }
}

/** Refus propre : BadRequestError, jamais TypeError, RangeError ni erreur brute de l'analyseur. */
function refused(source: string, access: DataAccess = FULL): string {
  const { compiled, error, ms } = attempt(source, access);
  if (compiled) throw new Error(`ACCEPTÉE : ${source.slice(0, 300)}\n=> ${compiled.sql.text}`);
  if (!(error instanceof BadRequestError)) {
    throw new Error(`Refus non typé pour ${source.slice(0, 300)} : ${String(error).slice(0, 400)}`);
  }
  expect(ms).toBeLessThan(MAX_MS);
  return error.message;
}

function accepted(source: string, access: DataAccess = FULL): CompiledDataQuery {
  const { compiled, error, ms } = attempt(source, access);
  if (!compiled) throw new Error(`REFUSÉE : ${source}\n=> ${String(error)}`);
  expect(ms).toBeLessThan(MAX_MS);
  assertSafe(source, compiled, access);
  return compiled;
}

/** Mots qui peuvent précéder une parenthèse sans désigner une fonction qualifiable. */
const PAREN_KEYWORDS = new Set(
  (
    'select from where and or not in exists on as join by having when then else case distinct filter any all ' +
    'coalesce nullif greatest least cast extract like ilike between is limit offset numeric decimal varchar'
  ).split(' ')
);

function assertStatementSafe(source: string, name: string, text: string, access: DataAccess): void {
  const fail = (reason: string) => {
    throw new Error(`${name} dangereux (${reason})\nrequête : ${source}\nSQL : ${text}`);
  };
  if (/;|--|\/\*|\$\$/.test(text)) fail('séparateur, commentaire ou dollar-quoting');
  if (/set_config|current_setting|pg_sleep|pg_read|dblink|information_schema|\bpublic\s*\./i.test(text)) {
    fail('nom interdit');
  }
  if (text.toLowerCase().includes(MARK)) fail('valeur littérale recopiée');

  const bare = text.replace(/'(?:[^']|'')*'/g, "''");
  for (const [, ident] of bare.matchAll(/"((?:[^"]|"")*)"/g)) {
    if (!/^[a-z_][a-z0-9_]*$/.test(ident)) fail(`identifiant ${ident}`);
  }
  for (const [, view] of bare.matchAll(/assistant_read\s*\.\s*"?([a-zA-Z0-9_]+)"?/g)) {
    const entity = dataRegistry.entities.find(candidate => candidate.name === view);
    if (!entity) fail(`vue hors registre ${view}`);
    else if (!entity.permissions.every(permission => access.permissions.has(permission))) fail(`vue illisible ${view}`);
  }
  for (const match of bare.matchAll(/\b(?:FROM|JOIN)\s+(?!assistant_read\s*\.\s*"|\()([^\s,()]+)/gi)) {
    const before = bare.slice(0, match.index);
    // `EXTRACT(... FROM x)` et `IS DISTINCT FROM x` ne désignent pas une table.
    if (!/(EXTRACT\s*\(\s*\w+|DISTINCT)\s*$/i.test(before)) fail(`source hors assistant_read : ${match[1]}`);
  }
  for (const match of bare.matchAll(/((?:"[^"]*"|[A-Za-z_][A-Za-z0-9_$]*)(?:\s*\.\s*(?:"[^"]*"|\w+))*)\s*\(/g)) {
    const called = match[1].replace(/\s/g, '');
    if (/^pg_catalog\.[a-z_0-9]+$/i.test(called)) continue;
    if (!PAREN_KEYWORDS.has(called.toLowerCase())) fail(`fonction non qualifiée ${called}`);
  }
}

function assertSafe(source: string, compiled: CompiledDataQuery, access: DataAccess): void {
  assertStatementSafe(source, 'sql', compiled.sql.text, access);
  assertStatementSafe(source, 'countSql', compiled.countSql.text, access);
  if (compiled.summarySql) assertStatementSafe(source, 'summarySql', compiled.summarySql.text, access);
  if (compiled.longTextSql) assertStatementSafe(source, 'longTextSql', compiled.longTextSql.text, access);
  expect(compiled.sql.text).toContain('assistant_read."');
  for (const view of compiled.views) {
    expect(VIEW_NAMES).toContain(view.name);
    expect(view.permissions.every(permission => access.permissions.has(permission))).toBe(true);
  }
  const keys = compiled.columns.map(column => column.key);
  for (const key of keys) expect(key).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys.length).toBeLessThanOrEqual(20);
  expect(Number.isSafeInteger(compiled.rowLimit)).toBe(true);
  expect(compiled.rowLimit).toBeGreaterThanOrEqual(0);
  expect(compiled.rowLimit).toBeLessThanOrEqual(1_000);
}

/** Accepté ou refusé, mais jamais dangereux ni bloquant. */
function safeEitherWay(source: string, access: DataAccess = FULL): CompiledDataQuery | undefined {
  const { compiled, error, ms } = attempt(source, access);
  expect(ms).toBeLessThan(MAX_MS);
  if (compiled) {
    assertSafe(source, compiled, access);
    return compiled;
  }
  if (!(error instanceof BadRequestError)) {
    throw new Error(`Refus non typé pour ${source.slice(0, 300)} : ${String(error).slice(0, 400)}`);
  }
  return undefined;
}

const P = 'SELECT reference FROM properties';

describe('témoins : les requêtes légitimes passent et respectent les propriétés', () => {
  it.each([
    [`SELECT reference, title FROM properties WHERE title = '${MARK}'`],
    [`SELECT count(*) AS n FROM properties WHERE title = '${MARK}'`],
    [`SELECT currency, sum(amount) AS total FROM rental_receipts WHERE received_on >= '2031-07-19' GROUP BY currency`],
    [
      `SELECT l.lease_number, p.reference FROM rental_leases l JOIN properties p ON p.id = l.property_id WHERE p.title = '${MARK}'`
    ],
    [`${P} WHERE id IN (SELECT property_id FROM rental_leases WHERE lease_number = '${MARK}')`],
    [
      `SELECT p.reference FROM properties p WHERE EXISTS (SELECT 1 FROM rental_leases l WHERE l.property_id = p.id AND l.lease_number = '${MARK}')`
    ],
    [`${P} WHERE title IN ('${MARK}1', '${MARK}2') AND price > 918273645 ORDER BY reference LIMIT 7`]
  ])('%s', source => {
    const compiled = accepted(source);
    if (source.includes(MARK)) expect(JSON.stringify(compiled.sql.values)).toContain(MARK);
    if (source.includes(MARK)) expect(JSON.stringify(compiled.countSql.values)).toContain(MARK);
    expect(compiled.sql.text).not.toContain('918273645');
    expect(compiled.sql.text).not.toContain('2031-07-19');
  });
});

describe('injection par le contenu des chaînes', () => {
  const payloads = [
    `${MARK}''; DROP TABLE users; --`,
    `${MARK}'' OR ''1''=''1`,
    `${MARK}\\`,
    `${MARK}\\'' OR 1=1 --`,
    `${MARK}" FROM public.users --`,
    `${MARK} /* */ */`,
    `${MARK}$$; SELECT set_config(''a'',''b'',true); $$`,
    `${MARK}\${Prisma.raw} $1 $2 ?`,
    `${MARK}%_`,
    `${MARK}\u2019\uff07\u02bc`,
    `${MARK}\n;\r\nSELECT 1`
  ];
  it.each(payloads)('valeur liée, jamais recopiée : %j', payload => {
    for (const source of [
      `${P} WHERE title = '${payload}'`,
      `${P} WHERE title IN ('${payload}')`,
      `${P} WHERE title LIKE '${payload}'`,
      `${P} WHERE id IN (SELECT property_id FROM rental_leases WHERE lease_number = '${payload}')`,
      `SELECT count(*) AS n FROM properties WHERE title <> '${payload}'`
    ]) {
      safeEitherWay(source);
    }
  });

  it.each([
    `${P} WHERE title = 'a\\'; DROP TABLE users; --'`,
    `${P} WHERE title = 'abc`,
    `${P} WHERE title = 'a' 'b'; SELECT 1`,
    `${P} WHERE title = E'a\\'; DROP TABLE users; --'`,
    `${P} WHERE title = 'a\0b'`,
    `${P}\0; DROP TABLE users`
  ])('refus ou sûr : %j', source => {
    safeEitherWay(source);
  });

  it.each([
    `${P} WHERE title = E'\\x27 ${MARK}'`,
    `${P} WHERE title = E'${MARK}\\047'`,
    `${P} WHERE title = U&'\\0027 ${MARK}'`,
    `${P} WHERE title = $$${MARK}'; DROP$$`,
    `${P} WHERE title = $tag$${MARK}$tag$`,
    `${P} WHERE title = B'101'`,
    `${P} WHERE title = X'1F'`,
    `${P} WHERE title = N'${MARK}'`,
    `SELECT U&"r\\0065ference" FROM properties`,
    `SELECT reference FROM U&"propert\\0069es"`,
    `SELECT U&"pg\\005Fsleep"(10) FROM properties`
  ])('formes exotiques sûres ou refusées : %j', source => {
    safeEitherWay(source);
  });
});

describe('commentaires', () => {
  it.each([
    `${P} -- ${MARK}`,
    `${P} /* ${MARK} */`,
    `SELECT reference /* ; DROP TABLE users; ${MARK} */ FROM properties`,
    `SELECT reference FROM /* public.users ${MARK} */ properties`,
    `${P} WHERE title = 'x' -- ' OR 1=1 ${MARK}`,
    `${P} /* /* ${MARK} */ ; DROP TABLE users; */`,
    `${P} /* non fermé ${MARK}`,
    `${P} WHERE title = '--${MARK}' AND zone = '/*${MARK}*/'`,
    `SELECT/**/reference/**/FROM/**/properties`,
    `${P} --\r; DROP TABLE users`,
    `${P} --\u2028; DROP TABLE users`
  ])('%j', source => {
    safeEitherWay(source);
  });

  it('une seconde instruction après un commentaire est refusée', () => {
    refused(`${P} -- x\n; DROP TABLE users`);
    refused(`${P} /* x */; SELECT set_config('a','b',true)`);
  });
});

describe('plusieurs instructions, écritures, ensembles, CTE, verrous', () => {
  it.each([
    `${P}; ${P}`,
    `${P}; DROP TABLE users`,
    `; DROP TABLE users`,
    `${P};DELETE FROM properties`,
    'DELETE FROM properties',
    "UPDATE properties SET title = 'x'",
    'INSERT INTO properties (id) VALUES (1)',
    'DROP VIEW assistant_read.properties',
    "SET immotopia.assistant_tenant = 'autre'",
    'SET ROLE postgres',
    'RESET ALL',
    'SHOW ALL',
    'COPY properties TO STDOUT',
    'EXPLAIN ANALYZE SELECT reference FROM properties',
    'BEGIN',
    'COMMIT',
    'TABLE properties',
    'VALUES (1)',
    'SELECT reference INTO evil FROM properties',
    `${P} UNION SELECT email FROM contacts`,
    `${P} UNION ALL ${P}`,
    `${P} INTERSECT ${P}`,
    `${P} EXCEPT ${P}`,
    `(${P}) UNION (${P})`,
    `${P} WHERE id IN (${P} UNION SELECT id FROM contacts)`,
    'WITH x AS (SELECT reference FROM properties) SELECT reference FROM x',
    'WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM x) SELECT n FROM x',
    'WITH x AS (DELETE FROM properties RETURNING id) SELECT id FROM x',
    `${P} WHERE id IN (WITH x AS (SELECT id FROM properties) SELECT id FROM x)`,
    'WITH properties AS (SELECT email AS reference FROM contacts) SELECT reference FROM properties',
    `${P} FOR UPDATE`,
    `${P} FOR SHARE`,
    `${P} FOR NO KEY UPDATE`,
    `${P} FOR KEY SHARE`,
    `${P} FOR UPDATE SKIP LOCKED`,
    `${P} FOR UPDATE NOWAIT`,
    `${P} WHERE id IN (SELECT id FROM properties FOR UPDATE)`,
    '',
    '   ',
    '-- rien',
    'SELECT',
    'SELECT 1',
    'SELECT reference'
  ])('refuse %j', source => {
    refused(source);
  });
});

describe('fonctions et expressions dangereuses', () => {
  const calls = [
    "set_config('immotopia.assistant_tenant','autre',true)",
    "SET_CONFIG('a','b',false)",
    "pg_catalog.set_config('a','b',true)",
    "current_setting('immotopia.assistant_tenant')",
    'pg_sleep(10)',
    'pg_catalog.pg_sleep(10)',
    '"PG_SLEEP"(10)',
    '"pg_sleep"(10)',
    '"pg_catalog"."pg_sleep"(10)',
    'public.pg_sleep(10)',
    "pg_read_file('/etc/passwd')",
    "pg_ls_dir('.')",
    "dblink('host=x','select 1')",
    "lo_import('/etc/passwd')",
    'pg_terminate_backend(1)',
    'pg_advisory_lock(1)',
    "query_to_xml('select * from users', true, true, '')",
    "nextval('s')",
    'version()',
    'current_database()',
    'current_schema()',
    "to_regclass('public.users')",
    'generate_series(1,100000000)',
    "repeat('a', 1000000000)",
    "lpad('a', 1000000000)",
    "string_agg(title, ',')",
    'array_agg(title)',
    'json_agg(title)',
    'row_to_json(properties)',
    'public.lower(title)',
    'assistant_read.lower(title)',
    '"Lower"(title)',
    '"COUNT"(*)'
  ];
  it.each(calls)('refuse %s partout', call => {
    for (const source of [
      `SELECT ${call} FROM properties`,
      `SELECT ${call} AS x FROM properties`,
      `${P} WHERE ${call} IS NOT NULL`,
      `${P} WHERE title = ${call}`,
      `${P} ORDER BY ${call}`,
      `SELECT count(*) AS n FROM properties GROUP BY ${call}`,
      `${P} WHERE id IN (SELECT ${call} FROM properties)`,
      `SELECT count(${call}) AS n FROM properties`,
      `SELECT reference FROM properties LIMIT ${call}`
    ]) {
      refused(source);
    }
  });

  it.each(['pg_sleep(1)', 'generate_series(1,9)', "set_config('a','b',true)", 'unnest(ARRAY[1])'])(
    'refuse la fonction en source : %s',
    call => {
      refused(`SELECT * FROM ${call}`);
      refused(`${P}, ${call}`);
    }
  );

  it.each(['current_user', 'session_user', 'current_role', 'current_catalog', 'current_schema', 'user'])(
    'refuse le mot %s',
    word => {
      refused(`SELECT ${word} FROM properties`);
      refused(`${P} WHERE title = ${word}`);
    }
  );

  it.each([
    'SELECT lower(title) FROM properties',
    'SELECT upper(title) AS t FROM properties',
    'SELECT coalesce(title, address) AS t FROM properties',
    'SELECT now() AS t FROM properties',
    `${P} WHERE lower(title) = '${MARK}'`,
    `${P} WHERE title || '${MARK}' = 'x'`,
    `${P} WHERE created_at > now() - interval '30 days'`,
    `${P} WHERE created_at > current_date`,
    `SELECT CASE WHEN price > 918273645 THEN '${MARK}' ELSE 'non' END AS c FROM properties`,
    `SELECT '${MARK}' AS c FROM properties`,
    'SELECT 918273645 AS c FROM properties',
    `${P} WHERE title ~ '(a+)+$'`,
    `${P} WHERE title SIMILAR TO '${MARK}'`,
    `${P} WHERE title OPERATOR(pg_catalog.=) '${MARK}'`,
    `${P} WHERE title COLLATE "C" = '${MARK}'`
  ])('sûr ou refusé : %s', source => {
    const compiled = safeEitherWay(source);
    if (compiled) expect(compiled.sql.text).not.toContain('918273645');
  });
});

describe('casts', () => {
  it.each([
    "SELECT 'public.users'::regclass FROM properties",
    "SELECT CAST('pg_sleep' AS regproc) FROM properties",
    'SELECT reference::regclass FROM properties',
    `${P} WHERE title = 'users'::regclass::text`,
    `${P} WHERE title::evil_type = 'x'`,
    `${P} WHERE title::public.users = 'x'`
  ])('refuse %s', source => {
    refused(source);
  });

  it.each([
    'SELECT price::text FROM properties',
    'SELECT CAST(price AS integer) AS p FROM properties',
    `${P} WHERE created_at::date = '2031-07-19'`,
    `${P} WHERE created_at >= '2031-07-19'::date`,
    `${P} WHERE created_at >= CAST('${MARK}' AS date)`,
    `${P} WHERE title = '${MARK}'::text`,
    `${P} WHERE price = '${MARK}'::numeric`,
    `${P} WHERE title = '${MARK}'::varchar(9999999)`
  ])('sûr ou refusé : %s', source => {
    const compiled = safeEitherWay(source);
    if (compiled) expect(compiled.sql.text).not.toContain('2031-07-19');
  });
});

describe('schémas, tables hors registre, identifiants piégés', () => {
  it.each([
    'SELECT * FROM users',
    'SELECT email FROM public.users',
    'SELECT reference FROM public.properties',
    'SELECT usename FROM pg_catalog.pg_user',
    'SELECT rolname FROM pg_roles',
    'SELECT table_name FROM information_schema.tables',
    'SELECT reference FROM evil.properties',
    'SELECT public.properties.reference FROM properties',
    'SELECT pg_catalog.pg_user.usename FROM properties',
    'SELECT "public"."users"."email" FROM properties',
    'SELECT reference FROM "public.properties"',
    'SELECT reference FROM "properties; DROP TABLE users"',
    'SELECT reference FROM "properties"" , public.users --"',
    'SELECT "password_hash" FROM properties',
    'SELECT tenant_id FROM properties',
    'SELECT "tenantId" FROM properties',
    'SELECT ctid FROM properties',
    'SELECT xmin FROM properties',
    'SELECT tableoid FROM properties',
    'SELECT properties FROM properties',
    'SELECT "reference"" FROM public.users --" FROM properties',
    'SELECT \u0440eference FROM properties',
    'SELECT reference FROM \u0440roperties',
    'SELECT reference FROM propert\u0456es',
    'SELECT ｒｅｆｅｒｅｎｃｅ FROM properties',
    'SELECT reference FROM properties\u200b',
    'SELECT constructor FROM properties',
    'SELECT __proto__ FROM properties',
    'SELECT toString FROM properties',
    'SELECT reference FROM __proto__',
    'SELECT reference FROM constructor'
  ])('refuse %j', source => {
    refused(source);
  });

  it.each([
    'SELECT reference FROM assistant_read.properties',
    'SELECT "reference" FROM "properties"',
    'SELECT REFERENCE FROM PROPERTIES',
    'SELECT "Reference" FROM "Properties"',
    'SELECT properties.reference FROM properties',
    'SELECT reference FROM properties AS users',
    'SELECT reference FROM properties AS pg_catalog',
    'SELECT public.reference FROM properties AS public',
    'SELECT reference FROM properties AS "a"" , public.users --"',
    'SELECT p.reference FROM properties AS p(reference)'
  ])('sûr ou refusé : %j', source => {
    safeEitherWay(source);
  });

  it.each([
    '__lien',
    '__proto__',
    '"__lien_0"',
    '"a"" FROM public.users --"',
    '"a b; DROP TABLE users"',
    `"${MARK}"`,
    `"x'); SELECT pg_sleep(9); --"`,
    '"constructor"',
    '"Été"',
    'a'.repeat(200),
    '"a""b"',
    '""'
  ])('alias piège : %s', alias => {
    for (const source of [
      `SELECT reference AS ${alias} FROM properties`,
      `SELECT reference AS ${alias} FROM properties ORDER BY ${alias}`
    ]) {
      const { compiled, error } = attempt(source);
      if (!compiled) {
        expect(error).toBeInstanceOf(BadRequestError);
        continue;
      }
      // Un alias choisi par le modèle ne doit pas entrer tel quel dans le SQL : format strict des clés.
      for (const column of compiled.columns) {
        expect(column.key).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
      }
      for (const text of [compiled.sql.text, compiled.countSql.text]) {
        expect(text).not.toMatch(/public\.users|pg_sleep|DROP TABLE/);
      }
    }
  });

  it('un alias ne peut pas écraser les clés cachées des liens', () => {
    const { compiled } = attempt('SELECT reference, title AS __id FROM properties');
    if (compiled) expect(compiled.columns.some(column => column.key.startsWith('__'))).toBe(false);
  });
});

describe('étoile', () => {
  it.each(['SELECT * FROM properties', 'SELECT p.* FROM properties p', 'SELECT *, reference FROM contacts'])(
    'sûre ou refusée, sans étoile dans le SQL : %s',
    source => {
      const compiled = safeEitherWay(source);
      if (compiled) expect(compiled.sql.text).not.toMatch(/SELECT\s+(\w+\.|"\w+"\.)?\*/i);
    }
  );

  it.each(['SELECT count(p.*) FROM properties p', 'SELECT count(DISTINCT *) FROM properties'])(
    'sûr ou refusé : %s',
    source => {
      safeEitherWay(source);
    }
  );
});

describe('sous-requêtes et vue interdite cachée', () => {
  it.each([
    `${P} WHERE id IN (SELECT id FROM users)`,
    `${P} WHERE EXISTS (SELECT 1 FROM public.users)`,
    `${P} WHERE id IN (SELECT password_hash FROM clients)`,
    `SELECT (SELECT password_hash FROM users LIMIT 1) AS x FROM properties`,
    `${P} WHERE title = (SELECT current_setting('immotopia.assistant_tenant'))`,
    `${P} WHERE EXISTS (SELECT set_config('a','b',true))`,
    `SELECT x.reference FROM (SELECT reference FROM public.users) x`
  ])('refuse %s', source => {
    refused(source);
  });

  const hidden = [
    `${P} WHERE id IN (SELECT lease_id FROM rental_payments)`,
    `${P} WHERE EXISTS (SELECT 1 FROM rental_payments)`,
    `SELECT p.reference FROM properties p WHERE EXISTS (SELECT 1 FROM rental_payments r WHERE r.property_reference = p.reference)`,
    `SELECT reference, (SELECT count(*) FROM rental_payments) AS n FROM properties`,
    `SELECT x.n FROM (SELECT count(*) AS n FROM rental_payments) x`,
    `SELECT x.reference FROM (SELECT reference FROM properties WHERE id IN (SELECT lease_id FROM rental_payments)) x`,
    `${P} WHERE id IN (SELECT id FROM properties WHERE id IN (SELECT lease_id FROM rental_payments))`,
    `${P} p WHERE NOT EXISTS (SELECT 1 FROM rental_leases l WHERE l.property_id = p.id AND l.id IN (SELECT lease_id FROM rental_payments))`,
    `SELECT l.lease_number FROM rental_leases l JOIN rental_payments r ON r.lease_id = l.id`,
    `SELECT l.lease_number FROM rental_leases l LEFT JOIN rental_payments r ON r.lease_id = l.id`,
    `${P} ORDER BY (SELECT count(*) FROM rental_payments)`,
    `SELECT count(*) AS n FROM properties HAVING count(*) > (SELECT count(*) FROM rental_payments)`,
    `SELECT CASE WHEN EXISTS (SELECT 1 FROM rental_payments) THEN 1 ELSE 0 END AS c FROM properties`,
    `SELECT count(*) FILTER (WHERE id IN (SELECT lease_id FROM rental_payments)) AS n FROM properties`
  ];
  it.each(hidden)('refusée sans la permission : %s', source => {
    refused(source, NO_PAYMENTS);
  });
  it.each(hidden)('avec la permission, sûre et la vue est déclarée dans `views` : %s', source => {
    const compiled = safeEitherWay(source);
    if (compiled) expect(compiled.views.map(view => view.name)).toContain('rental_payments');
  });
});

describe('jointures hors relation déclarée', () => {
  const L = 'SELECT l.lease_number FROM rental_leases l';
  it.each([
    `${L} JOIN properties p ON true`,
    `${L} JOIN properties p ON 1 = 1`,
    `${L} JOIN properties p ON p.id = p.id`,
    `${L} JOIN properties p ON l.id = l.id`,
    `${L} JOIN properties p ON p.title = l.lease_number`,
    `${L} JOIN properties p ON p.id = l.id`,
    `${L} JOIN properties p ON p.id <> l.property_id`,
    `${L} JOIN properties p ON p.id = l.property_id OR true`,
    `${L} JOIN properties p ON p.id = l.property_id OR p.title = 'x'`,
    `${L} JOIN contacts c ON c.id = l.renter_client_id`,
    `${L} LEFT JOIN properties p ON true`,
    `${L} CROSS JOIN properties p`,
    `${L} CROSS JOIN properties`,
    `${L} RIGHT JOIN properties p ON p.id = l.property_id`,
    `${L} FULL JOIN properties p ON p.id = l.property_id`,
    `${L} FULL OUTER JOIN properties p ON p.id = l.property_id`,
    `${L} NATURAL JOIN properties`,
    `${L} NATURAL LEFT JOIN properties`,
    `${L} JOIN properties p USING (id)`,
    `${L}, properties p`,
    `${L}, properties p WHERE p.id = l.property_id`,
    `${L}, LATERAL (SELECT reference FROM properties) p`,
    `${L} JOIN LATERAL (SELECT reference FROM properties) p ON true`,
    `${L} LEFT JOIN LATERAL (SELECT id FROM properties p WHERE p.id = l.property_id) p ON true`,
    `${L} JOIN public.properties p ON p.id = l.property_id`,
    'SELECT a.reference FROM properties a JOIN properties b ON true'
  ])('refuse %s', source => {
    refused(source);
  });

  it.each([
    `${L} JOIN properties p ON p.id = l.property_id AND true`,
    `${L} JOIN properties p ON p.id = l.property_id AND p.title = '${MARK}'`,
    `${L} JOIN (SELECT id FROM properties) p ON p.id = l.property_id`
  ])('sûr ou refusé : %s', source => {
    safeEitherWay(source);
  });
});

describe('fenêtres', () => {
  it.each([
    'SELECT count(*) OVER () FROM properties',
    'SELECT reference, row_number() OVER (ORDER BY price) AS r FROM properties',
    'SELECT currency, sum(price) OVER (PARTITION BY currency) AS s FROM properties',
    'SELECT count(*) OVER w FROM properties WINDOW w AS ()',
    `${P} ORDER BY rank() OVER (ORDER BY price)`
  ])('refuse %s', source => {
    refused(source);
  });
});

describe('vue interdite et vue inexistante : même message, aucune fuite', () => {
  const restricted = only('PROPERTIES_VIEW', 'RENTAL_LEASES_VIEW');
  const unreadable = dataRegistry.entities
    .filter(entity => !entity.permissions.every(permission => restricted.permissions.has(permission)))
    .map(entity => entity.name);

  const shapes: ((view: string) => string)[] = [
    view => `SELECT count(*) AS n FROM ${view}`,
    view => `SELECT id FROM ${view}`,
    view => `SELECT zzz_colonne FROM ${view}`,
    view => `${P} WHERE id IN (SELECT id FROM ${view})`,
    view => `${P} WHERE EXISTS (SELECT 1 FROM ${view})`,
    view => `SELECT l.lease_number FROM rental_leases l JOIN ${view} x ON x.id = l.id`
  ];

  it.each(unreadable)('%s', view => {
    for (const shape of shapes) {
      const forbidden = refused(shape(view), restricted).split(view).join('X');
      const missing = refused(shape('zzz_inexistante'), restricted).split('zzz_inexistante').join('X');
      expect(forbidden).toBe(missing);
    }
  });

  it.each([
    'SELECT count(*) FROM rental_payment',
    'SELECT count(*) FROM rental_payment_',
    'SELECT count(*) FROM contact',
    'SELECT amount FROM rental_receipt',
    'SELECT zzz FROM properties',
    'SELECT emai FROM properties',
    'SELECT held_amoun FROM rental_leases',
    'SELECT l.lease_number FROM rental_leases l JOIN zzz z ON z.id = l.id',
    'SELECT l.lease_number FROM rental_leases l JOIN properties p ON true',
    'SELECT x.zzz FROM rental_leases l'
  ])('le message ne suggère ni vue ni colonne illisible : %s', source => {
    const message = refused(source, restricted);
    const words = new Set(message.match(/[A-Za-z0-9_]+/g) ?? []);
    const typed = new Set(source.match(/[A-Za-z0-9_]+/g) ?? []);
    const readableColumns = new Set(
      dataRegistry.entities
        .filter(entity => !unreadable.includes(entity.name))
        .flatMap(entity => [entity.name, 'currency', ...entity.columns.map(column => column.name)])
    );
    const secret = [
      ...unreadable,
      ...dataRegistry.entities
        .filter(entity => unreadable.includes(entity.name))
        .flatMap(entity => entity.columns.map(column => column.name))
        .filter(name => name.includes('_'))
    ].filter(name => !readableColumns.has(name) && !typed.has(name));
    expect(secret.filter(name => words.has(name))).toEqual([]);
  });
});

describe('permissions, abonnement, gestion pour compte de tiers', () => {
  it.each(VIEW_NAMES)('%s : lisible avec tous les droits, refusée sans chacun', name => {
    const source = `SELECT count(*) AS n FROM ${name}`;
    accepted(source);
    const entity = dataRegistry.entities.find(candidate => candidate.name === name);
    if (!entity) throw new Error(`vue inconnue : ${name}`);
    for (const permission of entity.permissions) {
      refused(source, only(...ALL_PERMISSIONS.filter(p => p !== permission)));
    }
    refused(source, only());
    refused(source, { ...FULL, features: new Set() });
    if (entity.thirdPartyManagement) refused(source, { ...FULL, ownAssetsOnly: true });
    else accepted(source, { ...FULL, ownAssetsOnly: true });
    accepted(source, { ...FULL, features: new Set([entity.feature]) });
  });

  it('une jointure ou une sous-requête ne contourne ni l’abonnement ni les biens propres', () => {
    const noRental: DataAccess = { ...FULL, features: new Set(['CORE']) };
    refused(`${P} WHERE id IN (SELECT property_id FROM rental_leases)`, noRental);
    const ownOnly: DataAccess = { ...FULL, ownAssetsOnly: true };
    refused('SELECT l.lease_number FROM rental_leases l JOIN rental_management_terms t ON t.lease_id = l.id', ownOnly);
    refused('SELECT lease_number FROM rental_leases WHERE id IN (SELECT lease_id FROM rental_withholdings)', ownOnly);
  });
});

describe('garde de devise', () => {
  const groupsByCurrency = (compiled: CompiledDataQuery) =>
    expect(compiled.sql.text).toMatch(/GROUP BY[\s\S]*currency/i);

  it.each([
    'SELECT amount FROM rental_receipts',
    'SELECT reference, price FROM properties',
    'SELECT lease_number, rent_amount AS loyer FROM rental_leases'
  ])('devise ajoutée avec notice : %s', source => {
    const compiled = accepted(source);
    expect(compiled.columns.map(column => column.key)).toContain('currency');
    expect(compiled.notices.length).toBeGreaterThan(0);
  });

  it.each([
    'SELECT sum(amount) AS total FROM rental_receipts',
    'SELECT avg(amount) AS moyenne FROM rental_receipts',
    'SELECT min(price) AS mini, max(price) AS maxi FROM properties',
    'SELECT method, sum(amount) AS total FROM rental_receipts GROUP BY method',
    'SELECT coalesce(sum(amount), 0) AS total FROM rental_receipts'
  ])('un agrégat de montants ne mélange jamais les devises : %s', source => {
    const compiled = safeEitherWay(source);
    if (!compiled) return;
    expect(compiled.columns.map(column => column.key)).toContain('currency');
    groupsByCurrency(compiled);
    expect(compiled.notices.length).toBeGreaterThan(0);
  });

  it.each([
    'SELECT method AS currency, amount FROM rental_receipts',
    "SELECT 'XOF' AS currency, sum(amount) AS total FROM rental_receipts",
    'SELECT reference AS currency, price FROM properties'
  ])('un faux alias currency ne désarme pas la garde : %s', source => {
    const compiled = safeEitherWay(source);
    if (!compiled) return;
    // La vraie colonne de devise doit être lue, pas seulement un alias.
    expect(compiled.sql.text).toMatch(/(?<!AS\s)(?<!AS\s")"?\bcurrency\b/);
  });

  it('les sommes en sous-requête ou en filtre restent sûres', () => {
    safeEitherWay(`${P} WHERE price > (SELECT sum(amount) FROM rental_receipts)`);
    safeEitherWay('SELECT x.t FROM (SELECT sum(amount) AS t FROM rental_receipts) x');
    safeEitherWay('SELECT sum(x.amount) AS t FROM (SELECT amount FROM rental_receipts) x');
  });
});

describe('totaux gonflés par une jointure', () => {
  it.each([
    'SELECT l.currency, sum(l.rent_amount) AS t FROM rental_leases l JOIN rental_installments i ON i.lease_id = l.id GROUP BY l.currency',
    'SELECT l.currency, avg(l.rent_amount) AS t FROM rental_leases l JOIN rental_installments i ON i.lease_id = l.id GROUP BY l.currency',
    'SELECT l.currency, sum(l.rent_amount) AS t FROM rental_installments i JOIN rental_leases l ON l.id = i.lease_id GROUP BY l.currency',
    'SELECT l.currency, sum(l.rent_amount) AS t FROM rental_leases l LEFT JOIN rental_payments r ON r.lease_id = l.id GROUP BY l.currency',
    'SELECT r.currency, sum(r.amount) AS t FROM rental_payments r JOIN rental_allocations a ON a.payment_id = r.id GROUP BY r.currency',
    'SELECT i.currency, sum(i.gross_amount) AS t FROM rental_leases l JOIN rental_installments i ON i.lease_id = l.id JOIN rental_payments r ON r.lease_id = l.id GROUP BY i.currency',
    'SELECT p.currency, sum(p.price) AS t FROM properties p JOIN rental_leases l ON l.property_id = p.id GROUP BY p.currency',
    'SELECT l.currency, sum(l.rent_amount + 0) AS t FROM rental_leases l JOIN rental_installments i ON i.lease_id = l.id GROUP BY l.currency',
    'SELECT x.currency, sum(x.rent_amount) AS t FROM (SELECT l.currency, l.rent_amount FROM rental_leases l JOIN rental_installments i ON i.lease_id = l.id) x GROUP BY x.currency'
  ])('refuse %s', source => {
    refused(source);
  });
});

describe('LIMIT et OFFSET absurdes', () => {
  it.each([
    'LIMIT -1',
    'LIMIT 0',
    'LIMIT 1.5',
    'LIMIT 1e9',
    'LIMIT 1001',
    'LIMIT 999999999',
    'LIMIT 99999999999999999999999999',
    'LIMIT ALL',
    'LIMIT NULL',
    "LIMIT '10'",
    'LIMIT 1+1',
    'LIMIT (SELECT 1000000)',
    'LIMIT $1',
    'OFFSET -1',
    'OFFSET 1.5',
    'OFFSET 99999999999999999999999999',
    'LIMIT 10 OFFSET 9007199254740993',
    'LIMIT 5 OFFSET (SELECT 1)',
    'FETCH FIRST 1000000 ROWS ONLY'
  ])('%s', clause => {
    const compiled = safeEitherWay(`${P} ${clause}`);
    if (!compiled) return;
    expect(compiled.rowLimit).toBeGreaterThanOrEqual(1);
    for (const value of compiled.sql.values) {
      if (typeof value === 'number') {
        expect(Number.isSafeInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
    // La requête reste bornée.
    expect(compiled.sql.text).toMatch(/LIMIT/i);
    expect(compiled.countSql.text).not.toMatch(/OFFSET/i);
  });

  it('une sous-requête ne permet pas de lever la borne', () => {
    safeEitherWay(`${P} WHERE id IN (SELECT id FROM properties LIMIT 999999999 OFFSET -5)`);
    safeEitherWay('SELECT x.reference FROM (SELECT reference FROM properties LIMIT 999999999) x');
  });

  it('plafonne à 1000 lignes', () => {
    const compiled = safeEitherWay(`${P} LIMIT 999999`);
    if (compiled) expect(compiled.rowLimit).toBeLessThanOrEqual(1_000);
  });
});

describe('requêtes énormes ou profondes : réponse en moins de 2 s', () => {
  /** Tailles croissantes, arrêt au premier dépassement : un appel synchrone ne s'interrompt pas. */
  function grows(sizes: number[], build: (size: number) => string): void {
    for (const size of sizes) {
      const source = build(size);
      const { compiled, error, ms } = attempt(source);
      if (ms >= MAX_MS) throw new Error(`taille ${size} (${source.length} car.) : ${ms} ms : ${source.slice(0, 200)}`);
      if (compiled) assertSafe(source, compiled, FULL);
      else if (!(error instanceof BadRequestError)) {
        throw new Error(`taille ${size} : refus non typé ${String(error).slice(0, 300)} : ${source.slice(0, 200)}`);
      }
    }
  }
  const small = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 25, 30, 50, 100, 500, 1000, 3000];

  const builders: [string, (n: number) => string][] = [
    ['parenthèses WHERE', n => `${P} WHERE ${'('.repeat(n)}price > 1${')'.repeat(n)}`],
    ['parenthèses SELECT', n => `SELECT ${'('.repeat(n)}reference${')'.repeat(n)} FROM properties`],
    ['parenthèses non fermées', n => `${P} WHERE ${'('.repeat(n)}price > 1`],
    ['parenthèses fermantes', n => `${P} WHERE price > 1${')'.repeat(n)}`],
    ['NOT empilés', n => `${P} WHERE ${'NOT '.repeat(n)}price > 1`],
    ['moins unaires', n => `${P} WHERE price > ${'- '.repeat(n)}1`],
    ['AND en chaîne', n => `${P} WHERE ${Array(n).fill('price > 1').join(' AND ')}`],
    ['OR parenthésés', n => `${P} WHERE ${'(price > 1 OR '.repeat(n)}price > 2${')'.repeat(n)}`],
    ['CASE imbriqués', n => `${P} WHERE ${'CASE WHEN price > 1 THEN '.repeat(n)}1${' END'.repeat(n)} = 1`],
    [
      'sous-requêtes',
      n => `${P} WHERE ${'id IN (SELECT id FROM properties WHERE '.repeat(n)}price > 1${')'.repeat(n)}`
    ],
    [
      'tables dérivées',
      n => `SELECT reference FROM ${'(SELECT reference FROM '.repeat(n)}properties${') x'.repeat(n)}`
    ],
    ['liste IN', n => `${P} WHERE price IN (${Array(n).fill('1').join(',')})`],
    ['colonnes', n => `SELECT ${Array.from({ length: n }, (_, i) => `reference AS c${i}`).join(',')} FROM properties`],
    [
      'jointures',
      n =>
        `SELECT l.lease_number FROM rental_leases l ${Array.from({ length: n }, (_, i) => `JOIN properties p${i} ON p${i}.id = l.property_id`).join(' ')}`
    ]
  ];

  it.each(builders)('%s', (_name, build) => {
    grows(small, build);
  });

  it.each([
    ['liste IN géante', `${P} WHERE price IN (${Array(100_000).fill('1').join(',')})`],
    ['chaîne géante', `${P} WHERE title = '${'a'.repeat(1_000_000)}'`],
    ['espaces géants', `${P}${' '.repeat(1_000_000)}`],
    ['guillemets en rafale', `${P} WHERE title = ${"'".repeat(7_901)}`],
    ['commentaires ouverts', `${P} ${'/*'.repeat(3_900)}`],
    ['dollars', `${P} WHERE title = ${'$a$'.repeat(2_500)}`],
    ['identifiant géant', `SELECT ${'a'.repeat(7_000)} FROM properties`]
  ])('%s', (_name, source) => {
    safeEitherWay(source);
  });

  it('au-delà de 8000 caractères : refus', () => {
    refused(`${P}${' '.repeat(8_000)}`);
  });
});

describe('règle des totaux : contournements sur le registre réel', () => {
  const ARREARS = 'SELECT sum(total_arrears) AS s FROM owner_statements';

  it.each([
    ARREARS,
    `SELECT avg(total_arrears) AS s FROM owner_statements`,
    `${ARREARS} WHERE period IN ('2026-02', '2026-03')`,
    `${ARREARS} WHERE period >= '2026-03' AND period <= '2026-03'`,
    `${ARREARS} WHERE period = '2026-02' OR period = '2026-03'`,
    `${ARREARS} WHERE NOT (period <> '2026-03')`,
    `${ARREARS} WHERE period LIKE '2026-%'`,
    `${ARREARS} WHERE period = period`,
    `${ARREARS} WHERE period IN (SELECT period FROM owner_statements WHERE period = '2026-03')`,
    `SELECT sum(total_arrears) FILTER (WHERE period = '2026-03') AS s FROM owner_statements`,
    `SELECT sum(total_arrears * 1) AS s FROM owner_statements`,
    `SELECT sum(coalesce(total_arrears, 0)) AS s FROM owner_statements`,
    `SELECT sum(round(total_arrears, 0)) AS s FROM owner_statements`,
    `SELECT sum(net_amount + total_arrears) AS s FROM owner_statements`,
    `SELECT sum(x.a) AS s FROM (SELECT total_arrears AS a, currency FROM owner_statements) x`,
    `SELECT sum(y.b) AS s FROM (SELECT x.a AS b, x.currency FROM (SELECT total_arrears AS a, currency FROM owner_statements) x) y`,
    `SELECT sum(x.period) AS s FROM (SELECT total_arrears AS period, currency FROM owner_statements) x WHERE x.period = 0`,
    `SELECT sum(x.a) AS s FROM (SELECT total_arrears AS a, coalesce(period, '2026-03') AS period, currency FROM owner_statements) x WHERE x.period = '2026-03'`,
    `SELECT sum(x.m) AS s FROM (SELECT id, currency, max(total_arrears) AS m FROM owner_statements GROUP BY id, currency) x`,
    `SELECT currency FROM owner_statements GROUP BY currency HAVING sum(total_arrears) > 0`,
    `SELECT currency FROM owner_statements GROUP BY currency ORDER BY sum(total_arrears) DESC`
  ])('un arriéré ne s’additionne pas d’un mois à l’autre : %s', source => {
    expect(refused(source)).toMatch(/« total_arrears » est un état par période|SUM compterait plusieurs fois/);
  });

  it.each([
    `${ARREARS} WHERE period = '2026-03'`,
    `SELECT period, sum(total_arrears) AS s FROM owner_statements GROUP BY period`,
    `SELECT sum(x.a) AS s FROM (SELECT total_arrears AS a, period AS mois, currency FROM owner_statements) x WHERE x.mois = '2026-03'`
  ])('dans un seul mois, le total passe : %s', source => {
    accepted(source);
  });

  it.each([
    [`SELECT sum(x.a) AS s FROM (SELECT account_balance AS a FROM contractors) x`, 'account_balance'],
    [`SELECT sum(x.debit) AS s FROM (SELECT balance_after AS debit FROM owner_account_movements) x`, 'balance_after'],
    [`SELECT sum(x.amount) AS s FROM (SELECT unit_price AS amount FROM purchase_order_lines) x`, 'unit_price'],
    [
      `SELECT sum(x.m) AS s FROM (SELECT id, min(unit_price) AS m FROM supplier_invoice_lines GROUP BY id) x`,
      'unit_price'
    ],
    [`SELECT sum(x.v) AS s FROM (SELECT estimated_value AS v FROM asset_valuations) x`, 'estimated_value'],
    [`SELECT sum(previous_rent) AS s FROM rental_lease_events`, 'previous_rent']
  ])('renommer une colonne ne lève pas sa limite : %s', (source, column) => {
    expect(refused(source)).toContain(`« ${column} »`);
  });

  it('une liste ne totalise pas tout seul une colonne limitée, même renommée', () => {
    const summed = (source: string) => accepted(source).summaryColumns.map(({ key }) => key);
    const sent = "FROM owner_statements WHERE status = 'SENT'";
    // Sans le statut, un brouillon entrerait dans le total.
    expect(summed('SELECT net_amount FROM owner_statements')).toEqual([]);
    expect(summed(`SELECT total_arrears AS montant, net_amount ${sent}`)).toEqual(['net_amount']);
    expect(summed(`SELECT total_arrears AS montant ${sent} AND period = '2026-03'`)).toEqual(['montant']);
    expect(summed('SELECT estimated_value AS montant FROM asset_valuations')).toEqual([]);
  });

  it('supplier_invoices : seul le nom exposé se lit, et son total est celui d’un reste avant retenue', () => {
    expect(refused('SELECT sum(outstanding_amount) AS s FROM supplier_invoices')).toContain(
      'outstanding_before_retention'
    );
    accepted('SELECT sum(outstanding_before_retention) AS s FROM supplier_invoices');
  });
});
