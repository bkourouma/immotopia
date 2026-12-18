import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { InviteCollaborator } from '../../pages/tenant/InviteCollaborator';
import { isInvitationEmailNotSent } from '../../services/invitation-service';

/** BUG-2026-10-19-007 : l'écran annonce un succès alors que l'e-mail n'est pas parti. */

const inviteCollaborator = vi.hoisted(() => vi.fn());
const apiGet = vi.hoisted(() => vi.fn());

vi.mock('../../services/invitation-service', async importOriginal => ({
  ...(await importOriginal<typeof import('../../services/invitation-service')>()),
  inviteCollaborator: (...args: unknown[]) => inviteCollaborator(...args)
}));
const access = vi.hoisted(() => ({
  value: { ready: true, allowed: true } as { ready: boolean; allowed: boolean; failed?: boolean; retry?: () => void }
}));
vi.mock('../../hooks/useMenuAccess', () => ({ useMenuEntryAccess: () => access.value }));
vi.mock('../../utils/api-client', () => ({ default: { get: (...args: unknown[]) => apiGet(...args) } }));

const WARNING = "Invitation créée, mais l'e-mail n'a pas pu être envoyé. Utilisez « Renvoyer » pour réessayer.";

function renderPage() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/t1/invite']}>
        <Routes>
          <Route path="/tenant/:tenantId/invite" element={<InviteCollaborator />} />
          <Route path="/tenant/:tenantId/invitations" element={<div>Liste des invitations</div>} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

async function submit() {
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'nouveau@exemple.test' } });
  fireEvent.click(await screen.findByText('Agent'));
  fireEvent.click(screen.getByRole('button', { name: /Envoyer l.invitation/ }));
}

describe('InviteCollaborator : e-mail non parti', () => {
  beforeEach(() => {
    access.value = { ready: true, allowed: true };
    inviteCollaborator.mockReset();
    apiGet.mockReset();
    apiGet.mockResolvedValue({
      data: {
        success: true,
        data: [{ id: 'r1', key: 'AGENT', name: 'Agent', description: null, isCustom: false }]
      }
    });
  });

  it('affiche l’avertissement du serveur, pas un succès', async () => {
    inviteCollaborator.mockResolvedValue({ success: true, message: WARNING, data: {} });
    renderPage();
    await submit();
    expect(await screen.findByText(WARNING)).toBeInTheDocument();
    expect(screen.queryByText('Invitation envoyée avec succès')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText('Liste des invitations')).toBeInTheDocument());
  });

  it('annonce le succès quand l’e-mail est parti', async () => {
    inviteCollaborator.mockResolvedValue({ success: true, message: 'Invitation envoyée avec succès.', data: {} });
    renderPage();
    await submit();
    expect(await screen.findByText('Invitation envoyée avec succès')).toBeInTheDocument();
  });
});

describe('InviteCollaborator : profils de l’agence', () => {
  it('lit les profils de l’agence et marque un profil personnalisé sans le traduire', async () => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({
      data: {
        success: true,
        data: [
          { id: 'r1', key: 'AGENT', name: 'Agent', description: null, isCustom: false },
          {
            id: 'r9',
            key: 'TENANT_CUSTOM_ABC',
            name: 'Chargé de clientèle',
            description: 'Suit les clients',
            isCustom: true
          }
        ]
      }
    });
    renderPage();
    expect(await screen.findByText('Chargé de clientèle')).toBeInTheDocument();
    expect(screen.getByText('Suit les clients')).toBeInTheDocument();
    expect(screen.getByText('Personnalisé')).toBeInTheDocument();
    expect(apiGet).toHaveBeenCalledWith('/tenants/t1/roles');
    expect(apiGet).not.toHaveBeenCalledWith(expect.stringContaining('scope=TENANT'));
  });
});

describe('InviteCollaborator : droit USERS_CREATE (BUG-2026-12-12-005)', () => {
  beforeEach(() => {
    apiGet.mockReset();
    apiGet.mockResolvedValue({ data: { success: true, data: [] } });
  });

  it('sans le droit : état « accès non autorisé », ni formulaire ni appel aux rôles', async () => {
    access.value = { ready: true, allowed: false };
    renderPage();
    expect(await screen.findByText('Accès non autorisé')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Envoyer l.invitation/ })).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });

  it('pendant la lecture des droits : pas d’éclair du formulaire, pas de refus prématuré', () => {
    access.value = { ready: false, allowed: false };
    renderPage();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
  });
});

describe('isInvitationEmailNotSent', () => {
  it('privilégie le champ emailSent, sinon reconnaît le message d’avertissement', () => {
    expect(isInvitationEmailNotSent({ emailSent: false, message: 'ok' }, WARNING)).toBe(true);
    expect(isInvitationEmailNotSent({ emailSent: true, message: WARNING }, WARNING)).toBe(false);
    expect(isInvitationEmailNotSent({ message: WARNING }, WARNING)).toBe(true);
    expect(isInvitationEmailNotSent({ message: 'Invitation envoyée avec succès.' }, WARNING)).toBe(false);
    expect(isInvitationEmailNotSent({}, WARNING)).toBe(false);
  });
});

describe('InviteCollaborator : lecture des droits en échec', () => {
  it('affiche l\u2019état d\u2019erreur, pas « Accès non autorisé », aucun appel, et Réessayer relance la lecture', async () => {
    apiGet.mockReset();
    const retry = vi.fn();
    access.value = { ready: true, allowed: false, failed: true, retry };
    renderPage();
    expect(await screen.findByTestId('access-read-error')).toBeInTheDocument();
    expect(screen.getByText('Impossible de vérifier vos droits')).toBeInTheDocument();
    expect(screen.queryByText('Accès non autorisé')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(apiGet).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(retry).toHaveBeenCalledTimes(1);
    access.value = { ready: true, allowed: true, failed: false, retry: () => {} };
  });
});
