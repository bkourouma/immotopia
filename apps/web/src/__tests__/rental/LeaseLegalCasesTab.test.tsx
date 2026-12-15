import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LeaseLegalCasesTab } from '../../components/rental/lease-endings/LeaseLegalCasesTab';
import { OpenLegalCaseModal } from '../../components/rental/lease-endings/OpenLegalCaseModal';

/** Onglet Contentieux d'un bail et modale d'ouverture (spec 053, lot 3). */

const listLegalCases = vi.fn();
const listLegalPartners = vi.fn();
const openLegalCase = vi.fn();
let permissions: Set<string> | null = null;

vi.mock('../../services/legal-cases-service', () => ({
  listLegalCases: (...a: unknown[]) => listLegalCases(...a),
  listLegalPartners: (...a: unknown[]) => listLegalPartners(...a),
  openLegalCase: (...a: unknown[]) => openLegalCase(...a)
}));
vi.mock('../../components/rental/lease-endings/PaymentPlanPanel', () => {
  const PaymentPlanPanel = (props: { readOnly: boolean; leaseId: string }) => (
    <div data-testid="plan-panel" data-readonly={String(props.readOnly)} data-lease={props.leaseId} />
  );
  return { PaymentPlanPanel, default: PaymentPlanPanel };
});
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));

const NOTICE = 'Une expulsion suppose une décision de justice exécutée par un commissaire de justice.';
const Probe: React.FC = () => <div data-testid="probe">{useLocation().pathname}</div>;

function dossier() {
  return {
    id: 'dossier-1',
    reference: 'CTX-2026-0001',
    reason: 'UNPAID_RENT',
    status: 'OPEN',
    phase: 'AMICABLE',
    currentStepLabel: 'Mise en demeure de payer',
    currentClaim: '450000.00',
    currency: 'FCFA'
  };
}

function partenaire(id: string, name: string, kind: string) {
  return { id, name, kind, isActive: true };
}

function page(data: unknown[]) {
  return { data, pagination: { page: 1, limit: 200, total: data.length, totalPages: 1 } };
}

beforeEach(() => {
  permissions = null;
  listLegalCases.mockReset();
  listLegalPartners.mockReset();
  openLegalCase.mockReset();
  listLegalCases.mockResolvedValue(page([dossier()]));
  listLegalPartners.mockImplementation(async (_t: string, params: { kind: string }) =>
    params.kind === 'BAILIFF'
      ? page([partenaire('h1', 'Étude Koffi', 'BAILIFF')])
      : page([partenaire('a1', 'Maître Diallo', 'LAWYER')])
  );
});

function monterOnglet(readOnly: boolean) {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/rental/leases/bail-1']}>
        <Probe />
        <Routes>
          <Route
            path="/tenant/:tenantId/rental/leases/:leaseId"
            element={<LeaseLegalCasesTab tenantId="agence-1" leaseId="bail-1" readOnly={readOnly} />}
          />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

describe('Onglet Contentieux du bail', () => {
  it('liste les dossiers du bail (ouverts et clos), les échéanciers et le rappel', async () => {
    monterOnglet(false);
    const lien = await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 });
    expect(lien.closest('a')?.getAttribute('href')).toBe('/tenant/agence-1/rental/legal-cases/dossier-1');
    expect(listLegalCases.mock.calls[0][1]).toMatchObject({ leaseId: 'bail-1', status: ['OPEN', 'CLOSED'] });
    expect(screen.getByText(NOTICE)).toBeTruthy();
    const panneau = screen.getByTestId('plan-panel');
    expect(panneau.getAttribute('data-readonly')).toBe('false');
    expect(panneau.getAttribute('data-lease')).toBe('bail-1');
  });

  it('désactive le bouton quand le bail est en lecture seule', async () => {
    monterOnglet(true);
    await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 });
    expect((screen.getByRole('button', { name: 'Ouvrir un dossier contentieux' }) as HTMLButtonElement).disabled).toBe(
      true
    );
    expect(screen.getByTestId('plan-panel').getAttribute('data-readonly')).toBe('true');
  });

  it('désactive le bouton sans le droit RENTAL_LITIGATION_MANAGE', async () => {
    permissions = new Set(['RENTAL_LITIGATION_VIEW']);
    monterOnglet(false);
    await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 });
    expect((screen.getByRole('button', { name: 'Ouvrir un dossier contentieux' }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it('ouvre un dossier puis va à sa fiche', async () => {
    openLegalCase.mockResolvedValue({ ...dossier(), id: 'nouveau' });
    monterOnglet(false);
    await screen.findByText('CTX-2026-0001', {}, { timeout: 15000 });
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir un dossier contentieux' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ouvrir le dossier' }));
    await waitFor(() => expect(openLegalCase).toHaveBeenCalledWith('agence-1', 'bail-1', { reason: 'UNPAID_RENT' }));
    await waitFor(() =>
      expect(screen.getByTestId('probe').textContent).toBe('/tenant/agence-1/rental/legal-cases/nouveau')
    );
  });
});

