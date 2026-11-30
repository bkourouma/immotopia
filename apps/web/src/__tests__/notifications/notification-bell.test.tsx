import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationBell } from '../../components/notifications/NotificationBell';
import { UNREAD_COUNTS_CHANGED_EVENT } from '../../utils/unread-counts-event';
import { setImpersonationActive } from '../../utils/impersonation-state';
import type { NotificationItem, NotificationScope } from '../../services/notifications-service';

const service = vi.hoisted(() => ({
  getUnreadCount: vi.fn(),
  listMyNotifications: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn()
}));

vi.mock('../../services/notifications-service', async importOriginal => ({
  ...(await importOriginal<typeof import('../../services/notifications-service')>()),
  ...service
}));

const scope: NotificationScope = { kind: 'agency', tenantId: 'tenant-1' };

function item(over: Partial<NotificationItem>): NotificationItem {
  return {
    id: 'n1',
    key: 'MAINTENANCE_TICKET_CREATED_TENANT',
    title: 'Nouveau ticket',
    body: 'Fuite dans la cuisine',
    link: null,
    status: 'SENT',
    failureReason: null,
    readAt: null,
    sentAt: null,
    createdAt: new Date(0).toISOString(),
    deliveries: [{ channel: 'IN_APP', status: 'SENT', failureReason: null }],
    ...over
  };
}

function renderBell() {
  return render(
    <MemoryRouter>
      <NotificationBell scope={scope} />
    </MemoryRouter>
  );
}

describe('NotificationBell', () => {
  beforeEach(() => {
    Object.values(service).forEach(mock => mock.mockReset());
    service.getUnreadCount.mockResolvedValue(3);
    service.listMyNotifications.mockResolvedValue({ items: [item({})], total: 1, page: 1, pageSize: 20 });
    service.markRead.mockResolvedValue({ id: 'n1', readAt: new Date(1).toISOString() });
  });

  it('affiche le compteur de non-lus dans la pastille et le nom accessible', async () => {
    renderBell();

    expect(await screen.findByRole('button', { name: /3 non lues/ })).toBeInTheDocument();
    expect(service.getUnreadCount).toHaveBeenCalledWith(scope);
  });

  it('relit le compteur dès que la messagerie signale une lecture (BUG-006)', async () => {
    renderBell();
    expect(await screen.findByRole('button', { name: /3 non lues/ })).toBeInTheDocument();
    service.getUnreadCount.mockResolvedValue(2);
    window.dispatchEvent(new Event(UNREAD_COUNTS_CHANGED_EVENT));
    expect(await screen.findByRole('button', { name: /2 non lues/ })).toBeInTheDocument();
  });

  it('ouvre le tiroir au clic et liste les notifications', async () => {
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: /non lues/ }));

    expect(await screen.findByText('Nouveau ticket')).toBeInTheDocument();
    expect(service.listMyNotifications).toHaveBeenCalledWith(scope, { unreadOnly: false, page: 1, pageSize: 20 });
  });

  it('marque une notification comme lue et décrémente le compteur', async () => {
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: /non lues/ }));
    await screen.findByText('Nouveau ticket');

    fireEvent.click(screen.getAllByRole('button', { name: 'Marquer comme lue' })[0]);

    await waitFor(() => expect(service.markRead).toHaveBeenCalledWith(scope, 'n1'));
    expect(await screen.findByRole('button', { name: /2 non lues/ })).toBeInTheDocument();
  });

  it('propose de réessayer quand la liste ne se charge pas', async () => {
    service.listMyNotifications.mockRejectedValueOnce(new Error('réseau'));
    renderBell();
    fireEvent.click(await screen.findByRole('button', { name: /non lues/ }));

    fireEvent.click(await screen.findByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByText('Nouveau ticket')).toBeInTheDocument();
  });

  it('garde le compteur précédent quand la lecture échoue', async () => {
    service.getUnreadCount.mockResolvedValueOnce(2).mockRejectedValue(new Error('réseau'));
    renderBell();

    expect(await screen.findByRole('button', { name: /2 non lues/ })).toBeInTheDocument();
  });

  // BUG-2026-11-30-001 (écritures implicites) : ouvrir une notification la
  // marque lue ; pendant un accès support (lecture seule), ce marquage
  // implicite ne part pas. Le bouton explicite « Marquer comme lue » reste envoyé.
  it('ouvrir une notification la marque lue, sauf pendant un accès support', async () => {
    service.listMyNotifications.mockResolvedValue({
      items: [item({ link: '/dashboard' })],
      total: 1,
      page: 1,
      pageSize: 20
    });
    const open = async () => {
      const view = renderBell();
      fireEvent.click(await screen.findByRole('button', { name: /non lues/ }));
      fireEvent.click(await screen.findByRole('button', { name: 'Nouveau ticket' }));
      return view;
    };

    const ordinary = await open();
    await waitFor(() => expect(service.markRead).toHaveBeenCalledWith(scope, 'n1'));
    ordinary.unmount();
    service.markRead.mockClear();

    setImpersonationActive(true);
    try {
      const support = await open();
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(service.markRead).not.toHaveBeenCalled();
      support.unmount();

      renderBell();
      fireEvent.click(await screen.findByRole('button', { name: /non lues/ }));
      fireEvent.click((await screen.findAllByRole('button', { name: 'Marquer comme lue' }))[0]);
      await waitFor(() => expect(service.markRead).toHaveBeenCalledWith(scope, 'n1'));
    } finally {
      setImpersonationActive(false);
    }
  });
});

describe('NotificationBell en portail', () => {
  it('interroge le scope du portail', async () => {
    Object.values(service).forEach(mock => mock.mockReset());
    service.getUnreadCount.mockResolvedValue(2);
    const portalScope: NotificationScope = { kind: 'portal', portal: 'tenant' };
    render(
      <MemoryRouter>
        <NotificationBell scope={portalScope} />
      </MemoryRouter>
    );

    expect(await screen.findByRole('button', { name: /2 non lues/ })).toBeInTheDocument();
    expect(service.getUnreadCount).toHaveBeenCalledWith(portalScope);
  });
});
