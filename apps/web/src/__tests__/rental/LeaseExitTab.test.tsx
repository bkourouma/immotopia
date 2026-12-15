import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LeaseExitTab } from '../../components/rental/lease-endings/LeaseExitTab';
import LeaseExitsPage from '../../pages/rental/LeaseExitsPage';
import * as exitService from '../../services/lease-exit-service';
import type {
  ExitStep,
  ExitStepCode,
  FinalStatement,
  LeaseExitDossier,
  LeaseExitListRow
} from '../../services/lease-exit-service';

/** Spec 053, lot 4 : onglet Sortie du bail et page Sorties. */

vi.mock('../../services/lease-exit-service', () => ({
  getLeaseExit: vi.fn(),
  openLeaseExit: vi.fn(),
  recordKeysHandover: vi.fn(),
  completeExit: vi.fn(),
  cancelExit: vi.fn(),
  listExits: vi.fn()
}));

vi.mock('../../components/rental/lease-endings/ExitStepCard', () => ({
  ExitStepCard: (props: { step: ExitStep; readOnly: boolean }) => (
    <div data-testid={`step-${props.step.code}`} data-readonly={String(props.readOnly)}>
      {props.step.code}
    </div>
  ),
  default: () => null
}));

// Droits de la personne connectée : `null` = aucune restriction.
let permissionsDetenues: Set<string> | null = null;
vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ disabled: new Set<string>(), permissions: permissionsDetenues, ready: true })
}));

vi.mock('../../components/rental/lease-endings/GenerateLeaseDocumentButton', () => ({
  GenerateLeaseDocumentButton: (props: { docType: string; label?: string; disabled?: boolean; source?: object }) => (
    <button
      type="button"
      disabled={props.disabled}
      data-testid={`generate-${props.docType}`}
      data-source={JSON.stringify(props.source ?? {})}
    >
      {props.label ?? props.docType}
    </button>
  )
}));
vi.mock('../../components/rental/lease-endings/LeaseAttachmentsPanel', () => ({ LeaseAttachmentsPanel: () => null }));
vi.mock('../../components/rental/lease-endings/KeysHandoverModal', () => ({ KeysHandoverModal: () => null }));
vi.mock('../../components/rental/lease-endings/FinalStatementCard', () => ({ FinalStatementCard: () => null }));
vi.mock('../../components/rental/lease-endings/DepositRefundModal', () => ({
  DepositRefundModal: () => <div role="dialog">refund-modal</div>
}));

const OPTS = { timeout: 8000 };
const CODES: ExitStepCode[] = [
  'ANNOUNCEMENT',
  'PRE_VISIT',
  'RELETTING',
  'EXIT_INSPECTION',
  'KEYS_HANDOVER',
  'FINAL_STATEMENT',
  'DEPOSIT_REFUND',
  'END_CERTIFICATE',
  'CLOSING'
];

function statement(over: Partial<FinalStatement> = {}): FinalStatement {
  return {
    depositHeld: '300000.00',
    arrears: '0.00',
    deductions: [],
    deductionsTotal: '0.00',
    balance: '300000.00',
    currency: 'XOF',
    computedAt: '2026-12-10T10:00:00.000Z',
    ...over
  };
}

function steps(): ExitStep[] {
  // Volontairement désordonnées : l'onglet doit trier par position.
  return CODES.map((code, i) => ({
    id: `s${i + 1}`,
    code,
    position: i + 1,
    status: 'TODO' as const,
    doneAt: null,
    doneBy: null,
    note: null,
    data: null,
    documents: []
  })).reverse();
}

function dossier(over: Partial<LeaseExitDossier> = {}): LeaseExitDossier {
  return {
    id: 'exit-1',
    lease: {} as LeaseExitDossier['lease'],
    reason: 'TENANT_NOTICE',
    status: 'OPEN',
    noticeId: null,
    legalCaseId: null,
    plannedDepartureDate: '2026-12-31',
    availableFrom: null,
    keysReturnedAt: null,
    keysCount: null,
    meters: null,
    tenantNewAddress: null,
    depositRefundDeadline: null,
    depositRefundDaysLeft: null,
    finalStatement: null,
    provisionalStatement: statement(),
    finalStatementLockedAt: null,
    exitInspectionId: null,
    steps: steps(),
    openedAt: '2026-11-01T10:00:00.000Z',
    openedBy: null,
    completedAt: null,
    canceledAt: null,
    cancelReason: null,
    ...over
  };
}

function axiosLike(status: number, data: Record<string, unknown>) {
  return Object.assign(new Error('boom'), { response: { status, data } });
}

