import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { queryKey } from '../../lib/query-keys';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { LeaseDetailPage } from '../../pages/rental/LeaseDetailPage';

/** Fiche du bail : bail clos en lecture seule, onglets de la spec 053. */

const getLease = vi.hoisted(() => vi.fn());
let permissions: Set<string> | null = null;

vi.mock('../../services/rental-service', () => ({
  getLease: (...a: unknown[]) => getLease(...a),
  updateLeaseStatus: vi.fn()
}));
vi.mock('../../services/crm-service', () => ({ getContact: vi.fn() }));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));
vi.mock('../../pages/rental/Installments', () => ({ Installments: () => <div>mock-installments</div> }));
vi.mock('../../pages/rental/Payments', () => ({ Payments: () => <div>mock-payments</div> }));
vi.mock('../../pages/rental/Penalties', () => ({ Penalties: () => <div>mock-penalties</div> }));
vi.mock('../../pages/rental/Deposits', () => ({ Deposits: () => <div>mock-deposits</div> }));
vi.mock('../../pages/rental/Documents', () => ({ Documents: () => <div>mock-documents</div> }));
vi.mock('../../components/rental/LeaseManagementTermsCard', () => ({ LeaseManagementTermsCard: () => null }));
vi.mock('../../components/rental/LeaseLifecyclePanel', () => ({
  LeaseLifecyclePanel: () => <div>mock-lifecycle</div>
}));
vi.mock('../../components/rental/inspections/LeaseInspectionsPanel', () => ({
  LeaseInspectionsPanel: () => <div>mock-inspections</div>
}));
vi.mock('../../components/signature/SignaturesPanel', () => ({ SignaturesPanel: () => <div>mock-signatures</div> }));
vi.mock('../../components/rental/direct-debit/LeaseDirectDebitPanel', () => ({
  LeaseDirectDebitPanel: () => <div>mock-direct-debit</div>
}));

const fiche = vi.hoisted(() => (nom: string) => ({ readOnly }: { readOnly: boolean }) => (
  <div>{`${nom} readOnly=${String(readOnly)}`}</div>
));
vi.mock('../../components/rental/lease-endings/LeaseEndingTab', () => ({ LeaseEndingTab: fiche('ending') }));
vi.mock('../../components/rental/lease-endings/OccupancyIndemnityCard', () => ({
  OccupancyIndemnityCard: fiche('indemnity')
}));
vi.mock('../../components/rental/lease-endings/LeaseNoticesTab', () => ({ LeaseNoticesTab: fiche('notices') }));
vi.mock('../../components/rental/lease-endings/EarlyRelistingCard', () => ({ EarlyRelistingCard: fiche('relisting') }));
vi.mock('../../components/rental/lease-endings/LeaseExitTab', () => ({ LeaseExitTab: fiche('exit') }));
vi.mock('../../components/rental/lease-endings/LeaseLegalCasesTab', () => ({ LeaseLegalCasesTab: fiche('legal') }));
vi.mock('../../components/rental/lease-endings/LeaseAttachmentsPanel', () => ({
  LeaseAttachmentsPanel: fiche('attachments')
}));
vi.mock('../../components/rental/lease-endings/LeaseClosureBanner', () => ({
  LeaseClosureBanner: ({ lease }: { lease: { closed_at?: string | null } }) =>
    lease.closed_at ? <div>bannière-bail-clos</div> : null
}));

function renderPage(search = '', client?: QueryClient) {
  const page = (
    <AntApp>
      <MemoryRouter initialEntries={[`/tenant/t1/rental/leases/l1${search}`]}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/leases/:leaseId" element={<LeaseDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
  return render(client ? <QueryClientProvider client={client}>{page}</QueryClientProvider> : page);
}

function mockLease(extra: Record<string, unknown> = {}) {
  getLease.mockResolvedValue({
    success: true,
    data: {
      id: 'l1',
      lease_number: 'BAIL-001',
      status: 'ACTIVE',
      start_date: '2026-01-01',
      end_date: '2027-01-01',
      rent_amount: 100000,
      currency: 'XOF',
      property: { id: 'p1', title: 'Villa', transactionModes: ['RENTAL'] },
      primaryRenter: null,
      ownerClient: null,
      coRenters: [],
      ...extra
    }
  });
}

beforeEach(() => {
  permissions = null;
  getLease.mockReset();
  mockLease();
});

describe('fiche du bail : bail clos et onglets de fin de bail', () => {
  it('bail ouvert : pas de bannière, onglets modifiables', async () => {
    renderPage('?onglet=attachments');
    expect(await screen.findByText('attachments readOnly=false')).toBeInTheDocument();
    expect(screen.queryByText('bannière-bail-clos')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Statut du bail' })).not.toBeDisabled();
  });

  it('bail clos : bannière, sélecteur de statut désactivé, pièces en lecture seule', async () => {
    mockLease({ closed_at: '2026-12-01T00:00:00.000Z' });
    renderPage('?onglet=attachments');
    expect(await screen.findByText('attachments readOnly=true')).toBeInTheDocument();
    expect(screen.getByText('bannière-bail-clos')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Statut du bail' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Modifier' })).toBeNull();
  });

  it('bail clos : les onglets enfants reçoivent readOnly=true', async () => {
    mockLease({ closed_at: '2026-12-01T00:00:00.000Z' });
    const user = userEvent.setup();
    renderPage('?onglet=ending');
    expect(await screen.findByText('ending readOnly=true')).toBeInTheDocument();
    expect(screen.getByText('indemnity readOnly=true')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Congés et préavis/ }));
    expect(await screen.findByText('notices readOnly=true')).toBeInTheDocument();
    expect(screen.getByText('relisting readOnly=true')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Sortie/ }));
    expect(await screen.findByText('exit readOnly=true')).toBeInTheDocument();
  });

  it('sans le droit de modification, les onglets sont en lecture seule même sur un bail ouvert', async () => {
    permissions = new Set(['RENTAL_LEASES_VIEW']);
    renderPage('?onglet=attachments');
    expect(await screen.findByText('attachments readOnly=true')).toBeInTheDocument();
  });

  it('les cinq onglets sont présents ; Contentieux seulement avec RENTAL_LITIGATION_VIEW', async () => {
    permissions = new Set(['RENTAL_LEASES_EDIT']);
    const { unmount } = renderPage();
    await screen.findByRole('tab', { name: /Fin de bail/ });
    expect(screen.getByRole('tab', { name: /Congés et préavis/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sortie/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Pièces du bail/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /Contentieux/ })).toBeNull();
    unmount();

    permissions = new Set(['RENTAL_LEASES_EDIT', 'RENTAL_LITIGATION_VIEW']);
    renderPage();
    expect(await screen.findByRole('tab', { name: /Contentieux/ })).toBeInTheDocument();
  });
});

describe('fiche du bail : relecture après une annonce « bientôt disponible »', () => {
  it("relit le bail quand la lecture de l'annonce se renouvelle", async () => {
    const client = new QueryClient();
    renderPage('', client);
    await screen.findByRole('combobox', { name: 'Statut du bail' });
    expect(getLease).toHaveBeenCalledTimes(1);

    const key = queryKey('leases', 't1', { leaseId: 'l1', view: 'early-relisting' });
    // Première lecture de la carte : pas de relecture ; la suivante (après écriture) en déclenche une.
    act(() => void client.setQueryData(key, { id: 'l1' }));
    expect(getLease).toHaveBeenCalledTimes(1);
    act(() => void client.setQueryData(key, { id: 'l1', status: 'ACTIVE' }));
    await waitFor(() => expect(getLease).toHaveBeenCalledTimes(2));
  });
});
