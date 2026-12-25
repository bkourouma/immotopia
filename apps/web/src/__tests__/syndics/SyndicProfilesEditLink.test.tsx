import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import apiClient from '../../utils/api-client';
import { EditOwnerProfileModal, EditTenantProfileModal } from '../../components/syndics/profiles/EditProfileModals';
import { LinkMaintenanceRequestModal } from '../../components/syndics/profiles/LinkMaintenanceRequestModal';

vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

const api = apiClient as any;

const show = (node: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AntApp>{node}</AntApp>
    </QueryClientProvider>
  );

const base = { tenantId: 't1', syndicId: 's1', onClose: vi.fn(), onSaved: vi.fn() };

beforeEach(() => vi.clearAllMocks());

describe('Profils lot : modification et rattachement de maintenance', () => {
  it('envoie seulement les champs modifiés du profil propriétaire', async () => {
    api.patch.mockResolvedValue({ data: { data: {} } });
    show(
      <EditOwnerProfileModal
        {...base}
        profile={
          { id: 'o1', contactId: 'c1', ownershipPercentage: '100', ownedSince: '2025-01-01T00:00:00.000Z' } as any
        }
      />
    );
    const share = screen.getByLabelText('Part de propriété (%)');
    await userEvent.clear(share);
    await userEvent.type(share, '50');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tenants/t1/syndics/s1/profils/proprietaires/o1', {
        ownershipPercentage: 50
      })
    );
    expect(base.onSaved).toHaveBeenCalled();
  });

  it('efface la date de sortie d’un profil locataire avec null', async () => {
    api.patch.mockResolvedValue({ data: { data: {} } });
    show(
      <EditTenantProfileModal
        {...base}
        profile={
          {
            id: 'l1',
            contactId: 'c1',
            tenantSince: '2025-01-01T00:00:00.000Z',
            tenantUntil: '2025-06-01T00:00:00.000Z',
            chargesBilledToTenant: false
          } as any
        }
      />
    );
    await userEvent.clear(screen.getByLabelText('Date de sortie (optionnel)'));
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tenants/t1/syndics/s1/profils/locataires/l1', { tenantUntil: null })
    );
  });

  it('rattache la demande choisie à la copropriété', async () => {
    api.get.mockResolvedValue({ data: { data: [{ id: 'k1', title: 'Fuite toiture' }] } });
    api.post.mockResolvedValue({ data: { data: {} } });
    show(<LinkMaintenanceRequestModal tenantId="t1" syndicId="s1" lotOptions={[]} onClose={base.onClose} />);
    await userEvent.click(screen.getByLabelText('Demande de maintenance'));
    await userEvent.click(await screen.findByText('Fuite toiture'));
    await userEvent.click(screen.getByRole('button', { name: 'Rattacher' }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/tenants/t1/syndics/s1/incidents/link', {
        maintenanceRequestId: 'k1',
        lotId: undefined,
        isCommonArea: false,
        costImputation: 'SYNDICATE',
        imputationDetail: undefined
      })
    );
  });
});
