/**
 * Lecteur SQL de l'assistant : une seule nouvelle tentative, sur échec de
 * connexion survenu avant le début de la transaction. `PrismaClient` remplacé.
 */
const mockTransaction = jest.fn();

jest.mock('@prisma/client', () => ({
  Prisma: {},
  PrismaClient: jest.fn(() => ({ $transaction: (...a: unknown[]) => mockTransaction(...a) }))
}));
jest.mock('../../src/config/env', () => ({ env: { AI_ASSISTANT_SQL_URL: 'postgresql://lecteur.invalid/base' } }));
jest.mock('../../src/lib/ai/data-layer/registry', () => ({
  dataRegistry: { entities: [] },
  rowPermissionKeys: () => []
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import type { Prisma } from '@prisma/client';
import { readAssistantSql } from '../../src/lib/ai/assistant-sql-reader';

const sql = {} as Prisma.Sql;
const failure = (code: string, key = 'code') => Object.assign(new Error('echec simule'), { [key]: code });
type Body = (tx: unknown) => Promise<unknown>;

function tx(options: { safe?: boolean; queryError?: Error } = {}) {
  let call = 0;
  return {
    $executeRaw: jest.fn().mockResolvedValue(0),
    $queryRaw: jest.fn(async () => {
      call += 1;
      if (call === 1) return [{ safe: options.safe ?? true }];
      if (call === 2) return [];
      if (options.queryError) throw options.queryError;
      return [{ total: 1 }];
    })
  };
}

const opens = (options?: Parameters<typeof tx>[0]) => (body: Body) => body(tx(options));
/** L'ouverture échoue après `ms` : le corps n'est jamais appelé. */
const neverOpens =
  (error: Error, ms = 0) =>
  async () => {
    jest.setSystemTime(Date.now() + ms);
    throw error;
  };

const read = (signal = new AbortController().signal) => readAssistantSql('agence-a', sql, signal);

beforeEach(() => {
  jest.useFakeTimers();
  mockTransaction.mockReset();
});
afterEach(() => jest.useRealTimers());

it.each([
  ['P2028', 'code'],
  ['P1017', 'code'],
  ['P1001', 'errorCode']
])('retente une fois quand la connexion ne s’ouvre pas (%s)', async (code, key) => {
  mockTransaction.mockImplementationOnce(neverOpens(failure(code, key))).mockImplementationOnce(opens());
  await expect(read()).resolves.toEqual([{ total: 1 }]);
  expect(mockTransaction).toHaveBeenCalledTimes(2);
});

it('réduit le délai de la nouvelle tentative au temps restant', async () => {
  mockTransaction.mockImplementationOnce(neverOpens(failure('P2028'), 1_000)).mockImplementationOnce(opens());
  await read();
  expect(mockTransaction.mock.calls.map(call => call[1])).toEqual([
    { maxWait: 1_000, timeout: 5_000 },
    { maxWait: 1_000, timeout: 4_000 }
  ]);
});

it('ne retente pas quand le temps restant est insuffisant', async () => {
  mockTransaction.mockImplementation(neverOpens(failure('P1001'), 2_600));
  await expect(read()).rejects.toMatchObject({ statusCode: 503 });
  expect(mockTransaction).toHaveBeenCalledTimes(1);
});

it('ne retente qu’une fois', async () => {
  mockTransaction.mockImplementation(neverOpens(failure('P1001')));
  await expect(read()).rejects.toMatchObject({ statusCode: 503 });
  expect(mockTransaction).toHaveBeenCalledTimes(2);
});

it('ne retente pas sur une erreur qui n’est pas de connexion', async () => {
  mockTransaction.mockImplementation(neverOpens(failure('P2010')));
  await expect(read()).rejects.toMatchObject({ statusCode: 503 });
  expect(mockTransaction).toHaveBeenCalledTimes(1);
});

it.each([
  ['rôle non sûr', { safe: false }],
  ['erreur SQL', { queryError: failure('P2010') }],
  ['statement_timeout', { queryError: failure('57014') }],
  ['dépassement de transaction', { queryError: failure('P2028') }],
  ['connexion perdue en cours de lecture', { queryError: failure('P1017') }]
])('ne retente jamais une fois la transaction commencée : %s', async (_label, options) => {
  mockTransaction.mockImplementation(opens(options));
  await expect(read()).rejects.toMatchObject({ statusCode: 503 });
  expect(mockTransaction).toHaveBeenCalledTimes(1);
});

it('ne retente pas après un abandon', async () => {
  const controller = new AbortController();
  const reason = new Error('abandon demande');
  mockTransaction.mockImplementation(async () => {
    controller.abort(reason);
    throw failure('P1001');
  });
  await expect(read(controller.signal)).rejects.toBe(reason);
  expect(mockTransaction).toHaveBeenCalledTimes(1);
});

it('abandon pendant la lecture : la raison remonte, jamais l’erreur de la base', async () => {
  const controller = new AbortController();
  const reason = new Error('abandon demande');
  mockTransaction.mockImplementation(async (body: Body) => {
    const transaction = tx();
    transaction.$queryRaw.mockImplementation(async () => {
      controller.abort(reason);
      throw failure('P2010');
    });
    return body(transaction);
  });
  await expect(read(controller.signal)).rejects.toBe(reason);
});
