import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SaleMandateEditModal } from '../../pages/sales/SaleMandateEditModal';
import { SaleMandates } from '../../pages/sales/SaleMandates';
import type { SaleMandateDto } from '../../services/sales-service';

/** Écarts wiki 344 (modifier un mandat) et 349 (liste des compromis). */

const get = vi.fn();
const patch = vi.fn();
vi.mock('../../utils/api-client', () => ({
  default: { get: (...a: unknown[]) => get(...a), patch: (...a: unknown[]) => patch(...a), post: vi.fn() }
}));
vi.mock('../../services/membership-service', () => ({
  listAssignableMembers: vi.fn().mockResolvedValue({ data: { members: [] } })
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const mandat = {
  id: 'mandate-1',
  number: 'MV-1',
  mandateType: 'SIMPLE',
  askingPrice: 50_000_000,
  minimumPrice: null,
  commissionMode: 'PERCENT',
  commissionRate: 5,
  commissionFixedAmount: null,
  commissionPayer: 'SELLER',
  agentUserId: null,
  agentSharePercent: null,
  startDate: '2026-09-01T00:00:00.000Z',
  endDate: null,
  signedAt: null,
  notes: null
} as unknown as SaleMandateDto;

function mount(ui: React.ReactElement, url = '/tenant/agence-1/sales/mandates') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/tenant/:tenantId/sales/mandates" element={ui} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe('modifier un mandat de vente', () => {
  const ouvrir = (m: SaleMandateDto) =>
    mount(<SaleMandateEditModal tenantId="agence-1" mandate={m} onClose={vi.fn()} onSaved={vi.fn()} />);

  it('envoie le PATCH avec les conditions du mandat', async () => {
    patch.mockResolvedValue({ data: { success: true, data: mandat } });
    ouvrir(mandat);
    await userEvent.type(screen.getByLabelText('Notes'), 'à revoir');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    const [url, body] = patch.mock.calls[0];
    expect(url).toBe('/tenants/agence-1/sales/mandates/mandate-1');
    expect(body).toMatchObject({
      askingPrice: 50_000_000,
      commissionRate: 5,
      startDate: '2026-09-01',
      notes: 'à revoir'
    });
    expect(body).not.toHaveProperty('agentUserId');
  });

  it('sur un mandat signé, n’envoie que les champs non imprimés', async () => {
    patch.mockResolvedValue({ data: { success: true, data: mandat } });
    ouvrir({ ...mandat, signedAt: '2026-10-01' });
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][1]).toEqual({ minimumPrice: null, agentSharePercent: null, notes: null });
  });
});

describe('liste des compromis', () => {
  it('affiche les compromis et transmet le filtre de statut', async () => {
    get.mockResolvedValue({
      data: {
        success: true,
        data: {
          items: [
            {
              id: 'a1',
              number: 'CV-1',
              mandateId: 'mandate-1',
              mandateNumber: 'MV-1',
              propertyLabel: 'Villa',
              sellerName: 'Vendeur',
              buyerName: 'Acheteur',
              price: 1000,
              status: 'SIGNED'
            }
          ],
          total: 1,
          page: 1,
          pageSize: 20
        }
      }
    });
    mount(<SaleMandates />, '/tenant/agence-1/sales/mandates?vue=compromis&cmp.status=SIGNED');
    await screen.findByText('CV-1');
    const appel = get.mock.calls.find(([url]) => url === '/tenants/agence-1/sales/agreements');
    expect(appel?.[1]).toEqual({ params: { status: 'SIGNED', page: 1, limit: 20 } });
  });
});
