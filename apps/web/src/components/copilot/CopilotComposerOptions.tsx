import React from 'react';
import { CloseOutlined, InfoCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button, Switch, Tooltip } from 'antd';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import './copilot-composer.css';

export interface CopilotComposerOptionsProps {
  deep: boolean;
  onDeepChange(value: boolean): void;
  /** Vrai pendant une réponse en cours. */
  disabled: boolean;
  canRegenerate: boolean;
  regenerating: boolean;
  onRegenerate(): void;
  focus?: { title: string };
  onClearFocus(): void;
}

/**
 * Rangée d'options posée au-dessus du composeur : analyse approfondie (option,
 * à gauche), régénération (action secondaire, à droite), puis le résultat visé
 * par la question sur sa propre ligne.
 */
export const CopilotComposerOptions: React.FC<CopilotComposerOptionsProps> = ({
  deep,
  onDeepChange,
  disabled,
  canRegenerate,
  regenerating,
  onRegenerate,
  focus,
  onClearFocus
}) => {
  const { t } = useAssistantTranslation();
  const deepLabel = t('Analyse approfondie');
  return (
    <div className="it-composer-options">
      <div className="it-composer-options-deep">
        <Switch size="small" checked={deep} disabled={disabled} onChange={onDeepChange} aria-label={deepLabel} />
        <span className="it-composer-options-deep-label" aria-hidden>
          {deepLabel}
        </span>
        <Tooltip title={t('Prend plus de temps et approfondit l’analyse.')}>
          <span
            className="it-composer-options-info"
            tabIndex={0}
            role="img"
            aria-label={t('Prend plus de temps et approfondit l’analyse.')}
          >
            <InfoCircleOutlined aria-hidden />
          </span>
        </Tooltip>
      </div>
      {(canRegenerate || regenerating) && (
        <Button
          size="small"
          icon={<ReloadOutlined aria-hidden />}
          loading={regenerating}
          disabled={disabled}
          onClick={onRegenerate}
        >
          {t('Régénérer la dernière réponse')}
        </Button>
      )}
      {focus && (
        <div className="it-composer-options-focus">
          <span>{t('Question sur :')}</span>
          <span className="it-composer-options-focus-tag">
            <span className="it-composer-options-focus-title" dir="auto" title={focus.title}>
              {focus.title}
            </span>
            <Button
              type="text"
              size="small"
              shape="circle"
              icon={<CloseOutlined aria-hidden />}
              onClick={onClearFocus}
              aria-label={t('Retirer le résultat de la question')}
            />
          </span>
        </div>
      )}
    </div>
  );
};
