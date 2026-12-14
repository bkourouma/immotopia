import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CollaboratorDetail } from '../../pages/tenant/CollaboratorDetail';
import { detailKey, queryKey } from '../../lib/query-keys';
import { i18next } from '../../i18n';

/**
 * Fiche d'un collaborateur : sélection des rôles protégée contre un rechargement (BUG-011),
 * actions réservées à USERS_EDIT (BUG-005), statut traduit comme dans la liste (BUG-008).
 */

const getMember = vi.hoisted(() => vi.fn());
const updateMember = vi.hoisted(() => vi.fn());
const listTenantRoles = vi.hoisted(() => vi.fn());
const access = vi.hoisted(() => ({
  value: { ready: true, permissions: null } as {
    ready: boolean;
    permissions: Set<string> | null;
    failed?: boolean;
    retry?: () => void;
  }
}));

vi.mock('../../services/membership-service', () => ({
  getMember: (...args: unknown[]) => getMember(...args),
  updateMember: (...args: unknown[]) => updateMember(...args),
  resetMemberPassword: vi.fn(),
  revokeMemberSessions: vi.fn()
}));
vi.mock('../../services/tenant-role-service', () => ({
  listTenantRoles: (...args: unknown[]) => listTenantRoles(...args)
}));
vi.mock('../../hooks/useMenuAccess', () => ({ useMyMenuAccess: () => access.value }));

const ROLES = [
  { id: 'r1', key: 'AGENT', name: 'Agent', description: null, isCustom: false },
  { id: 'r2', key: 'ACCOUNTANT', name: 'Comptable', description: null, isCustom: false }
];

function member(roleIds: string[], status = 'ACTIVE') {
  return {
    success: true,
    data: {
      id: 'm1',
      userId: 'u1',
      status,
      roles: ROLES.filter(role => roleIds.includes(role.id)),
      user: { id: 'u1', email: 'kouame@exemple.test', fullName: 'Kouamé Yao', lastLoginAt: null }
    }
  };
}

let client: QueryClient;

function renderPage() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AntApp>
        <MemoryRouter initialEntries={['/tenant/t1/collaborators/u1']}>
          <Routes>
            <Route path="/tenant/:tenantId/collaborators/:userId" element={<CollaboratorDetail />} />
          </Routes>
        </MemoryRouter>
      </AntApp>
    </QueryClientProvider>
  );
}

const T = { timeout: 8000 };
const checkbox = (name: string) => screen.getByRole('checkbox', { name });

beforeEach(() => {
  access.value = { ready: true, permissions: null, failed: false, retry: () => {} };
  getMember.mockReset();
  updateMember.mockReset();
  listTenantRoles.mockReset();
  getMember.mockResolvedValue(member(['r1']));
  listTenantRoles.mockResolvedValue(ROLES);
  updateMember.mockResolvedValue({ success: true });
});

describe('CollaboratorDetail : sélection des rôles (BUG-011)', () => {
  it('garde les cases cochées quand les données du collaborateur sont rechargées, et envoie la sélection courante', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    await waitFor(() => expect(checkbox('Agent')).toBeChecked(), T);

    await user.click(checkbox('Comptable'));
    expect(checkbox('Comptable')).toBeChecked();

    // Retour de focus ou invalidation : le serveur répond toujours l'ancien état.
    await client.invalidateQueries({ queryKey: detailKey('members', 't1', 'u1') });
    await waitFor(() => expect(getMember).toHaveBeenCalledTimes(2), T);
    expect(checkbox('Comptable')).toBeChecked();
    expect(checkbox('Agent')).toBeChecked();

    // Après l'enregistrement, le serveur renvoie le nouvel état.
    getMember.mockResolvedValue(member(['r1', 'r2']));
    await user.click(screen.getByRole('button', { name: /Enregistrer les rôles/ }));
    await waitFor(() => expect(updateMember).toHaveBeenCalledWith('t1', 'u1', { roleIds: ['r1', 'r2'] }), T);
    await waitFor(() => expect(getMember.mock.calls.length).toBeGreaterThanOrEqual(3), T);
    expect(checkbox('Comptable')).toBeChecked();
  });
});

describe('CollaboratorDetail : liste des collaborateurs', () => {
  it('invalide la liste des membres après l’enregistrement des rôles', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    const listKey = queryKey('members', 't1', { page: 1 });
    client.setQueryData(listKey, { success: true });
    await user.click(checkbox('Comptable'));
    await user.click(screen.getByRole('button', { name: /Enregistrer les rôles/ }));
    await waitFor(() => expect(client.getQueryState(listKey)?.isInvalidated).toBe(true), T);
  });
});

