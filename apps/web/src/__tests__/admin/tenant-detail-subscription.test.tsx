import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter } from 'react-router-dom';
import { SubscriptionTab } from '../../components/admin/tenant-detail/SubscriptionTab';

/**
 * Onglet Abonnement de la fiche agence (vague 2, lot C) — abonnements par
 * packs. `services/subscription-v2-service.ts` est mocké en entier : Vitest
 * refuse tout import qu'un `vi.mock` ne déclare pas explicitement.
 */

const getSubscriptionOverview = vi.fn();
const listCatalog = vi.fn();
const previewNextInvoice = vi.fn();
const addSubscriptionItem = vi.fn();
const removeSubscriptionItem = vi.fn();
const grantCapacityOverride = vi.fn();
const revokeCapacityOverride = vi.fn();
const updateSubscriptionSettings = vi.fn();
const updateSubscriptionItem = vi.fn();
const listExtensionRequests = vi.fn();
const changeSubscriptionPack = vi.fn();

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
const handleExtensionRequest = vi.fn();
const setSubscriptionManualReadOnly = vi.fn();
const clearSubscriptionManualReadOnly = vi.fn();

vi.mock('../../services/subscription-v2-service', () => ({
  getSubscriptionOverview: (...a: unknown[]) => getSubscriptionOverview(...a),
  listCatalog: (...a: unknown[]) => listCatalog(...a),
  previewNextInvoice: (...a: unknown[]) => previewNextInvoice(...a),
  addSubscriptionItem: (...a: unknown[]) => addSubscriptionItem(...a),
  removeSubscriptionItem: (...a: unknown[]) => removeSubscriptionItem(...a),
  changeSubscriptionPack: (...a: unknown[]) => changeSubscriptionPack(...a),
  grantCapacityOverride: (...a: unknown[]) => grantCapacityOverride(...a),
  revokeCapacityOverride: (...a: unknown[]) => revokeCapacityOverride(...a),
  updateSubscriptionSettings: (...a: unknown[]) => updateSubscriptionSettings(...a),
  setSubscriptionManualReadOnly: (...a: unknown[]) => setSubscriptionManualReadOnly(...a),
  clearSubscriptionManualReadOnly: (...a: unknown[]) => clearSubscriptionManualReadOnly(...a)
}));

vi.mock('../../services/subscription-extras-service', () => ({
  updateSubscriptionItem: (...a: unknown[]) => updateSubscriptionItem(...a),
  listExtensionRequests: (...a: unknown[]) => listExtensionRequests(...a),
  handleExtensionRequest: (...a: unknown[]) => handleExtensionRequest(...a)
}));

const OVERVIEW = {
  subscription: {
    id: 'sub-1',
    tenantId: 'tenant-1',
    planKey: null,
    billingCycle: 'MONTHLY' as const,
    status: 'ACTIVE' as const,
    startAt: '2026-01-01T00:00:00.000Z',
    currentPeriodStart: '2026-01-01T00:00:00.000Z',
    currentPeriodEnd: '2026-02-01T00:00:00.000Z',
    cancelAt: null,
    canceledAt: null,
    trialEndsAt: null,
    pastDueAt: null,
    graceDays: 7,
    quotaPolicy: 'BILL_OVERAGE' as const,
    comboDiscountPercent: 10,
    nextBillingAt: '2026-02-01T00:00:00.000Z',
    manualReadOnlyAt: null,
    manualReadOnlyReason: null
  },
  items: [
    {
      id: 'item-1',
      code: 'AGENCE',
      kind: 'PACK' as const,
      name: 'Agence',
      quantity: 1,
      unitMonthlyPrice: 29_900,
      unitSetupPrice: 0,
      discountPercent: 0,
      status: 'ACTIVE' as const,
      startsAt: '2026-01-01T00:00:00.000Z',
      endsAt: null,
      endReason: null,
      replacesItemId: null,
      billedThrough: null,
      note: null
    }
  ],
  overrides: [],
  pendingLines: [],
  entitlements: {
    tenantId: 'tenant-1',
    subscriptionId: 'sub-1',
    status: 'ACTIVE' as const,
    phase: 'ACTIVE' as const,
    readOnly: false,
    readOnlyReason: null,
    manualReadOnlyAt: null,
    manualReadOnlyReason: null,
    trialEndsAt: null,
    graceEndsAt: null,
    billingCycle: 'MONTHLY' as const,
    currentPeriodStart: '2026-01-01T00:00:00.000Z',
    currentPeriodEnd: '2026-02-01T00:00:00.000Z',
    packs: ['AGENCE'],
    modules: ['MODULE_AGENCY'],
    moduleAccess: { MODULE_AGENCY: 'FULL', MODULE_SYNDIC: 'NONE', MODULE_PROMOTER: 'NONE' },
    features: [],
    capacities: {
      LOTS: { included: 100, extensions: 0, overrides: 0, limit: 100, used: 90, remaining: 10, overBy: 0 },
      COPROPRIETES: { included: 0, extensions: 0, overrides: 0, limit: 0, used: 0, remaining: 0, overBy: 0 },
      CHANTIERS: { included: 0, extensions: 0, overrides: 0, limit: 0, used: 0, remaining: 0, overBy: 0 }
    },
    quotaPolicy: 'BILL_OVERAGE' as const,
    enforcement: 'enforce' as const,
    computedAt: '2026-01-15T00:00:00.000Z'
  }
};

