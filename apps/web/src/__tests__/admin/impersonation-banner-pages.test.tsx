import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

/**
 * Bandeau d'accès support monté une seule fois, au-dessus des routes, comme
 * dans `App.tsx` :
 *   - BUG-2026-11-30-002 : il reste visible (compte à rebours et « Quitter »)
 *     sur la page de refus que `ProtectedRoute` rend à la place de la coquille ;
 *   - BUG-2026-11-30-005 : il publie sa hauteur, sous laquelle la coquille se
 *     place (barre latérale, en-tête, tiroir).
 */

const leaveImpersonation = vi.fn();
vi.mock('../../utils/impersonation', () => ({
  leaveImpersonation: (...a: unknown[]) => leaveImpersonation(...a),
  stopImpersonation: vi.fn(),
  DEFAULT_RETURN_TO: '/admin/tenants'
}));

let authState: Record<string, unknown> = {};
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => authState }));

import { SupportAccessBanner } from '../../components/SupportAccessBanner';
import { BANNER_HEIGHT_VAR } from '../../components/ImpersonationBanner';
import { ProtectedRoute } from '../../components/ProtectedRoute';

const SUPPORT = {
  sessionId: 's1',
  expiresAt: new Date(Date.now() + 20 * 60_000).toISOString(),
  readOnly: true,
  tenantId: 'tenant-1',
  impersonator: { id: 'sa', email: 'root@platform.ci', fullName: 'Root' }
};

/** Compte consulté : un membre d'agence, rôle global USER. */
function session(impersonation: typeof SUPPORT | null) {
  return {
    isAuthenticated: true,
    isLoading: false,
    isLoadingMembership: false,
    loadError: false,
    user: { id: 'u1', email: 'agent@cocody.ci', fullName: 'Awa Koné', globalRole: 'USER' },
    tenantMembership: { tenantId: 'tenant-1' },
    activeTenantId: 'tenant-1',
    hasPermission: () => true,
    impersonation
  };
}

/** Même arbre qu'`App.tsx` : le bandeau, puis les routes protégées. */
function mountAdmin() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/admin']}>
        <SupportAccessBanner />
        <Routes>
          <Route
            path="/admin"
            element={
              <ProtectedRoute requiredRole="SUPER_ADMIN">
                <div>Administration</div>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');

beforeEach(() => {
  leaveImpersonation.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  if (offsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);
  document.documentElement.style.removeProperty(BANNER_HEIGHT_VAR);
});

describe('Bandeau d’accès support au-dessus des routes', () => {
  it('page de refus /admin : bandeau, compte à rebours et « Quitter » présents, une seule fois', async () => {
    authState = session(SUPPORT);
    mountAdmin();

    // Premier chargement du module paresseux `AccessDenied` : plus d'une seconde sous charge.
    expect(await screen.findByText('Accès non autorisé', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByText('Administration')).not.toBeInTheDocument();
    const banner = await screen.findByTestId('impersonation-banner');
    expect(banner).toHaveTextContent('Awa Koné (agent@cocody.ci) en lecture seule');
    expect(banner).toHaveTextContent(/fin dans \d\d:\d\d/);
    expect(screen.getAllByTestId('impersonation-banner')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Quitter' }));
    expect(leaveImpersonation).toHaveBeenCalledTimes(1);
  });

  it('hors accès support : la même page de refus, sans bandeau', async () => {
    authState = session(null);
    mountAdmin();

    expect(await screen.findByText('Accès non autorisé', undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByTestId('impersonation-banner')).not.toBeInTheDocument();
  });

  it('publie sa hauteur pour décaler la coquille, et la retire en disparaissant', async () => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get: () => 48 });
    authState = session(SUPPORT);
    const { unmount } = mountAdmin();

    await screen.findByTestId('impersonation-banner');
    expect(document.documentElement.style.getPropertyValue(BANNER_HEIGHT_VAR)).toBe('48px');

    unmount();
    expect(document.documentElement.style.getPropertyValue(BANNER_HEIGHT_VAR)).toBe('');
  });
});
