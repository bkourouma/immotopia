import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import OnboardingCard from '../../components/onboarding/OnboardingCard';
import { onboardingHiddenKey } from '../../components/onboarding/onboarding-utils';
import { ONBOARDING_QUERY_ENTITY } from '../../services/onboarding-service';
import type {
  OnboardingNextObjective,
  OnboardingProgress,
  OnboardingTrackView
} from '../../services/onboarding-service';
import { queryKey } from '../../lib/query-keys';

/**
 * Carte d'accueil « Objectifs de démarrage » (spec 051).
 *
 * Le réseau est simulé à la frontière (`api-client`), le vrai service tourne
 * par-dessus. La session (`useAuth`) porte l'utilisateur et ses droits : la
 * carte est visible de tous les collaborateurs (décision du 04/12), elle ne
 * consulte aucune permission.
 */

const TENANT = 'agency';
const USER = 'user-1';

const apiGet = vi.fn();
vi.mock('../../utils/api-client', () => ({
  default: { get: (...args: unknown[]) => apiGet(...args) }
}));

let permissions: string[] = ['TENANT_SETTINGS_VIEW'];
let sessionUser: { id: string } | null = { id: USER };
let sessionLoading = false;
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: sessionUser,
    isLoading: sessionLoading,
    isAuthenticated: true,
    activeTenantId: TENANT,
    hasPermission: (_tenant: string, permission: string | string[]) =>
      (Array.isArray(permission) ? permission : [permission]).some(item => permissions.includes(item))
  })
}));

function objective(over: Partial<OnboardingNextObjective> = {}): OnboardingNextObjective {
  return {
    key: 'syndic.copropriete.creee',
    label: 'Créer une copropriété',
    description: 'Le point de départ du syndic.',
    points: 10,
    status: 'TODO',
    href: `/tenant/${TENANT}/syndic/coproprietes/new`,
    trackKey: 'SYNDIC',
    trackLabel: 'Syndic de copropriété',
    stageLabel: 'Premiers pas',
    ...over
  };
}

function track(over: Partial<OnboardingTrackView> = {}): OnboardingTrackView {
  return {
    key: 'SYNDIC',
    label: 'Syndic de copropriété',
    packs: ['SYNDIC'],
    percent: 39.9,
    doneCount: 5,
    totalCount: 12,
    stages: [],
    ...over
  };
}

function progress(over: Partial<OnboardingProgress> = {}): OnboardingProgress {
  return {
    percent: 39.9,
    doneCount: 5,
    totalCount: 12,
    completed: false,
    canManage: false,
    nextObjectives: [objective()],
    tracks: [track()],
    generatedAt: '2026-12-04T10:00:00.000Z',
    ...over
  };
}

function respond(data: OnboardingProgress) {
  apiGet.mockResolvedValue({ data: { success: true, data } });
}

function mount() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { gcTime: 0 } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <OnboardingCard tenantId={TENANT} />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...view, queryClient };
}

/** Attend que la requête soit réglée (succès ou échec), pour conclure sur un rendu vide. */
async function settled(queryClient: QueryClient) {
  await waitFor(() => {
    const status = queryClient.getQueryState(queryKey(ONBOARDING_QUERY_ENTITY, TENANT))?.status;
    expect(status === 'success' || status === 'error').toBe(true);
  });
}

const hiddenKey = onboardingHiddenKey(TENANT, USER);

beforeEach(() => {
  apiGet.mockReset();
  permissions = ['TENANT_SETTINGS_VIEW'];
  sessionUser = { id: USER };
  sessionLoading = false;
  window.localStorage.removeItem(hiddenKey);
});

afterEach(() => window.localStorage.removeItem(hiddenKey));

