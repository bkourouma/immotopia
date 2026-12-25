import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ChargeCallTable } from '../../components/syndics/ChargeCallTable';
import { ChargeCall } from '../../types/syndic-types';
import apiClient from '../../utils/api-client';

vi.mock('../../utils/api-client', () => ({ default: { get: vi.fn() } }));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const CHARGE = {
  id: 'charge-1',
  syndicateId: 'syndic-1',
  lotId: 'lot-1',
  period: '2026-10',
  amount: 100000,
  currency: 'XOF',
  dueDate: '2026-10-16T00:00:00.000Z',
  status: 'PARTIAL',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z'
} as ChargeCall;

const renderTable = () =>
  render(
    <MemoryRouter initialEntries={['/tenant/tenant-1/syndics/syndic-1/charges']}>
      <Routes>
        <Route path="/tenant/:tenantId/syndics/:syndicId/charges" element={<ChargeCallTable items={[CHARGE]} />} />
      </Routes>
    </MemoryRouter>
  );

describe('fiche d’un appel de charges', () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
  });

  it('lit GET charges/:chargeId et affiche le copropriétaire et les règlements', async () => {
    vi.mocked(apiClient.get).mockResolvedValue({
      data: {
        success: true,
        data: {
          ...CHARGE,
          paidAmount: 40000,
          outstandingAmount: 60000,
          lot: { lotNumber: 'A12', owner: { firstName: 'Awa', lastName: 'Koné' } },
          payments: [
            {
              id: 'alloc-1',
              paymentId: 'pay-1',
              chargeCallId: 'charge-1',
              amount: 40000,
              source: 'PAYMENT',
              paidAt: '2026-10-05T00:00:00.000Z',
              method: 'CASH',
              reference: 'REC-77',
              createdAt: '2026-10-05T00:00:00.000Z'
            }
          ]
        }
      }
    });
    renderTable();

    fireEvent.click(screen.getByRole('button', { name: "Consulter l'appel de charges" }));

    expect(await screen.findByText('Awa Koné')).toBeInTheDocument();
    expect(screen.getByText('REC-77')).toBeInTheDocument();
    expect(screen.getByText('Espèces')).toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledWith('/tenants/tenant-1/syndics/syndic-1/charges/charge-1');
  });

  it('affiche l’erreur du serveur et permet de réessayer', async () => {
    vi.mocked(apiClient.get).mockRejectedValue({ response: { data: { error: 'Appel introuvable' } } });
    renderTable();

    fireEvent.click(screen.getByRole('button', { name: "Consulter l'appel de charges" }));

    expect(await screen.findByText('Appel introuvable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Appel introuvable')).toBeInTheDocument();
    expect(apiClient.get).toHaveBeenCalledTimes(2);
  });
});
