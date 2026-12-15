import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import LeaseNoticesRegisterPage from '../../pages/rental/LeaseNoticesRegisterPage';

/** Registre des congés et préavis de l'agence (spec 053, lot 2). */

const listNotices = vi.fn();
const dataViewProps = vi.fn();
const collectAllPages = vi.fn();

vi.mock('../../services/lease-notices-service', () => ({
  listNotices: (...a: unknown[]) => listNotices(...a)
}));
vi.mock('../../components/rental/lease-endings/NoticeFormModal', () => ({
  noticeKindLabel: (k: string) => `Nature ${k}`
}));
vi.mock('../../components/rental/lease-endings/NoticeTimeline', () => ({
  noticeStatusLabel: (s: string) => `Statut ${s}`,
  noticeStatusColor: () => 'blue'
}));
vi.mock('../../utils/table-export/collect', () => ({
  collectAllPages: (...a: unknown[]) => collectAllPages(...a)
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../components/primitives', async importOriginal => {
  const actual = await importOriginal<typeof import('../../components/primitives')>();
  const ActualDataView = actual.DataView as unknown as React.ComponentType<Record<string, unknown>>;
  return {
    ...actual,
    DataView: (props: Record<string, unknown>) => {
      dataViewProps(props);
      return <ActualDataView {...props} />;
    }
  };
});

const OPTS = { timeout: 8000 };

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'n1',
    leaseId: 'l1',
    lease: {
      id: 'l1',
      leaseNumber: 'BAIL-2026-0001',
      status: 'ACTIVE',
      property: { id: 'p1', title: 'Villa Cocody', internalReference: null, address: null },
      renter: { clientId: 'c1', name: 'Awa Traoré' }
    },
    kind: 'LANDLORD_NOTICE',
    status: 'NOTIFIED',
    requestedEffectiveDate: '2027-03-01',
    effectiveDate: '2027-03-01',
    isLate: true,
    receivedAt: '2026-12-02',
    createdAt: '2026-12-01T10:00:00.000Z',
    documentsCount: 3,
    ...over
  };
}

function page(rows: unknown[], total = rows.length) {
  return { data: rows, pagination: { page: 1, limit: 20, total, totalPages: 1 } };
}

function mount(search = '') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <MemoryRouter initialEntries={[`/tenant/a1/rental/notices${search}`]}>
          <Routes>
            <Route path="/tenant/:tenantId/rental/notices" element={<LeaseNoticesRegisterPage />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  collectAllPages.mockImplementation(
    async (fetchPage: (p: number, l: number) => Promise<{ items: unknown[]; total: number }>) => {
      const r = await fetchPage(1, 100);
      return { items: r.items, total: r.total, truncated: false };
    }
  );
});

describe('LeaseNoticesRegisterPage', () => {
  it('liste les congés paginés côté serveur', async () => {
    listNotices.mockResolvedValue(page([row()], 41));
    mount();
    const link = await screen.findByRole('link', { name: 'BAIL-2026-0001' }, OPTS);
    expect(link).toHaveAttribute('href', '/tenant/a1/rental/leases/l1?onglet=notices');
    expect(screen.getByText('Villa Cocody')).toBeInTheDocument();
    expect(screen.getByText('Awa Traoré')).toBeInTheDocument();
    expect(screen.getAllByText('Tardif').length).toBeGreaterThan(1);
    expect(screen.getByText('Statut NOTIFIED')).toBeInTheDocument();
    expect(listNotices).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({ page: 1, limit: 20, sort: 'createdAt', order: 'desc' })
    );
    const last = dataViewProps.mock.calls.at(-1)?.[0] as { total: number };
    expect(last.total).toBe(41);
  });

  it('transmet les filtres à listNotices', async () => {
    listNotices.mockResolvedValue(page([row()]));
    mount('?kind=LANDLORD_NOTICE,TENANT_NOTICE&status=NOTIFIED&q=dupont&periodeFrom=2026-01-01&periodeTo=2026-12-31');
    await screen.findByRole('link', { name: 'BAIL-2026-0001' }, OPTS);
    expect(listNotices).toHaveBeenCalledWith(
      'a1',
      expect.objectContaining({
        kind: ['LANDLORD_NOTICE', 'TENANT_NOTICE'],
        status: ['NOTIFIED'],
        search: 'dupont',
        from: '2026-01-01',
        to: '2026-12-31'
      })
    );
  });

  it('affiche la date demandée dans la colonne triée et la date retenue à part', async () => {
    listNotices.mockResolvedValue(
      page([row({ requestedEffectiveDate: '2027-03-01', effectiveDate: null, isLate: true })])
    );
    mount();
    await screen.findByRole('link', { name: 'BAIL-2026-0001' }, OPTS);
    expect(screen.getAllByText("Date d'effet demandée").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Date d'effet retenue").length).toBeGreaterThan(0);
    expect(screen.getAllByText('Aucune').length).toBeGreaterThan(0);
    const last = dataViewProps.mock.calls.at(-1)?.[0] as { columns: { key?: string; sorter?: boolean }[] };
    const sortable = last.columns.filter(c => c.sorter).map(c => c.key);
    expect(sortable).toContain('requestedEffectiveDate');
    expect(last.columns.find(c => c.key === 'effectiveDate')?.sorter).toBeUndefined();
  });

  it('affiche l’état vide', async () => {
    listNotices.mockResolvedValue(page([]));
    mount();
    expect(await screen.findByText('Aucun congé ni préavis enregistré.', undefined, OPTS)).toBeInTheDocument();
  });

  it('exporte toutes les pages par collectAllPages avec les mêmes filtres', async () => {
    listNotices.mockResolvedValue(page([row()]));
    mount('?status=NOTIFIED');
    await screen.findByRole('link', { name: 'BAIL-2026-0001' }, OPTS);
    const props = dataViewProps.mock.calls.at(-1)?.[0] as {
      export: { fetchAll: () => Promise<{ items: unknown[] }> };
    };
    listNotices.mockClear();
    const result = await props.export.fetchAll();
    expect(collectAllPages).toHaveBeenCalledTimes(1);
    expect(result.items).toHaveLength(1);
    await waitFor(() =>
      expect(listNotices).toHaveBeenCalledWith(
        'a1',
        expect.objectContaining({ status: ['NOTIFIED'], page: 1, limit: 100 })
      )
    );
  });
});
