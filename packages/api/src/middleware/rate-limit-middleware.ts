import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env';
import { DEFAULT_LANGUAGE, Language, negotiateLanguage, t } from '../i18n';
import { assertSignupAllowed, normalizeSignupIp } from '../services/signup-guard-service';
import { LOGIN_LOCKED_REASON } from '../services/login-throttle-service';
import { hashToken } from '../lib/secure-links/token';

/**
 * Corps d'une réponse 429 dont le texte est traduit au moment de l'envoi, dans
 * la langue de la requête. Un `message` statique resterait en français : les
 * limiteurs montés avant `resolveLanguage` (`globalApiRateLimiter`) n'ont pas
 * encore de contexte de langue, donc la langue est relue ici sur `req.language`
 * puis sur `Accept-Language`. Même corps qu'avant : `{ success, code?, message }`.
 */
function limitMessage(translate: (language: Language) => string, code?: string) {
  return (req: Request) => ({
    success: false,
    ...(code ? { code } : {}),
    message: translate(req.language ?? negotiateLanguage(req.headers['accept-language']) ?? DEFAULT_LANGUAGE)
  });
}

/**
 * Clé de limiteur par adresse du client (AUTH-01) : IPv4 inchangée, IPv4-mappée
 * ramenée à l'IPv4, IPv6 réduite à son préfixe /64 (un abonné IPv6 dispose de
 * tout son /64 et changerait d'adresse à chaque requête pour contourner un
 * plafond par adresse). `'inconnue'` sans IP. Même règle que le garde des
 * inscriptions (`normalizeSignupIp`).
 */
export function clientIpKey(req: Request): string {
  return normalizeSignupIp(req.ip);
}

/**
 * Clé plus large pour les limiteurs anti-force-brute de l'authentification
 * (connexion, mot de passe oublié, réinitialisation) : IPv6 regroupée par /56
 * au lieu de /64 (contre-audit PR #205 : un /48 donne 65 536 clés /64, mais
 * seulement 256 clés /56 ; les FAI attribuent couramment un /56 par abonné).
 * IPv4 et IPv4 mappée : comme `clientIpKey`. Les autres limiteurs et le garde
 * des inscriptions gardent le /64.
 */
export function authBruteForceIpKey(req: Request): string {
  const key = clientIpKey(req);
  const suffix = '::/64';
  if (!key.endsWith(suffix)) return key;
  const groups = key.slice(0, -suffix.length).split(':');
  if (groups.length !== 4) return key;
  const fourth = parseInt(groups[3], 16);
  if (!Number.isInteger(fourth)) return key;
  groups[3] = (fourth & 0xff00).toString(16);
  return `${groups.join(':')}::/56`;
}

/** Marqueur posé sur `res.locals` quand la connexion est refusée pendant un verrou. */
const LOGIN_LOCKED_LOCAL = 'loginLockedRefusal';

/**
 * Le contrôleur de connexion signale ici un refus pendant un verrou
 * (`LoginLockedError`, reconnu à son `reason` interne) : la réponse reste un
 * 400 identique, mais `loginRateLimiter` ne le compte pas contre l'IP.
 */
export function markLoginLockedRefusal(res: Response, error: unknown): void {
  if ((error as { reason?: unknown } | null | undefined)?.reason === LOGIN_LOCKED_REASON) {
    res.locals[LOGIN_LOCKED_LOCAL] = true;
  }
}

function isLoginLockedRefusal(res: Response): boolean {
  return res.locals?.[LOGIN_LOCKED_LOCAL] === true;
}

/**
 * Limiteur d'inscription : 3 par heure et par IP (fenêtre glissante).
 * L'état est en base (`services/signup-guard-service.ts`), donc il survit au
 * redémarrage et se partage entre instances, contrairement aux autres
 * limiteurs de ce fichier (magasin en mémoire de processus). Refus : 429,
 * code `SIGNUP_RATE_LIMITED`.
 */
export function registrationRateLimiter(req: Request, _res: Response, next: NextFunction): void {
  assertSignupAllowed(req.ip).then(() => next(), next);
}

/**
 * Rate limiter for login endpoint
 * 5 failed attempts per 15 minutes per IP.
 *
 * `skipSuccessfulRequests` : le contrôleur (`login` dans auth-controller.ts)
 * répond 200 sur une connexion réussie et 400 sur un échec, donc seuls les
 * échecs consomment le quota. Sans ça, une agence dont les collaborateurs
 * sortent par la même IP (ou un super-admin qui bascule entre deux comptes)
 * se fait bloquer après 5 connexions RÉUSSIES en 15 minutes — constaté en
 * recette Syndic. La protection anti-force-brute reste intacte : un
 * attaquant qui devine juste ne produit que des 400 et reste plafonné à 5
 * essais par fenêtre.
 *
 * Un refus PENDANT un verrou du `login-throttle-service` (400 identique pour le
 * client) n'est pas compté non plus (contre-audit PR #205) : sinon un tiers
 * qui fait verrouiller un compte amène son titulaire, qui réessaie avec le bon
 * mot de passe, à bloquer sa propre IP 15 minutes. Ces refus ont leur propre
 * plafond (`loginLockedRefusalRateLimiter`), car chacun coûte une comparaison
 * bcrypt factice. IPv6 regroupée par /56 (`authBruteForceIpKey`).
 */
