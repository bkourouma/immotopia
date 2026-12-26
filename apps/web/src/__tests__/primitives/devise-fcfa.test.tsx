import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ContractDetailDrawer } from '../../components/syndics/ContractDialogs';
import { WorkProgramTimeline } from '../../components/patrimoine/WorkProgramTimeline';
import type { WorkProgram } from '../../types/patrimoine-types';

/** Le franc CFA s'écrit « FCFA », jamais le code ISO « XOF » renvoyé par l'API. */

vi.mock('../../services/syndic-service', async importOriginal => ({
  ...(await importOriginal<typeof import('../../services/syndic-service')>()),
  getContract: async () => ({
    id: 'c1',
    providerId: 'p1',
    nature: 'Ascenseur',
    startDate: '2026-01-01',
    annualAmount: 120000,
    currency: 'XOF',
    renewalAlertDays: 30,
    status: 'ACTIVE'
  }),
  listContractLinks: async () => []
}));
vi.mock('../../utils/api-client', () => ({ default: { get: async () => ({ data: { data: [] } }) } }));

describe('Devise affichée', () => {
  it('fiche d’un contrat prestataire : « FCFA » partout', async () => {
    render(<ContractDetailDrawer tenantId="t1" syndicId="s1" contractId="c1" onClose={() => {}} />);
    expect(await screen.findByText('FCFA', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('XOF');
  }, 20000);

  it('programme de travaux : « FCFA »', () => {
    const work = { id: 'w1', title: 'Toiture', plannedDate: '2026-03-01', estimatedCost: 3500000, currency: 'XOF' };
    render(<WorkProgramTimeline items={[{ ...work, status: 'PLANNED' } as unknown as WorkProgram]} />);
    expect(screen.getByText(/3\s500\s000 FCFA/)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('XOF');
  });
});