describe('Modale d’ouverture d’un dossier', () => {
  function monterModale(onOpened = vi.fn()) {
    render(
      <AntApp>
        <MemoryRouter>
          <OpenLegalCaseModal
            tenantId="agence-1"
            leaseId="bail-1"
            open
            sourceInstallmentId="ech-9"
            defaultReason="UNPAID_RENT"
            onClose={vi.fn()}
            onOpened={onOpened}
          />
        </MemoryRouter>
      </AntApp>
    );
    return onOpened;
  }

  it('affiche le sous-titre et le rappel de non voie de fait', async () => {
    monterModale();
    expect(await screen.findByText('Déguerpissement')).toBeTruthy();
    expect(screen.getByText(NOTICE)).toBeTruthy();
    expect(screen.getByText(/Commissaire de justice \(huissier\)/)).toBeTruthy();
  });

  it('envoie le corps attendu avec intervenants, échéance source et note', async () => {
    const created = { ...dossier(), id: 'nouveau' };
    openLegalCase.mockResolvedValue(created);
    const onOpened = monterModale();
    await waitFor(() => expect(listLegalPartners).toHaveBeenCalledTimes(2));
    const huissier = screen.getByRole('combobox', { name: 'Commissaire de justice (huissier)' });
    await userEvent.click(huissier);
    await userEvent.click(await screen.findByText('Étude Koffi'));
    await userEvent.type(screen.getByRole('textbox', { name: 'Note' }), 'Deux mois impayés');
    await userEvent.click(screen.getByRole('button', { name: 'Ouvrir le dossier' }));
    await waitFor(() =>
      expect(openLegalCase).toHaveBeenCalledWith('agence-1', 'bail-1', {
        reason: 'UNPAID_RENT',
        sourceInstallmentId: 'ech-9',
        bailiffPartnerId: 'h1',
        note: 'Deux mois impayés'
      })
    );
    await waitFor(() => expect(onOpened).toHaveBeenCalledWith(created));
    expect(listLegalPartners.mock.calls.map(c => c[1].kind).sort()).toEqual(['BAILIFF', 'LAWYER']);
  });

  it('affiche l’erreur 409 LEGAL_CASE_OPEN avec un lien vers la liste', async () => {
    openLegalCase.mockRejectedValue({
      response: {
        status: 409,
        data: { code: 'LEGAL_CASE_OPEN', message: 'Un dossier est déjà ouvert pour ce bail et ce motif' }
      }
    });
    monterModale();
    await userEvent.click(await screen.findByRole('button', { name: 'Ouvrir le dossier' }));
    expect(await screen.findByText('Un dossier est déjà ouvert pour ce bail et ce motif')).toBeTruthy();
    const lien = screen.getByRole('link', { name: 'Voir les dossiers contentieux' });
    expect(lien.getAttribute('href')).toBe('/tenant/agence-1/rental/legal-cases');
  });
});
