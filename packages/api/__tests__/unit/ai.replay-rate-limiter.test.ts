/**
 * Limiteur des lectures qui rejouent une analyse enregistrée : compté par utilisateur ET par agence validée
 * (`req.tenantContext`), jamais par l'URL ni par l'IP ; toute route qui rejoue une analyse porte un limiteur.
 */
import { readdirSync, readFileSync } from 'fs';
import path from 'path';
import express from 'express';
import request from 'supertest';

jest.mock('../../src/config/env', () => ({
  env: { AI_REPLAY_MINUTE_LIMIT: 3, AI_TENANT_MINUTE_LIMIT: 2, AI_TENANT_DAILY_LIMIT: 1000, NODE_ENV: 'test' }
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { aiReplayRateLimiter } = require('../../src/middleware/rate-limit-middleware');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { runWithLanguage } = require('../../src/i18n');

const MESSAGE = "Trop d'analyses ouvertes ou téléchargées en peu de temps. Réessayez dans une minute.";

const app = express();
app.get(
  '/:tenantId/shares',
  (req, _res, next) => {
    (req as any).user = { userId: String(req.headers['x-user']) };
    (req as any).tenantContext = { tenantId: String(req.headers['x-ctx']) };
    const language = req.headers['x-lang'];
    if (language) runWithLanguage(String(language), next);
    else next();
  },
  aiReplayRateLimiter,
  (_req, res) => void res.json({ ok: true })
);

const read = (user: string, tenant: string, url = tenant) =>
  request(app).get(`/${url}/shares`).set('x-user', user).set('x-ctx', tenant);

const exhaust = async (user: string, tenant: string) => {
  for (let i = 0; i < 3; i += 1) await read(user, tenant).expect(200);
};

describe('aiReplayRateLimiter', () => {
  it('laisse passer jusqu’au plafond puis répond 429 RATE_LIMITED', async () => {
    await exhaust('u-plafond', 'agence-1');
    const res = await read('u-plafond', 'agence-1').expect(429);
    expect(res.body).toEqual({ success: false, code: 'RATE_LIMITED', message: MESSAGE });
    expect(res.headers['ratelimit-limit']).toBe('3');
  });

  it('compte par utilisateur ET par agence', async () => {
    await exhaust('u-cle', 'agence-1');
    await read('u-cle', 'agence-1').expect(429);
    await read('u-autre', 'agence-1').expect(200);
    await read('u-cle', 'agence-2').expect(200);
  });

  it("suit le contexte validé, pas l'URL : changer :tenantId n'ouvre pas un nouveau compteur", async () => {
    for (const url of ['urlA', 'urlB', 'urlC']) await read('u-url', 'agence-1', url).expect(200);
    await read('u-url', 'agence-1', 'urlD').expect(429);
    await read('u-url', 'agence-2', 'urlA').expect(200);
  });

  it('la clé ne lit pas req.ip', () => {
    const source = readFileSync(path.resolve(__dirname, '../../src/middleware/rate-limit-middleware.ts'), 'utf8');
    const block = /export const aiReplayRateLimiter = rateLimit\(\{[\s\S]*?\n\}\);/.exec(source)![0];
    expect(block).toContain('userTenantKey(req)');
    expect(block).not.toContain('req.ip');
  });

  it('traduit le message dans la langue de la requête', async () => {
    await exhaust('u-langue', 'agence-1');
    const res = await read('u-langue', 'agence-1').set('x-lang', 'en').expect(429);
    expect(res.body.message).toBe('Too many analyses opened or downloaded in a short time. Try again in a minute.');
  });
});

/**
 * Garde-fou par lecture des sources. Il suit les appels de fonction à fonction dans `ai-controller.ts` ;
 * un rejeu atteint par un autre chemin (méthode d'objet, import dynamique) lui échapperait.
 */
describe('câblage : toute route qui rejoue une analyse porte un limiteur', () => {
  const SRC = path.resolve(__dirname, '../../src');
  const source = (file: string) => readFileSync(path.join(SRC, file), 'utf8');

  // Un bloc par déclaration de premier niveau du contrôleur : son nom et son code.
  const blocks = source('controllers/ai-controller.ts')
    .split(/^(?=(?:export )?(?:const|let|(?:async )?function) )/m)
    .map(code => ({ code, name: /^(?:export )?(?:const|let|(?:async )?function) (\w+)/.exec(code)?.[1] ?? '' }))
    .filter(block => block.name);

  // Fermeture transitive : rejoue tout bloc qui appelle `replayArtifact`, ou un bloc qui rejoue.
  const replaying = new Set(['replayArtifact']);
  for (let grown = true; grown;) {
    grown = false;
    for (const { name, code } of blocks) {
      if (replaying.has(name)) continue;
      if ([...replaying].some(callee => new RegExp(`\\b${callee}\\(`).test(code))) {
        replaying.add(name);
        grown = true;
      }
    }
  }
  const replayHandlers = blocks
    .filter(({ name, code }) => replaying.has(name) && /^export const \w+ = asyncHandler\(/.test(code))
    .map(({ name }) => name)
    .sort();

  // Commentaires retirés : un nom de limiteur cité dans une remarque ne compte pas.
  const routes = [...source('routes/ai-routes.ts').matchAll(/router\.(get|post|put|patch|delete)\([\s\S]*?\);/g)].map(
    match => ({ verb: match[1], code: match[0].replace(/\/\/.*$/gm, '') })
  );
  const citing = (handler: string) => routes.filter(route => new RegExp(`\\b${handler}\\b`).test(route.code));

  it('recense exactement les handlers qui rejouent : quatre lectures, huit écritures', () => {
    // Un handler de plus ou de moins ici : vérifier son limiteur, puis mettre cette liste à jour.
    expect(replayHandlers).toEqual([
      'createAnalysisShareHandler',
      'createAssistantTaskHandler',
      'createScheduledReportDraftHandler',
      'decideFollowUpHandler',
      'downloadArtifactHandler',
      'downloadSharedAnalysisHandler',
      'getSavedAnalysisPinHandler',
      'getSharedAnalysisHandler',
      'notifyAssistantColleaguesHandler',
      'setAnalysisSharePinHandler',
      'updateArtifactVersionHandler',
      'updateScheduledReportHandler'
    ]);
    expect(replayHandlers.filter(handler => citing(handler).some(route => route.verb === 'get'))).toEqual([
      'downloadArtifactHandler',
      'downloadSharedAnalysisHandler',
      'getSavedAnalysisPinHandler',
      'getSharedAnalysisHandler'
    ]);
  });

  it('chaque route porte le limiteur de son verbe : aiReplayRateLimiter en lecture, aiActionRateLimiter en écriture', () => {
    for (const handler of replayHandlers) {
      const cited = citing(handler);
      expect([handler, cited.length]).toEqual([handler, 1]);
      const limiter = cited[0].verb === 'get' ? 'aiReplayRateLimiter' : 'aiActionRateLimiter';
      expect([handler, new RegExp(`\\b${limiter}\\b`).test(cited[0].code)]).toEqual([handler, true]);
    }
  });

  it('aucun autre fichier du serveur ne rejoue une analyse', () => {
    // Un nouvel appelant (autre contrôleur, autre routeur) doit passer par cette revue.
    const callers = (readdirSync(SRC, { recursive: true, encoding: 'utf8' }) as string[])
      .map(file => file.replace(/\\/g, '/'))
      .filter(file => file.endsWith('.ts') && /\breplayArtifact\(/.test(source(file)))
      .sort();
    expect(callers).toEqual([
      'controllers/ai-controller.ts',
      'jobs/assistant-report-job.ts',
      'lib/ai/artifact-replay.ts'
    ]);
  });
});
