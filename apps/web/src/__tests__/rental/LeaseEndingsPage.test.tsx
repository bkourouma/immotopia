import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BulkRenewalModeModal } from '../../components/rental/lease-endings/BulkRenewalModeModal';
import { BULK_DOCUMENTS_MAX_LEASES } from '../../components/rental/lease-endings/lease-ending-labels';
import LeaseEndingsPage from '../../pages/rental/LeaseEndingsPage';

/** Écran « Fins de bail » (spec 053, lot 1) : service simulé, français imposé par setupTests. */

const getLeaseEndings = vi.hoisted(() => vi.fn());
const bulkUpdate = vi.hoisted(() => vi.fn());
const bulkGenerate = vi.hoisted(() => vi.fn());
const permissionsRef = vi.hoisted(() => ({ value: null as Set<string> | null }));
const exportResult = vi.hoisted(() => ({ value: null as unknown }));

vi.mock('../../services/lease-endings-service', () => ({
  getLeaseEndings: (...a: unknown[]) => getLeaseEndings(...a),
  bulkUpdateLeaseEndingTerms: (...a: unknown[]) => bulkUpdate(...a)
}));

vi.mock('../../services/lease-ending-documents-service', () => ({
  bulkGenerateLeaseEndingDocuments: (...a: unknown[]) => bulkGenerate(...a)
}));

const listContacts = vi.hoisted(() => vi.fn());
const listProperties = vi.hoisted(() => vi.fn());
const listAssignableMembers = vi.hoisted(() => vi.fn());

vi.mock('../../services/crm-service', () => ({ listContacts: (...a: unknown[]) => listContacts(...a) }));
vi.mock('../../services/property-service', () => ({ listProperties: (...a: unknown[]) => listProperties(...a) }));
vi.mock('../../services/membership-service', () => ({
  listAssignableMembers: (...a: unknown[]) => listAssignableMembers(...a)
}));

vi.mock('../../hooks/useMenuAccess', () => ({
  useMyMenuAccess: () => ({ permissions: permissionsRef.value, ready: true, failed: false })
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'xl', isMobile: false, isTablet: false, isDesktop: true })
}));

// Le menu d'export réel produit un fichier : on ne garde que son appel à `fetchAll`.
vi.mock('../../components/primitives/ExportMenu', () => ({
  ExportMenu: (props: { fetchAll?: () => Promise<unknown> }) => (
    <button
      type="button"
      onClick={() => {
        void props.fetchAll?.().then(result => {
          exportResult.value = result;
        });
      }}
    >
      Exporter
    </button>
  )
}));

const COUNTERS = {
  overdue: 1,
  actionRequired: 2,
  tacitRenewalPlanned: 3,
  noticesInProgress: 4,
  exitsInProgress: 5,
  inLitigation: 6
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    lease: {
      id: 'bail-1',
      leaseNumber: 'BX-2026-001',
      status: 'ACTIVE',
      property: { id: 'p1', title: 'Villa Cocody', internalReference: null, address: null },
      renter: { clientId: 'c1', name: 'Awa Traoré' }
    },
    owner: { clientId: 'o1', name: 'Kone Ibrahim' },
    manager: { id: 'u1', fullName: 'Marie Gestion' },
    leaseType: 'HABITATION',
    renewalMode: 'EXPRESS_AGREEMENT',
    startDate: '2025-01-01',
    endDate: '2027-01-31',
    daysRemaining: 45,
    noticeDeadline: '2027-01-10',
    renewalRequestDeadline: null,
    landlordResponseDeadline: null,
    renewalsCount: 0,
    situation: 'UPCOMING',
    expectedAction: { code: 'NOTIFY_NOTICE_BEFORE', deadline: '2027-01-10', overdue: false },
    balanceDue: '0',
    currency: 'XOF',
    autoRenewalBlockedReason: null,
    openNoticeId: null,
    openExitId: null,
    openLegalCaseId: null,
    ownerInstruction: null,
    ...overrides
  };
}

