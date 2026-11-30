import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AxiosAdapter, AxiosError, InternalAxiosRequestConfig } from 'axios';
import apiClient from '../../utils/api-client';
import {
  IMPERSONATION_ACTIVE_EVENT,
  IMPERSONATION_READ_ONLY_EVENT,
  setImpersonationActive
} from '../../utils/impersonation-state';

/**
 * api-client : le 403 IMPERSONATION_READ_ONLY devient une information claire,
 * sans rafraîchissement ni déconnexion ; un 401 pendant l'accès support ferme
 * l'accès sans appeler /auth/refresh.
 */

const calls: string[] = [];
const originalAdapter = apiClient.defaults.adapter;

function respondWith(status: number, data: unknown): AxiosAdapter {
  return config => {
    calls.push(`${config.method} ${config.url}`);
    const response = { status, data, statusText: '', headers: {}, config: config as InternalAxiosRequestConfig };
    return status < 400
      ? Promise.resolve(response)
      : Promise.reject({ isAxiosError: true, config, response, message: `HTTP ${status}` } as AxiosError);
  };
}

beforeEach(() => {
  calls.length = 0;
});

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
  setImpersonationActive(false);
});

describe('api-client — accès support', () => {
  it('401 puis 409 IMPERSONATION_ACTIVE au refresh : évènement émis, ni redirection ni boucle', async () => {
    const seen = vi.fn();
    window.addEventListener(IMPERSONATION_ACTIVE_EVENT, seen);
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      const status = config.url === '/auth/refresh' ? 409 : 401;
      const data = status === 409 ? { success: false, code: 'IMPERSONATION_ACTIVE' } : {};
      return Promise.reject({
        isAxiosError: true,
        config,
        response: { status, data, config },
        message: `HTTP ${status}`
      });
    };
    const error = await apiClient.get('/properties').catch(e => e);
    window.removeEventListener(IMPERSONATION_ACTIVE_EVENT, seen);
    expect(error.response.status).toBe(409);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['get /properties', 'post /auth/refresh']);
  });

  it('403 IMPERSONATION_READ_ONLY : message du serveur conservé, évènement émis, aucun refresh', async () => {
    apiClient.defaults.adapter = respondWith(403, { code: 'IMPERSONATION_READ_ONLY', message: 'Lecture seule.' });
    const seen: string[] = [];
    const handler = (e: Event) => seen.push((e as CustomEvent).detail.message);
    window.addEventListener(IMPERSONATION_READ_ONLY_EVENT, handler);

    await expect(apiClient.post('/properties', {})).rejects.toMatchObject({
      response: { data: { message: 'Lecture seule.' } }
    });
    window.removeEventListener(IMPERSONATION_READ_ONLY_EVENT, handler);

    expect(seen).toEqual(['Lecture seule.']);
    expect(calls).toEqual(['post /properties']);
  });

  it('403 IMPERSONATION_READ_ONLY sans message : texte de repli', async () => {
    apiClient.defaults.adapter = respondWith(403, { code: 'IMPERSONATION_READ_ONLY' });
    const error = await apiClient.post('/properties', {}).catch(e => e);
    expect(error.response.data.message).toBe('Accès support en lecture seule : cette action est désactivée.');
  });

  it('401 pendant l’accès support : pas de /auth/refresh, fermeture via /auth/impersonation/stop', async () => {
    setImpersonationActive(true);
    const assign = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, assign } });
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      if (config.url === '/auth/impersonation/stop') {
        return Promise.resolve({
          status: 200,
          data: { success: true, data: { returnTo: '/admin/tenants/t1' } },
          statusText: '',
          headers: {},
          config: config as InternalAxiosRequestConfig
        });
      }
      return Promise.reject({
        isAxiosError: true,
        config,
        response: { status: 401, data: {}, config },
        message: 'HTTP 401'
      } as AxiosError);
    };

    await expect(apiClient.get('/properties')).rejects.toBeTruthy();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/admin/tenants/t1'));
    expect(calls).not.toContain('post /auth/refresh');
    Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  });
});
