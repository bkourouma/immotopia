import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { TenantSettings } from '../../pages/tenant/TenantSettings';

/** Paramètres d'agence : sans TENANT_SETTINGS_EDIT la page est en lecture seule (U-03). */

const getMyMenuAccess = vi.fn();
const getTenant = vi.fn();
const getAgencyDocumentIdentity = vi.fn();

vi.mock('../../services/role-menu-service', () => ({
  getMyMenuAccess: (...a: unknown[]) => getMyMenuAccess(...a)
}));
vi.mock('../../services/tenant-service', () => ({
  getTenant: (...a: unknown[]) => getTenant(...a)
}));
vi.mock('../../services/tenant-branding-service', () => ({
  updateTenantBrandingSelf: vi.fn(),
  uploadTenantLogo: vi.fn()
}));
vi.mock('../../services/document-branding-service', () => ({
  fetchAgencyImageBlob: vi.fn(),
  getAgencyDocumentIdentity: (...a: unknown[]) => getAgencyDocumentIdentity(...a),
  removeAgencyImage: vi.fn(),
  uploadAgencyImage: vi.fn(),
  validateBrandingImageFile: vi.fn()
}));
vi.mock('../../components/settings/OwnerPortalSettingsCard', () => ({
  OwnerPortalSettingsCard: () => <div>carte-portail</div>
}));
vi.mock('../../help', () => ({
  HelpSectionTitle: ({ title }: { title: string }) => <span>{title}</span>
}));

function mount() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/settings']}>
        <Routes>
          <Route path="/tenant/:tenantId/settings" element={<TenantSettings />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

const T = { timeout: 8000 };

beforeEach(() => {
  vi.clearAllMocks();
  getTenant.mockResolvedValue({
    success: true,
    data: { id: 'agence-1', name: 'Agence Test', logoUrl: null }
  });
  getAgencyDocumentIdentity.mockResolvedValue({ hasSignature: false, hasStamp: false });
});

describe("Paramètres de l'agence — droit d'écriture", () => {
  it('sans TENANT_SETTINGS_EDIT : bouton Enregistrer désactivé, champs verrouillés, pas d’appel document-identity', async () => {
    getMyMenuAccess.mockResolvedValue({
      disabledMenuKeys: [],
      enabledMenuKeys: [],
      permissionKeys: ['TENANT_SETTINGS_VIEW']
    });
    mount();
    expect(await screen.findByText(/Lecture seule/, undefined, T)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Enregistrer/ }, T)).toBeDisabled();
    expect(await screen.findByDisplayValue('Agence Test', undefined, T)).toBeDisabled();
    expect(screen.queryByText('carte-portail')).not.toBeInTheDocument();
    expect(getAgencyDocumentIdentity).not.toHaveBeenCalled();
  });

  it('avec TENANT_SETTINGS_EDIT : bouton Enregistrer actif', async () => {
    getMyMenuAccess.mockResolvedValue({
      disabledMenuKeys: [],
      enabledMenuKeys: [],
      permissionKeys: ['TENANT_SETTINGS_VIEW', 'TENANT_SETTINGS_EDIT']
    });
    mount();
    expect(await screen.findByRole('button', { name: /Enregistrer/ }, T)).toBeEnabled();
    expect(screen.queryByText(/Lecture seule/)).not.toBeInTheDocument();
  });
});
