import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CostCategoriesDrawer } from '../../components/finance/CostCategoriesDrawer';

/** Postes de dépense : création et rattachement à un compte (contrat réel des routes). */

const get = vi.fn();
const post = vi.fn();
const put = vi.fn();
vi.mock('../../utils/api-client', () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    put: (...a: unknown[]) => put(...a)
  }
}));

let permissions: Set<string> | null = null;
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions, ready: true })
}));

const poste = { id: 'poste-1', label: 'Gros œuvre', position: 1, isActive: true };

function monter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <CostCategoriesDrawer tenantId="t1" onClose={() => {}} />
      </AntApp>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  permissions = null;
  get.mockReset();
  post.mockReset();
  put.mockReset();
  get.mockImplementation(async (url: string) =>
    url.includes('/accounting/accounts')
      ? { data: { data: { items: [{ id: 'cpt-1', accountNumber: '605', accountName: 'Achats', accountClass: 6 }] } } }
      : { data: { data: [poste] } }
  );
  post.mockResolvedValue({ data: { data: poste } });
  put.mockResolvedValue({ data: { data: poste } });
});

describe('Postes de dépense', () => {
  it('crée un poste avec le seul libellé', async () => {
    monter();
    fireEvent.change(await screen.findByLabelText('Libellé du nouveau poste'), { target: { value: ' Peinture ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter le poste' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/tenants/t1/finance/cost-categories', { label: 'Peinture' })
    );
  }, 20000);

  it('affiche le compte actuel du poste', async () => {
    get.mockResolvedValue({
      data: { data: [{ ...poste, chartOfAccountId: 'cpt-1', chartOfAccountLabel: '605 — Achats' }] }
    });
    monter();
    expect(await screen.findByText('605 — Achats', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Compte comptable' })).toBeInTheDocument();
  }, 20000);

  it('rattache un poste à un compte comptable', async () => {
    monter();
    fireEvent.click(await screen.findByRole('button', { name: 'Compte comptable' }, { timeout: 8000 }));
    fireEvent.mouseDown(await screen.findByRole('combobox'));
    fireEvent.click(await screen.findByText('605 — Achats', {}, { timeout: 8000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Rattacher' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/tenants/t1/finance/cost-categories/poste-1/account', {
        chartOfAccountId: 'cpt-1'
      })
    );
  }, 30000);

  it('ne propose « Détacher le compte » que pour un poste qui a un compte', async () => {
    get.mockResolvedValue({
      data: {
        data: [
          poste,
          { ...poste, id: 'poste-2', label: 'Toiture', chartOfAccountId: 'cpt-1', chartOfAccountLabel: '605 — Achats' }
        ]
      }
    });
    monter();
    const boutons = await screen.findAllByRole('button', { name: 'Compte comptable' }, { timeout: 8000 });
    fireEvent.click(boutons[0]);
    expect(await screen.findByRole('button', { name: 'Rattacher' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Détacher le compte' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    fireEvent.click(boutons[1]);
    expect(await screen.findByRole('button', { name: 'Détacher le compte' })).toBeInTheDocument();
  }, 20000);

  it('sans droit de paramétrage : liste seule', async () => {
    permissions = new Set(['FINANCE_ACCOUNTS_READ']);
    monter();
    expect(await screen.findByText('Gros œuvre', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajouter le poste' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Compte comptable' })).not.toBeInTheDocument();
  }, 20000);
});
