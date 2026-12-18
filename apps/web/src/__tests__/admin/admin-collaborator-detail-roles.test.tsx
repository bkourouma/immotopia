import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { AdminCollaboratorDetail } from '../../pages/admin/AdminCollaboratorDetail';

/**
 * Fiche collaborateur du super-admin : sélection des rôles protégée contre un rechargement
 * (même garantie que la fiche agence, BUG-011) ; une sélection vide n'est pas envoyée.
 */

const getMember = vi.hoisted(() => vi.fn());
const updateMember = vi.hoisted(() => vi.fn());
const disableMember = vi.hoisted(() => vi.fn());
const listTenantRoles = vi.hoisted(() => vi.fn());

vi.mock('../../services/membership-service', () => ({
  getMember: (...a: unknown[]) => getMember(...a),
  updateMember: (...a: unknown[]) => updateMember(...a),
  disableMember: (...a: unknown[]) => disableMember(...a),
  enableMember: vi.fn(),
  resetMemberPassword: vi.fn(),
  revokeMemberSessions: vi.fn()
}));
vi.mock('../../services/tenant-role-service', () => ({
  listTenantRoles: (...a: unknown[]) => listTenantRoles(...a)
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ tenantMembership: { tenantId: 't1' } }) }));

const ROLES = [
  { id: 'r1', key: 'AGENT', name: 'Agent', description: null, isCustom: false },
  { id: 'r2', key: 'ACCOUNTANT', name: 'Comptable', description: null, isCustom: false }
];

function member(userId: string, roleIds: string[]) {
  return {
    success: true,
    data: {
      id: `m-${userId}`,
      userId,
      status: 'ACTIVE',
      createdAt: '2026-01-01T00:00:00.000Z',
      invitedAt: null,
      roles: ROLES.filter(r => roleIds.includes(r.id)),
      user: {
        id: userId,
        email: `${userId}@agence.ci`,
        fullName: `Nom ${userId}`,
        emailVerified: true,
        lastLoginAt: null
      }
    }
  };
}

const GoToU2 = () => {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/admin/tenants/t1/collaborators/u2')}>aller-u2</button>;
};

function renderPage() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/admin/tenants/t1/collaborators/u1']}>
        <GoToU2 />
        <Routes>
          <Route path="/admin/tenants/:tenantId/collaborators/:userId" element={<AdminCollaboratorDetail />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

const T = { timeout: 8000 };
const checkbox = (name: string) => screen.getByRole('checkbox', { name });
// Deux boutons portent ce nom : l'action de l'en-tête puis celui de la section « Rôles ».
const saveButtons = () => screen.getAllByRole('button', { name: /Enregistrer les rôles/ });
const saveButton = () => saveButtons()[saveButtons().length - 1];

beforeEach(() => {
  getMember.mockReset();
  updateMember.mockReset();
  disableMember.mockReset();
  listTenantRoles.mockReset();
  getMember.mockImplementation(async (_t: string, id: string) => member(id, id === 'u2' ? ['r2'] : ['r1']));
  listTenantRoles.mockResolvedValue(ROLES);
  updateMember.mockResolvedValue({ success: true });
  disableMember.mockResolvedValue({ success: true });
});

describe('AdminCollaboratorDetail : sélection des rôles', () => {
  it('garde la case cochée quand le collaborateur est rechargé, et envoie la sélection visible', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    await waitFor(() => expect(checkbox('Agent')).toBeChecked(), T);

    await user.click(checkbox('Comptable'));
    expect(checkbox('Comptable')).toBeChecked();

    // Rechargement de la fiche (changement de statut) : le serveur répond toujours l'ancien état des rôles.
    await user.click(screen.getByRole('button', { name: /Désactiver le compte/ }));
    const dialog = await screen.findByRole('dialog', undefined, T);
    await user.click(within(dialog).getByRole('button', { name: 'Désactiver' }));
    await waitFor(() => expect(getMember).toHaveBeenCalledTimes(2), T);
    await waitFor(() => expect(disableMember).toHaveBeenCalled(), T);
    expect(checkbox('Comptable')).toBeChecked();
    expect(checkbox('Agent')).toBeChecked();

    getMember.mockResolvedValue(member('u1', ['r1', 'r2']));
    await user.click(saveButton());
    await waitFor(() => expect(updateMember).toHaveBeenCalledWith('t1', 'u1', { roleIds: ['r1', 'r2'] }), T);
    await waitFor(() => expect(getMember.mock.calls.length).toBeGreaterThanOrEqual(3), T);
    expect(checkbox('Comptable')).toBeChecked();
    expect(checkbox('Agent')).toBeChecked();
  });

  it('changer de collaborateur réinitialise la sélection sur ses rôles', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    await waitFor(() => expect(checkbox('Agent')).toBeChecked(), T);
    await user.click(checkbox('Comptable'));

    await user.click(screen.getByRole('button', { name: 'aller-u2' }));
    await screen.findByRole('heading', { name: 'Nom u2' }, T);
    await waitFor(() => expect(checkbox('Comptable')).toBeChecked(), T);
    expect(checkbox('Agent')).not.toBeChecked();
  });

  it('une sélection vide affiche un message, désactive le bouton et n’envoie rien', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('Comptable', undefined, T);
    await waitFor(() => expect(checkbox('Agent')).toBeChecked(), T);
    expect(screen.queryByText('Veuillez sélectionner au moins un rôle')).not.toBeInTheDocument();

    await user.click(checkbox('Agent'));
    expect(await screen.findByText('Veuillez sélectionner au moins un rôle')).toBeInTheDocument();
    saveButtons().forEach(b => expect(b).toBeDisabled());
    await user.click(saveButton());
    expect(updateMember).not.toHaveBeenCalled();
  });
});
