import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import LegalCaseDetailPage from '../../pages/rental/LegalCaseDetailPage';
import * as legal from '../../services/legal-cases-service';
import type { LegalCaseDetail } from '../../services/legal-cases-service';

/** Fiche d'un dossier contentieux (spec 053, lot 3). */

let permissions: Set<string> | null = null;

vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));
vi.mock('../../services/legal-cases-service', () => ({
  getLegalCase: vi.fn(),
  updateLegalCase: vi.fn(),
  updateLegalCaseStep: vi.fn(),
  recordOwnerConsent: vi.fn(),
  closeLegalCase: vi.fn(),
  getLegalCaseJournal: vi.fn(),
  listLegalPartners: vi.fn()
}));
vi.mock('../../services/lease-attachments-service', () => ({
  listLeaseAttachments: vi
    .fn()
    .mockResolvedValue({ data: [], pagination: { page: 1, limit: 100, total: 0, totalPages: 1 } }),
  downloadLeaseAttachment: vi.fn()
}));
vi.mock('../../components/rental/lease-endings/LeaseAttachmentsPanel', () => ({
  LeaseAttachmentsPanel: ({ readOnly }: { readOnly: boolean }) => <div>{`pieces readOnly=${String(readOnly)}`}</div>
}));
vi.mock('../../components/rental/lease-endings/GenerateLeaseDocumentButton', () => ({
  GenerateLeaseDocumentButton: ({ label }: { label?: string }) => <button type="button">{label ?? 'generer'}</button>
}));
vi.mock('../../components/rental/lease-endings/LegalHearingsPanel', () => ({
  LegalHearingsPanel: ({ readOnly }: { readOnly: boolean }) => <div>{`audiences readOnly=${String(readOnly)}`}</div>
}));
vi.mock('../../components/rental/lease-endings/LegalCostsPanel', () => ({
  LegalCostsPanel: ({ readOnly }: { readOnly: boolean }) => <div>{`frais readOnly=${String(readOnly)}`}</div>
}));
vi.mock('../../components/rental/lease-endings/PaymentPlanPanel', () => ({
  PaymentPlanPanel: ({ readOnly }: { readOnly: boolean }) => <div>{`echeancier readOnly=${String(readOnly)}`}</div>
}));

const OPTS = { timeout: 8000 };
const NOTICE = 'Une expulsion suppose une décision de justice exécutée par un commissaire de justice.';

const breakdown = {
  rent: '300000',
  charges: '20000',
  penalties: '5000',
  occupancyIndemnities: '0',
  costs: '0',
  total: '325000'
};

function makeCase(over: Partial<LegalCaseDetail> = {}): LegalCaseDetail {
  return {
    id: 'c1',
    reference: 'CTX-2026-0001',
    lease: {
      id: 'l1',
      leaseNumber: 'BAIL-2026-0001',
      status: 'ACTIVE',
      property: { id: 'p1', title: 'Villa Cocody', internalReference: null, address: null },
      renter: { clientId: 'r1', name: 'Kouadio Yao' }
    },
    reason: 'UNPAID_RENT',
    track: 'HABITATION',
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepCode: 'REMINDERS',
    currentStepLabel: 'Relances',
    nextDeadline: '2026-12-30',
    outcome: null,
    claimAtOpening: '325000',
    currentClaim: '325000',
    costsTotal: '0',
    currency: 'FCFA',
    ownerConsentStatus: 'PENDING',
    bailiff: null,
    lawyer: null,
    openedAt: '2026-12-01T10:00:00.000Z',
    closedAt: null,
    procedureVersion: 'CI-2026-12-14',
    claimBreakdownAtOpening: breakdown,
    currentClaimBreakdown: breakdown,
    sourceInstallmentId: null,
    ownerConsent: { status: 'PENDING', at: null, via: null, documentId: null, note: null },
    provision: { requestedAmount: null, requestedAt: null, receivedAmount: null, receivedAt: null },
    court: null,
    docketNumber: null,
    steps: [
      {
        id: 's1',
        code: 'REMINDERS',
        label: 'Relances',
        phase: 'AMICABLE',
        position: 1,
        optional: false,
        status: 'IN_PROGRESS',
        dueDate: null,
        doneAt: null,
        doneBy: null,
        note: null,
        data: null,
        legalRef: null,
        suggestedDocTypes: [],
        documents: []
      }
    ],
    hearings: [],
    costs: [],
    costsTotals: { engaged: '0', recoverable: '0', recovered: '0' },
    paymentPlans: [],
    exitId: null,
    noViolenceNotice: true,
    closingNote: null,
    ...over
  };
}

