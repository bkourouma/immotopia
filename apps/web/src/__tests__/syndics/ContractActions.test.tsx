import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { SyndicProviders } from '../../pages/syndics/SyndicProviders';

/** Contrats de maintenance : consulter, modifier, supprimer, lier (mock à la frontière `utils/api-client`). */

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
const access = vi.hoisted(() => ({ permissions: null as Set<string> | null }));

vi.mock('../../utils/api-client', () => ({ default: api, apiClient: api }));
vi.mock('../../hooks/useFormFieldModes', async () => (await import('./charges-form-modes-mock')).formModesModule);
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions: access.permissions, ready: true })
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../pages/syndics/useSyndicRouteContext', () => ({
  useSyndicRouteContext: () => ({ tenantId: 't1', syndicId: 's1' })
}));
vi.mock('../../components/primitives/ExportMenu', () => ({ ExportMenu: () => null }));
vi.mock('../../components/syndics/LinkedProviderInvoices', () => ({ LinkedProviderInvoices: () => null }));

const T = { timeout: 30000 };
const BASE = '/tenants/t1/syndics/s1';
const CONTRACT = {
  id: 'c1',
  syndicateId: 's1',
  providerId: 'p1',
  nature: 'Nettoyage',
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: null,
  annualAmount: '1000',
  currency: 'XOF',
  renewalAlertDays: 30,
  status: 'ACTIVE',
  provider: { id: 'p1', name: 'Hydro' }
};

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter>
          <SyndicProviders />
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  access.permissions = null;
  api.get.mockImplementation((url: string) => {
    if (url === `${BASE}/prestataires`)
      return ok({
        providers: [{ id: 'p1', name: 'Hydro', contracts: [CONTRACT] }],
        contracts: [CONTRACT],
        commonAssets: []
      });
    if (url === `${BASE}/contrats/c1`) return ok(CONTRACT);
    return ok([]);
  });
  api.post.mockImplementation(() => ok({}));
  api.patch.mockImplementation(() => ok(CONTRACT));
  api.delete.mockImplementation(() => ok(CONTRACT));
});

describe('Contrats de maintenance : actions', () => {
  it('consulte un contrat par son identifiant', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Consulter le contrat « Nettoyage »' }, T));
    expect(await screen.findByText('Aucun rattachement', undefined, T)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith(`${BASE}/contrats/c1`);
  }, 120000);

  it('modifie un contrat (PATCH)', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Modifier le contrat « Nettoyage »' }, T));
    await user.click(await screen.findByRole('button', { name: 'Enregistrer les modifications' }, T));
    await vi.waitFor(() => expect(api.patch).toHaveBeenCalled(), T);
    expect(api.patch).toHaveBeenCalledWith(
      `${BASE}/contrats/c1`,
      expect.objectContaining({ nature: 'Nettoyage', endDate: null, annualAmount: 1000, status: 'ACTIVE' })
    );
    expect(api.post).not.toHaveBeenCalled();
  }, 120000);

  it('supprime un contrat après confirmation', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Supprimer le contrat « Nettoyage »' }, T));
    expect(api.delete).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Supprimer le contrat' }, T));
    await vi.waitFor(() => expect(api.delete).toHaveBeenCalledWith(`${BASE}/contrats/c1`), T);
  }, 120000);

  it('lie un contrat existant', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(await screen.findByRole('button', { name: 'Lier un contrat existant' }, T));
    await user.click(
      await within(await screen.findByRole('dialog', undefined, T)).findByRole('combobox', { name: 'Contrat' }, T)
    );
    await user.click(await screen.findByTitle('Nettoyage — Hydro', undefined, T));
    await user.click(screen.getByRole('button', { name: 'Lier le contrat' }));
    await vi.waitFor(
      () =>
        expect(api.post).toHaveBeenCalledWith(`${BASE}/contracts/link`, {
          maintenanceContractId: 'c1',
          scope: undefined,
          budgetLineItemId: undefined
        }),
      T
    );
  }, 120000);

  it('sans SYNDIC_EDIT, seule la consultation est proposée', async () => {
    access.permissions = new Set(['SYNDIC_VIEW']);
    mount();
    await screen.findByRole('button', { name: 'Consulter le contrat « Nettoyage »' }, T);
    expect(screen.queryByRole('button', { name: 'Modifier le contrat « Nettoyage »' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Supprimer le contrat « Nettoyage »' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lier un contrat existant' })).not.toBeInTheDocument();
  }, 120000);
});
