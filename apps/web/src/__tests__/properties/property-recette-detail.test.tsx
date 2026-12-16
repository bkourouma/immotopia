import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { PropertyDetail } from '../../pages/properties/PropertyDetail';
import { switchPropertyTab } from '../../pages/properties/property-detail-tabs';

const getProperty = vi.fn();
const getTemplate = vi.fn();
vi.mock('../../services/property-service', () => ({
  __esModule: true,
  getProperty: (...a: unknown[]) => getProperty(...a),
  getTemplate: (...a: unknown[]) => getTemplate(...a)
}));
vi.mock('../../hooks/useMenuAccess', () => ({ __esModule: true, useOwnAssetsOnly: () => false }));
vi.mock('../../hooks/useAgencyFeatures', () => ({
  __esModule: true,
  useAgencyFeatures: () => ({ ready: true, access: null, has: () => true })
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ tenantMembership: { tenantId: 'agence-1' } })
}));
vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: vi.fn(async () => ({ data: { success: true, data: [] } })) }
}));

vi.mock('../../components/properties/PropertyDocumentsTab', () => ({
  PropertyDocumentsTab: () => <div data-testid="onglet-documents" />
}));
vi.mock('../../components/properties/PropertyMaintenanceTab', () => ({
  PropertyMaintenanceTab: () => <div data-testid="onglet-maintenance" />
}));
vi.mock('../../components/properties/PropertyMandatesTab', () => ({ PropertyMandatesTab: () => null }));
vi.mock('../../components/properties/PropertyVisitScheduler', () => ({
  PropertyVisitScheduler: () => {
    const [saisie, setSaisie] = React.useState('');
    return <input aria-label="saisie-visite" value={saisie} onChange={e => setSaisie(e.target.value)} />;
  }
}));
vi.mock('../../components/properties/PropertyApartments', () => ({ PropertyApartments: () => null }));
vi.mock('../../components/properties/PropertyOwnershipCard', () => ({ PropertyOwnershipCard: () => null }));
vi.mock('../../components/properties/PropertySaleCard', () => ({ PropertySaleCard: () => null }));
vi.mock('../../components/newsletter/PropertyNewsletterCampaignModal', () => ({
  PropertyNewsletterCampaignModal: () => null
}));
vi.mock('../../components/patrimoine/PropertyPatrimoineTab', () => ({ PropertyPatrimoineTab: () => null }));
vi.mock('../../components/patrimoine/entities/PropertyHoldingTaxSection', () => ({
  PropertyHoldingTaxSection: () => null
}));

const BIEN = {
  id: 'bien-1',
  internalReference: 'REF-1',
  propertyType: 'APPARTEMENT',
  ownershipType: 'CLIENT',
  title: 'Appartement Riviera',
  description: 'Bel appartement',
  address: 'Cocody',
  status: 'AVAILABLE',
  availability: 'AVAILABLE',
  transactionModes: ['RENTAL'],
  currency: 'CFA',
  price: 350000,
  isPublished: false,
  typeSpecificData: {
    commune: 'Cocody',
    region: 'Abidjan',
    country: "Côte d'Ivoire",
    communeId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
    floor: 3,
    elevator: true,
    balcony: false,
    parking: '',
    orientation: 'SOUTH'
  }
};

function monter() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/properties/bien-1']}>
        <Routes>
          <Route path="/tenant/:tenantId/properties/:id" element={<PropertyDetail />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  getProperty.mockReset().mockResolvedValue(BIEN);
  getTemplate.mockReset().mockResolvedValue({
    fieldDefinitions: [
      { key: 'floor', label: 'Étage', type: 'number' },
      { key: 'elevator', label: 'Ascenseur', type: 'boolean' },
      { key: 'balcony', label: 'Balcon', type: 'boolean' },
      { key: 'parking', label: 'Parking', type: 'text' },
      { key: 'orientation', label: 'Orientation', type: 'select' }
    ],
    sections: []
  });
});

describe('Fiche d’un bien : recette BIENS', () => {
  it('liste les caractéristiques spécifiques saisies, sans identifiant brut (F2)', async () => {
    monter();
    await screen.findByText('Appartement Riviera');
    expect(await screen.findByText('Étage')).toBeTruthy();
    expect(screen.getByText('Ascenseur')).toBeTruthy();
    expect(screen.getByText('Balcon')).toBeTruthy();
    expect(screen.getByText('Oui')).toBeTruthy();
    expect(screen.getByText('Non')).toBeTruthy();
    expect(screen.getByText('Sud')).toBeTruthy();
    // Valeur vide ignorée, identifiant jamais affiché.
    expect(screen.queryByText('Parking')).toBeNull();
    expect(screen.queryByText(/3f2504e0/)).toBeNull();
  });

  it('affiche la commune, la région et le pays dans « Localisation » (F3)', async () => {
    monter();
    await screen.findByText('Appartement Riviera');
    expect(await screen.findByText('Commune')).toBeTruthy();
    expect(screen.getByText('Région')).toBeTruthy();
    expect(screen.getByText('Pays')).toBeTruthy();
    expect(screen.getAllByText('Cocody').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Abidjan')).toBeTruthy();
  });

  it('écrit la devise « FCFA » comme la liste, pas « CFA » (F4)', async () => {
    monter();
    await screen.findByText('Appartement Riviera');
    expect(screen.getAllByText(/350\s000\sFCFA/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\sCFA$/)).toBeNull();
  });
});
