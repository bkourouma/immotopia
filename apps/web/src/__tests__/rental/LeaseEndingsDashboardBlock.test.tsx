import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LeaseEndingsDashboardBlock } from '../../components/rental/lease-endings/LeaseEndingsDashboardBlock';

const getLeaseEndingCounters = vi.fn();

vi.mock('../../services/lease-endings-service', () => ({
  getLeaseEndingCounters: (...a: unknown[]) => getLeaseEndingCounters(...a)
}));

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname + loc.search}</div>;
}

function mount() {
  return render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<LeaseEndingsDashboardBlock tenantId="agence-1" />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => vi.clearAllMocks());

describe('Bloc « Fins de bail » du tableau de bord', () => {
  it('affiche les six compteurs (zéros compris) et mène à l’écran filtré', async () => {
    const user = userEvent.setup({ delay: null });
    getLeaseEndingCounters.mockResolvedValue({
      counters: {
        overdue: 3,
        actionRequired: 0,
        tacitRenewalPlanned: 2,
        noticesInProgress: 0,
        exitsInProgress: 1,
        inLitigation: 0
      },
      period: { from: '2026-12-15', to: '2027-03-15' }
    });
    mount();
    expect(await screen.findByText('Échus à régulariser')).toBeInTheDocument();
    expect(getLeaseEndingCounters).toHaveBeenCalledWith('agence-1', { period: '90d' });
    expect(screen.getByRole('button', { name: 'Échus à régulariser : 3' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'En contentieux : 0' })).toBeInTheDocument();
    expect(screen.getAllByRole('button').length).toBe(7);

    await user.click(screen.getByRole('button', { name: 'Sorties en cours : 1' }));
    expect(screen.getByTestId('where')).toHaveTextContent(
      '/tenant/agence-1/rental/lease-endings?counter=exitsInProgress'
    );
  });

  it('propose le lien vers toutes les fins de bail', async () => {
    const user = userEvent.setup({ delay: null });
    getLeaseEndingCounters.mockResolvedValue({
      counters: {
        overdue: 0,
        actionRequired: 0,
        tacitRenewalPlanned: 0,
        noticesInProgress: 0,
        exitsInProgress: 0,
        inLitigation: 0
      },
      period: { from: '2026-12-15', to: '2027-03-15' }
    });
    mount();
    await user.click(await screen.findByRole('button', { name: 'Voir toutes les fins de bail' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/tenant/agence-1/rental/lease-endings');
  });

  it('reste discret en cas d’erreur', async () => {
    getLeaseEndingCounters.mockRejectedValue(new Error('boom'));
    mount();
    await waitFor(() =>
      expect(screen.getByText('Les fins de bail ne sont pas disponibles pour le moment.')).toBeInTheDocument()
    );
    expect(screen.queryByText(/Échus/)).not.toBeInTheDocument();
  });
});
