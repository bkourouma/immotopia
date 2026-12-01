import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

/**
 * BUG-2026-11-30-007 : un clic sur une notification dont le lien est
 * `/login?redirect=<chemin>` ne doit pas montrer le formulaire à un utilisateur déjà connecté.
 */

const authState = { isAuthenticated: false };
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    login: vi.fn().mockResolvedValue(undefined),
    error: null,
    clearError: vi.fn(),
    isLoading: false,
    isAuthenticated: authState.isAuthenticated
  })
}));

import { Login } from '../../pages/Login';

const Where: React.FC = () => {
  const location = useLocation();
  return <div data-testid="where">{location.pathname + location.search + location.hash}</div>;
};

function renderAt(url: string): void {
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('Login : session déjà ouverte', () => {
  beforeEach(() => {
    authState.isAuthenticated = false;
  });

  it('suit la cible interne sans afficher le formulaire', async () => {
    authState.isAuthenticated = true;
    const cible = '/tenant/t1/admin/maintenance/tickets/k1';
    renderAt(`/login?redirect=${encodeURIComponent(cible)}`);
    expect((await screen.findByTestId('where')).textContent).toBe(cible);
    expect(screen.queryByLabelText('Adresse email')).not.toBeInTheDocument();
  });

  it('ouvre le tableau de bord sans redirect', async () => {
    authState.isAuthenticated = true;
    renderAt('/login');
    expect((await screen.findByTestId('where')).textContent).toBe('/dashboard');
  });

  it.each([['//evil.com'], ['https://evil.com']])('refuse %s et ouvre le tableau de bord', async redirect => {
    authState.isAuthenticated = true;
    renderAt(`/login?redirect=${encodeURIComponent(redirect)}`);
    expect((await screen.findByTestId('where')).textContent).toBe('/dashboard');
  });

  it('garde le formulaire pour invite=accepted', async () => {
    authState.isAuthenticated = true;
    renderAt('/login?invite=accepted');
    expect(await screen.findByLabelText('Adresse email')).toBeInTheDocument();
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('garde le formulaire pour reauth=1 (session refusée par le serveur)', async () => {
    authState.isAuthenticated = true;
    renderAt(`/login?redirect=${encodeURIComponent('/owner/account')}&reauth=1`);
    expect(await screen.findByLabelText('Adresse email')).toBeInTheDocument();
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });

  it('garde le formulaire quand personne n’est connecté', async () => {
    renderAt(`/login?redirect=${encodeURIComponent('/owner/account')}`);
    expect(await screen.findByLabelText('Adresse email')).toBeInTheDocument();
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
  });
});
