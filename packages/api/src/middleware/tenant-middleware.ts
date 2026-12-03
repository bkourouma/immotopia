import { Request, Response, NextFunction } from 'express';
import { prisma } from '../utils/database';
import { MembershipStatus, TenantStatus, TenantType } from '@prisma/client';
import { t } from '../i18n';
import { getTenantAccessInfo } from '../utils/tenant-access';
import { runWithTenantContext } from '../utils/tenant-context';
import { supportAccessTenantScope } from '../utils/support-access-scope';

/**
 * Publie le tenant résolu comme contexte ambiant (AsyncLocalStorage) pour le
 * reste de la requête, puis appelle `next()` DANS ce contexte.
 *
 * D1 : c'est ici, et non plus dans un middleware séparé, que
 * `runWithTenantContext` est posé — sur les quatre issues qui appellent
 * `next()` (court-circuit, super-admin, adhésion active, TenantClient
 * historique). Express exécute `next()` de façon synchrone : le reste de la
 * chaîne (middlewares suivants, contrôleur, `await` inclus) s'exécute donc
 * bien à l'intérieur du `storage.run(...)` d'AsyncLocalStorage, et
 * `getCurrentTenantId()` reste visible en aval, y compris après un `await`.
 */
function proceedWithTenantContext(req: Request, next: NextFunction): void {
  const context = req.tenantContext;
  if (!context) {
    next();
    return;
  }
  runWithTenantContext(
    {
      tenantId: context.tenantId,
      userId: req.user?.userId,
      isSuperAdmin: Boolean(context.isSuperAdmin)
    },
    next
  );
}

/**
 * Reponse unique de refus d'acces a une agence : meme statut, meme corps pour
 * un non-membre, une agence inexistante ou une agence qui a disparu. Ne jamais
 * y ajouter de `code` ni de variante : la difference serait un oracle
 * d'existence d'identifiant d'agence.
 */
function denyTenantAccess(res: Response): void {
  res.status(403).json({
    success: false,
    message: t("Vous n'avez pas accès à ce tenant.")
  });
}

/**
 * Middleware to require tenant access (T029)
 * Verifies that the authenticated user has access to the specified tenant
 * via Membership (RBAC system) or legacy TenantClient model
 */
