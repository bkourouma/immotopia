import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import StockReferentiel from '../../pages/finance/StockReferentiel';
import apiClient from '../../utils/api-client';

vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const get = apiClient.get as unknown as ReturnType<typeof vi.fn>;

const ARTICLE = {
  id: 'article-1',
  tenantId: 'agence-1',
  reference: 'CIM-42',
  label: 'Ciment CPJ 42,5',
  unit: 'sac',
  category: null,
  defaultCostCategoryId: null,
  defaultCostCategoryLabel: null,
  isActive: true
};

function monter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/finance/stock/parametrage']}>
          <Routes>
            <Route path="/tenant/:tenantId/finance/stock/parametrage" element={<StockReferentiel />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  get.mockReset();
  get.mockImplementation(async (url: string) => {
    if (/\/stock\/items\/article-1$/.test(url)) return { data: { success: true, data: ARTICLE } };
    if (/\/stock\/items(\?|$)/.test(url)) {
      return { data: { success: true, data: [ARTICLE], pagination: { total: 1 } } };
    }
    // Contexte terrain d'un simple lecteur : aucun droit d'écriture.
    return { data: { success: true, data: { abilities: { canManageSettings: false } } } };
  });
});

describe("Détail d'un article de stock", () => {
  it('lit GET stock/items/:itemId et affiche la fiche, même sans droit de paramétrage', async () => {
    const user = userEvent.setup();
    monter();

    await user.click(await screen.findByRole('button', { name: "Voir le détail de l'article « CIM-42 »" }));

    expect(
      await screen.findByText('Aucun poste proposé', {
        selector: '.ant-descriptions-item-content *, .ant-descriptions-item-content'
      })
    ).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/tenants/agence-1/finance/stock/items/article-1');
    expect(screen.queryByRole('button', { name: 'Corriger' })).not.toBeInTheDocument();
  });
});
