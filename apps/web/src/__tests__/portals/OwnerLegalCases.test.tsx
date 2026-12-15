import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LegalCases from '../../pages/OwnerPortal/LegalCases';
import LegalCaseDetail from '../../pages/OwnerPortal/LegalCaseDetail';
import type { OwnerLegalCase, OwnerLegalCaseDetail } from '../../services/portal-lease-ending-service';

const listOwnerLegalCases = vi.hoisted(() => vi.fn());
const getOwnerLegalCase = vi.hoisted(() => vi.fn());
const grantOwnerConsent = vi.hoisted(() => vi.fn());
const downloadDoc = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../services/portal-lease-ending-service', () => ({
  listOwnerLeaseEndings: vi.fn(),
  sendOwnerInstruction: vi.fn(),
  listOwnerLegalCases: (...a: unknown[]) => listOwnerLegalCases(...a),
  getOwnerLegalCase: (...a: unknown[]) => getOwnerLegalCase(...a),
  grantOwnerConsent: (...a: unknown[]) => grantOwnerConsent(...a),
  downloadOwnerLeaseEndingDocument: (...a: unknown[]) => downloadDoc(...a)
}));

const pendingCase: OwnerLegalCase = {
  id: 'c1',
  reference: 'PROC-2026-001',
  leaseNumber: 'BAIL-001',
  propertyTitle: 'Villa Angré',
  phase: 'PRELIMINARY',
  currentStepLabel: 'Mise en demeure',
  nextDeadline: '2027-01-15',
  costsTotal: '45000',
  currentClaim: '600000',
  currency: 'XOF',
  ownerConsentStatus: 'PENDING',
  closed: false,
  followupSheet: { documentId: 'doc1', downloadPath: '/portal/owner/lease-ending/documents/doc1/download' }
};

const otherCase: OwnerLegalCase = {
  ...pendingCase,
  id: 'c2',
  reference: 'PROC-2026-002',
  propertyTitle: 'Studio Cocody',
  phase: 'AMICABLE',
  ownerConsentStatus: 'NOT_REQUIRED',
  followupSheet: null
};

const detail: OwnerLegalCaseDetail = {
  ...pendingCase,
  steps: [
    { label: 'Mise en demeure', phase: 'PRELIMINARY', status: 'IN_PROGRESS', dueDate: '2027-01-15', doneAt: null },
    {
      label: 'Constat du commissaire de justice',
      phase: 'PRELIMINARY',
      status: 'DONE',
      dueDate: null,
      doneAt: '2026-12-01T08:00:00.000Z'
    }
  ],
  hearings: [
    { scheduledAt: '2027-02-10T09:00:00.000Z', result: 'POSTPONED' },
    { scheduledAt: '2027-03-10T09:00:00.000Z', result: 'STRUCK_OFF' }
  ]
};

function renderList() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/owner/legal-cases']}>
        <Routes>
          <Route path="/owner/legal-cases" element={<LegalCases />} />
          <Route path="/owner/legal-cases/:caseId" element={<div>Page de détail</div>} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

function renderDetail() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/owner/legal-cases/c1']}>
        <Routes>
          <Route path="/owner/legal-cases/:caseId" element={<LegalCaseDetail />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

const T = { timeout: 8000 };

beforeEach(() => {
  listOwnerLegalCases.mockReset();
  getOwnerLegalCase.mockReset();
  grantOwnerConsent.mockReset();
  downloadDoc.mockReset();
  listOwnerLegalCases.mockResolvedValue([pendingCase, otherCase]);
  getOwnerLegalCase.mockResolvedValue(detail);
});

describe('Portail propriétaire : procédures', () => {
  it('liste les dossiers et met en évidence l’accord attendu', async () => {
    renderList();
    expect(await screen.findByText('PROC-2026-002', undefined, T)).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Votre accord est attendu pour une procédure.');
    expect(screen.getByText('Donner ma réponse pour la procédure PROC-2026-001')).toBeInTheDocument();
    const card = screen.getByTestId('legal-case-c1');
    expect(within(card).getByText('Mise en demeure')).toBeInTheDocument();
    expect(within(card).getByText(/45\s?000 FCFA/)).toBeInTheDocument();
    expect(within(card).getByText(/600\s?000 FCFA/)).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: /Télécharger la fiche de suivi/ })).toBeInTheDocument();
    const second = screen.getByTestId('legal-case-c2');
    expect(within(second).queryByRole('button', { name: /Télécharger la fiche de suivi/ })).toBeNull();
  });

  it('affiche l’état vide', async () => {
    listOwnerLegalCases.mockResolvedValue([]);
    renderList();
    expect(await screen.findByText('Aucune procédure en cours sur vos biens.', undefined, T)).toBeInTheDocument();
  });

  it('affiche l’erreur et relance la lecture', async () => {
    listOwnerLegalCases.mockRejectedValueOnce(new Error('boom'));
    renderList();
    await userEvent.click(await screen.findByRole('button', { name: 'Réessayer' }, T));
    expect(await screen.findByText('PROC-2026-001', undefined, T)).toBeInTheDocument();
  });

  it('télécharge la fiche de suivi par le service', async () => {
    downloadDoc.mockResolvedValue({ blob: new Blob(['pdf']), filename: null });
    const create = vi.fn(() => 'blob:x');
    (URL as unknown as { createObjectURL: unknown }).createObjectURL = create;
    (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
    renderList();
    await userEvent.click(await screen.findByRole('button', { name: /Télécharger la fiche de suivi/ }, T));
    await waitFor(() => expect(downloadDoc).toHaveBeenCalledWith('doc1'));
    await waitFor(() => expect(create).toHaveBeenCalled());
  });
});