function tab(readOnly = false) {
  return render(
    <AntApp>
      <LeaseExitTab tenantId="t1" leaseId="l1" readOnly={readOnly} />
    </AntApp>
  );
}

describe('LeaseExitTab', () => {
  beforeEach(() => vi.resetAllMocks());

  it('propose d’ouvrir la sortie quand il n’y en a aucune', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(null);
    vi.mocked(exitService.openLeaseExit).mockResolvedValue(dossier());
    const user = userEvent.setup();
    tab();
    expect(await screen.findByText('Aucune sortie en cours pour ce bail.', {}, OPTS)).toBeInTheDocument();
    await user.click(screen.getByLabelText('Motif de la sortie'));
    await user.click(await screen.findByText('Congé du locataire', {}, OPTS));
    await user.click(screen.getByRole('button', { name: 'Ouvrir la sortie' }));
    await waitFor(() => expect(exitService.openLeaseExit).toHaveBeenCalled(), OPTS);
    expect(exitService.openLeaseExit).toHaveBeenCalledWith('t1', 'l1', {
      reason: 'TENANT_NOTICE',
      plannedDepartureDate: null
    });
    expect(await screen.findByTestId('step-ANNOUNCEMENT', {}, OPTS)).toBeInTheDocument();
  });

  it('recharge quand la sortie est déjà ouverte (409 EXIT_ALREADY_OPEN)', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValueOnce(null).mockResolvedValue(dossier());
    vi.mocked(exitService.openLeaseExit).mockRejectedValue(axiosLike(409, { code: 'EXIT_ALREADY_OPEN' }));
    const user = userEvent.setup();
    tab();
    await user.click(await screen.findByLabelText('Motif de la sortie', {}, OPTS));
    await user.click(await screen.findByText('Résiliation', {}, OPTS));
    await user.click(screen.getByRole('button', { name: 'Ouvrir la sortie' }));
    expect(await screen.findByTestId('step-CLOSING', {}, OPTS)).toBeInTheDocument();
    expect(exitService.getLeaseExit).toHaveBeenCalledTimes(2);
  });

  it('n’offre pas l’ouverture en lecture seule', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(null);
    tab(true);
    expect(await screen.findByText('Aucune sortie en cours pour ce bail.', {}, OPTS)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ouvrir la sortie' })).not.toBeInTheDocument();
  });

  it('rend les neuf cartes dans l’ordre des positions', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier());
    tab();
    await screen.findByTestId('step-ANNOUNCEMENT', {}, OPTS);
    const ids = screen.getAllByTestId(/^step-/).map(el => el.getAttribute('data-testid'));
    expect(ids).toEqual(CODES.map(c => `step-${c}`));
    expect(screen.getByTestId('step-CLOSING').getAttribute('data-readonly')).toBe('false');
  });

  it('en lecture seule, aucune action et cartes verrouillées', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier());
    tab(true);
    await screen.findByTestId('step-ANNOUNCEMENT', {}, OPTS);
    expect(screen.queryByRole('button', { name: 'Terminer la sortie' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annuler la sortie' })).not.toBeInTheDocument();
    expect(screen.getByTestId('step-ANNOUNCEMENT').getAttribute('data-readonly')).toBe('true');
  });

  it('liste les étapes manquantes sur 409 puis rafraîchit sur succès', async () => {
    const done = dossier({ status: 'COMPLETED', completedAt: '2026-12-20T10:00:00.000Z' });
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier());
    vi.mocked(exitService.completeExit)
      .mockRejectedValueOnce(
        axiosLike(409, {
          code: 'EXIT_STEP_ORDER',
          message: 'Des étapes obligatoires ne sont pas terminées.',
          errors: [
            { field: 'KEYS_HANDOVER', message: 'La remise des clés doit être enregistrée.' },
            { field: 'DEPOSIT_REFUND', message: 'Le dépôt doit être restitué.' }
          ]
        })
      )
      .mockResolvedValueOnce(done);
    const user = userEvent.setup();
    tab();
    await user.click(await screen.findByRole('button', { name: 'Terminer la sortie' }, OPTS));
    const dialog = await screen.findByRole('dialog', {}, OPTS);
    await user.click(within(dialog).getByRole('button', { name: 'Terminer la sortie' }));
    expect(
      await within(dialog).findByText('Des étapes obligatoires ne sont pas terminées.', {}, OPTS)
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/La remise des clés doit être enregistrée/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Le dépôt doit être restitué/)).toBeInTheDocument();
    // L'icône de chargement d'antd reste dans le nom accessible pendant son animation de sortie.
    await user.click(within(dialog).getByRole('button', { name: /Terminer la sortie/ }));
    expect(await screen.findByText(/Sortie terminée le/, {}, OPTS)).toBeInTheDocument();
    expect(screen.getByTestId('step-ANNOUNCEMENT').getAttribute('data-readonly')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Annuler la sortie' })).not.toBeInTheDocument();
  });

  it('exige un motif pour annuler', async () => {
    const canceled = dossier({
      status: 'CANCELED',
      canceledAt: '2026-12-12T10:00:00.000Z',
      cancelReason: 'Le locataire reste'
    });
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier());
    vi.mocked(exitService.cancelExit).mockResolvedValue(canceled);
    const user = userEvent.setup();
    tab();
    await user.click(await screen.findByRole('button', { name: 'Annuler la sortie' }, OPTS));
    const dialog = await screen.findByRole('dialog', {}, OPTS);
    const ok = within(dialog).getByRole('button', { name: 'Annuler la sortie' });
    expect(ok).toBeDisabled();
    await user.type(within(dialog).getByLabelText("Motif de l'annulation"), 'Le locataire reste');
    expect(ok).toBeEnabled();
    await user.click(ok);
    await waitFor(
      () => expect(exitService.cancelExit).toHaveBeenCalledWith('t1', 'exit-1', { reason: 'Le locataire reste' }),
      OPTS
    );
    expect(await screen.findByText(/Sortie annulée le/, {}, OPTS)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir une nouvelle sortie' })).toBeInTheDocument();
  });

  it('plafonne le motif d’annulation à 1000 caractères, avec compteur', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier());
    const user = userEvent.setup();
    tab();
    await user.click(await screen.findByRole('button', { name: 'Annuler la sortie' }, OPTS));
    const dialog = await screen.findByRole('dialog', {}, OPTS);
    const field = within(dialog).getByLabelText("Motif de l'annulation");
    expect(field).toHaveAttribute('maxlength', '1000');
    expect(within(dialog).getByText('0 / 1000')).toBeInTheDocument();
  });

  it('désactive l’annulation une fois les clés remises', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(dossier({ keysReturnedAt: '2026-12-09T09:00:00.000Z' }));
    tab();
    const button = await screen.findByRole('button', { name: 'Annuler la sortie' }, OPTS);
    expect(button).toBeDisabled();
    expect(screen.getByText(/ne peut plus être annulée/)).toBeInTheDocument();
  });

  it('alerte quand la date limite du dépôt est dépassée', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(
      dossier({
        keysReturnedAt: '2026-10-01T09:00:00.000Z',
        depositRefundDeadline: '2026-11-01',
        depositRefundDaysLeft: -5
      })
    );
    tab();
    expect(
      await screen.findByText('La date limite de restitution du dépôt de garantie est dépassée', {}, OPTS)
    ).toBeInTheDocument();
  });

  it('bail clos sans dépôt : aucune erreur d’écran', async () => {
    vi.mocked(exitService.getLeaseExit).mockResolvedValue(
      dossier({
        depositRefundDaysLeft: -5,
        depositRefundDeadline: '2026-11-01',
        provisionalStatement: statement({ depositHeld: '0.00', balance: '0.00' })
      })
    );
    tab();
    await screen.findByTestId('step-ANNOUNCEMENT', {}, OPTS);
    expect(
      screen.queryByText('La date limite de restitution du dépôt de garantie est dépassée')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Impossible de charger la sortie')).not.toBeInTheDocument();
  });

  it('affiche une erreur avec Réessayer, puis le droit refusé', async () => {
    vi.mocked(exitService.getLeaseExit).mockRejectedValueOnce(axiosLike(500, {})).mockResolvedValue(dossier());
    const user = userEvent.setup();
    tab();
    await user.click(await screen.findByRole('button', { name: /Réessayer/ }, OPTS));
    expect(await screen.findByTestId('step-ANNOUNCEMENT', {}, OPTS)).toBeInTheDocument();
  });

  it('droit refusé (403)', async () => {
    vi.mocked(exitService.getLeaseExit).mockRejectedValue(axiosLike(403, {}));
    tab();
    expect(await screen.findByText('Accès refusé', {}, OPTS)).toBeInTheDocument();
  });
});

