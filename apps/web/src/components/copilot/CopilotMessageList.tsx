import React, { useEffect } from 'react';
import { Button, Card, message as antMessage } from 'antd';
import { Link } from 'react-router-dom';
import { CopyOutlined, PaperClipOutlined, SoundOutlined, StopOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { useCopilotSpeech } from '../../hooks/useCopilotSpeech';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import { assistantLanguages } from '../../i18n/assistant-language';
import { ResponseFeedbackButton } from './ResponseFeedbackButton';
import { copilotService } from '../../services/copilot-service';
import { filenameFromDisposition, saveBlob } from '../../utils/save-blob';
import type { CopilotArtifact, CopilotAttachment, CopilotUiMessage } from '../../types/copilot';
import { ActionProposalCard } from './ActionProposalCard';
import { ArtifactChip } from './artifact/ArtifactChip';
import { DocumentListCard } from './DocumentListCard';
import { LeaseResultCard } from './LeaseResultCard';
import { PropertyResultCard } from './PropertyResultCard';
import { SafeMarkdown, withoutSourceMarkers } from './SafeMarkdown';
import { WritePlanCard } from './WritePlanCard';
import { FollowUpCard } from './FollowUpCard';
import './copilot-thread.css';
import { rentalAlertDescription, rentalAlertLabels, rentalAlertParams } from './rental-alert-labels';

export interface CopilotMessageListProps {
  messages: CopilotUiMessage[];
  artifacts?: readonly CopilotArtifact[];
  streaming?: boolean;
  conversationId?: string;
  visible?: boolean;
  tenantId: string;
  onConfirm(proposalId: string): void;
  onCancel(proposalId: string): void;
  /** Accord d'un plan d'écriture (étape 4) ; `confirmation` : mot saisi pour un plan sensible. */
  onApprovePlan?(proposalId: string, confirmation?: string): void;
  onRefusePlan?(proposalId: string): void;
  /** Bien affiché à l'écran : nécessaire au téléchargement des pièces d'un bien. */
  propertyId?: string;
  /** Ouvre un artefact dans le panneau ; sans lui (tiroir), la pastille n'est pas cliquable. */
  onOpenArtifact?(artifactId: string, version?: number): void;
}

function conversationSources(messages: CopilotUiMessage[], artifacts: readonly CopilotArtifact[]) {
  const byId = new Map(artifacts.map(artifact => [artifact.id, artifact]));
  const sources = new Map<string, { index: number; artifactId: string; title: string }>();
  messages.forEach((message, index) => {
    if (message.role !== 'assistant') return;
    for (const attachment of message.attachments) {
      if (attachment.kind !== 'artifact') continue;
      const artifact = byId.get(attachment.artifactId);
      if (!artifact || artifact.kind === 'markdown') continue;
      const add = (id: string, title: string) => {
        const key = id.toLowerCase();
        if (!sources.has(key)) sources.set(key, { index, artifactId: artifact.id, title });
      };
      if (artifact.kind === 'document') {
        for (const block of artifact.blocks) {
          if (block.kind !== 'table' || !block.table.provenance) continue;
          add(artifact.id, artifact.title);
          add(block.table.id, block.table.title);
        }
      } else if (artifact.provenance) {
        add(artifact.id, artifact.title);
      }
    }
  });
  return sources;
}

function Attachment({
  attachment,
  tenantId,
  propertyId,
  onConfirm,
  onCancel,
  onApprovePlan,
  onRefusePlan,
  onOpenArtifact,
  streaming,
  conversationId
}: { attachment: CopilotAttachment } & Omit<CopilotMessageListProps, 'messages'>): React.ReactElement {
  const { t } = useAssistantTranslation();
  switch (attachment.kind) {
    case 'properties':
      return (
        <>
          {attachment.items.map(item => (
            <PropertyResultCard key={item.id} item={item} tenantId={tenantId} />
          ))}
        </>
      );
    case 'leases':
      return (
        <>
          {attachment.items.map(item => (
            <LeaseResultCard key={item.id} item={item} tenantId={tenantId} />
          ))}
        </>
      );
    case 'documents':
      return (
        <DocumentListCard
          scope={attachment.scope}
          items={attachment.items}
          tenantId={tenantId}
          propertyId={propertyId}
        />
      );
    case 'artifact':
      return (
        <ArtifactChip
          title={attachment.title}
          kind={attachment.artifactKind}
          onOpen={onOpenArtifact ? () => onOpenArtifact(attachment.artifactId) : undefined}
        />
      );
    case 'proposal':
      return (
        <ActionProposalCard
          proposal={attachment.proposal}
          state={attachment.state}
          result={attachment.result}
          error={attachment.error}
          tenantId={tenantId}
          onConfirm={onConfirm}
          onCancel={onCancel}
        />
      );
    case 'write_plan':
      return (
        <WritePlanCard
          plan={attachment.plan}
          state={attachment.state}
          result={attachment.result}
          error={attachment.error}
          decidedAt={attachment.decidedAt}
          onApprove={(id, confirmation) => onApprovePlan?.(id, confirmation)}
          onRefuse={id => onRefusePlan?.(id)}
        />
      );
    case 'follow_up':
      return (
        <FollowUpCard
          key={attachment.proposal.id}
          tenantId={tenantId}
          proposal={attachment.proposal}
          streaming={streaming}
        />
      );
    case 'prepared_alert': {
      if (attachment.alert.kind === 'rental') {
        const { rule, propertyLabel } = attachment.alert;
        return (
          <Card title={rentalAlertLabels(t)[rule.kind]} size="small">
            <p>{rentalAlertDescription(rule, t)}</p>
            {propertyLabel && <p>{propertyLabel}</p>}
            <Link to={`/tenant/${encodeURIComponent(tenantId)}/assistant?${rentalAlertParams(rule, conversationId)}`}>
              {t('Ouvrir le formulaire d’alerte')}
            </Link>
          </Card>
        );
      }
      const { siteId, siteName, thresholdPercent } = attachment.alert;
      const path = `/tenant/${encodeURIComponent(tenantId)}/finance/chantiers/${encodeURIComponent(siteId)}/budget`;
      return (
        <Card title={t('Alerte budgétaire préparée')} size="small">
          <p>
            {t('{{site}} · Seuil de {{threshold}} % du budget révisé', { site: siteName, threshold: thresholdPercent })}
          </p>
          <Link to={`${path}?alerte-budget=${thresholdPercent}`}>{t('Ouvrir le formulaire d’alerte')}</Link>
        </Card>
      );
    }
  }
}

export function CopilotMessageList({
  messages,
  artifacts = [],
  streaming,
  conversationId,
  visible = true,
  tenantId,
  onConfirm,
  onCancel,
  onApprovePlan,
  onRefusePlan,
  propertyId,
  onOpenArtifact
}: CopilotMessageListProps): React.ReactElement {
  const [notifications, notificationContext] = antMessage.useMessage();
  const { language, t } = useAssistantTranslation();
  const { supported, activeId, read, stop } = useCopilotSpeech(assistantLanguages[language].speech, tenantId);
  const sources = conversationSources(messages, artifacts);

  useEffect(() => {
    if (activeId && (!visible || !messages.some(message => message.id === activeId))) stop();
  }, [activeId, messages, stop, visible]);

  async function downloadFile(threadId: string, turnId: string, position: number, name: string) {
    try {
      const { data, headers } = await copilotService.downloadAttachment(tenantId, threadId, turnId, position);
      saveBlob(data, filenameFromDisposition(headers['content-disposition'], name));
    } catch {
      void notifications.error(t('Impossible de télécharger la pièce jointe.'));
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(withoutSourceMarkers(text));
      void notifications.success(t('Réponse copiée'));
    } catch {
      void notifications.error(t('Impossible de copier la réponse'));
    }
  }

  return (
    <div className="it-chat-messages">
      {notificationContext}
      {messages.map((message, index) => {
        const isUser = message.role === 'user';
        return (
          <div key={message.id} data-role={message.role} className="it-chat-row">
            {!isUser && (
              <span className="it-chat-avatar" aria-hidden="true">
                <ThunderboltOutlined />
              </span>
            )}
            <div className="it-chat-body">
              {message.text ? (
                <div
                  data-copilot-answer
                  dir="auto"
                  className={`it-chat-bubble ${isUser ? 'it-chat-bubble--user' : 'it-chat-bubble--assistant'}`}
                >
                  {isUser ? (
                    <span>{message.text}</span>
                  ) : (
                    <SafeMarkdown
                      text={message.text}
                      renderSource={(id, version) => {
                        const source = sources.get(id);
                        if (!onOpenArtifact || !source || source.index > index) return null;
                        return (
                          <Button
                            type="link"
                            size="small"
                            style={{ paddingInline: 4, height: 'auto', verticalAlign: 'baseline' }}
                            aria-label={t('Voir la source : {{title}}', { title: source.title || t('Résultat') })}
                            onClick={() => onOpenArtifact(source.artifactId, version)}
                          >
                            {t('Source')}
                          </Button>
                        );
                      }}
                    />
                  )}
                </div>
              ) : null}
              {!!message.files?.length && (
                <ul className="it-chat-files">
                  {message.files.map(({ name, position }, fileIndex) => (
                    <li key={fileIndex} dir="auto" className="it-chat-file">
                      <PaperClipOutlined aria-hidden="true" />
                      {conversationId && position !== undefined ? (
                        <Button
                          type="link"
                          size="small"
                          style={{ padding: 0, height: 'auto' }}
                          onClick={() => void downloadFile(conversationId, message.id, position, name)}
                        >
                          {name}
                        </Button>
                      ) : (
                        name
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {message.attachments.map((attachment, attachmentIndex) => (
                <div key={`${message.id}-a${attachmentIndex}`} className="it-chat-attachments">
                  <Attachment
                    attachment={attachment}
                    streaming={streaming}
                    conversationId={conversationId}
                    tenantId={tenantId}
                    propertyId={propertyId}
                    onConfirm={onConfirm}
                    onCancel={onCancel}
                    onApprovePlan={onApprovePlan}
                    onRefusePlan={onRefusePlan}
                    onOpenArtifact={onOpenArtifact}
                  />
                </div>
              ))}
              {!isUser && message.text.trim() && !(streaming && index === messages.length - 1) && (
                <div className="it-chat-actions">
                  {conversationId && message.rating && (
                    <ResponseFeedbackButton
                      key={message.rating.revision}
                      tenantId={tenantId}
                      conversationId={conversationId}
                      rating={message.rating}
                    />
                  )}
                  {typeof navigator.clipboard?.writeText === 'function' && (
                    <Button
                      size="small"
                      type="text"
                      icon={<CopyOutlined aria-hidden="true" />}
                      onClick={() => void copy(message.text)}
                    >
                      <span className="it-chat-action-label">{t('Copier la réponse')}</span>
                    </Button>
                  )}
                  {supported && (
                    <Button
                      size="small"
                      type="text"
                      icon={
                        activeId === message.id ? (
                          <StopOutlined aria-hidden="true" />
                        ) : (
                          <SoundOutlined aria-hidden="true" />
                        )
                      }
                      onClick={event => {
                        if (activeId === message.id) {
                          stop();
                          return;
                        }
                        const answer = event.currentTarget
                          .closest('[data-role]')
                          ?.querySelector<HTMLElement>('[data-copilot-answer]');
                        read(message.id, withoutSourceMarkers(answer?.innerText || message.text), () => {
                          void notifications.error(t('La lecture à voix haute a échoué'));
                        });
                      }}
                    >
                      <span className="it-chat-action-label">
                        {activeId === message.id ? t('Arrêter la lecture') : t('Lire à voix haute')}
                      </span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default CopilotMessageList;
