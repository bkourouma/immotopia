import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { LeaseFormPage } from '../../pages/rental/LeaseFormPage';

const createLease = vi.hoisted(() => vi.fn());
const updateLease = vi.hoisted(() => vi.fn());
const getLease = vi.hoisted(() => vi.fn());
const updateTerms = vi.hoisted(() => vi.fn());
const getTerms = vi.hoisted(() => vi.fn());

vi.mock('../../services/rental-service', () => ({
  createLease: (...a: unknown[]) => createLease(...a),
  updateLease: (...a: unknown[]) => updateLease(...a),
  getLease: (...a: unknown[]) => getLease(...a)
}));
vi.mock('../../services/lease-endings-service', () => ({
  getLeaseEndingTerms: (...a: unknown[]) => getTerms(...a),
  updateLeaseEndingTerms: (...a: unknown[]) => updateTerms(...a)
}));
vi.mock('../../components/rental/LeaseFormWizard', () => ({
  LeaseFormWizard: ({ onSubmit }: { onSubmit: (d: unknown) => Promise<void> }) => (
    <button onClick={() => void onSubmit({ propertyId: 'p1', startDate: '2026-01-01' })}>Créer le bail</button>
  )
}));
vi.mock('../../components/rental/LeaseForm', () => ({
  LeaseForm: ({ onSubmit }: { onSubmit: (d: unknown) => Promise<void> }) => (
    <button onClick={() => void onSubmit({ notes: 'x' })}>Enregistrer le bail</button>
  )
}));

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function monter(path: string) {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/tenant/:tenantId/rental/leases/new" element={<LeaseFormPage />} />
          <Route path="/tenant/:tenantId/rental/leases/:leaseId/edit" element={<LeaseFormPage />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

const termsLoaded = {
  leaseType: 'HABITATION',
  durationMonths: 12,
  renewalMode: 'TACIT',
  renewalTermMonths: null,
  landlordNoticeMonths: null,
  tenantNoticeMonths: null,
  terminationClause: false,
  operationStartDate: null,
  effectiveLandlordNoticeMonths: 3,
  effectiveTenantNoticeMonths: 3,
  warnings: []
};

beforeEach(() => {
  vi.clearAllMocks();
  createLease.mockResolvedValue({ success: true, data: { id: 'new-1' } });
  updateLease.mockResolvedValue({ success: true, data: {} });
  updateTerms.mockResolvedValue({});
  getTerms.mockResolvedValue(termsLoaded);
  getLease.mockResolvedValue({ success: true, data: { id: 'l1', start_date: '2026-01-01', end_date: '2026-12-31' } });
});

describe('LeaseFormPage : durée et fin du bail', () => {
  it('ne fait pas de PATCH à la création si le bloc n’a pas été modifié', async () => {
    monter('/tenant/t1/rental/leases/new');
    fireEvent.click(screen.getByText('Créer le bail'));
    await waitFor(() => expect(createLease).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/tenant/t1/rental/leases'));
    expect(updateTerms).not.toHaveBeenCalled();
  });

  it('envoie le PATCH sur le bail créé quand le bloc est modifié', async () => {
    monter('/tenant/t1/rental/leases/new');
    fireEvent.change(screen.getByLabelText('Préavis du locataire (mois)'), { target: { value: '2' } });
    fireEvent.click(screen.getByText('Créer le bail'));
    await waitFor(() => expect(updateTerms).toHaveBeenCalledWith('t1', 'new-1', { tenantNoticeMonths: 2 }));
  });

  it('avertit sans échec silencieux si le PATCH échoue, le bail reste créé', async () => {
    updateTerms.mockRejectedValue(new Error('boom'));
    monter('/tenant/t1/rental/leases/new');
    fireEvent.change(screen.getByLabelText('Préavis du locataire (mois)'), { target: { value: '2' } });
    fireEvent.click(screen.getByText('Créer le bail'));
    expect(
      await screen.findByText(
        "Le bail est créé, mais les informations de fin de bail n'ont pas pu être enregistrées : complétez-les depuis sa fiche."
      )
    ).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/tenant/t1/rental/leases/new-1'));
  });

  it('en modification, charge les valeurs et envoie seulement l’écart', async () => {
    monter('/tenant/t1/rental/leases/l1/edit');
    await waitFor(() => expect(screen.getByLabelText('Durée (mois)')).toHaveValue('12'));
    fireEvent.change(screen.getByLabelText('Préavis du bailleur (mois)'), { target: { value: '4' } });
    fireEvent.click(screen.getByText('Enregistrer le bail'));
    await waitFor(() => expect(updateTerms).toHaveBeenCalledWith('t1', 'l1', { landlordNoticeMonths: 4 }));
  });
});
