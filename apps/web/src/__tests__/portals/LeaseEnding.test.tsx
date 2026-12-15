import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';
import type { TenantLeaseEnding as LeaseEndingData } from '../../services/portal-lease-ending-service';

/** Portail locataire, « Mon départ » (spec 053, contracts.md §10.1). */

const getTenantLeaseEnding = vi.fn();
const submitTenantNotice = vi.fn();
const downloadTenantLeaseEndingDocument = vi.fn();
const saveBlob = vi.fn();

vi.mock('../../services/portal-lease-ending-service', () => ({
  getTenantLeaseEnding: (...a: unknown[]) => getTenantLeaseEnding(...a),
  submitTenantNotice: (...a: unknown[]) => submitTenantNotice(...a),
  downloadTenantLeaseEndingDocument: (...a: unknown[]) => downloadTenantLeaseEndingDocument(...a)
}));

vi.mock('../../utils/save-blob', () => ({
  saveBlob: (...a: unknown[]) => saveBlob(...a),
  filenameFromDisposition: (_: unknown, fallback: string) => fallback
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

import TenantLeaseEnding from '../../pages/TenantPortal/LeaseEnding';

const T = { timeout: 8000 };

const base: LeaseEndingData = {
  endDate: '2027-06-30',
  renewalMode: 'TACIT',
  tenantNoticeMonths: 3,
  latestNoticeDateForEnd: '2027-03-30',
  notices: [],
  exit: null,
  canSubmitNotice: true,
  readOnly: false
};

function mount() {
  return render(
    <AntApp>
      <MemoryRouter>
        <TenantLeaseEnding />
      </MemoryRouter>
    </AntApp>
  );
}

function setDate(value: string) {
  fireEvent.change(screen.getByLabelText('Date de départ souhaitée'), { target: { value } });
}

function pdf(name = 'preavis.pdf', size = 1000, type = 'application/pdf') {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

beforeEach(() => {
  vi.clearAllMocks();
  // Aujourd'hui = 15/12/2026 ; préavis de 3 mois => fin de préavis le 15/03/2027.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 15, 12, 0, 0) });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Mon départ (portail locataire)', () => {
  it('affiche le bail, les préavis et la sortie', async () => {
    getTenantLeaseEnding.mockResolvedValue({
      ...base,
      notices: [
        {
          id: 'n1',
          kind: 'TENANT_NOTICE',
          status: 'NOTIFIED',
          requestedEffectiveDate: '2027-01-10',
          effectiveDate: '2027-03-15',
          isLate: true,
          receivedAt: '2026-12-01',
          acknowledgment: { documentId: 'd1', downloadPath: '/x' }
        }
      ],
      exit: {
        status: 'OPEN',
        exitInspectionAt: '2027-03-14T09:00:00.000Z',
        keysReturnedAt: null,
        depositRefundDeadline: '2027-05-14',
        endCertificate: { documentId: 'd2', downloadPath: '/y' }
      },
      canSubmitNotice: false
    });
    mount();

    expect(await screen.findByText('Reconduction tacite', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('30/06/2027')).toBeInTheDocument();
    expect(screen.getByText('3 mois')).toBeInTheDocument();
    expect(screen.getByText('Dernière date pour déposer un préavis et partir au terme')).toBeInTheDocument();
    expect(screen.getByText('30/03/2027')).toBeInTheDocument();

    expect(screen.getByText('Reçu')).toBeInTheDocument();
    expect(screen.getByText('10/01/2027')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Votre date souhaitée est antérieure à la fin du préavis légal : la date d’effet retenue est la date de fin du préavis.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Télécharger l’accusé de réception/ })).toBeInTheDocument();

    expect(screen.getByText('Ma sortie')).toBeInTheDocument();
    expect(screen.getByText('En cours')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Télécharger l’attestation de fin de bail/ })).toBeInTheDocument();
    expect(screen.getByTestId('lease-ending-notice-in-progress')).toBeInTheDocument();
    expect(screen.queryByTestId('lease-ending-notice-form')).not.toBeInTheDocument();
    expect(screen.queryByTestId('tenant-portal-read-only-banner')).not.toBeInTheDocument();
  });

  it('affiche un état de chargement', async () => {
    getTenantLeaseEnding.mockReturnValue(new Promise(() => undefined));
    mount();
    expect(screen.getByText('Mon départ')).toBeInTheDocument();
    expect(screen.queryByText('Mon bail')).not.toBeInTheDocument();
  });

  it('propose « Réessayer » après une erreur de chargement', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockRejectedValueOnce(new Error('réseau')).mockResolvedValue(base);
    mount();

    await user.click(await screen.findByRole('button', { name: 'Réessayer' }, T));
    expect(await screen.findByText('Mon bail', undefined, T)).toBeInTheDocument();
    expect(getTenantLeaseEnding).toHaveBeenCalledTimes(2);
  });

  it('affiche « Durée indéterminée », « À préciser » et le message vide', async () => {
    getTenantLeaseEnding.mockResolvedValue({ ...base, endDate: null, renewalMode: null });
    mount();

    expect(await screen.findByText('Durée indéterminée', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('À préciser')).toBeInTheDocument();
    expect(screen.getByText('Vous n’avez déposé aucun préavis.')).toBeInTheDocument();
    expect(screen.getByTestId('lease-ending-notice-form')).toBeInTheDocument();
  });

  it('bail terminé : bandeau de lecture seule, pas de formulaire, attestation téléchargeable', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    downloadTenantLeaseEndingDocument.mockResolvedValue({
      blob: new Blob(['pdf'], { type: 'application/pdf' }),
      filename: null
    });
    getTenantLeaseEnding.mockResolvedValue({
      ...base,
      canSubmitNotice: false,
      exit: {
        status: 'COMPLETED',
        exitInspectionAt: '2027-03-14T09:00:00.000Z',
        keysReturnedAt: '2027-03-15T09:00:00.000Z',
        depositRefundDeadline: '2027-05-14',
        endCertificate: { documentId: 'd2', downloadPath: '/y' }
      }
    });
    mount();

    expect(await screen.findByTestId('tenant-portal-read-only-banner', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('Terminée')).toBeInTheDocument();
    expect(screen.queryByTestId('lease-ending-notice-form')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Télécharger l’attestation de fin de bail/ }));
    await waitFor(() => expect(downloadTenantLeaseEndingDocument).toHaveBeenCalledWith('d2'));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(saveBlob.mock.calls[0][1]).toBe('attestation-de-fin-de-bail.pdf');
  });

  it('télécharge sous le nom de l’en-tête Content-Disposition quand il existe', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    downloadTenantLeaseEndingDocument.mockResolvedValue({
      blob: new Blob(['pdf'], { type: 'application/pdf' }),
      filename: 'attestation-BAIL-2026-042.pdf'
    });
    getTenantLeaseEnding.mockResolvedValue({
      ...base,
      canSubmitNotice: false,
      readOnly: true,
      exit: {
        status: 'COMPLETED',
        exitInspectionAt: null,
        keysReturnedAt: null,
        depositRefundDeadline: null,
        endCertificate: { documentId: 'd2', downloadPath: '/y' }
      }
    });
    mount();
    await user.click(await screen.findByRole('button', { name: /Télécharger l’attestation de fin de bail/ }, T));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledTimes(1));
    expect(saveBlob.mock.calls[0][1]).toBe('attestation-BAIL-2026-042.pdf');
  });

  it('readOnly : bandeau de lecture seule et aucun dépôt de préavis, même si canSubmitNotice est vrai', async () => {
    getTenantLeaseEnding.mockResolvedValue({ ...base, canSubmitNotice: true, readOnly: true });
    mount();
    expect(await screen.findByTestId('tenant-portal-read-only-banner', undefined, T)).toBeInTheDocument();
    expect(screen.queryByTestId('lease-ending-notice-form')).not.toBeInTheDocument();
  });

  it('texte vide des préavis avec l’apostrophe typographique', async () => {
    getTenantLeaseEnding.mockResolvedValue(base);
    mount();
    expect(await screen.findByText('Vous n’avez déposé aucun préavis.', undefined, T)).toBeInTheDocument();
  });

  it('pièce jointe non enregistrée : avertissement clair, le préavis reste présenté comme envoyé', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockResolvedValue(base);
    submitTenantNotice.mockResolvedValue({ id: 'n1', attachmentSaved: false });
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);
    setDate('2027-05-20');
    await user.click(screen.getByRole('button', { name: /Envoyer mon préavis/ }));
    await user.click(
      await screen.findByRole('checkbox', { name: 'Je confirme vouloir quitter le logement à cette date' }, T)
    );
    await user.click(screen.getByRole('button', { name: 'Confirmer et envoyer' }));

    const warning = await screen.findByTestId('lease-ending-attachment-lost', undefined, T);
    expect(warning).toHaveTextContent(
      'Votre préavis est enregistré, mais la pièce jointe n’a pas pu l’être : renvoyez-la plus tard ou contactez l’agence.'
    );
    expect(screen.getAllByText('Votre préavis a bien été envoyé.').length).toBeGreaterThan(0);
  });

  it('pièce jointe enregistrée ou absente : pas d’avertissement', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockResolvedValue(base);
    submitTenantNotice.mockResolvedValue({ id: 'n1', attachmentSaved: true });
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);
    setDate('2027-05-20');
    await user.click(screen.getByRole('button', { name: /Envoyer mon préavis/ }));
    await user.click(
      await screen.findByRole('checkbox', { name: 'Je confirme vouloir quitter le logement à cette date' }, T)
    );
    await user.click(screen.getByRole('button', { name: 'Confirmer et envoyer' }));
    await waitFor(() => expect(submitTenantNotice).toHaveBeenCalledTimes(1));
    expect((await screen.findAllByText('Votre préavis a bien été envoyé.', undefined, T)).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('lease-ending-attachment-lost')).not.toBeInTheDocument();
  });

  it('aperçu de la date d’effet : antérieure au préavis légal, puis postérieure', async () => {
    getTenantLeaseEnding.mockResolvedValue(base);
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);

    setDate('2027-01-10');
    const preview = screen.getByTestId('lease-ending-effective-preview');
    expect(within(preview).getByText('Date d’effet prévue : 15/03/2027')).toBeInTheDocument();
    expect(within(preview).getByText(/antérieure à la fin du préavis légal/)).toBeInTheDocument();

    setDate('2027-05-20');
    const later = screen.getByTestId('lease-ending-effective-preview');
    expect(within(later).getByText('Date d’effet prévue : 20/05/2027')).toBeInTheDocument();
    expect(within(later).queryByText(/antérieure à la fin du préavis légal/)).not.toBeInTheDocument();
  });

  it('ramène le jour au dernier jour du mois (30 nov. + 3 mois = 28 fév.)', async () => {
    vi.setSystemTime(new Date(2026, 10, 30, 12, 0, 0));
    getTenantLeaseEnding.mockResolvedValue(base);
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);
    setDate('2027-01-02');
    expect(screen.getByText('Date d’effet prévue : 28/02/2027')).toBeInTheDocument();
  });

  it('exige la confirmation avant tout envoi, puis envoie avec confirm: true', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockResolvedValueOnce(base).mockResolvedValue({
      ...base,
      canSubmitNotice: false,
      notices: [
        {
          id: 'n1',
          kind: 'TENANT_NOTICE',
          status: 'NOTIFIED',
          requestedEffectiveDate: '2027-05-20',
          effectiveDate: '2027-05-20',
          isLate: false,
          receivedAt: '2026-12-15',
          acknowledgment: { documentId: 'd1', downloadPath: '/x' }
        }
      ]
    });
    submitTenantNotice.mockResolvedValue({ id: 'n1' });
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);

    setDate('2027-05-20');
    await user.type(screen.getByLabelText('Motif (facultatif)'), 'Mutation professionnelle');
    await user.click(screen.getByRole('button', { name: /Envoyer mon préavis/ }));

    // La confirmation s'ouvre ; rien n'est envoyé.
    expect(await screen.findByText('Cet envoi engage votre départ', undefined, T)).toBeInTheDocument();
    expect(submitTenantNotice).not.toHaveBeenCalled();
    expect(screen.getByTestId('lease-ending-confirm-effective')).toHaveTextContent('20/05/2027');
    const confirm = screen.getByRole('button', { name: 'Confirmer et envoyer' });
    expect(confirm).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'Je confirme vouloir quitter le logement à cette date' }));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(submitTenantNotice).toHaveBeenCalledTimes(1));
    expect(submitTenantNotice).toHaveBeenCalledWith(null, {
      requestedEffectiveDate: '2027-05-20',
      reasonDetails: 'Mutation professionnelle',
      confirm: true
    });
    expect(await screen.findByText('Reçu', undefined, T)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Télécharger l’accusé de réception/ })).toBeInTheDocument();
    expect(screen.queryByTestId('lease-ending-notice-form')).not.toBeInTheDocument();
  });

  it('erreur 409 : message du doublon, saisie conservée', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockResolvedValue(base);
    submitTenantNotice.mockRejectedValue({ response: { status: 409, data: { message: 'x' } } });
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);

    setDate('2027-05-20');
    await user.type(screen.getByLabelText('Motif (facultatif)'), 'Motif conservé');
    await user.click(screen.getByRole('button', { name: /Envoyer mon préavis/ }));
    await user.click(await screen.findByRole('checkbox', undefined, T));
    await user.click(screen.getByRole('button', { name: 'Confirmer et envoyer' }));

    expect(await screen.findByText('Un préavis est déjà en cours sur ce bail.', undefined, T)).toBeInTheDocument();
    expect(screen.getByLabelText('Date de départ souhaitée')).toHaveValue('2027-05-20');
    expect(screen.getByLabelText('Motif (facultatif)')).toHaveValue('Motif conservé');
  });

  it('erreur 400 : affiche le message du serveur', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockResolvedValue(base);
    submitTenantNotice.mockRejectedValue({
      response: { status: 400, data: { message: 'Date refusée par le serveur.' } }
    });
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);

    setDate('2027-05-20');
    await user.click(screen.getByRole('button', { name: /Envoyer mon préavis/ }));
    await user.click(await screen.findByRole('checkbox', undefined, T));
    await user.click(screen.getByRole('button', { name: 'Confirmer et envoyer' }));

    expect(await screen.findByText('Date refusée par le serveur.', undefined, T)).toBeInTheDocument();
  });

  it('refuse une date passée sans ouvrir la confirmation', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    getTenantLeaseEnding.mockResolvedValue(base);
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);

    setDate('2026-12-15');
    await user.click(screen.getByRole('button', { name: /Envoyer mon préavis/ }));
    expect(
      await screen.findByText('La date de départ doit être au plus tôt demain.', undefined, T)
    ).toBeInTheDocument();
    expect(screen.queryByText('Cet envoi engage votre départ')).not.toBeInTheDocument();
    expect(submitTenantNotice).not.toHaveBeenCalled();
  });

  it('refuse un fichier trop gros ou d’un mauvais type, accepte un PDF', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime, applyAccept: false });
    getTenantLeaseEnding.mockResolvedValue(base);
    mount();
    await screen.findByTestId('lease-ending-notice-form', undefined, T);
    const input = screen.getByLabelText('Pièce jointe (facultatif)');

    await user.upload(input, pdf('gros.pdf', 6 * 1024 * 1024));
    expect(await screen.findByText(/dépasse 5 Mo/, undefined, T)).toBeInTheDocument();

    await user.upload(input, pdf('script.exe', 1000, 'application/x-msdownload'));
    expect(await screen.findByText(/type de fichier n’est pas accepté/, undefined, T)).toBeInTheDocument();
    expect(screen.queryByText(/dépasse 5 Mo/)).not.toBeInTheDocument();

    await user.upload(input, pdf('preavis.pdf'));
    expect(await screen.findByText('preavis.pdf', undefined, T)).toBeInTheDocument();
    expect(screen.queryByText(/type de fichier n’est pas accepté/)).not.toBeInTheDocument();
  });
});
