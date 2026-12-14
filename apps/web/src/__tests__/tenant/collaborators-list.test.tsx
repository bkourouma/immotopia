import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { CollaboratorsList } from '../../pages/tenant/CollaboratorsList';
import { queryKey } from '../../lib/query-keys';

/**
 * Collaborateurs : liste paginée serveur pilotée par la barre de recherche.
 * Critères dans l'URL, requête `listMembers` rejouée à chaque changement,
 * « aucun résultat » avec Effacer, export aux mêmes critères.
 */

const isDesktop = vi.hoisted(() => ({ value: true }));
const listMembers = vi.hoisted(() => vi.fn());
const listTenantRoles = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({
    screens: {},
    active: isDesktop.value ? 'lg' : 'xs',
    isMobile: !isDesktop.value,
    isTablet: false,
    isDesktop: isDesktop.value
  })
}));
const access = vi.hoisted(() => ({
  value: { ready: true, permissions: null } as {
    ready: boolean;
    permissions: Set<string> | null;
    failed?: boolean;
    retry?: () => void;
  }
}));
vi.mock('../../hooks/useMenuAccess', () => ({ useMyMenuAccess: () => access.value }));
vi.mock('../../services/membership-service', () => ({
  listMembers: (...args: unknown[]) => listMembers(...args),
  disableMember: vi.fn(),
  enableMember: vi.fn()
}));
vi.mock('../../services/tenant-role-service', () => ({
  listTenantRoles: (...args: unknown[]) => listTenantRoles(...args)
}));

const MEMBER = {
  id: 'm1',
  userId: 'u1',
  status: 'ACTIVE',
  roles: [{ id: 'r1', key: 'AGENT', name: 'Agent' }],
  user: { id: 'u1', email: 'kouame@exemple.test', fullName: 'Kouamé Yao', lastLoginAt: null }
};

function reponse(members: unknown[]) {
  return {
    success: true,
    data: { members, pagination: { page: 1, limit: 20, total: members.length, totalPages: 1 } }
  };
}

function Url() {
  const { search } = useLocation();
  return <div data-testid="url">{search}</div>;
}

let lastClient: QueryClient;

function renderPage(initial = '/tenant/t1/collaborators') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastClient = client;
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={[initial]}>
          <Url />
          <Routes>
            <Route path="/tenant/:tenantId/collaborators" element={<CollaboratorsList />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const T = { timeout: 8000 };

beforeEach(() => {
  isDesktop.value = true;
  access.value = { ready: true, permissions: null, failed: false, retry: () => {} };
  listMembers.mockReset();
  listTenantRoles.mockReset();
  listMembers.mockResolvedValue(reponse([MEMBER]));
  listTenantRoles.mockResolvedValue([{ id: 'r1', key: 'AGENT', name: 'Agent', isCustom: false }]);
});

describe('CollaboratorsList : recherche multicritères', () => {
  it('charge la première page sans critère', async () => {
    renderPage();
    expect(await screen.findByText('Kouamé Yao', undefined, T)).toBeInTheDocument();
    expect(listMembers).toHaveBeenCalledWith('t1', { page: 1, limit: 20 });
    expect(screen.getByRole('search')).toBeInTheDocument();
  });

  it('affiche un profil personnalisé avec son nom saisi et le repère, via les profils de l’agence', async () => {
    const custom = { id: 'r9', key: 'TENANT_CUSTOM_ABC', name: 'Chargé de clientèle', isCustom: true };
    listTenantRoles.mockResolvedValue([custom]);
    listMembers.mockResolvedValue(reponse([{ ...MEMBER, roles: [custom] }]));
    renderPage();
    expect(await screen.findByText('Chargé de clientèle', undefined, T)).toBeInTheDocument();
    expect(screen.getByText('Personnalisé')).toBeInTheDocument();
    expect(listTenantRoles).toHaveBeenCalledWith('t1');
  });

  it('relit les profils du filtre « Rôle » quand un profil est créé ou supprimé (clé tenant-roles)', async () => {
    renderPage();
    await screen.findByText('Kouamé Yao', undefined, T);
    await vi.waitFor(() => expect(listTenantRoles).toHaveBeenCalledTimes(1), T);
    // Même invalidation que celle de RolePermissionForm et de TenantRolesList après une écriture.
    await lastClient.invalidateQueries({ queryKey: queryKey('tenant-roles', 't1') });
    await vi.waitFor(() => expect(listTenantRoles).toHaveBeenCalledTimes(2), T);
  });

  it('applique la saisie après le debounce et la met dans l’URL', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Kouamé Yao', undefined, T);
    await user.type(within(screen.getByRole('search')).getByRole('textbox'), 'kou');
    await vi.waitFor(
      () => expect(listMembers).toHaveBeenLastCalledWith('t1', { search: 'kou', page: 1, limit: 20 }),
      T
    );
    expect(screen.getByTestId('url').textContent).toContain('q=kou');
  });

  it('relit les critères de l’URL et affiche des puces', async () => {
    renderPage('/tenant/t1/collaborators?status=ACTIVE,DISABLED&role=r1');
    await screen.findByText('Kouamé Yao', undefined, T);
    expect(listMembers).toHaveBeenCalledWith('t1', {
      status: 'ACTIVE,DISABLED',
      roleId: 'r1',
      page: 1,
      limit: 20
    });
    expect((await within(screen.getByRole('search')).findAllByText(/Actif/, undefined, T)).length).toBeGreaterThan(0);
  });

  it('propose d’effacer les critères quand rien ne correspond', async () => {
    const user = userEvent.setup();
    listMembers.mockImplementation(async (_t: string, params: Record<string, unknown>) =>
      reponse(params.search ? [] : [MEMBER])
    );
    renderPage('/tenant/t1/collaborators?q=zzz');
    expect(
      await screen.findByText('Aucun élément ne correspond aux filtres appliqués.', undefined, T)
    ).toBeInTheDocument();
    const boutons = screen.getAllByRole('button', { name: 'Effacer les critères' });
    await user.click(boutons[boutons.length - 1]);
    expect(await screen.findByText('Kouamé Yao', undefined, T)).toBeInTheDocument();
    expect(listMembers).toHaveBeenLastCalledWith('t1', { page: 1, limit: 20 });
    expect(screen.getByTestId('url').textContent).not.toContain('q=');
  });

  it('affiche le message de liste vide sans critère', async () => {
    listMembers.mockResolvedValue(reponse([]));
    renderPage();
    expect(await screen.findByText('Aucun collaborateur pour le moment.', undefined, T)).toBeInTheDocument();
  });
});

