import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { PaymentReceiptsBatchResult } from '../../components/rental/PaymentReceiptsBatchResult';
import type { PaymentReceiptBatchResult, RentalPayment } from '../../services/rental-service';

/**
 * Récapitulatif de génération groupée : chaque morceau d'une ligne (numéro de quittance, bail,
 * date, montant, raison) est isolé dans un `<bdi>` pour que l'arabe (RTL) ne les mélange pas.
 */

vi.mock('../../utils/save-blob', () => ({ saveBlob: vi.fn() }));

const DELAI = { timeout: 8000 };

const paiements = [
  {
    id: 'pay-aaaaaaaa',
    amount: 90_000,
    currency: 'XOF',
    initiated_at: '2026-11-08T09:30:00.000Z',
    succeeded_at: '2026-11-08T09:30:00.000Z',
    lease: { lease_number: 'BAIL-2026-0003' }
  },
  {
    id: 'pay-bbbbbbbb',
    amount: 50_000,
    currency: 'XOF',
    initiated_at: '2026-11-09T09:30:00.000Z',
    succeeded_at: null,
    lease: { lease_number: 'BAIL-2026-0004' }
  }
] as unknown as RentalPayment[];

const resultats: PaymentReceiptBatchResult[] = [
  {
    paymentId: 'pay-aaaaaaaa',
    outcome: 'CREATED',
    document: { id: 'doc-1', document_number: 'RCU-202612-0001', issued_at: null }
  },
  { paymentId: 'pay-bbbbbbbb', outcome: 'SKIPPED', reason: 'NOT_SUCCESS', message: 'Statut PENDING' }
];

function afficher() {
  return render(
    <AntApp>
      <PaymentReceiptsBatchResult open tenantId="agence-1" results={resultats} payments={paiements} onClose={vi.fn()} />
    </AntApp>
  );
}

describe('PaymentReceiptsBatchResult — isolation bidirectionnelle', () => {
  it('isole le numéro de quittance, le bail, la date et le montant dans des <bdi> distincts', async () => {
    afficher();
    const section = await screen.findByRole('region', { name: 'Quittances obtenues' }, DELAI);
    const ligne = section.querySelector('li') as HTMLElement;

    const bdis = Array.from(ligne.querySelectorAll('bdi'));
    expect(bdis).toHaveLength(4);
    const [numero, bail, date, montant] = bdis;
    expect(numero).toHaveTextContent('RCU-202612-0001');
    expect(bail).toHaveTextContent('BAIL-2026-0003');
    expect(date.textContent).toMatch(/2026/);
    expect(date).not.toBe(numero);
    expect(montant.textContent).toMatch(/90/);
    // Le numéro n'est jamais dans le même élément que la date.
    expect(numero.textContent).not.toMatch(/2026\/|\/2026/);
    // Séparateurs hors des <bdi>.
    expect(ligne.textContent).toContain(' — ');
    expect(ligne.textContent).toContain(' · ');
    expect(ligne.textContent).toBe(
      `${numero.textContent} — ${bail.textContent} · ${date.textContent} · ${montant.textContent}`
    );
  });

  it('isole aussi la raison et le message d’un paiement ignoré', async () => {
    afficher();
    const section = await screen.findByRole('region', { name: 'Paiements ignorés' }, DELAI);
    const ligne = section.querySelector('li') as HTMLElement;

    const bdis = Array.from(ligne.querySelectorAll('bdi')).map(b => b.textContent);
    expect(bdis).toContain('BAIL-2026-0004');
    expect(bdis).toContain('Paiement non réussi');
    expect(bdis).toContain('Statut PENDING');
    expect(ligne).toHaveTextContent(/ — Paiement non réussi : Statut PENDING$/);
  });
});
