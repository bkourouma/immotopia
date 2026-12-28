import { Prisma } from '@prisma/client';

const queries: { text: string; values: unknown[] }[] = [];
let safe = true;
const record = (strings: TemplateStringsArray | Prisma.Sql, ...values: unknown[]) => {
  const text = Array.isArray(strings) ? strings.join('?') : (strings as Prisma.Sql).sql;
  queries.push({ text, values });
  return Promise.resolve(text.includes('AS safe') ? [{ safe }] : [{ total: 1 }]);
};
const transaction = jest.fn((run: (tx: unknown) => unknown) => run({ $executeRaw: record, $queryRaw: record }));

jest.mock('@prisma/client', () => {
  const actual = jest.requireActual('@prisma/client');
  return { ...actual, PrismaClient: jest.fn(() => ({ $transaction: transaction })) };
});
jest.mock('../../src/lib/ai/data-layer/registry', () => {
  const actual = jest.requireActual('../../src/lib/ai/data-layer/registry');
  return { ...actual, rowPermissionKeys: () => ['PATRIMOINE_PERSONAL_VIEW'] };
});

import { env } from '../../src/config/env';
import { readAssistantSql } from '../../src/lib/ai/assistant-sql-reader';
import { dataRegistry } from '../../src/lib/ai/data-layer/registry';

const sql = Prisma.sql`SELECT 1`;
const signal = new AbortController().signal;
const sessionValues = () => queries.find(query => query.text.includes('set_config'))?.values;
const before = env.AI_ASSISTANT_SQL_URL;

beforeEach(() => {
  queries.length = 0;
  safe = true;
  transaction.mockClear();
  env.AI_ASSISTANT_SQL_URL = 'postgresql://lecteur@127.0.0.1:1/essai';
});
afterAll(() => {
  env.AI_ASSISTANT_SQL_URL = before;
});

it('garde l’appel à trois arguments, sans aucun droit sur les lignes réservées', async () => {
  await expect(readAssistantSql('agence-a', sql, signal)).resolves.toEqual([{ total: 1 }]);
  expect(sessionValues()).toEqual(['agence-a', '', '']);
  const order = queries.map(query => query.text);
  expect(order[0]).toContain('READ ONLY');
  expect(order.findIndex(text => text.includes('AS safe'))).toBeLessThan(
    order.findIndex(text => text.includes('set_config'))
  );
  expect(order[order.length - 1]).toBe('SELECT 1');
});

it('ne transmet que les permissions de lignes déclarées dans le registre', async () => {
  await readAssistantSql('agence-a', sql, signal, {
    userId: 'u1',
    permissions: new Set(['PROPERTIES_VIEW', 'PATRIMOINE_PERSONAL_VIEW', 'x,PATRIMOINE_PERSONAL_VIEW'])
  });
  expect(sessionValues()).toEqual(['agence-a', 'u1', 'PATRIMOINE_PERSONAL_VIEW']);
});

it('n’autorise au rôle que les vues du registre', async () => {
  await readAssistantSql('agence-a', sql, signal);
  const check = queries.find(query => query.text.includes('AS safe'))!;
  expect(check.text).toContain("n.nspname = 'assistant_read' AND c.relname = ANY (?::text[]) AND c.relkind = 'v'");
  // Script de mise en service jamais lancé, ou oublié après une restauration : la lecture reste fermée.
  expect(check.text).toContain("NOT has_database_privilege(current_database(), 'TEMPORARY')");
  expect(check.values).toEqual([dataRegistry.entities.map(entity => entity.name)]);
});

it.each(['', '   ', undefined as unknown as string])(
  'refuse une agence vide (%j) sans ouvrir la base',
  async tenantId => {
    await expect(readAssistantSql(tenantId, sql, signal)).rejects.toMatchObject({ statusCode: 503 });
    expect(transaction).not.toHaveBeenCalled();
  }
);

it('n’exécute rien si le rôle a trop de droits', async () => {
  safe = false;
  await expect(readAssistantSql('agence-a', sql, signal)).rejects.toMatchObject({ statusCode: 503 });
  expect(queries.some(query => query.text === 'SELECT 1')).toBe(false);
  expect(sessionValues()).toBeUndefined();
});
