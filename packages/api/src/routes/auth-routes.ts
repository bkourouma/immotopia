import { Router, Request, Response, NextFunction } from 'express';
import passport from 'passport';
import crypto from 'crypto';
import {
  register,
  verifyEmailHandler,
  resendVerification,
  login,
  refresh,
  getMe,
  logout,
  forgotPasswordHandler,
  resetPasswordHandler,
  updateMyLanguage
} from '../controllers/auth-controller';
import { acceptInvitationHandler } from '../controllers/invitation-controller';
import {
  validate,
  registerSchema,
  loginSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema
} from '../middleware/validation-middleware';
import {
  registrationRateLimiter,
  resendVerificationRateLimiter,
  loginRateLimiter,
  loginLockedRefusalRateLimiter,
  forgotPasswordRateLimiter,
  refreshRateLimiter,
  resetPasswordRateLimiter,
  invitationAcceptRateLimiter
} from '../middleware/rate-limit-middleware';
import { authenticate, optionalAuthenticate } from '../middleware/auth-middleware';
import { asyncHandler } from '../middleware/error-middleware';
import { stopImpersonationHandler } from '../controllers/impersonation-controller';
import { setAuthCookies } from '../utils/auth-cookies';
import { frontendUrl, isProduction } from '../config/env';
import { isGoogleOAuthEnabled, GoogleUser } from '../config/passport';
import { logger } from '../utils/logger';
import { issueGoogleSession } from '../services/auth-service';

const router = Router();

// Register and Login
// Le limiteur passe APRÈS la validation : une requête invalide ne consomme pas le quota d'inscription.
router.post('/register', validate(registerSchema), registrationRateLimiter, asyncHandler(register));
// Deux seaux : les échecs ordinaires (5 / 15 min) et, à part, les refus pendant un verrou
// (30 / 15 min), que le premier ne compte pas (voir rate-limit-middleware).
router.post('/login', loginRateLimiter, loginLockedRefusalRateLimiter, validate(loginSchema), asyncHandler(login));

// Email Verification
router.get('/verify-email', asyncHandler(verifyEmailHandler));
router.post(
  '/resend-verification',
  resendVerificationRateLimiter,
  validate(resendVerificationSchema),
  resendVerification
);

// Token Management
router.post('/refresh', refreshRateLimiter, asyncHandler(refresh));
router.post('/logout', logout);
// Fin d'un accès support (spec 050) : authentifié, seule écriture permise avec la déconnexion.
router.post('/impersonation/stop', authenticate, stopImpersonationHandler);

// Password Management
router.post('/forgot-password', forgotPasswordRateLimiter, validate(forgotPasswordSchema), forgotPasswordHandler);
router.post(
  '/reset-password',
  resetPasswordRateLimiter,
  validate(resetPasswordSchema),
  asyncHandler(resetPasswordHandler)
);

// Invitation Acceptance (public route, session optionnelle : un compte
// EXISTANT doit etre accepte depuis SA propre session — voir invitation-service.ts).
router.post('/invitations/accept', invitationAcceptRateLimiter, optionalAuthenticate, acceptInvitationHandler);

// User Info
router.get('/me', authenticate, asyncHandler(getMe));

// Langue preferee du compte : elle suit l'utilisateur d'un appareil a l'autre,
// et decide de la langue des e-mails envoyes hors requete.
router.patch('/me/language', authenticate, asyncHandler(updateMyLanguage));

/**
 * Google OAuth
 *
 * The `state` parameter defends against login CSRF (an attacker completing the
 * flow with their own Google account so the victim ends up signed in as them).
 * We generate a random value, keep it in a short-lived httpOnly cookie, hand it
 * to Google, and require the two to match on the callback. This avoids adding a
 * server-side session store just for the OAuth handshake.
 */
const OAUTH_STATE_COOKIE = 'oauthState';
const OAUTH_STATE_MAX_AGE_MS = 10 * 60 * 1000; // 10 minutes

function oauthFailureRedirect(res: Response, reason: string): void {
  res.redirect(`${frontendUrl}/login?error=${encodeURIComponent(reason)}`);
}

/**
 * Quels fournisseurs externes ce serveur sait-il réellement honorer ?
 *
 * Publique et sans authentification : l'écran de connexion l'interroge avant
 * d'afficher ses boutons. Ne renvoie que des booléens, jamais un identifiant
 * client ni quoi que ce soit de sensible.
 */
router.get('/providers', (_req: Request, res: Response) => {
  res.json({ success: true, data: { google: isGoogleOAuthEnabled() } });
});

/**
 * Refuse proprement quand la stratégie Google n'a pas été enregistrée.
 *
 * Sans ce garde-fou, `passport.authenticate('google')` levait
 * `Unknown authentication strategy "google"`, que le gestionnaire d'erreurs
 * transformait en 500 `INTERNAL` — un message qui ne dit pas que le serveur
 * n'a tout simplement pas d'identifiants Google.
 */
function requireGoogleOAuth(req: Request, res: Response, next: NextFunction): void {
  if (isGoogleOAuthEnabled()) {
    next();
    return;
  }

  logger.warn('Tentative de connexion Google alors que le fournisseur est non configuré', {
    path: req.path
  });

  // Le clic vient du navigateur : un JSON 503 en pleine page est illisible.
  oauthFailureRedirect(res, 'google_unavailable');
}

router.get('/google', requireGoogleOAuth, (req: Request, res: Response, next: NextFunction) => {
  const state = crypto.randomBytes(32).toString('hex');

  res.cookie(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    maxAge: OAUTH_STATE_MAX_AGE_MS,
    path: '/api/auth'
  });

  passport.authenticate('google', { scope: ['profile', 'email'], state })(req, res, next);
});

/** Verify the state returned by Google against the cookie, in constant time. */
function verifyOAuthState(req: Request, res: Response, next: NextFunction): void {
  const expected = req.cookies?.[OAUTH_STATE_COOKIE];
  const received = typeof req.query.state === 'string' ? req.query.state : '';

  // Single use, whatever the outcome.
  res.clearCookie(OAUTH_STATE_COOKIE, { path: '/api/auth' });

  const expectedBuf = Buffer.from(String(expected || ''));
  const receivedBuf = Buffer.from(received);

  if (!expected || expectedBuf.length !== receivedBuf.length || !crypto.timingSafeEqual(expectedBuf, receivedBuf)) {
    logger.warn('Google OAuth state mismatch', { hasCookie: Boolean(expected) });
    oauthFailureRedirect(res, 'invalid_state');
    return;
  }

  next();
}

router.get(
  '/google/callback',
  requireGoogleOAuth,
  verifyOAuthState,
  (req: Request, res: Response, next: NextFunction) => {
    passport.authenticate('google', { session: false }, (err: Error | null, user: any) => {
      if (err || !user) {
        logger.warn('Google OAuth authentication failed', { error: err?.message });
        oauthFailureRedirect(res, 'auth_failed');
        return;
      }
      req.user = user;
      next();
    })(req, res, next);
  },
  async (req: Request, res: Response) => {
    try {
      // Compte déjà contrôlé par `resolveGoogleUser` (actif, adresse vérifiée par Google).
      const user = req.user as unknown as GoogleUser;
      const { accessToken, refreshToken } = await issueGoogleSession(user, req.headers['user-agent']);

      setAuthCookies(res, accessToken, refreshToken);

      res.redirect(`${frontendUrl}/auth/callback?success=true`);
    } catch (error) {
      logger.error('Google callback error', { error });
      oauthFailureRedirect(res, 'auth_failed');
    }
  }
);

export default router;
