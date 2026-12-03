/**
 * A3-D1 : la lecture du compte par le propriétaire relance une synchronisation
 * complète. (a) un conflit d'unicité d'une course est traité comme « déjà
 * synchronisé » (une relecture, pas d'erreur) ; (b) la route a son limiteur,
 * par utilisateur.
 */
import { Prisma } from '@prisma/client';
import express from 'express';
import request from 'supertest';

const findFirst = jest.fn();
jest.mock('../../src/utils/database', () => ({
  prisma: { tenantClient: { findFirst: (...args: unknown[]) => findFirst(...args) } }
}));
jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    const userId = req.header('x-test-user');
    if (userId) req.user = { userId };
    next();
  }
}));
jest.mock('../../src/middleware/tenant-middleware', () => ({ requireTenantAccess: (_q: any, _r: any, n: any) => n() }));
jest.mock('../../src/middleware/rbac-middleware', () => ({
  requirePermission: () => (_q: any, _r: any, n: any) => n()
}));
jest.mock('../../src/middleware/owner-portal-access', () => ({
  requireOwnerPortalAccess: (_q: any, _r: any, n: any) => n()
}));
jest.mock('../../src/services/own-assets-barrier-service', () => ({
  requireThirdPartyAllowed: () => (_q: any, _r: any, n: any) => n()
}));
jest.mock('../../src/controllers/owner-account-controller', () => ({
  createOwnerPayoutHandler: jest.fn(),
  getMyOwnerAccountHandler: (_req: any, res: any) => res.json({ success: true }),
  getOwnerAccountHandler: jest.fn(),
  listOwnerAccountsHandler: jest.fn(),
  voidOwnerPayoutHandler: jest.fn()
}));

import { retryOnUniqueConflict, syncOwnerAccount } from '../../src/lib/owner-account/sync';
import { ownerAccountPortalRouter } from '../../src/routes/owner-account-routes';

const p2002 = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });

describe('synchronisation concurrente du compte propriétaire', () => {
  beforeEach(() => findFirst.mockReset());

  it('relit une fois après un P2002 puis réussit', async () => {
    const run = jest.fn().mockRejectedValueOnce(p2002()).mockResolvedValueOnce('ok');
    await expect(retryOnUniqueConflict(run)).resolves.toBe('ok');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('remonte un P2002 persistant après un seul nouvel essai', async () => {
    const run = jest.fn().mockRejectedValue(p2002());
    await expect(retryOnUniqueConflict(run)).rejects.toMatchObject({ code: 'P2002' });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('ne relance pas une autre erreur', async () => {
    const run = jest.fn().mockRejectedValue(new Error('boom'));
    await expect(retryOnUniqueConflict(run)).rejects.toThrow('boom');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('syncOwnerAccount : premier essai en P2002, second essai qui aboutit', async () => {
    findFirst.mockRejectedValueOnce(p2002()).mockResolvedValueOnce(null); // 2e essai : propriétaire absent
    await expect(syncOwnerAccount('t1', 'o1')).rejects.toThrow('Proprietaire introuvable');
    expect(findFirst).toHaveBeenCalledTimes(2);
  });

  it('syncOwnerAccount : une autre erreur remonte sans nouvel essai', async () => {
    findFirst.mockRejectedValue(new Error('boom'));
    await expect(syncOwnerAccount('t1', 'o1')).rejects.toThrow('boom');
    expect(findFirst).toHaveBeenCalledTimes(1);
  });
});

describe('limiteur de GET /portal/owner/account', () => {
  const app = express().use('/portal/owner', ownerAccountPortalRouter);
  const get = (user: string) => request(app).get('/portal/owner/account').set('x-test-user', user);

  it('répond 429 au-delà de 30 lectures par minute, sans bloquer un autre utilisateur', async () => {
    for (let i = 0; i < 30; i++) expect((await get('u-limit')).status).toBe(200);
    const blocked = await get('u-limit');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      success: false,
      message: 'Trop de requêtes. Veuillez réessayer dans une minute.'
    });
    expect((await get('u-other')).status).toBe(200);
  });
});
