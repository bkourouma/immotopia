import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import LeaseEndings from '../../pages/OwnerPortal/LeaseEndings';
import type { OwnerLeaseEnding } from '../../services/portal-lease-ending-service';

const listOwnerLeaseEndings = vi.hoisted(() => vi.fn());
const sendOwnerInstruction = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../services/portal-lease-ending-service', () => ({
  listOwnerLeaseEndings: (...a: unknown[]) => listOwnerLeaseEndings(...a),
  sendOwnerInstruction: (...a: unknown[]) => sendOwnerInstruction(...a),
  downloadOwnerLeaseEndingDocument: vi.fn(),
  listOwnerLegalCases: vi.fn(),
  getOwnerLegalCase: vi.fn(),
  grantOwnerConsent: vi.fn()
}));

const base: OwnerLeaseEnding = {
  leaseId: 'l1',
  leaseNumber: 'BAIL-001',
  propertyTitle: 'Villa Angré',
  renterName: 'Awa Koné',
  endDate: '2027-03-31',
  daysRemaining: 106,
  renewalMode: 'TACIT',
  situation: 'UPCOMING',
  noticeDeadline: '2026-12-31',
  instruction: null,
  canInstruct: true
};

const overdue: OwnerLeaseEnding = {
  ...base,
  leaseId: 'l2',
  leaseNumber: 'BAIL-002',
  propertyTitle: 'Studio Cocody',
  renterName: 'Jean Yao',
  daysRemaining: -12,
  situation: 'OVERDUE',
  renewalMode: 'NON_RENEWABLE',
  canInstruct: false,
  instruction: { value: 'REPOSSESS', at: '2026-11-02T10:00:00.000Z', note: 'Pour ma famille' }
};

function renderPage() {
  return render(
    <AntApp>
      <MemoryRouter>
        <LeaseEndings />
      </MemoryRouter>
    </AntApp>
  );
}

const T = { timeout: 8000 };

beforeEach(() => {
  listOwnerLeaseEndings.mockReset();
  sendOwnerInstruction.mockReset();
  listOwnerLeaseEndings.mockResolvedValue([base, overdue]);
});

describe('Portail propriétaire : fins de bail', () => {
  it('affiche les baux avec situation, reconduction et jours restants', async () => {
    renderPage();
    expect(await screen.findByText(/Villa Angré · BAIL-001/, undefined, T)).toBeInTheDocument();
    expect(screen.getByText('Awa Koné')).toBeInTheDocument();
    expect(screen.getByText('Échéance à venir')).toBeInTheDocument();
    expect(screen.getByText('Reconduction tacite')).toBeInTheDocument();
    expect(screen.getByText(/dans 106 jours/)).toBeInTheDocument();
    expect(screen.getByText('Non reconductible')).toBeInTheDocument();
  });

  it('indique « échu depuis N jours » et l’instruction déjà donnée', async () => {
    renderPage();
    expect(await screen.findByText(/échu depuis 12 jours/, undefined, T)).toBeInTheDocument();
    expect(screen.getByText('Échu, à régulariser')).toBeInTheDocument();
    expect(screen.getByText('Reprendre le bien à l’échéance')).toBeInTheDocument();
    expect(screen.getByText('Pour ma famille')).toBeInTheDocument();
  });

  it('n’affiche le bouton d’instruction que si canInstruct', async () => {
    renderPage();
    await screen.findByText(/BAIL-002/, undefined, T);
    expect(screen.getAllByRole('button', { name: 'Donner mes instructions' })).toHaveLength(1);
    const second = screen.getByTestId('lease-ending-l2');
    expect(within(second).queryByRole('button', { name: 'Donner mes instructions' })).toBeNull();
  });

  it('affiche l’état vide', async () => {
    listOwnerLeaseEndings.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('Aucune fin de bail à suivre pour le moment.', undefined, T)).toBeInTheDocument();
  });

  it('affiche l’erreur puis recharge avec « Réessayer »', async () => {
    listOwnerLeaseEndings.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    const retry = await screen.findByRole('button', { name: 'Réessayer' }, T);
    await userEvent.click(retry);
    expect(await screen.findByText(/BAIL-001/, undefined, T)).toBeInTheDocument();
    expect(listOwnerLeaseEndings).toHaveBeenCalledTimes(2);
  });

  it('envoie l’instruction et met la ligne à jour', async () => {
    sendOwnerInstruction.mockResolvedValue({
      ...base,
      canInstruct: false,
      instruction: { value: 'RENEW', at: '2026-12-15T09:00:00.000Z', note: 'Avec plaisir' }
    });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Donner mes instructions' }, T));
    const send = await screen.findByRole('button', { name: 'Envoyer mes instructions' }, T);
    expect(send).toBeDisabled();
    await userEvent.click(screen.getByLabelText('Renouveler le bail'));
    await userEvent.type(screen.getByLabelText('Note (facultative)'), 'Avec plaisir');
    await userEvent.click(send);

    await waitFor(() =>
      expect(sendOwnerInstruction).toHaveBeenCalledWith('l1', { value: 'RENEW', note: 'Avec plaisir' })
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Donner mes instructions' })).toBeNull(), T);
    const row = screen.getByTestId('lease-ending-l1');
    expect(within(row).getByText('Renouveler le bail')).toBeInTheDocument();
    expect(within(row).getByText('Avec plaisir')).toBeInTheDocument();
  });

  it('affiche clairement l’erreur 409 et garde la fenêtre ouverte', async () => {
    sendOwnerInstruction.mockRejectedValue({ response: { status: 409, data: { message: 'Déjà donnée.' } } });
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Donner mes instructions' }, T));
    await userEvent.click(await screen.findByLabelText('Laisser l’agence décider', undefined, T));
    await userEvent.click(screen.getByRole('button', { name: 'Envoyer mes instructions' }));
    expect(
      await screen.findByText(/Une instruction a déjà été donnée pour ce terme/, undefined, T)
    ).toBeInTheDocument();
    expect(sendOwnerInstruction).toHaveBeenCalledWith('l1', { value: 'AGENCY_DECIDES', note: null });
    expect(await screen.findByRole('button', { name: /Envoyer mes instructions/ }, T)).toBeInTheDocument();
  });
});
