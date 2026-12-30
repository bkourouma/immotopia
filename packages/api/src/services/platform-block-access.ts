import { isSuperAdminUser } from './tenant-admin-guard';
import { getUserPermissions } from './permission-service';

/** Blocs d'une agence que l'appelant peut lire depuis la plateforme. */
export interface PlatformBlockAccess {
  canViewModules: boolean;
  canViewSubscription: boolean;
  canViewInvoices: boolean;
}

/** Aucun bloc : l'identite de l'agence seule. */
export const NO_PLATFORM_BLOCK: PlatformBlockAccess = {
  canViewModules: false,
  canViewSubscription: false,
  canViewInvoices: false
};

/**
 * Droits d'un compte de plateforme sur les blocs d'une agence. PLATFORM_TENANTS_VIEW
 * n'ouvre que l'identite : modules, abonnement et factures ont chacun la
 * permission de leur route dediee.
 *
 * Super-admin (role relu en base, jamais cru depuis le jeton) : tout. Delegue :
 * ses permissions, lues sans cache, car un super-admin retrograde garderait
 * sinon les siennes 5 minutes.
 */
export async function getPlatformBlockAccess(userId: string): Promise<PlatformBlockAccess & { isSuperAdmin: boolean }> {
  if (await isSuperAdminUser(userId)) {
    return { isSuperAdmin: true, canViewModules: true, canViewSubscription: true, canViewInvoices: true };
  }
  const permissions = await getUserPermissions(userId, undefined, { fresh: true });
  return {
    isSuperAdmin: false,
    canViewModules: permissions.includes('PLATFORM_MODULES_VIEW'),
    canViewSubscription: permissions.includes('PLATFORM_SUBSCRIPTIONS_VIEW'),
    canViewInvoices: permissions.includes('PLATFORM_INVOICES_VIEW')
  };
}
