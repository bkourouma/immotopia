import { Request, Response } from 'express';
import { asyncHandler, BadRequestError, UnauthorizedError } from '../middleware/error-middleware';
import { impersonationTargetsQuerySchema, startImpersonationSchema } from '../lib/impersonation/schemas';
import {
  endImpersonationSession,
  IMPERSONATION_DURATION_MS,
  impersonationReturnPath,
  listImpersonationTargets,
  startImpersonation
} from '../services/impersonation-service';
import { refreshAccessToken } from '../services/auth-service';
import { clearAuthCookies, setAccessTokenCookie, setAuthCookies } from '../utils/auth-cookies';
import { t } from '../i18n';

/**
 * Accès support du super-admin au compte d'un client (spec 050).
 *
 * GET  /api/admin/impersonation/targets?tenantId=  comptes proposés pour une agence
 * POST /api/admin/impersonation                    ouvre l'accès (cookie accessToken remplacé)
 * POST /api/auth/impersonation/stop                le termine et rend sa session au super-admin
 */

/** Comptes de l'agence que le super-admin peut prendre en main. */
export const listImpersonationTargetsHandler = asyncHandler(async (req: Request, res: Response) => {
  const { tenantId } = impersonationTargetsQuerySchema.parse(req.query);
  const data = await listImpersonationTargets(tenantId);
  res.status(200).json({ success: true, data });
});

/**
 * Ouvre l'accès. Le cookie `refreshToken` n'est PAS touché (il reste celui du
 * super-admin, c'est lui qui permet de revenir) ; aucun jeton de rafraîchissement
 * n'est créé pour la cible et sa dernière connexion n'est pas modifiée.
 */
export const startImpersonationHandler = asyncHandler(async (req: Request, res: Response) => {
  const body = startImpersonationSchema.parse(req.body ?? {});
  const actor = req.user;
  if (!actor?.userId) throw new UnauthorizedError();

  const started = await startImpersonation({
    actor: { userId: actor.userId, email: actor.email },
    claims: actor,
    targetUserId: body.targetUserId,
    tenantId: body.tenantId,
    reason: body.reason,
    meta: { ip: req.ip ?? null, userAgent: req.get('user-agent') ?? null }
  });

  setAccessTokenCookie(res, started.accessToken, IMPERSONATION_DURATION_MS);
  res.status(200).json({
    success: true,
    data: { sessionId: started.sessionId, expiresAt: started.expiresAt.toISOString(), target: started.target }
  });
});

/**
 * Termine l'accès support, puis restaure la session du super-admin à partir de
 * son cookie `refreshToken` (comme `/auth/refresh`). Si la restauration échoue,
 * les cookies sont effacés (401) : le super-admin se reconnecte.
 */
export const stopImpersonationHandler = asyncHandler(async (req: Request, res: Response) => {
  const claims = req.user;
  if (!claims?.impersonationSessionId || !claims.impersonatorId) {
    throw new BadRequestError(t('Aucun accès support en cours.'));
  }

  const session = await endImpersonationSession(claims.impersonationSessionId, 'STOPPED', {
    ip: req.ip ?? null,
    userAgent: req.get('user-agent') ?? null
  });
  const returnTo = impersonationReturnPath(session?.originTenantId);

  const refreshToken = req.cookies?.refreshToken;
  try {
    if (!refreshToken) throw new UnauthorizedError(t('Session invalide. Veuillez vous reconnecter.'));
    // Le cookie de rafraîchissement doit être celui de l'initiateur : le service le vérifie
    // AVANT la rotation (le jeton d'un tiers n'est jamais touché).
    const result = await refreshAccessToken(refreshToken, req.headers['user-agent'], {
      expectedUserId: claims.impersonatorId
    });
    if (result.refreshToken === null) {
      setAccessTokenCookie(res, result.accessToken);
    } else {
      setAuthCookies(res, result.accessToken, result.refreshToken);
    }
  } catch (error) {
    if (!(error instanceof UnauthorizedError)) throw error;
    clearAuthCookies(res);
    res.status(401).json({ success: false, message: error.message });
    return;
  }

  res.status(200).json({ success: true, data: { returnTo } });
});
