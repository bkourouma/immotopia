import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { PaymentPlanPanel } from '../../components/rental/lease-endings/PaymentPlanPanel';
import * as legal from '../../services/legal-cases-service';
import type { PaymentPlan } from '../../services/legal-cases-service';

/** Échéancier amiable (spec 053, lot 3). */

let permissions: Set<string> | null = null;

vi.mock('../../services/legal-cases-service', () => ({
  createPaymentPlan: vi.fn(),
  listPaymentPlans: vi.fn(),
  updatePaymentPlan: vi.fn()
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set(), enabled: new Set(), permissions, ready: true })
}));

const OPTS = { timeout: 8000 };

function plan(over: Partial<PaymentPlan> = {}): PaymentPlan {
  return {
    id: 'pl1',
    leaseId: 'bail-1',
    legalCaseId: 'dos-1',
    status: 'ACTIVE',
    totalAmount: '300000.00',
    currency: 'XOF',
    startDate: '2026-12-01',
    graceDays: 5,
    signedAt: null,
    brokenAt: null,
    notes: null,
    paidTotal: '100000.00',
    remaining: '200000.00',
    lines: [
      { sequence: 1, dueDate: '2026-12-05', amount: '100000.00', paidAmount: '100000.00', status: 'PAID' },
      { sequence: 2, dueDate: '2027-01-05', amount: '200000.00', paidAmount: '0.00', status: 'PENDING' }
    ],
    ...over
  };
}

function monter(props: Partial<React.ComponentProps<typeof PaymentPlanPanel>> = {}) {
  return render(
    <AntApp>
      <PaymentPlanPanel tenantId="agence-1" leaseId="bail-1" legalCaseId="dos-1" readOnly={false} {...props} />
    </AntApp>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  permissions = null;
  vi.mocked(legal.listPaymentPlans).mockResolvedValue([plan()]);
  vi.mocked(legal.updatePaymentPlan).mockResolvedValue(plan({ status: 'CANCELED' }));
  vi.mocked(legal.createPaymentPlan).mockResolvedValue(plan());
});

async function ouvrirCreation(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /Créer un échéancier/ }, OPTS));
  return screen.findByRole('dialog');
}

describe('PaymentPlanPanel', () => {
  it('charge par listPaymentPlans quand plans est absent', async () => {
    monter();
    expect(await screen.findByText('Payée', {}, OPTS)).toBeInTheDocument();
    expect(legal.listPaymentPlans).toHaveBeenCalledWith('agence-1', 'bail-1');
  });

  it('props plans fournies : aucun appel de chargement', async () => {
    monter({ plans: [plan()] });
    expect(await screen.findByText('Payée', {}, OPTS)).toBeInTheDocument();
    expect(legal.listPaymentPlans).not.toHaveBeenCalled();
  });

  it('plan rompu : bandeau « Rupture signalée »', async () => {
    monter({ plans: [plan({ status: 'BROKEN', brokenAt: '2026-12-20T08:00:00.000Z' })] });
    expect(await screen.findByText('Rupture signalée', {}, OPTS)).toBeInTheDocument();
  });

  it('calcule le total en centimes et envoie des chaînes décimales', async () => {
    const user = userEvent.setup();
    monter({ plans: [] });
    const dialog = await ouvrirCreation(user);
    await user.type(within(dialog).getByLabelText('Date de début'), '2026-12-01');
    await user.type(within(dialog).getByLabelText("Date de l'échéance 1"), '2026-12-05');
    await user.type(within(dialog).getByLabelText("Montant de l'échéance 1"), '0.10');
    await user.click(within(dialog).getByRole('button', { name: /Ajouter une échéance/ }));
    await user.type(within(dialog).getByLabelText("Date de l'échéance 2"), '2027-01-05');
    await user.type(within(dialog).getByLabelText("Montant de l'échéance 2"), '0,20');
    const total = within(dialog).getByTestId('plan-total').textContent ?? '';
    expect(total.replace(/\s/g, '')).toContain('0,30');
    await user.click(within(dialog).getByRole('button', { name: "Créer l'échéancier" }));
    await waitFor(() => expect(legal.createPaymentPlan).toHaveBeenCalled(), OPTS);
    expect(legal.createPaymentPlan).toHaveBeenCalledWith('agence-1', 'bail-1', {
      legalCaseId: 'dos-1',
      startDate: '2026-12-01',
      graceDays: 5,
      notes: null,
      lines: [
        { dueDate: '2026-12-05', amount: '0.10' },
        { dueDate: '2027-01-05', amount: '0.20' }
      ]
    });
  });

  it('refuse des dates non croissantes côté écran', async () => {
    const user = userEvent.setup();
    monter({ plans: [] });
    const dialog = await ouvrirCreation(user);
    await user.type(within(dialog).getByLabelText('Date de début'), '2026-12-01');
    await user.type(within(dialog).getByLabelText("Date de l'échéance 1"), '2027-01-05');
    await user.type(within(dialog).getByLabelText("Montant de l'échéance 1"), '1000');
    await user.click(within(dialog).getByRole('button', { name: /Ajouter une échéance/ }));
    await user.type(within(dialog).getByLabelText("Date de l'échéance 2"), '2026-12-05');
    await user.type(within(dialog).getByLabelText("Montant de l'échéance 2"), '1000');
    await user.click(within(dialog).getByRole('button', { name: "Créer l'échéancier" }));
    expect(await screen.findByText(/strictement croissantes/, {}, OPTS)).toBeInTheDocument();
    expect(legal.createPaymentPlan).not.toHaveBeenCalled();
  });

  it("l'annulation demande confirmation", async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    monter({ plans: [plan()], onChanged });
    await user.click(await screen.findByRole('button', { name: 'Annuler le plan' }, OPTS));
    expect(legal.updatePaymentPlan).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Oui, annuler' }));
    await waitFor(
      () => expect(legal.updatePaymentPlan).toHaveBeenCalledWith('agence-1', 'pl1', { status: 'CANCELED' }),
      OPTS
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled(), OPTS);
  });

  it("lecture seule ou sans droit : pas d'action d'écriture", async () => {
    monter({ plans: [plan()], readOnly: true });
    await screen.findByText('Payée', {}, OPTS);
    expect(screen.queryByRole('button', { name: 'Annuler le plan' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Créer un échéancier/ })).toBeNull();
  });
});