export const requireTenantAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // User must be authenticated
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    // Resolve tenantId from route/url first.
    // Important: some payloads also include a business field named tenantId
    // (ex: lot tenant assignment), which must not override route tenant access checks.
    let tenantId = req.params.tenantId;

    // If not in params yet (middleware runs before route matching), extract from URL
    // Try originalUrl first (full path), then url, then path
    if (!tenantId) {
      const urlToCheck = req.originalUrl || req.url || req.path || '';
      const pathMatch = urlToCheck.match(/\/tenant[s]?\/([^/]+)/);
      if (pathMatch) {
        tenantId = pathMatch[1];
      }
    }

    // Final fallback for routes that do not carry tenant in path.
    if (!tenantId) {
      tenantId = req.body.tenantId || req.query.tenantId;
    }

    if (!tenantId) {
      res.status(400).json({ success: false, message: 'Tenant ID requis.' });
      return;
    }

    // Accès support (spec 050, constat A1-01) : seule l'agence de la session est
    // ouverte, même si la cible est membre ou cliente d'une autre. Contrôlé AVANT
    // le raccourci « déjà résolu » et toute lecture d'adhésion, avec le refus
    // uniforme d'une agence étrangère (aucun oracle). Agence absente : tout refuser.
    const supportTenantId = supportAccessTenantScope(req.user);
    if (supportTenantId !== undefined && (typeof tenantId !== 'string' || tenantId !== supportTenantId)) {
      denyTenantAccess(res);
      return;
    }

    // Deja resolu pour CETTE requete et CE tenant : on ne recommence pas.
    //
    // Ce garde-fou vaut cher. Cette fonction fait DEUX requetes en base
    // (`membership.findUnique` puis `userRole.findMany`), et douze routeurs du
    // module financier sont montes sur `/api`, chacun avec sa propre garde sur
    // le prefixe `/tenants/:tenantId/finance`. Express execute le `use` de
    // CHAQUE routeur dont le prefixe correspond, jusqu'a trouver la route :
    // une seule requete financiere pouvait donc faire vingt-quatre
    // allers-retours en base, dont vingt-deux pour rien.
    //
    // Le tenant est compare, et pas seulement la presence du contexte : deux
    // gardes sur des tenants differents dans une meme requete resteraient
    // deux verifications distinctes. Le cas n'existe pas aujourd'hui, mais
    // s'en remettre a cela serait poser un piege pour plus tard.
    if (req.tenantContext && req.tenantContext.tenantId === tenantId) {
      // Le contexte AsyncLocalStorage a été posé au premier passage ; il ne
      // couvre que CE `runWithTenantContext(..., next)`-ci, pas les passages
      // suivants des routeurs empilés sur `/api`. On le repose ici aussi.
      proceedWithTenantContext(req, next);
      return;
    }

    // Super admin bypass : le rôle du jeton n'est qu'une indication. Il est relu
    // en base (comme `requireSuperAdmin`) : un compte rétrogradé ou désactivé
    // depuis l'émission du jeton (valable jusqu'à son expiration) perd le
    // contournement tout de suite et suit le cheminement normal (adhésion).
    // Erreur de lecture : refus uniforme (fail-closed), sans détail.
    if (req.user.globalRole === 'SUPER_ADMIN') {
      let account: { globalRole: string; isActive: boolean } | null;
      try {
        account = await prisma.user.findUnique({
          where: { id: req.user.userId },
          select: { globalRole: true, isActive: true }
        });
      } catch (lookupError) {
        console.error('Tenant access check: relecture du super-admin impossible:', lookupError);
        denyTenantAccess(res);
        return;
      }
      // Compte désactivé depuis l'émission du jeton : refus uniforme, sans retomber
      // sur une éventuelle adhésion (contre-audit PR #205).
      if (account && !account.isActive) {
        denyTenantAccess(res);
        return;
      }
      if (account?.globalRole === 'SUPER_ADMIN' && account.isActive) {
        req.tenantContext = {
          tenantId: tenantId as string,
          role: null,
          isCollaborator: true, // Super admin has all access
          isClient: false,
          isSuperAdmin: true
        };
        proceedWithTenantContext(req, next);
        return;
      }
    }

    // Identifiant non textuel (tableau ou objet venu de la query ou du body) :
    // refus uniforme tout de suite, sans lecture en base (Prisma lèverait une
    // erreur de validation, donc un 500 avec son message hors production).
    if (typeof tenantId !== 'string') {
      denyTenantAccess(res);
      return;
    }

    // Appartenance d'abord (Membership actif, puis TenantClient historique) :
    // un non-membre recoit TOUJOURS la meme reponse, que l'agence existe,
    // n'existe pas ou soit suspendue. Verifier l'existence ou la suspension
    // avant l'appartenance revelerait a un tiers qu'un identifiant d'agence est
    // valide (BUG-2026-10-19-009).
    const membership = await prisma.membership.findUnique({
      where: {
        userId_tenantId: {
          userId: req.user.userId,
          tenantId: tenantId as string
        }
      }
    });
    const hasActiveMembership = Boolean(membership && membership.status === MembershipStatus.ACTIVE);

    // Legacy Collaborator model has been removed - use Membership only.
    // Fallback: legacy TenantClient model (for backward compatibility).
    const client = hasActiveMembership
      ? null
      : await prisma.tenantClient.findUnique({
          where: {
            userId_tenantId: {
              userId: req.user.userId,
              tenantId: tenantId as string
            }
          }
        });

    if (!hasActiveMembership && !client) {
      denyTenantAccess(res);
      return;
    }

    // Ici l'appelant a un acces : on peut lui dire que l'agence est suspendue.
    // La suspension revoque les sessions, mais sans ce controle un simple
    // nouveau login rouvrirait l'acces. Le super-admin passe (bloc ci-dessus).
    const tenantInfo = await getTenantAccessInfo(tenantId as string);
    if (!tenantInfo) {
      // Agence disparue entre-temps : meme reponse que l'absence d'acces.
      denyTenantAccess(res);
      return;
    }
    if (tenantInfo.status === TenantStatus.SUSPENDED) {
      res.status(403).json({ success: false, code: 'TENANT_SUSPENDED', message: t('Cette agence est suspendue.') });
      return;
    }
    const tenantType = tenantInfo.type;

    if (hasActiveMembership) {
      // User has active membership, check if user has any tenant roles
      const userRoles = await prisma.userRole.findMany({
        where: {
          userId: req.user.userId,
          tenantId: tenantId as string
        },
        include: {
          role: true
        }
      });

      const hasTenantRoles = userRoles.some(ur => ur.role.scope === 'TENANT');

      req.tenantContext = {
        tenantId: tenantId as string,
        role: null, // Role is determined by UserRole, not CollaboratorRole
        isCollaborator: hasTenantRoles,
        isClient: !hasTenantRoles,
        tenantType
      };
      proceedWithTenantContext(req, next);
      return;
    }

    req.tenantContext = {
      tenantId: tenantId as string,
      role: null,
      isCollaborator: false,
      isClient: true,
      clientType: client?.clientType,
      tenantType
    };
    proceedWithTenantContext(req, next);
  } catch (error) {
    console.error('Tenant access check error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    const errorStack = error instanceof Error ? error.stack : undefined;
    console.error('Error details:', { errorMessage, errorStack });
    res.status(500).json({
      success: false,
      message: 'Erreur lors de la vérification des accès.',
      ...(process.env.NODE_ENV !== 'production' && { error: errorMessage })
    });
  }
};

/**
 * Middleware to require collaborator (member with tenant roles)
 * Must be used after requireTenantAccess
 * Note: Use requirePermission for specific permission checks instead
 */
export const requireTenantCollaborator = (req: Request, res: Response, next: NextFunction): void => {
  if (!req.tenantContext) {
    res.status(403).json({ success: false, message: 'Contexte tenant manquant.' });
    return;
  }

  // Super admin bypass
  if (req.tenantContext.isSuperAdmin) {
    next();
    return;
  }

  // Must be a collaborator (has tenant roles)
  if (!req.tenantContext.isCollaborator) {
    res.status(403).json({
      success: false,
      message: 'Accès réservé aux collaborateurs du tenant.'
    });
    return;
  }

  next();
};

// Extend Express Request type to include tenant context
declare module 'express-serve-static-core' {
  interface Request {
    tenantContext?: {
      tenantId: string;
      role: string | null; // Role key from RBAC system (e.g., 'TENANT_ADMIN')
      isCollaborator: boolean;
      isClient: boolean;
      clientType?: string;
      isSuperAdmin?: boolean;
      /** Type de l'espace, lu avec son statut (jamais pour le super-admin, qui n'en a pas besoin). */
      tenantType?: TenantType;
    };
  }
}
