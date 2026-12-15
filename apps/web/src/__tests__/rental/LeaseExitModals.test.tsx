import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { KeysHandoverModal } from '../../components/rental/lease-endings/KeysHandoverModal';
import { FinalStatementCard } from '../../components/rental/lease-endings/FinalStatementCard';
import { DepositRefundModal } from '../../components/rental/lease-endings/DepositRefundModal';
import * as exitService from '../../services/lease-exit-service';
import type { FinalStatement, LeaseExitDossier } from '../../services/lease-exit-service';

/** Spec 053, lot 4 : remise des clés, décompte final, restitution du dépôt. */

vi.mock('../../services/lease-exit-service', () => ({
  recordKeysHandover: vi.fn(),
  lockFinalStatement: vi.fn(),
  refundDeposit: vi.fn()
}));

const OPTS = { timeout: 8000 };

function statement(over: Partial<FinalStatement> = {}): FinalStatement {
  return {
    depositHeld: '300000.00',
    arrears: '50000.00',
    deductions: [{ label: 'Peinture du salon', amount: '40000.00', source: 'INSPECTION' }],
    deductionsTotal: '40000.00',
    balance: '210000.00',
    currency: 'XOF',
    computedAt: '2026-12-10T10:00:00.000Z',
    ...over
  };
}

function exitDossier(over: Partial<LeaseExitDossier> = {}): LeaseExitDossier {
  return {
    id: 'exit-1',
    lease: {} as LeaseExitDossier['lease'],
    reason: 'TENANT_NOTICE',
    status: 'OPEN',
    noticeId: null,
    legalCaseId: null,
    plannedDepartureDate: null,
    availableFrom: null,
    keysReturnedAt: '2026-12-09T09:00:00.000Z',
    keysCount: 2,
    meters: null,
    tenantNewAddress: null,
    depositRefundDeadline: null,
    depositRefundDaysLeft: null,
    finalStatement: null,
    provisionalStatement: statement(),
    finalStatementLockedAt: null,
    exitInspectionId: null,
    steps: [
      {
        id: 's6',
        code: 'FINAL_STATEMENT',
        position: 6,
        status: 'TODO',
        doneAt: null,
        doneBy: null,
        note: null,
        data: null,
        documents: []
      },
      {
        id: 's7',
        code: 'DEPOSIT_REFUND',
        position: 7,
        status: 'TODO',
        doneAt: null,
        doneBy: null,
        note: null,
        data: null,
        documents: []
      }
    ],
    openedAt: '2026-11-01T10:00:00.000Z',
    openedBy: null,
    completedAt: null,
    canceledAt: null,
    cancelReason: null,
    ...over
  };
}

function wrap(node: React.ReactElement) {
  return render(<AntApp>{node}</AntApp>);
}

describe('KeysHandoverModal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('envoie la remise des clés puis appelle onDone', async () => {
    const updated = exitDossier({ keysCount: 3 });
    vi.mocked(exitService.recordKeysHandover).mockResolvedValue(updated);
    const onDone = vi.fn();
    const user = userEvent.setup();
    wrap(
      <KeysHandoverModal
        open
        tenantId="t1"
        exit={exitDossier({ keysReturnedAt: null, keysCount: null })}
        onClose={vi.fn()}
        onDone={onDone}
      />
    );
    await user.type(await screen.findByLabelText('Nombre de clés rendues'), '3');
    await user.type(screen.getByLabelText("Relevé du compteur d'eau"), '1234');
    await user.click(screen.getByRole('button', { name: 'Enregistrer la remise' }));
    await waitFor(() => expect(exitService.recordKeysHandover).toHaveBeenCalled(), OPTS);
    const [tenantId, exitId, input] = vi.mocked(exitService.recordKeysHandover).mock.calls[0];
    expect(tenantId).toBe('t1');
    expect(exitId).toBe('exit-1');
    expect(input.keysCount).toBe(3);
    expect(input.meters).toEqual({ water: '1234' });
    expect(input.keysReturnedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(updated), OPTS);
  });

  it('refuse un formulaire sans nombre de clés', async () => {
    const user = userEvent.setup();
    wrap(
      <KeysHandoverModal
        open
        tenantId="t1"
        exit={exitDossier({ keysReturnedAt: null, keysCount: null })}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />
    );
    await user.click(await screen.findByRole('button', { name: 'Enregistrer la remise' }));
    expect(await screen.findByText('Indiquez le nombre de clés.', {}, OPTS)).toBeInTheDocument();
    expect(exitService.recordKeysHandover).not.toHaveBeenCalled();
  });
});

