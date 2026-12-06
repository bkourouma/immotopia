import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import OnboardingPage from '../../pages/onboarding/OnboardingPage';
import { onboardingHiddenKey } from '../../components/onboarding/onboarding-utils';
import { __setFeedbackInstances } from '../../lib/feedback';
import { queryKey } from '../../lib/query-keys';
import type {
  OnboardingObjectiveView,
  OnboardingProgress,
  OnboardingTrackView
} from '../../services/onboarding-service';

/**
 * Page « Objectifs de démarrage » (spec 051). Le mock se pose à la frontière
 * réseau (`api-client`) : le vrai service, les vrais utilitaires et les vrais
 * composants d'avancement tournent par-dessus. Vitest refuse tout import qu'un
 * `vi.mock` ne déclare pas : chaque factory couvre les exports utilisés.
 */

const get = vi.fn();
const put = vi.fn();

vi.mock('../../utils/api-client', () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    put: (...args: unknown[]) => put(...args)
  }
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1' } })
}));

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));

const TENANT = 't1';
const ENDPOINT = `/tenants/${TENANT}/onboarding`;

function objective(
  overrides: Partial<OnboardingObjectiveView> & { key: string; label: string }
): OnboardingObjectiveView {
  return { description: '', points: 10, status: 'TODO', href: null, ...overrides };
}

function syndicTrack(): OnboardingTrackView {
  return {
    key: 'SYNDIC',
    label: 'Syndic de copropriété',
    packs: ['SYNDIC'],
    percent: 30,
    doneCount: 1,
    totalCount: 4,
    stages: [
      {
        key: 'agence',
        label: 'Mon agence <b>&</b>',
        pointsTotal: 40,
        pointsEarned: 12,
        objectives: [
          objective({
            key: 'agence.logo',
            label: "Ajouter le logo de l'agence",
            description: 'Le logo apparaît sur vos documents.',
            points: 12,
            status: 'DONE',
            href: `/tenant/${TENANT}/settings`
          }),
          objective({
            key: 'syndic.copropriete',
            label: 'Créer la première copropriété',
            description: 'Tout part de la copropriété.',
            points: 10,
            href: `/tenant/${TENANT}/syndic/nouvelle`
          }),
          objective({ key: 'syndic.portail', label: 'Ouvrir le portail {{n}}', points: 2.5, href: null }),
          objective({
            key: 'syndic.futur',
            label: 'Objectif au statut futur',
            status: 'ARCHIVED' as OnboardingObjectiveView['status'],
            href: `/tenant/${TENANT}/futur`
          })
        ]
      }
    ]
  };
}

function agencyTrack(): OnboardingTrackView {
  return {
    key: 'AGENCY',
    label: 'Gestion locative',
    packs: ['AGENCE'],
    percent: 50,
    doneCount: 1,
    totalCount: 2,
    stages: [
      {
        key: 'portefeuille',
        label: 'Le portefeuille',
        pointsTotal: 36,
        pointsEarned: 18,
        objectives: [
          objective({ key: 'agence.bien', label: 'Enregistrer le premier bien', status: 'DONE' }),
          objective({ key: 'agence.mandat', label: 'Créer un mandat de gestion', href: `/tenant/${TENANT}/mandats` })
        ]
      }
    ]
  };
}

function progress(overrides: Partial<OnboardingProgress> = {}): OnboardingProgress {
  return {
    percent: 30,
    doneCount: 1,
    totalCount: 4,
    completed: false,
    canManage: false,
    nextObjectives: [],
    tracks: [syndicTrack()],
    generatedAt: '2026-12-04T10:00:00.000Z',
    ...overrides
  };
}

