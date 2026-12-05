import express from 'express';
import request from 'supertest';

/**
 * Assistant de démarrage (spec 051) : routes d'agence. Les middlewares d'auth,
 * de tenant et de droits sont des passe-plats pilotés par en-têtes de test ;
 * le service est simulé pour vérifier ce que le contrôleur lui transmet.
 */

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = { userId: 'user-1', globalRole: 'USER' };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-middleware', () => ({
  // `x-context-tenant` simule une garde qui pose une autre agence que celle du chemin
  // (`none` : contexte sans agence) — le contrôleur ne doit lire que le contexte.
  requireTenantAccess: (req: any, _res: any, next: any) => {
    const contextTenant = req.headers['x-context-tenant'];
    req.tenantContext = {
      tenantId: contextTenant === 'none' ? undefined : (contextTenant ?? req.params.tenantId),
      isCollaborator: req.headers['x-collaborator'] !== 'no',
      isClient: false
    };
    next();
  },
  requireTenantCollaborator: (req: any, res: any, next: any) => {
    if (!req.tenantContext?.isCollaborator) {
      res.status(403).json({ success: false });
      return;
    }
    next();
  }
}));

const requirePermissionCalls: string[] = [];
const deniedPermissions = new Set<string>();
jest.mock('../../src/middleware/rbac-middleware', () => ({
  requirePermission: (permission: string) => {
    requirePermissionCalls.push(permission);
    return (_req: any, res: any, next: any) => {
      if (deniedPermissions.has(permission)) {
        res.status(403).json({ success: false });
        return;
      }
      next();
    };
  }
}));

const getOnboardingProgress = jest.fn();
const setObjectiveSkipped = jest.fn();
jest.mock('../../src/services/onboarding-service', () => ({
  getOnboardingProgress: (...args: any[]) => getOnboardingProgress(...args),
  setObjectiveSkipped: (...args: any[]) => setObjectiveSkipped(...args),
  clearOnboardingCache: jest.fn()
}));

import { errorHandler, NotFoundError } from '../../src/middleware/error-middleware';
import onboardingRoutes from '../../src/routes/onboarding-routes';

const app = express();
app.use(express.json());
app.use('/api', onboardingRoutes);
app.use(errorHandler);

const BASE = '/api/tenants/tenant-1/onboarding';
const PROGRESS = { tracks: [], summary: { done: 0, total: 0 } };

