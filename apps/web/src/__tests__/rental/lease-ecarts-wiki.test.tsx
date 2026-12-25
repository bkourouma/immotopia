import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LeaseCoRentersCard } from '../../components/rental/LeaseCoRentersCard';
import { Deposits } from '../../pages/rental/Deposits';
import { Documents } from '../../pages/rental/Documents';

/** Lignes wiki 74, 75, 91, 96 : co-locataires, création du dépôt, statut d'un document. */

vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  FILE_DOWNLOAD_TIMEOUT_MS: 1000
}));

vi.mock('../../hooks/useMenuAccess', () => ({ useMyMenuAccess: () => ({ permissions: null, ready: true }) }));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

import apiClient from '../../utils/api-client';

const api = apiClient as unknown as Record<'get' | 'post' | 'patch' | 'delete', ReturnType<typeof vi.fn>>;
const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } });

const BAIL: any = {
  id: 'bail-1',
  primary_renter_client_id: 'c-principal',
  owner_client_id: null,
  coRenters: [{ id: 'co-1', renter_client_id: 'c-co', renterClient: { user: { fullName: 'Awa Koné' } } }]
};

const client = (id: string, nom: string, clientType = 'RENTER') => ({
  id,
  userId: `u-${id}`,
  clientType,
  user: { fullName: nom, email: `${id}@exemple.test` }
});

function monter(element: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/x']}>
          <Routes>
            <Route path="/tenant/:tenantId/x" element={element} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe('Co-locataires', () => {
  it('liste, ajoute un client locataire et retire après confirmation', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(() =>
      ok([client('c-principal', 'Principal'), client('c-neuf', 'Moussa Diallo'), client('c-own', 'Proprio', 'OWNER')])
    );
    api.post.mockImplementation(() => ok({}));
    api.delete.mockImplementation(() => ok({}));
    const onChanged = vi.fn();
    monter(<LeaseCoRentersCard tenantId="agence-1" lease={BAIL} canEdit onChanged={onChanged} />);

    expect(screen.getByText('Awa Koné')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Ajouter un co-locataire/ }));
    await user.click(await screen.findByRole('combobox'));
    await user.click(await screen.findByTitle('Moussa Diallo'));
    expect(screen.queryByTitle('Principal')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Proprio')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/tenants/agence-1/rental/leases/bail-1/co-renters', {
        renterClientId: 'c-neuf'
      })
    );

    await user.click(screen.getByRole('button', { name: 'Retirer Awa Koné' }));
    await user.click(await screen.findByRole('button', { name: 'Retirer' }));
    await waitFor(() =>
      expect(api.delete).toHaveBeenCalledWith('/tenants/agence-1/rental/leases/bail-1/co-renters/c-co')
    );
    expect(onChanged).toHaveBeenCalled();
  }, 30000);
});

describe('Dépôt de garantie absent', () => {
  it('propose de le créer et appelle la route de création', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(() => Promise.reject({ response: { status: 404 } }));
    api.post.mockImplementation(() => ok({}));
    monter(<Deposits leaseId="bail-1" />);

    await user.click(await screen.findByRole('button', { name: /Créer le dépôt de garantie/ }, { timeout: 5000 }));
    await user.click(await screen.findByRole('button', { name: 'Créer' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/tenants/agence-1/rental/leases/bail-1/deposit'));
  }, 30000);
});

describe('Statut d un document locatif', () => {
  it('passe un brouillon au statut final après confirmation', async () => {
    const user = userEvent.setup();
    api.get.mockImplementation(() =>
      Promise.resolve({
        data: {
          success: true,
          data: [
            {
              id: 'doc-1',
              type: 'LEASE_CONTRACT',
              status: 'DRAFT',
              document_number: 'DOC-1',
              issued_at: '2026-01-05T00:00:00.000Z'
            }
          ],
          pagination: { page: 1, limit: 50, total: 1, totalPages: 1 }
        }
      })
    );
    api.patch.mockImplementation(() => ok({}));
    monter(<Documents />);

    await user.click(await screen.findByRole('button', { name: 'Autres actions pour DOC-1' }, { timeout: 5000 }));
    await user.click(await screen.findByText('Marquer comme final'));
    await user.click(await screen.findByRole('button', { name: 'Confirmer' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tenants/agence-1/rental/documents/doc-1', { status: 'FINAL' })
    );
  }, 30000);
});
