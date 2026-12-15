/**
 * Agence traitée par la tâche quotidienne des fins de bail (spec 053, H20,
 * correction 4).
 *
 * Reproduit exactement `hasRentalAccess` de `jobs/lease-endings-job.ts` : en mode
 * d'abonnement `enforce`, seules les agences dont les droits ouvrent `RENTAL` sont
 * traitées ; sinon (`warn`, `off`) toutes le sont. `alertExpiringLeases` s'en sert
 * pour sauter ces agences : leur propriétaire reçoit les paliers de la tâche 053,
 * pas l'ancienne alerte à 30 jours (pas de double envoi).
 *
 * Module séparé de `send-lease-ending-alerts.ts` pour que `patrimoine/notifications.ts`
 * (importé par `send-lease-ending-alerts.ts`) n'ouvre pas de cycle d'import. Les
 * services d'abonnement sont chargés à l'appel : importer `notifications.ts` ne
 * tire pas tout le service d'abonnement.
 */
import { getSubscriptionEnforcement } from '../../subscription/enforcement';

export async function isTenantHandledByLeaseEndingsJob(tenantId: string): Promise<boolean> {
  if (getSubscriptionEnforcement() !== 'enforce') return true;
  const [{ getEntitlements }, { evaluateFeatureAccess }] = await Promise.all([
    import('../../../services/subscription-v2-service'),
    import('../../subscription/feature-access')
  ]);
  const entitlements = await getEntitlements(tenantId, { fresh: true });
  return evaluateFeatureAccess(entitlements, 'RENTAL', false).allowed;
}
