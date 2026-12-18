/**
 * Suite PR #277 (express-rate-limit 8) : tout repli sur l'adresse IP d'un
 * limiteur passe par `clientIpKey` (IPv6 regroupée en /64), jamais par `req.ip`
 * brut ; et le chargement des modules qui créent des limiteurs n'écrit aucun
 * avertissement de validation de la bibliothèque (`ERR_ERL_*`, `WRN_ERL_*`).
 */
import express, { Express, Request, RequestHandler, Response } from 'express';
import request from 'supertest';
import { readdirSync, readFileSync, statSync } from 'fs';
import path from 'path';

// Seuils réels des limiteurs testés (rate-limit-middleware.ts et rental-declared-rate-limiters.ts).
const MAX_DISPONIBILITE = 60;
const MAX_LECTURE_PORTAIL = 60;

function appAvecLimiteur(limiteur: RequestHandler): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.get('/ressource', limiteur, (_req: Request, res: Response) => {
    res.status(200).json({ success: true });
  });
  return app;
}

const appel = (app: Express, ip: string) => request(app).get('/ressource').set('X-Forwarded-For', ip);

/** Consomme tout le quota depuis des adresses distinctes d'un même /64, puis vérifie l'isolation. */
async function verifierRegroupement(app: Express, max: number): Promise<void> {
  for (let i = 0; i < max; i++) {
    expect((await appel(app, `2001:db8:1:2:${i.toString(16)}::1`)).status).toBe(200);
  }
  // Une autre adresse du même /64 partage le seau épuisé.
  expect((await appel(app, '2001:db8:1:2:ffff::42')).status).toBe(429);
  // Un autre /64 a son propre seau.
  expect((await appel(app, '2001:db8:1:3::1')).status).toBe(200);
  // IPv4 : seau par adresse, indépendant des seaux IPv6.
  expect((await appel(app, '198.51.100.1')).status).toBe(200);
}

beforeEach(() => jest.resetModules());

describe('rentalPortalOnlinePaymentAvailabilityLimiter : clé par IP regroupée en /64', () => {
  it('deux adresses du même /64 partagent le seau, un autre /64 a le sien', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { rentalPortalOnlinePaymentAvailabilityLimiter } = require('../../src/middleware/rate-limit-middleware');
    await verifierRegroupement(appAvecLimiteur(rentalPortalOnlinePaymentAvailabilityLimiter), MAX_DISPONIBILITE);
  });

  it('IPv4 : seau par adresse', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { rentalPortalOnlinePaymentAvailabilityLimiter } = require('../../src/middleware/rate-limit-middleware');
    const app = appAvecLimiteur(rentalPortalOnlinePaymentAvailabilityLimiter);
    for (let i = 0; i < MAX_DISPONIBILITE; i++) expect((await appel(app, '203.0.113.7')).status).toBe(200);
    expect((await appel(app, '203.0.113.7')).status).toBe(429);
    expect((await appel(app, '203.0.113.8')).status).toBe(200);
  });
});

describe('rental-declared-rate-limiters : repli sans session portail (portalKey)', () => {
  it('deux adresses du même /64 partagent le seau, un autre /64 a le sien', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { rentalPortalReadLimiter } = require('../../src/middleware/rental-declared-rate-limiters');
    await verifierRegroupement(appAvecLimiteur(rentalPortalReadLimiter), MAX_LECTURE_PORTAIL);
  });
});

describe("chargement des modules à limiteurs : aucun avertissement d'express-rate-limit", () => {
  const modules = [
    '../../src/middleware/rate-limit-middleware',
    '../../src/middleware/rental-declared-rate-limiters',
    '../../src/lib/rental/payment-reminders/rate-limit'
  ];

  it.each(modules)('%s', chemin => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require(chemin);
      const sortie = [...err.mock.calls, ...warn.mock.calls, ...log.mock.calls].flat().join(' ');
      expect(sortie).not.toMatch(/ERR_ERL|WRN_ERL/);
    } finally {
      jest.restoreAllMocks();
    }
  });
});

describe('newsletter-public-routes : chargement sans avertissement', () => {
  it("n'écrit aucun ERR_ERL / WRN_ERL", () => {
    jest.doMock('../../src/controllers/newsletter-controller', () => ({
      subscribeHandler: jest.fn(),
      confirmHandler: jest.fn(),
      unsubscribeHandler: jest.fn(),
      trackOpenHandler: jest.fn()
    }));
    const err = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('../../src/routes/newsletter-public-routes');
      const sortie = [...err.mock.calls, ...warn.mock.calls].flat().join(' ');
      expect(sortie).not.toMatch(/ERR_ERL|WRN_ERL/);
    } finally {
      jest.restoreAllMocks();
    }
  });
});

