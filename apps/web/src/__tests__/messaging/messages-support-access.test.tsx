import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { App as AntApp } from 'antd';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import MessagesPage from '../../pages/messages/MessagesPage';
import {
  getConversation,
  listConversations,
  listMessages,
  markConversationRead
} from '../../services/messaging-service';
import { setImpersonationActive } from '../../utils/impersonation-state';

/**
 * BUG-2026-11-30-001 (écritures implicites) : un fil ouvert avec des messages
 * non lus est marqué lu automatiquement, à chaque interrogation. Pendant un
 * accès support (lecture seule), ce marquage ne part pas — il serait refusé
 * en 403, notifié et inscrit « Refusée » au journal à chaque passage.
 */

vi.mock('../../services/messaging-service', () => ({
  MESSAGE_MAX_LENGTH: 5000,
  getDirectory: vi.fn(),
  createConversation: vi.fn(),
  addParticipants: vi.fn(),
  leaveConversation: vi.fn(),
  listConversations: vi.fn(),
  getConversation: vi.fn(),
  listMessages: vi.fn(),
  sendMessage: vi.fn(),
  markConversationRead: vi.fn(),
  getMessagingUnreadCount: vi.fn()
}));
vi.mock('../../hooks/useBreakpoint', () => ({
  useBreakpoint: () => ({ screens: {}, active: 'lg', isMobile: false, isTablet: false, isDesktop: true })
}));
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'me' }, activeTenantId: 'tenant-1' })
}));

const SCOPE = { kind: 'agency', tenantId: 'tenant-1' };
const CONVERSATION = {
  id: 'c1',
  kind: 'GROUP',
  title: 'Dossier Cocody',
  participants: [{ userId: 'me', label: 'Moi', kind: 'STAFF' }],
  lastMessage: null,
  unreadCount: 2,
  lastMessageAt: null,
  updatedAt: '2026-11-30T10:00:00Z'
};

function mount() {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={['/messages/c1']}>
        <Routes>
          <Route path="/messages/:conversationId" element={<MessagesPage />} />
        </Routes>
      </MemoryRouter>
    </AntApp>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(listConversations).mockResolvedValue({ items: [CONVERSATION], total: 1 } as never);
  vi.mocked(getConversation).mockResolvedValue(CONVERSATION as never);
  vi.mocked(listMessages).mockResolvedValue({ items: [], hasMore: false } as never);
  vi.mocked(markConversationRead).mockResolvedValue({ lastReadAt: '2026-11-30T10:01:00Z' });
});

afterEach(() => setImpersonationActive(false));

describe('<MessagesPage> — fil ouvert et accès support', () => {
  it('hors accès support : le fil ouvert est marqué lu', async () => {
    mount();
    await waitFor(() => expect(markConversationRead).toHaveBeenCalledWith(SCOPE, 'c1'));
  });

  it('accès support : le fil est lu, rien n’est marqué', async () => {
    setImpersonationActive(true);
    mount();
    await waitFor(() => expect(getConversation).toHaveBeenCalledWith(SCOPE, 'c1'));
    expect(await screen.findAllByText('Dossier Cocody')).not.toHaveLength(0);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(markConversationRead).not.toHaveBeenCalled();
  });
});
