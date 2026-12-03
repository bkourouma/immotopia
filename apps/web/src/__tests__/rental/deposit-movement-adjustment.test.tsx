import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { DepositMovementForm } from '../../components/rental/DepositMovementForm';

/** Ajustement d'un dépôt : note obligatoire (10 caractères), refus serveur affiché. */

vi.mock('../../services/rental-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/rental-service')>();
  return { ...actual, listPayments: vi.fn().mockResolvedValue({ success: true, data: [] }) };
});
vi.mock('../../components/finance/TreasuryAccountSelector', () => ({
  TreasuryAccountSelector: () => <div>compte</div>
}));

const OPTS = { timeout: 8000 };

beforeEach(() => vi.clearAllMocks());

async function monter(onSubmit: (data: never) => Promise<void>) {
  render(
    <AntApp>
      <DepositMovementForm
        tenantId="agence-1"
        leaseId="bail-1"
        deposit={{ id: 'd1', target_amount: 800000 } as never}
        onSubmit={onSubmit as never}
      />
    </AntApp>
  );
  // Type COLLECT par défaut : deux listes (type, paiement). La première est le type.
  await userEvent.click((await screen.findAllByRole('combobox', {}, OPTS))[0]);
  await userEvent.click(await screen.findByText('Ajustement', {}, OPTS));
  await userEvent.type(await screen.findByLabelText('Montant'), '1000');
}

describe('DepositMovementForm — ajustement', () => {
  it('refuse une note de moins de 10 caractères', async () => {
    const onSubmit = vi.fn();
    await monter(onSubmit);
    await userEvent.type(screen.getByLabelText('Note'), 'court');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(
      await screen.findByText("Une note d'au moins 10 caractères est obligatoire pour un ajustement", {}, OPTS)
    ).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('envoie l’ajustement avec une note suffisante', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    await monter(onSubmit);
    await userEvent.type(screen.getByLabelText('Note'), 'Correction de saisie validée');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1), OPTS);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ type: 'ADJUSTMENT', note: 'Correction de saisie validée' });
  });

  it('affiche le refus du serveur (403)', async () => {
    const onSubmit = vi.fn().mockRejectedValue({
      response: {
        status: 403,
        data: { message: "Seul un administrateur de l'agence peut ajuster un dépôt de garantie" }
      }
    });
    await monter(onSubmit);
    await userEvent.type(screen.getByLabelText('Note'), 'Correction de saisie validée');
    await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

    expect(
      await screen.findByText("Seul un administrateur de l'agence peut ajuster un dépôt de garantie", {}, OPTS)
    ).toBeInTheDocument();
  });
});
