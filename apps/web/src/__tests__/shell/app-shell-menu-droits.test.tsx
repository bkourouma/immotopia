import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { LanguageProvider } from '../../i18n/LanguageProvider';

/**
 * BUG-2026-12-12-004 : au chargement à froid, le menu complet restait visible
 * tant que les droits du collaborateur n'étaient pas lus. Refus par défaut :
 * aucune entrée avant la réponse ; puis exactement le menu du profil.
 */
vi.mock('../../services/entitlements-service', () => ({
  getMenuEntitlements: () => Promise.reject(new Error('hors ligne'))
}));

let resolveAccess: (value: unknown) => void = () => undefined;
vi.mock('../../services/role-menu-service', () => ({
  getMyMenuAccess: () =>
    new Promise(resolve => {
      resolveAccess = resolve;
    })
}));

vi.mock('antd', async importOriginal => {
  const actual = await importOriginal<typeof import('antd')>();
  return {
    ...actual,
    Grid: { useBreakpoint: () => ({ xs: true, sm: true, md: true, lg: true, xl: true }) }
  };
});

const { AppShell } = await import('../../components/shell/AppShell');

const TENANT = 'tenant-1';

const auth = {
  user: {
    id: 'user-1',
    email: 'test@example.com',
    fullName: 'Alex Martin',
    avatarUrl: null,
    globalRole: 'USER',
    emailVerified: true,
    preferredLanguage: null,
    isActive: true,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString()
  },
  isAuthenticated: true,
  isLoading: false,
  error: null,
  tenantMembership: {
    id: 'membership-1',
    tenantId: TENANT,
    tenant: { id: TENANT, name: 'Agence Demo', slug: 'agence-demo' },
    status: 'ACTIVE'
  },
  tenantClient: null,
  isLoadingMembership: false,
  login: async () => undefined,
  logout: async () => undefined,
  register: async () => undefined,
  refreshToken: async () => undefined,
  clearError: () => undefined
} as unknown as AuthContextType;

function renderShell() {
  return render(
    <LanguageProvider>
      <AuthContext.Provider value={auth}>
        <MemoryRouter initialEntries={[`/tenant/${TENANT}/collaborators`]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="*" element={<div>contenu</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </LanguageProvider>
  );
}

const menuItems = () => document.querySelectorAll('.ant-menu-item, .ant-menu-submenu');

describe('AppShell — menu avant lecture des droits', () => {
  it('ne rend aucune entrée tant que les droits sont en cours de lecture', async () => {
    renderShell();
    expect(menuItems()).toHaveLength(0);
    expect(screen.queryByText("Profils d'utilisateurs")).not.toBeInTheDocument();
    await act(async () => {
      resolveAccess({ disabledMenuKeys: [], enabledMenuKeys: [], permissionKeys: null });
    });
  });

  it('administrateur (aucune restriction) : menu complet une fois les droits lus', async () => {
    renderShell();
    await act(async () => {
      resolveAccess({ disabledMenuKeys: [], enabledMenuKeys: [], permissionKeys: null });
    });
    await waitFor(() => expect(menuItems().length).toBeGreaterThan(10));
  });

  it('non-administrateur : seules ses entrées une fois les droits lus', async () => {
    renderShell();
    await act(async () => {
      resolveAccess({ disabledMenuKeys: [], enabledMenuKeys: [], permissionKeys: ['PROPERTIES_VIEW'] });
    });
    await waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
    expect(screen.queryByText("Profils d'utilisateurs")).not.toBeInTheDocument();
    expect(screen.queryByText("Journal d'activité")).not.toBeInTheDocument();
  });
});
