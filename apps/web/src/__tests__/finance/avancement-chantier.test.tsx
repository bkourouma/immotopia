import React from 'react';
import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import dayjs from 'dayjs';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { ChantierDetail } from '../../pages/finance/ChantierDetail';
import { colonnesAvancement, jourDuReleve } from '../../components/finance/SiteProgressSection';
import { buildExportTable } from '../../utils/table-export/build-table';
import type { ConstructionSite, SiteDetail } from '../../types/finance-lot2-types';
import type { SiteProgressEntry } from '../../types/finance-lot3-types';

/**
 * Onglet « Avancement » de la fiche d'un chantier : historique daté et saisie
 * d'un relevé. Même modèle que `chantiers.test.tsx` : un mock par service, qui
 * couvre chaque export utilisé (Vitest refuse un import non déclaré).
 */

const getSiteDetail = vi.fn();
vi.mock('../../services/finance-lot2-service', () => ({
  getSiteDetail: (...a: unknown[]) => getSiteDetail(...a)
}));

const listSiteProgress = vi.fn();
const recordSiteProgress = vi.fn();
vi.mock('../../services/finance-lot3-service', () => ({
  listSiteProgress: (...a: unknown[]) => listSiteProgress(...a),
  recordSiteProgress: (...a: unknown[]) => recordSiteProgress(...a)
}));

