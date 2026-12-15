import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import LeaseEndingSettingsPage from '../../pages/settings/LeaseEndingSettingsPage';
import type { LeaseEndingSettingsData } from '../../services/lease-endings-service';

/** Réglages de fin de bail (spec 053, H5, H15). */

const getLeaseEndingSettings = vi.fn();
const saveLeaseEndingSettings = vi.fn();
const can = vi.fn();

vi.mock('../../services/lease-endings-service', () => ({
  getLeaseEndingSettings: (...a: unknown[]) => getLeaseEndingSettings(...a),
  saveLeaseEndingSettings: (...a: unknown[]) => saveLeaseEndingSettings(...a)
}));

vi.mock('../../hooks/usePermissions', () => ({
  usePermissions: () => ({ ready: true, can: (p: string) => can(p) })
}));

function payload(overrides: Partial<LeaseEndingSettingsData> = {}): LeaseEndingSettingsData {
  return {
    settings: {
      autoTacitRenewal: true,
      alertDaysBefore: [7, 120, 90, 60, 30, 0],
      weeklyOverdueAlert: true,
      noticeDeadlineAlertDays: 15,
      alertTenant: true,
      alertOwner: true,
      weeklyDigestEnabled: true,
      weeklyDigestWeekday: 1,
      retentionYears: 10,
      formalNoticeDays: 8,
      depositRefundAlertDays: 5,
      noticeMonths: {
        HABITATION: { landlord: 3, tenant: 1 },
        PROFESSIONAL: { landlord: 6, tenant: 6 },
        OTHER: { landlord: 3, tenant: 3 }
      }
    },
    isDefault: false,
    warnings: [],
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides
  };
}

function mount() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/settings/fin-de-bail']}>
        <Routes>
          <Route path="/tenant/:tenantId/settings/fin-de-bail" element={<LeaseEndingSettingsPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  can.mockReturnValue(true);
});

describe('Réglages de fin de bail', () => {
  it('charge les réglages, paliers triés en décroissant', async () => {
    getLeaseEndingSettings.mockResolvedValue(payload({ isDefault: true }));
    mount();
    expect(await screen.findByText('Le jour même')).toBeInTheDocument();
    expect(screen.getByText('Valeurs par défaut')).toBeInTheDocument();
    const stages = Array.from(document.querySelectorAll('.ant-tag'))
      .map(n => n.textContent)
      .filter(x => x !== 'Valeurs par défaut');
    expect(stages).toEqual([
      '120 jours avant',
      '90 jours avant',
      '60 jours avant',
      '30 jours avant',
      '7 jours avant',
      'Le jour même'
    ]);
    expect(getLeaseEndingSettings).toHaveBeenCalledWith('agence-1');
  });

  it('est en lecture seule sans RENTAL_LEASES_ARCHIVE', async () => {
    can.mockReturnValue(false);
    getLeaseEndingSettings.mockResolvedValue(payload());
    mount();
    expect(
      await screen.findByText('Seuls les profils qui peuvent clôturer et archiver un bail modifient ces réglages.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enregistrer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ajouter un palier/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Durée de conservation')).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Alerter le locataire' })).toBeDisabled();
  });

  it('envoie l’objet complet à l’enregistrement, avec palier ajouté et retiré', async () => {
    const user = userEvent.setup({ delay: null });
    getLeaseEndingSettings.mockResolvedValue(payload());
    saveLeaseEndingSettings.mockImplementation(async (_t: string, s: unknown) =>
      payload({ settings: s as LeaseEndingSettingsData['settings'] })
    );
    mount();
    await screen.findByText('Le jour même');

    await user.type(screen.getByLabelText('Nouveau palier (jours)'), '45');
    await user.click(screen.getByRole('button', { name: /Ajouter un palier/ }));
    expect(await screen.findByText('45 jours avant')).toBeInTheDocument();

    const tag7 = screen.getByText('7 jours avant').closest('.ant-tag') as HTMLElement;
    await user.click(within(tag7).getByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByText('7 jours avant')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(saveLeaseEndingSettings).toHaveBeenCalledTimes(1));
    expect(saveLeaseEndingSettings).toHaveBeenCalledWith('agence-1', {
      ...payload().settings,
      alertDaysBefore: [120, 90, 60, 45, 30, 0]
    });
  });

  it('refuse un palier en double sans appeler l’API', async () => {
    const user = userEvent.setup({ delay: null });
    getLeaseEndingSettings.mockResolvedValue(payload());
    mount();
    await screen.findByText('Le jour même');
    await user.type(screen.getByLabelText('Nouveau palier (jours)'), '30');
    await user.click(screen.getByRole('button', { name: /Ajouter un palier/ }));
    expect(await screen.findByText('Ce palier existe déjà.')).toBeInTheDocument();
    expect(saveLeaseEndingSettings).not.toHaveBeenCalled();
  });

  it('affiche l’avertissement H5 avec l’article, sans bloquer', async () => {
    getLeaseEndingSettings.mockResolvedValue(
      payload({
        warnings: [
          {
            code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
            legalRef: 'CCH art. 410',
            params: { leaseType: 'HABITATION', party: 'tenant', months: 1, minimumMonths: 3 }
          }
        ]
      })
    );
    mount();
    const item = await screen.findByText(/sous le minimum légal de 3 mois/);
    expect(item).toHaveTextContent('CCH art. 410');
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeEnabled();
  });

  it('affiche une erreur 400 du serveur', async () => {
    const user = userEvent.setup({ delay: null });
    getLeaseEndingSettings.mockResolvedValue(payload());
    saveLeaseEndingSettings.mockRejectedValue({ response: { data: { message: 'Réglages invalides.' } } });
    mount();
    await user.click(await screen.findByRole('button', { name: 'Enregistrer' }));
    expect(await screen.findByText('Réglages invalides.')).toBeInTheDocument();
  });

  it('affiche l’état d’erreur si le chargement échoue', async () => {
    getLeaseEndingSettings.mockRejectedValue(new Error('boom'));
    mount();
    expect(await screen.findByText('Impossible de charger ces données')).toBeInTheDocument();
  });
});
