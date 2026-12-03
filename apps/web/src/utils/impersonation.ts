import apiClient from './api-client';
import { setImpersonationActive } from './impersonation-state';
import { getSafeRedirectPath } from './safe-redirect';

/** Où revenir si le serveur ne le dit pas, ou dit autre chose qu'un chemin interne : l'espace super-admin. */
export const DEFAULT_RETURN_TO = '/admin/tenants';

/**
 * Ferme l'accès support côté serveur (restaure les cookies du super-admin) et
 * renvoie l'adresse où revenir. Ne redirige pas : l'appelant décide.
 *
 * L'adresse du serveur passe par `getSafeRedirectPath` : seul un chemin interne
 * est suivi. `/\hôte` (lu `//hôte` par les navigateurs), `//hôte`, une URL
 * absolue ou encodée retombent sur `DEFAULT_RETURN_TO` : jamais de sortie du site.
 */
export async function stopImpersonation(): Promise<string> {
  const response = await apiClient.post('/auth/impersonation/stop');
  const returnTo: unknown = response?.data?.data?.returnTo;
  return getSafeRedirectPath(typeof returnTo === 'string' ? returnTo : null, DEFAULT_RETURN_TO);
}

let leaving = false;

/**
 * Quitte l'accès support puis recharge la page à l'adresse de retour, un seul
 * départ à la fois.
 *
 * Si la fermeture échoue (session support déjà expirée ou close : 401, réseau),
 * on revient quand même à l'espace super-admin, pas à `/login` : le cookie de
 * rafraîchissement du super-admin n'a pas été touché par l'accès support, et au
 * rechargement `AuthContext` rétablit sa session (`/auth/me` en 401, puis
 * `/auth/refresh`, que le serveur accepte une fois la session support close).
 * Si ce cookie n'est plus valable non plus, `ProtectedRoute` renvoie à `/login`.
 */
export async function leaveImpersonation(): Promise<void> {
  if (leaving) return;
  leaving = true;
  try {
    const returnTo = await stopImpersonation();
    setImpersonationActive(false);
    window.location.assign(returnTo);
  } catch {
    setImpersonationActive(false);
    window.location.assign(DEFAULT_RETURN_TO);
  } finally {
    // La page se recharge ; on réarme seulement pour les tests et les échecs sans rechargement.
    leaving = false;
  }
}
