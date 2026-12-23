import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Payments } from '../../pages/rental/Payments';

/**
 * Paiements locatifs — quittances : action par ligne (tableau et cartes) et génération groupée.
 */

const listPayments = vi.fn();
const generatePaymentReceipt = vi.fn();
const generatePaymentReceiptsBatch = vi.fn();
const downloadDocumentsArchive = vi.fn();
const downloadDocument = vi.fn();
const saveBlob = vi.fn();
const getMyMenuAccess = vi.fn();
let permissions: Set<string> | null = null;
let ready = true;
let desktop = true;
// Vrai : le vrai `useMyMenuAccess` est monté (service `getMyMenuAccess` simulé), pour compter les lectures.
let vraiHook = false;

vi.mock('../../services/rental-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/rental-service')>();
  return {
    ...actual,
    listPayments: (...a: unknown[]) => listPayments(...a),
    generatePaymentReceipt: (...a: unknown[]) => generatePaymentReceipt(...a),
    generatePaymentReceiptsBatch: (...a: unknown[]) => generatePaymentReceiptsBatch(...a),
    downloadDocumentsArchive: (...a: unknown[]) => downloadDocumentsArchive(...a),
    downloadDocument: (...a: unknown[]) => downloadDocument(...a)
  };
});
vi.mock('../../utils/save-blob', () => ({ saveBlob: (...a: unknown[]) => saveBlob(...a) }));
vi.mock('../../components/rental/PaymentDeclarationsList', () => ({
  PaymentDeclarationsList: () => <div>liste des déclarations</div>
}));
vi.mock('../../hooks/useMenuAccess', async importOriginal => {
  const actual = await importOriginal<typeof import('../../hooks/useMenuAccess')>();
  return {
    ...actual,
    useMyMenuAccess: (tenantId?: string | null) =>
      vraiHook ? actual.useMyMenuAccess(tenantId) : { disabled: new Set<string>(), permissions, ready }
  };
});
vi.mock('../../services/role-menu-service', async importOriginal => {
  const actual = await importOriginal<typeof import('../../services/role-menu-service')>();
  return { ...actual, getMyMenuAccess: (...a: unknown[]) => getMyMenuAccess(...a) };
});
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({
    screens: {},
    active: desktop ? 'lg' : 'xs',
    isMobile: !desktop,
    isTablet: false,
    isDesktop: desktop
  })
}));
vi.mock('../../services/treasury-service', () => ({
  listTreasuryAccounts: vi.fn().mockResolvedValue([])
}));

const DELAI = { timeout: 8000 };

function paiement(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pay-1',
    tenant_id: 'agence-1',
    lease_id: 'bail-1',
    amount: 300_000,
    currency: 'XOF',
    method: 'CASH',
    status: 'SUCCESS',
    initiated_at: '2026-05-06T09:30:00.000Z',
    succeeded_at: '2026-05-06T09:30:00.000Z',
    allocations: [{ amount: 300_000 }],
    depositMovements: [],
    receipt: null,
    created_at: '',
    updated_at: '',
    ...overrides
  };
}

