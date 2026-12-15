import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { CloseLeaseModal } from '../../components/rental/lease-endings/CloseLeaseModal';
import * as archiveService from '../../services/lease-archive-service';
import type { ClosureCheck } from '../../services/lease-archive-service';

/** Spec 053, lot 6 : clôture d'un bail terminé. */

vi.mock('../../services/lease-archive-service', () => ({
  getLeaseClosureCheck: vi.fn(),
  closeLease: vi.fn()
}));

const OPTS = { timeout: 8000 };

function check(over: Partial<ClosureCheck> = {}): ClosureCheck {
  return { closable: true, blockers: [], balance: '0.00', irrecoverable: false, ...over };
}

function wrap(onDone = vi.fn()) {
  render(
    <AntApp>
      <CloseLeaseModal open tenantId="t1" leaseId="lease-1" currency="XOF" onClose={vi.fn()} onDone={onDone} />
    </AntApp>
  );
  return { onDone };
}

describe('CloseLeaseModal', () => {
  beforeEach(() => vi.clearAllMocks());

  it("vérifie la clôture à l'ouverture et affiche les blocages, bouton désactivé", async () => {
    vi.mocked(archiveService.getLeaseClosureCheck).mockResolvedValue(
      check({
        closable: false,
        blockers: [
          { code: 'EXIT_NOT_COMPLETED', message: 'Le dossier de sortie n’est pas terminé.' },
          { code: 'BALANCE_NOT_ZERO', message: 'Le solde du bail n’est pas nul.' }
        ],
        balance: '25000.00'
      })
    );
    wrap();
    expect(await screen.findByText('Le dossier de sortie n’est pas terminé.', {}, OPTS)).toBeInTheDocument();
    expect(screen.getByText('Le solde du bail n’est pas nul.')).toBeInTheDocument();
    expect(archiveService.getLeaseClosureCheck).toHaveBeenCalledWith('t1', 'lease-1');
    expect(screen.getByRole('button', { name: 'Clore le bail' })).toBeDisabled();
  });

  it('mentionne une créance irrécouvrable', async () => {
    vi.mocked(archiveService.getLeaseClosureCheck).mockResolvedValue(
      check({ balance: '25000.00', irrecoverable: true })
    );
    wrap();
    expect(await screen.findByText('Créance déclarée irrécouvrable', {}, OPTS)).toBeInTheDocument();
  });

  it('affiche une erreur de vérification avec Réessayer', async () => {
    vi.mocked(archiveService.getLeaseClosureCheck)
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(check());
    const user = userEvent.setup();
    wrap();
    expect(await screen.findByText('Impossible de vérifier si le bail peut être clos.', {}, OPTS)).toBeInTheDocument();
    await user.click(screen.getByText('Réessayer'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Clore le bail' })).toBeEnabled(), OPTS);
  });

  it('clôt avec la note et archive par défaut', async () => {
    vi.mocked(archiveService.getLeaseClosureCheck).mockResolvedValue(check());
    vi.mocked(archiveService.closeLease).mockResolvedValue({});
    const user = userEvent.setup();
    const { onDone } = wrap();
    const button = await screen.findByRole('button', { name: 'Clore le bail' }, OPTS);
    await waitFor(() => expect(button).toBeEnabled(), OPTS);
    expect(screen.getByRole('checkbox', { name: 'Archiver aussi le bail' })).toBeChecked();
    await user.type(screen.getByLabelText('Note (facultative)'), 'Tout est réglé');
    await user.click(button);
    await waitFor(
      () =>
        expect(archiveService.closeLease).toHaveBeenCalledWith('t1', 'lease-1', {
          note: 'Tout est réglé',
          archive: true
        }),
      OPTS
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1), OPTS);
  });

  it('envoie archive faux quand la case est décochée et note nulle si vide', async () => {
    vi.mocked(archiveService.getLeaseClosureCheck).mockResolvedValue(check());
    vi.mocked(archiveService.closeLease).mockResolvedValue({});
    const user = userEvent.setup();
    wrap();
    const button = await screen.findByRole('button', { name: 'Clore le bail' }, OPTS);
    await waitFor(() => expect(button).toBeEnabled(), OPTS);
    await user.click(screen.getByRole('checkbox', { name: 'Archiver aussi le bail' }));
    await user.click(button);
    await waitFor(
      () => expect(archiveService.closeLease).toHaveBeenCalledWith('t1', 'lease-1', { note: null, archive: false }),
      OPTS
    );
  });

  it('affiche les blocages après un 409 LEASE_NOT_CLOSABLE', async () => {
    vi.mocked(archiveService.getLeaseClosureCheck)
      .mockResolvedValueOnce(check())
      .mockResolvedValueOnce(
        check({
          closable: false,
          blockers: [{ code: 'LEGAL_CASE_OPEN', message: 'Un dossier contentieux est encore ouvert.' }]
        })
      );
    vi.mocked(archiveService.closeLease).mockRejectedValue({
      response: {
        status: 409,
        data: {
          code: 'LEASE_NOT_CLOSABLE',
          errors: [{ field: 'lease', message: 'Un dossier contentieux est encore ouvert.' }]
        }
      }
    });
    const user = userEvent.setup();
    const { onDone } = wrap();
    const button = await screen.findByRole('button', { name: 'Clore le bail' }, OPTS);
    await waitFor(() => expect(button).toBeEnabled(), OPTS);
    await user.click(button);
    expect(await screen.findByText('Un dossier contentieux est encore ouvert.', {}, OPTS)).toBeInTheDocument();
    expect(archiveService.getLeaseClosureCheck).toHaveBeenCalledTimes(2);
    expect(onDone).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: /Clore le bail/ })).toBeDisabled(), OPTS);
  });
});