describe('OnboardingCard — visibilité', () => {
  it('s’affiche pour tout collaborateur, sans exiger TENANT_SETTINGS_VIEW', async () => {
    permissions = [];
    respond(progress());
    mount();
    expect(await screen.findByRole('heading', { name: 'Objectifs de démarrage' })).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledTimes(1);
  });

  it('ne rend rien et n’appelle pas l’API tant que la session charge', async () => {
    sessionLoading = true;
    respond(progress());
    const { container } = mount();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(apiGet).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });
});

describe('OnboardingCard — quand la carte reste masquée', () => {
  it('ne rend rien sans utilisateur connecté', async () => {
    sessionUser = null;
    respond(progress());
    const { container } = mount();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(apiGet).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend rien sur un 403, sans message', async () => {
    apiGet.mockRejectedValue(Object.assign(new Error('Forbidden'), { response: { status: 403 } }));
    const { container, queryClient } = mount();
    await settled(queryClient);
    expect(apiGet).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend rien sur une erreur réseau, sans message', async () => {
    apiGet.mockRejectedValue(new Error('Network Error'));
    const { container, queryClient } = mount();
    await settled(queryClient);
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend rien quand aucun parcours ne s’applique', async () => {
    respond(progress({ tracks: [], nextObjectives: [] }));
    const { container, queryClient } = mount();
    await settled(queryClient);
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend rien (ni requête) si la carte a déjà été masquée', async () => {
    window.localStorage.setItem(hiddenKey, '1');
    respond(progress());
    const { container } = mount();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(apiGet).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();
  });

  it('ne rend rien si elle a été masquée une fois tout terminé', async () => {
    window.localStorage.setItem(hiddenKey, 'completed');
    respond(progress({ completed: true, percent: 100, doneCount: 12 }));
    const { container } = mount();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(container).toBeEmptyDOMElement();
  });
});