function mount(paiements: unknown[]) {
  listPayments.mockResolvedValue({
    success: true,
    data: paiements,
    pagination: { page: 1, limit: 50, total: paiements.length, totalPages: 1 }
  });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/rental/payments']}>
          <Routes>
            <Route path="/tenant/:tenantId/rental/payments" element={<Payments />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const trois = () => [
  paiement({ id: 'pay-ok', receipt: null }),
  paiement({ id: 'pay-pending', status: 'PENDING', succeeded_at: null }),
  paiement({ id: 'pay-sans-bail', lease_id: null })
];

beforeEach(() => {
  vi.clearAllMocks();
  permissions = null;
  ready = true;
  vraiHook = false;
  desktop = true;
  localStorage.clear();
});

describe('Paiements — action quittance par ligne', () => {
  it('propose « Générer la quittance » sur un paiement réussi lié à un bail sans quittance, rien sur un paiement en attente', async () => {
    mount([paiement({ id: 'pay-ok' }), paiement({ id: 'pay-pending', status: 'PENDING', succeeded_at: null })]);
    await screen.findAllByRole('row', {}, DELAI);
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Générer la quittance' })).toHaveLength(1), DELAI);
  });

  it('propose « Télécharger la quittance » quand le paiement porte déjà une quittance', async () => {
    mount([paiement({ receipt: { id: 'doc-1', document_number: 'RCU-202612-0001', issued_at: '2026-05-06' } })]);
    expect(await screen.findByRole('button', { name: 'Télécharger la quittance' }, DELAI)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Générer la quittance' })).not.toBeInTheDocument();
  });

  it('génère puis télécharge la quittance au clic', async () => {
    generatePaymentReceipt.mockResolvedValue({
      success: true,
      created: true,
      data: { id: 'doc-9', document_number: 'RCU-202612-0009' }
    });
    downloadDocument.mockResolvedValue({ blob: new Blob(['x']), filename: 'RCU-202612-0009.pdf' });
    mount([paiement({ id: 'pay-ok' })]);
    await userEvent.click(await screen.findByRole('button', { name: 'Générer la quittance' }, DELAI));
    await waitFor(() => expect(generatePaymentReceipt).toHaveBeenCalledWith('agence-1', 'pay-ok'), DELAI);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'RCU-202612-0009.pdf'), DELAI);
  });

  it('carte mobile : l’action quittance est dans le menu « ⋮ », sans cases à cocher', async () => {
    desktop = false;
    mount([paiement({ id: 'pay-ok' })]);
    const menu = await screen.findByRole('button', { name: /plus d.actions|actions/i }, DELAI);
    await userEvent.click(menu);
    expect(await screen.findByText('Générer la quittance', {}, DELAI)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});

describe('Paiements — génération groupée', () => {
  it('désactive la case d’un paiement non réussi ou sans bail, avec un nom accessible clair', async () => {
    mount(trois());
    expect(await screen.findByRole('checkbox', { name: /paiement non réussi/ }, DELAI)).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /paiement sans bail/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Sélectionner le paiement du/ })).toBeEnabled();
  });

  it('génère les quittances des paiements cochés puis affiche le récapitulatif et télécharge l’archive', async () => {
    generatePaymentReceiptsBatch.mockResolvedValue({
      success: true,
      data: {
        results: [
          {
            paymentId: 'pay-a',
            outcome: 'CREATED',
            document: { id: 'doc-a', document_number: 'RCU-202612-0001', issued_at: null }
          },
          {
            paymentId: 'pay-b',
            outcome: 'EXISTING',
            document: { id: 'doc-b', document_number: 'RCU-202612-0002', issued_at: null }
          },
          { paymentId: 'pay-c', outcome: 'SKIPPED', reason: 'NO_LEASE', message: 'Aucun bail lié.' }
        ]
      }
    });
    downloadDocumentsArchive.mockResolvedValue({ blob: new Blob(['zip']), filename: 'quittances.zip' });
    mount([paiement({ id: 'pay-a' }), paiement({ id: 'pay-b' }), paiement({ id: 'pay-c' })]);

    const cases = await screen.findAllByRole('checkbox', { name: /Sélectionner le paiement du/ }, DELAI);
    expect(screen.queryByText(/sélectionné/)).not.toBeInTheDocument();
    await userEvent.click(cases[0]);
    await userEvent.click(cases[1]);
    await userEvent.click(cases[2]);
    expect(screen.getByText('3 paiements sélectionnés')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Générer les quittances' }));
    await waitFor(
      () => expect(generatePaymentReceiptsBatch).toHaveBeenCalledWith('agence-1', ['pay-a', 'pay-b', 'pay-c']),
      DELAI
    );

    const dialogue = await screen.findByRole('dialog', {}, DELAI);
    expect(within(dialogue).getByText('1 créée(s)')).toBeInTheDocument();
    expect(within(dialogue).getByText('1 déjà existante(s)')).toBeInTheDocument();
    expect(within(dialogue).getByText('1 ignorée(s)')).toBeInTheDocument();
    expect(within(dialogue).getByText('Paiement sans bail')).toBeInTheDocument();
    expect(within(dialogue).getByText('Aucun bail lié.')).toBeInTheDocument();
    expect(within(dialogue).getByText(/RCU-202612-0001/)).toBeInTheDocument();
    expect(within(dialogue).getByText(/RCU-202612-0002/)).toBeInTheDocument();
    // La sélection est vidée.
    expect(screen.queryByText(/sélectionné/)).not.toBeInTheDocument();

    await userEvent.click(within(dialogue).getByRole('button', { name: /Télécharger l'archive \(2 quittances\)/ }));
    await waitFor(() => expect(downloadDocumentsArchive).toHaveBeenCalledWith('agence-1', ['doc-a', 'doc-b']), DELAI);
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), 'quittances.zip'), DELAI);
  }, 60000);

  it('affiche le message de l’API quand la génération groupée échoue', async () => {
    generatePaymentReceiptsBatch.mockRejectedValue(
      Object.assign(new Error('x'), { response: { status: 400, data: { message: 'Aucun modèle de quittance.' } } })
    );
    mount([paiement({ id: 'pay-a' })]);
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sélectionner le paiement du/ }, DELAI));
    await userEvent.click(screen.getByRole('button', { name: 'Générer les quittances' }));
    expect(await screen.findByText('Aucun modèle de quittance.', {}, DELAI)).toBeInTheDocument();
  });

  it('refuse plus de 50 paiements sans appeler le réseau', async () => {
    // Requêtes DOM directes : 51 lignes rendent les requêtes par rôle très lentes sous jsdom.
    const { container } = mount(Array.from({ length: 51 }, (_, i) => paiement({ id: `pay-${i}` })));
    await waitFor(() => expect(container.querySelectorAll('tbody tr.ant-table-row')).toHaveLength(51), DELAI);
    // « Tout sélectionner » de l'en-tête.
    fireEvent.click(container.querySelector('thead input[type="checkbox"]') as HTMLElement);
    expect(await screen.findByText('51 paiements sélectionnés', {}, DELAI)).toBeInTheDocument();
    fireEvent.click(screen.getByText('Générer les quittances'));
    expect(
      await screen.findByText('50 paiements au plus par génération groupée : retirez-en 1.', {}, DELAI)
    ).toBeInTheDocument();
    expect(generatePaymentReceiptsBatch).not.toHaveBeenCalled();
  }, 60000);

  it('« Désélectionner » vide la sélection', async () => {
    mount([paiement({ id: 'pay-a' })]);
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sélectionner le paiement du/ }, DELAI));
    expect(screen.getByText('1 paiement sélectionné')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Désélectionner' }));
    expect(screen.queryByText(/sélectionné/)).not.toBeInTheDocument();
  });

  it('vide la sélection quand la page change : le paiement coché n’est plus envoyé', async () => {
    listPayments.mockImplementation(async (_t: string, params: { page?: number }) => ({
      success: true,
      data: [paiement({ id: params.page === 2 ? 'pay-page-2' : 'pay-page-1' })],
      pagination: { page: params.page ?? 1, limit: 50, total: 120, totalPages: 3 }
    }));
    generatePaymentReceiptsBatch.mockResolvedValue({ success: true, data: { results: [] } });
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })}>
        <AntApp>
          <MemoryRouter initialEntries={['/tenant/agence-1/rental/payments']}>
            <Routes>
              <Route path="/tenant/:tenantId/rental/payments" element={<Payments />} />
            </Routes>
          </MemoryRouter>
        </AntApp>
      </QueryClientProvider>
    );
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sélectionner le paiement du/ }, DELAI));
    expect(screen.getByText('1 paiement sélectionné')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    await waitFor(
      () => expect(listPayments).toHaveBeenCalledWith('agence-1', expect.objectContaining({ page: 2 })),
      DELAI
    );
    await waitFor(() => expect(screen.queryByText(/sélectionné/)).not.toBeInTheDocument(), DELAI);
    expect(screen.queryByRole('button', { name: 'Générer les quittances' })).not.toBeInTheDocument();

    // Cocher le paiement de la page 2 n'emporte pas l'ancien identifiant.
    await userEvent.click(await screen.findByRole('checkbox', { name: /Sélectionner le paiement du/ }, DELAI));
    await userEvent.click(screen.getByRole('button', { name: 'Générer les quittances' }));
    await waitFor(() => expect(generatePaymentReceiptsBatch).toHaveBeenCalledTimes(1), DELAI);
    expect(generatePaymentReceiptsBatch).toHaveBeenCalledWith('agence-1', ['pay-page-2']);
  }, 60000);

  it('sans le droit RENTAL_DOCUMENTS_GENERATE : ni cases ni barre d’action groupée', async () => {
    permissions = new Set(['RENTAL_PAYMENTS_CREATE', 'RENTAL_DOCUMENTS_VIEW']);
    mount([paiement({ id: 'pay-a' })]);
    await screen.findAllByRole('row', {}, DELAI);
    await waitFor(() => expect(screen.getByText('Voir')).toBeInTheDocument(), DELAI);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Générer les quittances' })).not.toBeInTheDocument();
  });
});