describe('assistant de démarrage : routes', () => {
  beforeEach(() => {
    getOnboardingProgress.mockReset().mockResolvedValue(PROGRESS);
    setObjectiveSkipped.mockReset().mockResolvedValue(PROGRESS);
    deniedPermissions.clear();
  });

  it("n'exige aucune permission RBAC en lecture, et TENANT_SETTINGS_EDIT en écriture", () => {
    // `requirePermission` est appelé à la définition des routes : une seule fois, pour le PUT.
    expect(requirePermissionCalls).toEqual(['TENANT_SETTINGS_EDIT']);
  });

  describe('GET /tenants/:tenantId/onboarding', () => {
    it('renvoie la progression et ne force pas le recalcul par défaut', async () => {
      const res = await request(app).get(BASE);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: PROGRESS });
      expect(getOnboardingProgress).toHaveBeenCalledWith('tenant-1', 'user-1', { fresh: false });
    });

    it.each(['1', 'true'])('transmet fresh=%s', async value => {
      await request(app).get(`${BASE}?fresh=${value}`).expect(200);
      expect(getOnboardingProgress).toHaveBeenCalledWith('tenant-1', 'user-1', { fresh: true });
    });

    it('ignore une valeur de fresh inattendue et les autres paramètres', async () => {
      await request(app).get(`${BASE}?fresh=0&tenantId=autre`).expect(200);
      expect(getOnboardingProgress).toHaveBeenCalledWith('tenant-1', 'user-1', { fresh: false });
    });

    it('reste lisible même quand la permission de modification est refusée', async () => {
      deniedPermissions.add('TENANT_SETTINGS_EDIT');
      await request(app).get(BASE).expect(200);
    });

    it('refuse un non-collaborateur', async () => {
      const res = await request(app).get(BASE).set('x-collaborator', 'no');
      expect(res.status).toBe(403);
      expect(getOnboardingProgress).not.toHaveBeenCalled();
    });

    it("lit l'agence dans le contexte posé par la garde, jamais dans le chemin", async () => {
      await request(app).get(BASE).set('x-context-tenant', 'tenant-du-contexte').expect(200);
      expect(getOnboardingProgress).toHaveBeenCalledWith('tenant-du-contexte', 'user-1', { fresh: false });
    });

    it('répond 403 sans agence dans le contexte, sans se replier sur le chemin', async () => {
      const res = await request(app).get(BASE).set('x-context-tenant', 'none');
      expect(res.status).toBe(403);
      expect(getOnboardingProgress).not.toHaveBeenCalled();
    });
  });

  describe('PUT /tenants/:tenantId/onboarding/objectives/:objectiveKey', () => {
    const put = (key: string, body: unknown) =>
      request(app)
        .put(`${BASE}/objectives/${key}`)
        .send(body as object);

    it('écarte un objectif', async () => {
      const res = await put('gestion.premier-bien', { skipped: true });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: PROGRESS });
      expect(setObjectiveSkipped).toHaveBeenCalledWith('tenant-1', 'user-1', 'gestion.premier-bien', true);
    });

    it('réactive un objectif', async () => {
      await put('abc', { skipped: false }).expect(200);
      expect(setObjectiveSkipped).toHaveBeenCalledWith('tenant-1', 'user-1', 'abc', false);
    });

    it.each([
      ['corps vide', {}],
      ['skipped non booléen', { skipped: 'oui' }],
      ['champ en plus', { skipped: true, x: 1 }]
    ])('rejette un corps invalide (%s)', async (_label, body) => {
      const res = await put('abc', body);
      expect(res.status).toBe(400);
      expect(setObjectiveSkipped).not.toHaveBeenCalled();
    });

    it.each([
      ['caractères interdits', 'a%20b'],
      ['point final', 'abc.'],
      ['deux séparateurs', 'a..b'],
      ['trop longue', 'a'.repeat(121)]
    ])('rejette une clé invalide (%s)', async (_label, key) => {
      const res = await put(key, { skipped: true });
      expect(res.status).toBe(400);
      expect(setObjectiveSkipped).not.toHaveBeenCalled();
    });

    it('accepte une clé de 120 caractères', async () => {
      await put('a'.repeat(120), { skipped: true }).expect(200);
    });

    it('répond 404 pour une clé inconnue', async () => {
      setObjectiveSkipped.mockRejectedValue(new NotFoundError('Objectif introuvable.'));
      const res = await put('inconnu', { skipped: true });
      expect(res.status).toBe(404);
    });

    it('répond 403 sans la permission TENANT_SETTINGS_EDIT', async () => {
      deniedPermissions.add('TENANT_SETTINGS_EDIT');
      const res = await put('abc', { skipped: true });
      expect(res.status).toBe(403);
      expect(setObjectiveSkipped).not.toHaveBeenCalled();
    });

    it('refuse un non-collaborateur', async () => {
      const res = await put('abc', { skipped: true }).set('x-collaborator', 'no');
      expect(res.status).toBe(403);
      expect(setObjectiveSkipped).not.toHaveBeenCalled();
    });

    it('répond 403 sans agence dans le contexte, sans aucune écriture', async () => {
      const res = await put('abc', { skipped: true }).set('x-context-tenant', 'none');
      expect(res.status).toBe(403);
      expect(setObjectiveSkipped).not.toHaveBeenCalled();
    });
  });
});
