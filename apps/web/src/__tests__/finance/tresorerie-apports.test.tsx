import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { Tresorerie } from '../../pages/finance/Tresorerie';
import type { TreasuryAccountDto, TreasuryFundingDto } from '../../services/treasury-service';

/**
 * Trésorerie — onglet « Apports » : enregistrement d'un apport (apport du
 * dirigeant, appel de fonds, solde d'ouverture), liste et annulation.
 *
 * Même montage que `tresorerie.test.tsx` : le service est mocké en entier
 * (Vitest refuse un import non déclaré) et le droit
 * `FINANCE_TREASURY_FUNDING` se règle par `droitApport`.
 */

const listTreasuryAccounts = vi.fn();
const listTreasuryFundings = vi.fn();
const createTreasuryFunding = vi.fn();
const voidTreasuryFunding = vi.fn();

vi.mock('../../services/treasury-service', () => ({
  listTreasuryAccounts: (...a: unknown[]) => listTreasuryAccounts(...a),
  createTreasuryAccount: vi.fn(),
  updateTreasuryAccount: vi.fn(),
  listTreasuryTransfers: vi.fn().mockResolvedValue([]),
  createTreasuryTransfer: vi.fn(),
  voidTreasuryTransfer: vi.fn(),
  getWithholdingSummary: vi
    .fn()
    .mockResolvedValue({ enabled: true, accountNumber: '4478', collected: 0, remitted: 0, due: 0 }),
  listTaxRemittances: vi.fn().mockResolvedValue([]),
  createTaxRemittance: vi.fn(),
  voidTaxRemittance: vi.fn(),
  listTreasuryFundings: (...a: unknown[]) => listTreasuryFundings(...a),
  createTreasuryFunding: (...a: unknown[]) => createTreasuryFunding(...a),
  voidTreasuryFunding: (...a: unknown[]) => voidTreasuryFunding(...a)
}));

let droitApport = true;
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    isLoading: false,
    isAuthenticated: true,
    activeTenantId: 'agence-1',
    hasPermission: (_tenantId: string, permission: string | string[]) =>
      droitApport && [permission].flat().includes('FINANCE_TREASURY_FUNDING')
  })
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

function compte(overrides: Partial<TreasuryAccountDto> = {}): TreasuryAccountDto {
  return {
    id: 'compte-caisse-1',
    kind: 'CASH',
    label: 'Caisse agence Cocody',
    accountNumber: '5711',
    mmOperator: null,
    bankName: null,
    bankAccountRef: null,
    isDefault: true,
    isActive: true,
    balance: 250_000,
    ...overrides
  };
}

