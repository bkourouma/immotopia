import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { InvitationsList } from '../../pages/tenant/InvitationsList';

/** Invitations : inviter et renvoyer = USERS_CREATE, révoquer = USERS_EDIT (routes de l'API). */

const apiGet = vi.hoisted(() => vi.fn());
const access = vi.hoisted(() => ({
  value: { ready: true, permissions: null } as {
    ready: boolean;
    permissions: Set<string> | null;
    failed?: boolean;
    retry?: () => void;
  }
}));

vi.mock('../../utils/api-client', () => ({ default: { get: (...args: unknown[]) => apiGet(...args) } }));
const resendApi = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ globalRole: 'USER' }));
vi.mock('../../services/invitation-service', () => ({
  resendInvitation: (...args: unknown[]) => resendApi(...args),
  revokeInvitation: vi.fn()
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ user: auth }) }));
vi.mock('../../hooks/useMenuAccess', () => ({ useMyMenuAccess: () => access.value }));

const future = new Date(Date.now() + 5 * 86400000).toISOString();

function renderPage() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/t1/invitations']}>
        <Routes>
          <Route path="/tenant/:tenantId/invitations" element={<InvitationsList />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

const T = { timeout: 8000 };
const invite = () => screen.queryByRole('button', { name: /Nouvelle invitation/ });
const resend = () => screen.queryByRole('button', { name: /Renvoyer l.invitation/ });
const revoke = () => screen.queryByRole('button', { name: /Révoquer l.invitation/ });

beforeEach(() => {
  auth.globalRole = 'USER';
  resendApi.mockReset();
  access.value = { ready: true, permissions: null, failed: false, retry: () => {} };
  apiGet.mockReset();
  apiGet.mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          id: 'i1',
          email: 'nouveau@exemple.test',
          status: 'PENDING',
          invitedAt: new Date().toISOString(),
          expiresAt: future,
          roleIds: []
        }
      ]
    }
  });
});

describe('InvitationsList : actions selon les droits', () => {
  it('administrateur ou super-admin : tout est proposé', async () => {
    renderPage();
    await screen.findByText('nouveau@exemple.test', undefined, T);
    expect(invite()).toBeInTheDocument();
    expect(resend()).toBeInTheDocument();
    expect(revoke()).toBeInTheDocument();
  });

  it('USERS_CREATE seul : inviter et renvoyer, pas révoquer', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_VIEW', 'USERS_CREATE']) };
    renderPage();
    await screen.findByText('nouveau@exemple.test', undefined, T);
    expect(invite()).toBeInTheDocument();
    expect(resend()).toBeInTheDocument();
    expect(revoke()).not.toBeInTheDocument();
  });

  it('USERS_EDIT seul : révoquer, pas inviter ni renvoyer', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_VIEW', 'USERS_EDIT']) };
    renderPage();
    await screen.findByText('nouveau@exemple.test', undefined, T);
    expect(invite()).not.toBeInTheDocument();
    expect(resend()).not.toBeInTheDocument();
    expect(revoke()).toBeInTheDocument();
  });

  it('pendant la lecture des droits : ni contenu ni appel', async () => {
    access.value = { ready: false, permissions: null };
    renderPage();
    expect(invite()).not.toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('sans USERS_VIEW (BUG-016) : « Accès non autorisé », aucun appel qui échouerait en 403', async () => {
    access.value = { ready: true, permissions: new Set(['USERS_CREATE', 'USERS_EDIT']) };
    renderPage();
    expect(await screen.findByText('Accès non autorisé', undefined, T)).toBeInTheDocument();
    expect(invite()).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

describe('InvitationsList : lien d\u2019invitation', () => {
  const copy = () => screen.queryByRole('button', { name: /Copier le lien d.invitation/ });

  it('administrateur d\u2019agence : le lien n\u2019est pas proposé', async () => {
    renderPage();
    await screen.findByText('nouveau@exemple.test', undefined, T);
    expect(copy()).not.toBeInTheDocument();
  });

  it('super-admin : confirme, renvoie et affiche le lien rendu par l\u2019API', async () => {
    auth.globalRole = 'SUPER_ADMIN';
    resendApi.mockResolvedValue({ success: true, data: { acceptUrl: 'https://exemple.test/accept?x=1' } });
    renderPage();
    await screen.findByText('nouveau@exemple.test', undefined, T);
    fireEvent.click(copy()!);
    expect(resendApi).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Générer le lien' }, T));
    expect(await screen.findByDisplayValue('https://exemple.test/accept?x=1', undefined, T)).toBeInTheDocument();
    expect(resendApi).toHaveBeenCalledWith('t1', 'i1');
  });
});

describe('InvitationsList : lecture des droits en échec', () => {
  it('affiche l\u2019état d\u2019erreur, pas « Accès non autorisé », aucun appel, et Réessayer relance la lecture', async () => {
    const retry = vi.fn();
    access.value = { ready: true, permissions: new Set(), failed: true, retry };
    renderPage();
    expect(await screen.findByTestId('access-read-error')).toBeInTheDocument();
    expect(screen.getByText('Impossible de vérifier vos droits')).toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
