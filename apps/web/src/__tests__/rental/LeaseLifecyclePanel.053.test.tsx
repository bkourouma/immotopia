import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LeaseLifecyclePanel } from '../../components/rental/LeaseLifecyclePanel';

/** Panneau « Vie du bail » — compléments de la spec 053 (avenant, signature, clés). */

const getLeaseEvents = vi.fn();
const renewLease = vi.fn();
const terminateLease = vi.fn();
const getFinalSettlement = vi.fn();

vi.mock('../../services/lease-lifecycle-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/lease-lifecycle-service')>();
  return {
    ...actual,
    getLeaseEvents: (...a: unknown[]) => getLeaseEvents(...a),
    renewLease: (...a: unknown[]) => renewLease(...a),
    terminateLease: (...a: unknown[]) => terminateLease(...a),
    getFinalSettlement: (...a: unknown[]) => getFinalSettlement(...a)
  };
});

const lease = {
  status: 'ACTIVE',
  startDate: '2025-01-01',
  endDate: '2027-08-31',
  rentAmount: 150000,
  serviceChargeAmount: 10000,
  moveOutDate: null,
  terminated: false
};

function mount() {
  return render(
    <AntApp>
      <LeaseLifecyclePanel tenantId="agence-1" leaseId="bail-1" />
    </AntApp>
  );
}

async function openRenewal(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Renouveler/ }));
  const champ = await screen.findByLabelText('Nouvelle date de fin');
  fireEvent.change(champ, { target: { value: '31/08/2028' } });
  fireEvent.keyDown(champ, { key: 'Enter', code: 'Enter' });
}

beforeEach(() => {
  vi.clearAllMocks();
  getLeaseEvents.mockResolvedValue({ lease, events: [] });
});

describe('Renouvellement complété', () => {
  it('envoie generateAddendum et sendForSignature ; la signature est désactivée sans avenant', async () => {
    const user = userEvent.setup({ delay: null });
    renewLease.mockResolvedValue({
      renewal: { id: 'e1' },
      revision: null,
      addendumDocumentId: 'doc-1',
      signatureRequestId: 'sig-1'
    });
    mount();
    await openRenewal(user);

    const signature = screen.getByRole('checkbox', { name: 'Envoyer en signature électronique' });
    expect(signature).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: 'Générer l’avenant de renouvellement' }));
    expect(signature).toBeEnabled();
    await user.click(signature);

    await user.click(screen.getByRole('button', { name: 'Renouveler' }));
    await waitFor(() => expect(renewLease).toHaveBeenCalledTimes(1));
    expect(renewLease).toHaveBeenCalledWith(
      'agence-1',
      'bail-1',
      expect.objectContaining({ newEndDate: '2028-08-31', generateAddendum: true, sendForSignature: true })
    );
    expect(await screen.findByText('L’avenant a été envoyé en signature électronique.')).toBeInTheDocument();
  });

  it('avertit quand l’avenant demandé n’a pas pu être généré', async () => {
    const user = userEvent.setup({ delay: null });
    renewLease.mockResolvedValue({
      renewal: { id: 'e1' },
      revision: null,
      addendumDocumentId: null,
      signatureRequestId: null
    });
    mount();
    await openRenewal(user);
    await user.click(screen.getByRole('checkbox', { name: 'Générer l’avenant de renouvellement' }));
    await user.click(screen.getByRole('button', { name: 'Renouveler' }));
    expect(
      await screen.findByText("Le renouvellement est enregistré, mais l'avenant n'a pas pu être généré.")
    ).toBeInTheDocument();
  });

  it('n’envoie aucun champ d’avenant quand la case reste décochée', async () => {
    const user = userEvent.setup({ delay: null });
    renewLease.mockResolvedValue({ renewal: { id: 'e1' }, revision: null });
    mount();
    await openRenewal(user);
    await user.click(screen.getByRole('button', { name: 'Renouveler' }));
    await waitFor(() => expect(renewLease).toHaveBeenCalledTimes(1));
    const body = renewLease.mock.calls[0]![2];
    expect(body).not.toHaveProperty('generateAddendum');
    expect(body).not.toHaveProperty('sendForSignature');
    expect(screen.queryByText(/n'a pas pu être généré/)).not.toBeInTheDocument();
  });
});

describe('Résiliation : remise des clés', () => {
  it('affiche l’aide et envoie keysReturnedAt en ISO', async () => {
    const user = userEvent.setup({ delay: null });
    terminateLease.mockResolvedValue({});
    mount();
    await user.click(await screen.findByRole('button', { name: /Résilier le bail/ }));

    expect(await screen.findByText("Le bien ne redevient disponible qu'à la remise des clés.")).toBeInTheDocument();

    const pick = (label: string, value: string) => {
      const champ = screen.getByLabelText(label);
      fireEvent.change(champ, { target: { value } });
      fireEvent.keyDown(champ, { key: 'Enter', code: 'Enter' });
    };
    pick('Date de préavis', '30/09/2026');
    pick('Date de fin', '31/12/2026');
    pick('Clés restituées le', '31/12/2026 10:30');
    fireEvent.mouseDown(screen.getByLabelText('À l’initiative de'));
    fireEvent.click(await screen.findByText('Locataire'));

    await user.click(screen.getByRole('button', { name: 'Résilier' }));
    const confirmation = (await screen.findAllByRole('dialog')).find(d => d.textContent?.includes('définitive'));
    await user.click(within(confirmation!).getByRole('button', { name: 'Résilier' }));

    await waitFor(() => expect(terminateLease).toHaveBeenCalledTimes(1));
    const body = terminateLease.mock.calls[0]![2];
    expect(body.keysReturnedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(new Date(body.keysReturnedAt).getTime()).toBe(new Date(2026, 11, 31, 10, 30).getTime());
  });
});
