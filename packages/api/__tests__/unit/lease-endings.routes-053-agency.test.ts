/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Spec 053, lot 0 — routes d'agence figées et contrôleurs squelettes.
 * Sans app ni base : on lit la pile de chaque routeur.
 */
import '../helpers/app-shims';
import type { Router } from 'express';
import { authenticate } from '../../src/middleware/auth-middleware';
import { requireTenantAccess } from '../../src/middleware/tenant-middleware';
import endingsRouter from '../../src/routes/lease-endings-routes';
import noticesRouter from '../../src/routes/lease-notices-routes';
import exitRouter from '../../src/routes/lease-exit-routes';
import archiveRouter from '../../src/routes/lease-archive-routes';

const R = '/tenants/:tenantId/rental';
const V = 'RENTAL_LEASES_VIEW';
const E = 'RENTAL_LEASES_EDIT';
const A = 'RENTAL_LEASES_ARCHIVE';

/** [méthode, chemin sous R, droits requis (tous)] */
type Expected = [string, string, string[]];

const SUITES: Array<{ name: string; router: Router; expected: Expected[] }> = [
  {
    name: 'lease-endings',
    router: endingsRouter,
    expected: [
      ['get', '/lease-endings', [V]],
      ['get', '/lease-endings/counters', [V]],
      ['post', '/leases/ending-terms/bulk', [E]],
      ['get', '/leases/:leaseId/ending-terms', [V]],
      ['patch', '/leases/:leaseId/ending-terms', [E]],
      ['get', '/settings/lease-endings', [V]],
      ['put', '/settings/lease-endings', [A]]
    ]
  },
  {
    name: 'lease-notices',
    router: noticesRouter,
    expected: [
      ['get', '/notices', [V]],
      ['get', '/leases/:leaseId/notices', [V]],
      ['post', '/leases/:leaseId/notices', [E]],
      ['post', '/leases/:leaseId/notices/check', [V]],
      ['get', '/notices/:noticeId', [V]],
      ['patch', '/notices/:noticeId', [E]],
      ['post', '/notices/:noticeId/notify', [E]],
      ['post', '/notices/:noticeId/contest', [E]],
      ['post', '/notices/:noticeId/withdraw', [E]],
      ['post', '/notices/:noticeId/make-effective', [E]]
    ]
  },
  {
    name: 'lease-exit',
    router: exitRouter,
    expected: [
      ['get', '/exits', [V]],
      ['get', '/leases/:leaseId/exit', [V]],
      ['post', '/leases/:leaseId/exit', [E]],
      ['patch', '/exits/:exitId', [E]],
      ['patch', '/exits/:exitId/steps/:stepCode', [E]],
      ['post', '/exits/:exitId/keys-handover', [E]],
      ['post', '/exits/:exitId/final-statement/lock', [E]],
      ['post', '/exits/:exitId/deposit-refund', [E, 'RENTAL_DEPOSITS_EDIT']],
      ['post', '/exits/:exitId/complete', [E]],
      ['post', '/exits/:exitId/cancel', [E]]
    ]
  },
  {
    name: 'lease-archive',
    router: archiveRouter,
    expected: [
      ['get', '/leases/retention', [A]],
      ['get', '/leases/:leaseId/closure-check', [V]],
      ['post', '/leases/:leaseId/close', [A]],
      ['post', '/leases/:leaseId/archive', [A]],
      ['post', '/leases/:leaseId/unarchive', [A]],
      ['post', '/leases/:leaseId/reopen', [A, 'TENANT_SETTINGS_EDIT']],
      ['get', '/leases/:leaseId/dossier-export', [V, 'RENTAL_DOCUMENTS_VIEW']]
    ]
  }
];

interface Found {
  method: string;
  path: string;
  handlers: any[];
}

function routesOf(router: Router): Found[] {
  return (router as any).stack
    .filter((layer: any) => layer.route)
    .map((layer: any) => ({
      method: Object.keys(layer.route.methods)[0],
      path: layer.route.path as string,
      handlers: layer.route.stack.map((s: any) => s.handle)
    }));
}

/** Un chemin statique est masqué si une route antérieure de même méthode le reconnaît. */
function matches(pattern: string, concrete: string): boolean {
  const p = pattern.split('/');
  const c = concrete.split('/');
  return p.length === c.length && p.every((seg, i) => seg.startsWith(':') || seg === c[i]);
}

function mockRes() {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  return res;
}

describe.each(SUITES)('spec 053 — routeur $name', ({ name, router, expected }) => {
  const found = routesOf(router);

  it('déclare exactement les routes attendues', () => {
    expect(found).toHaveLength(expected.length);
    expect(found.map(f => `${f.method} ${f.path}`).sort()).toEqual(expected.map(([m, p]) => `${m} ${R}${p}`).sort());
  });

  it('pose authenticate, requireTenantAccess, la garde de permission puis le handler', () => {
    for (const f of found) {
      expect(f.handlers.length).toBeGreaterThanOrEqual(4);
      expect(f.handlers[0]).toBe(authenticate);
      expect(f.handlers[1]).toBe(requireTenantAccess);
      const exp = expected.find(([m, p]) => m === f.method && `${R}${p}` === f.path)!;
      const guard = f.handlers[2];
      const keys: string[] = guard.allPermissionKeys ?? [guard.permissionKey];
      expect([...keys].sort()).toEqual([...exp[2]].sort());
    }
  });

  it('ne masque aucune route statique par une route paramétrée déclarée avant', () => {
    found.forEach((f, i) => {
      found.slice(0, i).forEach(earlier => {
        if (earlier.method !== f.method || earlier.path === f.path) return;
        expect({ shadowed: f.path, by: earlier.path, hit: matches(earlier.path, f.path) }).toEqual({
          shadowed: f.path,
          by: earlier.path,
          hit: false
        });
      });
    });
  });

  // Le routeur « lease-endings » est livré (lot 1) : ses handlers ne sont plus des squelettes.
  const skeletonIt = name === 'lease-endings' ? it.skip : it;
  skeletonIt('chaque handler squelette répond 501 NOT_IMPLEMENTED', async () => {
    for (const f of found) {
      const handler = f.handlers[f.handlers.length - 1];
      const next = jest.fn();
      handler({ params: {}, query: {}, body: {} }, mockRes(), next);
      await new Promise(resolve => setImmediate(resolve));
      expect(next).toHaveBeenCalledTimes(1);
      const err = next.mock.calls[0][0];
      expect(err).toMatchObject({ statusCode: 501, code: 'NOT_IMPLEMENTED' });
    }
  });
});
