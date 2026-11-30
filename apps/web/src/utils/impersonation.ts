import apiClient from './api-client';
import { setImpersonationActive } from './impersonation-state';

/** Où revenir si le serveur ne le dit pas : l'espace super-admin. */
export const DEFAULT_RETURN_TO = '/admin/tenants';

/**
 * Ferme l'accès support côté serveur (restaure les cookies du super-admin) et
 * renvoie l'adresse où revenir. Ne redirige pas : l'appelant décide.
 */
export async function stopImpersonation(): Promise<string> {
  const response = await apiClient.post('/auth/impersonation/stop');
  const returnTo = response?.data?.data?.returnTo;
  return typeof returnTo === 'string' && returnTo.startsWith('/') && !returnTo.startsWith('//')
    ? returnTo
    : DEFAULT_RETURN_TO;
}

let leaving = false;

/**
 * Quitte l'accès support puis recharge la page à l'adresse de retour. Si la
 * fermeture échoue (session déjà close, réseau), on va à `/login` : jamais de
 * boucle, un seul départ à la fois.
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
    window.location.assign('/login');
  } finally {
    // La page se recharge ; on réarme seulement pour les tests et les échecs sans rechargement.
    leaving = false;
  }
}