const LOGIN_RATE_LIMIT_MESSAGE = limitMessage(language =>
  t('Trop de tentatives de connexion. Veuillez réessayer dans 15 minutes.', undefined, language)
);

export const loginRateLimiter = rateLimit({
  keyGenerator: req => authBruteForceIpKey(req),
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 échecs par fenêtre
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode < 400 || isLoginLockedRefusal(res),
  message: LOGIN_RATE_LIMIT_MESSAGE,
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Plafond des seuls refus « pendant un verrou » : 30 par 15 minutes et par IP
 * (/56). Borne le coût (comparaison bcrypt factice par refus) que
 * `loginRateLimiter` ne compte plus, tout en laissant au titulaire bien plus
 * d'essais que les 5 du limiteur ordinaire. À monter juste après
 * `loginRateLimiter` sur `POST /api/auth/login`.
 */
export const loginLockedRefusalRateLimiter = rateLimit({
  keyGenerator: req => `login-locked:${authBruteForceIpKey(req)}`,
  windowMs: 15 * 60 * 1000,
  max: 30,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => !isLoginLockedRefusal(res),
  message: LOGIN_RATE_LIMIT_MESSAGE,
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Rate limiter for forgot password endpoint
 * 3 attempts per hour per IP
 *
 * Pas de `skipSuccessfulRequests` ici : le contrôleur répond toujours 200,
 * même en cas d'échec (email inconnu), pour ne pas révéler quels comptes
 * existent. Ajouter `skipSuccessfulRequests` reviendrait à ne plus jamais
 * compter aucune requête et désactiverait de fait ce limiteur.
 */
export const forgotPasswordRateLimiter = rateLimit({
  keyGenerator: req => authBruteForceIpKey(req),
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // 3 requests per window
  message: limitMessage(language => t('Trop de tentatives. Veuillez réessayer dans une heure.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Rate limiter for resend verification endpoint
 * 3 attempts per hour per IP
 */
export const resendVerificationRateLimiter = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // 3 requests per window
  message: limitMessage(language => t('Trop de tentatives. Veuillez réessayer dans une heure.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Rate limiter for token refresh
 * Generous enough for normal use (a 15-minute access token means ~4 refreshes
 * per hour per tab) while blocking refresh-token brute forcing.
 */
export const refreshRateLimiter = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 30,
  message: limitMessage(language =>
    t('Trop de tentatives de rafraîchissement. Veuillez réessayer dans quelques minutes.', undefined, language)
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Rate limiter for password reset submission
 * The reset token is a UUID; this blocks guessing it.
 */
export const resetPasswordRateLimiter = rateLimit({
  keyGenerator: req => authBruteForceIpKey(req),
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: limitMessage(language =>
    t('Trop de tentatives de réinitialisation. Veuillez réessayer dans une heure.', undefined, language)
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Rate limiter for invitation acceptance (public endpoint carrying a token)
 */
export const invitationAcceptRateLimiter = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 10,
  message: limitMessage(language => t('Trop de tentatives. Veuillez réessayer dans une heure.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Rate limiter for the public WhatsApp webhook.
 * Sized for provider traffic, not for a flood.
 */
export const webhookRateLimiter = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 60 * 1000, // 1 minute
  max: 120,
  message: limitMessage(language => t('Trop de requêtes.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Webhook Meta WhatsApp Cloud de l'inventaire (lot 041, W6-R5) : 600 requêtes
 * par minute et par IP, clé préfixée `wa-cloud:`, distincte de
 * `webhookRateLimiter` (partagé avec les IPN PaySecureHub). Chaque envoi du
 * bot fait revenir jusqu'à trois statuts (`sent`, `delivered`, `read`) en plus
 * des messages entrants, et Meta émet depuis un nombre restreint d'adresses :
 * 120/min saturerait au premier pic de chantiers. Le plafond borne une
 * inondation sans gêner ce trafic. Appliqué AVANT la lecture du corps et la
 * vérification de la signature, qui reste toujours exigée.
 */
export const whatsappCloudWebhookRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 600,
  keyGenerator: req => `wa-cloud:${clientIpKey(req)}`,
  message: limitMessage(language => t('Trop de requêtes.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Webhook du prestataire de signature (spec 044, lot S6) : 600 requetes par
 * minute et par IP, AVANT la lecture du corps et la verification de signature.
 */
export const signatureProviderWebhookRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 600,
  keyGenerator: req => `sig-provider:${clientIpKey(req)}`,
  message: limitMessage(language => t('Trop de requêtes.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Routes publiques des liens securises (lib/secure-links) : 30 requetes par
 * minute et par IP, appliquees AVANT toute verification du jeton. La reponse
 * 429 est la meme quel que soit le jeton ; elle porte les memes en-tetes
 * anti-cache que les reponses de la route.
 */
export const secureLinkPublicRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => `secure-link:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Demarrage d'un paiement par lien securise (spec 039) : plus strict que la
 * consultation (10/min/IP), car chaque appel peut creer un paiement chez
 * l'agregateur. Cle distincte, memes en-tetes anti-cache sur la 429, passe
 * avant toute verification du jeton.
 */
export const secureLinkPaymentStartRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `secure-link-payment-start:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Statut d'un paiement par lien securise (spec 039) : la page de statut
 * interroge toutes les 3 s (20/min), donc seau dedie de 90/min/IP (marge pour
 * un NAT mobile), distinct de `secure-link:<ip>`. Memes en-tetes sur la 429.
 */
export const secureLinkStatusRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  keyGenerator: req => `secure-link-status:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** 429 des routes publiques de l'AG en direct : memes en-tetes anti-cache que la route. */
function meetingLiveTooMany(_req: Request, res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
}

/**
 * Cle d'un limiteur par jeton : l'EMPREINTE du jeton lu dans le corps, jamais
 * le jeton en clair (le magasin du limiteur et ses journaux ne le voient pas).
 * Sans jeton exploitable, repli sur l'IP.
 */
export function meetingLiveTokenKey(req: Request, bucket: string): string {
  const token = (req.body as { token?: unknown } | undefined)?.token;
  if (typeof token === 'string' && token.length > 0 && token.length <= 256) {
    return `meeting-live-${bucket}:${hashToken(token)}`;
  }
  return `meeting-live-${bucket}:ip:${clientIpKey(req)}`;
}

/**
 * AG en direct, routes publiques (spec 043) : 3000/min par IP (une salle
 * derriere une seule IP : 20 requetes/min par participant), applique AVANT
 * toute lecture du corps.
 */
export const meetingLiveIpRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 3000,
  keyGenerator: req => `meeting-live-ip:${clientIpKey(req)}`,
  handler: meetingLiveTooMany,
  standardHeaders: true,
  legacyHeaders: false
});

/** Interrogation de l'etat : 60/min par jeton (toutes les 3 s = 20/min, marge pour plusieurs onglets). */
export const meetingLiveStateRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: req => meetingLiveTokenKey(req, 'etat'),
  handler: meetingLiveTooMany,
  standardHeaders: true,
  legacyHeaders: false
});

/** Visio (jeton de salle et main levee ensemble) : 20/min par jeton (spec 045). */
export const meetingVisioRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => meetingLiveTokenKey(req, 'visio'),
  handler: meetingLiveTooMany,
  standardHeaders: true,
  legacyHeaders: false
});

/** Discussion de la visio (spec 046, M4) : lecture de l'historique, 30/min par jeton. */
export const meetingDiscussionReadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => meetingLiveTokenKey(req, 'discussion'),
  handler: meetingLiveTooMany,
  standardHeaders: true,
  legacyHeaders: false
});

/** Discussion de la visio (spec 046, M4) : envoi d'un message, 10/min par jeton. */
export const meetingDiscussionSendRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => meetingLiveTokenKey(req, 'discussion-envoi'),
  handler: meetingLiveTooMany,
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Webhook LiveKit (spec 045, R4) : 3000/min par IP, applique AVANT la lecture du corps et
 * la verification de signature (qui reste toujours exigee). LiveKit envoie TOUS ses
 * evenements (entrees, sorties, pistes) a cette URL depuis une seule IP : une AG de
 * 300 participants en produit des centaines par minute, et un `egress_ended` refuse
 * ici ne serait rattrape que par la reconciliation de la liste des enregistrements.
 */
export const livekitWebhookRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 3000,
  keyGenerator: req => `livekit-webhook:${clientIpKey(req)}`,
  message: limitMessage(language => t('Trop de requêtes.', undefined, language)),
  standardHeaders: true,
  legacyHeaders: false
});

/** Rejoindre et voter : 30/min par jeton. */
export const meetingLiveActionRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => meetingLiveTokenKey(req, 'action'),
  handler: meetingLiveTooMany,
  standardHeaders: true,
  legacyHeaders: false
});

// ---------------------------------------------------------------------------
// Paiement mobile des copropriétaires (spec 042)
// ---------------------------------------------------------------------------

/** Test de connexion PaySecureHub d'une copropriété : appelle le fournisseur. 10 par minute et par utilisateur. */
export const syndicGatewayTestRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `syndic-gw-test:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Solde fournisseur d'une copropriété : appelle le fournisseur. 10 par minute et par utilisateur. */
export const syndicGatewayBalanceRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `syndic-gw-balance:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Écritures gestionnaire du paiement en ligne (configuration, vérification, décision, reversement, lien). 20 par minute et par utilisateur. */
export const syndicGatewayWriteRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => `syndic-gw-write:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Écritures gestionnaire du paiement mobile money déclaré (numéros, réglages, validation, rejet, déclaration pour un tiers, spec 047). 20 par minute et par utilisateur. */
export const syndicDeclaredWriteRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => `syndic-declared-write:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Consultation des captures de paiements déclarés (fichiers privés, spec 047) : 60 par minute et par utilisateur. */
export const syndicDeclaredProofReadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: req => `syndic-declared-proof:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Déclaration de paiement mobile money depuis le portail copropriétaire (spec 047, contrat §2.4) :
 * 10 par minute et par compte (repli sur l'IP), posé APRÈS `authenticate` et AVANT le parseur multipart.
 */
export const coOwnerDeclarationCreateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `coowner-declaration-create:${req.user?.userId ?? clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

const proofReadMessage = () => ({
  success: false,
  code: 'RATE_LIMITED',
  message: t('Trop de lectures automatiques. Réessayez plus tard ou saisissez les champs à la main.')
});

const coOwnerProofReadPerMinute = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: req => `coowner-proof-read-min:${req.user?.userId ?? clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json(proofReadMessage());
  },
  standardHeaders: true,
  legacyHeaders: false
});

const coOwnerProofReadPerDay = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 30,
  keyGenerator: req => `coowner-proof-read-day:${req.user?.userId ?? clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json(proofReadMessage());
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Lecture IA d'une capture depuis le portail copropriétaire (spec 047, contrat §2.3) : 5 par minute et
 * 30 par jour par compte (repli sur l'IP), posés APRÈS `authenticate` et AVANT le parseur multipart.
 */
export const coOwnerProofReadLimiter = (req: Request, res: Response, next: NextFunction): void => {
  coOwnerProofReadPerMinute(req, res, error => {
    if (error) next(error);
    else coOwnerProofReadPerDay(req, res, next);
  });
};

/** Lien « Payer cet appel » (spec 042), consultation : 30 par minute et par IP, avant toute vérification du jeton. Mêmes en-têtes anti-cache que les liens sécurisés. */
export const chargePaymentViewRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => `charge-payment-view:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Lien « Payer cet appel », démarrage du paiement : 10 par minute et par IP (chaque appel peut créer un paiement chez l'agrégateur). */
export const chargePaymentStartRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `charge-payment-start:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Lien « Payer cet appel », statut : la page interroge toutes les 3 s ; seau dédié de 90 par minute et par IP. */
export const chargePaymentStatusRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  keyGenerator: req => `charge-payment-status:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

// ---------------------------------------------------------------------------
// Paiement en ligne du locatif (spec 049)
// ---------------------------------------------------------------------------

/** Vérification manuelle d'un paiement en ligne locatif (appelle le fournisseur). 20 par minute et par utilisateur. */
export const rentalOnlineVerifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => `rental-online-verify:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Décision d'un paiement en ligne locatif en REVIEW. 20 par minute et par utilisateur. */
export const rentalOnlineResolveLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => `rental-online-resolve:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Reversement du compte de collecte locatif. 20 par minute et par utilisateur. */
export const rentalCollectionPayoutLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => `rental-collection-payout:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Compte de collecte locatif (appelle le fournisseur). 10 par minute et par utilisateur. */
export const rentalCollectionAccountLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `rental-collection-account:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Portail locataire : disponibilité du paiement en ligne. 60 par minute et par IP. */
export const rentalPortalOnlinePaymentAvailabilityLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: req => `rental-portal-online-availability:${clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Portail locataire : démarrage d'un paiement en ligne (crée un paiement chez l'agrégateur). 10 par minute et par utilisateur. */
export const rentalPortalOnlinePaymentStartLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `rental-portal-online-start:${req.user?.userId ?? clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Portail locataire : statut d'un paiement en ligne. 60 par minute et par utilisateur. */
export const rentalPortalOnlinePaymentStatusLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: req => `rental-portal-online-status:${req.user?.userId ?? clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Baseline limiter applied to the whole API.
 * Sized well above normal single-user traffic; the per-endpoint limiters above
 * remain the tight ones on sensitive routes.
 */
/**
 * Le webhook LiveKit (spec 045) a son propre limiteur (`livekitWebhookRateLimiter`) : le plancher
 * global (1000/15 min par IP) couperait des evenements legitimes d'un meme serveur LiveKit.
 */
export function isLivekitWebhookPath(path: string): boolean {
  return path === '/api/webhooks/livekit' || path.startsWith('/api/webhooks/livekit/');
}

export const globalApiRateLimiter = rateLimit({
  keyGenerator: req => clientIpKey(req),
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000,
  message: limitMessage(language =>
    t('Trop de requêtes. Veuillez réessayer dans quelques minutes.', undefined, language)
  ),
  standardHeaders: true,
  legacyHeaders: false,
  // Health checks and static uploads must not consume the budget.
  // L'AG en direct (spec 043) interroge toutes les 3 s depuis une IP souvent partagee : elle a ses
  // propres limiteurs (600/min par IP, 60/min par jeton), le plancher global la couperait trop tot.
  skip: req =>
    req.path === '/health' ||
    req.path.startsWith('/uploads/') ||
    req.path.startsWith('/api/public/assemblees/') ||
    isLivekitWebhookPath(req.path)
});

/**
 * Portail copropriétaire : routes qui produisent ou servent un PDF
 * (`/quittances/:receiptId/fichier`, `/lots/:lotId/releve`). 30 par minute
 * et par utilisateur — posé APRÈS `authenticate` et la garde du portail,
 * donc `req.user` est connu ; l'adresse IP ne sert que de repli.
 */
export const coOwnerPortalPdfRateLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 30,
  keyGenerator: req => `coowner-pdf:${req.user?.userId ?? clientIpKey(req)}`,
  message: limitMessage(language =>
    t('Trop de requêtes. Veuillez réessayer dans quelques minutes.', undefined, language)
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Portail copropriétaire : délivrance d'un lien personnel d'AG en direct
 * (spec 043). Chaque appel crée un lien : 10 par minute et par compte.
 */
export const coOwnerMeetingAccessRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `coowner-meeting-access:${req.user?.userId ?? clientIpKey(req)}`,
  message: limitMessage(language =>
    t('Trop de requêtes. Veuillez réessayer dans quelques minutes.', undefined, language)
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Lot S4 : avis d'appel de charges PDF du portail copropriétaire. Chaque
 * demande rend un PDF (identité, images) : 20 par minute et par compte
 * (repli sur l'adresse IP sans session), bien au-dessus d'un usage normal.
 */
export const coOwnerChargeNoticeRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => (req.user?.userId ? `user:${req.user.userId}` : `ip:${clientIpKey(req)}`),
  message: limitMessage(language =>
    t('Trop de téléchargements. Veuillez réessayer dans une minute.', undefined, language)
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Clé d'un limiteur « par utilisateur et par agence » (routes authentifiées,
 * après `authenticate` et `requireTenantAccess`) : un collaborateur de deux
 * agences a un budget dans chacune, et deux collaborateurs derrière la même
 * IP ne se partagent pas le leur.
 */
function userTenantKey(req: Request): string {
  const tenantId = req.tenantContext?.tenantId || 'aucune-agence';
  return `${req.user?.userId ?? 'anonyme'}:${tenantId}`;
}

/** Lot S3 : impression groupée des quittances, coûteuse (PDF de centaines de pages). 5 par minute. */
export const receiptPrintRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: userTenantKey,
  message: limitMessage(
    language => t("Trop d'impressions de quittances en peu de temps. Réessayez dans une minute.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

const receiptBatchLimitMessage = limitMessage(
  language =>
    t('Trop de générations groupées de quittances en peu de temps. Réessayez dans une minute.', undefined, language),
  'RATE_LIMITED'
);

/** Quittances locatives : génération groupée (rendu DOCX de jusqu'à 50 paiements). 5 par minute. */
export const receiptBatchRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: req => `rental-receipt-batch:${userTenantKey(req)}`,
  message: receiptBatchLimitMessage,
  standardHeaders: true,
  legacyHeaders: false
});

/** Quittances locatives : plafond de lots par AGENCE (tous utilisateurs confondus). 6 par minute. */
export const receiptBatchTenantRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 6,
  keyGenerator: req => `rental-receipt-batch-tenant:${req.tenantContext?.tenantId ?? 'aucune-agence'}`,
  message: receiptBatchLimitMessage,
  standardHeaders: true,
  legacyHeaders: false
});

/** Quittances locatives : téléchargement groupé en archive ZIP (jusqu'à 50 fichiers). 10 par minute. */
export const receiptArchiveRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `rental-receipt-archive:${userTenantKey(req)}`,
  message: limitMessage(
    language => t('Trop de téléchargements groupés en peu de temps. Réessayez dans une minute.', undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/** Lot S3 : renvoi par e-mail d'un reçu ou d'une quittance. 30 par heure. */
export const receiptResendRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  keyGenerator: userTenantKey,
  message: limitMessage(
    language => t("Trop de renvois d'e-mails en peu de temps. Réessayez plus tard.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Générateur de documents : génération (rendu PDF/DOCX + écriture de fichier + numéro). 30 par minute
 * par utilisateur et par agence ; posé APRÈS `authenticate` / `requireTenantAccess` (clé disponible).
 */
export const documentGenerateRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => `document-generate:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de documents générés en peu de temps. Réessayez dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Lot S4 : exécution manuelle d'une programmation d'appels de charges (relit et réécrit les répartitions budgétaires). 10 par minute. */
export const chargeScheduleExecuteRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: userTenantKey,
  message: limitMessage(
    language =>
      t("Trop d'exécutions de programmations en peu de temps. Réessayez dans une minute.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/** Lot S4 : avis d'appel de charges PDF côté gestion (génère un PDF à chaque appel). 30 par minute. */
export const chargeCallNoticeRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: userTenantKey,
  message: limitMessage(
    language =>
      t("Trop de téléchargements d'avis d'appel en peu de temps. Réessayez dans une minute.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Patrimoine : projection, simulation et exécution d'un scénario. Un appel
 * recharge le patrimoine de l'agence et calcule jusqu'à 30 ans de trajectoires,
 * bien plus coûteux qu'une lecture. 30 par minute, par utilisateur ET par
 * agence (posé après `authenticate` et `requireTenantAccess`, avant les gardes
 * lourdes). Compteurs en mémoire, purgés à chaque fenêtre.
 */
export const patrimoineProjectionRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: userTenantKey,
  message: limitMessage(
    language => t('Trop de calculs de projection en peu de temps. Réessayez dans une minute.', undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Patrimoine : export PDF ou Excel de la situation patrimoniale. Un appel recharge
 * actifs, valorisations et prêts de l'espace puis construit un fichier en mémoire :
 * coûteux, et atteignable par tout compte auto-inscrit (espace PARTICULIER).
 * 10 par minute, par utilisateur ET par agence (posé après `authenticate` et
 * `requireTenantAccess`, avant les gardes lourdes). Compteurs en mémoire, purgés à chaque fenêtre.
 */
export const patrimoineExportRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: userTenantKey,
  message: limitMessage(
    language => t("Trop d'exports en peu de temps. Réessayez dans une minute.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * ImmoCopilot : chaque tour de chat appelle un fournisseur LLM payant.
 * 20 par minute et, en plus, 300 par jour, par utilisateur ET par agence
 * (posés après `authenticate` et `requireTenantAccess`). Compteurs en mémoire
 * PAR instance d'API : avec N instances, le plafond effectif est N × la valeur
 * configurée.
 */
export const aiChatRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: userTenantKey,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t("Trop de messages envoyés à l'assistant. Réessayez dans une minute.")
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

export const aiChatDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 300,
  keyGenerator: userTenantKey,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t("Limite quotidienne de l'assistant atteinte. Réessayez demain.")
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * ImmoCopilot : plafond PAR AGENCE, en complément des limites par utilisateur
 * (sinon une agence de N collaborateurs consommerait N × 300 appels par jour).
 * Clé = agence seule ; plafonds `AI_TENANT_MINUTE_LIMIT` et
 * `AI_TENANT_DAILY_LIMIT` (`config/env.ts`). Posés APRÈS les limiteurs par
 * utilisateur, pour qu'un utilisateur déjà bloqué ne consomme pas le budget
 * commun. Compteurs en mémoire PAR instance d'API : avec N instances, le plafond
 * effectif est N × la valeur configurée.
 */
function tenantKey(req: Request): string {
  return req.tenantContext?.tenantId || 'aucune-agence';
}

export const aiTenantChatRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => env.AI_TENANT_MINUTE_LIMIT,
  keyGenerator: tenantKey,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t("Trop de messages envoyés à l'assistant par votre agence. Réessayez dans une minute.")
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

export const aiTenantDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: () => env.AI_TENANT_DAILY_LIMIT,
  keyGenerator: tenantKey,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t("Limite quotidienne de l'assistant atteinte pour votre agence. Réessayez demain.")
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** ImmoCopilot : confirmation d'une proposition (génère un document). 10 par minute. */
export const aiActionRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: userTenantKey,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de confirmations en peu de temps. Réessayez dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * ImmoCopilot : refus d'une proposition. Compteur SÉPARÉ de `aiActionRateLimiter` (clé préfixée) : refuser
 * n'écrit rien, et un lot de refus ne doit pas bloquer une confirmation légitime. Plafond plus souple
 * (30 par minute) ; toute requête compte, jeton invalide compris, pour que la route ne serve pas à tester
 * des jetons sans limite.
 */
export const aiRejectRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => `ai-reject:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de refus en peu de temps. Réessayez dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * ImmoCopilot : lectures qui rejouent une analyse enregistrée (partage, épingle, téléchargement), chaque
 * appel relançant l'outil d'origine. Plafond `AI_REPLAY_MINUTE_LIMIT` (60 par défaut) par utilisateur ET par
 * agence, dimensionné pour l'accueil (une requête par analyse épinglée, rechargée au retour de focus).
 * Compte des requêtes, pas des rejeux (une conversation partagée en rejoue plusieurs) : limites connues dans
 * `docs/architecture/ai-limiteurs.md`. Compteur en mémoire, par instance d'API. Les écritures qui rejouent
 * restent sous `aiActionRateLimiter`.
 */
export const aiReplayRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => env.AI_REPLAY_MINUTE_LIMIT,
  keyGenerator: req => `ai-replay:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t("Trop d'analyses ouvertes ou téléchargées en peu de temps. Réessayez dans une minute.")
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Export du journal d'audit de la plateforme (ADR-006, phase 4) : lourd, réservé au super-admin. 5 par 10 minutes. */
export const auditExportRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: req => `audit-export:${req.user?.userId ?? 'anonyme'}`,
  message: limitMessage(
    language =>
      t("Trop d'exports du journal d'audit en peu de temps. Réessayez dans quelques minutes.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/** Regeneration du lien d'invitation d'une agence (super-admin) : 20 par 10 minutes et par utilisateur. */
export const invitationLinkRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  keyGenerator: req => `invitation-link:${req.user?.userId ?? 'anonyme'}`,
  message: limitMessage(
    language =>
      t("Trop de liens d'invitation générés en peu de temps. Réessayez dans quelques minutes.", undefined, language),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

/** Démarrage d'un accès support au compte d'un client (spec 050, super-admin) : 10 par 10 minutes et par utilisateur. */
export const impersonationStartRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: req => `impersonation-start:${req.user?.userId ?? 'anonyme'}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t("Trop d'accès support démarrés en peu de temps. Réessayez dans quelques minutes.")
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Vérification d'intégrité du journal d'audit (ADR-006, phase 5) : relit des journées entières. 10 par 10 minutes. */
export const auditIntegrityRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: req => `audit-integrity:${req.user?.userId ?? 'anonyme'}`,
  message: limitMessage(
    language =>
      t(
        "Trop de vérifications d'intégrité du journal en peu de temps. Réessayez dans quelques minutes.",
        undefined,
        language
      ),
    'RATE_LIMITED'
  ),
  standardHeaders: true,
  legacyHeaders: false
});

// ---------------------------------------------------------------------------
// Signature électronique publique (spec 044) : /api/public/signatures/:token
// ---------------------------------------------------------------------------

function signatureLimitHandler(_req: Request, res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.status(429).json({ success: false, message: t('Trop de requêtes. Veuillez réessayer dans une minute.') });
}

/** Consultation de la page de signature et du PDF : 60 par minute et par IP, avant toute vérification du jeton. */
export const signaturePublicRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: req => `signature-public:${clientIpKey(req)}`,
  handler: signatureLimitHandler,
  standardHeaders: true,
  legacyHeaders: false
});

/** Envoi de code (coûte un message) : 10 par 15 minutes et par IP. */
export const signatureOtpRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: req => `signature-otp:${clientIpKey(req)}`,
  handler: signatureLimitHandler,
  standardHeaders: true,
  legacyHeaders: false
});

/** Signature et refus (devinette du code) : 20 par 15 minutes et par IP, en plus du plafond d'essais par code. */
export const signatureActionRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => `signature-action:${clientIpKey(req)}`,
  handler: signatureLimitHandler,
  standardHeaders: true,
  legacyHeaders: false
});

/** Vérification du code avant consultation (devinette du code) : 20 par 15 minutes et par IP, en plus du plafond d'essais par code. */
export const signatureOtpVerifyRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => `signature-otp-verify:${clientIpKey(req)}`,
  handler: signatureLimitHandler,
  standardHeaders: true,
  legacyHeaders: false
});

/** Lien de signature du prestataire (coûte un appel au prestataire) : 20 par 15 minutes et par IP. */
export const signatureExternalLinkRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: req => `signature-external-link:${clientIpKey(req)}`,
  handler: signatureLimitHandler,
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Envoi de messages (messagerie interne, agence et portails) : 30 par minute et par utilisateur
 * (clé agence + utilisateur, repli sur l'IP). Posé APRÈS `authenticate` et la garde (pour
 * disposer de l'utilisateur et de l'agence) et AVANT le contrôleur.
 */
export const messagingSendRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: req => {
    const tenantId =
      req.tenantContext?.tenantId ??
      req.coOwnerPortal?.scope?.tenantId ??
      req.tenantPortal?.tenantId ??
      req.ownerPortal?.tenantId ??
      'sans-agence';
    return `messaging-send:${tenantId}:${req.user?.userId ?? clientIpKey(req)}`;
  },
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Envoi de test WhatsApp (`POST .../whatsapp-notification-config/test-send`) :
 * chaque appel déclenche un vrai message facturable. Deux limiteurs chaînés,
 * l'un par utilisateur, l'autre par agence (un seul collaborateur ne peut pas
 * épuiser le quota des autres, et plusieurs ne peuvent pas contourner le
 * plafond d'agence). Magasin en mémoire de processus, comme les autres
 * limiteurs de ce fichier. À placer APRÈS `authenticate` et `requireTenantAccess`.
 */
export const WHATSAPP_TEST_SEND_USER_LIMIT = { windowMs: 60 * 1000, max: 5 };
export const WHATSAPP_TEST_SEND_TENANT_LIMIT = { windowMs: 60 * 60 * 1000, max: 20 };

const testSendLimitedHandler = (_req: Request, res: Response): void => {
  res.status(429).json({
    success: false,
    error: 'Too Many Requests',
    message: t("Trop d'envois de test. Veuillez réessayer dans quelques instants.")
  });
};

export const whatsappTestSendUserRateLimiter = rateLimit({
  ...WHATSAPP_TEST_SEND_USER_LIMIT,
  keyGenerator: req => `wa-test-user:${req.user?.userId ?? 'anonyme'}`,
  handler: testSendLimitedHandler,
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Renvoi d'une notification depuis le journal (agence ou plateforme) : 10 renvois par
 * minute et par utilisateur. Pose APRES les gardes, AVANT le controleur.
 */
export const notificationResendRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: req => `notification-resend:${req.user?.userId ?? clientIpKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

export const whatsappTestSendTenantRateLimiter = rateLimit({
  ...WHATSAPP_TEST_SEND_TENANT_LIMIT,
  keyGenerator: req => `wa-test-tenant:${req.tenantContext?.tenantId ?? 'inconnue'}`,
  handler: testSendLimitedHandler,
  standardHeaders: true,
  legacyHeaders: false
});

export const whatsappTestSendRateLimiter = [whatsappTestSendUserRateLimiter, whatsappTestSendTenantRateLimiter];

/**
 * Invitation au groupe WhatsApp en masse (`POST .../group-invite/send-all`) :
 * chaque appel envoie un message facturable à tous les contacts. 3 par heure et
 * par agence. À placer APRÈS `requireTenantAccess`.
 */
export const WHATSAPP_GROUP_INVITE_ALL_TENANT_LIMIT = { windowMs: 60 * 60 * 1000, max: 3 };

export const whatsappGroupInviteAllRateLimiter = rateLimit({
  ...WHATSAPP_GROUP_INVITE_ALL_TENANT_LIMIT,
  keyGenerator: req => `wa-invite-all:${req.tenantContext?.tenantId ?? 'inconnue'}`,
  handler: (_req, res) => {
    res.status(429).json({ success: false, code: 'RATE_LIMITED', message: t('Trop de requêtes.') });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/** Écritures sur les comptes de réception (alias, QR ; spec 048, lot Q). 20 par minute et par utilisateur. */
export const receivingAccountWriteRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: req => `receiving-account-write:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Image du QR d'un compte de réception (fichier privé ; gestion et portails, spec 048, lot Q).
 * 60 par minute et par utilisateur ; posé après `authenticate` et la garde d'agence ou de portail.
 */
export const receivingAccountQrReadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: req => `receiving-account-qr:${userTenantKey(req)}`,
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      message: t('Trop de requêtes. Veuillez réessayer dans une minute.')
    });
  },
  standardHeaders: true,
  legacyHeaders: false
});

/**
 * Avis sur les fiches d'aide interne (`POST /api/help/feedback`) : 10 par minute et 100 par jour,
 * par utilisateur (par adresse en dernier recours). Posés après `authenticate`, avant le contrôleur.
 */
const helpFeedbackLimitedHandler = (_req: Request, res: Response): void => {
  res.status(429).json({
    success: false,
    code: 'RATE_LIMITED',
    message: t("Trop d'avis envoyés en peu de temps. Veuillez réessayer plus tard.")
  });
};

const helpFeedbackKey = (req: Request): string => `help-feedback:${req.user?.userId ?? clientIpKey(req)}`;

export const helpFeedbackRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyGenerator: helpFeedbackKey,
  handler: helpFeedbackLimitedHandler,
  standardHeaders: true,
  legacyHeaders: false
});

export const helpFeedbackDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: 100,
  keyGenerator: helpFeedbackKey,
  handler: helpFeedbackLimitedHandler,
  standardHeaders: true,
  legacyHeaders: false
});
