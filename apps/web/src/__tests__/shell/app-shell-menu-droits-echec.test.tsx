import React from 'react';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { LanguageProvider } from '../../i18n/LanguageProvider';

/**
 * Lecture des droits en échec : un collaborateur ne doit jamais voir le menu
 * complet. Bandeau « Réessayer », entrées soumises à un droit retirées ; un
 * administrateur d'agence garde son menu ; un changement d'agence repart de zéro.
 */
vi.mock('../../services/entitlements-service', () => ({
  getMenuEntitlements: () => Promise.reject(new Error('hors ligne'))
}));

interface Call {
  tenantId: string | null | undefined;
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}
const calls: Call[] = [];
vi.mock('../../services/role-menu-service', () => ({
  getMyMenuAccess: (tenantId?: string | null) =>
    new Promise((resolve, reject) => {
      calls.push({ tenantId, resolve, reject });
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

const T1 = 'tenant-1';
const T2 = 'tenant-2';
const last = () => calls[calls.length - 1];
const fail = (call: Call) => act(async () => call.reject(new Error('réseau')));
const succeed = (call: Call, permissionKeys: string[] | null) =>
  act(async () => call.resolve({ disabledMenuKeys: [], enabledMenuKeys: [], permissionKeys }));

function authFor(roleKeys: string[]): AuthContextType {
  return {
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
      updatedAt: new Date(0).toISOString(),
      memberships: [T1, T2].map(tenantId => ({
        tenantId,
        tenantName: tenantId,
        tenantSlug: null,
        tenantType: 'AGENCY',
        membershipId: `m-${tenantId}`,
        roleKeys,
        permissions: []
      }))
    },
    isAuthenticated: true,
    isLoading: false,
    error: null,
    tenantMembership: {
      id: 'membership-1',
      tenantId: T1,
      tenant: { id: T1, name: 'Agence Demo', slug: 'agence-demo' },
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
}

function GoToSecondTenant() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(`/tenant/${T2}/collaborators`)}>aller-agence-2</button>;
}

function renderShell(roleKeys: string[]) {
  return render(
    <LanguageProvider>
      <AuthContext.Provider value={authFor(roleKeys)}>
        <MemoryRouter initialEntries={[`/tenant/${T1}/collaborators`]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="*" element={<GoToSecondTenant />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>
    </LanguageProvider>
  );
}

const menuItems = () => document.querySelectorAll('.ant-menu-item, .ant-menu-submenu');

beforeEach(() => {
  calls.length = 0;
});

describe('AppShell — lecture des droits en échec', () => {
  it('collaborateur : bandeau, entrées à droit retirées, « Réessayer » relance la lecture', async () => {
    renderShell(['TENANT_AGENT']);
    await fail(last());

    expect(await screen.findByTestId('menu-access-error')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
    expect(screen.queryByText("Profils d'utilisateurs")).not.toBeInTheDocument();
    expect(screen.queryByText("Journal d'activité")).not.toBeInTheDocument();

    const before = calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(calls.length).toBe(before + 1);

    await succeed(last(), ['PROPERTIES_VIEW']);
    await waitFor(() => expect(screen.queryByTestId('menu-access-error')).not.toBeInTheDocument());
    await waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
    expect(screen.queryByText("Profils d'utilisateurs")).not.toBeInTheDocument();
  });

  it('administrateur d’agence : menu complet, pas de bandeau', async () => {
    renderShell(['TENANT_ADMIN']);
    await fail(last());
    await waitFor(() => expect(menuItems().length).toBeGreaterThan(10));
    expect(screen.queryByTestId('menu-access-error')).not.toBeInTheDocument();
  });

  it('changement d’agence : aucune entrée avant la réponse de la nouvelle agence', async () => {
    renderShell(['TENANT_AGENT']);
    await succeed(last(), ['PROPERTIES_VIEW']);
    await waitFor(() => expect(menuItems().length).toBeGreaterThan(0));

    fireEvent.click(screen.getByText('aller-agence-2'));
    await waitFor(() => expect(last().tenantId).toBe(T2));
    expect(menuItems()).toHaveLength(0);

    await succeed(last(), ['PROPERTIES_VIEW', 'ACTIVITY_VIEW']);
    await waitFor(() => expect(menuItems().length).toBeGreaterThan(0));
  });
});
