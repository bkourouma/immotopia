import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import { DirectDebitCreditorsCard } from '../DirectDebitCreditorsCard';

vi.mock('../../../../services/direct-debit-service', () => ({
  createCreditor: vi.fn(),
  listCreditors: vi.fn().mockResolvedValue([]),
  updateCreditor: vi.fn()
}));
vi.mock('../../../../services/treasury-service', () => ({
  listTreasuryAccounts: vi
    .fn()
    .mockResolvedValue([{ id: 'a-1', kind: 'CASH', label: 'Caisse', accountNumber: '57', isActive: true }])
}));
vi.mock('../../../../help', () => ({
  HelpSectionTitle: ({ title }: { title: React.ReactNode }) => <span>{title}</span>
}));

describe('DirectDebitCreditorsCard, aucun compte bancaire libre', () => {
  it('affiche une alerte avec un lien vers la trésorerie', async () => {
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <AntApp>
            <DirectDebitCreditorsCard tenantId="agence-1" />
          </AntApp>
        </QueryClientProvider>
      </MemoryRouter>
    );
    fireEvent.click(await screen.findByRole('button', { name: /Nouveau créancier/ }));
    expect(await screen.findByText(/Aucun compte bancaire libre : créez/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ouvrir la trésorerie' })).toHaveAttribute(
      'href',
      '/tenant/agence-1/finance/tresorerie'
    );
  });
});
