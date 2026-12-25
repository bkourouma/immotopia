import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { App as AntApp } from 'antd';
import { WhatsAppNotificationsPage } from '../../pages/communication/WhatsAppNotificationsPage';

const get = vi.fn();
const post = vi.fn();

vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../utils/api-client', () => ({
  default: {
    get: (...a: unknown[]) => get(...a),
    post: (...a: unknown[]) => post(...a),
    patch: vi.fn()
  }
}));

function invite(enabled: boolean) {
  return {
    key: 'CRM_CONTACT_GROUP_INVITE',
    label: 'Invitation groupe',
    description: 'Invitation au groupe',
    recipientLabel: 'Contact',
    enabled,
    bodyOverride: null,
    contentSid: null,
    contentVariablesJson: null,
    configId: null,
    tenantId: 'agence-1',
    defaultBody: '',
    createdAt: null,
    updatedAt: null
  };
}

function renderPage(enabled = true) {
  get.mockResolvedValue({ data: { success: true, data: [invite(enabled)] } });
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/tenant/agence-1/communication/whatsapp-notifications']}>
        <Routes>
          <Route
            path="/tenant/:tenantId/communication/whatsapp-notifications"
            element={<WhatsAppNotificationsPage />}
          />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

describe('Notifications WhatsApp — test d’envoi et invitation au groupe', () => {
  beforeEach(() => {
    get.mockReset();
    post.mockReset();
  });

  it('envoie le message de test seulement après confirmation', async () => {
    post.mockResolvedValue({ data: { success: true, data: { messageId: 'm1' } } });
    const user = userEvent.setup();
    renderPage();

    await user.type(screen.getByLabelText('Numéro de test'), '+2250700000000');
    await user.click(screen.getByRole('button', { name: /Envoyer le test/ }));
    expect(await screen.findByText('Le message partira tout de suite vers +2250700000000.')).toBeInTheDocument();
    expect(post).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(post).toHaveBeenCalledWith('/tenants/agence-1/whatsapp-notifications/test-send', {
      to: '+2250700000000',
      message: 'Ceci est un message de test.'
    });
  });

  it('indique qui recevra avant d’inviter tous les contacts, sans forcer', async () => {
    post.mockResolvedValue({
      data: { success: true, data: { totalEligible: 3, processed: 3, sent: 2, skipped: 1, failed: 0 } }
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: /Inviter tous les contacts éligibles/ }));
    expect(screen.getByText("Envoyer l'invitation à tous les contacts éligibles ?")).toBeInTheDocument();
    expect(screen.getAllByText(/contacts CRM de votre agence qui ont consenti à WhatsApp/).length).toBe(2);
    expect(post).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Envoyer les invitations' }));
    expect(post).toHaveBeenCalledWith(
      '/tenants/agence-1/whatsapp-notifications/group-invite/send-all',
      { limit: 300, force: undefined },
      { timeout: 600_000 }
    );
    expect(await screen.findByText(/Envoyées : 2, ignorées : 1, échecs : 0/)).toBeInTheDocument();
  });

  it('bloque l’invitation quand elle est désactivée', async () => {
    renderPage(false);
    expect(await screen.findByRole('button', { name: /Inviter tous les contacts éligibles/ })).toBeDisabled();
  });
});
