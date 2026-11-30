import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AxiosError, InternalAxiosRequestConfig } from 'axios';
import apiClient from '../../utils/api-client';
import { setImpersonationActive } from '../../utils/impersonation-state';
import { leaveImpersonation } from '../../utils/impersonation';

/**
 * api-client : un 409 IMPERSONATION_ACTIVE au rafraîchissement recharge la page
 * (sans redirection ni boucle) ; un 401 pendant l'accès support ferme l'accès
 * sans appeler /auth/refresh. Le 403 IMPERSONATION_READ_ONLY est traité par le
 * bandeau (voir impersonation.test.tsx), plus par api-client.
 */

const calls: string[] = [];
const originalAdapter = apiClient.defaults.adapter;
const originalLocation = window.location;
const assign = vi.fn();
const reload = vi.fn();

function ok(config: InternalAxiosRequestConfig, data: unknown) {
  return Promise.resolve({ status: 200, data, statusText: '', headers: {}, config });
}

function fail(config: InternalAxiosRequestConfig, status: number, data: unknown = {}) {
  return Promise.reject({
    isAxiosError: true,
    config,
    response: { status, data, config },
    message: `HTTP ${status}`
  } as AxiosError);
}

beforeEach(() => {
  calls.length = 0;
  assign.mockReset();
  reload.mockReset();
  sessionStorage.removeItem('immotopia.impersonationReload');
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, assign, reload }
  });
});

afterEach(() => {
  apiClient.defaults.adapter = originalAdapter;
  setImpersonationActive(false);
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
});

describe('api-client — accès support', () => {
  it('401 puis 409 IMPERSONATION_ACTIVE au refresh : rechargement de la page, ni redirection ni boucle', async () => {
    const hrefBefore = window.location.href;
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      return config.url === '/auth/refresh'
        ? fail(config, 409, { success: false, code: 'IMPERSONATION_ACTIVE' })
        : fail(config, 401);
    };
    const error = await apiClient.get('/properties').catch(e => e);
    expect(error.response.status).toBe(409);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
    expect(window.location.href).toBe(hrefBefore);
    expect(calls).toEqual(['get /properties', 'post /auth/refresh']);
  });

  it('409 répété : un seul rechargement par tranche de 30 s, jamais de boucle', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      return config.url === '/auth/refresh'
        ? fail(config, 409, { success: false, code: 'IMPERSONATION_ACTIVE' })
        : fail(config, 401);
    };

    await apiClient.get('/properties').catch(() => undefined);
    await apiClient.get('/properties').catch(() => undefined);
    expect(reload).toHaveBeenCalledTimes(1);

    now.mockReturnValue(1_000_000 + 31_000);
    await apiClient.get('/properties').catch(() => undefined);
    expect(reload).toHaveBeenCalledTimes(2);
    now.mockRestore();
  });

  it('un autre 409 au refresh ne recharge pas la page', async () => {
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      return config.url === '/auth/refresh' ? fail(config, 409, { code: 'CONFLICT' }) : fail(config, 401);
    };
    await expect(apiClient.get('/properties')).rejects.toMatchObject({ response: { status: 409 } });
    expect(reload).not.toHaveBeenCalled();
  });

  it('403 IMPERSONATION_READ_ONLY : api-client le rejette tel quel, sans refresh', async () => {
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      return fail(config, 403, { code: 'IMPERSONATION_READ_ONLY', message: 'Lecture seule.' });
    };
    await expect(apiClient.post('/properties', {})).rejects.toMatchObject({
      response: { status: 403, data: { message: 'Lecture seule.' } }
    });
    expect(calls).toEqual(['post /properties']);
  });

  it('401 pendant l’accès support : pas de /auth/refresh, fermeture via /auth/impersonation/stop', async () => {
    setImpersonationActive(true);
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      if (config.url === '/auth/impersonation/stop') {
        return ok(config, { success: true, data: { returnTo: '/admin/tenants/t1' } });
      }
      return fail(config, 401);
    };

    await expect(apiClient.get('/properties')).rejects.toBeTruthy();
    await vi.waitFor(() => expect(assign).toHaveBeenCalledWith('/admin/tenants/t1'));
    expect(calls).not.toContain('post /auth/refresh');
  });
});

describe('leaveImpersonation', () => {
  it('stop répond 401 (accès déjà expiré) : retour à l’espace admin, pas à /login, sans refresh', async () => {
    setImpersonationActive(true);
    apiClient.defaults.adapter = config => {
      calls.push(`${config.method} ${config.url}`);
      return fail(config, 401, { success: false, message: 'Jeton invalide ou expiré.' });
    };

    await leaveImpersonation();

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/admin/tenants');
    expect(calls).toEqual(['post /auth/impersonation/stop']);
  });

  it('stop répond 200 : retour à l’adresse donnée par le serveur', async () => {
    setImpersonationActive(true);
    apiClient.defaults.adapter = config => ok(config, { success: true, data: { returnTo: '/admin/tenants/t9' } });

    await leaveImpersonation();

    expect(assign).toHaveBeenCalledWith('/admin/tenants/t9');
  });

  it.each([
    ['barre oblique inverse', '/\\evil.example'],
    ['double barre oblique', '//evil.example'],
    ['URL absolue', 'https://evil.example/admin'],
    ['barre inverse encodée', '/%5Cevil.example'],
    ['valeur non textuelle', 42]
  ])('returnTo hors du site (%s) : retour par défaut, jamais vers l’extérieur', async (_label, returnTo) => {
    setImpersonationActive(true);
    apiClient.defaults.adapter = config => ok(config, { success: true, data: { returnTo } });

    await leaveImpersonation();

    expect(assign).toHaveBeenCalledTimes(1);
    expect(assign).toHaveBeenCalledWith('/admin/tenants');
  });
});