describe('OnboardingCard — contenu', () => {
  it('appelle le service de l’agence et affiche le pourcentage arrondi à l’inférieur', async () => {
    respond(progress({ percent: 39.9 }));
    mount();
    const ring = await screen.findByRole('progressbar', { name: 'Avancement des objectifs de démarrage' });
    expect(apiGet).toHaveBeenCalledWith(`/tenants/${TENANT}/onboarding`, undefined);
    expect(screen.getByRole('heading', { name: 'Objectifs de démarrage' })).toBeInTheDocument();
    expect(ring).toHaveAttribute('aria-valuenow', '39');
    expect(ring).toHaveAttribute('aria-valuetext', '39 %');
    expect(within(ring).getByText('39 %')).toBeInTheDocument();
  });

  it('n’affiche 100 % que si tout est fait', async () => {
    respond(progress({ percent: 99.96, doneCount: 11, completed: false }));
    mount();
    const ring = await screen.findByRole('progressbar', { name: 'Avancement des objectifs de démarrage' });
    expect(ring).toHaveAttribute('aria-valuetext', '99 %');
  });

  it('affiche « n objectifs atteints sur m », au singulier pour 0 ou 1', async () => {
    respond(progress({ doneCount: 5, totalCount: 12 }));
    const { unmount } = mount();
    expect(await screen.findByText('5 objectifs atteints sur 12')).toBeInTheDocument();
    unmount();

    respond(progress({ doneCount: 1, totalCount: 12 }));
    mount();
    expect(await screen.findByText('1 objectif atteint sur 12')).toBeInTheDocument();
  });

  it('n’affiche pas de ligne par parcours quand il n’y en a qu’un', async () => {
    respond(progress());
    mount();
    await screen.findByRole('progressbar', { name: 'Avancement des objectifs de démarrage' });
    expect(screen.queryByRole('list', { name: 'Avancement par parcours' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });

  it('affiche une ligne par parcours quand il y en a plusieurs', async () => {
    respond(
      progress({
        tracks: [
          track({ key: 'SYNDIC', label: 'Syndic de copropriété', percent: 45.5 }),
          track({ key: 'AGENCY', label: 'Gestion locative', percent: 20.2, doneCount: 2, totalCount: 10 })
        ]
      })
    );
    mount();
    const rows = await screen.findByRole('list', { name: 'Avancement par parcours' });
    expect(within(rows).getAllByRole('listitem')).toHaveLength(2);
    expect(
      within(rows).getByRole('progressbar', { name: 'Avancement du parcours Syndic de copropriété' })
    ).toHaveAttribute('aria-valuetext', '45 %');
    expect(within(rows).getByRole('progressbar', { name: 'Avancement du parcours Gestion locative' })).toHaveAttribute(
      'aria-valuenow',
      '20'
    );
  });

  it('un parcours entièrement écarté affiche « Non concerné », ni pourcentage ni barre', async () => {
    respond(
      progress({
        tracks: [
          track({ key: 'SYNDIC', label: 'Syndic de copropriété', percent: 100, doneCount: 0, totalCount: 0 }),
          track({ key: 'AGENCY', label: 'Gestion locative', percent: 20.2, doneCount: 2, totalCount: 10 })
        ]
      })
    );
    mount();
    const rows = await screen.findByRole('list', { name: 'Avancement par parcours' });
    const skipped = within(rows).getByText('Syndic de copropriété').closest('li') as HTMLElement;
    expect(within(skipped).getByText('Non concerné')).toBeInTheDocument();
    expect(within(skipped).queryByText(/%/)).not.toBeInTheDocument();
    expect(within(skipped).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(rows).getAllByRole('progressbar')).toHaveLength(1);
  });

  it('montre trois prochaines étapes au plus, avec un lien vers l’écran et aucun bouton sans écran', async () => {
    respond(
      progress({
        nextObjectives: [
          objective({ key: 'a', label: 'Créer une copropriété', points: 10, href: `/tenant/${TENANT}/syndic/new` }),
          objective({ key: 'b', label: 'Déposer le logo', points: 2.5, href: null }),
          objective({ key: 'c', label: 'Inviter un collaborateur', points: 2, href: `/tenant/${TENANT}/users` }),
          objective({ key: 'd', label: 'Quatrième étape', href: `/tenant/${TENANT}/other` })
        ]
      })
    );
    mount();
    const steps = await screen.findByRole('list', { name: 'Prochaines étapes' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.queryByText('Quatrième étape')).not.toBeInTheDocument();
    expect(within(steps).getByText('+10 %')).toBeInTheDocument();
    expect(within(steps).getByText('+2,5 %')).toBeInTheDocument();

    const actions = within(steps).getAllByRole('link', { name: /^Faire maintenant/ });
    expect(actions.map(link => link.getAttribute('href'))).toEqual([
      `/tenant/${TENANT}/syndic/new`,
      `/tenant/${TENANT}/users`
    ]);
    expect(screen.getByRole('link', { name: 'Faire maintenant : Créer une copropriété' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Faire maintenant : Déposer le logo' })).not.toBeInTheDocument();
  });

  it('ne suit jamais une adresse externe venue de l’API', async () => {
    respond(progress({ nextObjectives: [objective({ href: 'https://exemple.test/piege' })] }));
    mount();
    await screen.findByRole('list', { name: 'Prochaines étapes' });
    expect(screen.queryByRole('link', { name: /^Faire maintenant/ })).not.toBeInTheDocument();
  });

  it('mène à la page de tous les objectifs', async () => {
    respond(progress());
    mount();
    expect(await screen.findByRole('link', { name: 'Voir tous les objectifs' })).toHaveAttribute(
      'href',
      `/tenant/${TENANT}/demarrage`
    );
  });

  it('tolère un statut inconnu sans planter', async () => {
    respond(
      progress({
        nextObjectives: [
          objective({ key: 'x', label: 'Étape future', status: 'ARCHIVED' as unknown as 'TODO' }),
          objective({ key: 'y', label: 'Étape faite', status: 'DONE' })
        ]
      })
    );
    mount();
    const steps = await screen.findByRole('list', { name: 'Prochaines étapes' });
    expect(within(steps).getByText('Étape future')).toBeInTheDocument();
    expect(within(steps).getByText('Étape faite')).toBeInTheDocument();
  });

  it('écarte un objectif « non concerné » (SKIPPED) sans planter ni offrir « Faire maintenant »', async () => {
    respond(
      progress({
        canManage: true,
        nextObjectives: [
          objective({
            key: 'skip',
            label: 'Objectif écarté',
            status: 'SKIPPED',
            points: 0,
            href: `/tenant/${TENANT}/x`
          }),
          objective({ key: 'todo', label: 'Objectif à faire', href: `/tenant/${TENANT}/y` })
        ]
      })
    );
    mount();
    const steps = await screen.findByRole('list', { name: 'Prochaines étapes' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByText('Objectif écarté')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Faire maintenant : Objectif écarté' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Faire maintenant : Objectif à faire' })).toHaveAttribute(
      'href',
      `/tenant/${TENANT}/y`
    );
    // La carte n'offre aucune action « Non concerné », même à qui peut gérer.
    expect(screen.queryByRole('button', { name: /non concerné/i })).not.toBeInTheDocument();
  });

  it('n’affiche pas de liste d’étapes si seules des étapes écartées arrivent', async () => {
    respond(progress({ nextObjectives: [objective({ key: 'skip', label: 'Objectif écarté', status: 'SKIPPED' })] }));
    mount();
    await screen.findByRole('progressbar', { name: 'Avancement des objectifs de démarrage' });
    expect(screen.queryByRole('list', { name: 'Prochaines étapes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^Faire maintenant/ })).not.toBeInTheDocument();
  });
});

describe('OnboardingCard — masquer', () => {
  it('« Masquer » mémorise le choix et fait disparaître la carte', async () => {
    respond(progress());
    const user = userEvent.setup();
    const { container } = mount();
    await user.click(await screen.findByRole('button', { name: 'Masquer' }));
    expect(window.localStorage.getItem(hiddenKey)).toBe('1');
    expect(container).toBeEmptyDOMElement();
  });

  it('à 100 % : félicitations, pas de prochaines étapes, masquée pour de bon', async () => {
    respond(
      progress({
        completed: true,
        percent: 100,
        doneCount: 12,
        totalCount: 12,
        nextObjectives: [],
        tracks: [
          track({ percent: 100, doneCount: 12 }),
          track({ key: 'AGENCY', label: 'Gestion locative', percent: 100, doneCount: 12 })
        ]
      })
    );
    const user = userEvent.setup();
    const { container } = mount();
    expect(
      await screen.findByText('Bravo, votre espace est prêt : tous les objectifs sont atteints.')
    ).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Avancement des objectifs de démarrage' })).toHaveAttribute(
      'aria-valuetext',
      '100 %'
    );
    expect(screen.queryByRole('list', { name: 'Prochaines étapes' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Masquer' }));
    expect(window.localStorage.getItem(hiddenKey)).toBe('completed');
    expect(container).toBeEmptyDOMElement();
  });
});

describe('OnboardingCard — tout écarté', () => {
  it('sans objectif atteint : texte neutre, pas de félicitations, carte masquable en cours de route', async () => {
    respond(
      progress({
        completed: true,
        percent: 100,
        doneCount: 0,
        totalCount: 0,
        nextObjectives: [],
        tracks: [track({ percent: 100, doneCount: 0, totalCount: 0 })]
      })
    );
    const user = userEvent.setup();
    const { container } = mount();
    expect(await screen.findByText('Aucun objectif à atteindre pour le moment.')).toBeInTheDocument();
    expect(screen.queryByText(/Bravo/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 objectif atteint sur 0/)).not.toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Masquer' }));
    // Pas « masquée une fois terminée » : elle pourra revenir.
    expect(window.localStorage.getItem(hiddenKey)).toBe('1');
    expect(container).toBeEmptyDOMElement();
  });
});