const CATALOG = [
  {
    id: 'c-1',
    code: 'AGENCE',
    kind: 'PACK' as const,
    name: 'Agence',
    description: null,
    monthlyPrice: 29_900,
    setupPrice: 100_000,
    modules: ['MODULE_AGENCY'],
    exclusiveGroup: null,
    rules: null,
    isSellable: true,
    sortOrder: 10,
    capacities: { LOTS: 100 }
  }
];

const INVOICE_PREVIEW = {
  tenantId: 'tenant-1',
  issuer: { name: 'Alliance Consultants' },
  billingCycle: 'MONTHLY' as const,
  periodStart: '2026-02-01T00:00:00.000Z',
  periodEnd: '2026-03-01T00:00:00.000Z',
  pendingLineIds: [],
  quotaPolicy: 'BILL_OVERAGE' as const,
  // La ligne TAX vient aussi de l'API : la liste HT ne doit pas la reprendre (« TVA 18 % » une seule fois).
  lines: [
    { kind: 'PACK' as const, label: 'Agence', code: 'AGENCE', quantity: 1, unitPrice: 29_900, amount: 29_900 },
    { kind: 'TAX' as const, label: 'TVA 18 %', quantity: 1, unitPrice: 5_382, amount: 5_382 }
  ],
  amountExclTax: 29_900,
  taxRate: 18,
  taxAmount: 5_382,
  amountTotal: 35_282
};

function mount(initial = '/admin/tenants/tenant-1?onglet=subscription') {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={[initial]}>
        <SubscriptionTab tenantId="tenant-1" tenantName="Agence Demo" />
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getSubscriptionOverview.mockResolvedValue(OVERVIEW);
  listCatalog.mockResolvedValue(CATALOG);
  previewNextInvoice.mockResolvedValue(INVOICE_PREVIEW);
  listExtensionRequests.mockResolvedValue([
    {
      id: 'req-1',
      tenantId: 'tenant-1',
      requestedByUserId: 'user-1',
      requestedByName: 'Awa Koné',
      catalogCode: null,
      catalogName: null,
      quantity: null,
      message: 'Il nous faut 50 lots de plus',
      status: 'OPEN',
      handledAt: null,
      handledByUserId: null,
      handledNote: null,
      createdAt: '2026-01-10T00:00:00.000Z'
    }
  ]);
});

