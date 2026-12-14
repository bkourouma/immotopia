import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopilotThread } from '../../components/copilot/CopilotThread';
import type { CopilotStatus, CopilotUiMessage, UseCopilotChatResult } from '../../types/copilot';

function makeChat(overrides: Partial<UseCopilotChatResult> = {}): UseCopilotChatResult {
  return {
    messages: [],
    artifacts: [],
    status: 'idle',
    confirmProposal: vi.fn(),
    cancelProposal: vi.fn(),
    approveWritePlan: vi.fn(),
    refuseWritePlan: vi.fn(),
    ...overrides
  } as unknown as UseCopilotChatResult;
}

const status = {
  enabled: true,
  provider: 'fake',
  tools: ['search_properties', 'search_leases'],
  limits: { maxMessages: 20, maxMessageChars: 4000 }
} as unknown as CopilotStatus;

function renderThread(chat: UseCopilotChatResult, onSuggestion = vi.fn(), s: CopilotStatus = status) {
  render(
    <CopilotThread
      chat={chat}
      tenantId="agency"
      status={s}
      pathname="/tenant/agency/assistant"
      onSuggestion={onSuggestion}
    />
  );
  return onSuggestion;
}

describe('CopilotThread', () => {
  afterEach(cleanup);

  it('affiche l’accueil et envoie la suggestion choisie', () => {
    const onSuggestion = renderThread(makeChat());
    expect(screen.getByRole('heading', { name: 'Bonjour, comment puis-je vous aider ?' })).toBeVisible();
    expect(screen.getByText('Posez une question sur vos biens ou vos baux.')).toBeVisible();
    expect(screen.getByText('Touchez une question pour commencer, ou écrivez la vôtre.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Montre-moi les biens disponibles' }));
    expect(onSuggestion).toHaveBeenCalledWith('Montre-moi les biens disponibles');
  });

  it('place le fil en haut quand la conversation est vide, en bas sinon', () => {
    const original = HTMLElement.prototype.scrollTo;
    const scrollTo = vi.fn();
    HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof original;
    try {
      const view = render(
        <CopilotThread
          chat={makeChat()}
          tenantId="agency"
          status={status}
          pathname="/tenant/agency/assistant"
          onSuggestion={vi.fn()}
        />
      );
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 0 });
      const log = screen.getByRole('log');
      Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 900 });
      view.rerender(
        <CopilotThread
          chat={makeChat({ messages: [{ id: 'u1', role: 'user', text: 'Bonjour', attachments: [] }] })}
          tenantId="agency"
          status={status}
          pathname="/tenant/agency/assistant"
          onSuggestion={vi.fn()}
        />
      );
      expect(scrollTo).toHaveBeenLastCalledWith({ top: 900 });
    } finally {
      if (original) HTMLElement.prototype.scrollTo = original;
      else delete (HTMLElement.prototype as Partial<HTMLElement>).scrollTo;
    }
  });

  it('ne propose que les suggestions permises par les outils', () => {
    renderThread(makeChat());
    expect(screen.getByRole('button', { name: 'Cherche un bail par numéro' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Génère une quittance de loyer' })).toBeNull();
  });

  it('masque l’intitulé des suggestions quand aucun outil n’en offre', () => {
    renderThread(makeChat(), vi.fn(), { ...status, tools: [] });
    expect(screen.queryByText('Touchez une question pour commencer, ou écrivez la vôtre.')).toBeNull();
    expect(screen.getByText('Posez-moi une question.')).toBeVisible();
  });

  it('rend les messages avec leur rôle dans un journal', () => {
    const messages: CopilotUiMessage[] = [
      { id: 'u1', role: 'user', text: 'Bonsoir', attachments: [] },
      { id: 'a1', role: 'assistant', text: 'Voici la réponse.', attachments: [] }
    ];
    const { container } = render(
      <CopilotThread
        chat={makeChat({ messages })}
        tenantId="agency"
        status={status}
        pathname="/x"
        onSuggestion={vi.fn()}
      />
    );
    expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false');
    expect(container.querySelector('[data-role="user"]')).toHaveTextContent('Bonsoir');
    expect(container.querySelector('[data-role="assistant"]')).toHaveTextContent('Voici la réponse.');
    expect(screen.queryByRole('heading', { name: 'Bonjour, comment puis-je vous aider ?' })).toBeNull();
  });

  it('signale que l’assistant réfléchit tant qu’il n’a rien écrit', () => {
    renderThread(
      makeChat({
        status: 'streaming',
        messages: [{ id: 'u1', role: 'user', text: 'Question', attachments: [] }]
      })
    );
    expect(screen.getByRole('status')).toHaveTextContent('ImmoCopilot réfléchit…');
    expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'true');
  });

  it('affiche l’erreur', () => {
    renderThread(makeChat({ error: { code: 'X', message: 'Panne du service' } }));
    expect(screen.getByText('Panne du service')).toBeVisible();
  });
});