function apport(overrides: Partial<TreasuryFundingDto> = {}): TreasuryFundingDto {
  return {
    id: 'app-1',
    number: 'APP-2026-0001',
    kind: 'OPENING_BALANCE',
    treasuryAccountId: 'compte-caisse-1',
    treasuryLabel: 'Caisse agence Cocody',
    amount: 500_000,
    fundedAt: '2026-12-01',
    notes: 'Ouverture de la caisse',
    status: 'VALIDATED',
    voidReason: null,
    voidedAt: null,
    ...overrides
  };
}

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/finance/tresorerie']}>
          <Routes>
            <Route path="/tenant/:tenantId/finance/tresorerie" element={<Tresorerie />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

async function ouvrirOngletApports(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText('Caisse agence Cocody', {}, { timeout: 8000 });
  await user.click(screen.getByRole('tab', { name: 'Apports' }));
}

/** Ouvre le formulaire depuis l'onglet Apports et le renvoie. */
async function ouvrirFormulaire(user: ReturnType<typeof userEvent.setup>) {
  await ouvrirOngletApports(user);
  await screen.findByText(/Aucun apport enregistré/, {}, { timeout: 8000 });
  await user.click(screen.getAllByRole('button', { name: /Enregistrer un apport/ })[0]);
  return screen.findByRole('dialog');
}

beforeEach(() => {
  vi.clearAllMocks();
  droitApport = true;
  listTreasuryAccounts.mockResolvedValue([compte()]);
  listTreasuryFundings.mockResolvedValue([]);
});

describe('Trésorerie — droit d’enregistrer un apport', () => {
  it('propose le bouton dans l’onglet Comptes et dans l’onglet Apports avec le droit', async () => {
    const user = userEvent.setup({ delay: null });
    mount();

    await screen.findByText('Caisse agence Cocody', {}, { timeout: 8000 });
    expect(screen.getByRole('button', { name: /Enregistrer un apport/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouveau compte/ })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Apports' }));
    await screen.findByText(/Aucun apport enregistré/, {}, { timeout: 8000 });
    expect(screen.getAllByRole('button', { name: /Enregistrer un apport/ }).length).toBeGreaterThan(0);
  });

  it('masque tout sans le droit, mais laisse la liste lisible', async () => {
    droitApport = false;
    listTreasuryFundings.mockResolvedValue([apport()]);
    const user = userEvent.setup({ delay: null });
    mount();

    await screen.findByText('Caisse agence Cocody', {}, { timeout: 8000 });
    expect(screen.queryByRole('button', { name: /Enregistrer un apport/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Apports' }));
    expect(await screen.findByText('APP-2026-0001', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enregistrer un apport/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Annuler l’apport/ })).not.toBeInTheDocument();
  });
});

describe('Trésorerie — formulaire d’apport', () => {
  it('exige le compte et le montant, et n’appelle pas l’API', async () => {
    const user = userEvent.setup({ delay: null });
    mount();
    const dialogue = await ouvrirFormulaire(user);

    await user.click(within(dialogue).getByRole('button', { name: 'Enregistrer l’apport' }));

    expect(await within(dialogue).findByText('Le compte de trésorerie est obligatoire.')).toBeInTheDocument();
    expect(within(dialogue).getByText('Le montant est obligatoire.')).toBeInTheDocument();
    expect(createTreasuryFunding).not.toHaveBeenCalled();
  });

  it('affiche l’aide du type choisi', async () => {
    const user = userEvent.setup({ delay: null });
    mount();
    const dialogue = await ouvrirFormulaire(user);

    expect(within(dialogue).getByText(/compte courant d'associé et reste dû à l'associé/)).toBeInTheDocument();

    await user.click(within(dialogue).getByLabelText('Type'));
    await user.click(await screen.findByText('Solde d’ouverture'));
    expect(within(dialogue).getByText(/compte d'attente, que votre comptable pourra reclasser/)).toBeInTheDocument();

    await user.click(within(dialogue).getByLabelText('Type'));
    await user.click(await screen.findByText('Appel de fonds (chantier)'));
    expect(within(dialogue).getByText(/avances et acomptes reçus/)).toBeInTheDocument();
  });

  it('ne propose que les comptes actifs de caisse, banque ou Mobile Money, avec leur solde', async () => {
    listTreasuryAccounts.mockResolvedValue([
      compte(),
      compte({ id: 'cheques', kind: 'CHECKS_TO_CASH', label: 'Chèques en attente', accountNumber: '513' }),
      compte({ id: 'ancien', label: 'Ancienne caisse', accountNumber: '5712', isActive: false })
    ]);
    const user = userEvent.setup({ delay: null });
    mount();
    const dialogue = await ouvrirFormulaire(user);

    await user.click(within(dialogue).getByLabelText('Compte de trésorerie'));
    expect(await screen.findByText('Caisse agence Cocody (5711) · Caisse')).toBeInTheDocument();
    expect(screen.queryByText(/Chèques en attente/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Ancienne caisse/)).not.toBeInTheDocument();

    await user.click(screen.getByText('Caisse agence Cocody (5711) · Caisse'));
    expect(await within(dialogue).findByText(/Solde actuel :/)).toBeInTheDocument();
  });

  it('signale l’absence de compte éligible et bloque l’enregistrement', async () => {
    listTreasuryAccounts.mockResolvedValue([compte({ kind: 'CARDS_TO_CASH', label: 'Cartes', accountNumber: '515' })]);
    const user = userEvent.setup({ delay: null });
    mount();
    await screen.findByText('Cartes', {}, { timeout: 8000 });
    await user.click(screen.getByRole('tab', { name: 'Apports' }));
    await screen.findByText(/Aucun apport enregistré/, {}, { timeout: 8000 });
    await user.click(screen.getAllByRole('button', { name: /Enregistrer un apport/ })[0]);
    const dialogue = await screen.findByRole('dialog');

    expect(
      within(dialogue).getByText(/Aucun compte de caisse, de banque ou de Mobile Money actif/)
    ).toBeInTheDocument();
    expect(within(dialogue).getByRole('button', { name: 'Enregistrer l’apport' })).toBeDisabled();
  });

  it.each([
    ['PARTNER_CONTRIBUTION', null],
    ['CAPITAL_CALL', 'Appel de fonds (chantier)'],
    ['OPENING_BALANCE', 'Solde d’ouverture']
  ] as const)(
    'enregistre un apport de type %s et rafraîchit les soldes',
    async (kind, libelle) => {
      createTreasuryFunding.mockResolvedValue(apport({ kind }));
      const user = userEvent.setup({ delay: null });
      mount();
      const dialogue = await ouvrirFormulaire(user);

      if (libelle) {
        await user.click(within(dialogue).getByLabelText('Type'));
        await user.click(await screen.findByText(libelle));
      }
      await user.click(within(dialogue).getByLabelText('Compte de trésorerie'));
      await user.click(await screen.findByText('Caisse agence Cocody (5711) · Caisse'));
      await user.type(within(dialogue).getByLabelText('Montant (FCFA)'), '100000');
      await user.type(within(dialogue).getByLabelText('Notes (facultatif)'), 'Mise de fonds');

      const appelsComptesAvant = listTreasuryAccounts.mock.calls.length;
      await user.click(within(dialogue).getByRole('button', { name: 'Enregistrer l’apport' }));

      await waitFor(() => expect(createTreasuryFunding).toHaveBeenCalledTimes(1));
      expect(createTreasuryFunding).toHaveBeenCalledWith('agence-1', {
        kind,
        treasuryAccountId: 'compte-caisse-1',
        amount: 100_000,
        fundedAt: dayjs().format('YYYY-MM-DD'),
        notes: 'Mise de fonds'
      });
      expect(await screen.findByText('Apport enregistré')).toBeInTheDocument();
      // Les soldes sont rechargés après l'enregistrement.
      await waitFor(() => expect(listTreasuryAccounts.mock.calls.length).toBeGreaterThan(appelsComptesAvant));
    },
    90000
  );

  it('affiche l’erreur du serveur et garde le formulaire ouvert', async () => {
    createTreasuryFunding.mockRejectedValue({
      response: { data: { message: 'Le compte choisi ne peut pas recevoir un apport.' } }
    });
    const user = userEvent.setup({ delay: null });
    mount();
    const dialogue = await ouvrirFormulaire(user);

    await user.click(within(dialogue).getByLabelText('Compte de trésorerie'));
    await user.click(await screen.findByText('Caisse agence Cocody (5711) · Caisse'));
    await user.type(within(dialogue).getByLabelText('Montant (FCFA)'), '5000');
    await user.click(within(dialogue).getByRole('button', { name: 'Enregistrer l’apport' }));

    expect(await screen.findByText('Le compte choisi ne peut pas recevoir un apport.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  }, 90000);
});

describe('Trésorerie — liste des apports', () => {
  it('affiche les colonnes, le statut et n’offre l’annulation que sur un apport validé', async () => {
    listTreasuryFundings.mockResolvedValue([
      apport(),
      apport({
        id: 'app-2',
        number: 'APP-2026-0002',
        kind: 'PARTNER_CONTRIBUTION',
        amount: 200_000,
        notes: null,
        status: 'VOIDED',
        voidReason: 'Erreur'
      })
    ]);
    const user = userEvent.setup({ delay: null });
    mount();
    await ouvrirOngletApports(user);

    expect(await screen.findByText('APP-2026-0001', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getByText('APP-2026-0002')).toBeInTheDocument();
    for (const entete of ['N°', 'Date', 'Type', 'Compte', 'Montant', 'Notes', 'Statut']) {
      expect(screen.getByRole('columnheader', { name: entete })).toBeInTheDocument();
    }
    expect(screen.getByText('Solde d’ouverture')).toBeInTheDocument();
    expect(screen.getByText('Apport de l’associé / du dirigeant')).toBeInTheDocument();
    expect(screen.getByText('Ouverture de la caisse')).toBeInTheDocument();
    expect(screen.getByText('Validé')).toBeInTheDocument();
    expect(screen.getByText('Annulée')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: 'Annuler l’apport APP-2026-0001' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Annuler l’apport APP-2026-0002' })).not.toBeInTheDocument();
  });

  it('affiche l’état vide', async () => {
    const user = userEvent.setup({ delay: null });
    mount();
    await ouvrirOngletApports(user);

    expect(
      await screen.findByText(
        "Aucun apport enregistré. Enregistrez un apport ou un solde d'ouverture pour alimenter la trésorerie avant de payer.",
        {},
        { timeout: 8000 }
      )
    ).toBeInTheDocument();
  });

  it('annule un apport avec un motif obligatoire', async () => {
    listTreasuryFundings.mockResolvedValue([apport()]);
    voidTreasuryFunding.mockResolvedValue(apport({ status: 'VOIDED' }));
    const user = userEvent.setup({ delay: null });
    mount();
    await ouvrirOngletApports(user);
    await screen.findByText('APP-2026-0001', {}, { timeout: 8000 });

    await user.click(screen.getByRole('button', { name: 'Annuler l’apport APP-2026-0001' }));
    const dialogue = await screen.findByRole('dialog');
    expect(
      within(dialogue).getByText(
        "Annuler un apport reprend l'argent du compte : l'annulation est refusée si le solde devient négatif."
      )
    ).toBeInTheDocument();

    // Aucun motif : l'annulation ne part pas.
    await user.click(within(dialogue).getByRole('button', { name: 'Annuler l’apport' }));
    expect(voidTreasuryFunding).not.toHaveBeenCalled();

    await user.type(within(dialogue).getByLabelText("Motif de l'annulation"), 'Saisi sur le mauvais compte');
    await user.click(within(dialogue).getByRole('button', { name: 'Annuler l’apport' }));

    await waitFor(() =>
      expect(voidTreasuryFunding).toHaveBeenCalledWith('agence-1', 'app-1', { reason: 'Saisi sur le mauvais compte' })
    );
  }, 90000);

  it('affiche le refus du serveur quand l’annulation rendrait le solde négatif', async () => {
    listTreasuryFundings.mockResolvedValue([apport()]);
    voidTreasuryFunding.mockRejectedValue({
      response: { data: { message: 'Solde insuffisant : l’annulation rendrait le compte négatif.' } }
    });
    const user = userEvent.setup({ delay: null });
    mount();
    await ouvrirOngletApports(user);
    await screen.findByText('APP-2026-0001', {}, { timeout: 8000 });

    await user.click(screen.getByRole('button', { name: 'Annuler l’apport APP-2026-0001' }));
    const dialogue = await screen.findByRole('dialog');
    await user.type(within(dialogue).getByLabelText("Motif de l'annulation"), 'Erreur de compte');
    await user.click(within(dialogue).getByRole('button', { name: 'Annuler l’apport' }));

    expect(await screen.findByText('Solde insuffisant : l’annulation rendrait le compte négatif.')).toBeInTheDocument();
  }, 90000);
});