describe('owner-account-routes : chargement sans avertissement', () => {
  it("n'écrit aucun ERR_ERL / WRN_ERL (montage de owner-account.sync-concurrency)", () => {
    const passe = (_q: unknown, _r: unknown, n: () => void) => n();
    jest.doMock('../../src/utils/database', () => ({ prisma: {} }));
    jest.doMock('../../src/middleware/auth-middleware', () => ({ authenticate: passe }));
    jest.doMock('../../src/middleware/tenant-middleware', () => ({ requireTenantAccess: passe }));
    jest.doMock('../../src/middleware/rbac-middleware', () => ({ requirePermission: () => passe }));
    jest.doMock('../../src/middleware/owner-portal-access', () => ({ requireOwnerPortalAccess: passe }));
    jest.doMock('../../src/services/own-assets-barrier-service', () => ({ requireThirdPartyAllowed: () => passe }));
    jest.doMock('../../src/controllers/owner-account-controller', () => ({
      createOwnerPayoutHandler: jest.fn(),
      getMyOwnerAccountHandler: jest.fn(),
      getOwnerAccountHandler: jest.fn(),
      listOwnerAccountsHandler: jest.fn(),
      voidOwnerPayoutHandler: jest.fn()
    }));
    const err = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      require('../../src/routes/owner-account-routes');
      const sortie = [...err.mock.calls, ...warn.mock.calls].flat().join(' ');
      expect(sortie).not.toMatch(/ERR_ERL|WRN_ERL/);
    } finally {
      jest.restoreAllMocks();
    }
  });
});

/**
 * Garde statique. Dans un fichier qui appelle `rateLimit(`, toute lecture de
 * l'adresse cliente hors `clientIpKey` / `authBruteForceIpKey` est refusée.
 */
const LECTURE_ADRESSE_CLIENTE: RegExp[] = [
  /\b(?:req|request)\s*\??\.\s*ip\b/, // req.ip, request.ip, req?.ip
  /\.\s*ips\b/, // req.ips
  /\bremoteAddress\b/, // req.socket.remoteAddress
  /x-forwarded-for/i // lecture directe de l'en-tête
];
const PARAMETRE_IP_DESTRUCTURE = /\(\s*\{[^})]*\bip\b[^})]*\}[^)]*\)\s*(?::[^=]+)?=>/; // ({ ip }) =>

function lectureAdresseCliente(ligne: string): boolean {
  return LECTURE_ADRESSE_CLIENTE.some(re => re.test(ligne)) || PARAMETRE_IP_DESTRUCTURE.test(ligne);
}

/** Liste blanche : fichier et contenu exact (espaces retirés), jamais un numéro de ligne. */
const FICHIER_AUTORISE = 'middleware/rate-limit-middleware.ts';
const LIGNES_AUTORISEES = new Set([
  'returnnormalizeSignupIp(req.ip);',
  'assertSignupAllowed(req.ip).then(()=>next(),next);'
]);
const sansEspaces = (ligne: string) => ligne.replace(/\s+/g, '');

describe("garde statique : aucune lecture d'adresse cliente brute dans les fichiers à limiteurs", () => {
  const SRC = path.resolve(__dirname, '../../src');
  function fichiers(dossier: string): string[] {
    return readdirSync(dossier).flatMap(nom => {
      const chemin = path.join(dossier, nom);
      if (statSync(chemin).isDirectory()) return fichiers(chemin);
      return chemin.endsWith('.ts') ? [chemin] : [];
    });
  }

  it.each([
    ['req => req.ip', true],
    ['keyGenerator: request.ip ?? "x"', true],
    ['({ ip }) => ip', true],
    ['({ user, ip }: Request) => `a:${ip}`', true],
    ['req.socket.remoteAddress', true],
    ["req.headers['x-forwarded-for']", true],
    ["req.get('X-Forwarded-For')", true],
    ['const lan = req.ips[0];', true],
    ['req => clientIpKey(req)', false],
    ['req => authBruteForceIpKey(req)', false],
    ['req => `x:${req.user?.userId ?? clientIpKey(req)}`', false],
    ['const skip = req.path.startsWith("/ip")', false]
  ])('détecteur sur « %s » : %s', (ligne, attendu) => {
    expect(lectureAdresseCliente(ligne)).toBe(attendu);
  });

  it('seules deux lignes exactes de rate-limit-middleware.ts sont tolérées', () => {
    const fautifs: string[] = [];
    for (const f of fichiers(SRC)) {
      const src = readFileSync(f, 'utf8');
      if (!/rateLimit\(/.test(src)) continue;
      const relatif = path.relative(SRC, f).split(path.sep).join('/');
      src.split(/\r?\n/).forEach((ligne, i) => {
        if (!lectureAdresseCliente(ligne)) return;
        if (relatif === FICHIER_AUTORISE && LIGNES_AUTORISEES.has(sansEspaces(ligne))) return;
        fautifs.push(`${relatif}:${i + 1} ${ligne.trim()}`);
      });
    }
    expect(fautifs).toEqual([]);
  });

  it('la liste blanche est effectivement utilisée (deux lignes présentes dans le fichier)', () => {
    const lignes = readFileSync(path.join(SRC, FICHIER_AUTORISE), 'utf8').split(/\r?\n/).map(sansEspaces);
    for (const attendue of LIGNES_AUTORISEES) expect(lignes).toContain(attendue);
  });
});