describe('Paiements — droits non encore lus', () => {
  it('pas prêt (ready faux, permissions nulles) : aucun bouton de quittance, aucune case, aucune barre d’action', async () => {
    ready = false;
    permissions = null;
    mount([
      paiement({ id: 'pay-ok' }),
      paiement({
        id: 'pay-recu',
        receipt: { id: 'doc-1', document_number: 'RCU-202612-0001', issued_at: '2026-05-06' }
      })
    ]);
    await screen.findAllByRole('row', {}, DELAI);
    await waitFor(() => expect(document.querySelectorAll('tbody tr.ant-table-row')).toHaveLength(2), DELAI);
    expect(screen.queryByRole('button', { name: 'Générer la quittance' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Télécharger la quittance' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Générer les quittances' })).not.toBeInTheDocument();
  });

  it('la lecture des droits ne dépend pas du nombre de lignes (vrai hook, service simulé)', async () => {
    vraiHook = true;
    getMyMenuAccess.mockResolvedValue({ disabledMenuKeys: [], enabledMenuKeys: [], permissionKeys: null });
    const lignes = (n: number) => Array.from({ length: n }, (_, i) => paiement({ id: `pay-${i}` }));

    const deux = mount(lignes(2));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Générer la quittance' })).toHaveLength(2), DELAI);
    const appelsPourDeux = getMyMenuAccess.mock.calls.length;
    deux.unmount();

    getMyMenuAccess.mockClear();
    mount(lignes(6));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Générer la quittance' })).toHaveLength(6), DELAI);
    const appelsPourSix = getMyMenuAccess.mock.calls.length;

    // Au plus deux instances du hook (l'écran et le contrôleur partagé), jamais une par ligne.
    expect(appelsPourDeux).toBeGreaterThan(0);
    expect(appelsPourSix).toBe(appelsPourDeux);
    expect(appelsPourSix).toBeLessThanOrEqual(2);
  }, 60000);
});
