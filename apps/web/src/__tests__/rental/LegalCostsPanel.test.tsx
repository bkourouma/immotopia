import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { LegalCostsPanel } from '../../components/rental/lease-endings/LegalCostsPanel';
import * as legal from '../../services/legal-cases-service';
import type { LegalCaseCost, LegalCaseDetail } from '../../services/legal-cases-service';

/** Frais de procédure d'un dossier de contentieux (spec 053, lot 3, H8 : suivi seul). */

vi.mock('../../services/legal-cases-service', () => ({
  createLegalCost: vi.fn(),
  updateLegalCost: vi.fn(),
  deleteLegalCost: vi.fn(),
  getLegalCase: vi.fn()
}));

const OPTS = { timeout: 8000 };

const HUISSIER: LegalCaseCost = {
  id: 'frais-1',
  nature: 'BAILIFF_FEES',
  label: 'Signification du commandement',
  amount: '150000.00',
  currency: 'FCFA',
  incurredOn: '2027-01-12',
  advancedBy: 'AGENCY',
  recoverableFromTenant: true,
  recoveredAmount: '50000.00',
  receiptDocumentId: 'doc-1'
};

const AVOCAT: LegalCaseCost = {
  id: 'frais-2',
  nature: 'LAWYER_FEES',
  label: 'Honoraires avocat',
  amount: '80000.00',
  currency: 'FCFA',
  incurredOn: '2027-01-20',
  advancedBy: 'OWNER',
  recoverableFromTenant: false,
  recoveredAmount: '0.00',
  receiptDocumentId: null
};

function dossier(over: Partial<LegalCaseDetail> = {}): LegalCaseDetail {
  return {
    id: 'dossier-1',
    status: 'OPEN',
    currency: 'FCFA',
    costs: [HUISSIER, AVOCAT],
    costsTotals: { engaged: '230000.00', recoverable: '150000.00', recovered: '50000.00' },
    ...over
  } as unknown as LegalCaseDetail;
}

function monter(legalCase: LegalCaseDetail, readOnly = false) {
  const onChanged = vi.fn();
  render(
    <AntApp>
      <LegalCostsPanel tenantId="agence-1" legalCase={legalCase} readOnly={readOnly} onChanged={onChanged} />
    </AntApp>
  );
  return { onChanged };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('LegalCostsPanel', () => {
  it('liste les frais et affiche les totaux', () => {
    monter(dossier());

    expect(screen.getByText('Signification du commandement')).toBeInTheDocument();
    expect(screen.getByText('Honoraires avocat')).toBeInTheDocument();
    expect(screen.getByText('Frais de commissaire de justice')).toBeInTheDocument();
    expect(screen.getByText('Honoraires d’avocat')).toBeInTheDocument();
    // Totaux (centimes entiers rendus par MoneyValue, espace fine en séparateur de milliers).
    expect(screen.getAllByText(/230\s000,00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/150\s000,00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/50\s000,00/).length).toBeGreaterThan(0);
    expect(screen.getByText('Joint')).toBeInTheDocument();
    expect(screen.getByText('Absent')).toBeInTheDocument();
  });

  it('affiche le texte permanent de suivi seul, sans lien comptable', () => {
    const { container } = render(
      <AntApp>
        <LegalCostsPanel tenantId="agence-1" legalCase={dossier()} readOnly={false} onChanged={vi.fn()} />
      </AntApp>
    );
    expect(
      screen.getByText('Suivi seul : aucune écriture comptable, aucune facture, aucun mouvement de trésorerie.')
    ).toBeInTheDocument();
    const liens = Array.from(container.querySelectorAll('a')).map(a => a.textContent ?? '');
    expect(liens.some(texte => /compta|facture|trésorerie|tresorerie/i.test(texte))).toBe(false);
    expect(container.querySelectorAll('a[href*="compta"], a[href*="tresorerie"], a[href*="facture"]')).toHaveLength(0);
  });

  it('ajout : envoie le montant en chaîne décimale', async () => {
    const next = dossier();
    vi.mocked(legal.createLegalCost).mockResolvedValue(next);
    const { onChanged } = monter(dossier());

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter un frais' }));
    const dialog = await screen.findByRole('dialog');
    // La nature n'a pas de valeur par défaut : on la choisit explicitement.
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Nature' }));
    await userEvent.click(await screen.findByText('Autre frais', {}, OPTS));
    fireEvent.change(within(dialog).getByLabelText('Libellé'), { target: { value: 'Frais de greffe' } });
    fireEvent.change(within(dialog).getByLabelText('Montant'), { target: { value: '15000' } });
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2027-02-01' } });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ajouter' }));

    await waitFor(() =>
      expect(legal.createLegalCost).toHaveBeenCalledWith(
        'agence-1',
        'dossier-1',
        expect.objectContaining({
          label: 'Frais de greffe',
          amount: '15000.00',
          incurredOn: '2027-02-01',
          advancedBy: 'AGENCY',
          recoverableFromTenant: false,
          recoveredAmount: '0.00'
        })
      )
    );
    expect(vi.mocked(legal.createLegalCost).mock.calls[0][2].amount).toBeTypeOf('string');
    expect(onChanged).toHaveBeenCalledWith(next);
  });

  it('suppression : demande confirmation, puis relit le dossier', async () => {
    const relu = dossier({ costs: [AVOCAT] });
    vi.mocked(legal.deleteLegalCost).mockResolvedValue(undefined);
    vi.mocked(legal.getLegalCase).mockResolvedValue(relu);
    const { onChanged } = monter(dossier());

    const lignes = screen.getAllByRole('row');
    const ligneHuissier = lignes.find(l => l.textContent?.includes('Signification du commandement')) as HTMLElement;
    await userEvent.click(within(ligneHuissier).getByRole('button', { name: 'Supprimer' }));

    // La confirmation nomme l'objet et ne supprime rien tant qu'elle n'est pas validée.
    expect(
      await screen.findByText('Supprimer le frais « Signification du commandement » ?', {}, OPTS)
    ).toBeInTheDocument();
    expect(legal.deleteLegalCost).not.toHaveBeenCalled();

    // Popconfirm (bureau) ou tiroir (mobile) : la confirmation est rendue en dernier, après la ligne.
    const boutons = screen.getAllByRole('button', { name: 'Supprimer' });
    await userEvent.click(boutons[boutons.length - 1]);

    await waitFor(() => expect(legal.deleteLegalCost).toHaveBeenCalledWith('agence-1', 'dossier-1', 'frais-1'));
    await waitFor(() => expect(legal.getLegalCase).toHaveBeenCalledWith('agence-1', 'dossier-1'));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(relu));
  });

  it("n'affiche aucune écriture en lecture seule", () => {
    monter(dossier(), true);
    expect(screen.queryByRole('button', { name: 'Ajouter un frais' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument();
  });

  it("n'affiche aucune écriture sur un dossier clos", () => {
    monter(dossier({ status: 'CLOSED' }));
    expect(screen.queryByRole('button', { name: 'Ajouter un frais' })).not.toBeInTheDocument();
    expect(screen.getByText('Honoraires avocat')).toBeInTheDocument();
  });

  it("affiche l'état vide sans frais", () => {
    monter(dossier({ costs: [], costsTotals: { engaged: '0.00', recoverable: '0.00', recovered: '0.00' } }));
    expect(screen.getByText('Aucun frais')).toBeInTheDocument();
  });
});
