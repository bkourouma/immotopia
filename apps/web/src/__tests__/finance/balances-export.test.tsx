import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BalanceClients } from '../../pages/finance/BalanceClients';
import { BalanceAgee } from '../../pages/finance/BalanceAgee';
import { i18next } from '../../i18n';

const exportToCSV = vi.fn();
vi.mock('../../utils/export-utils', async importOriginal => ({
  ...(await importOriginal<typeof import('../../utils/export-utils')>()),
  exportToCSV: (...a: unknown[]) => exportToCSV(...a)
}));

const line = {
  accountId: 'compte-1',
  tenantClientId: 'client-1',
  label: 'Mariam Diomandé',
  propertyLabels: [],
  totalBilled: 100,
  totalSettled: 0,
  balance: 100,
  currency: 'XOF',
  notYetDue: 0,
  days0To30: 100,
  days30To60: 0,
  days60To90: 0,
  daysOver90: 0
};
const balance = { lines: [line], totalBalance: 100, currency: 'XOF' };

vi.mock('../../services/finance-service', () => ({
  getClientsBalance: async () => balance,
  getClientsAgingBalance: async () => balance,
  listClientBalanceProperties: async () => []
}));

// Des traductions factices : un en-tête resté en dur sortirait en français.
const headers = ['Locataire', 'Biens', 'Facturé', 'Réglé', 'Solde', '< 30 jours', '> 90 jours'];
beforeAll(async () => {
  i18next.addResourceBundle('en', 'app', Object.fromEntries(headers.map(key => [key, `en:${key}`])), true, true);
  await i18next.changeLanguage('en');
});
afterAll(async () => {
  await i18next.changeLanguage('fr');
});

async function exportedHeaders(screenElement: React.ReactElement) {
  exportToCSV.mockClear();
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/balance']}>
          <Routes>
            <Route path="/tenant/:tenantId/balance" element={screenElement} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
  await screen.findAllByText('Mariam Diomandé', {}, { timeout: 8000 });
  await userEvent.click(screen.getAllByRole('button', { name: /Exporter/ })[0]);
  const rows = exportToCSV.mock.calls[0][0] as Record<string, unknown>[];
  view.unmount();
  return Object.keys(rows[0]);
}

describe('Balances — en-têtes d’export traduits', () => {
  it('balance clients', async () => {
    expect(await exportedHeaders(<BalanceClients />)).toEqual(
      ['Locataire', 'Biens', 'Facturé', 'Réglé', 'Solde'].map(key => `en:${key}`)
    );
  });

  it('balance âgée, tranches comprises', async () => {
    expect(await exportedHeaders(<BalanceAgee />)).toEqual(
      expect.arrayContaining(['en:Locataire', 'en:< 30 jours', 'en:> 90 jours'])
    );
  });
});
