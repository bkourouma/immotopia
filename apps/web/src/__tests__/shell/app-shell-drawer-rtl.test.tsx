import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { LanguageProvider, LanguageContext, type LanguageContextValue } from '../../i18n/LanguageProvider';
import { useLanguage } from '../../i18n/useLanguage';

vi.mock('../../services/entitlements-service', () => ({
  getMenuEntitlements: () => Promise.reject(new Error('hors ligne'))
}));

const { AppShell } = await import('../../components/shell/AppShell');

/**
 * BUG-2026-11-30-008 : le tiroir de navigation s'ouvre du côté du début de
 * ligne. `setupTests` mocke `matchMedia` à `matches: false` : la coquille est
 * rendue au palier mobile, celui où le bouton de menu existe.
 */

const TENANT = 'tenant-1';

const collaborateur = {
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

/** Reprend le vrai fournisseur (français) et n'en change que le sens d'écriture. */
const WithDirection: React.FC<{ rtl: boolean; children: React.ReactNode }> = ({ rtl, children }) => {
  const real = useLanguage();
  const value = { ...real, rtl, direction: rtl ? 'rtl' : 'ltr' } as LanguageContextValue;
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

function renderShell(rtl: boolean) {
  return render(
    <LanguageProvider>
      <WithDirection rtl={rtl}>
        <AuthContext.Provider value={collaborateur}>
          <MemoryRouter initialEntries={[`/tenant/${TENANT}/rental/leases`]}>
            <Routes>
              <Route element={<AppShell />}>
                <Route path="*" element={<div data-testid="contenu">contenu</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </WithDirection>
    </LanguageProvider>
  );
}

async function openDrawer(): Promise<Element> {
  fireEvent.click(await screen.findByRole('button', { name: 'Ouvrir la navigation' }));
  await waitFor(() => expect(document.querySelector('.ant-drawer')).not.toBeNull());
  return document.querySelector('.ant-drawer') as Element;
}

describe('AppShell : côté du tiroir de navigation', () => {
  it('s’ouvre à droite quand la langue est RTL', async () => {
    renderShell(true);
    const drawer = await openDrawer();
    expect(drawer).toHaveClass('ant-drawer-right');
    expect(drawer).not.toHaveClass('ant-drawer-left');
  });

  it('s’ouvre à gauche sinon', async () => {
    renderShell(false);
    const drawer = await openDrawer();
    expect(drawer).toHaveClass('ant-drawer-left');
    expect(drawer).not.toHaveClass('ant-drawer-right');
  });
});
