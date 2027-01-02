import React, { useEffect, useRef } from 'react';
import { Alert } from 'antd';
import {
  BarChartOutlined,
  DatabaseOutlined,
  FileTextOutlined,
  HomeOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  ToolOutlined
} from '@ant-design/icons';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import type { CopilotStatus, UseCopilotChatResult } from '../../types/copilot';
import { CopilotMessageList } from './CopilotMessageList';
import { getCopilotSuggestions, getCopilotWelcome, type CopilotSuggestion } from './copilot-suggestions';
import './copilot-thread.css';

function suggestionIcon(s: CopilotSuggestion): React.ReactNode {
  switch (s.requires) {
    case 'rental_monthly_review':
    case 'rental_forecast':
    case 'rental_arrears':
    case 'property_portfolio':
      return <BarChartOutlined />;
    case 'search_properties':
      return <HomeOutlined />;
    case 'search_leases':
    case 'lease_portfolio':
      return <SearchOutlined />;
    case 'propose_rental_document':
    case 'list_lease_documents':
    case 'list_property_documents':
      return <FileTextOutlined />;
    case 'maintenance_overview':
      return <ToolOutlined />;
    case 'list_datasets':
      return <DatabaseOutlined />;
    default:
      return <ThunderboltOutlined />;
  }
}

export interface CopilotThreadProps {
  chat: UseCopilotChatResult;
  tenantId: string;
  status: CopilotStatus;
  pathname: string;
  visible?: boolean;
  propertyId?: string;
  /** Envoie le texte d'une suggestion. */
  onSuggestion(text: string): void;
  /** Largeur maximale de la colonne de lecture (la page) ; sans limite dans le tiroir. */
  maxWidth?: number;
  /** Ouvre un artefact dans le panneau (page plein écran). */
  onOpenArtifact?(artifactId: string, version?: number): void;
}

/**
 * Fil d'une conversation ImmoCopilot : accueil et suggestions, messages et
 * cartes, erreur. Seul élément qui défile ; reste calé sur le dernier message.
 */
export const CopilotThread: React.FC<CopilotThreadProps> = ({
  chat,
  tenantId,
  status,
  pathname,
  visible,
  propertyId,
  onSuggestion,
  maxWidth,
  onOpenArtifact
}) => {
  const { language, t } = useAssistantTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const streaming = chat.status === 'streaming';
  const suggestions = getCopilotSuggestions(pathname, status.tools, t);
  const last = chat.messages[chat.messages.length - 1];
  // Tant que l'assistant n'a rien écrit, on le dit : sinon l'écran semble figé.
  const thinking = streaming && !(last?.role === 'assistant' && last.text.trim());

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof el.scrollTo !== 'function') return;
    // Fil vide : l'accueil et les suggestions se lisent depuis le haut. Défiler
    // vers le bas masquait « Bonjour, comment puis-je vous aider ? ».
    el.scrollTo({ top: chat.messages.length === 0 ? 0 : el.scrollHeight });
  }, [chat.messages]);

  return (
    <div ref={scrollRef} className="it-chat-thread" role="log" lang={language} aria-live="polite" aria-busy={streaming}>
      <div className="it-chat-column" style={{ maxWidth }}>
        {chat.messages.length === 0 && (
          <div className="it-chat-empty">
            <span className="it-chat-empty-mark" aria-hidden="true">
              <ThunderboltOutlined />
            </span>
            <h2 className="it-chat-empty-title">{t('Bonjour, comment puis-je vous aider ?')}</h2>
            <p className="it-chat-empty-text">{getCopilotWelcome(status.tools, t)}</p>
            {suggestions.length > 0 && (
              <div className="it-chat-suggestions">
                <p className="it-chat-suggestions-label">
                  {t('Touchez une question pour commencer, ou écrivez la vôtre.')}
                </p>
                <div className="it-chat-suggestions-grid">
                  {suggestions.map(s => (
                    <button
                      key={s.id}
                      type="button"
                      className="it-chat-suggestion"
                      onClick={() => onSuggestion(s.text)}
                    >
                      <span className="it-chat-suggestion-icon" aria-hidden="true">
                        {suggestionIcon(s)}
                      </span>
                      <span>{s.text}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        <CopilotMessageList
          messages={chat.messages}
          artifacts={chat.artifacts}
          streaming={streaming}
          conversationId={chat.conversationId}
          visible={visible}
          tenantId={tenantId}
          propertyId={propertyId}
          onConfirm={id => void chat.confirmProposal(id)}
          onCancel={chat.cancelProposal}
          onApprovePlan={(id, confirmation) => void chat.approveWritePlan(id, confirmation)}
          onRefusePlan={chat.refuseWritePlan}
          onOpenArtifact={onOpenArtifact}
        />
        {thinking && (
          <p role="status" className="it-chat-thinking">
            <span className="it-chat-avatar" aria-hidden="true">
              <ThunderboltOutlined />
            </span>
            <span>{t('ImmoCopilot réfléchit…')}</span>
            <span className="it-chat-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </p>
        )}
        {chat.error && <Alert type="error" showIcon message={chat.error.message} style={{ marginBlockStart: 12 }} />}
      </div>
    </div>
  );
};