function reply(data: OnboardingProgress) {
  return { data: { success: true, data } };
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/tenant/${TENANT}/demarrage`]}>
        <Routes>
          <Route path="/tenant/:tenantId/demarrage" element={<OnboardingPage />} />
          <Route path="/tenant/:tenantId/syndic/nouvelle" element={<div>Écran de création de copropriété</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const hiddenKey = onboardingHiddenKey(TENANT, 'u1');

beforeEach(() => {
  get.mockReset();
  put.mockReset();
  window.localStorage.removeItem(hiddenKey);
});

afterEach(() => {
  window.localStorage.removeItem(hiddenKey);
});

describe('<OnboardingPage>', () => {
  it('affiche un squelette pendant le chargement', () => {
    get.mockReturnValue(new Promise(() => undefined));
    renderPage();
    expect(screen.getByRole('status', { name: 'Chargement des objectifs de démarrage' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Objectifs de démarrage' })).toBeInTheDocument();
  });

  it('parcours unique : synthèse, bloc simple sans onglets, libellés API tels quels', async () => {
    get.mockResolvedValue(reply(progress()));
    renderPage();

    expect(await screen.findByRole('heading', { level: 2, name: 'Syndic de copropriété' })).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith(ENDPOINT, undefined);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Avancement global des objectifs de démarrage' })).toHaveAttribute(
      'aria-valuenow',
      '30'
    );
    expect(screen.getAllByText('1 objectif atteint sur 4').length).toBeGreaterThan(0);
    expect(screen.queryByText(/moyenne de vos/)).not.toBeInTheDocument();
    // Libellés de l'API rendus en texte brut, sans interpolation ni HTML.
    expect(screen.getByRole('heading', { level: 3, name: 'Mon agence <b>&</b>' })).toBeInTheDocument();
    expect(screen.getByText('Ouvrir le portail {{n}}')).toBeInTheDocument();
    expect(screen.getByText('Tout part de la copropriété.')).toBeInTheDocument();
  });

  it('affiche le sous-total de chaque étape et le poids des objectifs', async () => {
    get.mockResolvedValue(reply(progress()));
    renderPage();

    expect(await screen.findByText('12 / 40')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: "Avancement de l'étape Mon agence <b>&</b>" })).toHaveAttribute(
      'aria-valuenow',
      '30'
    );
    expect(screen.getByText('+12 %')).toBeInTheDocument();
    expect(screen.getByText('+2,5 %')).toBeInTheDocument();
  });

  it('distingue fait, à faire et statut inconnu ; « Faire maintenant » seulement pour un objectif à faire avec un lien', async () => {
    get.mockResolvedValue(reply(progress()));
    renderPage();
    await screen.findByText('Créer la première copropriété');

    const row = (label: string) => screen.getByText(label).closest('li') as HTMLElement;
    expect(within(row("Ajouter le logo de l'agence")).getByText('Fait')).toBeInTheDocument();
    expect(within(row('Créer la première copropriété')).getByText('À faire')).toBeInTheDocument();
    expect(within(row('Objectif au statut futur')).getByText('État inconnu')).toBeInTheDocument();

    const links = screen.getAllByRole('link', { name: /^Faire maintenant/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName('Faire maintenant : Créer la première copropriété');
    expect(links[0]).toHaveAttribute('href', `/tenant/${TENANT}/syndic/nouvelle`);
    expect(within(row("Ajouter le logo de l'agence")).queryByRole('link')).not.toBeInTheDocument();
    expect(within(row('Ouvrir le portail {{n}}')).queryByRole('link')).not.toBeInTheDocument();
    expect(within(row('Objectif au statut futur')).queryByRole('link')).not.toBeInTheDocument();
  });

  it('« Faire maintenant » navigue dans l’application vers le href de l’objectif', async () => {
    get.mockResolvedValue(reply(progress()));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('link', { name: 'Faire maintenant : Créer la première copropriété' }));
    expect(await screen.findByText('Écran de création de copropriété')).toBeInTheDocument();
  });

  it('plusieurs parcours : un onglet par parcours avec son pourcentage, rappel de la moyenne', async () => {
    get.mockResolvedValue(
      reply(progress({ percent: 40, doneCount: 2, totalCount: 6, tracks: [syndicTrack(), agencyTrack()] }))
    );
    const user = userEvent.setup();
    renderPage();

    const syndicTab = await screen.findByRole('tab', { name: /Syndic de copropriété/ });
    expect(syndicTab).toHaveTextContent('30 %');
    expect(screen.getByRole('tab', { name: /Gestion locative/ })).toHaveTextContent('50 %');
    expect(screen.getByText('2 objectifs atteints sur 6')).toBeInTheDocument();
    expect(screen.getByText(/Le pourcentage global est la moyenne de vos 2 parcours\./)).toBeInTheDocument();
    expect(screen.getByText('Créer la première copropriété')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /Gestion locative/ }));
    expect(await screen.findByText('Créer un mandat de gestion')).toBeVisible();
    expect(screen.getByRole('heading', { level: 3, name: 'Le portefeuille' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Faire maintenant : Créer un mandat de gestion' })).toHaveAttribute(
      'href',
      `/tenant/${TENANT}/mandats`
    );
  });

  it('félicite quand tout est fait', async () => {
    get.mockResolvedValue(reply(progress({ percent: 100, doneCount: 4, totalCount: 4, completed: true })));
    renderPage();

    expect(await screen.findByText('Bravo, tous les objectifs sont atteints !')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Avancement global des objectifs de démarrage' })).toHaveAttribute(
      'aria-valuenow',
      '100'
    );
  });

  it('ne suit ni lien externe ni adresse sans origine, garde un chemin interne avec paramètres', async () => {
    const track = syndicTrack();
    track.stages[0].objectives = [
      objective({ key: 'a', label: 'Objectif lien externe', href: 'https://exemple.test/x' }),
      objective({ key: 'b', label: 'Objectif lien protocole', href: '//exemple.test/x' }),
      objective({
        key: 'c',
        label: 'Objectif interne',
        href: `/tenant/${TENANT}/finance/stock/parametrage?onglet=lieux`
      })
    ];
    get.mockResolvedValue(reply(progress({ tracks: [track] })));
    renderPage();

    const links = await screen.findAllByRole('link', { name: /^Faire maintenant/ });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName('Faire maintenant : Objectif interne');
    expect(links[0]).toHaveAttribute('href', `/tenant/${TENANT}/finance/stock/parametrage?onglet=lieux`);
  });

  it('tout écarté (completed sans objectif atteint) : texte neutre, ni félicitations ni « 0 sur 0 »', async () => {
    get.mockResolvedValue(reply(progress({ percent: 100, doneCount: 0, totalCount: 0, completed: true })));
    renderPage();

    expect(await screen.findByText('Aucun objectif à atteindre pour le moment.')).toBeInTheDocument();
    expect(screen.queryByText(/Bravo/)).not.toBeInTheDocument();
    expect(screen.queryByText('0 objectif atteint sur 0')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('progressbar', { name: 'Avancement global des objectifs de démarrage' })
    ).not.toBeInTheDocument();
  });

  it('erreur réseau : « Réessayer » relance la lecture', async () => {
    get.mockRejectedValueOnce(new Error('réseau')).mockResolvedValue(reply(progress()));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Objectifs indisponibles')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Créer la première copropriété')).toBeInTheDocument();
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('403 : accès refusé, sans « Réessayer » ni « Actualiser »', async () => {
    get.mockRejectedValue({ response: { status: 403 } });
    renderPage();

    expect(await screen.findByText('Accès non autorisé')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Actualiser/ })).not.toBeInTheDocument();
  });

  it('aucun parcours : état vide explicatif', async () => {
    get.mockResolvedValue(reply(progress({ tracks: [], doneCount: 0, totalCount: 0, percent: 0 })));
    renderPage();

    expect(await screen.findByText('Aucun objectif pour le moment')).toBeInTheDocument();
    expect(
      screen.getByText("Aucun objectif de démarrage ne s'applique à cet espace pour l'instant.")
    ).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });

  it('« Actualiser » force le recalcul (fresh) et affiche les nouvelles données', async () => {
    const updated = progress({ percent: 55, doneCount: 3, totalCount: 4 });
    get.mockImplementation((_url: string, config?: { params?: { fresh?: number } }) =>
      Promise.resolve(reply(config?.params?.fresh ? updated : progress()))
    );
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Créer la première copropriété');

    await user.click(screen.getByRole('button', { name: /Actualiser/ }));
    expect(await screen.findByText('3 objectifs atteints sur 4')).toBeInTheDocument();
    expect(get).toHaveBeenLastCalledWith(ENDPOINT, { params: { fresh: 1 } });
    expect(screen.getByRole('progressbar', { name: 'Avancement global des objectifs de démarrage' })).toHaveAttribute(
      'aria-valuenow',
      '55'
    );
  });

  it('un échec d’actualisation se signale sans effacer les objectifs affichés', async () => {
    get.mockResolvedValueOnce(reply(progress())).mockRejectedValueOnce(new Error('réseau'));
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Créer la première copropriété');

    await user.click(screen.getByRole('button', { name: /Actualiser/ }));
    expect(await screen.findByText("L'actualisation a échoué. Réessayez dans un instant.")).toBeInTheDocument();
    expect(screen.getByText('Créer la première copropriété')).toBeInTheDocument();
  });

  it('carte masquée en cours de route : « Afficher sur le tableau de bord » la réaffiche puis disparaît', async () => {
    window.localStorage.setItem(hiddenKey, '1');
    get.mockResolvedValue(reply(progress()));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Afficher sur le tableau de bord/ }));
    expect(window.localStorage.getItem(hiddenKey)).toBeNull();
    expect(screen.queryByRole('button', { name: /Afficher sur le tableau de bord/ })).not.toBeInTheDocument();
    expect(screen.getByText('La carte est de nouveau affichée sur le tableau de bord.')).toBeInTheDocument();
  });

  it('jamais de bouton « Afficher sur le tableau de bord » pour une carte masquée à 100 % ou visible', async () => {
    window.localStorage.setItem(hiddenKey, 'completed');
    get.mockResolvedValue(reply(progress()));
    const { unmount } = renderPage();
    await screen.findByText('Créer la première copropriété');
    expect(screen.queryByRole('button', { name: /Afficher sur le tableau de bord/ })).not.toBeInTheDocument();
    unmount();

    window.localStorage.removeItem(hiddenKey);
    renderPage();
    await screen.findByText('Créer la première copropriété');
    expect(screen.queryByRole('button', { name: /Afficher sur le tableau de bord/ })).not.toBeInTheDocument();
  });
});

/**
 * Écarter / réactiver un objectif (proposition §7 H1, §8.1) : réservé à
 * `canManage`, réponse posée dans le cache partagé avec la carte d'accueil.
 */
describe('<OnboardingPage> — objectifs « Non concerné »', () => {
  const COPRO = 'Créer la première copropriété';
  const COPRO_KEY = 'syndic.copropriété';
  const PUT_URL = `${ENDPOINT}/objectives/${encodeURIComponent(COPRO_KEY)}`;

  /** Le parcours Syndic, avec l'objectif « copropriété » dans l'état voulu. */
  function withCopro(status: OnboardingObjectiveView['status'], overrides: Partial<OnboardingProgress> = {}) {
    const track = syndicTrack();
    const stage = track.stages[0];
    stage.objectives = stage.objectives.map(item =>
      item.key === 'syndic.copropriete'
        ? { ...item, key: COPRO_KEY, status, points: status === 'SKIPPED' ? 0 : item.points }
        : item
    );
    if (status === 'SKIPPED') {
      stage.pointsTotal = 30;
      track.totalCount = 3;
    }
    return progress({ canManage: true, tracks: [track], ...overrides });
  }

  const row = (label: string) => screen.getByText(label).closest('li') as HTMLElement;
  const errorMessage = vi.fn();

  beforeEach(() => {
    errorMessage.mockReset();
    __setFeedbackInstances({ message: { error: errorMessage } } as unknown as Parameters<
      typeof __setFeedbackInstances
    >[0]);
  });

  afterEach(() => {
    __setFeedbackInstances(null);
  });

  it('écarter : confirmation, PUT { skipped: true } sur la clé encodée, nouvelles données et cache mis à jour', async () => {
    get.mockResolvedValue(reply(withCopro('TODO')));
    const updated = withCopro('SKIPPED', { doneCount: 1, totalCount: 3, percent: 40 });
    put.mockResolvedValue(reply(updated));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const user = userEvent.setup();
    renderPage(client);

    await user.click(await screen.findByRole('button', { name: `Non concerné : ${COPRO}` }));
    expect(await screen.findByText('Écarter cet objectif ?')).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Écarter' }));

    expect(await screen.findByRole('button', { name: `Réactiver : ${COPRO}` })).toBeInTheDocument();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(PUT_URL, { skipped: true });
    expect(within(row(COPRO)).getByText('Non concerné')).toBeInTheDocument();
    expect(within(row(COPRO)).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('12 / 30')).toBeInTheDocument();
    expect(client.getQueryData(queryKey('onboarding-progress', TENANT))).toEqual(updated);
  });

  it('réactiver : sans confirmation, PUT { skipped: false } et objectif de nouveau à faire', async () => {
    get.mockResolvedValue(reply(withCopro('SKIPPED')));
    put.mockResolvedValue(reply(withCopro('TODO')));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: `Réactiver : ${COPRO}` }));
    expect(await screen.findByRole('link', { name: `Faire maintenant : ${COPRO}` })).toBeInTheDocument();
    expect(put).toHaveBeenCalledWith(PUT_URL, { skipped: false });
    expect(within(row(COPRO)).getByText('À faire')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Non concerné : ${COPRO}` })).toBeInTheDocument();
  });

  it('échec du PUT : message d’erreur, objectif inchangé', async () => {
    get.mockResolvedValue(reply(withCopro('TODO')));
    put.mockRejectedValue(new Error('réseau'));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: `Non concerné : ${COPRO}` }));
    await user.click(await screen.findByRole('button', { name: 'Écarter' }));

    await vi.waitFor(() =>
      expect(errorMessage).toHaveBeenCalledWith(`« ${COPRO} » n'a pas pu être modifié. Réessayez dans un instant.`)
    );
    expect(within(row(COPRO)).getByText('À faire')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: `Faire maintenant : ${COPRO}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Non concerné : ${COPRO}` })).toBeInTheDocument();
  });

  it('sans canManage : ni « Non concerné » ni « Réactiver »', async () => {
    get.mockResolvedValue(reply(withCopro('SKIPPED', { canManage: false })));
    renderPage();
    await screen.findByText(COPRO);

    expect(screen.queryByRole('button', { name: /^Non concerné :/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Réactiver :/ })).not.toBeInTheDocument();
  });

  it('un objectif écarté : atténué, « Non concerné », sans points ni « Faire maintenant »', async () => {
    get.mockResolvedValue(reply(withCopro('SKIPPED')));
    renderPage();
    await screen.findByText(COPRO);

    const skipped = row(COPRO);
    expect(skipped).toHaveAttribute('data-status', 'skipped');
    expect(within(skipped).getByText('Non concerné')).toBeInTheDocument();
    expect(within(skipped).queryByText(/%/)).not.toBeInTheDocument();
    expect(within(skipped).queryByRole('link')).not.toBeInTheDocument();
    expect(within(skipped).queryByRole('button', { name: /^Non concerné :/ })).not.toBeInTheDocument();
  });

  it('fait ou statut inconnu : aucune action, même avec canManage', async () => {
    get.mockResolvedValue(reply(withCopro('TODO')));
    renderPage();
    await screen.findByText(COPRO);

    for (const label of ["Ajouter le logo de l'agence", 'Objectif au statut futur']) {
      expect(within(row(label)).queryByRole('button')).not.toBeInTheDocument();
      expect(within(row(label)).queryByRole('link')).not.toBeInTheDocument();
    }
    expect(within(row('Objectif au statut futur')).getByText('État inconnu')).toBeInTheDocument();
    // Objectif à faire sans écran : « Non concerné » reste proposé, pas « Faire maintenant ».
    expect(within(row('Ouvrir le portail {{n}}')).getByRole('button', { name: /^Non concerné :/ })).toBeInTheDocument();
    expect(within(row('Ouvrir le portail {{n}}')).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('<OnboardingPage> — étapes et parcours entièrement écartés', () => {
  /** Parcours Syndic dont l'unique étape n'a plus que des objectifs écartés (total API : 0 point). */
  function skippedSyndicTrack(): OnboardingTrackView {
    const track = syndicTrack();
    const stage = track.stages[0];
    stage.objectives = stage.objectives.map(item => ({ ...item, status: 'SKIPPED', points: 0 }));
    stage.pointsTotal = 0;
    stage.pointsEarned = 0;
    track.doneCount = 0;
    track.totalCount = 0;
    track.percent = 0;
    return track;
  }

  it('une étape à 0 point : étiquette « Non concerné » au lieu de « 0 / 0 », pas de barre', async () => {
    const track = syndicTrack();
    track.stages.push({
      key: 'paiements',
      label: 'Moyens de paiement',
      pointsTotal: 0,
      pointsEarned: 0,
      objectives: [
        objective({
          key: 'syndic.mobile',
          label: 'Déclarer un numéro de paiement mobile',
          status: 'SKIPPED',
          points: 0
        })
      ]
    });
    get.mockResolvedValue(reply(progress({ tracks: [track] })));
    renderPage();

    const heading = await screen.findByRole('heading', { level: 3, name: 'Moyens de paiement' });
    const section = heading.closest('section') as HTMLElement;
    expect(within(section).queryByText('0 / 0')).not.toBeInTheDocument();
    expect(within(section).queryByRole('progressbar')).not.toBeInTheDocument();
    // Étiquette de l'étape + étiquette de l'objectif écarté.
    expect(within(section).getAllByText('Non concerné')).toHaveLength(2);
    // L'étape voisine garde son sous-total et sa barre.
    expect(screen.getByText('12 / 40')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: "Avancement de l'étape Mon agence <b>&</b>" })).toBeInTheDocument();
  });

  it('un parcours entièrement écarté : « Non concerné » dans l’onglet et l’en-tête, ni barre à 0 % ni « 0 sur 0 »', async () => {
    get.mockResolvedValue(
      reply(progress({ percent: 50, doneCount: 1, totalCount: 2, tracks: [agencyTrack(), skippedSyndicTrack()] }))
    );
    const user = userEvent.setup();
    renderPage();

    const tab = await screen.findByRole('tab', { name: /Syndic de copropriété/ });
    expect(tab).toHaveTextContent('Non concerné');
    expect(tab).not.toHaveTextContent('%');
    await user.click(tab);

    expect(await screen.findByText("Ajouter le logo de l'agence")).toBeVisible();
    expect(
      screen.queryByRole('progressbar', { name: 'Avancement du parcours Syndic de copropriété' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('0 objectif atteint sur 0')).not.toBeInTheDocument();
    expect(screen.queryByText('0 / 0')).not.toBeInTheDocument();
  });
});