const feedbackSuccess = vi.fn();
vi.mock('../../lib/feedback', () => ({
  feedback: {
    success: (...a: unknown[]) => feedbackSuccess(...a),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn()
  }
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const TIMEOUT = { timeout: 8000 };

function chantier(): ConstructionSite {
  return {
    id: 'chantier-1',
    name: 'Villa duplex — Angré Centre',
    zone: 'Angré, Cocody',
    propertyId: 'bien-1',
    propertyLabel: 'Villa duplex',
    managerLabel: 'Mamadou Konan',
    landLeaseId: null,
    status: 'IN_PROGRESS',
    startDate: '2026-04-01',
    plannedEndDate: '2026-11-30',
    progressPercent: 70,
    closedAt: null,
    finalCost: null,
    actualCost: 4_450_000,
    currency: 'XOF',
    stockEnabledAt: null
  };
}

function detail(): SiteDetail {
  return { site: chantier(), allocations: [], byCostCategory: [] };
}

function releve(overrides: Partial<SiteProgressEntry> = {}): SiteProgressEntry {
  return {
    id: 'rel-1',
    siteId: 'chantier-1',
    entryDate: '2026-09-15T00:00:00.000Z',
    percent: 70,
    note: 'Toiture posée',
    createdByUserId: 'user-1',
    createdByLabel: 'Awa Traoré',
    createdAt: '2026-09-16T10:00:00.000Z',
    ...overrides
  };
}

function mount(droit: boolean, url = '/tenant/agence-1/finance/chantiers/chantier-1?onglet=avancement') {
  const auth = {
    hasPermission: (_t: string, p: string) => droit && p === 'FINANCE_SITES_MANAGE'
  } as unknown as AuthContextType;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <AuthContext.Provider value={auth}>
      <QueryClientProvider client={queryClient}>
        <AntApp>
          <MemoryRouter initialEntries={[url]}>
            <Routes>
              <Route path="/tenant/:tenantId/finance/chantiers/:siteId" element={<ChantierDetail />} />
            </Routes>
          </MemoryRouter>
        </AntApp>
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}

const champPourcentage = () => screen.getByLabelText(/^Avancement \(%\)/);
const boutonEnregistrer = () => screen.getByRole('button', { name: /Enregistrer l'avancement/ });

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  getSiteDetail.mockResolvedValue(detail());
  listSiteProgress.mockResolvedValue([releve()]);
  recordSiteProgress.mockResolvedValue(releve({ id: 'rel-2' }));
});

describe('Avancement du chantier — liste', () => {
  it('affiche les relevés rendus par le service, le premier marqué « Dernier relevé »', async () => {
    listSiteProgress.mockResolvedValue([
      releve(),
      releve({
        id: 'rel-0',
        entryDate: '2026-07-01T00:00:00.000Z',
        percent: 40,
        note: null,
        createdByLabel: 'Koffi Yao'
      })
    ]);
    mount(false);

    expect(await screen.findByText('Toiture posée', {}, TIMEOUT)).toBeInTheDocument();
    expect(listSiteProgress).toHaveBeenCalledWith('agence-1', 'chantier-1');
    expect(screen.getByText('15/09/2026')).toBeInTheDocument();
    expect(screen.getByText('70 %', { selector: 'td' })).toBeInTheDocument();
    expect(screen.getByText('Awa Traoré')).toBeInTheDocument();
    expect(screen.getByText('01/07/2026')).toBeInTheDocument();
    expect(screen.getByText('Koffi Yao')).toBeInTheDocument();
    expect(screen.getAllByText('Dernier relevé')).toHaveLength(1);
  });

  it('rend le commentaire comme du texte, jamais comme du HTML', async () => {
    listSiteProgress.mockResolvedValue([releve({ note: '<b>gras</b>' })]);
    mount(false);

    expect(await screen.findByText('<b>gras</b>', {}, TIMEOUT)).toBeInTheDocument();
  });

  it('affiche un message clair quand rien n’a été saisi', async () => {
    listSiteProgress.mockResolvedValue([]);
    mount(false);

    expect(
      await screen.findByText("Aucun avancement n'a encore été saisi sur ce chantier.", {}, TIMEOUT)
    ).toBeInTheDocument();
  });

  it('propose « Réessayer » en cas d’erreur et recharge', async () => {
    listSiteProgress.mockRejectedValueOnce(new Error('boom'));
    mount(false);

    expect(
      await screen.findByText("Impossible de charger l'avancement de ce chantier.", {}, TIMEOUT)
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Toiture posée', {}, TIMEOUT)).toBeInTheDocument();
    expect(listSiteProgress).toHaveBeenCalledTimes(2);
  });

  it('ne lance aucune requête d’avancement hors de son onglet', async () => {
    mount(true, '/tenant/agence-1/finance/chantiers/chantier-1');

    expect(await screen.findByText('Sous-totaux par poste', { selector: '[role="tab"]' }, TIMEOUT)).toBeInTheDocument();
    expect(listSiteProgress).not.toHaveBeenCalled();
  });

  it('un onglet inconnu retombe sur les sous-totaux par poste', async () => {
    mount(true, '/tenant/agence-1/finance/chantiers/chantier-1?onglet=nimportequoi');

    expect(
      await screen.findByRole('tab', { name: 'Sous-totaux par poste', selected: true }, TIMEOUT)
    ).toBeInTheDocument();
    expect(listSiteProgress).not.toHaveBeenCalled();
  });
});

describe('Avancement du chantier — droits', () => {
  it('sans le droit de gérer les chantiers : liste lisible, aucun formulaire', async () => {
    mount(false);

    expect(await screen.findByText('Toiture posée', {}, TIMEOUT)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Avancement \(%\)/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Enregistrer l'avancement" })).not.toBeInTheDocument();
  });
});

describe('Avancement du chantier — saisie', () => {
  it('envoie date, pourcentage et commentaire exacts, puis recharge la liste', async () => {
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    listSiteProgress.mockResolvedValue([releve({ id: 'rel-2', percent: 85, note: 'Peinture en cours' }), releve()]);
    await userEvent.type(champPourcentage(), '85');
    await userEvent.type(screen.getByLabelText('Commentaire (facultatif)'), '  Peinture en cours ');
    await userEvent.click(boutonEnregistrer());

    await waitFor(() => expect(recordSiteProgress).toHaveBeenCalledTimes(1));
    expect(recordSiteProgress).toHaveBeenCalledWith('agence-1', {
      siteId: 'chantier-1',
      entryDate: dayjs().format('YYYY-MM-DD'),
      percent: 85,
      note: 'Peinture en cours'
    });
    expect(await screen.findByText('Peinture en cours', { selector: 'td' }, TIMEOUT)).toBeInTheDocument();
    expect(feedbackSuccess).toHaveBeenCalledWith('Avancement enregistré.');
    // La fiche est relue : c'est ce qui met à jour la carte « Avancement ».
    await waitFor(() => expect(getSiteDetail).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(champPourcentage()).toHaveValue(''));
  });

  it('envoie `note: null` quand le commentaire est vide ou fait d’espaces', async () => {
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.type(champPourcentage(), '50');
    await userEvent.type(screen.getByLabelText('Commentaire (facultatif)'), '   ');
    await userEvent.click(boutonEnregistrer());

    await waitFor(() => expect(recordSiteProgress).toHaveBeenCalledTimes(1));
    expect(recordSiteProgress.mock.calls[0][1].note).toBeNull();
  });

  it('refuse un pourcentage manquant sans appeler le service', async () => {
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.click(boutonEnregistrer());

    expect(await screen.findByText("L'avancement doit être un nombre entier de 0 à 100.")).toBeInTheDocument();
    expect(recordSiteProgress).not.toHaveBeenCalled();
  });

  it('refuse un pourcentage hors bornes sans appeler le service', async () => {
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.type(champPourcentage(), '150');
    await userEvent.click(boutonEnregistrer());

    expect(await screen.findByText("L'avancement doit être un nombre entier de 0 à 100.")).toBeInTheDocument();
    expect(recordSiteProgress).not.toHaveBeenCalled();
  });

  it('en cas d’échec : message de l’API affiché, saisie conservée', async () => {
    recordSiteProgress.mockRejectedValue({ response: { data: { message: 'Chantier introuvable.' } } });
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.type(champPourcentage(), '60');
    await userEvent.type(screen.getByLabelText('Commentaire (facultatif)'), 'À revoir');
    await userEvent.click(boutonEnregistrer());

    expect(await screen.findByText('Chantier introuvable.', {}, TIMEOUT)).toBeInTheDocument();
    expect(champPourcentage()).toHaveValue('60');
    expect(screen.getByLabelText('Commentaire (facultatif)')).toHaveValue('À revoir');
    expect(feedbackSuccess).not.toHaveBeenCalled();
  });

  it('sans message de l’API : message générique', async () => {
    recordSiteProgress.mockRejectedValue(new Error('réseau'));
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.type(champPourcentage(), '60');
    await userEvent.click(boutonEnregistrer());

    expect(await screen.findByText("L'enregistrement de l'avancement a échoué.", {}, TIMEOUT)).toBeInTheDocument();
  });

  it('refuse un pourcentage négatif sans appeler le service', async () => {
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.type(champPourcentage(), '-5');
    await userEvent.click(boutonEnregistrer());

    expect(await screen.findByText("L'avancement doit être un nombre entier de 0 à 100.")).toBeInTheDocument();
    expect(champPourcentage()).toHaveAttribute('aria-invalid', 'true');
    expect(champPourcentage()).toHaveAttribute('aria-describedby', 'avancement-pourcentage-erreur');
    expect(recordSiteProgress).not.toHaveBeenCalled();
  });

  it('désactive le bouton pendant l’envoi et n’envoie jamais deux fois', async () => {
    let terminer: (v: SiteProgressEntry) => void = () => undefined;
    recordSiteProgress.mockReturnValue(new Promise<SiteProgressEntry>(resolve => (terminer = resolve)));
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    await userEvent.type(champPourcentage(), '60');
    await userEvent.click(boutonEnregistrer());

    await waitFor(() => expect(boutonEnregistrer()).toBeDisabled());
    await userEvent.click(boutonEnregistrer());
    fireEvent.submit(screen.getByRole('form', { name: "Saisir l'avancement" }));
    expect(recordSiteProgress).toHaveBeenCalledTimes(1);

    terminer(releve({ id: 'rel-2' }));
    await waitFor(() => expect(boutonEnregistrer()).not.toBeDisabled(), TIMEOUT);
  });

  it('marque la date et le pourcentage comme obligatoires', async () => {
    mount(true);
    await screen.findByText('Toiture posée', {}, TIMEOUT);

    expect(champPourcentage()).toHaveAttribute('aria-required', 'true');
    expect(document.getElementById('avancement-date')).toHaveAttribute('aria-required', 'true');
  });
});

describe('Avancement du chantier — export', () => {
  it('exporte la date seule et un pourcentage numérique, sans l’étiquette « Dernier relevé »', async () => {
    const table = await buildExportTable(colonnesAvancement('rel-1'), [releve()]);

    expect(table.rows[0][0].text).toBe('15/09/2026');
    expect(table.rows[0][0].text).not.toContain('Dernier relevé');
    expect(table.rows[0][1].kind).toBe('number');
    expect(table.rows[0][1].value).toBe(70);
  });
});

describe('Avancement du chantier — fuseau horaire', () => {
  const tzInitial = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/Los_Angeles';
  });
  afterAll(() => {
    if (tzInitial === undefined) delete process.env.TZ;
    else process.env.TZ = tzInitial;
  });

  it('le jour du relevé reste celui saisi à l’ouest de Greenwich', () => {
    const iso = '2026-09-15T00:00:00.000Z';
    // Garde-fou du test : le fuseau forcé est bien pris en compte (le 14 en local).
    expect(new Date(iso).getDate()).toBe(14);
    expect(jourDuReleve(iso)).toBe('15/09/2026');
  });
});
