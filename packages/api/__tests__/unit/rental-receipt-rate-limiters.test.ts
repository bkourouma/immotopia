/**
 * Limiteur de lots de quittances par AGENCE : clé = contexte d'agence validé, tous utilisateurs
 * confondus ; jamais d'IP brute.
 */
import { readFileSync } from 'fs';
import path from 'path';
import express from 'express';
import request from 'supertest';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { receiptBatchTenantRateLimiter } = require('../../src/middleware/rate-limit-middleware');

function buildApp() {
  const app = express();
  app.post(
    '/batch',
    (req, _res, next) => {
      (req as any).user = { userId: String(req.headers['x-user']) };
      (req as any).tenantContext = { tenantId: String(req.headers['x-ctx']) };
      next();
    },
    receiptBatchTenantRateLimiter,
    (_req, res) => void res.json({ ok: true })
  );
  return app;
}

describe('receiptBatchTenantRateLimiter', () => {
  it('6 lots par minute pour toute l’agence, quels que soient les utilisateurs ; une autre agence est libre', async () => {
    const app = buildApp();
    for (let i = 0; i < 6; i++) {
      const user = i % 2 === 0 ? 'user-a' : 'user-b';
      await request(app).post('/batch').set('x-ctx', 'agence-1').set('x-user', user).expect(200);
    }
    const blocked = await request(app).post('/batch').set('x-ctx', 'agence-1').set('x-user', 'user-c');
    expect(blocked.status).toBe(429);
    expect(blocked.headers['ratelimit-limit']).toBe('6');
    await request(app).post('/batch').set('x-ctx', 'agence-2').set('x-user', 'user-a').expect(200);
  });

  it('la clé est celle de l’agence, sans req.ip brut', () => {
    const src = readFileSync(path.resolve(__dirname, '../../src/middleware/rate-limit-middleware.ts'), 'utf8');
    const block = src.slice(src.indexOf('export const receiptBatchTenantRateLimiter'));
    const limiter = block.slice(0, block.indexOf('});'));
    expect(limiter).toContain("`rental-receipt-batch-tenant:${req.tenantContext?.tenantId ?? 'aucune-agence'}`");
    expect(limiter).not.toMatch(/req\.ip/);
  });
});
