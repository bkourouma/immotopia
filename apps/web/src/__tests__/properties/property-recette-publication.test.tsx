import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { PropertyPublicationControls } from '../../components/properties/PropertyPublicationControls';

const publishProperty = vi.fn();
vi.mock('../../services/property-service', () => ({
  __esModule: true,
  publishProperty: (...a: unknown[]) => publishProperty(...a),
  unpublishProperty: vi.fn()
}));

const BIEN = { id: 'bien-1', title: 'Villa', isPublished: false };

beforeEach(() => {
  publishProperty.mockReset();
});

describe('Publication refusée (F5)', () => {
  it('affiche l’encart des conditions manquantes sans toast d’erreur redondant', async () => {
    publishProperty.mockImplementation(async () => {
      throw {
        response: {
          status: 400,
          data: {
            success: false,
            message: 'Les données fournies sont invalides.',
            code: 'VALIDATION_ERROR',
            errors: [{ field: 'publication', message: 'Le prix est requis' }]
          }
        }
      };
    });
    const user = userEvent.setup();
    render(
      <AntApp>
        <PropertyPublicationControls property={BIEN as never} tenantId="agence-1" />
      </AntApp>
    );

    await user.click(screen.getByRole('button', { name: /Publier sur le portail public/ }));

    expect(await screen.findByText('Conditions de publication non remplies')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('Le prix est requis')).toBeTruthy());
    expect(screen.queryByText('Erreur lors de la publication')).toBeNull();
  });
});
