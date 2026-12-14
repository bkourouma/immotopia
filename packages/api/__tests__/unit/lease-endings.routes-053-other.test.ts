/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 0 : routeurs figés de legal-cases, documents de fin de bail,
 * calendrier/indicateurs et portails (locataire, propriétaire).
 *
 * Aucun démarrage de l'app, aucune base : on lit la pile des routeurs et on
 * appelle les handlers squelettes avec des objets simulés.
 */
import '../helpers/app-shims';
import type { Router } from 'express';
import { authenticate } from '../../src/middleware/auth-middleware';
import { requireTenantAccess } from '../../src/middleware/tenant-middleware';
import { requireTenantPortalAccess } from '../../src/middleware/tenant-portal-access';
import { requireOwnerPortalAccess } from '../../src/middleware/owner-portal-access';
import { tenantPortalNoticeLimiter } from '../../src/middleware/rate-limit-middleware';
import legalCasesRouter from '../../src/routes/legal-cases-routes';
import documentsRouter from '../../src/routes/lease-ending-documents-routes';
import insightsRouter from '../../src/routes/lease-endings-insights-routes';
import tenantPortalRouter from '../../src/routes/tenant-portal-lease-ending-routes';
import ownerPortalRouter from '../../src/routes/owner-portal-lease-ending-routes';

type Entry = { method: string; path: string; handles: any[]; layer: any };

function routesOf(router: Router): Entry[] {
  return (router as any).stack
    .filter((layer: any) => layer.route)
    .map((layer: any) => ({
      method: Object.keys(layer.route.methods)[0].toUpperCase(),
      path: layer.route.path as string,
      handles: layer.route.stack.map((s: any) => s.handle),
      layer
    }));
}

const R = '/tenants/:tenantId/rental';
const V = 'RENTAL_LITIGATION_VIEW';
const M = 'RENTAL_LITIGATION_MANAGE';
const INDEMNITY = ['RENTAL_LEASES_EDIT', 'RENTAL_INSTALLMENTS_GENERATE'];
const EARLY = ['RENTAL_LEASES_EDIT', 'PROPERTIES_EDIT'];

type Spec = [method: string, path: string, guard: string | string[]];

const LEGAL: Spec[] = [
  ['GET', '/legal-cases', V],
  ['POST', '/leases/:leaseId/legal-cases', M],
  ['GET', '/legal-cases/:caseId', V],
  ['PATCH', '/legal-cases/:caseId', M],
  ['PATCH', '/legal-cases/:caseId/steps/:stepCode', M],
  ['POST', '/legal-cases/:caseId/owner-consent', M],
  ['POST', '/legal-cases/:caseId/hearings', M],
  ['PATCH', '/legal-cases/:caseId/hearings/:hearingId', M],
  ['POST', '/legal-cases/:caseId/costs', M],
  ['PATCH', '/legal-cases/:caseId/costs/:costId', M],
  ['DELETE', '/legal-cases/:caseId/costs/:costId', M],
  ['POST', '/legal-cases/:caseId/close', M],
  ['GET', '/legal-cases/:caseId/journal', V],
  ['GET', '/legal-procedure-reference', V],
  ['POST', '/leases/:leaseId/payment-plans', M],
  ['GET', '/leases/:leaseId/payment-plans', V],
  ['PATCH', '/payment-plans/:planId', M],
  ['GET', '/legal-partners', V],
  ['POST', '/legal-partners', M],
  ['PATCH', '/legal-partners/:partnerId', M],
  ['POST', '/leases/:leaseId/occupancy-indemnity', INDEMNITY],
  ['DELETE', '/leases/:leaseId/occupancy-indemnity', INDEMNITY]
];
const DOCS: Spec[] = [
  ['POST', '/lease-ending-documents', 'RENTAL_DOCUMENTS_GENERATE'],
  ['POST', '/lease-ending-documents/bulk', 'RENTAL_DOCUMENTS_GENERATE'],
  ['GET', '/lease-ending-documents/types', 'RENTAL_DOCUMENTS_VIEW']
];
const INSIGHTS: Spec[] = [
  ['GET', '/lease-endings/calendar', 'RENTAL_LEASES_VIEW'],
  ['GET', '/lease-endings/calendar.ics', 'RENTAL_LEASES_VIEW'],
  ['GET', '/lease-endings/indicators', 'RENTAL_LEASES_VIEW'],
  ['POST', '/leases/:leaseId/early-relisting', EARLY],
  ['DELETE', '/leases/:leaseId/early-relisting', EARLY]
];
const TENANT_PORTAL: Array<[string, string]> = [
  ['GET', '/lease-ending'],
  ['POST', '/lease-ending/notice'],
  ['GET', '/lease-ending/documents/:documentId/download']
];
const OWNER_PORTAL: Array<[string, string]> = [
  ['GET', '/lease-endings'],
  ['POST', '/leases/:leaseId/instruction'],
  ['GET', '/legal-cases'],
  ['GET', '/legal-cases/:caseId'],
  ['POST', '/legal-cases/:caseId/consent'],
  ['GET', '/lease-ending/documents/:documentId/download']
];

