import { Request, Response, NextFunction } from 'express';
import { hasPermission, hasAnyPermission, hasAllPermissions } from '../services/permission-service';
import { checkSubscriptionAccess } from '../services/subscription-service';
import { t } from '../i18n';

// Extend Express Request type to include user and tenant context
declare module 'express-serve-static-core' {
  interface Request {
    user?: {
      userId: string;
      email: string;
      globalRole?: string;
      /** Accès support (spec 050), posés par `authenticate` pour un jeton d'accès support. */
      impersonatorId?: string;
      impersonationSessionId?: string;
      /** Agence de la session d'accès support : la seule ouverte sous ce jeton. */
      impersonationTenantId?: string;
      readOnly?: boolean;
    };
    // `tenantContext` n'est PAS declare ici, et c'est deliberé.
    //
    // Il l'etait, avec une forme plus laxiste que celle de
    // `tenant-middleware.ts` — `role?: string` contre `role: string | null`,
    // les drapeaux facultatifs contre obligatoires. TypeScript refuse de
    // fusionner deux declarations d'une meme propriete aux types
    // incompatibles : les deux fichiers ne pouvaient donc jamais etre importes
    // dans une meme compilation, et toute suite de tests qui les chargeait
    // tous les deux ne compilait pas.
    //
    // La declaration qui fait foi est celle du fichier qui POSE le contexte,
    // `tenant-middleware.ts`. Celui-ci ne fait que le lire.
    subscriptionAccess?: {
      isReadOnly: boolean;
      reason?: string;
      subscription?: any;
    };
  }
}

/**
 * Middleware to require a specific permission
 * @param permissionKey - Permission key required
 * @returns Express middleware function
 */
export function requirePermission(permissionKey: string) {
  const middleware = async function requirePermissionCheck(
    req: Request,
    res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      // User must be authenticated
      if (!req.user?.userId) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Authentication required'
        });
        return;
      }

      // Get tenant context if available
      const tenantId = req.tenantContext?.tenantId;

      // Check permission
      const hasAccess = await hasPermission(req.user.userId, permissionKey, tenantId);

      if (!hasAccess) {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: t("Vous n'avez pas les droits nécessaires pour effectuer cette action."),
          // Code technique, hors du texte affiché.
          requiredPermission: permissionKey
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Permission check error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: 'Failed to check permissions'
      });
    }
  };

  // La cle reste lisible sur le middleware monte : l'inventaire des routes
  // (__tests__/unit/routes-inventory.test.ts) reconnait ainsi une garde de
  // plateforme sans avoir a mocker ce module.
  return Object.assign(middleware, { permissionKey });
}

/**
 * Middleware to require any of the specified permissions
 * @param permissionKeys - Array of permission keys (user needs at least one)
 * @returns Express middleware function
 */
export function requireAnyPermission(permissionKeys: string[]) {
  const middleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.userId) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Authentication required'
        });
        return;
      }

      const tenantId = req.tenantContext?.tenantId;
      const hasAccess = await hasAnyPermission(req.user.userId, permissionKeys, tenantId);

      if (!hasAccess) {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: t("Vous n'avez pas les droits nécessaires pour effectuer cette action."),
          requiredPermissions: permissionKeys
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Permission check error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: 'Failed to check permissions'
      });
    }
  };

  // Lisible par le catalogue de la passerelle IA (lib/ai/gateway) : aucune incidence sur la garde.
  return Object.assign(middleware, { anyPermissionKeys: [...permissionKeys] });
}

/**
 * Middleware to require all of the specified permissions
 * @param permissionKeys - Array of permission keys (user needs all)
 * @returns Express middleware function
 */
export function requireAllPermissions(permissionKeys: string[]) {
  const middleware = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user?.userId) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized',
          message: 'Authentication required'
        });
        return;
      }

      const tenantId = req.tenantContext?.tenantId;
      const hasAccess = await hasAllPermissions(req.user.userId, permissionKeys, tenantId);

      if (!hasAccess) {
        res.status(403).json({
          success: false,
          error: 'Forbidden',
          message: t("Vous n'avez pas les droits nécessaires pour effectuer cette action."),
          requiredPermissions: permissionKeys
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Permission check error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: 'Failed to check permissions'
      });
    }
  };

  // Lisible par le catalogue de la passerelle IA (lib/ai/gateway) : aucune incidence sur la garde.
  return Object.assign(middleware, { allPermissionKeys: [...permissionKeys] });
}

/**
 * Middleware to require a specific module to be enabled for the tenant
 * @param moduleKey - Module key required (e.g., 'MODULE_AGENCY')
 * @returns Express middleware function
 */
export function requireModule(moduleKey: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenantId = req.tenantContext?.tenantId;

      if (!tenantId) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: 'Tenant context required for module check'
        });
        return;
      }

      // Check if module is enabled (using service for consistency)
      const { isModuleEnabled } = await import('../services/module-service');
      const enabled = await isModuleEnabled(tenantId, moduleKey as any);

      if (!enabled) {
        res.status(403).json({
          success: false,
          error: 'Module Disabled',
          message: `Module ${moduleKey} is not enabled for this tenant. Access to this feature has been revoked.`
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Module check error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: 'Failed to check module status'
      });
    }
  };
}

/**
 * Middleware to check subscription access and enforce read-only for expired/canceled subscriptions
 * @returns Express middleware function
 */
export function requireSubscriptionAccess() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const tenantId = req.tenantContext?.tenantId;

      if (!tenantId) {
        res.status(400).json({
          success: false,
          error: 'Bad Request',
          message: 'Tenant context required for subscription check'
        });
        return;
      }

      const access = await checkSubscriptionAccess(tenantId);

      if (!access.hasAccess) {
        res.status(403).json({
          success: false,
          error: 'Subscription Required',
          message: 'A valid subscription is required to access this feature'
        });
        return;
      }

      // Attach subscription access info to request
      req.subscriptionAccess = {
        isReadOnly: access.isReadOnly,
        reason: access.reason,
        subscription: access.subscription
      };

      // For write operations, check if subscription allows writes
      if (access.isReadOnly && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
        res.status(403).json({
          success: false,
          error: 'Read-Only Access',
          message: `This operation is not allowed. ${access.reason || 'Subscription is expired or canceled.'}`
        });
        return;
      }

      next();
    } catch (error) {
      console.error('Subscription access check error:', error);
      res.status(500).json({
        success: false,
        error: 'Internal Server Error',
        message: 'Failed to check subscription access'
      });
    }
  };
}
