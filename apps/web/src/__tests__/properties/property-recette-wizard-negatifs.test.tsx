import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { fireEvent as domFireEvent } from '@testing-library/dom';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { PropertyFormWizard } from '../../components/properties/PropertyFormWizard';

/** Recette BIENS : valeurs négatives refusées par l'assistant de création (F1). */

const getTemplate = vi.fn();
const createProperty = vi.fn();
const updateProperty = vi.fn();

vi.mock('../../services/property-service', () => ({
  __esModule: true,
  getTemplate: (...a: unknown[]) => getTemplate(...a),
  createProperty: (...a: unknown[]) => createProperty(...a),
  updateProperty: (...a: unknown[]) => updateProperty(...a),
  uploadMedia: vi.fn()
}));

vi.mock('../../services/crm-service', () => ({
  __esModule: true,
  listContacts: vi.fn(async () => ({
    success: true,
    contacts: [
      {
        id: 'c1',
        firstName: 'Séraphin',
        lastName: 'Koffi',
        email: 'seraphin@example.com',
        roles: [{ active: true }]
      }
    ]
  }))
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ tenantMembership: { tenantId: 'agence-1' }, user: { email: 'a@b.c' } })
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'xl', isMobile: false, isTablet: false, isDesktop: true })
}));

vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: vi.fn(async () => ({ data: { success: true, data: [] } })), post: vi.fn() }
}));

// Les briques lourdes du parcours ne sont pas le sujet de ces tests. Rendu
// interactif (bouton) pour le parcours de creation complet plus bas, qui a
// besoin de renseigner `formData.location` pour valider l'etape.
vi.mock('../../components/ui/location-selector', () => ({
  LocationSelector: ({ onChange }: { onChange: (location: unknown) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange({
          country: 'CI',
          countryId: 'ci',
          region: 'Abidjan',
          regionId: 'abj',
          commune: 'Cocody',
          communeId: 'cocody'
        })
      }
    >
      choisir-localisation
    </button>
  )
}));
vi.mock('../../components/properties/PropertyMediaUpload', () => ({
  PropertyMediaUpload: () => <div data-testid="envoi-medias" />
}));
vi.mock('../../components/properties/PropertyMediaGallery', () => ({
  PropertyMediaGallery: () => <div data-testid="galerie-medias" />
}));

function monter() {
  return render(
    <AntApp>
      <MemoryRouter>
        <PropertyFormWizard tenantId="agence-1" />
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  getTemplate.mockReset().mockResolvedValue({ sections: [], fieldDefinitions: [] });
  createProperty.mockReset();
  updateProperty.mockReset();
});

async function ouvrirCaracteristiques(user: ReturnType<typeof userEvent.setup>) {
  monter();
  await user.click(screen.getByText('Appartement'));
  await user.type(screen.getByPlaceholderText('Ex: Appartement 3 pièces à Cocody'), 'Bel appartement');
  await user.click(screen.getByText('Suivant'));
  await user.click(screen.getByText('choisir-localisation'));
  await user.click(screen.getByText('Suivant'));
}

describe('Assistant de création : valeurs négatives (F1)', () => {
  it('ne laisse pas passer une surface négative : le champ la refuse', async () => {
    const user = userEvent.setup();
    await ouvrirCaracteristiques(user);

    const surface = screen.getByLabelText('Surface principale (m²)') as HTMLInputElement;
    expect(surface.getAttribute('aria-valuemin')).toBe('0');
    fireEvent.change(surface, { target: { value: '-5' } });
    fireEvent.blur(surface);

    await waitFor(() => expect(Number(surface.value || 0)).toBeGreaterThanOrEqual(0));
    // Pas de valeur négative conservée : « Suivant » reste utilisable ou, si la
    // saisie a été gardée, l'erreur de champ la signale.
    const bouton = screen.getByText('Suivant').closest('button') as HTMLButtonElement;
    expect(bouton.disabled === (screen.queryByRole('alert') !== null)).toBe(true);
  });

  it('refuse un loyer négatif à l’étape des conditions', async () => {
    const user = userEvent.setup();
    await ouvrirCaracteristiques(user);
    await user.click(screen.getByText('Suivant'));
    await user.click(screen.getByText('Location'));

    fireEvent.change(await screen.findByPlaceholderText('Ex: 150 000'), { target: { value: '-300' } });

    expect(await screen.findByText('Cette valeur ne peut pas être négative.')).toBeTruthy();
    expect((screen.getByText('Suivant').closest('button') as HTMLButtonElement).disabled).toBe(true);
  });
});
