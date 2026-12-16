import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { AvancementChantiers } from '../../pages/finance/AvancementChantiers';

/**
 * Page « Avancement des chantiers » (chef de chantier, sans aucun montant).
 * Seul `utils/api-client` est doublé : le service et `SiteProgressSection`
 * tournent par-dessus, pour vérifier les routes réellement appelées.
 */

vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }
}));
import apiClient from '../../utils/api-client';

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const get = apiClient.get as unknown as ReturnType<typeof vi.fn>;
const post = apiClient.post as unknown as ReturnType<typeof vi.fn>;
const TIMEOUT = { timeout: 8000 };

const LIGNES = [
  {
    id: 's1',
    name: 'Villa duplex',
    zone: 'Angré',
    status: 'IN_PROGRESS',
    progressPercent: 70,
    closedAt: null,
    lastEntryDate: '2026-09-15T00:00:00.000Z'
  },
  {
    id: 's2',
    name: 'Résidence Palmiers',
    zone: null,
    status: 'PLANNED',
    progressPercent: 0,
    closedAt: null,
    lastEntryDate: null
  }
];
const RELEVE = {
  id: 'r1',
  siteId: 's1',
  entryDate: '2026-09-15T00:00:00.000Z',
  percent: 70,
  note: 'Toiture',
  createdByUserId: 'u1',
  createdByLabel: 'Awa',
  createdAt: '2026-09-16T10:00:00.000Z'
};

function mount(droits: string[]) {
  const auth = {
    hasPermission: (_t: string, p: string) => droits.includes(p)
  } as unknown as AuthContextType;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <AuthContext.Provider value={auth}>
      <QueryClientProvider client={queryClient}>
        <AntApp>
          <MemoryRouter initialEntries={['/tenant/agence-1/finance/avancement-chantiers']}>
            <Routes>
              <Route path="/tenant/:tenantId/finance/avancement-chantiers" element={<AvancementChantiers />} />
            </Routes>
          </MemoryRouter>
        </AntApp>
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}

let lignes = LIGNES;
const urls = () => get.mock.calls.map(c => String(c[0]));

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  lignes = LIGNES;
  get.mockImplementation(async (url: string) => {
    if (url.endsWith('/finance/sites-progress')) return { data: { success: true, data: lignes } };
    if (url.endsWith('/progress')) return { data: { success: true, data: [RELEVE] } };
    throw new Error(`appel inattendu ${url}`);
  });
  post.mockResolvedValue({ data: { success: true, data: RELEVE } });
});

describe('Avancement des chantiers', () => {
  it('affiche les lignes, le statut et « Aucun relevé » quand il n’y en a pas', async () => {
    mount(['FINANCE_SITE_PROGRESS_RECORD']);
    expect(await screen.findByText('Villa duplex', {}, TIMEOUT)).toBeInTheDocument();
    expect(screen.getByText('Résidence Palmiers')).toBeInTheDocument();
    expect(screen.getByText('Angré')).toBeInTheDocument();
    expect(screen.getByText('En cours')).toBeInTheDocument();
    expect(screen.getByText('Aucun relevé')).toBeInTheDocument();
  });

  it('affiche l’état vide', async () => {
    lignes = [];
    mount(['FINANCE_SITE_PROGRESS_RECORD']);
    expect(await screen.findByText("Aucun chantier n'est encore enregistré.", {}, TIMEOUT)).toBeInTheDocument();
  });

  it('ouvre le tiroir avec le formulaire pour le seul droit de saisie, sans appeler de route interdite', async () => {
    mount(['FINANCE_SITE_PROGRESS_RECORD']);
    await screen.findByText('Villa duplex', {}, TIMEOUT);
    await userEvent.click(screen.getAllByRole('button', { name: /Voir l'avancement/ })[0]);
    expect(await screen.findByRole('form', { name: /Saisir l'avancement/ }, TIMEOUT)).toBeInTheDocument();
    await screen.findByText('Toiture', {}, TIMEOUT);
    for (const url of urls()) {
      expect(url).not.toMatch(/\/finance\/sites$/);
      expect(url).not.toMatch(/\/detail/);
      expect(url).not.toMatch(/budget/);
      expect(url).not.toMatch(/\/sites\/[^/]+$/);
    }
    expect(urls()).toContain('/tenants/agence-1/finance/sites-progress');
    expect(urls()).toContain('/tenants/agence-1/finance/sites/s1/progress');
  });

  it('n’affiche pas le formulaire avec la seule lecture des comptes', async () => {
    mount(['FINANCE_ACCOUNTS_READ']);
    await screen.findByText('Villa duplex', {}, TIMEOUT);
    await userEvent.click(screen.getAllByRole('button', { name: /Voir l'avancement/ })[0]);
    await screen.findByText('Toiture', {}, TIMEOUT);
    expect(screen.queryByRole('form', { name: /Saisir l'avancement/ })).not.toBeInTheDocument();
  });

  it('rafraîchit la liste après un enregistrement', async () => {
    mount(['FINANCE_SITE_PROGRESS_RECORD']);
    await screen.findByText('Villa duplex', {}, TIMEOUT);
    await userEvent.click(screen.getAllByRole('button', { name: /Voir l'avancement/ })[0]);
    const champ = await screen.findByLabelText(/^Avancement \(%\)/, {}, TIMEOUT);
    await userEvent.type(champ, '80');
    const avant = urls().filter(u => u.endsWith('/sites-progress')).length;
    await userEvent.click(screen.getByRole('button', { name: /Enregistrer l'avancement/ }));
    await waitFor(() => expect(post).toHaveBeenCalled(), TIMEOUT);
    expect(post.mock.calls[0][0]).toBe('/tenants/agence-1/finance/sites/s1/progress');
    await waitFor(
      () => expect(urls().filter(u => u.endsWith('/sites-progress')).length).toBeGreaterThan(avant),
      TIMEOUT
    );
  });
});