describe('FinalStatementCard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('désactive l’arrêt tant que les clés ne sont pas rendues', async () => {
    wrap(
      <FinalStatementCard
        tenantId="t1"
        leaseId="l1"
        exit={exitDossier({ keysReturnedAt: null })}
        readOnly={false}
        onChanged={vi.fn()}
      />
    );
    expect(await screen.findByText('Provisoire')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Arrêter le décompte' })).toBeDisabled();
    expect(screen.getByText(/Enregistrez d'abord la remise des clés/)).toBeInTheDocument();
  });

  it('refuse une retenue sans motif, recalcule le solde et arrête avec les retenues saisies', async () => {
    const locked = exitDossier({ finalStatement: statement() });
    vi.mocked(exitService.lockFinalStatement).mockResolvedValue(locked);
    const onChanged = vi.fn();
    const user = userEvent.setup();
    wrap(<FinalStatementCard tenantId="t1" leaseId="l1" exit={exitDossier()} readOnly={false} onChanged={onChanged} />);

    // Solde de départ : 300 000 - 50 000 - 40 000 = 210 000.
    expect(await screen.findByText('À restituer au locataire')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Montant de la retenue'), '10000');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(await screen.findByText('Indiquez le motif de la retenue.')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Motif de la retenue'), 'Porte abîmée');
    await user.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(await screen.findByText('Porte abîmée')).toBeInTheDocument();
    // Total 50 000 de retenues, solde 200 000.
    expect(screen.getByText(/200[\s\u202f\u00a0]000 FCFA/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Arrêter le décompte' }));
    await user.click(await screen.findByRole('button', { name: 'Oui, arrêter' }));
    await waitFor(() => expect(exitService.lockFinalStatement).toHaveBeenCalled(), OPTS);
    expect(exitService.lockFinalStatement).toHaveBeenCalledWith('t1', 'exit-1', {
      deductions: [{ label: 'Porte abîmée', amount: '10000.00' }]
    });
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(locked), OPTS);
  });

  it('affiche le décompte arrêté en lecture seule et permet de le réarrêter avant la restitution', async () => {
    const steps = exitDossier().steps;
    const lockedExit = exitDossier({
      finalStatement: statement({
        deductions: [
          { label: 'Peinture du salon', amount: '40000.00', source: 'INSPECTION' },
          { label: 'Clé perdue', amount: '5000.00', source: 'MANUAL' }
        ],
        deductionsTotal: '45000.00',
        balance: '205000.00'
      }),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });
    const { rerender } = wrap(
      <FinalStatementCard tenantId="t1" leaseId="l1" exit={lockedExit} readOnly={false} onChanged={vi.fn()} />
    );
    expect(await screen.findByText('Arrêté le 10/12/2026')).toBeInTheDocument();
    expect(screen.queryByText('Provisoire')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Motif de la retenue')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réarrêter' })).toBeInTheDocument();

    const refundDone = {
      ...lockedExit,
      steps: steps.map(s => (s.code === 'DEPOSIT_REFUND' ? { ...s, status: 'DONE' as const } : s))
    };
    rerender(
      <AntApp>
        <FinalStatementCard tenantId="t1" leaseId="l1" exit={refundDone} readOnly={false} onChanged={vi.fn()} />
      </AntApp>
    );
    expect(screen.queryByRole('button', { name: 'Réarrêter' })).not.toBeInTheDocument();

    const refundInProgress = {
      ...lockedExit,
      steps: steps.map(s => (s.code === 'DEPOSIT_REFUND' ? { ...s, status: 'IN_PROGRESS' as const } : s))
    };
    rerender(
      <AntApp>
        <FinalStatementCard tenantId="t1" leaseId="l1" exit={refundInProgress} readOnly={false} onChanged={vi.fn()} />
      </AntApp>
    );
    expect(screen.queryByRole('button', { name: 'Réarrêter' })).not.toBeInTheDocument();
  });
});

