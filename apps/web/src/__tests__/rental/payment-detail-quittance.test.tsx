import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { PaymentDetailPage } from '../../pages/rental/PaymentDetailPage';

/**
 * Fiche d'un paiement : action « quittance » dans l'en-tête et numéro de la quittance
 * dans « Informations financières ».
 */

const getPayment = vi.fn();
const generatePaymentReceipt = vi.fn();
const downloadDocument = vi.fn();
const saveBlob = vi.fn();
let permissions: Set<string> | null = null;

vi.mock('../../services/rental-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/rental-service')>();
  return {
    ...actual,
    getPayment: (...a: unknown[]) => getPayment(...a),
    generatePaymentReceipt: (...a: unknown[]) => generatePaymentReceipt(...a),
    downloadDocument: (...a: unknown[]) => downloadDocument(...a)
  };
});
vi.mock('../../utils/save-blob', () => ({ saveBlob: (...a: unknown[]) => saveBlob(...a) }));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set<string>(), permissions, ready: true })
}));
vi.mock('../../components/rental/AllocatePaymentForm', () => ({ AllocatePaymentForm: () => null }));

const DELAI = { timeout: 8000 };

function paiement(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay-12345678',
    tenant_id: 'agence-1',
    lease_id: 'bail-1',
    amount: 300_000,
    currency: 'XOF',
    method: 'CASH',
    status: 'SUCCESS',
    initiated_at: '2026-05-06T09:30:00.000Z',
    succeeded_at: '2026-05-06T09:30:00.000Z',
    allocations: [],
    depositMovements: [],
    created_at: '',
    updated_at: '',
    ...overrides
  };
}

const QUITTANCE = { id: 'doc-1', document_number: 'RCU-202612-0001', issued_at: '2026-05-07T10:00:00.000Z' };

function afficher() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/rental/payments/pay-12345678']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/payments/:paymentId" element={<PaymentDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  getPayment.mockReset();
  generatePaymentReceipt.mockReset();
  downloadDocument.mockReset();
  saveBlob.mockReset();
  permissions = null;
  downloadDocument.mockResolvedValue({ blob: new Blob(['pdf']), filename: 'RCU-202612-0001.pdf' });
});