describe('SubscriptionTab — abonnement par packs', () => {
  it('affiche le pack en vigueur, le cycle, le statut et la consommation de lots', async () => {
    mount();

    expect(await screen.findByText('Abonnement')).toBeInTheDocument();
    expect(screen.getAllByText('Agence').length).toBeGreaterThan(0);
    expect(screen.getByText('Mensuel')).toBeInTheDocument();
    expect(screen.getByText('90 / 100')).toBeInTheDocument();
  });

  // P6-06 : « Actifs » sans plafond (pack Agence) n'est pas un dépassement.
  it("n'alerte pas sur une capacité facultative sans plafond", async () => {
    getSubscriptionOverview.mockResolvedValue({
      ...OVERVIEW,
      entitlements: {
        ...OVERVIEW.entitlements,
        capacities: {
          ...OVERVIEW.entitlements.capacities,
          ACTIFS: { included: 0, extensions: 0, overrides: 0, limit: 0, used: 62, remaining: 0, overBy: 62 }
        }
      }
    });
    mount();

    expect(await screen.findByText('Nombre d’actifs')).toBeInTheDocument();
    expect(screen.getByText(/Non applicable à ce pack/)).toBeInTheDocument();
    expect(screen.queryByText('62 / 0')).not.toBeInTheDocument();
    expect(screen.queryByText(/au-delà du plafond/)).not.toBeInTheDocument();
  });

  it("affiche l'aperçu de la prochaine facture avec TVA et total TTC", async () => {
    mount();

    // Section repliée : l'en-tête est là, l'aperçu n'a pas encore été demandé.
    fireEvent.click(await screen.findByText('Prochaine facture (aperçu)'));
    expect(await screen.findByText('TVA 18 %')).toBeInTheDocument();
    expect(screen.getByText('Total TTC')).toBeInTheDocument();
  });

  it("ne lit ni l'aperçu de facture ni les demandes d'extension tant que leur section est fermée", async () => {
    mount();

    await screen.findByText('Abonnement');
    expect(screen.getByText("Demandes d'extension")).toBeInTheDocument();
    expect(previewNextInvoice).not.toHaveBeenCalled();
    expect(listExtensionRequests).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Demandes d'extension"));
    await waitFor(() => expect(listExtensionRequests).toHaveBeenCalledTimes(1));
    expect(listExtensionRequests).toHaveBeenCalledWith('tenant-1');
    expect(previewNextInvoice).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Prochaine facture (aperçu)'));
    await waitFor(() => expect(previewNextInvoice).toHaveBeenCalledTimes(1));
  });

  it('retire un élément à l’échéance après confirmation', async () => {
    removeSubscriptionItem.mockResolvedValue({
      item: OVERVIEW.items[0],
      remainder: null,
      immediate: false,
      modules: null
    });
    mount();

    await screen.findByText('Abonnement');
    fireEvent.click(screen.getByRole('button', { name: 'Retirer à l’échéance' }));

    const dialogue = await screen.findByRole('dialog');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Retirer à l’échéance' }));

    await waitFor(() => expect(removeSubscriptionItem).toHaveBeenCalledWith('tenant-1', 'item-1', {}));
  });

  describe('changement de palier Patrimoine', () => {
    const patrimoine = (code: string, name: string) => ({
      ...OVERVIEW,
      items: [{ ...OVERVIEW.items[0], id: 'item-p', code, name }]
    });

    it('montée vers le Pro : confirmation immédiate au prorata', async () => {
      getSubscriptionOverview.mockResolvedValue(patrimoine('PATRIMOINE_ESSENTIEL', 'Patrimoine Essentiel'));
      const user = userEvent.setup();
      mount();

      await screen.findByText('Abonnement');
      await user.click(screen.getByRole('button', { name: 'Passer au Pro' }));
      const dialogue = await screen.findByRole('dialog');
      expect(within(dialogue).getByText(/immédiatement/)).toBeInTheDocument();
      expect(within(dialogue).getByText(/au prorata/)).toBeInTheDocument();
    });

    it("descente vers l'Essentiel : confirmation à l'échéance, sans prorata", async () => {
      getSubscriptionOverview.mockResolvedValue(patrimoine('PATRIMOINE_PRO', 'Patrimoine Pro'));
      const user = userEvent.setup();
      mount();

      await screen.findByText('Abonnement');
      await user.click(screen.getByRole('button', { name: "Passer à l'Essentiel" }));
      const dialogue = await screen.findByRole('dialog');
      expect(within(dialogue).getByText(/à l'échéance/)).toBeInTheDocument();
      expect(within(dialogue).getByText(/sans prorata/)).toBeInTheDocument();
      expect(within(dialogue).queryByText(/immédiatement/)).not.toBeInTheDocument();
    });

    it("pendant l'essai : une seule phrase, immédiat et sans prorata, sans le texte normal", async () => {
      const essai = patrimoine('PATRIMOINE_PRO', 'Patrimoine Pro');
      getSubscriptionOverview.mockResolvedValue({
        ...essai,
        subscription: { ...essai.subscription, status: 'TRIALING' as const }
      });
      const user = userEvent.setup();
      mount();

      await screen.findByText('Abonnement');
      await user.click(screen.getByRole('button', { name: "Passer à l'Essentiel" }));
      const dialogue = await screen.findByRole('dialog');
      expect(
        within(dialogue).getByText("Pendant l'essai, le changement est immédiat et sans prorata.")
      ).toBeInTheDocument();
      expect(within(dialogue).queryByText(/à l'échéance/)).not.toBeInTheDocument();
      expect(within(dialogue).queryByText(/au prorata de la période/)).not.toBeInTheDocument();
    });

    it("sens déduit du prix catalogue, comme l'API : cible moins chère que le prix figé = descente", async () => {
      // Essentiel figé à 20 000 alors que le Pro du catalogue vaut 15 000 :
      // l'API (changePack) programme le changement à l'échéance.
      const essentiel = patrimoine('PATRIMOINE_ESSENTIEL', 'Patrimoine Essentiel');
      getSubscriptionOverview.mockResolvedValue({
        ...essentiel,
        items: [{ ...essentiel.items[0], unitMonthlyPrice: 20_000 }]
      });
      listCatalog.mockResolvedValue([
        ...CATALOG,
        { ...CATALOG[0], id: 'c-pro', code: 'PATRIMOINE_PRO', name: 'Patrimoine Pro', monthlyPrice: 15_000 }
      ]);
      const user = userEvent.setup();
      mount();

      await screen.findByText('Abonnement');
      await user.click(screen.getByRole('button', { name: 'Passer au Pro' }));
      const dialogue = await screen.findByRole('dialog');
      expect(within(dialogue).getByText(/à l'échéance/)).toBeInTheDocument();
      expect(within(dialogue).queryByText(/immédiatement/)).not.toBeInTheDocument();
    });

    it("descente confirmée (immediate: false) : « Changement programmé à l'échéance »", async () => {
      getSubscriptionOverview.mockResolvedValue(patrimoine('PATRIMOINE_PRO', 'Patrimoine Pro'));
      changeSubscriptionPack.mockResolvedValue({ immediate: false, upgrade: false });
      const user = userEvent.setup();
      mount();

      await screen.findByText('Abonnement');
      await user.click(screen.getByRole('button', { name: "Passer à l'Essentiel" }));
      const dialogue = await screen.findByRole('dialog');
      await user.click(within(dialogue).getByRole('button', { name: 'Changer de pack' }));

      await waitFor(() =>
        expect(changeSubscriptionPack).toHaveBeenCalledWith('tenant-1', {
          fromCodes: ['PATRIMOINE_PRO'],
          toCode: 'PATRIMOINE_ESSENTIEL'
        })
      );
      expect(await screen.findByText("Changement programmé à l'échéance")).toBeInTheDocument();
      expect(screen.queryByText('Pack changé')).not.toBeInTheDocument();
    });

    it('montée confirmée (immediate: true) : « Pack changé »', async () => {
      getSubscriptionOverview.mockResolvedValue(patrimoine('PATRIMOINE_ESSENTIEL', 'Patrimoine Essentiel'));
      changeSubscriptionPack.mockResolvedValue({ immediate: true, upgrade: true });
      const user = userEvent.setup();
      mount();

      await screen.findByText('Abonnement');
      await user.click(screen.getByRole('button', { name: 'Passer au Pro' }));
      const dialogue = await screen.findByRole('dialog');
      await user.click(within(dialogue).getByRole('button', { name: 'Changer de pack' }));

      await waitFor(() =>
        expect(changeSubscriptionPack).toHaveBeenCalledWith('tenant-1', {
          fromCodes: ['PATRIMOINE_ESSENTIEL'],
          toCode: 'PATRIMOINE_PRO'
        })
      );
      expect(await screen.findByText('Pack changé')).toBeInTheDocument();
      expect(screen.queryByText("Changement programmé à l'échéance")).not.toBeInTheDocument();
    });
  });

  it('accorde une dérogation de capacité', async () => {
    grantCapacityOverride.mockResolvedValue({ id: 'ov-1' });
    const user = userEvent.setup();
    mount();

    await screen.findByText('Abonnement');
    await user.click(screen.getByRole('button', { name: 'Accorder une dérogation' }));

    const dialogue = await screen.findByRole('dialog');
    // Motif éprouvé du dépôt (voir l'ancienne version de ce test) : le
    // `<Select>` d'AntD s'ouvre sur `mousedown`, pas sur `click`, et son
    // option n'est reconnue par le lecteur d'écran qu'à travers
    // `.ant-select-item`, pas `role="option"`.
    fireEvent.mouseDown(within(dialogue).getByRole('combobox'));
    const option = await waitFor(() => {
      const candidat = screen.getAllByText('Lots').find(el => el.closest('.ant-select-item'));
      if (!candidat) throw new Error('Option « Lots » introuvable');
      return candidat;
    });
    fireEvent.click(option);

    const delta = within(dialogue).getByRole('spinbutton');
    await user.clear(delta);
    await user.type(delta, '30');

    await user.type(
      within(dialogue).getByPlaceholderText('Ex. : Reprise, geste commercial…'),
      'Reprise après dépassement'
    );
    await user.click(within(dialogue).getByRole('button', { name: 'Accorder' }));

    await waitFor(() => expect(grantCapacityOverride).toHaveBeenCalled());
    expect(grantCapacityOverride.mock.calls[0][1]).toMatchObject({
      capacityKey: 'LOTS',
      delta: 30,
      reason: 'Reprise après dépassement'
    });
  });
});

describe('SubscriptionTab — vague 3 : modification d’un élément et demandes d’extension', () => {
  it('modifie la remise en un seul appel PATCH, sans retrait ni ré-ajout', async () => {
    updateSubscriptionItem.mockResolvedValue({ ...OVERVIEW.items[0], discountPercent: 15 });
    const user = userEvent.setup();
    mount();

    await screen.findByText('Abonnement');
    await user.click(screen.getByRole('button', { name: 'Modifier' }));
    const dialogue = await screen.findByRole('dialog');
    const remise = within(dialogue).getByRole('spinbutton', { name: 'Remise (%)' });
    await user.clear(remise);
    await user.type(remise, '15');
    await user.click(within(dialogue).getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() =>
      expect(updateSubscriptionItem).toHaveBeenCalledWith('tenant-1', 'item-1', { discountPercent: 15 })
    );
    expect(removeSubscriptionItem).not.toHaveBeenCalled();
    expect(addSubscriptionItem).not.toHaveBeenCalled();
  });

  it('affiche les demandes d’extension et marque une demande traitée', async () => {
    handleExtensionRequest.mockResolvedValue({});
    mount();

    fireEvent.click(await screen.findByText("Demandes d'extension"));
    expect(await screen.findByText('Il nous faut 50 lots de plus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Marquer traitée' }));
    await waitFor(() =>
      expect(handleExtensionRequest).toHaveBeenCalledWith('tenant-1', 'req-1', { status: 'HANDLED' })
    );
  });
});

describe('SubscriptionTab — recherche dans les demandes d’extension (locale)', () => {
  it('filtre les demandes sans accent ni casse, et propose d’effacer quand rien ne correspond', async () => {
    mount();
    fireEvent.click(await screen.findByText("Demandes d'extension"));
    expect(await screen.findByText('Il nous faut 50 lots de plus')).toBeInTheDocument();

    const box = screen.getByPlaceholderText('Message, demandeur, offre…');
    fireEvent.change(box, { target: { value: 'KONE' } });
    fireEvent.keyDown(box, { key: 'Enter', code: 'Enter', keyCode: 13 });
    // « Awa Koné » (demandeur) correspond sans tenir compte des accents ni de la casse.
    expect(await screen.findByText('Il nous faut 50 lots de plus')).toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'zzz' } });
    fireEvent.keyDown(box, { key: 'Enter', code: 'Enter', keyCode: 13 });
    await waitFor(() => expect(screen.queryByText('Il nous faut 50 lots de plus')).not.toBeInTheDocument());
    expect(screen.getAllByRole('button', { name: 'Effacer les critères' }).length).toBeGreaterThan(0);
  });
});

describe('SubscriptionTab — lecture seule manuelle (Baba, 25/09)', () => {
  it('passe l’agence en lecture seule avec un motif obligatoire', async () => {
    setSubscriptionManualReadOnly.mockResolvedValue({ manualReadOnlyAt: '2026-01-20T00:00:00.000Z' });
    const user = userEvent.setup();
    mount();

    await screen.findByText('Abonnement');
    await user.click(screen.getByRole('button', { name: 'Passer en lecture seule' }));
    const dialogue = await screen.findByRole('dialog');
    await user.type(within(dialogue).getByPlaceholderText('Motif (obligatoire)'), 'Abus signalé');
    await user.click(within(dialogue).getByRole('button', { name: 'Passer en lecture seule' }));

    await waitFor(() => expect(setSubscriptionManualReadOnly).toHaveBeenCalledWith('tenant-1', 'Abus signalé'));
  });

  it('refuse de valider sans motif', async () => {
    const user = userEvent.setup();
    mount();

    await screen.findByText('Abonnement');
    await user.click(screen.getByRole('button', { name: 'Passer en lecture seule' }));
    const dialogue = await screen.findByRole('dialog');
    await user.click(within(dialogue).getByRole('button', { name: 'Passer en lecture seule' }));

    expect(setSubscriptionManualReadOnly).not.toHaveBeenCalled();
  });

  it('affiche le badge et le motif quand la lecture seule manuelle est active, et permet de la lever', async () => {
    getSubscriptionOverview.mockResolvedValue({
      ...OVERVIEW,
      entitlements: {
        ...OVERVIEW.entitlements,
        phase: 'READ_ONLY',
        readOnly: true,
        readOnlyReason: 'MANUAL',
        manualReadOnlyAt: '2026-01-20T00:00:00.000Z',
        manualReadOnlyReason: 'Abus signalé'
      }
    });
    clearSubscriptionManualReadOnly.mockResolvedValue({ manualReadOnlyAt: null });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText('Lecture seule (manuelle)')).toBeInTheDocument();
    expect(screen.getByText('Motif : Abus signalé')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Passer en lecture seule' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Lever la lecture seule' }));
    const dialogue = await screen.findByRole('dialog');
    fireEvent.click(within(dialogue).getByRole('button', { name: 'Lever la lecture seule' }));

    await waitFor(() => expect(clearSubscriptionManualReadOnly).toHaveBeenCalledWith('tenant-1'));
  });
});

