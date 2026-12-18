import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { App as AntApp } from 'antd';
import type { AxiosAdapter, AxiosError, InternalAxiosRequestConfig } from 'axios';
import apiClient from '../../utils/api-client';

/**
 * Accès support du super-admin : onglet de la fiche agence, bandeau global,
 * traitement du 403 IMPERSONATION_READ_ONLY. Les services et utilitaires
 * réseau sont mockés en entier (chaque export utilisé est déclaré).
 */

const listImpersonationTargets = vi.fn();
const startImpersonation = vi.fn();
vi.mock('../../services/impersonation-service', () => ({
  IMPERSONATION_REASON_MIN: 10,
  IMPERSONATION_REASON_MAX: 500,
  listImpersonationTargets: (...a: unknown[]) => listImpersonationTargets(...a),
  startImpersonation: (...a: unknown[]) => startImpersonation(...a),
  homePathForKind: (kind: string) => (kind === 'OWNER' ? '/owner' : kind === 'MEMBER' ? '/dashboard' : '/tenant')
}));

const leaveImpersonation = vi.fn();
vi.mock('../../utils/impersonation', () => ({
  leaveImpersonation: (...a: unknown[]) => leaveImpersonation(...a),
  stopImpersonation: vi.fn(),
  DEFAULT_RETURN_TO: '/admin/tenants'
}));

let authState: Record<string, unknown> = {};
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => authState }));

const listTenantRoles = vi.fn();
vi.mock('../../services/tenant-role-service', () => ({
  listTenantRoles: (...a: unknown[]) => listTenantRoles(...a)
}));

import { SupportAccessTab } from '../../components/admin/tenant-detail/SupportAccessTab';
import { ImpersonationBanner, formatCountdown } from '../../components/ImpersonationBanner';

const TARGETS = [
  {
    userId: 'u1',
    email: 'agent@cocody.ci',
    fullName: 'Awa Koné',
    kind: 'MEMBER',
    roleLabel: 'Agent',
    isActive: true,
    canImpersonate: true
  },
  {
    userId: 'u2',
    email: 'admin@platform.ci',
    fullName: 'Autre Admin',
    kind: 'MEMBER',
    roleLabel: 'Admin',
    isActive: true,
    canImpersonate: false,
    reason: 'Compte super administrateur'
  },
  {
    userId: 'u3',
    email: 'proprio@mail.ci',
    fullName: 'Moussa Traoré',
    kind: 'OWNER',
    roleLabel: null,
    isActive: true,
    canImpersonate: true
  }
];

const assign = vi.fn();
const originalLocation = window.location;

beforeEach(() => {
  listTenantRoles.mockReset().mockResolvedValue([]);
  listImpersonationTargets.mockReset().mockResolvedValue(TARGETS);
  startImpersonation.mockReset();
  leaveImpersonation.mockReset().mockResolvedValue(undefined);
  assign.mockReset();
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, assign }
  });
});

afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
  vi.useRealTimers();
});

