import { Request, Response, NextFunction } from 'express';
import { prisma } from '../utils/database';
import { RentalLeaseStatus, TenantStatus } from '@prisma/client';
import { t } from '../i18n';
import { runWithTenantContext } from '../utils/tenant-context';
import { setAuditActor } from '../utils/request-context';
import { READ_ONLY_LEASE_STATUSES } from '../utils/tenant-portal-leases';
import { supportAccessTenantScope } from '../utils/support-access-scope';

export const PORTAL_READ_ONLY_CODE = 'PORTAL_READ_ONLY';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Liste BLANCHE des écritures permises en lecture seule : la messagerie (répondre à
 * l'agence, p. ex. pour récupérer le dépôt de garantie) et le marquage « lu » des
 * notifications. Tout le reste est refusé par défaut, y compris les routes ajoutées
 * plus tard. Hypothèse métier H4 : voir le rapport du lot.
 */
const READ_ONLY_WRITE_ALLOWLIST: RegExp[] = [
  /^\/messages\/conversations$/,
  /^\/messages\/conversations\/[^/]+\/messages$/,
  /^\/messages\/conversations\/[^/]+\/read$/,
  /^\/notifications\/read-all$/,
  /^\/notifications\/[^/]+\/read$/
];

export function isReadOnlyPortalRequestAllowed(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  if (SAFE_METHODS.has(verb)) return true;
  if (verb !== 'POST') return false;
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return READ_ONLY_WRITE_ALLOWLIST.some(pattern => pattern.test(normalized));
}

/** Header a client can send to pick which agency's portal it wants (B3 b). */
const PORTAL_TENANT_HEADER = 'x-portal-tenant-id';

function readPortalTenantHeader(req: Request): string | undefined {
  const raw = req.headers[PORTAL_TENANT_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value?.trim() || undefined;
}

/**
 * Middleware to require tenant portal access
 * Verifies that the authenticated user:
 * 1. Is linked to a TenantClient
 * 2. Has an active lease (as primary renter or co-renter), or, failing that, an
 *    ended/suspended one (read-only mode, H4: `req.tenantPortal.readOnly`)
 * Stores portal context in req.tenantPortal for use in controllers/services
 *
 * ---------------------------------------------------------------------------
 * B3 — un client peut être rattaché à plusieurs agences
 * ---------------------------------------------------------------------------
 *
 * `TenantClient` n'est pas unique par utilisateur : un même locataire peut
 * avoir un compte dans plusieurs agences (`@@unique([userId, tenantId])`).
 * La résolution est donc déterministe plutôt qu'un `findFirst` sans `orderBy`
 * (qui dépendait auparavant d'un ordre non garanti par la base) :
 *
 *   - En-tête `X-Portal-Tenant-Id` présent → on prend le `TenantClient` de
 *     CETTE agence. 403 si l'utilisateur n'en a pas.
 *   - Sinon → le plus ancien (`createdAt` croissant) dont l'agence n'est pas
 *     `SUSPENDED`.
 *   - Une agence suspendue refuse l'accès (`403`, `code: 'TENANT_SUSPENDED'`),
 *     y compris quand elle a été demandée explicitement par l'en-tête, ou
 *     quand c'est la seule dont dispose le client.
 *
 * `req.tenantPortal.availableTenantIds` porte la liste des agences du client,
 * pour un sélecteur côté front (B3 d).
 *
 * ---------------------------------------------------------------------------
 * D1 — contexte d'agence posé ici
 * ---------------------------------------------------------------------------
 *
 * `runWithTenantContext` est posé autour de l'appel à `next()`, comme dans
 * `requireTenantAccess` (middleware/tenant-middleware.ts) : le reste de la
 * chaîne — y compris après un `await` — voit `getCurrentTenantId()`, et le
 * garde-fou Prisma (utils/prisma-tenant-guard-extension.ts) peut donc
 * contrôler les requêtes du portail locataire.
 */
export const requireTenantPortalAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    // User must be authenticated (from authenticate middleware)
    if (!req.user?.userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }

    // Un compte désactivé perd le portail immédiatement, même avec une session
    // encore valide (même règle que le portail copropriétaire). Compte introuvable : même refus.
    const account = await prisma.user.findUnique({ where: { id: req.user.userId }, select: { isActive: true } });
    if (!account || account.isActive === false) {
      res.status(403).json({ success: false, message: 'Accès portail locataire refusé.' });
      return;
    }

    // Every TenantClient this user has, oldest first (deterministic default).
    const allClients = await prisma.tenantClient.findMany({
      where: { userId: req.user.userId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        tenantId: true,
        createdAt: true,
        tenant: { select: { status: true } }
      }
    });
    // Accès support (A1-01) : seuls les comptes de l'agence de la session comptent,
    // AVANT tout choix — l'agence par défaut, l'en-tête et le sélecteur n'en voient
    // aucune autre ; une autre agence reçoit le refus d'une agence sans compte.
    const supportTenantId = supportAccessTenantScope(req.user);
    const clients =
      supportTenantId === undefined ? allClients : allClients.filter(client => client.tenantId === supportTenantId);

    if (clients.length === 0) {
      res.status(403).json({ success: false, message: 'Accès portail locataire refusé.' });
      return;
    }

    const availableTenantIds = clients.map(client => client.tenantId);
    const headerTenantId = readPortalTenantHeader(req);

    let selected: (typeof clients)[number] | undefined;

    if (headerTenantId) {
      selected = clients.find(client => client.tenantId === headerTenantId);
      if (!selected) {
        res.status(403).json({ success: false, message: 'Accès portail locataire refusé.' });
        return;
      }
      if (selected.tenant.status === TenantStatus.SUSPENDED) {
        res.status(403).json({ success: false, code: 'TENANT_SUSPENDED', message: t('Cette agence est suspendue.') });
        return;
      }
    } else {
      selected = clients.find(client => client.tenant.status !== TenantStatus.SUSPENDED);
      if (!selected) {
        // Toutes les agences de ce client sont suspendues.
        res.status(403).json({ success: false, code: 'TENANT_SUSPENDED', message: t('Cette agence est suspendue.') });
        return;
      }
    }

    const tenantClient = selected;

    // Bail ACTIF où le client est locataire principal ou co-locataire (comportement historique).
    const leaseOwnership = {
      tenant_id: tenantClient.tenantId,
      OR: [
        { primary_renter_client_id: tenantClient.id },
        { coRenters: { some: { renter_client_id: tenantClient.id } } }
      ]
    };
    const activeLease = await prisma.rentalLease.findFirst({
      where: { ...leaseOwnership, status: RentalLeaseStatus.ACTIVE },
      select: {
        id: true
      },
      // Bail par défaut déterministe (BUG-2026-11-04-049) : le même ordre que
      // la liste des baux du portail (utils/tenant-portal-leases.ts).
      orderBy: [{ start_date: 'asc' }, { id: 'asc' }]
    });

    // H4 : sans bail actif, un bail TERMINÉ ou SUSPENDU donne un accès en LECTURE
    // SEULE (le plus récent d'abord, id en second critère). Un bail annulé,
    // brouillon ou futur n'ouvre rien : 403 comme avant.
    let portalLeaseId = activeLease?.id;
    let readOnly = false;
    if (!portalLeaseId) {
      const closedLease = await prisma.rentalLease.findFirst({
        where: { ...leaseOwnership, status: { in: READ_ONLY_LEASE_STATUSES } },
        select: { id: true },
        orderBy: [{ start_date: 'desc' }, { id: 'asc' }]
      });
      portalLeaseId = closedLease?.id;
      readOnly = Boolean(closedLease);
    }

    if (!portalLeaseId) {
      res.status(403).json({ success: false, message: 'Aucun bail actif trouvé.' });
      return;
    }

    // Garde d'écriture CENTRALE, fail-closed : en lecture seule, toute méthode autre
    // que GET/HEAD/OPTIONS est refusée, sauf la liste blanche de la messagerie.
    if (readOnly && !isReadOnlyPortalRequestAllowed(req.method, req.path)) {
      res.status(403).json({
        success: false,
        code: PORTAL_READ_ONLY_CODE,
        message: t('Votre bail est terminé : le portail est en lecture seule.')
      });
      return;
    }

    // Store portal context in request
    req.tenantPortal = {
      leaseId: portalLeaseId,
      tenantClientId: tenantClient.id,
      tenantId: tenantClient.tenantId,
      lease: { id: portalLeaseId },
      availableTenantIds,
      readOnly
    };

    // Les événements d'audit de cette requête sont ceux d'un portail, pas d'un collaborateur.
    setAuditActor({ type: 'PORTAL' });
    runWithTenantContext(
      {
        tenantId: tenantClient.tenantId,
        userId: req.user.userId,
        isSuperAdmin: false
      },
      next
    );
  } catch (error) {
    console.error('Tenant portal access check error:', error);
    res.status(500).json({ success: false, message: 'Erreur lors de la vérification des accès.' });
  }
};

// Extend Express Request type to include tenant portal context
declare module 'express-serve-static-core' {
  interface Request {
    tenantPortal?: {
      leaseId: string;
      tenantClientId: string;
      tenantId: string;
      lease: any; // Will be properly typed in tenant-portal-types.ts
      /** Agences (tenantId) où ce client a un compte — pour un sélecteur front (B3 d). */
      availableTenantIds: string[];
      /** Bail terminé ou suspendu, aucun bail actif : consultation seule (H4). */
      readOnly?: boolean;
    };
  }
}
