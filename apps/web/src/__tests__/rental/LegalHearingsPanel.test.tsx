import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LegalHearingsPanel } from '../../components/rental/lease-endings/LegalHearingsPanel';
import * as legal from '../../services/legal-cases-service';
import type { LegalCaseDetail, LegalCaseHearing } from '../../services/legal-cases-service';

/** Audiences d'un dossier de contentieux (spec 053, lot 3). */

vi.mock('../../services/legal-cases-service', () => ({
  createHearing: vi.fn(),
  updateHearing: vi.fn()
}));

const OPTS = { timeout: 8000 };

const PENDING: LegalCaseHearing = {
  id: 'aud-1',
  scheduledAt: '2027-01-20T09:00:00.000Z',
  court: 'Tribunal de Dakar',
  chamber: 'Chambre civile',
  purpose: 'Référé',
  result: 'PENDING',
  resultNote: null,
  postponedFromId: null
};

const ORIGIN: LegalCaseHearing = {
  id: 'aud-0',
  scheduledAt: '2026-12-10T09:00:00.000Z',
  court: 'Tribunal de Dakar',
  chamber: 'Chambre civile',
  purpose: 'Référé',
  result: 'POSTPONED',
  resultNote: null,
  postponedFromId: null
};

const RENVOYEE: LegalCaseHearing = {
  id: 'aud-2',
  scheduledAt: '2027-02-03T09:00:00.000Z',
  court: 'Tribunal de Dakar',
  chamber: 'Chambre civile',
  purpose: 'Référé',
  result: 'PENDING',
  resultNote: null,
  postponedFromId: 'aud-0'
};

function dossier(over: Partial<LegalCaseDetail> = {}): LegalCaseDetail {
  return {
    id: 'dossier-1',
    status: 'OPEN',
    currency: 'FCFA',
    hearings: [],
    ...over
  } as unknown as LegalCaseDetail;
}

function monter(legalCase: LegalCaseDetail, readOnly = false) {
  const onChanged = vi.fn();
  render(
    <AntApp>
      <LegalHearingsPanel tenantId="agence-1" legalCase={legalCase} readOnly={readOnly} onChanged={onChanged} />
    </AntApp>
  );
  return { onChanged };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('LegalHearingsPanel', () => {
  it('liste les audiences triées par date et affiche le renvoi', () => {
    monter(dossier({ hearings: [RENVOYEE, PENDING, ORIGIN] }));

    const rows = screen.getAllByRole('row');
    // Ligne 0 : en-tête. Puis, par date croissante : l'origine, la prochaine, la renvoyée.
    expect(rows[1]).toHaveTextContent('10/12/2026');
    expect(rows[2]).toHaveTextContent('20/01/2027');
    expect(rows[3]).toHaveTextContent('03/02/2027');
    expect(screen.getByText(/Renvoi de l'audience du 10\/12\/2026/)).toBeInTheDocument();
    expect(screen.getAllByText('À venir').length).toBeGreaterThan(0);
  });

  it('ajoute une audience et envoie un instant ISO', async () => {
    const next = dossier({ hearings: [PENDING] });
    vi.mocked(legal.createHearing).mockResolvedValue(next);
    const { onChanged } = monter(dossier());

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une audience' }));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Heure'), { target: { value: '14:30' } });
    fireEvent.change(screen.getByLabelText('Tribunal'), { target: { value: 'Tribunal de Dakar' } });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ajouter' }));

    const attendu = new Date('2027-03-01T14:30').toISOString();
    await waitFor(() =>
      expect(legal.createHearing).toHaveBeenCalledWith('agence-1', 'dossier-1', {
        scheduledAt: attendu,
        court: 'Tribunal de Dakar',
        chamber: null,
        purpose: null
      })
    );
    expect(onChanged).toHaveBeenCalledWith(next);
  });

  it("affiche le message de l'API quand l'ajout échoue", async () => {
    vi.mocked(legal.createHearing).mockRejectedValue({
      response: { status: 400, data: { message: 'Une audience existe déjà à cette date.' } }
    });
    const { onChanged } = monter(dossier());

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter une audience' }));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-03-01' } });
    fireEvent.change(screen.getByLabelText('Heure'), { target: { value: '14:30' } });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ajouter' }));

    expect(await screen.findByText('Une audience existe déjà à cette date.', {}, OPTS)).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('renvoi : envoie postponeTo pour une audience à venir', async () => {
    const next = dossier({ hearings: [ORIGIN, PENDING] });
    vi.mocked(legal.updateHearing).mockResolvedValue(next);
    const { onChanged } = monter(dossier({ hearings: [PENDING] }));

    await userEvent.click(screen.getByRole('button', { name: 'Renvoyer' }));
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2027-04-10' } });
    fireEvent.change(screen.getByLabelText('Heure'), { target: { value: '09:00' } });
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Renvoyer' }));

    const attendu = new Date('2027-04-10T09:00').toISOString();
    await waitFor(() =>
      expect(legal.updateHearing).toHaveBeenCalledWith('agence-1', 'dossier-1', 'aud-1', { postponeTo: attendu })
    );
    expect(onChanged).toHaveBeenCalledWith(next);
  });

  it("n'affiche aucun bouton d'écriture en lecture seule", () => {
    monter(dossier({ hearings: [PENDING] }), true);
    expect(screen.queryByRole('button', { name: 'Ajouter une audience' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Renvoyer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier la date' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer le résultat' })).not.toBeInTheDocument();
  });

  it("n'affiche aucun bouton d'écriture sur un dossier clos", () => {
    monter(dossier({ status: 'CLOSED', hearings: [PENDING] }));
    expect(screen.queryByRole('button', { name: 'Ajouter une audience' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Renvoyer' })).not.toBeInTheDocument();
    expect(screen.getByText('Tribunal de Dakar')).toBeInTheDocument();
  });

  it("affiche l'état vide sans audience", () => {
    monter(dossier());
    expect(screen.getByText('Aucune audience')).toBeInTheDocument();
  });
});
