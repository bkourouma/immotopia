import { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../utils/jwt-utils';
import { t } from '../i18n';
import { setAuditActor, setSupportAuditActor } from '../utils/request-context';
import { JWTPayload } from '../types/auth-types';
import { checkImpersonationAccess, IMPERSONATION_READ_ONLY_CODE } from '../services/impersonation-service';
import { traceSupportRequest } from './audit-access-middleware';

/** Renseigne l'acteur du journal d'audit à partir du jeton vérifié. */
function recordActor(user: { userId: string; email: string; globalRole: string }): void {
  setAuditActor({
    userId: user.userId,
    label: user.email,
    type: user.globalRole === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'USER'
  });
}

/** Méthodes qui ne modifient rien : seules permises pendant un accès support. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Seules écritures permises en accès support : mettre fin à l'accès (stop) et se
 * déconnecter. Liste exacte, comparée au chemin normalisé (sans paramètres,
 * sans barre finale, en minuscules : Express route de la même façon).
 */
const SUPPORT_WRITE_ALLOWLIST: ReadonlySet<string> = new Set([
  'POST /api/auth/impersonation/stop',
  'POST /api/auth/logout'
]);

function isAllowedSupportWrite(req: Request): boolean {
  const path = (req.originalUrl || req.url || '').split('?')[0].replace(/\/+$/, '').toLowerCase();
  return SUPPORT_WRITE_ALLOWLIST.has(`${req.method.toUpperCase()} ${path}`);
}

/**
 * Jeton d'accès support (spec 050) : la session est relue en base à chaque
 * requête (ouverte, non expirée, initiateur toujours super-admin actif), puis
 * toute écriture hors liste blanche est refusée. Répond lui-même en cas de refus
 * et renvoie `false` ; l'acteur d'audit désigne le super-admin, et la requête
 * est tracée (`IMPERSONATION_REQUEST`) à la fin de la réponse, refus compris.
 */
async function enforceSupportAccess(req: Request, res: Response, claims: JWTPayload): Promise<boolean> {
  const access = await checkImpersonationAccess(claims);
  if (!access.ok) {
    res.status(401).json({ message: t('Jeton invalide ou expiré.') });
    return false;
  }
  const sessionId = claims.impersonationSessionId as string;
  // Posés AVANT le contrôle de lecture seule : le refus 403 est tracé lui aussi.
  setSupportAuditActor(
    { userId: claims.impersonatorId as string, email: access.impersonatorEmail as string },
    access.targetEmail as string,
    sessionId
  );
  traceSupportRequest(req, res, sessionId);
  if (!SAFE_METHODS.has(req.method.toUpperCase()) && !isAllowedSupportWrite(req)) {
    res.status(403).json({
      success: false,
      code: IMPERSONATION_READ_ONLY_CODE,
      message: t('Accès support en lecture seule : cette action est désactivée.')
    });
    return false;
  }
  // L'agence de la session, relue en base, reste sur l'identité : `requireTenantAccess`
  // et les gardes de portail n'ouvrent qu'elle (constat A1-01).
  req.user = { ...claims, impersonationTenantId: access.tenantId };
  return true;
}

function readToken(req: Request): string | undefined {
  // Try to get token from cookies first (for browser requests)
  let token = req.cookies?.accessToken;

  // Fallback to Authorization header (for API clients)
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader) {
      token = authHeader.split(' ')[1]; // Bearer <token>
    }
  }
  return token || undefined;
}

export const authenticate = (req: Request, res: Response, next: NextFunction) => {
  // Deja authentifie pour CETTE requete : on ne recommence pas.
  //
  // Ce n'est pas une micro-optimisation. Douze routeurs du module financier
  // sont montes sur `/api`, et chacun pose sa propre garde sur le prefixe
  // `/tenants/:tenantId/finance`. Express execute le `use` de CHAQUE routeur
  // dont le prefixe correspond, jusqu'a trouver la route : une seule requete
  // financiere verifiait donc le jeton jusqu'a douze fois.
  //
  // Le resultat est identique — le jeton d'une requete ne change pas en cours
  // de route — et le travail cryptographique est fait une fois.
  if (req.user) {
    next();
    return;
  }

  const token = readToken(req);

  if (!token) {
    res.status(401).json({ message: t("Jeton d'authentification manquant.") });
    return;
  }

  const decoded = verifyToken(token);

  if (!decoded) {
    // 401, et non 403 : un jeton expiré ou illisible est un défaut
    // d'authentification, pas un défaut de droits. L'intercepteur du client
    // ne rafraîchit la session que sur un 401 ; en 403, une écriture faite
    // avec un jeton périmé échouait sans message ni redirection.
    res.status(401).json({ message: t('Jeton invalide ou expiré.') });
    return;
  }

  if (decoded.impersonationSessionId) {
    enforceSupportAccess(req, res, decoded).then(
      allowed => {
        if (allowed) next();
      },
      error => next(error)
    );
    return;
  }

  // Attach user identity to request
  req.user = decoded;
  recordActor(decoded);
  next();
};

// Optional: Middleware to check if user is authenticated but not fail if not
export const optionalAuthenticate = (req: Request, res: Response, next: NextFunction) => {
  const token = readToken(req);

  if (token) {
    const decoded = verifyToken(token);
    if (decoded) {
      if (decoded.impersonationSessionId) {
        // Même règle qu'`authenticate` : une écriture sous accès support est refusée
        // ici aussi, même sur une route qui accepte l'anonyme.
        enforceSupportAccess(req, res, decoded).then(
          allowed => {
            if (allowed) next();
          },
          error => next(error)
        );
        return;
      }
      req.user = decoded;
      recordActor(decoded);
    }
  }
  next();
};