describe('DepositRefundModal', () => {
  beforeEach(() => vi.clearAllMocks());

  it('préremplit depuis le décompte arrêté et envoie les montants', async () => {
    const updated = exitDossier();
    vi.mocked(exitService.refundDeposit).mockResolvedValue(updated);
    const onDone = vi.fn();
    const user = userEvent.setup();
    wrap(
      <DepositRefundModal
        open
        tenantId="t1"
        exit={exitDossier({ finalStatement: statement() })}
        onClose={vi.fn()}
        onDone={onDone}
      />
    );
    const refund = (await screen.findByLabelText('Montant restitué au locataire')) as HTMLInputElement;
    const forfeit = screen.getByLabelText('Montant conservé (retenue)') as HTMLInputElement;
    expect(Number(refund.value.replace(/[^\d.]/g, ''))).toBe(210000);
    expect(Number(forfeit.value.replace(/[^\d.]/g, ''))).toBe(90000);
    await user.click(screen.getByRole('button', { name: 'Confirmer la restitution' }));
    await waitFor(() => expect(exitService.refundDeposit).toHaveBeenCalled(), OPTS);
    const input = vi.mocked(exitService.refundDeposit).mock.calls[0][2];
    expect(input.refundAmount).toBe('210000.00');
    expect(input.forfeitAmount).toBe('90000.00');
    expect(input.method).toBe('BANK_TRANSFER');
    expect(input.paidAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(updated), OPTS);
  });

  it('refuse une retenue supérieure à celle du décompte arrêté et invite à réarrêter', async () => {
    const user = userEvent.setup();
    wrap(
      <DepositRefundModal
        open
        tenantId="t1"
        exit={exitDossier({ finalStatement: statement() })}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />
    );
    const forfeit = await screen.findByLabelText('Montant conservé (retenue)');
    await user.clear(forfeit);
    await user.type(forfeit, '120000');
    expect(
      await screen.findByText(/réarrêtez le décompte avec cette retenue et son motif/, {}, OPTS)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmer la restitution' })).toBeDisabled();
    expect(exitService.refundDeposit).not.toHaveBeenCalled();
  });

  it('désactive le formulaire tant que le décompte n’est pas arrêté', async () => {
    wrap(<DepositRefundModal open tenantId="t1" exit={exitDossier()} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(await screen.findByText(/Arrêtez d'abord le décompte final/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmer la restitution' })).toBeDisabled();
  });

  it('constate l’étape sans dépôt : 0.00 / 0.00', async () => {
    const updated = exitDossier();
    vi.mocked(exitService.refundDeposit).mockResolvedValue(updated);
    const onDone = vi.fn();
    const user = userEvent.setup();
    wrap(
      <DepositRefundModal
        open
        tenantId="t1"
        exit={exitDossier({
          finalStatement: statement({
            depositHeld: '0.00',
            arrears: '0.00',
            deductions: [],
            deductionsTotal: '0.00',
            balance: '0.00'
          }),
          provisionalStatement: statement({
            depositHeld: '0.00',
            arrears: '0.00',
            deductions: [],
            deductionsTotal: '0.00',
            balance: '0.00'
          })
        })}
        onClose={vi.fn()}
        onDone={onDone}
      />
    );
    expect(await screen.findByText('Aucun dépôt de garantie à restituer.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: "Constater l'absence de dépôt" }));
    await waitFor(() => expect(exitService.refundDeposit).toHaveBeenCalled(), OPTS);
    const input = vi.mocked(exitService.refundDeposit).mock.calls[0][2];
    expect(input).toMatchObject({ refundAmount: '0.00', forfeitAmount: '0.00', method: 'OTHER', reference: null });
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(updated), OPTS);
  });

  it('préremplit et plafonne sur le dépôt détenu actuel (restitutions déjà faites déduites)', async () => {
    const user = userEvent.setup();
    wrap(
      <DepositRefundModal
        open
        tenantId="t1"
        exit={exitDossier({
          finalStatement: statement(),
          provisionalStatement: statement({ depositHeld: '150000.00' })
        })}
        onClose={vi.fn()}
        onDone={vi.fn()}
      />
    );
    const refund = (await screen.findByLabelText('Montant restitué au locataire')) as HTMLInputElement;
    const forfeit = screen.getByLabelText('Montant conservé (retenue)') as HTMLInputElement;
    // min(max(210 000, 0), 150 000) = 150 000 ; retenue = 150 000 - 150 000 = 0.
    expect(Number(refund.value.replace(/[^\d.]/g, ''))).toBe(150000);
    expect(Number(forfeit.value.replace(/[^\d.]/g, ''))).toBe(0);
    expect(screen.getByRole('button', { name: 'Confirmer la restitution' })).toBeEnabled();

    await user.clear(refund);
    await user.type(refund, '160000');
    expect(await screen.findByText(/ne peut pas dépasser le solde du décompte arrêté/, {}, OPTS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmer la restitution' })).toBeDisabled();
  });

  it('verrouille les montants d’une restitution déjà engagée et les renvoie tels quels', async () => {
    const updated = exitDossier();
    vi.mocked(exitService.refundDeposit).mockResolvedValue(updated);
    const user = userEvent.setup();
    const base = exitDossier();
    const exit = exitDossier({
      finalStatement: statement(),
      provisionalStatement: statement({ depositHeld: '90000.00' }),
      steps: base.steps.map(step =>
        step.code === 'DEPOSIT_REFUND'
          ? {
              ...step,
              status: 'IN_PROGRESS' as const,
              data: {
                kind: 'DEPOSIT_REFUND_PROGRESS',
                history: [],
                current: {
                  planId: 'p1',
                  refundAmount: '210000.00',
                  forfeitAmount: '90000.00',
                  paidAt: '2026-12-11',
                  method: 'CASH',
                  reference: 'REF-9',
                  parts: [
                    { type: 'REFUND', amount: '210000.00', status: 'DONE' },
                    { type: 'FORFEIT', amount: '90000.00', status: 'PENDING' }
                  ]
                }
              }
            }
          : step
      )
    });
    wrap(<DepositRefundModal open tenantId="t1" exit={exit} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(
      await screen.findByText('Une restitution est déjà engagée : relancez-la avec les mêmes montants.')
    ).toBeInTheDocument();
    const refund = screen.getByLabelText('Montant restitué au locataire') as HTMLInputElement;
    const forfeit = screen.getByLabelText('Montant conservé (retenue)') as HTMLInputElement;
    expect(Number(refund.value.replace(/[^\d.]/g, ''))).toBe(210000);
    expect(Number(forfeit.value.replace(/[^\d.]/g, ''))).toBe(90000);
    expect(refund).toBeDisabled();
    expect(forfeit).toBeDisabled();
    expect(screen.getByLabelText('Référence (facultative)')).toHaveValue('REF-9');

    await user.click(screen.getByRole('button', { name: 'Confirmer la restitution' }));
    await waitFor(() => expect(exitService.refundDeposit).toHaveBeenCalled(), OPTS);
    expect(vi.mocked(exitService.refundDeposit).mock.calls[0][2]).toMatchObject({
      refundAmount: '210000.00',
      forfeitAmount: '90000.00',
      paidAt: '2026-12-11',
      method: 'CASH',
      reference: 'REF-9'
    });
  });
});