const OVERDUE_ROW = row({
  lease: {
    id: 'bail-2',
    leaseNumber: 'BX-2026-002',
    status: 'ACTIVE',
    property: { id: 'p2', title: 'Studio Marcory', internalReference: null, address: null },
    renter: { clientId: 'c2', name: 'Yao Kouassi' }
  },
  daysRemaining: -12,
  situation: 'OVERDUE',
  renewalMode: null,
  expectedAction: { code: 'REGULARIZE', deadline: null, overdue: true },
  balanceDue: '150000'
});

function response(rows: unknown[], total = rows.length, page = 1) {
  return {
    data: rows,
    pagination: { page, limit: 20, total, totalPages: Math.max(1, Math.ceil(total / 100)) },
    counters: COUNTERS,
    period: { from: '2026-12-15', to: '2027-03-15' }
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/agence-1/rental/lease-endings']}>
          <Routes>
            <Route path="/tenant/:tenantId/rental/lease-endings" element={<LeaseEndingsPage />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const T = { timeout: 8000 };

beforeEach(() => {
  getLeaseEndings.mockReset();
  bulkUpdate.mockReset();
  bulkGenerate.mockReset();
  permissionsRef.value = null;
  exportResult.value = null;
  getLeaseEndings.mockResolvedValue(response([row(), OVERDUE_ROW]));
  listContacts.mockReset();
  listProperties.mockReset();
  listAssignableMembers.mockReset();
  listContacts.mockResolvedValue({
    success: true,
    contacts: [{ id: 'o1', firstName: 'Ibrahim', lastName: 'Kone', contactType: 'PERSON' }]
  });
  listProperties.mockResolvedValue({ properties: [{ id: 'p1', title: 'Villa Cocody' }] });
  listAssignableMembers.mockResolvedValue({
    success: true,
    data: { members: [{ userId: 'u1', user: { id: 'u1', fullName: 'Marie Gestion', email: '' } }] }
  });
});

async function chooseOption(user: ReturnType<typeof userEvent.setup>, combo: string, label: string) {
  await user.click(screen.getByRole('combobox', { name: combo }));
  const option = await waitFor(() => {
    const found = document.querySelector(`.ant-select-item-option[title="${label}"]`);
    if (!found) throw new Error('option absente');
    return found;
  }, T);
  await user.click(option);
}

describe('Fins de bail', () => {
  it('affiche un bail à 45 jours avec sa reconduction et sa date limite (critère 1)', async () => {
    renderPage();
    const lien = await screen.findByText('BX-2026-001', undefined, T);
    const ligne = lien.closest('tr') as HTMLElement;
    expect(within(ligne).getByText('45')).toBeInTheDocument();
    expect(within(ligne).getByText('Sur accord exprès')).toBeInTheDocument();
    expect(within(ligne).getByText(/Notifier le congé avant le/)).toBeInTheDocument();
    expect(getLeaseEndings).toHaveBeenCalledWith('agence-1', expect.objectContaining({ period: '90d', page: 1 }));
  });

  it('affiche un bail échu en rouge avec « Régulariser » (critère 4)', async () => {
    renderPage();
    const ligne = (await screen.findByText('BX-2026-002', undefined, T)).closest('tr') as HTMLElement;
    const retard = within(ligne).getByText('12 jours de retard');
    expect(retard.className).toContain('ant-typography-danger');
    const action = within(ligne).getByText('Régulariser');
    expect(action.closest('.ant-typography-danger')).not.toBeNull();
    expect(within(ligne).getByText('Échu, à régulariser')).toBeInTheDocument();
    expect(within(ligne).getByText('À préciser')).toBeInTheDocument();
  });

  it('envoie le filtre de reconduction Sur accord exprès + Non renouvelable', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    await user.click(screen.getByRole('combobox', { name: 'Reconduction' }));
    for (const label of ['Sur accord exprès', 'Non renouvelable']) {
      const option = await waitFor(() => {
        const found = document.querySelector(`.ant-select-item-option[title="${label}"]`);
        if (!found) throw new Error('option absente');
        return found;
      });
      await user.click(option);
    }
    await waitFor(() =>
      expect(getLeaseEndings).toHaveBeenLastCalledWith(
        'agence-1',
        expect.objectContaining({ renewalMode: ['EXPRESS_AGREEMENT', 'NON_RENEWABLE'], page: 1 })
      )
    );
  });

  it('applique puis retire le filtre d’un compteur au clic', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    const compteur = screen.getByRole('button', { name: /Échus à régulariser/ });
    expect(compteur).toHaveTextContent('1');
    expect(compteur).toHaveAttribute('aria-pressed', 'false');

    await user.click(compteur);
    await waitFor(() =>
      expect(getLeaseEndings).toHaveBeenLastCalledWith('agence-1', expect.objectContaining({ counter: 'overdue' }))
    );
    expect(screen.getByRole('button', { name: /Échus à régulariser/ })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /Échus à régulariser/ }));
    await waitFor(() => {
      const last = getLeaseEndings.mock.calls[getLeaseEndings.mock.calls.length - 1][1];
      expect(last.counter).toBeUndefined();
    });
  });

  it('exporte toutes les pages avec les mêmes filtres que l’écran (critère 2)', async () => {
    const user = userEvent.setup();
    const pageUne = Array.from({ length: 100 }, (_, i) =>
      row({ lease: { ...row().lease, id: `b${i}`, leaseNumber: `L-${i}` } })
    );
    const pageDeux = Array.from({ length: 20 }, (_, i) =>
      row({ lease: { ...row().lease, id: `c${i}`, leaseNumber: `M-${i}` } })
    );
    getLeaseEndings.mockImplementation(async (_tenant: string, params: { page?: number; limit?: number }) => {
      if (params.limit === 100) return response(params.page === 1 ? pageUne : pageDeux, 120, params.page);
      return response([row()], 120);
    });
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    await user.click(screen.getByRole('button', { name: /Échus à régulariser/ }));
    await waitFor(() =>
      expect(getLeaseEndings).toHaveBeenLastCalledWith('agence-1', expect.objectContaining({ counter: 'overdue' }))
    );
    getLeaseEndings.mockClear();

    await user.click(await screen.findByRole('button', { name: 'Exporter' }));
    await waitFor(() => expect(exportResult.value).not.toBeNull());

    const appels = getLeaseEndings.mock.calls.map(c => c[1]);
    expect(appels.map(p => p.page)).toEqual([1, 2]);
    for (const p of appels) {
      expect(p).toEqual(expect.objectContaining({ period: '90d', counter: 'overdue', limit: 100 }));
    }
    expect((exportResult.value as { items: unknown[] }).items).toHaveLength(120);
  });

  it('qualifie la reconduction en masse et affiche les baux ignorés', async () => {
    const user = userEvent.setup();
    bulkUpdate.mockResolvedValue({ updated: 1, skipped: [{ leaseId: 'bail-2', reason: 'NOT_ACTIVE' }] });
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    await user.click(screen.getByLabelText('Sélectionner le bail BX-2026-001'));
    await user.click(screen.getByLabelText('Sélectionner le bail BX-2026-002'));
    await user.click(screen.getByRole('button', { name: 'Qualifier la reconduction' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Appliquer' })).toBeDisabled();
    await user.click(within(dialog).getByLabelText('Non renouvelable'));
    await user.click(within(dialog).getByRole('button', { name: 'Appliquer' }));

    await waitFor(() =>
      expect(bulkUpdate).toHaveBeenCalledWith('agence-1', {
        leaseIds: ['bail-1', 'bail-2'],
        renewalMode: 'NON_RENEWABLE',
        renewalTermMonths: null
      })
    );
    expect(await within(dialog).findByText('1 bail mis à jour.')).toBeInTheDocument();
    expect(within(dialog).getByText('BX-2026-002 — non actif')).toBeInTheDocument();
  });

  it('affiche les situations avec les libellés partagés', async () => {
    getLeaseEndings.mockResolvedValue(
      response([
        row(),
        row({ lease: { ...row().lease, id: 'bail-9', leaseNumber: 'BX-2026-009' }, situation: 'NOTICE_IN_PROGRESS' })
      ])
    );
    renderPage();
    const ligne = (await screen.findByText('BX-2026-001', undefined, T)).closest('tr') as HTMLElement;
    expect(within(ligne).getByText('Échéance à venir')).toBeInTheDocument();
    const autre = (await screen.findByText('BX-2026-009')).closest('tr') as HTMLElement;
    expect(within(autre).getByText('Congé ou préavis en cours')).toBeInTheDocument();
    expect(screen.queryByText('Congé en cours')).toBeNull();
  });

  it('génère les avis d’échéance de la sélection et affiche les échecs avec leur raison', async () => {
    const user = userEvent.setup();
    bulkGenerate.mockResolvedValue({
      generated: [{ leaseId: 'bail-1', documentId: 'd1' }],
      failed: [{ leaseId: 'bail-2', message: 'Ce bail est clos.' }]
    });
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    await user.click(screen.getByLabelText('Sélectionner le bail BX-2026-001'));
    await user.click(screen.getByLabelText('Sélectionner le bail BX-2026-002'));
    await user.click(screen.getByRole('button', { name: 'Générer les avis d’échéance de la sélection' }));

    await waitFor(() =>
      expect(bulkGenerate).toHaveBeenCalledWith('agence-1', {
        docType: 'LEASE_END_NOTICE',
        leaseIds: ['bail-1', 'bail-2']
      })
    );
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('1 avis d’échéance généré.')).toBeInTheDocument();
    expect(within(dialog).getByText('BX-2026-002')).toBeInTheDocument();
    expect(within(dialog).getByText(/Ce bail est clos\./)).toBeInTheDocument();
  });

  it('refuse de générer les avis au-delà de 200 baux sélectionnés', async () => {
    const user = userEvent.setup();
    const rows = Array.from({ length: BULK_DOCUMENTS_MAX_LEASES + 1 }, (_, i) =>
      row({ lease: { ...row().lease, id: `g${i}`, leaseNumber: `G-${i}` } })
    );
    getLeaseEndings.mockResolvedValue(response(rows));
    renderPage();
    await screen.findByText('G-0', undefined, T);
    await user.click(screen.getAllByLabelText('Sélectionner tous les baux de la page')[0]);
    expect(
      await screen.findByText("Sélectionnez au plus 200 baux pour générer les avis d'échéance.")
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Générer les avis d’échéance de la sélection' })).toBeDisabled();
    expect(bulkGenerate).not.toHaveBeenCalled();
  }, 60000);

  it('propose la génération des avis seulement avec le droit de génération', async () => {
    const user = userEvent.setup();
    permissionsRef.value = new Set(['RENTAL_LEASES_EDIT']);
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    await user.click(screen.getByLabelText('Sélectionner le bail BX-2026-001'));
    expect(screen.getByRole('button', { name: 'Qualifier la reconduction' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Générer les avis d’échéance de la sélection' })).toBeNull();
  });

  it('cache la qualification en masse sans le droit de modification', async () => {
    permissionsRef.value = new Set(['RENTAL_LEASES_VIEW']);
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    expect(screen.queryByLabelText('Sélectionner le bail BX-2026-001')).toBeNull();
  });

  it('affiche l’état vide', async () => {
    getLeaseEndings.mockResolvedValue(response([]));
    renderPage();
    expect(
      await screen.findByText('Aucun bail n’arrive à échéance sur cette période.', undefined, T)
    ).toBeInTheDocument();
  });

  it('affiche l’erreur 400 telle quelle, et permet de réessayer', async () => {
    const user = userEvent.setup();
    const erreur = Object.assign(new Error('Request failed'), {
      response: { status: 400, data: { message: 'Réduisez la période ou ajoutez un filtre.' } }
    });
    getLeaseEndings.mockRejectedValueOnce(erreur);
    renderPage();
    expect(await screen.findByText('Réduisez la période ou ajoutez un filtre.', undefined, T)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('BX-2026-001', undefined, T)).toBeInTheDocument();
  });

  it('affiche une erreur générique avec réessai', async () => {
    getLeaseEndings.mockRejectedValueOnce(new Error('boom'));
    renderPage();
    expect(await screen.findByText('Impossible de charger les fins de bail.', undefined, T)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });

  it('envoie les filtres propriétaire, bien et gestionnaire au service', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('BX-2026-001', undefined, T);
    expect(getLeaseEndings.mock.calls[0][1]).not.toHaveProperty('ownerClientId');

    await chooseOption(user, 'Propriétaire : tous', 'Ibrahim Kone');
    await waitFor(() =>
      expect(getLeaseEndings).toHaveBeenLastCalledWith(
        'agence-1',
        expect.objectContaining({ ownerClientId: 'o1', page: 1 })
      )
    );
    await chooseOption(user, 'Bien : tous', 'Villa Cocody');
    await waitFor(() =>
      expect(getLeaseEndings).toHaveBeenLastCalledWith('agence-1', expect.objectContaining({ propertyId: 'p1' }))
    );
    await chooseOption(user, 'Gestionnaire : tous', 'Marie Gestion');
    await waitFor(() =>
      expect(getLeaseEndings).toHaveBeenLastCalledWith(
        'agence-1',
        expect.objectContaining({ ownerClientId: 'o1', propertyId: 'p1', managerUserId: 'u1' })
      )
    );
    expect(listContacts).toHaveBeenCalledWith('agence-1', expect.objectContaining({ role: ['PROPRIETAIRE'] }));
  });

  it('affiche la colonne Date limite de congé, en rouge si passée sur un bail ouvert', async () => {
    getLeaseEndings.mockResolvedValue(
      response([
        row({ noticeDeadline: '2099-01-10' }),
        row({
          lease: { ...row().lease, id: 'bail-3', leaseNumber: 'BX-2026-003' },
          noticeDeadline: '2020-01-10',
          expectedAction: { code: 'NONE', deadline: null, overdue: false }
        }),
        row({
          lease: { ...row().lease, id: 'bail-4', leaseNumber: 'BX-2026-004' },
          noticeDeadline: null,
          expectedAction: { code: 'NONE', deadline: null, overdue: false }
        })
      ])
    );
    renderPage();
    expect(await screen.findByRole('columnheader', { name: 'Date limite de congé' }, T)).toBeInTheDocument();
    const futur = (await screen.findByText('BX-2026-001', undefined, T)).closest('tr') as HTMLElement;
    expect(within(futur).queryByText(/Date limite :/)).toBeNull();
    const passe = (await screen.findByText('BX-2026-003')).closest('tr') as HTMLElement;
    expect(passe.querySelector('.ant-typography-danger')).not.toBeNull();
    const absent = (await screen.findByText('BX-2026-004')).closest('tr') as HTMLElement;
    expect(absent.querySelector('.ant-typography-danger')).toBeNull();
    expect(within(absent).getAllByText('—').length).toBeGreaterThan(0);
  });

  it('bloque la qualification au-delà de 500 baux sélectionnés', async () => {
    const user = userEvent.setup();
    const selection = new Map(Array.from({ length: 501 }, (_, i) => [`m${i}`, `Z-${i}`] as [string, string]));
    const onSubmit = vi.fn();
    render(<BulkRenewalModeModal open selection={selection} onSubmit={onSubmit} onClose={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Sélectionnez au plus 500 baux à la fois.')).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText('Non renouvelable'));
    expect(within(dialog).getByRole('button', { name: 'Appliquer' })).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