describe('CollaboratorsList : actions selon les droits (BUG-2026-12-12-005)', () => {
  const invite = () => screen.queryByRole('button', { name: /Inviter un collaborateur/ });

  it('administrateur ou super-admin (aucune restriction) : invitation et désactivation proposées', async () => {
    renderPage();
    await screen.findByText('Kouamé Yao', undefined, T);
    expect(invite()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Désactiver Kouamé Yao/ })).toBeInTheDocument();
  });

  it('sans USERS_CREATE : pas de bouton « Inviter un collaborateur »', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_VIEW', 'USERS_EDIT', 'USERS_DISABLE']) };
    renderPage();
    await screen.findByText('Kouamé Yao', undefined, T);
    expect(invite()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Désactiver Kouamé Yao/ })).toBeInTheDocument();
  });

  it('avec USERS_CREATE : le bouton est là', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_VIEW', 'USERS_CREATE']) };
    renderPage();
    await screen.findByText('Kouamé Yao', undefined, T);
    expect(invite()).toBeInTheDocument();
    // Sans USERS_DISABLE, pas de désactivation.
    expect(screen.queryByRole('button', { name: /Désactiver Kouamé Yao/ })).not.toBeInTheDocument();
  });

  it('pendant la lecture des droits : ni contenu ni appel', async () => {
    access.value = { ready: false, permissions: null };
    renderPage();
    expect(invite()).not.toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(listMembers).not.toHaveBeenCalled();
  });

  it('sans USERS_VIEW (BUG-016) : « Accès non autorisé », aucun appel qui échouerait en 403', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_CREATE']) };
    renderPage();
    expect(await screen.findByText('Accès non autorisé', undefined, T)).toBeInTheDocument();
    expect(invite()).not.toBeInTheDocument();
    expect(listMembers).not.toHaveBeenCalled();
    expect(listTenantRoles).not.toHaveBeenCalled();
  });
});

describe('CollaboratorsList : lecture des droits en échec', () => {
  it('affiche l\u2019état d\u2019erreur, pas « Accès non autorisé », aucun appel, et Réessayer relance la lecture', async () => {
    const retry = vi.fn();
    access.value = { ready: true, permissions: new Set(), failed: true, retry };
    renderPage();
    expect(await screen.findByTestId('access-read-error')).toBeInTheDocument();
    expect(screen.getByText('Impossible de vérifier vos droits')).toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(listMembers).not.toHaveBeenCalled();
    expect(listTenantRoles).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