describe('Fiche paiement — quittance', () => {
  it('génère la quittance, la télécharge puis recharge la fiche avec son numéro', async () => {
    const user = userEvent.setup();
    getPayment
      .mockResolvedValueOnce({ success: true, data: paiement({ receipt: null }) })
      .mockResolvedValueOnce({ success: true, data: paiement({ receipt: QUITTANCE }) });
    generatePaymentReceipt.mockResolvedValue({
      success: true,
      created: true,
      data: { id: 'doc-1', document_number: 'RCU-202612-0001' }
    });
    afficher();

    await user.click(await screen.findByRole('button', { name: /Générer la quittance/ }, DELAI));

    await waitFor(() => expect(generatePaymentReceipt).toHaveBeenCalledWith('agence-1', 'pay-12345678'));
    await waitFor(() => expect(downloadDocument).toHaveBeenCalledWith('agence-1', 'doc-1', 'RCU-202612-0001'));
    await waitFor(() => expect(saveBlob).toHaveBeenCalled());
    await waitFor(() => expect(getPayment).toHaveBeenCalledTimes(2), DELAI);

    const etiquette = await screen.findByText('Quittance de loyer', {}, DELAI);
    const ligne = etiquette.closest('tr') as HTMLElement;
    expect(ligne).toHaveTextContent('Quittance de loyer');
    expect(ligne).toHaveTextContent('RCU-202612-0001');
    expect(await screen.findByRole('button', { name: /Télécharger la quittance/ }, DELAI)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Générer la quittance/ })).not.toBeInTheDocument();
  });

  it('affiche le numéro et propose le téléchargement quand la quittance existe', async () => {
    const user = userEvent.setup();
    getPayment.mockResolvedValue({ success: true, data: paiement({ receipt: QUITTANCE }) });
    afficher();

    expect(await screen.findByText(/RCU-202612-0001/, {}, DELAI)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Télécharger la quittance/ }));
    await waitFor(() => expect(downloadDocument).toHaveBeenCalledWith('agence-1', 'doc-1', 'RCU-202612-0001'));
    expect(generatePaymentReceipt).not.toHaveBeenCalled();
  });

  it('écrit « Émise » quand la quittance n’a pas de numéro', async () => {
    getPayment.mockResolvedValue({
      success: true,
      data: paiement({ receipt: { id: 'doc-2', document_number: null, issued_at: null } })
    });
    afficher();
    expect(await screen.findByText('Émise', {}, DELAI)).toBeInTheDocument();
  });

  it.each(['PENDING', 'CANCELED'])('ne propose rien pour un paiement %s', async status => {
    getPayment.mockResolvedValue({ success: true, data: paiement({ status, receipt: null }) });
    afficher();
    await screen.findByText('Informations financières', {}, DELAI);
    expect(screen.queryByRole('button', { name: /quittance/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Quittance de loyer')).not.toBeInTheDocument();
  });

  it('ne propose pas la génération sans le droit RENTAL_DOCUMENTS_GENERATE', async () => {
    permissions = new Set(['RENTAL_PAYMENTS_VIEW']);
    getPayment.mockResolvedValue({ success: true, data: paiement({ receipt: null }) });
    afficher();
    await screen.findByText('Informations financières', {}, DELAI);
    expect(screen.queryByRole('button', { name: /Générer la quittance/ })).not.toBeInTheDocument();
  });

  it('la confirmation d’annulation annonce l’annulation de la quittance quand le paiement en a une', async () => {
    const user = userEvent.setup();
    getPayment.mockResolvedValue({ success: true, data: paiement({ receipt: QUITTANCE }) });
    afficher();
    await screen.findByText('Informations financières', {}, DELAI);

    await user.click(screen.getByRole('combobox', { name: 'Statut' }));
    await user.click(await screen.findByTitle('Annulé'));

    // antd rend le titre deux fois (en-tête du dialogue et titre de confirmation).
    expect((await screen.findAllByText('Annuler ce paiement ?', {}, DELAI)).length).toBeGreaterThan(0);
    expect(
      screen.getByText('La quittance RCU-202612-0001 de ce paiement sera annulée définitivement.')
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Les affectations aux échéances et la collecte du dépôt de garantie rattachées à ce paiement seront défaites.'
      )
    ).toBeInTheDocument();
  });

  it('la confirmation d’annulation sans numéro de quittance emploie la phrase sans numéro', async () => {
    const user = userEvent.setup();
    getPayment.mockResolvedValue({
      success: true,
      data: paiement({ receipt: { id: 'doc-2', document_number: null, issued_at: null } })
    });
    afficher();
    await screen.findByText('Informations financières', {}, DELAI);

    await user.click(screen.getByRole('combobox', { name: 'Statut' }));
    await user.click(await screen.findByTitle('Annulé'));

    expect(
      await screen.findByText('La quittance de ce paiement sera annulée définitivement.', {}, DELAI)
    ).toBeInTheDocument();
  });

  it('sans quittance, la confirmation d’annulation ne mentionne pas de quittance', async () => {
    const user = userEvent.setup();
    getPayment.mockResolvedValue({ success: true, data: paiement({ receipt: null }) });
    afficher();
    await screen.findByText('Informations financières', {}, DELAI);

    await user.click(screen.getByRole('combobox', { name: 'Statut' }));
    await user.click(await screen.findByTitle('Annulé'));

    expect((await screen.findAllByText('Annuler ce paiement ?', {}, DELAI)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/sera annulée définitivement/)).not.toBeInTheDocument();
  });

  it('affiche le message du refus de l’API tel quel', async () => {
    const user = userEvent.setup();
    getPayment.mockResolvedValue({ success: true, data: paiement({ receipt: null }) });
    generatePaymentReceipt.mockRejectedValue(
      Object.assign(new Error('x'), {
        response: { status: 400, data: { success: false, message: 'Aucun modèle de quittance actif.' } }
      })
    );
    afficher();
    await user.click(await screen.findByRole('button', { name: /Générer la quittance/ }, DELAI));
    expect(await screen.findByText('Aucun modèle de quittance actif.', {}, DELAI)).toBeInTheDocument();
    expect(downloadDocument).not.toHaveBeenCalled();
    expect(getPayment).toHaveBeenCalledTimes(1);
  });
});
