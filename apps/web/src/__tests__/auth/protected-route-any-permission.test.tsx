import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { ProtectedRoute } from '../../components/ProtectedRoute';
import { userHasPermission } from '../../utils/permissions';

/**
 * `ProtectedRoute anyPermission` : une seule clé de la liste suffit. Fichier à
 * part de `permissions.test.tsx`, dont le cas « refus d'accès » dépend de
 * l'import à froid (lent) d'`AccessDenied` : ici le composant est doublé, le
 * refus se lit sur un témoin instantané.
 */

vi.mock('../../components/primitives/AccessDenied', () => ({
  AccessDenied: () => <p>Refus doublé</p>
}));

const KEYS = ['FINANCE_SITE_PROGRESS_RECORD', 'FINANCE_ACCOUNTS_READ'];

function monter(permissions: string[]) {
  const user = {
    id: 'u1',
    email: 'a@example.com',
    globalRole: 'USER',
    memberships: [{ tenantId: 't1', permissions }]
  };
  const auth = {
    isAuthenticated: true,
    isLoading: false,
    isLoadingMembership: false,
    user,
    tenantMembership: null,
    activeTenantId: 't1',
    loadError: null,
    hasPermission: (tenantId: string, p: string | string[]) => userHasPermission(user as never, tenantId, p)
  } as unknown as AuthContextType;
  return render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={['/tenant/t1/finance/avancement-chantiers']}>
        <Routes>
          <Route
            path="/tenant/:tenantId/finance/avancement-chantiers"
            element={
              <ProtectedRoute requiredPermissions={KEYS} anyPermission>
                <p>Écran protégé</p>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  );
}

describe('ProtectedRoute anyPermission', () => {
  it('laisse passer avec la seule saisie de l’avancement', () => {
    monter(['FINANCE_SITE_PROGRESS_RECORD']);
    expect(screen.getByText('Écran protégé')).toBeInTheDocument();
  });

  it('laisse passer avec la seule lecture des comptes', () => {
    monter(['FINANCE_ACCOUNTS_READ']);
    expect(screen.getByText('Écran protégé')).toBeInTheDocument();
  });

  it('refuse sans aucune des deux clés : l’écran protégé n’est pas rendu', async () => {
    monter(['STOCK_COUNT']);
    expect(await screen.findByText('Refus doublé')).toBeInTheDocument();
    expect(screen.queryByText('Écran protégé')).not.toBeInTheDocument();
  });
});
