import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { NoticeFormModal, describeWarning } from '../../components/rental/lease-endings/NoticeFormModal';
import { NoticeTimeline } from '../../components/rental/lease-endings/NoticeTimeline';
import * as service from '../../services/lease-notices-service';
import type { Notice } from '../../services/lease-notices-service';

/** Saisie d'un congé (spec 053, lot 2) : motifs, contrôle non bloquant, enregistrement, chronologie. */

vi.mock('../../services/lease-notices-service', () => ({
  checkNotice: vi.fn(),
  createNotice: vi.fn(),
  updateNotice: vi.fn(),
  listLeaseNotices: vi.fn()
}));

const OPTS = { timeout: 8000 };

function notice(over: Partial<Notice> = {}): Notice {
  return {
    id: 'n1',
    leaseId: 'bail-1',
    lease: {
      id: 'bail-1',
      leaseNumber: 'B-001',
      status: 'ACTIVE',
      property: { id: 'p1', title: 'Villa', internalReference: null, address: null },
      renter: { clientId: 'c1', name: 'Awa' }
    },
    kind: 'LANDLORD_NOTICE',
    reason: 'TENANT_BREACH',
    requestedEffectiveDate: '2027-06-30',
    status: 'DRAFT',
    origin: 'AGENCY',
    effectiveDate: '2027-06-30',
    isLate: false,
    contestationDeadline: null,
    occupyByDate: null,
    warnings: [],
    referenceVersion: '2026-12-14',
    notifiedAt: null,
    contestedAt: null,
    contestNote: null,
    withdrawnAt: null,
    withdrawnReason: null,
    effectiveAt: null,
    terminationEventId: null,
    exitId: null,
    documents: [],
    createdBy: { id: 'u1', fullName: 'Moussa Diallo' },
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...over
  };
}

const LATE_CHECK = {
  isLate: true,
  effectiveDate: null,
  contestationDeadline: '2027-01-10',
  occupyByDate: null,
  warnings: [
    {
      code: 'LANDLORD_NOTICE_LATE',
      legalRef: 'CCH art. 440',
      params: { noticeMonths: 3, deadline: '2027-03-31', notifiedOn: '2027-05-01', termDate: '2027-06-30' }
    }
  ]
};

const onClose = vi.fn();
const onSaved = vi.fn();

function monter(props: Partial<React.ComponentProps<typeof NoticeFormModal>> = {}) {
  return render(
    <AntApp>
      <NoticeFormModal
        open
        tenantId="agence-1"
        leaseId="bail-1"
        leaseType="HABITATION"
        onClose={onClose}
        onSaved={onSaved}
        {...props}
      />
    </AntApp>
  );
}

async function ouvrirSelect(label: RegExp) {
  const combobox = await screen.findByLabelText(label);
  fireEvent.mouseDown(combobox);
}

