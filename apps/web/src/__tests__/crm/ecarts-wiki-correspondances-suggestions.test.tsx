import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('../../utils/api-client', () => ({ default: api, __esModule: true }));

import { PropertyMatching } from '../../components/properties/PropertyMatching';
import { FilterBuilder } from '../../components/crm/FilterBuilder';

const T = { timeout: 8000 };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Fiche affaire — biens sélectionnés', { timeout: 60_000 }, () => {
  it('affiche la sélection et change le statut d’un bien', async () => {
    const user = userEvent.setup();
    api.get.mockResolvedValue({
      data: {
        success: true,
        matches: [
          {
            id: 'm1',
            propertyId: 'p1',
            matchScore: 72,
            status: 'SHORTLISTED',
            property: { id: 'p1', title: 'Villa Cocody', internalReference: 'REF-1' }
          }
        ]
      }
    });
    api.post.mockResolvedValue({ data: { success: true, data: {} } });
    render(
      <AntApp>
        <MemoryRouter>
          <PropertyMatching tenantId="agence-1" dealId="deal-1" />
        </MemoryRouter>
      </AntApp>
    );

    expect(await screen.findByRole('link', { name: 'Villa Cocody' }, T)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/tenants/agence-1/crm/deals/deal-1/matches');

    await user.click(screen.getByRole('combobox', { name: /Villa Cocody/ }));
    await user.click(await screen.findByText('Visité', undefined, T));
    await waitFor(
      () =>
        expect(api.post).toHaveBeenCalledWith('/tenants/agence-1/crm/deals/deal-1/properties/p1/status', {
          propertyId: 'p1',
          status: 'VISITED'
        }),
      T
    );
  });
});

describe('Recherche avancée — suggestions', { timeout: 60_000 }, () => {
  it('propose les villes déjà saisies et reporte le choix dans les filtres', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    api.get.mockResolvedValue({ data: ['Abidjan'] });
    render(
      <FilterBuilder
        tenantId="agence-1"
        initialFilters={{}}
        references={{ communes: [], tags: [], users: [] }}
        onApply={onApply}
        onCancel={() => {}}
      />
    );

    await user.type(screen.getByRole('combobox', { name: 'Ville' }), 'Abi');
    await waitFor(
      () =>
        expect(api.get).toHaveBeenCalledWith('/tenants/agence-1/crm/contacts-search/suggestions/city', {
          params: { query: 'Abi' }
        }),
      T
    );
    await user.click(await screen.findByTitle('Abidjan', undefined, T));
    await user.click(screen.getByRole('button', { name: 'Appliquer les filtres' }));

    expect(onApply).toHaveBeenCalledWith(expect.objectContaining({ city: 'Abidjan' }));
  });
});
