import { Request, Response, NextFunction } from 'express';
import { prisma } from '../utils/database';
import { hasPermission } from '../services/permission-service';
import { UnauthorizedError, ForbiddenError } from './error-middleware';
import { t } from '../i18n';

/**
 * Périmètre du demandeur sur les routes maintenance « côté agence ».
 *
 * `MAINTENANCE_TENANT` est donnée à tous les rôles d'agence : seule la
 * permission `MAINTENANCE_ADMIN` (admin, gestionnaire) autorise à voir tous les
 * tickets. Pour les autres, « Mes demandes » = leurs propres tickets, et ce
 * périmètre vient du serveur, jamais d'un paramètre `tenantContactId` envoyé
 * par le client.
 *
 * Posé APRÈS `requireTenantAccess` et la garde de permission.
 * Résultat : `req.maintenanceRequester`.
 *  - `isAdmin` : MAINTENANCE_ADMIN dans l'agence (comportement historique) ;
 *  - `contactId` : pour un non-admin, la fiche CRM de CETTE agence dont l'e-mail
 *    est celui de l'utilisateur (insensible à la casse), si elle est unique ;
 *    zéro ou plusieurs fiches → `null` (option la plus restrictive).
 */
export interface MaintenanceRequesterScope {
  isAdmin: boolean;
  userId: string;
  contactId: string | null;
}

declare module 'express-serve-static-core' {
  interface Request {
    maintenanceRequester?: MaintenanceRequesterScope;
  }
}

async function resolveContactId(userId: string, tenantId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const email = user?.email?.trim();
  if (!email) return null;

  const contacts = await prisma.crmContact.findMany({
    where: { tenantId, email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
    take: 2
  });
  return contacts.length === 1 ? contacts[0].id : null;
}

export async function resolveMaintenanceRequesterScope(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const userId = req.user?.userId;
    if (!userId) {
      throw new UnauthorizedError(t('Authentification requise.'));
    }
    const tenantId = req.tenantContext?.tenantId;
    if (!tenantId) {
      throw new ForbiddenError(t('Accès refusé à cette agence.'));
    }

    const isAdmin = await hasPermission(userId, 'MAINTENANCE_ADMIN', tenantId);
    const contactId = isAdmin ? null : await resolveContactId(userId, tenantId);

    req.maintenanceRequester = { isAdmin, userId, contactId };
    next();
  } catch (error) {
    next(error);
  }
}
