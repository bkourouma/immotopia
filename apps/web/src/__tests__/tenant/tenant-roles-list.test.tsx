import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { TenantRolesList } from '../../pages/tenant/TenantRolesList';

/** Profils d'utilisateurs : liste, navigation, suppression, états. Mock à la frontière réseau. */

const access = vi.hoisted(() => ({
  value: { ready: true, allowed: true } as { ready: boolean; allowed: boolean; failed?: boolean; retry?: () => void }
}));
const get = vi.hoisted(() => vi.fn());
const del = vi.hoisted(() => vi.fn());

vi.mock('../../utils/api-client', () => ({
  default: {
    get: (...args: unknown[]) => get(...args),
    delete: (...args: unknown[]) => del(...args)
  }
}));
vi.mock('../../hooks/useMenuAccess', () => ({
  useMenuEntryAccess: () => access.value
}));
const viewport = vi.hoisted(() => ({ mobile: false }));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({
    screens: {},
    active: viewport.mobile ? 'xs' : 'lg',
    isMobile: viewport.mobile,
    isTablet: false,
    isDesktop: !viewport.mobile
  })
}));

const base = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };
const ADMIN = {
  ...base,
  id: 'r-admin',
  key: 'TENANT_ADMIN',
  name: 'Admin',
  description: null,
  isCustom: false,
  permissionCount: 40,
  memberCount: 2
};
const CUSTOM = {
  ...base,
  id: 'r-custom',
  key: 'TENANT_CUSTOM_ABC',
  name: 'Chargé de visites',
  description: 'Fait les visites',
  isCustom: true,
  permissionCount: 7,
  memberCount: 3
};

