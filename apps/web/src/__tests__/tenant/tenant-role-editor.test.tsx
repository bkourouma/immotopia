import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import AuthContext from '../../context/AuthContext';
import type { AuthContextType } from '../../types/auth-types';
import { TenantRoleEditor } from '../../pages/tenant/TenantRoleEditor';
import { queryKey } from '../../lib/query-keys';

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../utils/api-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() }
}));

import apiClient from '../../utils/api-client';

const get = apiClient.get as unknown as ReturnType<typeof vi.fn>;
const post = apiClient.post as unknown as ReturnType<typeof vi.fn>;
const patch = apiClient.patch as unknown as ReturnType<typeof vi.fn>;
const del = apiClient.delete as unknown as ReturnType<typeof vi.fn>;

const T = { timeout: 8000 };
const CATALOG = [
  { key: 'CRM_CONTACTS_VIEW', description: 'Voir les contacts' },
  { key: 'CRM_CONTACTS_EDIT', description: 'Modifier les contacts' },
  { key: 'PROPERTIES_VIEW', description: 'Voir les biens' }
];
const ADMIN = {
  id: 'std-admin',
  key: 'TENANT_ADMIN',
  name: 'Admin',
  description: null,
  isCustom: false,
  permissionCount: 4,
  memberCount: 1,
  createdAt: '2026-01-01',
  updatedAt: '2026-01-01',
  permissionKeys: ['CRM_CONTACTS_VIEW', 'PROPERTIES_VIEW', 'PLATFORM_USERS_MANAGE', 'TENANT_ROLES_MANAGE']
};
const CUSTOM = {
  ...ADMIN,
  id: 'cus-1',
  key: 'TENANT_CUSTOM_ABC',
  name: 'Négociateur',
  description: 'Vend des biens',
  isCustom: true,
  permissionKeys: ['CRM_CONTACTS_VIEW']
};
const DETAILS: Record<string, unknown> = { 'std-admin': ADMIN, 'cus-1': CUSTOM };

function Url() {
  const { pathname, search } = useLocation();
  return <div data-testid="url">{pathname + search}</div>;
}

function renderEditor(initial: string, allowed = true) {
  const auth = {
    hasPermission: (_t: string, p: string) => allowed && p === 'TENANT_ROLES_MANAGE'
  } as unknown as AuthContextType;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <AuthContext.Provider value={auth}>
      <QueryClientProvider client={client}>
        <AntApp>
          <MemoryRouter initialEntries={[initial]}>
            <Url />
            <Routes>
              <Route path="/tenant/:tenantId/roles" element={<div>LISTE</div>} />
              <Route path="/tenant/:tenantId/roles/new" element={<TenantRoleEditor />} />
              <Route path="/tenant/:tenantId/roles/:roleId" element={<TenantRoleEditor />} />
            </Routes>
          </MemoryRouter>
        </AntApp>
      </QueryClientProvider>
    </AuthContext.Provider>
  );
}

const OPEN_CAPS = { customRolesAvailable: true, includedInPacks: ['Agence'], customRoleCount: 1, maxCustomRoles: 50 };
const LOCKED_CAPS = { ...OPEN_CAPS, customRolesAvailable: false, includedInPacks: ['Agence', 'Syndic'] };
let caps: unknown = OPEN_CAPS;

beforeEach(() => {
  [get, post, patch, del].forEach(fn => fn.mockReset());
  caps = OPEN_CAPS;
  get.mockImplementation(async (url: string) => {
    if (url === '/tenants/t1/roles/capabilities') {
      if (caps === 'fail') throw { response: { status: 500, data: { message: 'KO' } } };
      return { data: { data: caps } };
    }
    if (url === '/tenants/t1/roles/permissions') return { data: { data: CATALOG } };
    if (url === '/tenants/t1/roles') return { data: { data: [ADMIN, CUSTOM] } };
    const id = url.split('/').pop() as string;
    if (DETAILS[id]) return { data: { data: DETAILS[id] } };
    throw { response: { status: 404, data: { message: 'Profil introuvable.' } } };
  });
});

const enregistrer = () => screen.getByRole('button', { name: /Enregistrer/ });
const nomChamp = () => screen.findByLabelText(/Nom du profil/, undefined, T);
const toutCocher = (groupe: RegExp) =>
  screen.getByRole('checkbox', { name: new RegExp(`Tout cocher.*${groupe.source}`) });

