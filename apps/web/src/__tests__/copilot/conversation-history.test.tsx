import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider';
import { selectAssistantLanguage } from '../../i18n/assistant-language';

vi.mock('../../services/copilot-service', () => {
  const service = {
    listConversations: vi.fn(),
    updateConversation: vi.fn(),
    deleteConversation: vi.fn()
  };
  return { default: service, copilotService: service };
});

import { copilotService } from '../../services/copilot-service';
import { ConversationHistory } from '../../components/copilot/ConversationHistory';

const LONG = 'Un titre de conversation extrêmement long '.repeat(6).trim();
const items = [
  { id: 'c1', title: 'Loyers impayés', pinned: false, archived: false, updatedAt: '2026-11-14T10:00:00Z' },
  { id: 'c2', title: LONG, pinned: true, archived: false, updatedAt: '2026-11-13T10:00:00Z' }
];

const list = vi.mocked(copilotService.listConversations);
const update = vi.mocked(copilotService.updateConversation);
const remove = vi.mocked(copilotService.deleteConversation);

function setup(props: Partial<React.ComponentProps<typeof ConversationHistory>> = {}) {
  const handlers = { onSelect: vi.fn(), onArchive: vi.fn(), onNew: vi.fn() };
  render(
    <LanguageProvider>
      <ConversationHistory tenantId="t1" activeId="c1" disabled={false} refresh={0} {...handlers} {...props} />
    </LanguageProvider>
  );
  return handlers;
}

async function openMenu(title: string) {
  fireEvent.click(await screen.findByRole('button', { name: `Actions : ${title}` }));
}

beforeEach(() => {
  vi.clearAllMocks();
  list.mockResolvedValue({ items });
  update.mockResolvedValue(undefined as never);
  remove.mockResolvedValue(undefined as never);
});
afterEach(() => selectAssistantLanguage(null));

describe('ConversationHistory', () => {
  it('affiche les conversations, la conversation active et l’épingle', async () => {
    setup();
    const active = (await screen.findByText('Loyers impayés')).closest('button');
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('img', { name: 'Épinglée' })).toBeInTheDocument();
  });

  it('tronque un titre long sur une ligne, sans défilement horizontal', async () => {
    setup();
    const title = await screen.findByText(LONG);
    expect(title).toHaveClass('it-history-title');
    expect(title).toHaveAttribute('title', LONG);
    expect(screen.getByRole('list')).toHaveClass('it-history-list');
  });

  it('sélectionne une conversation', async () => {
    const { onSelect } = setup();
    fireEvent.click(await screen.findByText(LONG));
    expect(onSelect).toHaveBeenCalledWith('c2');
  });

  it('renomme depuis le menu d’actions', async () => {
    setup();
    await openMenu('Loyers impayés');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Renommer' }));
    const input = await screen.findByLabelText('Titre de la conversation');
    fireEvent.change(input, { target: { value: 'Nouveau titre' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('t1', 'c1', { title: 'Nouveau titre' }));
  });

  it('épingle depuis le menu d’actions', async () => {
    setup();
    await openMenu('Loyers impayés');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Épingler' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('t1', 'c1', { pinned: true }));
  });

  it('archive depuis le menu d’actions et prévient la page', async () => {
    const { onArchive } = setup();
    await openMenu('Loyers impayés');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Archiver' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('t1', 'c1', { archived: true }));
    await waitFor(() => expect(onArchive).toHaveBeenCalledWith('c1', true));
  });

  it('supprime après confirmation', async () => {
    const { onSelect } = setup();
    await openMenu('Loyers impayés');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Supprimer' }));
    const buttons = await screen.findAllByRole('button', { name: 'Supprimer' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(remove).toHaveBeenCalledWith('t1', 'c1'));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(null));
  });

  it('ne referme pas la conversation ouverte quand on en supprime une autre', async () => {
    const { onSelect } = setup({ activeId: 'c2' });
    await openMenu('Loyers impayés');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Supprimer' }));
    const buttons = await screen.findAllByRole('button', { name: 'Supprimer' });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(remove).toHaveBeenCalledWith('t1', 'c1'));
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('valide le renommage avec la touche Entrée', async () => {
    setup();
    await openMenu('Loyers impayés');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Renommer' }));
    const input = await screen.findByLabelText('Titre de la conversation');
    fireEvent.change(input, { target: { value: 'Titre Entrée' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13, charCode: 13 });
    await waitFor(() => expect(update).toHaveBeenCalledWith('t1', 'c1', { title: 'Titre Entrée' }));
  });

  it('propose Désépingler pour une conversation épinglée', async () => {
    setup();
    await openMenu(LONG);
    expect(await screen.findByRole('menuitem', { name: 'Désépingler' })).toBeInTheDocument();
  });

  it('démarre une nouvelle conversation, et masque le bouton sans onNew', async () => {
    const { onNew } = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Nouvelle conversation' }));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  it('désactive le bouton Nouvelle conversation avec newDisabled', async () => {
    setup({ newDisabled: true });
    expect(await screen.findByRole('button', { name: 'Nouvelle conversation' })).toBeDisabled();
  });

  it('ne rend pas le bouton sans onNew', async () => {
    setup({ onNew: undefined });
    await screen.findByText('Loyers impayés');
    expect(screen.queryByRole('button', { name: 'Nouvelle conversation' })).not.toBeInTheDocument();
  });

  it('bascule vers les conversations archivées', async () => {
    setup();
    await screen.findByText('Loyers impayés');
    fireEvent.click(screen.getByRole('switch', { name: 'Conversations archivées' }));
    await waitFor(() => expect(list).toHaveBeenLastCalledWith('t1', expect.objectContaining({ archived: true })));
  });

  it('affiche l’état vide', async () => {
    list.mockResolvedValue({ items: [] });
    setup();
    expect(await screen.findByRole('status')).toHaveTextContent('Aucune conversation pour le moment.');
  });
});