function row(over: Partial<LeaseExitListRow> = {}): LeaseExitListRow {
  const full = dossier();
  const { provisionalStatement: _p, steps: _s, ...rest } = full;
  return {
    ...rest,
    lease: {
      id: 'lease-9',
      leaseNumber: 'BAIL-0009',
      status: 'ACTIVE',
      property: { id: 'p1', title: 'Villa des Lagunes', internalReference: null, address: null },
      renter: { clientId: 'c1', name: 'Awa Traoré' }
    },
    steps: CODES.map((code, i) => ({
      id: `r${i}`,
      code,
      position: i + 1,
      status: i < 4 ? ('DONE' as const) : ('TODO' as const),
      doneAt: null,
      doneBy: null,
      note: null,
      data: null
    })),
    ...over
  };
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="probe">{loc.pathname + loc.search}</div>;
}

function page() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/t1/rental/exits']}>
        <Routes>
          <Route path="/tenant/:tenantId/rental/exits" element={<LeaseExitsPage />} />
          <Route path="/tenant/:tenantId/rental/leases/:leaseId" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

describe('LeaseExitsPage', () => {
  beforeEach(() => vi.resetAllMocks());

  it('affiche les lignes, transmet le filtre « en retard » et ouvre la fiche du bail', async () => {
    vi.mocked(exitService.listExits).mockResolvedValue({
      data: [row({ depositRefundDeadline: '2026-11-01', depositRefundDaysLeft: -3 })],
      pagination: { page: 1, limit: 20, total: 1, totalPages: 1 }
    });
    const user = userEvent.setup();
    page();
    expect(await screen.findByText('BAIL-0009', {}, OPTS)).toBeInTheDocument();
    expect(screen.getByText('Villa des Lagunes')).toBeInTheDocument();
    expect(screen.getByText('Awa Traoré')).toBeInTheDocument();
    // Première étape ni faite ni sans objet : la cinquième.
    expect(screen.getByText('Remise des clés', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('Dépassée de 3 jour(s)')).toBeInTheDocument();
    expect(vi.mocked(exitService.listExits).mock.calls[0][1]).toMatchObject({ status: ['OPEN'], page: 1 });

    await user.click(screen.getByLabelText('Restitution du dépôt en retard'));
    await waitFor(() => {
      const last = vi.mocked(exitService.listExits).mock.calls.at(-1)?.[1];
      expect(last?.depositOverdue).toBe(true);
    }, OPTS);

    await user.click(screen.getByRole('button', { name: 'Ouvrir' }));
    expect((await screen.findByTestId('probe', {}, OPTS)).textContent).toBe(
      '/tenant/t1/rental/leases/lease-9?onglet=exit'
    );
  });

  it('affiche l’état vide', async () => {
    vi.mocked(exitService.listExits).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 }
    });
    page();
    expect(await screen.findByText('Aucune sortie en cours', {}, OPTS)).toBeInTheDocument();
  });
});

