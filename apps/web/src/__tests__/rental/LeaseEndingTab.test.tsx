import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { LeaseEndingTab } from '../../components/rental/lease-endings/LeaseEndingTab';
import type { LeaseEndingTerms } from '../../services/lease-endings-service';

const getTerms = vi.hoisted(() => vi.fn());
const updateTerms = vi.hoisted(() => vi.fn());

vi.mock('../../services/lease-endings-service', () => ({
  getLeaseEndingTerms: (...a: unknown[]) => getTerms(...a),
  updateLeaseEndingTerms: (...a: unknown[]) => updateTerms(...a)
}));

function terms(overrides: Partial<LeaseEndingTerms> = {}): LeaseEndingTerms {
  return {
    leaseId: 'l1',
    leaseType: 'PROFESSIONAL',
    durationMonths: 36,
    openEnded: false,
    renewalMode: 'EXPRESS_AGREEMENT',
    renewalTermMonths: 12,
    landlordNoticeMonths: null,
    tenantNoticeMonths: null,
    effectiveLandlordNoticeMonths: 6,
    effectiveTenantNoticeMonths: 3,
    terminationClause: false,
    operationStartDate: null,
    computed: {
      daysRemaining: 45,
      noticeDeadline: '2027-01-31',
      renewalRequestDeadline: '2027-02-15',
      landlordResponseDeadline: '2027-03-15',
      renewalsCount: 2,
      situation: 'UPCOMING',
      expectedAction: { code: 'NOTIFY_NOTICE_BEFORE', deadline: '2027-01-31', overdue: false },
      keysReturnedAt: null,
      holdingOver: false
    },
    ownerInstruction: { value: 'RENEW', forEndDate: '2027-03-31', at: '2026-12-01T00:00:00Z', note: 'Garder' },
    warnings: [
      {
        code: 'RENEWAL_TERM_BELOW_LEGAL_MINIMUM',
        legalRef: 'OHADA art. 123',
        params: { months: 12, minimumMonths: 36 }
      }
    ],
    referenceVersion: '2026-12-14',
    ...overrides
  };
}

function monter(readOnly = false) {
  return render(
    <AntApp>
      <LeaseEndingTab tenantId="t1" leaseId="l1" readOnly={readOnly} />
    </AntApp>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getTerms.mockResolvedValue(terms());
});

describe('LeaseEndingTab', () => {
  it('affiche le calculé, l’instruction et l’avertissement H5 avec l’article', async () => {
    monter();
    expect(await screen.findByText('Dans 45 jours')).toBeInTheDocument();
    expect(screen.getByText('Échéance à venir')).toBeInTheDocument();
    expect(screen.getByText(/Notifier le congé avant le/)).toBeInTheDocument();
    expect(screen.getByText('Date limite de demande de renouvellement')).toBeInTheDocument();
    expect(screen.getAllByText('Garder').length).toBeGreaterThan(0);
    expect(screen.getByText(/OHADA art\. 123/)).toBeInTheDocument();
    expect(screen.getByText('2026-12-14')).toBeInTheDocument();
  });

  it('enregistre seulement les champs modifiés puis recharge les données', async () => {
    updateTerms.mockResolvedValue(terms({ renewalTermMonths: 36, warnings: [] }));
    monter();
    await screen.findByText('Dans 45 jours');
    const bouton = screen.getByRole('button', { name: /Enregistrer/ });
    expect(bouton).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Durée de chaque reconduction (mois)'), { target: { value: '36' } });
    fireEvent.click(bouton);
    await waitFor(() => expect(updateTerms).toHaveBeenCalledWith('t1', 'l1', { renewalTermMonths: 36 }));
    await waitFor(() => expect(screen.queryByText(/OHADA art\. 123/)).not.toBeInTheDocument());
  });

  it('envoie l’instruction du propriétaire avec sa note', async () => {
    updateTerms.mockResolvedValue(terms());
    monter();
    await screen.findByText('Dans 45 jours');
    fireEvent.click(screen.getByLabelText('Reprendre'));
    fireEvent.click(screen.getByRole('button', { name: /Enregistrer/ }));
    await waitFor(() =>
      expect(updateTerms).toHaveBeenCalledWith('t1', 'l1', { ownerInstruction: { value: 'REPOSSESS', note: 'Garder' } })
    );
  });

  it('est en lecture seule : champs et bouton désactivés', async () => {
    monter(true);
    await screen.findByText('Dans 45 jours');
    expect(screen.getByRole('button', { name: /Enregistrer/ })).toBeDisabled();
    expect(screen.getByLabelText('Durée (mois)')).toBeDisabled();
    expect(screen.getByLabelText('Reprendre')).toBeDisabled();
  });

  it('propose de réessayer en cas d’erreur de chargement', async () => {
    getTerms.mockRejectedValueOnce(new Error('Panne'));
    monter();
    expect(await screen.findByText('Panne')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });
});