/** Une route statique ne doit pas être captée par une route paramétrée déclarée avant. */
function expectNoShadowing(entries: Entry[]) {
  entries.forEach((later, i) => {
    const concrete = later.path.replace(/:[A-Za-z]+/g, 'x');
    for (const earlier of entries.slice(0, i)) {
      if (earlier.method !== later.method || earlier.path === later.path) continue;
      expect({ later: later.path, shadowedBy: earlier.path, hit: earlier.layer.regexp.test(concrete) }).toEqual({
        later: later.path,
        shadowedBy: earlier.path,
        hit: false
      });
    }
  });
}

async function callHandler(handler: any) {
  const next = jest.fn();
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn(), send: jest.fn() };
  await handler({ params: {}, query: {}, body: {} }, res, next);
  return { next, res };
}

async function expectNotImplemented(entries: Entry[]) {
  for (const entry of entries) {
    const handler = entry.handles[entry.handles.length - 1];
    const { next, res } = await callHandler(handler);
    expect(res.json).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    const err = next.mock.calls[0][0];
    expect({ route: `${entry.method} ${entry.path}`, status: err.statusCode, code: err.code }).toEqual({
      route: `${entry.method} ${entry.path}`,
      status: 501,
      code: 'NOT_IMPLEMENTED'
    });
  }
}

describe.each([
  ['legal-cases-routes', legalCasesRouter, LEGAL],
  ['lease-ending-documents-routes', documentsRouter, DOCS],
  ['lease-endings-insights-routes', insightsRouter, INSIGHTS]
] as Array<[string, Router, Spec[]]>)('spec 053 lot 0 : %s (agence)', (_name, router, specs) => {
  const entries = routesOf(router);

  it(`déclare exactement ${specs.length} routes, méthode et chemin attendus, dans l'ordre`, () => {
    expect(entries.map(e => `${e.method} ${e.path}`)).toEqual(specs.map(([m, p]) => `${m} ${R}${p}`));
  });

  it('n’utilise aucun router.use nu (aucune couche sans route)', () => {
    expect((router as any).stack.filter((l: any) => !l.route)).toHaveLength(0);
  });

  it('pose authenticate, requireTenantAccess puis la permission sur chaque route', () => {
    entries.forEach((entry, i) => {
      const guard = specs[i][2];
      const [first, second, third, ...rest] = entry.handles;
      expect(first).toBe(authenticate);
      expect(second).toBe(requireTenantAccess);
      if (Array.isArray(guard)) {
        expect(third.allPermissionKeys).toEqual(guard);
      } else {
        expect(third.permissionKey).toBe(guard);
      }
      expect(rest).toHaveLength(1); // le handler
    });
  });

  it('ne masque aucune route statique par une route paramétrée déclarée avant', () => {
    expectNoShadowing(entries);
  });

  it('chaque handler répond 501 NOT_IMPLEMENTED', async () => {
    await expectNotImplemented(entries);
  });

  it('un handler distinct par route', () => {
    const handlers = entries.map(e => e.handles[e.handles.length - 1]);
    expect(new Set(handlers).size).toBe(entries.length);
  });
});

describe('spec 053 lot 0 : portail locataire', () => {
  const entries = routesOf(tenantPortalRouter);
  const uses = (tenantPortalRouter as any).stack.filter((l: any) => !l.route).map((l: any) => l.handle);

  it('pose authenticate puis requireTenantPortalAccess avant toute route', () => {
    expect(uses).toEqual([authenticate, requireTenantPortalAccess]);
    const firstRouteIdx = (tenantPortalRouter as any).stack.findIndex((l: any) => l.route);
    expect(firstRouteIdx).toBe(2);
  });

  it('déclare les 3 routes attendues', () => {
    expect(entries.map(e => `${e.method} ${e.path}`)).toEqual(TENANT_PORTAL.map(([m, p]) => `${m} ${p}`));
  });

  it('limite le dépôt de préavis (limiteur puis multer) ; le multer se déclare avant le handler', () => {
    const post = entries.find(e => e.method === 'POST')!;
    expect(post.handles).toHaveLength(3); // limiteur, multer, handler
    expect(post.handles[0]).toBe(tenantPortalNoticeLimiter);
    expect(typeof post.handles[1]).toBe('function');
  });

  it('ne masque aucune route et répond 501', async () => {
    expectNoShadowing(entries);
    await expectNotImplemented(entries);
  });
});

describe('spec 053 lot 0 : portail propriétaire', () => {
  const entries = routesOf(ownerPortalRouter);
  const uses = (ownerPortalRouter as any).stack.filter((l: any) => !l.route).map((l: any) => l.handle);

  it('pose authenticate puis requireOwnerPortalAccess avant toute route', () => {
    expect(uses).toEqual([authenticate, requireOwnerPortalAccess]);
    expect((ownerPortalRouter as any).stack.findIndex((l: any) => l.route)).toBe(2);
  });

  it('déclare les 6 routes attendues', () => {
    expect(entries.map(e => `${e.method} ${e.path}`)).toEqual(OWNER_PORTAL.map(([m, p]) => `${m} ${p}`));
  });

  it('ne masque aucune route et répond 501', async () => {
    expectNoShadowing(entries);
    await expectNotImplemented(entries);
  });
});
