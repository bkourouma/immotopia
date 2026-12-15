import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Leases } from '../../pages/rental/Leases';

const listLeases = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../services/rental-service', () => ({
  listLeases: (...a: unknown[]) => listLeases(...a),
  deleteLease: vi.fn(),
  RentalLeaseStatus: {}
}));
vi.mock('../../services/property-service', () => ({ listProperties: vi.fn(), getProperty: vi.fn() }));

function jourIso(decalage: number): string {
  const d = new Date();
  const ts = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate() + decalage);
  return new Date(ts).toISOString();
}

function bail(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    lease_number: `BAIL-${id}`,
    status: 'ACTIVE',
    start_date: '2025-01-01T00:00:00.000Z',
    end_date: jourIso(10),
    currency: 'XOF',
    rent_amount: 100000,
    property: { id: 'p1', internalReference: 'B1', address: 'Angré', title: 'Villa' },
    primaryRenter: { id: 'c1', user: { id: 'u2', fullName: 'Aissatou', email: 'a@b.c' } },
    ...overrides
  };
}

function monter(url = '/tenant/agence-1/rental/leases', data: unknown[] = [bail('1')]) {
  listLeases.mockResolvedValue({
    success: true,
    data,
    pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 }
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/tenant/:tenantId/rental/leases" element={<Leases />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const T = { timeout: 8000 };
const appels = () => listLeases.mock.calls.filter(([, f]) => f && 'page' in f);

beforeEach(() => vi.clearAllMocks());

describe('Baux : colonne Terme', () => {
  it('affiche les jours restants et la reconduction', async () => {
    monter(undefined, [bail('1', { renewal_mode: 'TACIT' })]);
    expect(await screen.findByText('Dans 10 jours', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('Reconduction : Tacite')).toBeInTheDocument();
  });

  it('affiche les jours de retard et « À préciser » sans reconduction', async () => {
    monter(undefined, [bail('1', { end_date: jourIso(-3), renewal_mode: null })]);
    expect(await screen.findByText('3 jours de retard', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('Reconduction : À préciser')).toBeInTheDocument();
  });

  it('affiche « Durée indéterminée » sans date de fin', async () => {
    monter(undefined, [bail('1', { end_date: null })]);
    expect(await screen.findByText('Durée indéterminée', undefined, T)).toBeInTheDocument();
  });

  it('envoie sort=endDate au clic sur l’en-tête', async () => {
    const user = userEvent.setup();
    monter();
    await screen.findByText('BAIL-1', undefined, T);
    await user.click(screen.getAllByRole('columnheader', { name: /Terme/ })[0]);
    await vi.waitFor(() => expect(appels().at(-1)?.[1]).toMatchObject({ sort: 'endDate', order: 'asc' }), T);
  });
});

describe('Baux : filtres de fin et archivés', () => {
  it('envoie endFrom et endTo', async () => {
    monter('/tenant/agence-1/rental/leases?endFrom=2026-01-01&endTo=2026-03-31');
    await screen.findByText('BAIL-1', undefined, T);
    expect(appels()[0][1]).toMatchObject({ endFrom: '2026-01-01', endTo: '2026-03-31' });
  });

  it('n’envoie pas archived par défaut (le serveur exclut)', async () => {
    monter();
    await screen.findByText('BAIL-1', undefined, T);
    expect(appels()[0][1]).not.toHaveProperty('archived');
  });

  it('envoie archived=include quand on le choisit', async () => {
    monter('/tenant/agence-1/rental/leases?archived=include');
    await screen.findByText('BAIL-1', undefined, T);
    expect(appels()[0][1]).toMatchObject({ archived: 'include' });
  });

  it('garde archived=only choisi même avec une recherche', async () => {
    monter('/tenant/agence-1/rental/leases?archived=only&q=x');
    await screen.findByText('BAIL-1', undefined, T);
    expect(appels()[0][1]).toMatchObject({ archived: 'only', search: 'x' });
  });

  it('passe archived=include dès qu’une recherche est saisie', async () => {
    monter('/tenant/agence-1/rental/leases?q=BAIL');
    await screen.findByText('BAIL-1', undefined, T);
    expect(appels()[0][1]).toMatchObject({ search: 'BAIL', archived: 'include' });
  });
});
