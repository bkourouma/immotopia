import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SupplierInvoicePurchaseOrderModal } from '../../components/finance/SupplierInvoicePurchaseOrderModal';
import { RetentionDetailDrawer } from '../../components/finance/RetentionDetailDrawer';
import type { SupplierInvoice } from '../../types/finance-lot2-types';

vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

import apiClient from '../../utils/api-client';

const get = apiClient.get as unknown as ReturnType<typeof vi.fn>;
const post = apiClient.post as unknown as ReturnType<typeof vi.fn>;

const invoice: SupplierInvoice = {
  id: 'fac-1',
  supplierId: 'frs-1',
  supplierLabel: 'Quincaillerie',
  siteId: 'site-1',
  siteLabel: 'Villa',
  invoiceDate: '2026-12-01',
  reference: 'F-014',
  amount: 100000,
  currency: 'XOF',
  status: 'DRAFT',
  validatedAt: null,
  purchaseOrderId: 'bon-1',
  purchaseOrderReference: 'BC-001'
};

function renderWithProviders(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>{ui}</AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  get.mockReset();
  post.mockReset();
});

describe('rapprochement facture / bon de commande', () => {
  it('retire le rapprochement avec purchaseOrderId null', async () => {
    get.mockResolvedValue({ data: { success: true, data: [] } });
    post.mockResolvedValue({ data: { success: true, data: null } });
    const onClose = vi.fn();
    renderWithProviders(<SupplierInvoicePurchaseOrderModal tenantId="ag" invoice={invoice} onClose={onClose} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Retirer le rapprochement' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith('/tenants/ag/finance/supplier-invoices/fac-1/purchase-order', {
      purchaseOrderId: null
    });
  });

  it('propose seulement les bons du même chantier et envoie celui choisi', async () => {
    const order = (id: string, siteId: string, reference: string) => ({
      id,
      siteId,
      reference,
      totalAmount: 200000,
      remainingAmount: 200000
    });
    get.mockResolvedValue({
      data: { success: true, data: [order('bon-2', 'site-1', 'BC-002'), order('bon-3', 'autre', 'BC-003')] }
    });
    post.mockResolvedValue({ data: { success: true, data: null } });
    renderWithProviders(
      <SupplierInvoicePurchaseOrderModal
        tenantId="ag"
        invoice={{ ...invoice, purchaseOrderId: null, purchaseOrderReference: null }}
        onClose={() => undefined}
      />
    );

    await waitFor(() => expect(get).toHaveBeenCalled());
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Bon de commande' }));
    fireEvent.click(await screen.findByText(/BC-002/));
    expect(screen.queryByText(/BC-003/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Rapprocher' }));

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/tenants/ag/finance/supplier-invoices/fac-1/purchase-order', {
        purchaseOrderId: 'bon-2'
      })
    );
  });
});

describe("détail d'une retenue de garantie", () => {
  it('lit la retenue et affiche ses champs', async () => {
    get.mockResolvedValue({
      data: {
        success: true,
        data: {
          id: 'ret-1',
          sourceType: 'SUPPLIER_INVOICE',
          sourceLabel: 'Facture F-014',
          thirdPartyLabel: 'Quincaillerie',
          siteLabel: null,
          baseAmount: 100000,
          ratePercent: 5,
          amount: 5000,
          plannedReleaseDate: '2027-06-01',
          status: 'HELD',
          releasedAt: null,
          createdAt: '2026-12-01'
        }
      }
    });
    renderWithProviders(<RetentionDetailDrawer tenantId="ag" retentionId="ret-1" onClose={() => undefined} />);

    expect(await screen.findByText('Facture F-014')).toBeInTheDocument();
    expect(screen.getByText('01/06/2027')).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/tenants/ag/finance/retentions/ret-1');
  });
});
