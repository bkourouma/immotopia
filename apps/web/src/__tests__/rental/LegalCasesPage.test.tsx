import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import LegalCasesPage from '../../pages/rental/LegalCasesPage';

/** Contentieux et expulsions (spec 053, lot 3) : liste, totaux, filtres, états. */

const listLegalCases = vi.fn();

vi.mock('../../services/legal-cases-service', () => ({
  listLegalCases: (...a: unknown[]) => listLegalCases(...a)
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const Probe: React.FC = () => <div data-testid="probe">{useLocation().pathname}</div>;

function dossier(over: Record<string, unknown> = {}) {
  return {
    id: 'dossier-1',
    reference: 'CTX-2026-0001',
    lease: {
      id: 'bail-1',
      leaseNumber: 'BAIL-001',
      status: 'ACTIVE',
      property: { id: 'p1', title: 'Villa des Lagunes', internalReference: null, address: null },
      renter: { clientId: 'c1', name: 'Awa Traoré' }
    },
    reason: 'UNPAID_RENT',
    track: 'HABITATION',
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepCode: 'FORMAL_NOTICE',
    currentStepLabel: 'Mise en demeure de payer',
    nextDeadline: '2026-12-30',
    outcome: null,
    claimAtOpening: '300000.00',
    currentClaim: '450000.00',
    costsTotal: '0.00',
    currency: 'FCFA',
    ownerConsentStatus: 'PENDING',
    bailiff: null,
    lawyer: null,
    openedAt: '2026-12-01T10:00:00.000Z',
    closedAt: null,
    ...over
  };
}

function reponse(data: unknown[]) {
  return {
    data,
    pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 },
    totals: { openCases: data.length, claimInLitigation: '450000.00' }
  };
}

function monter() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/rental/legal-cases']}>
        <Probe />
        <Routes>
          <Route path="/tenant/:tenantId/rental/legal-cases" element={<LegalCasesPage />} />
          <Route path="/tenant/:tenantId/rental/legal-cases/:caseId" element={<div>fiche</div>} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  listLegalCases.mockReset();
});

describe('Contentieux et expulsions — liste', () => {
  it('affiche le titre, le sous-titre « déguerpissement », les dossiers et les totaux', async () => {
    listLegalCases.mockResolvedValue(reponse([dossier()]));
    monter();
    expect(await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Contentieux et expulsions' })).toBeTruthy();
    expect(screen.getByText(/déguerpissement/)).toBeTruthy();
    expect(screen.getByText('Dossiers ouverts')).toBeTruthy();
    expect(screen.getByText('Créance en contentieux')).toBeTruthy();
    expect(screen.getByText('Villa des Lagunes · Awa Traoré')).toBeTruthy();
    expect(screen.getByText('Mise en demeure de payer')).toBeTruthy();
  });

  it('demande les dossiers ouverts par défaut', async () => {
    listLegalCases.mockResolvedValue(reponse([dossier()]));
    monter();
    await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 });
    const [tenantId, params] = listLegalCases.mock.calls[0];
    expect(tenantId).toBe('agence-1');
    expect(params.status).toEqual(['OPEN']);
    expect(params.sort).toBe('nextDeadline');
  });

  it('ouvre la fiche du dossier au clic sur la référence', async () => {
    listLegalCases.mockResolvedValue(reponse([dossier()]));
    monter();
    await userEvent.click(await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 }));
    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe('/tenant/agence-1/rental/legal-cases/dossier-1')
    );
  });

  it('état vide : dit où ouvrir un dossier, sans bouton de création', async () => {
    listLegalCases.mockResolvedValue(reponse([]));
    monter();
    expect(
      await screen.findByText(/depuis la fiche d’un bail ou depuis une échéance impayée/, {}, { timeout: 15000 })
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Ouvrir un dossier/ })).toBeNull();
  });

  it('erreur : message et bouton Réessayer', async () => {
    listLegalCases.mockRejectedValueOnce(new Error('Panne serveur'));
    listLegalCases.mockResolvedValue(reponse([dossier()]));
    monter();
    expect(await screen.findByText('Panne serveur', {}, { timeout: 15000 })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 })).toBeTruthy();
  });
});
