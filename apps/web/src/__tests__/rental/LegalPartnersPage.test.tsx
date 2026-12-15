import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App as AntApp } from 'antd';
import LegalPartnersPage from '../../pages/rental/LegalPartnersPage';
import * as legal from '../../services/legal-cases-service';
import type { LegalPartner } from '../../services/legal-cases-service';

/** Carnet des intervenants juridiques (spec 053, lot 3). */

let permissions: Set<string> | null = null;

vi.mock('../../services/legal-cases-service', () => ({
  listLegalPartners: vi.fn(),
  createLegalPartner: vi.fn(),
  updateLegalPartner: vi.fn()
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));

const OPTS = { timeout: 8000 };

const partner: LegalPartner = {
  id: 'p1',
  kind: 'BAILIFF',
  name: 'Étude Kouassi',
  contactName: 'Me Kouassi',
  jurisdiction: 'Abidjan',
  phone: '0102030405',
  email: 'etude@example.ci',
  address: null,
  notes: null,
  isActive: true,
  openCasesCount: 3
};

const page = (data: LegalPartner[]) => ({
  data,
  pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 }
});

function monter() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/rental/legal-partners']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/legal-partners" element={<LegalPartnersPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  permissions = null;
  vi.mocked(legal.listLegalPartners).mockResolvedValue(page([partner]));
  vi.mocked(legal.updateLegalPartner).mockResolvedValue({ ...partner, isActive: false });
  vi.mocked(legal.createLegalPartner).mockResolvedValue(partner);
});

describe('LegalPartnersPage', () => {
  it('liste les intervenants, actifs par défaut', async () => {
    monter();
    expect(await screen.findByText('Étude Kouassi', {}, OPTS)).toBeInTheDocument();
    expect(screen.getByText('Commissaire de justice (huissier)', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('Abidjan')).toBeInTheDocument();
    expect(legal.listLegalPartners).toHaveBeenCalledWith(
      'agence-1',
      expect.objectContaining({ active: true, page: 1 })
    );
  });

  it('crée un intervenant', async () => {
    const user = userEvent.setup();
    monter();
    await screen.findByText('Étude Kouassi', {}, OPTS);
    await user.click(screen.getByRole('button', { name: /Ajouter un intervenant/ }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Nom de l'étude/), 'Cabinet Diallo');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(legal.createLegalPartner).toHaveBeenCalled(), OPTS);
    expect(vi.mocked(legal.createLegalPartner).mock.calls[0][1]).toMatchObject({
      kind: 'BAILIFF',
      name: 'Cabinet Diallo'
    });
  });

  it('limite le téléphone à 40 caractères, comme l’API', async () => {
    const user = userEvent.setup();
    monter();
    await screen.findByText('Étude Kouassi', {}, OPTS);
    await user.click(screen.getByRole('button', { name: /Ajouter un intervenant/ }));
    const dialog = await screen.findByRole('dialog');
    const phone = within(dialog).getByLabelText('Téléphone') as HTMLInputElement;
    expect(phone).toHaveAttribute('maxlength', '40');
    await user.type(phone, '0'.repeat(45));
    expect(phone.value).toHaveLength(40);
  });

  it('désactive sans supprimer, en renvoyant type et nom', async () => {
    const user = userEvent.setup();
    monter();
    await screen.findByText('Étude Kouassi', {}, OPTS);
    await user.click(screen.getByRole('button', { name: 'Désactiver' }));
    await user.click(await screen.findByRole('button', { name: 'Oui, désactiver' }));
    await waitFor(() => expect(legal.updateLegalPartner).toHaveBeenCalled(), OPTS);
    expect(legal.updateLegalPartner).toHaveBeenCalledWith(
      'agence-1',
      'p1',
      expect.objectContaining({ kind: 'BAILIFF', name: 'Étude Kouassi', isActive: false })
    );
  });

  it('sans droit d’écriture, aucun bouton d’écriture', async () => {
    permissions = new Set(['RENTAL_LITIGATION_VIEW']);
    monter();
    await screen.findByText('Étude Kouassi', {}, OPTS);
    expect(screen.queryByRole('button', { name: /Ajouter un intervenant/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Modifier' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Désactiver' })).toBeNull();
  });
});