describe('TenantRoleEditor', () => {
  it('crée un profil : nom, groupe entier coché, POST sans doublon', async () => {
    const user = userEvent.setup();
    post.mockResolvedValue({ data: { data: { ...CUSTOM, id: 'new' } } });
    renderEditor('/tenant/t1/roles/new');
    await user.type(await nomChamp(), '  Négociateur  ');
    await user.click(toutCocher(/CRM/));
    await user.click(toutCocher(/CRM/)); // décoche
    await user.click(toutCocher(/CRM/)); // recoche
    expect(screen.getByText('2 droits sélectionnés sur 3')).toBeInTheDocument();
    await user.click(enregistrer());
    await vi.waitFor(() => expect(post).toHaveBeenCalled(), T);
    expect(post).toHaveBeenCalledWith('/tenants/t1/roles', {
      name: 'Négociateur',
      description: null,
      permissionKeys: ['CRM_CONTACTS_VIEW', 'CRM_CONTACTS_EDIT']
    });
    expect(await screen.findByText('LISTE', undefined, T)).toBeInTheDocument();
  });

  it('bloque l’enregistrement sans nom ou sans droit', async () => {
    const user = userEvent.setup();
    renderEditor('/tenant/t1/roles/new');
    const nom = await nomChamp();
    expect(enregistrer()).toBeDisabled();
    await user.type(nom, 'Comptable junior');
    expect(enregistrer()).toBeDisabled(); // aucun droit
    await user.click(toutCocher(/Biens/));
    expect(enregistrer()).toBeEnabled();
    await user.clear(nom);
    expect(enregistrer()).toBeDisabled(); // plus de nom
    expect(post).not.toHaveBeenCalled();
  });

  it('crée à partir d’un profil standard : précoche l’intersection avec le catalogue', async () => {
    const user = userEvent.setup();
    renderEditor('/tenant/t1/roles/new');
    await nomChamp();
    await user.click(screen.getByLabelText(/Partir d’un profil standard/));
    await user.click(await screen.findByTitle(/Admin/, undefined, T));
    expect(await screen.findByText('2 droits sélectionnés sur 3', undefined, T)).toBeInTheDocument();
    expect(screen.getByText(/2 droit\(s\) du modèle ne sont pas attribuables/)).toBeInTheDocument();
  });

  it('duplique via ?from : nom « Copie de … », description et droits', async () => {
    renderEditor('/tenant/t1/roles/new?from=cus-1');
    expect(await screen.findByDisplayValue('Copie de Négociateur', undefined, T)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Vend des biens')).toBeInTheDocument();
    expect(screen.getByText('1 droit sélectionné sur 3')).toBeInTheDocument();
    expect(enregistrer()).toBeEnabled();
  });

  it('modifie un profil personnalisé : PATCH puis retour à la liste', async () => {
    const user = userEvent.setup();
    patch.mockResolvedValue({ data: { data: CUSTOM } });
    renderEditor('/tenant/t1/roles/cus-1');
    const nom = await screen.findByDisplayValue('Négociateur', undefined, T);
    await user.clear(nom);
    await user.type(nom, 'Négociateur senior');
    await user.click(toutCocher(/Biens/));
    await user.click(enregistrer());
    await vi.waitFor(() => expect(patch).toHaveBeenCalled(), T);
    expect(patch).toHaveBeenCalledWith('/tenants/t1/roles/cus-1', {
      name: 'Négociateur senior',
      description: 'Vend des biens',
      permissionKeys: ['CRM_CONTACTS_VIEW', 'PROPERTIES_VIEW']
    });
    expect(await screen.findByText('LISTE', undefined, T)).toBeInTheDocument();
  });

  it('filtre par recherche et tient le compteur', async () => {
    const user = userEvent.setup();
    renderEditor('/tenant/t1/roles/new');
    await nomChamp();
    expect(screen.getByText('0 droit sélectionné sur 3')).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: 'Rechercher un droit' }), 'PROPERTIES_VIEW');
    expect(await screen.findByText('Voir les biens', undefined, T)).toBeInTheDocument();
    expect(screen.queryByText('Voir les contacts')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Voir les biens/ }));
    expect(screen.getByText('1 droit sélectionné sur 3')).toBeInTheDocument();
  });

  it('affiche le message du serveur quand la suppression est refusée (409)', async () => {
    const user = userEvent.setup();
    del.mockRejectedValue({ response: { status: 409, data: { message: 'Profil porté par 2 collaborateurs.' } } });
    renderEditor('/tenant/t1/roles/cus-1');
    await user.click(await screen.findByRole('button', { name: /Supprimer ce profil/ }, T));
    const dialog = await screen.findByRole('tooltip', undefined, T);
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }));
    expect(await screen.findByText('Profil porté par 2 collaborateurs.', undefined, T)).toBeInTheDocument();
    expect(screen.getByTestId('url').textContent).toBe('/tenant/t1/roles/cus-1');
  });

  it('affiche un profil standard en lecture seule, droits hors catalogue compris', async () => {
    renderEditor('/tenant/t1/roles/std-admin');
    expect(await screen.findByText(/Les profils standards ne sont pas modifiables/, undefined, T)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Enregistrer/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Supprimer/ })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Nom du profil/)).toBeDisabled();
    expect(toutCocher(/CRM/)).toBeDisabled();
    expect(screen.getByText('4 droits sélectionnés sur 5')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Créer un profil à partir de celui-ci/ }));
    expect(screen.getByTestId('url').textContent).toBe('/tenant/t1/roles/new?from=std-admin');
  });

  describe('profils personnalisés réservés à certains packs', () => {
    const noForm = () => {
      expect(screen.queryByLabelText(/Nom du profil/)).toBeNull();
      expect(screen.queryByRole('button', { name: /Enregistrer/ })).toBeNull();
      expect(post).not.toHaveBeenCalled();
      expect(patch).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalledWith('/tenants/t1/roles/permissions');
    };

    it('verrouillé sur /new : encart, lien et retour, pas de formulaire', async () => {
      caps = LOCKED_CAPS;
      renderEditor('/tenant/t1/roles/new');
      expect(await screen.findByText(/est comprise dans les packs Agence et Syndic/, undefined, T)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Voir mon abonnement' })).toHaveAttribute(
        'href',
        '/tenant/t1/settings/abonnement'
      );
      noForm();
      await userEvent.click(screen.getAllByRole('button', { name: 'Retour aux profils' })[1]);
      expect(await screen.findByText('LISTE')).toBeInTheDocument();
    });

    it('verrouillé sur un profil personnalisé : encart, pas de formulaire', async () => {
      caps = LOCKED_CAPS;
      renderEditor('/tenant/t1/roles/cus-1');
      expect(await screen.findByText(/est comprise dans les packs/, undefined, T)).toBeInTheDocument();
      noForm();
    });

    it('verrouillé : un profil standard reste consultable en lecture seule', async () => {
      caps = LOCKED_CAPS;
      renderEditor('/tenant/t1/roles/std-admin');
      expect(
        await screen.findByText(/Les profils standards ne sont pas modifiables/, undefined, T)
      ).toBeInTheDocument();
      expect(screen.queryByText(/est comprise dans les packs/)).toBeNull();
    });

    it('plafond atteint en création : message à la place du formulaire', async () => {
      caps = { ...OPEN_CAPS, customRoleCount: 50 };
      renderEditor('/tenant/t1/roles/new');
      expect(await screen.findByText('Nombre maximal de profils atteint.', undefined, T)).toBeInTheDocument();
      noForm();
    });

    it("plafond atteint : l'édition d'un profil existant reste possible", async () => {
      caps = { ...OPEN_CAPS, customRoleCount: 50 };
      renderEditor('/tenant/t1/roles/cus-1');
      expect(await screen.findByDisplayValue('Négociateur', undefined, T)).toBeInTheDocument();
    });

    it('capacités en échec : formulaire affiché (comportement permissif)', async () => {
      caps = 'fail';
      renderEditor('/tenant/t1/roles/new');
      expect(await nomChamp()).toBeInTheDocument();
      expect(screen.queryByText(/est comprise dans les packs/)).toBeNull();
    });
  });

  /** Le message est sous le champ « Nom » (aide du Form.Item), pas dans le bandeau du formulaire. */
  const expectSousLeChamp = (message: HTMLElement) => {
    expect(message.closest('.ant-form-item-explain-error')).not.toBeNull();
    expect(message.closest('.ant-alert')).toBeNull();
  };

  const creerEtEnregistrer = async (nom = 'Agent') => {
    const user = userEvent.setup();
    renderEditor('/tenant/t1/roles/new');
    await user.type(await nomChamp(), nom);
    await user.click(toutCocher(/Biens/));
    await user.click(enregistrer());
  };

  it('affiche le conflit de nom sur le champ', async () => {
    post.mockRejectedValue({ response: { status: 409, data: { message: 'Un profil porte déjà ce nom.' } } });
    await creerEtEnregistrer();
    expectSousLeChamp(await screen.findByText('Un profil porte déjà ce nom.', undefined, T));
    expect(screen.getByTestId('url').textContent).toBe('/tenant/t1/roles/new');
  });

  it('affiche sous le champ un conflit dont le message est dans une autre langue (critère : le statut 409)', async () => {
    post.mockRejectedValue({ response: { status: 409, data: { message: 'A profile already has this name.' } } });
    await creerEtEnregistrer();
    expectSousLeChamp(await screen.findByText('A profile already has this name.', undefined, T));
  });

  it('affiche le plafond de profils en bandeau (409 de création, capacités relues au plafond)', async () => {
    const user = userEvent.setup();
    post.mockRejectedValue({ response: { status: 409, data: { message: 'Nombre maximal de profils atteint.' } } });
    renderEditor('/tenant/t1/roles/new');
    await user.type(await nomChamp(), 'Agent');
    await user.click(toutCocher(/Biens/));
    // Le plafond est atteint entre le chargement du formulaire et l'enregistrement.
    caps = { ...OPEN_CAPS, customRoleCount: 50 };
    await user.click(enregistrer());
    const message = await screen.findByText('Nombre maximal de profils atteint.', undefined, T);
    expect(message.closest('.ant-alert')).not.toBeNull();
    expect(message.closest('.ant-form-item-explain-error')).toBeNull();
    expect(screen.getByTestId('url').textContent).toBe('/tenant/t1/roles/new');
  });

  it('409 de création et relecture des capacités en échec : bandeau', async () => {
    const user = userEvent.setup();
    post.mockRejectedValue({ response: { status: 409, data: { message: 'A profile already has this name.' } } });
    renderEditor('/tenant/t1/roles/new');
    await user.type(await nomChamp(), 'Agent');
    await user.click(toutCocher(/Biens/));
    caps = 'fail';
    await user.click(enregistrer());
    const message = await screen.findByText('A profile already has this name.', undefined, T);
    expect(message.closest('.ant-alert')).not.toBeNull();
    expect(message.closest('.ant-form-item-explain-error')).toBeNull();
  });

  it('affiche sous le champ le conflit de nom d’une modification (409)', async () => {
    const user = userEvent.setup();
    patch.mockRejectedValue({ response: { status: 409, data: { message: 'A profile already has this name.' } } });
    renderEditor('/tenant/t1/roles/cus-1');
    const nom = await screen.findByDisplayValue('Négociateur', undefined, T);
    await user.clear(nom);
    await user.type(nom, 'Agent');
    await user.click(toutCocher(/Biens/));
    await user.click(enregistrer());
    expectSousLeChamp(await screen.findByText('A profile already has this name.', undefined, T));
  });

  describe('refus de validation (400)', () => {
    const GENERIC = 'Les données fournies sont invalides.';
    const refus = (data: Record<string, unknown>) =>
      post.mockRejectedValue({ response: { status: 400, data: { message: GENERIC, ...data } } });
    const enBandeau = (message: HTMLElement) => {
      expect(message.closest('.ant-alert')).not.toBeNull();
      expect(message.closest('.ant-form-item-explain-error')).toBeNull();
    };

    it('affiche le motif du nom sous le champ, sans le message générique', async () => {
      const motif = 'Le nom du profil ne doit contenir aucun caractère invisible.';
      refus({ errors: [{ field: 'name', message: motif }] });
      await creerEtEnregistrer();
      expectSousLeChamp(await screen.findByText(motif, undefined, T));
      expect(screen.queryByText(GENERIC)).toBeNull();
    });

    it('affiche en bandeau un motif qui ne concerne pas le nom, rien sous le champ', async () => {
      refus({ errors: [{ field: 'permissionKeys.0', message: 'Droit non attribuable.' }] });
      await creerEtEnregistrer();
      enBandeau(await screen.findByText('Droit non attribuable.', undefined, T));
      expect(screen.queryByText(GENERIC)).toBeNull();
      expect(document.querySelector('.ant-form-item-explain-error')).toBeNull();
    });

    it('place chaque motif à son endroit quand le nom et les droits sont refusés', async () => {
      refus({
        errors: [
          { field: 'name', message: 'Nom refusé.' },
          { field: 'permissionKeys.0', message: 'Droit refusé.' }
        ]
      });
      await creerEtEnregistrer();
      expectSousLeChamp(await screen.findByText('Nom refusé.', undefined, T));
      enBandeau(await screen.findByText('Droit refusé.', undefined, T));
      expect(screen.queryByText(GENERIC)).toBeNull();
    });

    it('sans détail, affiche le message du serveur en bandeau', async () => {
      refus({});
      await creerEtEnregistrer();
      enBandeau(await screen.findByText(GENERIC, undefined, T));
    });
  });

  it('refuse l’accès sans TENANT_ROLES_MANAGE et n’appelle pas l’API', async () => {
    renderEditor('/tenant/t1/roles/new', false);
    expect(await screen.findByText('Accès non autorisé', undefined, T)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });

  it('signale un profil introuvable avec un retour à la liste', async () => {
    renderEditor('/tenant/t1/roles/inconnu');
    expect(await screen.findByText('Profil introuvable', undefined, T)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Retour aux profils' })).toHaveLength(2);
  });

  it('profil personnalisé portant un droit sorti du catalogue : affiché à part, décoché, jamais envoyé', async () => {
    const user = userEvent.setup();
    DETAILS['cus-old'] = { ...CUSTOM, id: 'cus-old', permissionKeys: ['CRM_CONTACTS_VIEW', 'OLD_RETIRED_KEY'] };
    patch.mockResolvedValue({ data: { data: CUSTOM } });
    renderEditor('/tenant/t1/roles/cus-old');
    await screen.findByDisplayValue('Négociateur', undefined, T);
    expect(screen.getByText("Ce droit n'est plus attribuable.")).toBeInTheDocument();
    const retired = screen
      .getAllByText('OLD_RETIRED_KEY')[0]
      .closest('label')
      ?.querySelector('input') as HTMLInputElement;
    expect(retired.checked).toBe(false);
    expect(retired.disabled).toBe(true);
    expect(screen.getByText('1 droit sélectionné sur 3')).toBeInTheDocument();
    await user.click(enregistrer());
    await vi.waitFor(() => expect(patch).toHaveBeenCalled(), T);
    expect(patch).toHaveBeenCalledWith('/tenants/t1/roles/cus-old', {
      name: 'Négociateur',
      description: 'Vend des biens',
      permissionKeys: ['CRM_CONTACTS_VIEW']
    });
    delete DETAILS['cus-old'];
  });

  describe('navigation interne entre profils (même élément de route, sans rechargement)', () => {
    function Nav() {
      const navigate = useNavigate();
      return (
        <>
          <button onClick={() => navigate('/tenant/t1/roles/cus-1')}>aller-cus-1</button>
          <button onClick={() => navigate('/tenant/t1/roles/new?from=cus-1')}>dupliquer-cus-1</button>
          <button onClick={() => navigate('/tenant/t1/roles/cus-2')}>aller-cus-2</button>
          <button onClick={() => navigate('/tenant/t1/roles/std-admin')}>aller-admin</button>
        </>
      );
    }
    /** Client durable : le détail du modèle et le catalogue restent en cache d'une page à l'autre. */
    function renderInternal(initial: string) {
      const auth = { hasPermission: () => true } as unknown as AuthContextType;
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      // Arrivée depuis la liste des profils : elle est déjà en cache, l'éditeur ne repasse pas par son squelette.
      client.setQueryData(queryKey('tenant-roles', 't1'), [ADMIN, CUSTOM]);
      return render(
        <AuthContext.Provider value={auth}>
          <QueryClientProvider client={client}>
            <AntApp>
              <MemoryRouter initialEntries={[initial]}>
                <Url />
                <Nav />
                <Routes>
                  <Route path="/tenant/:tenantId/roles" element={<div>LISTE</div>} />
                  <Route path="/tenant/:tenantId/roles/new" element={<TenantRoleEditor />} />
                  <Route path="/tenant/:tenantId/roles/:roleId" element={<TenantRoleEditor />} />
                </Routes>
              </MemoryRouter>
            </AntApp>
          </QueryClientProvider>
        </AuthContext.Provider>
      );
    }

    it('« Créer un profil à partir de celui-ci » : droits plafonnés, message, nom « Copie de », corps sans clé hors catalogue', async () => {
      const user = userEvent.setup();
      post.mockResolvedValue({ data: { data: { ...CUSTOM, id: 'new' } } });
      renderInternal('/tenant/t1/roles/std-admin');
      expect(await screen.findByText('4 droits sélectionnés sur 5', undefined, T)).toBeInTheDocument(); // vue : catalogue + 2 extras
      await user.click(screen.getByRole('button', { name: /Créer un profil à partir de celui-ci/ }));
      expect(await screen.findByDisplayValue(/^Copie de /, undefined, T)).toBeInTheDocument();
      expect(screen.getByText('2 droits sélectionnés sur 3')).toBeInTheDocument();
      expect(screen.getByText(/2 droit\(s\) du modèle ne sont pas attribuables/)).toBeInTheDocument();
      await user.click(enregistrer());
      await vi.waitFor(() => expect(post).toHaveBeenCalled(), T);
      expect(post).toHaveBeenCalledWith('/tenants/t1/roles', {
        name: expect.stringMatching(/^Copie de /),
        description: expect.any(String),
        permissionKeys: ['CRM_CONTACTS_VIEW', 'PROPERTIES_VIEW']
      });
    });

    it('« Dupliquer » depuis la fiche d’un profil personnalisé : copie, droits du modèle, POST sans identifiant de profil', async () => {
      const user = userEvent.setup();
      post.mockResolvedValue({ data: { data: { ...CUSTOM, id: 'new' } } });
      renderInternal('/tenant/t1/roles/cus-1');
      expect(await screen.findByDisplayValue('Négociateur', undefined, T)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'dupliquer-cus-1' }));
      expect(await screen.findByDisplayValue('Copie de Négociateur', undefined, T)).toBeInTheDocument();
      expect(screen.getByDisplayValue('Vend des biens')).toBeInTheDocument();
      expect(screen.getByText('1 droit sélectionné sur 3')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Supprimer ce profil/ })).toBeNull(); // création, pas modification
      await user.click(enregistrer());
      await vi.waitFor(() => expect(post).toHaveBeenCalled(), T);
      expect(patch).not.toHaveBeenCalled();
      expect(post).toHaveBeenCalledWith('/tenants/t1/roles', {
        name: 'Copie de Négociateur',
        description: 'Vend des biens',
        permissionKeys: ['CRM_CONTACTS_VIEW']
      });
    });

    it('un profil personnalisé ouvert juste après un autre repart de ses propres valeurs', async () => {
      const user = userEvent.setup();
      DETAILS['cus-2'] = {
        ...CUSTOM,
        id: 'cus-2',
        name: 'Visiteur',
        description: null,
        permissionKeys: ['PROPERTIES_VIEW']
      };
      renderInternal('/tenant/t1/roles/cus-1');
      expect(await screen.findByDisplayValue('Négociateur', undefined, T)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'aller-cus-2' }));
      expect(await screen.findByDisplayValue('Visiteur', undefined, T)).toBeInTheDocument();
      expect(screen.queryByDisplayValue('Négociateur')).toBeNull();
      expect(screen.getByText('1 droit sélectionné sur 3')).toBeInTheDocument();
      delete DETAILS['cus-2'];
    });
  });

  describe('choix d’un profil standard : lecture différée du détail', () => {
    /** Le détail du standard attend `settle` ; le reste du réseau répond tout de suite. */
    function differer() {
      const base = get.getMockImplementation() as (url: string) => Promise<unknown>;
      let settle: (ok: boolean) => void = () => undefined;
      const gate = new Promise<void>((resolve, reject) => {
        settle = ok =>
          ok ? resolve() : reject({ response: { status: 500, data: { message: 'Lecture impossible.' } } });
      });
      get.mockImplementation(async (url: string) => {
        if (url === '/tenants/t1/roles/std-admin') await gate;
        return base(url);
      });
      return (ok: boolean) => settle(ok);
    }
    const choisirAdmin = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await screen.findByLabelText(/Partir d’un profil standard/, undefined, T));
      await user.click(await screen.findByTitle(/Admin/, undefined, T));
    };

    it('pendant la lecture : indicateur, cases et enregistrement bloqués, ancienne sélection non présentée comme celle du modèle', async () => {
      const user = userEvent.setup();
      const resoudre = differer();
      renderEditor('/tenant/t1/roles/new');
      await user.type(await nomChamp(), 'Agent');
      await user.click(toutCocher(/Biens/));
      expect(enregistrer()).toBeEnabled();
      await choisirAdmin(user);
      const select = screen.getByLabelText(/Partir d’un profil standard/).closest('.ant-select') as HTMLElement;
      await vi.waitFor(() => expect(select.className).toContain('ant-select-disabled'), T);
      expect(select.querySelector('.anticon-loading')).not.toBeNull();
      expect(enregistrer()).toBeDisabled();
      expect(toutCocher(/Biens/)).toBeDisabled();
      expect(screen.queryByText(/ne sont pas attribuables/)).toBeNull();
      resoudre(true);
      expect(await screen.findByText('2 droits sélectionnés sur 3', undefined, T)).toBeInTheDocument();
      expect(screen.getByText(/2 droit\(s\) du modèle ne sont pas attribuables/)).toBeInTheDocument();
      expect(enregistrer()).toBeEnabled();
      expect(toutCocher(/Biens/)).toBeEnabled();
    });

    it('échec de la lecture : message d’erreur, sélection précédente conservée, modèle non retenu', async () => {
      const user = userEvent.setup();
      const resoudre = differer();
      renderEditor('/tenant/t1/roles/new');
      await user.type(await nomChamp(), 'Agent');
      await user.click(toutCocher(/Biens/));
      await choisirAdmin(user);
      resoudre(false);
      expect(await screen.findByText('Lecture impossible.', undefined, T)).toBeInTheDocument();
      expect(screen.getByText('1 droit sélectionné sur 3')).toBeInTheDocument();
      expect(enregistrer()).toBeEnabled();
      expect(toutCocher(/Biens/)).toBeEnabled();
      expect(screen.queryByText(/ne sont pas attribuables/)).toBeNull();
      const select = screen.getByLabelText(/Partir d’un profil standard/).closest('.ant-select') as HTMLElement;
      expect(select.className).not.toContain('ant-select-disabled');
    });
  });

  describe('message d’erreur du nom', () => {
    const NOM_PRIS = { response: { status: 409, data: { message: 'Un profil porte déjà ce nom.' } } };
    // Forme réelle après l'intercepteur d'api-client : message réécrit, `errors` et statut intacts.
    const NOM_INVALIDE = {
      response: {
        status: 400,
        data: {
          message: 'Les données fournies sont invalides. (name : Le nom du profil ne doit contenir ni virgule.)',
          errors: [{ field: 'name', message: 'Le nom du profil ne doit contenir ni virgule.' }]
        }
      }
    };
    /** Retiré de l'état dès la modification ; AntD ne retire le nœud qu'à la fin de son animation de sortie. */
    const gone = (texte: string) =>
      vi.waitFor(() => {
        const node = screen.queryByText(texte);
        expect(node === null || node.className.includes('-leave')).toBe(true);
      }, T);
    const refuserPuis = async (rejet: unknown, texte: string) => {
      const user = userEvent.setup();
      post.mockRejectedValue(rejet);
      renderEditor('/tenant/t1/roles/new');
      const nom = await nomChamp();
      await user.type(nom, 'Agent');
      await user.click(toutCocher(/Biens/));
      await user.click(enregistrer());
      await screen.findByText(texte, undefined, T);
      return { user, nom };
    };

    it('409 : le message disparaît dès la saisie', async () => {
      const { user, nom } = await refuserPuis(NOM_PRIS, 'Un profil porte déjà ce nom.');
      await user.type(nom, 'x');
      await gone('Un profil porte déjà ce nom.');
    });

    it('400 (forme réelle de l’intercepteur) : motif sous le champ sans préfixe, effacé par un collage', async () => {
      const { nom } = await refuserPuis(NOM_INVALIDE, 'Le nom du profil ne doit contenir ni virgule.');
      expect(screen.queryByText(/name :/)).toBeNull();
      fireEvent.change(nom, { target: { value: 'Agent sans virgule' } }); // collage / saisie programmatique
      await gone('Le nom du profil ne doit contenir ni virgule.');
    });
  });

  it('encode dans le chemin un identifiant `from` reçu de l’URL', async () => {
    renderEditor('/tenant/t1/roles/new?from=a%2Fb%3Fc');
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/tenants/t1/roles/a%2Fb%3Fc'), T);
  });
});
