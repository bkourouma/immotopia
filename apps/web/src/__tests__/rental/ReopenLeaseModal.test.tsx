import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { ReopenLeaseModal } from '../../components/rental/lease-endings/ReopenLeaseModal';
import * as archiveService from '../../services/lease-archive-service';

/** Spec 053, lot 6 : réouverture d'un bail clos. */

vi.mock('../../services/lease-archive-service', () => ({
  reopenLease: vi.fn()
}));

const OPTS = { timeout: 8000 };

function wrap(onDone = vi.fn(), onClose = vi.fn()) {
  render(
    <AntApp>
      <ReopenLeaseModal open tenantId="t1" leaseId="lease-1" onClose={onClose} onDone={onDone} />
    </AntApp>
  );
  return { onDone, onClose };
}

describe('ReopenLeaseModal', () => {
  beforeEach(() => vi.clearAllMocks());

  it("affiche l'avertissement d'audit", async () => {
    wrap();
    expect(await screen.findByText("La réouverture est tracée au journal d'audit.", {}, OPTS)).toBeInTheDocument();
  });

  it('refuse un motif trop court sans appeler le service', async () => {
    const user = userEvent.setup();
    const { onDone } = wrap();
    await user.type(await screen.findByLabelText('Motif de la réouverture'), 'court');
    await user.click(screen.getByRole('button', { name: 'Rouvrir le bail' }));
    expect(await screen.findByText('Le motif doit contenir au moins 10 caractères.', {}, OPTS)).toBeInTheDocument();
    expect(archiveService.reopenLease).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('envoie un motif valide puis appelle onDone', async () => {
    vi.mocked(archiveService.reopenLease).mockResolvedValue({});
    const user = userEvent.setup();
    const { onDone } = wrap();
    await user.type(await screen.findByLabelText('Motif de la réouverture'), '  Régularisation d’un paiement tardif  ');
    await user.click(screen.getByRole('button', { name: 'Rouvrir le bail' }));
    await waitFor(
      () =>
        expect(archiveService.reopenLease).toHaveBeenCalledWith('t1', 'lease-1', {
          reason: 'Régularisation d’un paiement tardif'
        }),
      OPTS
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1), OPTS);
  });

  it("affiche l'erreur du serveur et ne ferme pas", async () => {
    vi.mocked(archiveService.reopenLease).mockRejectedValue({
      response: { status: 500, data: { message: 'Réouverture impossible' } }
    });
    const user = userEvent.setup();
    const { onDone } = wrap();
    await user.type(await screen.findByLabelText('Motif de la réouverture'), 'Motif suffisamment long');
    await user.click(screen.getByRole('button', { name: 'Rouvrir le bail' }));
    expect(await screen.findByText('Réouverture impossible', {}, OPTS)).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
  });
});