describe('CollaboratorDetail : droits (BUG-005)', () => {
  it('administrateur (aucune restriction) : rôles modifiables et actions proposées', async () => {
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    expect(screen.getByRole('button', { name: /Enregistrer les rôles/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Réinitialiser le mot de passe/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Révoquer les sessions/ })).toBeInTheDocument();
  });

  it('sans USERS_EDIT : ni enregistrement des rôles ni actions sur le compte, cases en lecture seule', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_VIEW']) };
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    expect(screen.queryByRole('button', { name: /Enregistrer les rôles/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Réinitialiser le mot de passe/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Révoquer les sessions/ })).not.toBeInTheDocument();
    expect(checkbox('Comptable')).toBeDisabled();
  });

  it('avec USERS_EDIT : tout est proposé', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_VIEW', 'USERS_EDIT']) };
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    expect(screen.getByRole('button', { name: /Enregistrer les rôles/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Révoquer les sessions/ })).toBeInTheDocument();
  });

  it('pendant la lecture des droits : ni contenu ni appel', async () => {
    access.value = { ready: false, permissions: null };
    renderPage();
    expect(screen.queryByRole('button', { name: /Enregistrer les rôles/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(getMember).not.toHaveBeenCalled();
  });

  it('sans USERS_VIEW (BUG-016) : « Accès non autorisé », aucun appel qui échouerait en 403', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_EDIT']) };
    renderPage();
    expect(await screen.findByText('Accès non autorisé', undefined, T)).toBeInTheDocument();
    expect(getMember).not.toHaveBeenCalled();
    expect(listTenantRoles).not.toHaveBeenCalled();
  });
});

describe('CollaboratorDetail : sélection vide (BUG-014)', () => {
  it('aucun message au premier rendu, pendant le chargement ni avec un collaborateur chargé avec des rôles', async () => {
    const MSG = 'Veuillez sélectionner au moins un rôle';
    let release: (value: unknown) => void = () => undefined;
    getMember.mockReturnValue(new Promise(resolve => (release = resolve)));
    renderPage();
    expect(screen.queryByText(MSG)).not.toBeInTheDocument();
    release(member(['r1']));
    await screen.findByText('Comptable', undefined, T);
    await waitFor(() => expect(checkbox('Agent')).toBeChecked(), T);
    expect(screen.queryByText(MSG)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enregistrer les rôles/ })).toBeEnabled();
  });

  it('aucun rôle coché : message, bouton inactif, aucun envoi ; recocher réactive le bouton', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    await waitFor(() => expect(checkbox('Agent')).toBeChecked(), T);
    await user.click(checkbox('Agent'));
    expect(await screen.findByText('Veuillez sélectionner au moins un rôle')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: /Enregistrer les rôles/ });
    expect(save).toBeDisabled();
    await user.click(save);
    expect(updateMember).not.toHaveBeenCalled();
    await user.click(checkbox('Comptable'));
    expect(screen.queryByText('Veuillez sélectionner au moins un rôle')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enregistrer les rôles/ })).toBeEnabled();
  });
});

describe('CollaboratorDetail : statut traduit (BUG-008)', () => {
  it.each([
    ['ACTIVE', 'Actif'],
    ['PENDING_INVITE', 'Invitation en attente'],
    ['DISABLED', 'Désactivé']
  ])('affiche %s comme « %s » en français', async (status, label) => {
    getMember.mockResolvedValue(member(['r1'], status));
    renderPage();
    expect(await screen.findByText(label, undefined, T)).toBeInTheDocument();
    expect(screen.queryByText(status)).not.toBeInTheDocument();
  });

  // Catalogue de test : les vrais catalogues sont chargés à part ; ce qui compte ici, c'est que le statut
  // passe par `t()` avec les mêmes clés que la liste (« Actif », « Invitation en attente », « Désactivé »).
  it.each([
    ['en', 'ACTIVE', 'Active'],
    ['en', 'PENDING_INVITE', 'Invitation pending'],
    ['en', 'DISABLED', 'Disabled'],
    ['ar', 'ACTIVE', 'نشط'],
    ['ar', 'DISABLED', 'معطّل']
  ])('en %s : %s s’affiche « %s », comme dans la liste', async (lang, status, label) => {
    i18next.addResourceBundle(
      lang,
      'app',
      lang === 'en'
        ? { Actif: 'Active', 'Invitation en attente': 'Invitation pending', Désactivé: 'Disabled' }
        : { Actif: 'نشط', Désactivé: 'معطّل' },
      true,
      true
    );
    await i18next.changeLanguage(lang);
    try {
      getMember.mockResolvedValue(member(['r1'], status));
      renderPage();
      expect(await screen.findByText(label, undefined, T)).toBeInTheDocument();
      expect(screen.queryByText('Actif')).not.toBeInTheDocument();
    } finally {
      await i18next.changeLanguage('fr');
    }
  });
});

describe('CollaboratorDetail : lecture des droits en échec', () => {
  it('affiche l\u2019état d\u2019erreur, pas « Accès non autorisé », aucun appel, et Réessayer relance la lecture', async () => {
    const retry = vi.fn();
    access.value = { ready: true, permissions: new Set(), failed: true, retry };
    renderPage();
    expect(await screen.findByTestId('access-read-error')).toBeInTheDocument();
    expect(screen.getByText('Impossible de vérifier vos droits')).toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(getMember).not.toHaveBeenCalled();
    expect(listTenantRoles).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