function Where() {
  const { pathname, search } = useLocation();
  return <div data-testid="where">{pathname + search}</div>;
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/t1/roles']}>
          <Routes>
            <Route path="/tenant/:tenantId/roles" element={<TenantRolesList />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const T = { timeout: 8000 };

const OPEN_CAPS = { customRolesAvailable: true, includedInPacks: ['Agence'], customRoleCount: 1, maxCustomRoles: 50 };
const LOCKED_CAPS = {
  customRolesAvailable: false,
  includedInPacks: ['Agence', 'Syndic', 'Promoteur'],
  customRoleCount: 1,
  maxCustomRoles: 50
};

/** Réponses du réseau : liste des profils et capacités (réglables par test). */
function mockNetwork(opts: { roles?: unknown[]; caps?: unknown; capsFails?: boolean } = {}) {
  get.mockImplementation(async (url: string) => {
    if (url === '/tenants/t1/roles/capabilities') {
      if (opts.capsFails) throw { response: { status: 500, data: { message: 'Capacités indisponibles' } } };
      return { data: { success: true, data: opts.caps ?? OPEN_CAPS } };
    }
    return { data: { success: true, data: opts.roles ?? [ADMIN, CUSTOM] } };
  });
}

beforeEach(() => {
  access.value = { ready: true, allowed: true, failed: false, retry: () => {} };
  viewport.mobile = false;
  get.mockReset();
  del.mockReset();
  mockNetwork();
});

describe('TenantRolesList', () => {
  it('affiche les deux blocs avec leurs compteurs', async () => {
    renderPage();
    expect(await screen.findByText('Chargé de visites', undefined, T)).toBeInTheDocument();
    expect(get).toHaveBeenCalledWith('/tenants/t1/roles');
    const standards = screen.getByRole('table', { name: 'Profils standards' });
    const customs = screen.getByRole('table', { name: 'Profils personnalisés' });
    expect(within(standards).getByText('40')).toBeInTheDocument();
    expect(within(standards).getByText('2')).toBeInTheDocument();
    expect(within(customs).getByText('7')).toBeInTheDocument();
    expect(within(customs).getByText('3')).toBeInTheDocument();
    expect(within(customs).getByText('Fait les visites')).toBeInTheDocument();
  });

  it("ne propose ni modification ni suppression d'un profil standard", async () => {
    renderPage();
    await screen.findByText('Chargé de visites', undefined, T);
    const standards = screen.getByRole('table', { name: 'Profils standards' });
    expect(within(standards).queryByRole('button', { name: /Modifier/ })).toBeNull();
    expect(within(standards).queryByRole('button', { name: /Supprimer/ })).toBeNull();
    await userEvent.click(within(standards).getByRole('button', { name: /Voir les droits/ }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/tenant/t1/roles/r-admin');
  });

  it('crée, duplique et modifie par navigation', async () => {
    renderPage();
    await screen.findByText('Chargé de visites', undefined, T);
    await userEvent.click(screen.getByRole('button', { name: /Dupliquer le profil/ }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/tenant/t1/roles/new?from=r-custom');
  });

  it('modifie un profil personnalisé', async () => {
    renderPage();
    await screen.findByText('Chargé de visites', undefined, T);
    await userEvent.click(screen.getByRole('button', { name: /Modifier le profil/ }));
    expect(await screen.findByTestId('where')).toHaveTextContent('/tenant/t1/roles/r-custom');
  });

  it('crée un profil depuis le bouton principal', async () => {
    renderPage();
    await screen.findByText('Chargé de visites', undefined, T);
    await userEvent.click(screen.getAllByRole('button', { name: /Créer un profil/ })[0]);
    expect(await screen.findByTestId('where')).toHaveTextContent('/tenant/t1/roles/new');
  });

  it('supprime après confirmation', async () => {
    del.mockResolvedValue({ data: { success: true } });
    renderPage();
    await screen.findByText('Chargé de visites', undefined, T);
    await userEvent.click(screen.getByRole('button', { name: /Supprimer le profil/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Oui, supprimer' }));
    expect(del).toHaveBeenCalledWith('/tenants/t1/roles/r-custom');
    expect(await screen.findByText('Profil supprimé', undefined, T)).toBeInTheDocument();
  });

  it('affiche le message du serveur quand la suppression est refusée (409)', async () => {
    del.mockRejectedValue({
      response: { status: 409, data: { message: 'Profil porté par 2 collaborateurs et 1 invitation.' } }
    });
    renderPage();
    await screen.findByText('Chargé de visites', undefined, T);
    await userEvent.click(screen.getByRole('button', { name: /Supprimer le profil/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Oui, supprimer' }));
    expect(
      await screen.findByText('Profil porté par 2 collaborateurs et 1 invitation.', undefined, T)
    ).toBeInTheDocument();
    expect(screen.getByText('Chargé de visites')).toBeInTheDocument();
  });

  it('affiche un état vide pour les profils personnalisés', async () => {
    mockNetwork({ roles: [ADMIN] });
    renderPage();
    expect(await screen.findByText('Aucun profil personnalisé pour le moment.', undefined, T)).toBeInTheDocument();
  });

  it("affiche l'erreur du serveur avec Réessayer", async () => {
    get.mockImplementation(async (url: string) => {
      if (url.endsWith('/capabilities')) return { data: { data: OPEN_CAPS } };
      throw { response: { data: { message: 'Service indisponible' } } };
    });
    renderPage();
    expect(await screen.findByText('Service indisponible', undefined, T)).toBeInTheDocument();
    mockNetwork();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Chargé de visites', undefined, T)).toBeInTheDocument();
  });

  describe('profils personnalisés réservés à certains packs', () => {
    it('verrouillé : encart avec les packs, pas de création, modifier et dupliquer désactivés, suppression possible', async () => {
      mockNetwork({ caps: LOCKED_CAPS });
      del.mockResolvedValue({ data: { success: true } });
      renderPage();
      await screen.findByText('Chargé de visites', undefined, T);
      expect(
        await screen.findByText(/est comprise dans les packs Agence, Syndic et Promoteur/, undefined, T)
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voir mon abonnement' })).toHaveAttribute(
        'href',
        '/tenant/t1/settings/abonnement'
      );
      expect(screen.queryByRole('button', { name: /Créer un profil/ })).toBeNull();
      expect(screen.getByRole('button', { name: /Modifier le profil/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Dupliquer le profil/ })).toBeDisabled();
      const standards = screen.getByRole('table', { name: 'Profils standards' });
      expect(within(standards).getByRole('button', { name: /Voir les droits/ })).toBeEnabled();
      await userEvent.click(screen.getByRole('button', { name: /Supprimer le profil/ }));
      await userEvent.click(await screen.findByRole('button', { name: 'Oui, supprimer' }));
      expect(del).toHaveBeenCalledWith('/tenants/t1/roles/r-custom');
    });

    it("verrouillé et sans profil personnalisé : l'état vide ne propose pas de création", async () => {
      mockNetwork({ roles: [ADMIN], caps: { ...LOCKED_CAPS, customRoleCount: 0 } });
      renderPage();
      expect(await screen.findByText('Aucun profil personnalisé pour le moment.', undefined, T)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Créer un profil/ })).toBeNull();
    });

    it('plafond atteint : création et duplication désactivées, avec le motif affiché', async () => {
      mockNetwork({ caps: { ...OPEN_CAPS, customRoleCount: 50 } });
      renderPage();
      await screen.findByText('Chargé de visites', undefined, T);
      expect(await screen.findByText('Nombre maximal de profils atteint.', undefined, T)).toBeVisible();
      expect(screen.getByRole('button', { name: /Créer un profil/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Dupliquer le profil/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: /Modifier le profil/ })).toBeEnabled();
    });

    it('capacités en échec : comportement permissif, sans erreur bloquante', async () => {
      mockNetwork({ capsFails: true });
      renderPage();
      await screen.findByText('Chargé de visites', undefined, T);
      expect(screen.getByRole('button', { name: /Créer un profil/ })).toBeEnabled();
      expect(screen.getByRole('button', { name: /Modifier le profil/ })).toBeEnabled();
      expect(screen.queryByText('Capacités indisponibles')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Voir mon abonnement' })).toBeNull();
    });
  });

  describe('mobile (375 px)', () => {
    it('tableaux resserrés : compteurs sous le nom, actions en icônes accessibles, pas de largeur forcée', async () => {
      viewport.mobile = true;
      const user = userEvent.setup();
      renderPage();
      const standards = await screen.findByRole('table', { name: 'Profils standards' }, T);
      expect(within(standards).queryByRole('columnheader', { name: 'Droits' })).toBeNull();
      expect(await within(standards).findByText(/Collaborateurs : 2 · Droits : 40/, undefined, T)).toBeInTheDocument();
      expect(standards.closest('.ant-table-content')?.getAttribute('style') ?? '').not.toContain('max-content');
      const voir = within(standards).getByRole('button', { name: /Voir les droits du profil/ });
      expect(voir).toHaveTextContent('');
      await user.click(voir);
      expect(await screen.findByTestId('where', undefined, T)).toHaveTextContent('/tenant/t1/roles/r-admin');
    });

    it('profils personnalisés : modifier, dupliquer et supprimer restent atteignables', async () => {
      viewport.mobile = true;
      renderPage();
      const custom = await screen.findByRole('table', { name: 'Profils personnalisés' }, T);
      expect(await within(custom).findByRole('button', { name: /Modifier le profil/ }, T)).toBeInTheDocument();
      expect(within(custom).getByRole('button', { name: /Dupliquer le profil/ })).toBeInTheDocument();
      expect(within(custom).getByRole('button', { name: /Supprimer le profil/ })).toBeInTheDocument();
    });
  });

  it("refuse l'accès sans TENANT_ROLES_MANAGE, sans appeler l'API", async () => {
    access.value = { ready: true, allowed: false };
    renderPage();
    expect(await screen.findByText('Accès non autorisé', undefined, T)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});

describe('TenantRolesList : lecture des droits en échec', () => {
  it('affiche l\u2019état d\u2019erreur, pas « Accès non autorisé », aucun appel, et Réessayer relance la lecture', async () => {
    const retry = vi.fn();
    access.value = { ready: true, allowed: false, failed: true, retry };
    renderPage();
    expect(await screen.findByTestId('access-read-error')).toBeInTheDocument();
    expect(screen.getByText('Impossible de vérifier vos droits')).toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
