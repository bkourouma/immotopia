import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Leases } from '../../pages/rental/Leases';

/** Spec 053 (H10) : lien « Conservation des baux » depuis la liste, avec le droit de la page. */

const access = vi.fn();

vi.mock('../../hooks/useMenuAccess', async importOriginal => ({
  ...(await importOriginal<typeof import('../../hooks/useMenuAccess')>()),
  useMyMenuAccess: () => access()
}));

vi.mock('../../services/rental-service', () => ({
  listLeases: vi.fn().mockResolvedValue({
    success: true,
    data: [],
    pagination: { page: 1, limit: 20, total: 0, totalPages: 1 }
  }),
  deleteLease: vi.fn(),
  RentalLeaseStatus: {}
}));

vi.mock('../../services/property-service', () => ({ listProperties: vi.fn(), getProperty: vi.fn() }));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

function monter() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/rental/leases']}>
          <Routes>
            <Route path="/tenant/:tenantId/rental/leases" element={<Leases />} />
            <Route path="/tenant/:tenantId/rental/lease-retention" element={<div>Page conservation</div>} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe('Baux : lien vers la conservation', () => {
  it('visible avec RENTAL_LEASES_ARCHIVE, mène à la page de conservation', async () => {
    access.mockReturnValue({ ready: true, permissions: new Set(['RENTAL_LEASES_ARCHIVE']) });
    monter();
    await userEvent.click(await screen.findByRole('button', { name: 'Conservation des baux' }));
    await waitFor(() => expect(screen.getByText('Page conservation')).toBeInTheDocument());
  });

  it('caché sans le droit', async () => {
    access.mockReturnValue({ ready: true, permissions: new Set(['RENTAL_LEASES_VIEW']) });
    monter();
    await screen.findByText('Baux');
    expect(screen.queryByRole('button', { name: 'Conservation des baux' })).not.toBeInTheDocument();
  });
});