describe('SupportAccessTab', () => {
  const mount = () =>
    render(
      <AntApp>
        <SupportAccessTab tenantId="tenant-1" />
      </AntApp>
    );

  it('liste les comptes et désactive ceux qui ne peuvent pas être endossés', async () => {
    mount();
    expect(await screen.findByText('Awa Koné')).toBeInTheDocument();
    expect(listImpersonationTargets).toHaveBeenCalledWith('tenant-1');
    expect(screen.getByText('Propriétaire')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Se connecter en tant que' });
    expect(buttons).toHaveLength(3);
    expect(buttons[1]).toBeDisabled();
  });

  // BUG-2026-11-30-004 : le rôle s'affichait par son nom technique.
  it("traduit le rôle comme l'onglet Collaborateurs ; un nom inconnu reste tel quel", async () => {
    listTenantRoles.mockResolvedValue([
      { id: 'r1', key: 'TENANT_ADMIN', name: 'Tenant Admin', isCustom: false },
      { id: 'r2', key: 'TENANT_AGENT', name: 'Tenant Agent', isCustom: false }
    ]);
    listImpersonationTargets.mockResolvedValue([
      { ...TARGETS[0], roleLabel: 'Tenant Admin' },
      { ...TARGETS[2], userId: 'u4', fullName: 'Fatou Bamba', roleLabel: 'Rôle maison, Tenant Agent' }
    ]);
    mount();

    expect(await screen.findByText('Administrateur tenant')).toBeInTheDocument();
    expect(screen.queryByText('Tenant Admin')).not.toBeInTheDocument();
    expect(screen.getByText('Rôle maison, Agent tenant')).toBeInTheDocument();
    expect(listTenantRoles).toHaveBeenCalledWith('tenant-1');
  });

  it("affiche un profil personnalisé sous le nom saisi par l'agence, sans le traduire", async () => {
    listTenantRoles.mockResolvedValue([
      { id: 'r1', key: 'TENANT_ADMIN', name: 'Tenant Admin', isCustom: false },
      { id: 'r9', key: 'TENANT_CUSTOM_0123', name: 'Tenant Agent', isCustom: true }
    ]);
    listImpersonationTargets.mockResolvedValue([{ ...TARGETS[0], roleLabel: 'Tenant Agent' }]);
    mount();

    expect(await screen.findByText('Tenant Agent')).toBeInTheDocument();
    expect(screen.queryByText('Agent tenant')).not.toBeInTheDocument();
  });

  it("refuse un motif de moins de 10 caractères, puis ouvre l'accès et redirige", async () => {
    startImpersonation.mockResolvedValue({
      sessionId: 's1',
      expiresAt: '2026-12-01T10:30:00.000Z',
      target: { id: 'u3', email: 'proprio@mail.ci', fullName: 'Moussa Traoré', kind: 'OWNER' }
    });
    mount();
    await screen.findByText('Awa Koné');
    fireEvent.click(screen.getAllByRole('button', { name: 'Se connecter en tant que' })[2]);

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('lecture seule');
    expect(dialog).toHaveTextContent('30 minutes');

    fireEvent.change(screen.getByLabelText('Motif'), { target: { value: 'court' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
    expect(await screen.findByText(/au moins 10 caractères/)).toBeInTheDocument();
    expect(startImpersonation).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Motif'), { target: { value: 'Ticket 1234 : écran vide' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmer' }));
    await waitFor(() =>
      expect(startImpersonation).toHaveBeenCalledWith({
        targetUserId: 'u3',
        tenantId: 'tenant-1',
        reason: 'Ticket 1234 : écran vide'
      })
    );
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/owner'));
  });
});

describe('ImpersonationBanner', () => {
  const mount = () =>
    render(
      <AntApp>
        <ImpersonationBanner />
      </AntApp>
    );

  const info = (expiresAt: string) => ({
    sessionId: 's1',
    expiresAt,
    readOnly: true,
    tenantId: 'tenant-1',
    impersonator: { id: 'sa', email: 'root@platform.ci', fullName: 'Root' }
  });

  it('est absent hors accès support', () => {
    authState = { impersonation: null, user: { email: 'a@b.ci', fullName: 'A' } };
    mount();
    expect(screen.queryByTestId('impersonation-banner')).not.toBeInTheDocument();
  });

  it('affiche le compte consulté et le compte à rebours, et Quitter appelle la sortie', () => {
    authState = {
      impersonation: info(new Date(Date.now() + 5 * 60_000 - 500).toISOString()),
      user: { email: 'agent@cocody.ci', fullName: 'Awa Koné' }
    };
    mount();
    const banner = screen.getByTestId('impersonation-banner');
    expect(banner).toHaveTextContent('Awa Koné (agent@cocody.ci) en lecture seule');
    expect(banner).toHaveTextContent('fin dans 05:00');
    fireEvent.click(screen.getByRole('button', { name: 'Quitter' }));
    expect(leaveImpersonation).toHaveBeenCalledTimes(1);
  });

  it("ferme l'accès automatiquement cinq secondes avant l'expiration, une seule fois", async () => {
    vi.useFakeTimers();
    authState = {
      impersonation: info(new Date(Date.now() + 7000).toISOString()),
      user: { email: 'agent@cocody.ci', fullName: 'Awa Koné' }
    };
    mount();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    // Encore 6 s : la session support est valable, rien ne part.
    expect(leaveImpersonation).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    // 4 s restantes : fermeture pendant que `/auth/impersonation/stop` peut encore répondre.
    expect(leaveImpersonation).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(10_000);
    });
    expect(leaveImpersonation).toHaveBeenCalledTimes(1);
  });

  it('formate mm:ss sans valeur négative', () => {
    expect(formatCountdown(-5)).toBe('00:00');
    expect(formatCountdown(125_000)).toBe('02:05');
  });
});