function monter() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/t1/rental/legal-cases/c1']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/legal-cases/:caseId" element={<LegalCaseDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  vi.mocked(legal.getLegalCase).mockReset();
  vi.mocked(legal.closeLegalCase).mockReset();
  permissions = null;
});

describe('LegalCaseDetailPage', () => {
  it('affiche le rappel permanent, y compris sur un dossier clos, et aucun bouton de voie de fait', async () => {
    vi.mocked(legal.getLegalCase).mockResolvedValue(
      makeCase({ status: 'CLOSED', outcome: 'SETTLED', closingNote: 'Soldé', phase: 'CLOSING' })
    );
    monter();
    expect(await screen.findByText(NOTICE, {}, OPTS)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /coupure|serrure|retrait des biens|couper/i })).toBeNull();
    expect(screen.getByText(/Réglé à l’amiable/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clore le dossier' })).toBeNull();
  });

  it('accord en attente : bouton d’accord et message de blocage', async () => {
    vi.mocked(legal.getLegalCase).mockResolvedValue(makeCase());
    monter();
    expect(await screen.findByRole('button', { name: "Enregistrer l'accord du propriétaire" }, OPTS)).toBeTruthy();
    expect(
      screen.getByText("La phase judiciaire est bloquée tant que l'accord du propriétaire n'est pas accordé.")
    ).toBeTruthy();
    expect(screen.getByText('Suivi seul : aucune écriture comptable')).toBeTruthy();
  });

  it('sans RENTAL_LITIGATION_MANAGE : aucune action d’écriture', async () => {
    permissions = new Set(['RENTAL_LITIGATION_VIEW']);
    vi.mocked(legal.getLegalCase).mockResolvedValue(makeCase());
    monter();
    expect(await screen.findByText(NOTICE, {}, OPTS)).toBeTruthy();
    expect(screen.queryByRole('button', { name: "Enregistrer l'accord du propriétaire" })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clore le dossier' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Marquer fait' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Modifier' })).toBeNull();
    expect(screen.getByText('audiences readOnly=true')).toBeTruthy();
    expect(screen.getByText('frais readOnly=true')).toBeTruthy();
  });

  it('avec le droit : les actions sont proposées', async () => {
    vi.mocked(legal.getLegalCase).mockResolvedValue(makeCase());
    monter();
    expect(await screen.findByRole('button', { name: 'Marquer fait' }, OPTS)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clore le dossier' })).toBeTruthy();
    expect(screen.getByText('audiences readOnly=false')).toBeTruthy();
  });

  it('erreur de chargement affichée', async () => {
    vi.mocked(legal.getLegalCase).mockRejectedValue({ response: { status: 500, data: { message: 'Panne serveur' } } });
    monter();
    expect(await screen.findByText('Panne serveur', {}, OPTS)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeTruthy();
  });

  it('clôture : « Aucune » est refusé pour une expulsion exécutée', async () => {
    const user = userEvent.setup();
    vi.mocked(legal.getLegalCase).mockResolvedValue(makeCase());
    monter();
    await user.click(await screen.findByRole('button', { name: 'Clore le dossier' }, OPTS));
    await user.click(await screen.findByLabelText('Expulsion exécutée'));
    await user.click(screen.getByLabelText('Aucune'));
    const buttons = screen.getAllByRole('button', { name: 'Clore le dossier' });
    await user.click(buttons[buttons.length - 1]);
    await waitFor(
      () => expect(screen.getByText('Cette issue exige un dossier de sortie : ouvrez-le ou terminez-le.')).toBeTruthy(),
      OPTS
    );
    expect(legal.closeLegalCase).not.toHaveBeenCalled();
  });
});