describe('Portail propriétaire : détail d’une procédure', () => {
  it('affiche étapes et audiences en français', async () => {
    renderDetail();
    expect(await screen.findByRole('heading', { name: 'PROC-2026-001' }, T)).toBeInTheDocument();
    expect(getOwnerLegalCase).toHaveBeenCalledWith('c1');
    const steps = screen.getByTestId('steps');
    expect(within(steps).getByText('Constat du commissaire de justice')).toBeInTheDocument();
    expect(within(steps).getByText('En cours')).toBeInTheDocument();
    expect(within(steps).getByText('Fait')).toBeInTheDocument();
    const hearings = screen.getByTestId('hearings');
    expect(within(hearings).getByText('Renvoyée')).toBeInTheDocument();
    expect(within(hearings).getByText('Radiée')).toBeInTheDocument();
    expect(
      screen.getByText('Votre accord permet à l’agence de poursuivre la procédure devant le tribunal.')
    ).toBeInTheDocument();
  });

  it('n’envoie rien avant la case cochée, puis envoie GRANTED avec confirm', async () => {
    grantOwnerConsent.mockResolvedValue({ ...pendingCase, ownerConsentStatus: 'GRANTED' });
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: 'Donner mon accord' }, T));
    const confirm = await screen.findByRole('button', { name: 'Confirmer mon accord' }, T);
    expect(confirm).toBeDisabled();
    await userEvent.click(confirm);
    expect(grantOwnerConsent).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Note (facultative)'), 'Allez-y');
    await userEvent.click(screen.getByLabelText('Je confirme ma décision'));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer mon accord' }));
    await waitFor(() =>
      expect(grantOwnerConsent).toHaveBeenCalledWith('c1', { decision: 'GRANTED', note: 'Allez-y', confirm: true })
    );
    expect(await screen.findByText('Accord accordé', undefined, T)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Donner mon accord' })).toBeNull();
    // les étapes déjà chargées sont conservées
    expect(screen.getByTestId('steps')).toBeInTheDocument();
  });

  it('envoie REFUSED avec confirm', async () => {
    grantOwnerConsent.mockResolvedValue({ ...pendingCase, ownerConsentStatus: 'REFUSED' });
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: 'Refuser' }, T));
    await userEvent.click(await screen.findByLabelText('Je confirme ma décision', undefined, T));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer mon refus' }));
    await waitFor(() =>
      expect(grantOwnerConsent).toHaveBeenCalledWith('c1', { decision: 'REFUSED', note: null, confirm: true })
    );
    expect(await screen.findByText('Accord refusé', undefined, T)).toBeInTheDocument();
  });

  it('affiche l’erreur 409 (accord déjà donné)', async () => {
    grantOwnerConsent.mockRejectedValue({ response: { status: 409, data: { message: 'x' } } });
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: 'Donner mon accord' }, T));
    await userEvent.click(await screen.findByLabelText('Je confirme ma décision', undefined, T));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer mon accord' }));
    expect(await screen.findByText(/Une décision a déjà été enregistrée/, undefined, T)).toBeInTheDocument();
  });

  it('409 « dossier clos » : message du serveur, pas « décision déjà enregistrée »', async () => {
    grantOwnerConsent.mockRejectedValue({
      response: {
        status: 409,
        data: { message: 'Ce dossier est clos : il est en lecture seule.', code: 'LEGAL_CASE_CLOSED' }
      }
    });
    renderDetail();
    await userEvent.click(await screen.findByRole('button', { name: 'Donner mon accord' }, T));
    await userEvent.click(await screen.findByLabelText('Je confirme ma décision', undefined, T));
    await userEvent.click(screen.getByRole('button', { name: 'Confirmer mon accord' }));
    expect(await screen.findByText('Ce dossier est clos : il est en lecture seule.', undefined, T)).toBeInTheDocument();
    expect(screen.queryByText(/Une décision a déjà été enregistrée/)).toBeNull();
  });

  it('masque la carte et les boutons d’accord quand le dossier est clos', async () => {
    getOwnerLegalCase.mockResolvedValue({ ...detail, closed: true });
    renderDetail();
    expect(await screen.findByRole('heading', { name: 'PROC-2026-001' }, T)).toBeInTheDocument();
    expect(screen.queryByTestId('consent-card')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Donner mon accord' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Refuser' })).toBeNull();
  });

  it('garde la décision déjà prise affichée sur un dossier clos', async () => {
    getOwnerLegalCase.mockResolvedValue({ ...detail, closed: true, ownerConsentStatus: 'GRANTED' });
    renderDetail();
    expect(await screen.findByText('Accord accordé', undefined, T)).toBeInTheDocument();
  });

  it('affiche l’état de la décision quand l’accord est déjà donné', async () => {
    getOwnerLegalCase.mockResolvedValue({ ...detail, ownerConsentStatus: 'GRANTED' });
    renderDetail();
    expect(await screen.findByText('Accord accordé', undefined, T)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Donner mon accord' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Refuser' })).toBeNull();
  });

  it('affiche l’erreur de chargement', async () => {
    getOwnerLegalCase.mockRejectedValue(new Error('boom'));
    renderDetail();
    expect(await screen.findByRole('button', { name: 'Réessayer' }, T)).toBeInTheDocument();
  });
});
