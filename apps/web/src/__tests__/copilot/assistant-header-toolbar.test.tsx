import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AssistantHeader } from '../../pages/assistant/AssistantHeader';
import { AssistantToolbar, type AssistantToolbarProps } from '../../pages/assistant/AssistantToolbar';

function makeProps(overrides: Partial<AssistantToolbarProps> = {}): AssistantToolbarProps {
  return {
    title: 'Conversation',
    languageValue: '',
    onLanguageChange: vi.fn(),
    languageDisabled: false,
    onOpenAnalyses: vi.fn(),
    onOpenReports: vi.fn(),
    onOpenTasks: vi.fn(),
    onOpenShares: vi.fn(),
    onOpenRentalAlerts: vi.fn(),
    onOpenNotify: vi.fn(),
    onShareConversation: vi.fn(),
    canOpenRentalAlerts: true,
    canShareConversation: true,
    showHistoryButton: false,
    onOpenHistory: vi.fn(),
    hasResults: false,
    showResults: false,
    resultsCount: 0,
    onOpenResults: vi.fn(),
    ...overrides
  };
}

function renderToolbar(overrides: Partial<AssistantToolbarProps> = {}) {
  const props = makeProps(overrides);
  render(
    <MemoryRouter>
      <AssistantToolbar {...props} />
    </MemoryRouter>
  );
  return props;
}

describe('AssistantHeader', () => {
  it('affiche le logo, le nom et le lien de retour', () => {
    render(
      <MemoryRouter>
        <AssistantHeader backTo="/tenant/t1/dashboard" />
      </MemoryRouter>
    );
    expect(screen.getByAltText('ImmoTopia')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'ImmoCopilot' })).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Retour à l’application' });
    expect(link).toHaveAttribute('href', '/tenant/t1/dashboard');
  });
});

describe('AssistantToolbar', () => {
  it('déclenche les raccourcis directs', () => {
    const props = renderToolbar();
    fireEvent.click(screen.getByRole('button', { name: 'Mes analyses' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rapports' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tâches' }));
    expect(props.onOpenAnalyses).toHaveBeenCalledTimes(1);
    expect(props.onOpenReports).toHaveBeenCalledTimes(1);
    expect(props.onOpenTasks).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { level: 2, name: 'Conversation' })).toBeInTheDocument();
  });

  it('déclenche les items du menu Plus', async () => {
    const props = renderToolbar();
    const items: Array<[string, keyof AssistantToolbarProps]> = [
      ['Partages', 'onOpenShares'],
      ['Alertes locatives', 'onOpenRentalAlerts'],
      ['Notifier des collègues', 'onOpenNotify'],
      ['Partager la conversation', 'onShareConversation']
    ];
    for (const [label, callback] of items) {
      fireEvent.click(screen.getByRole('button', { name: 'Plus d’actions' }));
      fireEvent.click(await screen.findByText(label));
      expect(props[callback]).toHaveBeenCalledTimes(1);
    }
  });

  it('masque les entrées sans permission', async () => {
    renderToolbar({ canOpenRentalAlerts: false, canShareConversation: false });
    fireEvent.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    expect(await screen.findByText('Partages')).toBeInTheDocument();
    expect(screen.queryByText('Alertes locatives')).not.toBeInTheDocument();
    expect(screen.queryByText('Partager la conversation')).not.toBeInTheDocument();
  });

  it('affiche Historique seulement si demandé', () => {
    const { unmount } = render(
      <MemoryRouter>
        <AssistantToolbar {...makeProps()} />
      </MemoryRouter>
    );
    expect(screen.queryByRole('button', { name: 'Historique' })).not.toBeInTheDocument();
    unmount();
    const props = renderToolbar({ showHistoryButton: true });
    fireEvent.click(screen.getByRole('button', { name: 'Historique' }));
    expect(props.onOpenHistory).toHaveBeenCalledTimes(1);
  });

  it('affiche les résultats et le sélecteur de langue', () => {
    const props = renderToolbar({ showResults: true, resultsCount: 3 });
    fireEvent.click(screen.getByRole('button', { name: /Résultats \(3\)/ }));
    expect(props.onOpenResults).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('combobox', { name: 'Langue de l’assistant' })).toBeInTheDocument();
  });
});
