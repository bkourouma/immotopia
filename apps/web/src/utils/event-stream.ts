import type { InternalAxiosRequestConfig } from 'axios';
import { API_URL } from '../config/api';
import i18next from '../i18n';
import { t } from '../i18n/t';
import { redirectToLogin, refreshSession } from './api-client';
import { isImpersonationActive } from './impersonation-state';
import { parseSseStream } from './sse-parser';
import { TENANT_SUSPENDED_EVENT } from './tenant-events';

/** Erreur levée par `postEventStream` avant l'ouverture du flux. */
export interface EventStreamError {
  status: number;
  code: string;
  message: string;
}

export interface EventStreamOptions {
  signal?: AbortSignal;
  language?: string;
  onEvent(e: { event: string; data: string }): void;
}

/**
 * POST dont la réponse est un flux `text/event-stream` (ImmoCopilot).
 *
 * axios ne sait pas lire un corps en flux dans le navigateur : on passe par
 * `fetch`, en reprenant à la main les trois mécanismes de cette instance —
 * cookies (`credentials: 'include'`), langue de l'interface, et
 * rafraîchissement de session sur 401 (un seul, via `refreshSession`, puis une
 * seule nouvelle tentative). Un 403 `TENANT_SUSPENDED` déclenche le même
 * évènement DOM que l'intercepteur axios.
 *
 * Lève `{ status, code, message }` si la réponse n'est pas un succès. Les
 * erreurs survenues après l'ouverture du flux arrivent, elles, en évènement
 * `error` (voir `sse-parser.ts`).
 */
export async function postEventStream(path: string, body: unknown, opts: EventStreamOptions): Promise<void> {
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData;
  const send = () =>
    fetch(`${API_URL}${path}`, {
      method: 'POST',
      credentials: 'include',
      signal: opts.signal,
      headers: {
        ...(!multipart ? { 'Content-Type': 'application/json' } : {}),
        Accept: 'text/event-stream',
        'Accept-Language': opts.language ?? i18next.resolvedLanguage ?? i18next.language
      },
      body: multipart ? body : JSON.stringify(body)
    });

  let response = await send();

  if (response.status === 401) {
    // Accès support : un 401 veut dire session close ou expirée. Pas de rafraîchissement (il
    // remplacerait l'accès par une session super-admin) : on quitte proprement, comme api-client.
    if (isImpersonationActive()) {
      const { leaveImpersonation } = await import('./impersonation');
      void leaveImpersonation();
      throw { status: 401, code: 'UNAUTHORIZED', message: t('Session expirée') } satisfies EventStreamError;
    }
    try {
      await refreshSession();
    } catch (refreshError) {
      // Comme l'intercepteur d'`api-client` (BUG-2026-11-04-044) : seul un
      // refus 401/403 prouve la perte de session. `redirectToLogin` purge
      // alors les données personnelles locales (contre-audit A4) ; une panne
      // réseau ou un 5xx ne doit ni renvoyer vers la connexion ni effacer un
      // brouillon en cours.
      const status = (refreshError as { response?: { status?: number } } | null)?.response?.status;
      if (status === 401 || status === 403) redirectToLogin();
      throw { status: 401, code: 'UNAUTHORIZED', message: t('Session expirée') } satisfies EventStreamError;
    }
    response = await send();
  }

  if (!response.ok) {
    let data: { code?: string; message?: string } | undefined;
    try {
      data = (await response.json()) as { code?: string; message?: string };
    } catch {
      data = undefined;
    }
    if (response.status === 403 && data?.code === 'TENANT_SUSPENDED' && typeof window !== 'undefined') {
      const { deduireTenantIdSuspendu } = await import('./tenant-suspended-detection');
      const tenantId = deduireTenantIdSuspendu({ url: path } as InternalAxiosRequestConfig);
      window.dispatchEvent(new CustomEvent(TENANT_SUSPENDED_EVENT, { detail: { tenantId } }));
    }
    throw {
      status: response.status,
      code: data?.code ?? 'HTTP_ERROR',
      message: data?.message ?? t('Requête refusée')
    } satisfies EventStreamError;
  }

  if (!response.body) {
    throw { status: response.status, code: 'NO_STREAM', message: t('Requête refusée') } satisfies EventStreamError;
  }

  await parseSseStream(response.body, opts.onEvent);
}
