import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { InstallmentDetailPage } from '../../pages/rental/InstallmentDetailPage';

/** Détail d'une échéance : bouton « Quittance de loyer » sur chaque paiement affecté réussi. */

const getInstallment = vi.fn();
const generatePaymentReceipt = vi.fn();
const downloadDocument = vi.fn();
const saveBlob = vi.fn();
let permissions: Set<string> | null = null;
// Vrai : on monte le VRAI useMyMenuAccess (lecture via getMyMenuAccess mocké) au lieu de la doublure.
let vraiHook = false;
const getMyMenuAccess = vi.fn();

vi.mock('../../services/rental-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/rental-service')>();
  return {
    ...actual,
    getInstallment: (...a: unknown[]) => getInstallment(...a),
    generatePaymentReceipt: (...a: unknown[]) => generatePaymentReceipt(...a),
    downloadDocument: (...a: unknown[]) => downloadDocument(...a)
  };
});
vi.mock('../../utils/save-blob', () => ({ saveBlob: (...a: unknown[]) => saveBlob(...a) }));
vi.mock('../../hooks/useMenuAccess', async importOriginal => {
  const actual = await importOriginal<typeof import('../../hooks/useMenuAccess')>();
  return {
    ...actual,
    // Le nombre de lignes ne change pas entre deux rendus d'un même test : l'ordre des hooks reste stable.
    useMyMenuAccess: (tenantId?: string | null) =>
      vraiHook ? actual.useMyMenuAccess(tenantId) : { disabled: new Set<string>(), permissions, ready: true }
  };
});
vi.mock('../../services/role-menu-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/role-menu-service')>();
  return { ...actual, getMyMenuAccess: (...a: unknown[]) => getMyMenuAccess(...a) };
});
vi.mock('../../components/rental/InstallmentPaymentLinksPanel', () => ({
  InstallmentPaymentLinksPanel: () => <div>liens de paiement</div>
}));
vi.mock('../../components/rental/reminders/InstallmentReminderButton', () => ({
  InstallmentReminderButton: () => null
}));
vi.mock('../../components/rental/reminders/InstallmentRemindersHistoryPanel', () => ({
  InstallmentRemindersHistoryPanel: () => <div>historique des rappels</div>
}));

const DELAI = { timeout: 8000 };

function affectation(index: number, status: string) {
  return {
    id: `aff-${index}`,
    amount: 50_000,
    currency: 'XOF',
    created_at: '2026-09-02T12:00:00.000Z',
    payment: {
      id: `pay-${index}`,
      method: 'CASH',
      status,
      currency: 'XOF',
      initiated_at: '2026-09-02T12:00:00.000Z',
      succeeded_at: '2026-09-02T12:00:00.000Z'
    }
  };
}

function echeance(status: string, nombre = 1) {
  return {
    id: 'ech-1',
    tenant_id: 'agence-1',
    lease_id: 'bail-1',
    period_month: 9,
    period_year: 2026,
    due_date: '2026-09-05T12:00:00.000Z',
    status: 'PAID',
    amount_rent: 150_000,
    amount_service: 0,
    amount_other_fees: 0,
    penalty_amount: 0,
    amount_paid: 150_000,
    currency: 'XOF',
    created_at: '2026-08-01T12:00:00.000Z',
    updated_at: '2026-08-01T12:00:00.000Z',
    payments: Array.from({ length: nombre }, (_, k) => affectation(k + 1, status))
  };
}

function afficher() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/rental/installments/ech-1']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/installments/:installmentId" element={<InstallmentDetailPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  getInstallment.mockReset();
  generatePaymentReceipt.mockReset();
  downloadDocument.mockReset();
  saveBlob.mockReset();
  permissions = null;
  vraiHook = false;
  getMyMenuAccess.mockReset();
  downloadDocument.mockResolvedValue({ blob: new Blob(['pdf']), filename: 'RCU-202612-0001.pdf' });
});

describe('Détail d’une échéance — quittance', () => {
  it('génère puis télécharge la quittance du paiement affecté', async () => {
    const user = userEvent.setup();
    getInstallment.mockResolvedValue({ success: true, data: echeance('SUCCESS') });
    generatePaymentReceipt.mockResolvedValue({
      success: true,
      created: false,
      data: { id: 'doc-1', document_number: 'RCU-202612-0001' }
    });
    afficher();

    await user.click(await screen.findByRole('button', { name: 'Quittance de loyer' }, DELAI));

    await waitFor(() => expect(generatePaymentReceipt).toHaveBeenCalledWith('agence-1', 'pay-1'));
    await waitFor(() => expect(downloadDocument).toHaveBeenCalledWith('agence-1', 'doc-1', 'RCU-202612-0001'));
    expect(saveBlob).toHaveBeenCalled();
  });

  it('ne propose rien pour un paiement non réussi', async () => {
    getInstallment.mockResolvedValue({ success: true, data: echeance('PENDING') });
    afficher();
    await screen.findByText('Paiements affectés', {}, DELAI);
    expect(screen.queryByRole('button', { name: 'Quittance de loyer' })).not.toBeInTheDocument();
  });

  it('ne propose rien sans le droit RENTAL_DOCUMENTS_GENERATE', async () => {
    permissions = new Set(['RENTAL_PAYMENTS_VIEW']);
    getInstallment.mockResolvedValue({ success: true, data: echeance('SUCCESS') });
    afficher();
    await screen.findByText('Paiements affectés', {}, DELAI);
    expect(screen.queryByRole('button', { name: 'Quittance de loyer' })).not.toBeInTheDocument();
  });

  it('télécharge la quittance de la bonne ligne sur un tableau de plusieurs paiements', async () => {
    const user = userEvent.setup();
    getInstallment.mockResolvedValue({ success: true, data: echeance('SUCCESS', 3) });
    generatePaymentReceipt.mockResolvedValue({
      success: true,
      created: true,
      data: { id: 'doc-2', document_number: 'RCU-202612-0002' }
    });
    afficher();

    const boutons = await screen.findAllByRole('button', { name: 'Quittance de loyer' }, DELAI);
    expect(boutons).toHaveLength(3);
    await user.click(boutons[1]);
    await waitFor(() => expect(generatePaymentReceipt).toHaveBeenCalledWith('agence-1', 'pay-2'));
    expect(generatePaymentReceipt).toHaveBeenCalledTimes(1);
  });

  it('lit les droits une seule fois pour un tableau de 4 paiements réussis', async () => {
    vraiHook = true;
    getMyMenuAccess.mockResolvedValue({
      disabledMenuKeys: [],
      enabledMenuKeys: [],
      permissionKeys: ['RENTAL_DOCUMENTS_GENERATE', 'RENTAL_PAYMENTS_VIEW', 'RENTAL_PAYMENTS_CREATE']
    });
    getInstallment.mockResolvedValue({ success: true, data: echeance('SUCCESS', 4) });
    afficher();

    // Les boutons n'apparaissent qu'une fois la lecture des droits arrivée (ready).
    expect(await screen.findAllByRole('button', { name: 'Quittance de loyer' }, DELAI)).toHaveLength(4);
    // Une lecture pour la page elle-même (contrôle des liens de paiement) et une pour le tableau :
    // elle ne grandit pas avec le nombre de lignes. Si chaque ligne appelait le hook, on en compterait 4 de plus.
    const appelsPourLeTableau = getMyMenuAccess.mock.calls.length;
    expect(appelsPourLeTableau).toBeLessThanOrEqual(2);
  });
});
