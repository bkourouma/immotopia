import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BreakpointState } from '../../hooks/useBreakpoint';
import { ShellHeaderSlotContext } from '../../components/shell/shell-header-slot';
import { AssistantHeader } from '../../pages/assistant/AssistantHeader';
import { AssistantToolbar, type AssistantToolbarProps } from '../../pages/assistant/AssistantToolbar';

// Palier mesuré, modifiable par test : bureau par défaut, téléphone pour le menu replié.
const DESKTOP: BreakpointState = {
  screens: { xs: false, sm: true, md: true, lg: true, xl: true },
  active: 'xl',
  isMobile: false,
  isTablet: false,
  isDesktop: true
};
const PHONE: BreakpointState = {
  screens: { xs: true, sm: false, md: false, lg: false, xl: false },
  active: 'xs',
  isMobile: true,
  isTablet: false,
  isDesktop: false
};
let breakpoint = DESKTOP;
vi.mock('../../hooks/useBreakpoint', () => ({ useBreakpoint: () => breakpoint }));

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

  it('intègre les actions remises par la coquille (cloche, messagerie, compte)', () => {
    render(
      <MemoryRouter>
        <ShellHeaderSlotContext.Provider
          value={
            <>
              <button type="button">Notifications</button>
              <button type="button">Menu du compte</button>
            </>
          }
        >
          <AssistantHeader backTo="/dashboard" />
        </ShellHeaderSlotContext.Provider>
      </MemoryRouter>
    );
    const header = screen.getByRole('region', { name: 'ImmoCopilot' });
    expect(within(header).getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Menu du compte' })).toBeInTheDocument();
    expect(within(header).getByRole('link', { name: 'Retour à l’application' })).toBeInTheDocument();
  });

  it('n’ajoute rien hors de la coquille', () => {
    const { container } = render(
      <MemoryRouter>
        <AssistantHeader backTo="/dashboard" />
      </MemoryRouter>
    );
    expect(container.querySelector('.assistant-header__shell')).toBeNull();
  });
});

describe('AssistantToolbar', () => {
  afterEach(() => {
    breakpoint = DESKTOP;
  });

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

  it('affiche un libellé court pour « Langue de l’interface », le libellé complet en info-bulle', async () => {
    renderToolbar({ languageValue: '' });
    const select = screen.getByRole('combobox', { name: 'Langue de l’assistant' }).closest('.ant-select');
    expect(select).not.toBeNull();
    expect(within(select as HTMLElement).getByText('Langue')).toBeInTheDocument();
    expect(within(select as HTMLElement).queryByText('Langue de l’interface')).not.toBeInTheDocument();
    fireEvent.mouseEnter(select as HTMLElement);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Langue de l’assistant');
  });

  it('sur téléphone, range la langue dans « Plus d’actions »', async () => {
    breakpoint = PHONE;
    const props = renderToolbar({ languageValue: '' });
    expect(screen.queryByRole('combobox', { name: 'Langue de l’assistant' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Plus d’actions' }));
    expect(await screen.findByText('Langue de l’assistant')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /English/ }));
    expect(props.onLanguageChange).toHaveBeenCalledWith('en');
  });
});