describe('ExitStepCard (étapes dépôt et attestation)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    permissionsDetenues = null;
  });

  function stepCard(code: ExitStepCode, exit: LeaseExitDossier, readOnly = false) {
    return import('../../components/rental/lease-endings/ExitStepCard').then(async () => {
      const actual = await vi.importActual<typeof import('../../components/rental/lease-endings/ExitStepCard')>(
        '../../components/rental/lease-endings/ExitStepCard'
      );
      const Card = actual.ExitStepCard;
      const step = exit.steps.find(s => s.code === code) as ExitStep;
      return render(
        <AntApp>
          <MemoryRouter initialEntries={['/start']}>
            <Routes>
              <Route
                path="/start"
                element={
                  <Card
                    tenantId="t1"
                    leaseId="l1"
                    exit={exit}
                    step={step}
                    readOnly={readOnly}
                    onChanged={() => undefined}
                  />
                }
              />
              <Route path="/tenant/:tenantId/rental/leases/:leaseId" element={<LocationProbe />} />
            </Routes>
          </MemoryRouter>
        </AntApp>
      );
    });
  }

  const locked = () =>
    dossier({
      keysReturnedAt: '2026-12-09T09:00:00.000Z',
      finalStatement: statement(),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });

  it('restitution du dépôt : active avec le droit, ouvre la fenêtre', async () => {
    permissionsDetenues = new Set(['RENTAL_DEPOSITS_EDIT']);
    const user = userEvent.setup();
    await stepCard('DEPOSIT_REFUND', locked());
    const button = await screen.findByRole('button', { name: 'Restituer le dépôt' }, OPTS);
    expect(button).toBeEnabled();
    await user.click(button);
    expect(await screen.findByText('refund-modal', {}, OPTS)).toBeInTheDocument();
  });

  it('restitution du dépôt : désactivée et expliquée sans le droit RENTAL_DEPOSITS_EDIT', async () => {
    permissionsDetenues = new Set(['RENTAL_LEASES_EDIT']);
    await stepCard('DEPOSIT_REFUND', locked());
    const button = await screen.findByRole('button', { name: 'Restituer le dépôt' }, OPTS);
    expect(button).toBeDisabled();
    expect(screen.getByText(/droit de modifier les dépôts de garantie/)).toBeInTheDocument();
  });

  it('attestation avec solde dû : deux navigations vers le contentieux, aucune génération', async () => {
    const exit = dossier({
      finalStatement: statement({ balance: '-50000.00' }),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });
    const user = userEvent.setup();
    await stepCard('END_CERTIFICATE', exit);
    expect(await screen.findByRole('button', { name: 'Mettre en place un échéancier' }, OPTS)).toBeInTheDocument();
    expect(screen.queryByText('Reconnaissance de dette')).not.toBeInTheDocument();
    expect(screen.queryByTestId('generate-PAYMENT_PLAN_AGREEMENT')).not.toBeInTheDocument();
    expect(screen.getByTestId('generate-LEASE_END_CERTIFICATE')).toBeDisabled();
    expect(screen.getByText(/^Le locataire doit encore 50\s?000\s+XOF\.$/u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ouvrir un dossier contentieux' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Mettre en place un échéancier' }));
    expect(await screen.findByTestId('probe', {}, OPTS)).toHaveTextContent('/tenant/t1/rental/leases/l1?onglet=legal');
  });

  it('attestation avec solde dû : « Ouvrir un dossier contentieux » navigue sans appel serveur', async () => {
    const exit = dossier({
      finalStatement: statement({ balance: '-50000.00' }),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });
    const user = userEvent.setup();
    await stepCard('END_CERTIFICATE', exit);
    await user.click(await screen.findByRole('button', { name: 'Ouvrir un dossier contentieux' }, OPTS));
    expect(await screen.findByTestId('probe', {}, OPTS)).toHaveTextContent('?onglet=legal');
    expect(exitService.getLeaseExit).not.toHaveBeenCalled();
  });

  it('attestation à solde nul : bouton de l’attestation de fin de bail actif', async () => {
    const exit = dossier({
      finalStatement: statement({ balance: '0.00' }),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });
    await stepCard('END_CERTIFICATE', exit);
    expect(await screen.findByTestId('generate-LEASE_END_CERTIFICATE', {}, OPTS)).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Mettre en place un échéancier' })).not.toBeInTheDocument();
  });

  it('les documents de sortie envoient le dossier de sortie (exitId) comme source', async () => {
    await stepCard('FINAL_STATEMENT', locked());
    const statementButton = await screen.findByTestId('generate-EXIT_FINAL_STATEMENT', {}, OPTS);
    expect(JSON.parse(statementButton.getAttribute('data-source') as string)).toEqual({ exitId: locked().id });
  });

  it('la lettre de restitution du dépôt envoie aussi l’exitId', async () => {
    const exit = locked();
    await stepCard('DEPOSIT_REFUND', exit);
    const refund = await screen.findByTestId('generate-DEPOSIT_REFUND_LETTER', {}, OPTS);
    expect(JSON.parse(refund.getAttribute('data-source') as string)).toEqual({ exitId: exit.id });
  });

  it('attestation avec solde à restituer et restitution non faite : désactivée et expliquée', async () => {
    const exit = dossier({
      finalStatement: statement({ balance: '25000.00' }),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });
    await stepCard('END_CERTIFICATE', exit);
    expect(await screen.findByTestId('generate-LEASE_END_CERTIFICATE', {}, OPTS)).toBeDisabled();
    expect(screen.getByText("Restituez d'abord le dépôt de garantie.")).toBeInTheDocument();
  });

  it('attestation avec solde à restituer et restitution faite : active', async () => {
    const base = dossier({
      finalStatement: statement({ balance: '25000.00' }),
      finalStatementLockedAt: '2026-12-10T10:00:00.000Z'
    });
    const exit = {
      ...base,
      steps: base.steps.map(s => (s.code === 'DEPOSIT_REFUND' ? { ...s, status: 'DONE' as const } : s))
    };
    await stepCard('END_CERTIFICATE', exit);
    expect(await screen.findByTestId('generate-LEASE_END_CERTIFICATE', {}, OPTS)).toBeEnabled();
    expect(screen.queryByText("Restituez d'abord le dépôt de garantie.")).not.toBeInTheDocument();
  });
});
