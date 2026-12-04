/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Garde Prisma : une clé unique composite (`tenant_id_notification_key`,
 * `userId_tenantId`) porte le champ d'agence dans un objet imbriqué. Le
 * `findUnique` est bien filtré par agence : la garde ne doit ni le signaler
 * (warn) ni le refuser (enforce). Constaté en staging et en production, où les
 * envois de 07:00 produisaient des centaines d'avertissements.
 */

export {};

type DmmfModel = { name: string; fields: Array<{ name: string }> };

const FAKE_SCHEMA: DmmfModel[] = [
  { name: 'Config', fields: [{ name: 'id' }, { name: 'tenant_id' }] },
  { name: 'Client', fields: [{ name: 'id' }, { name: 'tenantId' }] }
];

function load(mode: 'warn' | 'enforce') {
  let result: any;
  jest.isolateModules(() => {
    process.env.TENANT_GUARD_MODE = mode;
    jest.doMock('@prisma/client', () => ({ Prisma: { dmmf: { datamodel: { models: FAKE_SCHEMA } } } }));
    const tenantContext = require('../../src/utils/tenant-context');
    const errorMiddleware = require('../../src/middleware/error-middleware');
    const loggerModule = require('../../src/utils/logger');
    const extension = require('../../src/utils/prisma-tenant-guard-extension');
    result = {
      fn: extension.tenantGuardExtension.query.$allModels.$allOperations,
      runWithTenantContext: tenantContext.runWithTenantContext,
      AppError: errorMiddleware.AppError,
      logger: loggerModule.logger
    };
  });
  return result;
}

async function run(loaded: any, model: string, where: unknown, operation = 'findUnique') {
  const query = jest.fn(async () => null);
  const outcome = loaded.runWithTenantContext({ tenantId: 't1' }, () =>
    loaded.fn({ model, operation, args: { where }, query })
  );
  return { outcome, query };
}

afterEach(() => {
  delete process.env.TENANT_GUARD_MODE;
  jest.restoreAllMocks();
});

const CONFIG_OK = { tenant_id_notification_key: { tenant_id: 't1', notification_key: 'k' } };
const CLIENT_OK = { userId_tenantId: { userId: 'u1', tenantId: 't1' } };

describe('garde Prisma : clé unique composite', () => {
  it.each([
    ['tenant_id en milieu de nom', 'Config', CONFIG_OK],
    ['tenantId en fin de nom', 'Client', CLIENT_OK]
  ])('enforce : %s sur l’agence active passe', async (_label, model, where) => {
    const loaded = load('enforce');
    const { outcome, query } = await run(loaded, model, where);
    await expect(outcome).resolves.toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('warn : aucun avertissement pour une clé composite sur l’agence active', async () => {
    const loaded = load('warn');
    const warn = jest.spyOn(loaded.logger, 'warn').mockImplementation(() => loaded.logger);
    await (
      await run(loaded, 'Config', CONFIG_OK)
    ).outcome;
    await (
      await run(loaded, 'Client', CLIENT_OK)
    ).outcome;
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['tenant_id', 'Config', { tenant_id_notification_key: { tenant_id: 't2', notification_key: 'k' } }],
    ['tenantId', 'Client', { userId_tenantId: { userId: 'u1', tenantId: 't2' } }]
  ])('enforce : une clé composite sur une autre agence (%s) est refusée', async (_label, model, where) => {
    const loaded = load('enforce');
    jest.spyOn(loaded.logger, 'error').mockImplementation(() => loaded.logger);
    const { outcome, query } = await run(loaded, model, where);
    await expect(outcome).rejects.toBeInstanceOf(loaded.AppError);
    expect(query).not.toHaveBeenCalled();
  });

  it('un objet imbriqué sans rapport avec le champ d’agence reste signalé', async () => {
    const loaded = load('warn');
    const warn = jest.spyOn(loaded.logger, 'warn').mockImplementation(() => loaded.logger);
    await (
      await run(loaded, 'Client', { owner: { tenantId: 't1' } })
    ).outcome;
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('sans filtre tenantId'), expect.anything());
  });

  it('une clé composite sans le champ d’agence reste signalée', async () => {
    const loaded = load('warn');
    const warn = jest.spyOn(loaded.logger, 'warn').mockImplementation(() => loaded.logger);
    await (
      await run(loaded, 'Client', { userId_tenantId: { userId: 'u1' } })
    ).outcome;
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('sans filtre tenantId'), expect.anything());
  });
});
