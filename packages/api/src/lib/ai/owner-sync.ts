import { t } from '../../i18n';
import { runWithTenantContext } from '../../utils/tenant-context';
import type { CopilotToolContext } from './contracts';

/** Attente maximale de la synchronisation des comptes propriétaires avant de lire l'état courant. */
export const OWNER_SYNC_WAIT_MS = 15_000;

/**
 * Met à jour les comptes propriétaires de l'agence avant la lecture, sans jamais
 * faire échouer la requête : renvoie l'avertissement à afficher si les montants
 * peuvent être en retard. Seul l'abandon de la demande remonte.
 *
 * `ctx.ownerSyncShare` (posé par le rejeu seulement) : une seule attente pour
 * toutes les requêtes du contexte, qui reçoivent le même avertissement. Ainsi le
 * délai total du rejeu n'est pas consommé requête après requête. En conversation
 * le champ est absent : chaque requête réinterroge le planificateur, pour qu'un
 * avertissement ne reste pas figé alors que la synchronisation a abouti depuis.
 */
export async function refreshOwnerAccounts(ctx: CopilotToolContext): Promise<string | undefined> {
  ctx.signal.throwIfAborted();
  const share = ctx.ownerSyncShare;
  if (!share) return waitForOwnerSync(ctx);
  // Affectation synchrone : des requêtes simultanées partagent aussi la même attente.
  share.pending ??= waitForOwnerSync(ctx);
  return share.pending;
}

async function waitForOwnerSync(ctx: CopilotToolContext): Promise<string | undefined> {
  // Import différé : le planificateur charge tout le service des comptes propriétaires.
  const { awaitFreshSync, getSyncState } = await import('../accounting-exports/sync-scheduler');
  ctx.signal.throwIfAborted();
  // Le contexte d'agence est posé ici : un rejeu peut avoir lieu hors requête HTTP.
  const sync = runWithTenantContext({ tenantId: ctx.tenantId, userId: ctx.userId }, () => awaitFreshSync(ctx.tenantId));
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const state = await new Promise<'fresh' | 'pending' | 'failed'>((resolve, reject) => {
    timer = setTimeout(() => resolve('pending'), OWNER_SYNC_WAIT_MS);
    onAbort = () => reject(ctx.signal.reason);
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    // Les deux issues sont prises en charge : un rejet tardif (délai ou abandon) reste géré.
    sync.then(
      () => resolve('fresh'),
      () => resolve('failed')
    );
  }).finally(() => {
    clearTimeout(timer);
    if (onAbort) ctx.signal.removeEventListener('abort', onAbort);
  });
  if (state === 'fresh') return undefined;

  const { lastSyncedAt } = getSyncState(ctx.tenantId);
  const date = lastSyncedAt ? `${lastSyncedAt.slice(0, 10)} ${lastSyncedAt.slice(11, 16)} UTC` : null;
  if (state === 'pending') {
    return date
      ? t('Montants arrêtés au {{date}} : la mise à jour des comptes propriétaires est encore en cours.', { date })
      : t('La mise à jour des comptes propriétaires est encore en cours : les montants peuvent être incomplets.');
  }
  return date
    ? t('La synchronisation des comptes propriétaires a échoué. Montants arrêtés au {{date}}.', { date })
    : t('La synchronisation des comptes propriétaires a échoué : les montants peuvent être incomplets.');
}