/**
 * Le 403 IMPERSONATION_READ_ONLY est traité par un intercepteur que le bandeau
 * pose sur la vraie instance `apiClient` tant que l'accès dure (hors du chunk
 * d'entrée) : seule la couche réseau d'axios (`adapter`) est simulée ici.
 */
describe('ImpersonationBanner — refus d’écriture en lecture seule', () => {
  const originalAdapter = apiClient.defaults.adapter;
  const calls: string[] = [];

  const respond403 =
    (data: unknown): AxiosAdapter =>
    config => {
      calls.push(`${config.method} ${config.url}`);
      return Promise.reject({
        isAxiosError: true,
        config,
        response: { status: 403, data, statusText: '', headers: {}, config: config as InternalAxiosRequestConfig },
        message: 'HTTP 403'
      } as AxiosError);
    };

  const mount = () =>
    render(
      <AntApp>
        <ImpersonationBanner />
      </AntApp>
    );

  /** Envoie une écriture et rend l'erreur rejetée ; la notification s'affiche dans `act`. */
  const postRejected = async () => {
    let error: AxiosError | undefined;
    await act(async () => {
      error = await apiClient.post('/properties', {}).then(
        () => undefined,
        (e: AxiosError) => e
      );
    });
    if (!error) throw new Error('la requête devait être rejetée');
    return error as AxiosError<{ code?: string; message?: string }>;
  };

  const activeSupport = () => ({
    impersonation: {
      sessionId: 's1',
      expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
      readOnly: true,
      tenantId: 'tenant-1',
      impersonator: { id: 'sa', email: 'root@platform.ci', fullName: 'Root' }
    },
    user: { email: 'agent@cocody.ci', fullName: 'Awa Koné' }
  });

  beforeEach(() => {
    calls.length = 0;
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
  });

  it('message du serveur conservé, annoncé en information, erreur rejetée, aucun refresh', async () => {
    authState = activeSupport();
    mount();
    apiClient.defaults.adapter = respond403({ code: 'IMPERSONATION_READ_ONLY', message: 'Lecture seule.' });

    const error = await postRejected();

    expect(error.response?.status).toBe(403);
    expect(error.response?.data.message).toBe('Lecture seule.');
    expect(await screen.findByText('Lecture seule.')).toBeInTheDocument();
    expect(calls).toEqual(['post /properties']);
  });

  it('sans message du serveur : texte de repli, dans la réponse et dans la notification', async () => {
    authState = activeSupport();
    mount();
    apiClient.defaults.adapter = respond403({ code: 'IMPERSONATION_READ_ONLY' });

    const error = await postRejected();

    const fallback = 'Accès support en lecture seule : cette action est désactivée.';
    expect(error.response?.data.message).toBe(fallback);
    expect(await screen.findByText(fallback)).toBeInTheDocument();
  });

  it("n'intercepte rien hors accès support, ni après le démontage du bandeau", async () => {
    authState = { impersonation: null, user: { email: 'a@b.ci', fullName: 'A' } };
    mount();
    apiClient.defaults.adapter = respond403({ code: 'IMPERSONATION_READ_ONLY' });
    const outside = await postRejected();
    expect(outside.response?.data.message).toBeUndefined();

    authState = activeSupport();
    const { unmount } = mount();
    unmount();
    const afterUnmount = await postRejected();
    expect(afterUnmount.response?.data.message).toBeUndefined();
  });

  it('un autre 403 garde son message', async () => {
    authState = activeSupport();
    mount();
    apiClient.defaults.adapter = respond403({ code: 'FORBIDDEN', message: 'Interdit.' });
    const error = await postRejected();
    expect(error.response?.data.message).toBe('Interdit.');
  });
});