describe('SubscriptionTab — écart de recette D.4 : mode d’application des abonnements', () => {
  it('affiche l’alerte quand SUBSCRIPTION_ENFORCEMENT vaut « warn »', async () => {
    getSubscriptionOverview.mockResolvedValue({
      ...OVERVIEW,
      entitlements: { ...OVERVIEW.entitlements, enforcement: 'warn' as const }
    });
    mount();

    await screen.findByText('Abonnement');
    expect(screen.getByText('Vérifications d’abonnement inactives')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Mode « avertir » : les modules non souscrits restent accessibles et aucun dépassement n’est bloqué, quelle que soit la politique choisie. La politique ne s’applique qu’en mode « appliquer » (SUBSCRIPTION_ENFORCEMENT=enforce).'
      )
    ).toBeInTheDocument();
  });

  it('n’affiche pas l’alerte quand SUBSCRIPTION_ENFORCEMENT vaut « enforce »', async () => {
    mount();

    await screen.findByText('Abonnement');
    expect(screen.queryByText('Vérifications d’abonnement inactives')).not.toBeInTheDocument();
  });
});

describe('SubscriptionTab — sans abonnement', () => {
  it("indique que l'agence n'a pas encore d'abonnement", async () => {
    getSubscriptionOverview.mockRejectedValue({ response: { status: 404 } });
    mount();

    expect(await screen.findByText('Cette agence n’a pas encore d’abonnement.')).toBeInTheDocument();
  });
});
