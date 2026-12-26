import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import { TenantInvoicesSection } from '../../components/subscription/TenantInvoicesSection';

/** Fiche d'une facture d'abonnement côté agence : détail et règlement, en lecture seule. */

const get = vi.hoisted(() => vi.fn());

vi.mock('../../utils/api-client', () => ({ default: { get, post: vi.fn() } }));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions: null, ready: true })
}));

const INVOICE = {
  id: 'inv-1',
  tenantId: 't1',
  invoiceNumber: 'IMT-2026-00001',
  nature: 'PERIOD',
  status: 'PAID',
  issueDate: '2026-02-01T00:00:00.000Z',
  dueDate: '2026-02-08T00:00:00.000Z',
  periodStart: '2026-02-01T00:00:00.000Z',
  periodEnd: '2026-03-01T00:00:00.000Z',
  currency: 'FCFA',
  amountExclTax: 29900,
  taxRate: 18,
  taxAmount: 5382,
  amountTotal: 35282,
  creditedInvoice: null,
  cancelReason: null
};

const BASE = '/tenants/t1/subscription';
let payment: unknown;
let paymentError = false;

beforeEach(() => {
  payment = null;
  paymentError = false;
  get.mockReset();
  get.mockImplementation(async (url: string) => {
    if (url === `${BASE}/invoices`) {
      return { data: { data: [INVOICE], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } } };
    }
    if (url === `${BASE}/invoices/inv-1`) {
      const line = { id: 'l1', label: 'Pack Gestion', quantity: 1, unitPrice: 29900, amount: 29900 };
      const tax = { id: 'l2', kind: 'TAX', label: 'Ligne TVA', quantity: 1, unitPrice: 5382, amount: 5382 };
      return { data: { data: { ...INVOICE, lines: [{ ...line, kind: 'PACK' }, tax] } } };
    }
    if (url === `${BASE}/invoices/inv-1/payment`) {
      if (paymentError) throw new Error('boom');
      return { data: { data: payment } };
    }
    return { data: { data: { available: false, mode: 'LIVE' } } };
  });
});

const T = { timeout: 8000 };

async function open() {
  const user = userEvent.setup();
  render(
    <AntApp>
      <MemoryRouter>
        <TenantInvoicesSection tenantId="t1" />
      </MemoryRouter>
    </AntApp>
  );
  await user.click(await screen.findByRole('button', { name: 'Détail de la facture IMT-2026-00001' }, T));
}

describe('<TenantInvoicesSection> — fiche de facture', () => {
  it('affiche les lignes et le règlement, sans la note interne', async () => {
    payment = {
      id: 'p1',
      method: 'BANK_TRANSFER',
      amount: 35282,
      currency: 'FCFA',
      paidAt: '2026-02-05T00:00:00.000Z',
      reference: 'VIR-42',
      note: 'note interne'
    };
    await open();
    expect(await screen.findByText('Pack Gestion', undefined, T)).toBeInTheDocument();
    expect(await screen.findByText('Virement', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('VIR-42')).toBeInTheDocument();
    expect(screen.queryByText('note interne')).not.toBeInTheDocument();
  });

  it('ne met pas la ligne TVA dans le tableau des montants HT', async () => {
    await open();
    expect(await screen.findByText('Pack Gestion', undefined, T)).toBeInTheDocument();
    expect(screen.queryByText('Ligne TVA')).not.toBeInTheDocument();
  });

  it('dit qu’aucun règlement n’est enregistré', async () => {
    await open();
    expect(await screen.findByText('Aucun règlement enregistré.', undefined, T)).toBeInTheDocument();
  });

  it('garde la facture affichée si le règlement ne se charge pas', async () => {
    paymentError = true;
    await open();
    expect(await screen.findByText('Impossible de charger le règlement', undefined, T)).toBeInTheDocument();
    expect(await screen.findByText('Pack Gestion', undefined, T)).toBeInTheDocument();
  });
});
