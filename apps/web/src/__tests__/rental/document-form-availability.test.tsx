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
});
