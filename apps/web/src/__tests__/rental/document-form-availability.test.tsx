import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';

/**
 * Le formulaire « Générer un document » vérifie qu'un modèle utilisable existe
 * (fiche ET fichier) avant le clic, au lieu de le découvrir à la génération.
 */

const get = vi.fn();
vi.mock('../../utils/api-client', () => ({
  FILE_DOWNLOAD_TIMEOUT_MS: 120_000,
  default: { get: (...a: unknown[]) => get(...a), post: vi.fn() }
}));

import { DocumentForm } from '../../components/rental/DocumentForm';

function mockApi(availability: Record<string, unknown>) {
  get.mockImplementation(async (url: string) => {
    if (String(url).includes('/templates/availability')) {
      return { data: { success: true, data: availability } };
    }
    return { data: { success: true, data: [] } };
  });
}

function renderForm() {
  render(
    <MemoryRouter>
      <AntApp>
        <DocumentForm tenantId="a1" leaseId="bail-1" onSubmit={vi.fn()} />
      </AntApp>
    </MemoryRouter>
  );
}

beforeEach(() => vi.clearAllMocks());

describe('DocumentForm : disponibilité du modèle', () => {
  it('available=false : alerte avec lien vers les modèles et bouton désactivé', async () => {
    mockApi({ available: false, source: null, templateName: null, docType: 'LEASE_HABITATION' });
    renderForm();

    const link = await screen.findByRole('link', { name: 'Gérer les modèles de documents' });
    expect(link).toHaveAttribute('href', '/tenant/a1/documents/templates');
    expect(screen.getByText('Aucun modèle utilisable pour ce type de document')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Générer le document' })).toBeDisabled();

    const call = get.mock.calls.find(c => String(c[0]).includes('/availability'));
    expect(call?.[1]).toEqual({ params: { docType: 'LEASE_CONTRACT', sourceKey: 'bail-1' } });
  });

  it('modèle global utilisable : texte d’aide avec son nom, bouton actif', async () => {
    mockApi({ available: true, source: 'GLOBAL', templateName: 'Bail standard', docType: 'LEASE_HABITATION' });
    renderForm();

    expect(
      await screen.findByText('Le modèle par défaut de la plateforme sera utilisé : Bail standard')
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Gérer les modèles de documents' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Générer le document' })).toBeEnabled());
  });

  it('quittance de loyer : propose les échéances payées et envoie celle choisie', async () => {
    get.mockImplementation(async (url: string) => {
      if (String(url).includes('/templates/availability')) {
        return { data: { success: true, data: { available: true, source: 'GLOBAL', templateName: 'Reçu' } } };
      }
      if (String(url).includes('/leases/bail-1/installments')) {
        return {
          data: {
            success: true,
            data: [
              { id: 'ech-12', period_year: 2026, period_month: 12, status: 'PAID', amount_paid: 265000 },
              { id: 'ech-01', period_year: 2027, period_month: 1, status: 'DUE', amount_paid: 0 }
            ],
            pagination: { page: 1, limit: 200, total: 2, totalPages: 1 }
          }
        };
      }
      return { data: { success: true, data: [] } };
    });
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const { fireEvent } = await import('@testing-library/react');
    render(
      <MemoryRouter>
        <AntApp>
          <DocumentForm tenantId="a1" leaseId="bail-1" onSubmit={onSubmit} />
        </AntApp>
      </MemoryRouter>
    );

    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Type de document' }));
    fireEvent.click(await screen.findByTitle('Quittance de loyer'));

    const installment = await screen.findByRole('combobox', { name: 'Échéance couverte (optionnel)' });
    fireEvent.mouseDown(installment);
    fireEvent.click(await screen.findByTitle('12/2026 · Payé'));
    expect(screen.queryByTitle(/01\/2027/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Générer le document' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      type: 'RENT_RECEIPT',
      leaseId: 'bail-1',
      installmentId: 'ech-12'
    });
  });
});
