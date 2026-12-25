import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AuthContext from '../../context/AuthContext';
import { WorkProgramSiteLink } from '../../components/patrimoine/property-tab/WorkProgramSiteLink';
import { OwnerStatementDetailPage } from '../../pages/patrimoine/statements/OwnerStatementDetailPage';
import { ScenarioDetailModal } from '../../components/patrimoine/projections/ScenarioDetailModal';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
const droits = vi.hoisted(() => ({ value: true }));

vi.mock('../../utils/api-client', () => ({ default: api }));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ tenantMembership: { tenantId: 't1' }, hasPermission: () => droits.value })
}));
vi.mock('../../components/patrimoine/OwnerStatementSecureLinks', () => ({ OwnerStatementSecureLinks: () => null }));

const statement = {
  id: 's1',
  period: '2026-09',
  status: 'DRAFT',
  computationVersion: 99,
  totalRevenue: 0,
  totalExpenses: 0,
  netAmount: 0,
  totalRentDue: 0,
  totalArrears: 0,
  totalManagementFees: 0,
  totalManagementFeesVat: 0,
  managementFeeRate: null,
  vatRate: null,
  propertyIds: [],
  items: [],
  sentAt: null
};

beforeEach(() => {
  api.get.mockReset();
  api.patch.mockReset();
  api.patch.mockResolvedValue({ data: { data: {} } });
  droits.value = true;
});

describe('Programme de travaux : rattachement à un chantier', () => {
  const renderLink = (allowed: boolean, constructionSiteId: string | null, onLinked = vi.fn()) =>
    render(
      <AntApp>
        <AuthContext.Provider value={{ hasPermission: () => allowed } as never}>
          <WorkProgramSiteLink
            tenantId="t1"
            program={{ id: 'w1', title: 'Toiture', constructionSiteId } as never}
            onLinked={onLinked}
          />
        </AuthContext.Provider>
      </AntApp>
    );

  it('rattache le chantier choisi', async () => {
    api.get.mockResolvedValue({ data: { data: [{ id: 'c1', name: 'Chantier Cocody' }] } });
    const onLinked = vi.fn();
    renderLink(true, null, onLinked);
    await userEvent.click(screen.getByRole('button', { name: 'Chantier' }));
    await userEvent.click(await screen.findByRole('combobox'));
    await userEvent.click(await screen.findByTitle('Chantier Cocody'));
    await userEvent.click(screen.getByRole('button', { name: 'Rattacher' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/tenants/t1/patrimoine/work-programs/w1/construction-site', {
        constructionSiteId: 'c1'
      })
    );
    expect(onLinked).toHaveBeenCalled();
  });

  it('détache avec null', async () => {
    api.get.mockResolvedValue({ data: { data: [] } });
    renderLink(true, 'c1');
    await userEvent.click(screen.getByRole('button', { name: 'Chantier' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Détacher du chantier' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith(expect.any(String), { constructionSiteId: null }));
  });

  it('est masqué sans FINANCE_SITES_MANAGE', () => {
    renderLink(false, null);
    expect(screen.queryByRole('button', { name: 'Chantier' })).toBeNull();
  });
});

describe('Relevé propriétaire : modification du statut', () => {
  const renderPage = () =>
    render(
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/t1/patrimoine/statements/s1']}>
          <Routes>
            <Route path="/tenant/:tenantId/patrimoine/statements/:id" element={<OwnerStatementDetailPage />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    );

  it('marque un brouillon comme envoyé après confirmation', async () => {
    api.get.mockResolvedValue({ data: { data: statement } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Marquer comme envoyé' }));
    const confirm = await screen.findAllByRole('button', { name: 'Marquer comme envoyé' });
    await userEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/tenants/t1/owner-statements/s1', { status: 'SENT' }));
  });

  it("ne propose rien sur un relevé payé ni sans droit d'édition", async () => {
    api.get.mockResolvedValue({ data: { data: { ...statement, status: 'PAID' } } });
    const paid = renderPage();
    await screen.findByText('Période');
    expect(screen.queryByRole('button', { name: /brouillon|envoyé/ })).toBeNull();
    paid.unmount();

    droits.value = false;
    api.get.mockResolvedValue({ data: { data: statement } });
    renderPage();
    await screen.findByText('Période');
    expect(screen.queryByRole('button', { name: 'Marquer comme envoyé' })).toBeNull();
  });
});

describe('Scénario enregistré : consultation', () => {
  it('relit le scénario sur sa route et affiche ses réglages', async () => {
    api.get.mockResolvedValue({
      data: {
        data: {
          id: 'sc1',
          name: 'Vente villa',
          horizonYears: 7,
          baseScenario: 'CENTRAL',
          assumptions: { inflationPercent: 3 },
          operations: [{ type: 'MONTHLY_SAVING', fromYear: 2, amount: 1000 }],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z'
        }
      }
    });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <ScenarioDetailModal tenantId="t1" scenarioId="sc1" onClose={() => undefined} />
      </QueryClientProvider>
    );
    expect(await screen.findByText('Vente villa')).toBeInTheDocument();
    expect(screen.getByText('7 ans')).toBeInTheDocument();
    expect(screen.getByText(/épargne mensuelle/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/tenants/t1/patrimoine/scenarios/sc1');
  });
});
