import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { OccupancyIndemnityCard } from '../../components/rental/lease-endings/OccupancyIndemnityCard';
import * as legal from '../../services/legal-cases-service';
import * as rental from '../../services/rental-service';

/** Indemnité d'occupation (spec 053, H9) : activation manuelle sur bail terminé. */

let permissions: Set<string> | null = null;

vi.mock('../../services/legal-cases-service', () => ({
  enableOccupancyIndemnity: vi.fn(),
  stopOccupancyIndemnity: vi.fn()
}));
vi.mock('../../services/rental-service', () => ({ getLease: vi.fn() }));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));

const OPTS = { timeout: 8000 };

function bail(over: Record<string, unknown> = {}) {
  return {
    data: { id: 'bail-1', status: 'ENDED', rent_amount: 150000, currency: 'XOF', keys_returned_at: null, ...over }
  };
}

function monter(readOnly = false) {
  return render(
    <AntApp>
      <MemoryRouter>
        <OccupancyIndemnityCard tenantId="agence-1" leaseId="bail-1" readOnly={readOnly} />
      </MemoryRouter>
    </AntApp>
  );
}

const result = {
  enabledAt: '2026-12-01T10:00:00.000Z',
  amount: '150000.00',
  stoppedAt: null,
  generatedInstallmentIds: ['i1', 'i2']
};

beforeEach(() => {
  vi.resetAllMocks();
  permissions = null;
  vi.mocked(rental.getLease).mockResolvedValue(bail() as never);
  vi.mocked(legal.enableOccupancyIndemnity).mockResolvedValue(result);
  vi.mocked(legal.stopOccupancyIndemnity).mockResolvedValue({ ...result, stoppedAt: '2026-12-20' });
});

describe('OccupancyIndemnityCard', () => {
  it('bail non terminé : explication, aucune action', async () => {
    vi.mocked(rental.getLease).mockResolvedValue(bail({ status: 'ACTIVE' }) as never);
    monter();
    expect(await screen.findByText(/ne s'applique qu'à un bail terminé/, {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('clés rendues : explication, aucune action', async () => {
    vi.mocked(rental.getLease).mockResolvedValue(bail({ keys_returned_at: '2026-12-02' }) as never);
    monter();
    expect(await screen.findByText(/Les clés ont été rendues/, {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it("ne préremplit pas le montant et n'envoie que le départ saisi : l'API applique son défaut", async () => {
    const user = userEvent.setup();
    monter();
    await user.click(await screen.findByRole('button', { name: "Activer l'indemnité d'occupation" }, OPTS));
    const dialog = await screen.findByRole('dialog');
    const montant = within(dialog).getByLabelText(/Montant mensuel/);
    expect(montant).toHaveValue('');
    expect(within(dialog).getAllByText('Loyer hors charges à la fin du bail').length).toBeGreaterThan(0);
    await user.click(within(dialog).getByRole('button', { name: 'Activer' }));
    await waitFor(() => expect(legal.enableOccupancyIndemnity).toHaveBeenCalled(), OPTS);
    expect(legal.enableOccupancyIndemnity).toHaveBeenCalledWith('agence-1', 'bail-1', {});
    expect(await screen.findByText('Échéances générées', {}, OPTS)).toBeInTheDocument();
  });

  it('envoie le montant en chaîne décimale quand il est saisi', async () => {
    const user = userEvent.setup();
    monter();
    await user.click(await screen.findByRole('button', { name: "Activer l'indemnité d'occupation" }, OPTS));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Montant mensuel/), '90000,5');
    await user.click(within(dialog).getByRole('button', { name: 'Activer' }));
    await waitFor(() => expect(legal.enableOccupancyIndemnity).toHaveBeenCalled(), OPTS);
    expect(legal.enableOccupancyIndemnity).toHaveBeenCalledWith('agence-1', 'bail-1', { amount: '90000.5' });
  });

  it("l'arrêt demande confirmation", async () => {
    const user = userEvent.setup();
    monter();
    await user.click(await screen.findByRole('button', { name: "Arrêter l'indemnité d'occupation" }, OPTS));
    expect(legal.stopOccupancyIndemnity).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Oui, arrêter' }));
    await waitFor(() => expect(legal.stopOccupancyIndemnity).toHaveBeenCalledWith('agence-1', 'bail-1'), OPTS);
  });

  it('désactivée en lecture seule', async () => {
    monter(true);
    expect(await screen.findByRole('button', { name: "Activer l'indemnité d'occupation" }, OPTS)).toBeDisabled();
    expect(screen.getByRole('button', { name: "Arrêter l'indemnité d'occupation" })).toBeDisabled();
  });
  it("bail relu avec indemnité active : montant et bouton d'arrêt, sans bouton d'activation", async () => {
    vi.mocked(rental.getLease).mockResolvedValue(
      bail({ occupancy_indemnity_enabled_at: '2026-12-01', occupancy_indemnity_amount: '80000' }) as never
    );
    monter();
    expect(await screen.findByRole('button', { name: "Arrêter l'indemnité d'occupation" }, OPTS)).toBeEnabled();
    expect(screen.queryByRole('button', { name: "Activer l'indemnité d'occupation" })).toBeNull();
    expect(screen.getByText(/80\s?000/)).toBeInTheDocument();
  });

  it("bail relu avec indemnité arrêtée : mention de l'arrêt", async () => {
    vi.mocked(rental.getLease).mockResolvedValue(
      bail({
        occupancy_indemnity_enabled_at: '2026-12-01',
        occupancy_indemnity_amount: 80000,
        occupancy_indemnity_stopped_at: '2026-12-20'
      }) as never
    );
    monter();
    expect(await screen.findByText(/L'indemnité est arrêtée/, {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Arrêter l'indemnité d'occupation" })).toBeNull();
  });

  it("bail jamais activé : bouton d'activation", async () => {
    monter();
    expect(await screen.findByRole('button', { name: "Activer l'indemnité d'occupation" }, OPTS)).toBeEnabled();
    expect(screen.queryByText('Activée le')).toBeNull();
  });

  it("périodes non facturées : alerte avec la liste après l'activation", async () => {
    vi.mocked(legal.enableOccupancyIndemnity).mockResolvedValue({
      ...result,
      unbilledPeriods: [{ periodFrom: '2026-12-01', periodTo: '2026-12-31', amount: '12345.00' }]
    });
    const user = userEvent.setup();
    monter();
    await user.click(await screen.findByRole('button', { name: "Activer l'indemnité d'occupation" }, OPTS));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Activer' }));
    expect(
      await screen.findByText(
        "Des périodes n'ont pas été facturées automatiquement et sont à facturer à la main.",
        {},
        OPTS
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/du 01\/12\/2026 au 31\/12\/2026 : /)).toBeInTheDocument();
  });
});
