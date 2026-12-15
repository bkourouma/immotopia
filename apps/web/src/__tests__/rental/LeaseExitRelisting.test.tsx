import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LeaseExitTab } from '../../components/rental/lease-endings/LeaseExitTab';
import * as exitService from '../../services/lease-exit-service';
import type { KeysHandoverInput, LeaseExitDossier } from '../../services/lease-exit-service';

/** Spec 053, raccord 16 : bien non remis en disponibilité après la remise des clés. */

vi.mock('../../services/lease-exit-service', () => ({
  getLeaseExit: vi.fn(),
  openLeaseExit: vi.fn(),
  completeExit: vi.fn(),
  cancelExit: vi.fn(),
  listExits: vi.fn(),
  recordKeysHandover: vi.fn()
}));

// Une carte factice rejoue ce que fait la modale : elle appelle onChanged avec la réponse de la remise des clés.
let handoverResult: unknown = null;
vi.mock('../../components/rental/lease-endings/ExitStepCard', () => ({
  ExitStepCard: (props: { step: { code: string }; onChanged: (exit: unknown) => void }) =>
    props.step.code === 'KEYS_HANDOVER' ? (
      <button type="button" onClick={() => props.onChanged(handoverResult)}>
        simuler-remise
      </button>
    ) : null,
  default: () => null
}));

const OPTS = { timeout: 8000 };

const INPUT: KeysHandoverInput = {
  keysReturnedAt: '2026-12-10T09:30:00.000Z',
  keysCount: 3,
  meters: { water: '1234' },
  tenantNewAddress: 'Cocody, Abidjan'
};

function dossier(over: Record<string, unknown> = {}): LeaseExitDossier {
  return {
    id: 'exit-1',
    lease: {} as LeaseExitDossier['lease'],
    reason: 'TENANT_NOTICE',
    status: 'OPEN',
    plannedDepartureDate: null,
    keysReturnedAt: '2026-12-10T09:30:00.000Z',
    keysCount: 3,
    meters: null,
    tenantNewAddress: null,
    depositRefundDeadline: null,
    depositRefundDaysLeft: null,
    provisionalStatement: { depositHeld: '0', currency: 'XOF' },
    steps: [{ id: 's1', code: 'KEYS_HANDOVER', position: 1, status: 'DONE', documents: [] }],
    ...over
  } as unknown as LeaseExitDossier;
}

const FAILED_TEXT = "Le bien n'a pas pu être remis en disponibilité.";

function tab(readOnly = false) {
  return render(
    <AntApp>
      <LeaseExitTab tenantId="t1" leaseId="l1" readOnly={readOnly} />
    </AntApp>
  );
}

async function simulate(readOnly = false, status = 'FAILED') {
  handoverResult = {
    ...dossier(),
    propertyRelisting: { status },
    keysHandoverInput: status === 'FAILED' ? INPUT : undefined
  };
  vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier());
  const user = userEvent.setup();
  tab(readOnly);
  await user.click(await screen.findByRole('button', { name: 'simuler-remise' }, OPTS));
  return user;
}

describe('LeaseExitTab : remise en disponibilité du bien', () => {
  beforeEach(() => vi.resetAllMocks());

  it('affiche l’alerte et le bouton Réessayer quand la remise en disponibilité a échoué', async () => {
    await simulate();
    expect(await screen.findByText(FAILED_TEXT, {}, OPTS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Réessayer/ })).toBeEnabled();
  });

  it('rejoue la remise des clés avec exactement les mêmes données', async () => {
    const user = await simulate();
    vi.mocked(exitService.recordKeysHandover).mockResolvedValue({
      ...dossier(),
      propertyRelisting: { status: 'AVAILABLE_SET' }
    });
    await user.click(await screen.findByRole('button', { name: /Réessayer/ }, OPTS));
    await waitFor(() => expect(exitService.recordKeysHandover).toHaveBeenCalledTimes(1), OPTS);
    expect(exitService.recordKeysHandover).toHaveBeenCalledWith('t1', 'exit-1', INPUT);
  });

  it('retire l’alerte quand le rejeu réussit', async () => {
    const user = await simulate();
    vi.mocked(exitService.recordKeysHandover).mockResolvedValue({
      ...dossier(),
      propertyRelisting: { status: 'AVAILABLE_SET' }
    });
    await user.click(await screen.findByRole('button', { name: /Réessayer/ }, OPTS));
    await waitFor(() => expect(screen.queryByText(FAILED_TEXT)).not.toBeInTheDocument(), OPTS);
  });

  it('garde l’alerte (et les mêmes données) quand le rejeu échoue encore', async () => {
    const user = await simulate();
    vi.mocked(exitService.recordKeysHandover).mockResolvedValue({
      ...dossier(),
      propertyRelisting: { status: 'FAILED', reason: 'Indisponible' }
    });
    await user.click(await screen.findByRole('button', { name: /Réessayer/ }, OPTS));
    await waitFor(() => expect(exitService.recordKeysHandover).toHaveBeenCalledTimes(1), OPTS);
    expect(await screen.findByText(FAILED_TEXT)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: /Réessayer/ }, OPTS));
    await waitFor(() => expect(exitService.recordKeysHandover).toHaveBeenCalledTimes(2), OPTS);
    expect(vi.mocked(exitService.recordKeysHandover).mock.calls[1][2]).toEqual(INPUT);
  });

  it('garde l’alerte sur une erreur réseau', async () => {
    const user = await simulate();
    vi.mocked(exitService.recordKeysHandover).mockRejectedValue(new Error('réseau'));
    await user.click(await screen.findByRole('button', { name: /Réessayer/ }, OPTS));
    await waitFor(() => expect(exitService.recordKeysHandover).toHaveBeenCalled(), OPTS);
    expect(await screen.findByText(FAILED_TEXT)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Réessayer/ }, OPTS)).toBeEnabled();
  });

  it('n’affiche aucune alerte pour le statut AVAILABLE_SET', async () => {
    await simulate(false, 'AVAILABLE_SET');
    await waitFor(() => expect(screen.getByRole('button', { name: 'simuler-remise' })).toBeInTheDocument(), OPTS);
    expect(screen.queryByText(FAILED_TEXT)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Réessayer/ })).not.toBeInTheDocument();
  });

  it('n’affiche aucune alerte pour un statut SKIPPED_*', async () => {
    await simulate(false, 'SKIPPED_OTHER_ACTIVE_LEASE');
    expect(screen.queryByText(FAILED_TEXT)).not.toBeInTheDocument();
  });

  it('en lecture seule, l’alerte n’offre pas le bouton Réessayer', async () => {
    await simulate(true);
    expect(await screen.findByText(FAILED_TEXT, {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Réessayer/ })).not.toBeInTheDocument();
  });
});