describe('NoticeFormModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(service.checkNotice).mockResolvedValue({
      isLate: false,
      effectiveDate: '2027-06-30',
      contestationDeadline: null,
      occupyByDate: null,
      warnings: []
    });
    vi.mocked(service.listLeaseNotices).mockResolvedValue([]);
  });

  it("liste les motifs de l'habitation pour un congé du bailleur, dont « Vente »", async () => {
    monter();
    await ouvrirSelect(/^Motif$/);
    expect(await screen.findByText('Vente', undefined, OPTS)).toBeInTheDocument();
    expect(screen.getByText('Manquement du locataire')).toBeInTheDocument();
    expect(screen.queryByText("Refus avec indemnité d'éviction")).not.toBeInTheDocument();
  });

  it('exige le bénéficiaire quand le motif est la reprise pour occupation', async () => {
    monter();
    expect(screen.queryByLabelText(/Bénéficiaire de la reprise/)).not.toBeInTheDocument();
    await ouvrirSelect(/^Motif$/);
    fireEvent.click(await screen.findByText('Reprise pour occupation', undefined, OPTS));
    expect(await screen.findByLabelText(/Bénéficiaire de la reprise/, undefined, OPTS)).toBeInTheDocument();
    expect(screen.getByLabelText(/Lien avec le bailleur/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Date d'effet demandée/), '2027-06-30');
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Indiquez le nom du bénéficiaire.', undefined, OPTS)).toBeInTheDocument();
    expect(service.createNotice).not.toHaveBeenCalled();
  });

  it("affiche l'avertissement d'un congé tardif avec l'article, sans bloquer l'enregistrement", async () => {
    vi.mocked(service.checkNotice).mockResolvedValue(LATE_CHECK);
    monter();
    await userEvent.type(screen.getByLabelText(/Date d'effet demandée/), '2027-06-30');

    expect(await screen.findByText('Congé hors délai : le bail sera reconduit', undefined, OPTS)).toBeInTheDocument();
    expect(await screen.findByText(/CCH art\. 440/, undefined, OPTS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  });

  it('enregistre un congé : createNotice avec les bonnes données puis onSaved', async () => {
    const saved = notice({ reason: 'SERIOUS_LEGITIMATE_REASON' });
    vi.mocked(service.createNotice).mockResolvedValue(saved);
    monter();
    await ouvrirSelect(/^Motif$/);
    fireEvent.click(await screen.findByText('Motif grave et légitime', undefined, OPTS));
    await userEvent.type(screen.getByLabelText(/Date d'effet demandée/), '2027-06-30');
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(service.createNotice).toHaveBeenCalledTimes(1), OPTS);
    expect(service.createNotice).toHaveBeenCalledWith('agence-1', 'bail-1', {
      kind: 'LANDLORD_NOTICE',
      reason: 'SERIOUS_LEGITIMATE_REASON',
      requestedEffectiveDate: '2027-06-30'
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved), OPTS);
    expect(onClose).toHaveBeenCalled();
  });

  it('en édition, la nature est désactivée et updateNotice est appelé', async () => {
    const existing = notice();
    const updated = notice({ reasonDetails: 'Loyers en retard' });
    vi.mocked(service.updateNotice).mockResolvedValue(updated);
    monter({ notice: existing });

    const kind = await screen.findByLabelText(/^Nature$/);
    expect(kind).toBeDisabled();

    await userEvent.type(screen.getByLabelText(/Détail du motif/), 'Loyers en retard');
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(service.updateNotice).toHaveBeenCalledTimes(1), OPTS);
    const [tenantId, id, body] = vi.mocked(service.updateNotice).mock.calls[0];
    expect(tenantId).toBe('agence-1');
    expect(id).toBe('n1');
    expect(body).not.toHaveProperty('kind');
    expect(body).toMatchObject({ reasonDetails: 'Loyers en retard', requestedEffectiveDate: '2027-06-30' });
    expect(service.createNotice).not.toHaveBeenCalled();
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated), OPTS);
  });
});

describe('describeWarning', () => {
  it("cite l'article de la référence légale", () => {
    const text = describeWarning(LATE_CHECK.warnings[0]);
    expect(text).toContain('Congé hors délai');
    expect(text).toContain('31/03/2027');
    expect(text.endsWith('(CCH art. 440)')).toBe(true);
  });

  it('donne un texte générique à un code inconnu, sans article quand il manque', () => {
    expect(describeWarning({ code: 'INCONNU', legalRef: null, params: {} })).toBe("Point d'attention");
    expect(describeWarning({ code: 'SALE_NOT_A_GROUND', legalRef: 'CCH art. 439', params: {} })).toContain(
      'CCH art. 439'
    );
  });
});

describe('NoticeTimeline', () => {
  it('affiche notification, contestation et retrait selon les champs présents', () => {
    render(
      <NoticeTimeline
        notice={notice({
          status: 'WITHDRAWN',
          deliveryMethod: 'BAILIFF',
          notifiedAt: '2027-01-05T09:00:00.000Z',
          contestedAt: '2027-01-20T09:00:00.000Z',
          contestNote: 'Le locataire conteste le motif',
          withdrawnAt: '2027-02-01T09:00:00.000Z',
          withdrawnReason: 'Accord trouvé',
          isLate: true,
          effectiveDate: null
        })}
      />
    );
    expect(screen.getByText('Notifié')).toBeInTheDocument();
    expect(screen.getByText(/Commissaire de justice/)).toBeInTheDocument();
    expect(screen.getByText('Contesté')).toBeInTheDocument();
    expect(screen.getByText('Le locataire conteste le motif')).toBeInTheDocument();
    expect(screen.getByText('Retiré')).toBeInTheDocument();
    expect(screen.getByText('Accord trouvé')).toBeInTheDocument();
    expect(screen.getByText('Tardif')).toBeInTheDocument();
    expect(screen.getByText('Aucune : le bail sera reconduit')).toBeInTheDocument();
  });

  it("n'affiche pas les étapes qui ne sont pas survenues", () => {
    render(<NoticeTimeline notice={notice()} />);
    expect(screen.getByText('Congé créé')).toBeInTheDocument();
    expect(screen.queryByText('Notifié')).not.toBeInTheDocument();
    expect(screen.queryByText('Contesté')).not.toBeInTheDocument();
    expect(screen.queryByText('Retiré')).not.toBeInTheDocument();
    expect(screen.queryByText('Tardif')).not.toBeInTheDocument();
  });
});
