import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AudioOutlined,
  CloseOutlined,
  ExclamationCircleOutlined,
  PaperClipOutlined,
  SendOutlined,
  StopOutlined
} from '@ant-design/icons';
import { Button, Input } from 'antd';
import type { TextAreaRef } from 'antd/es/input/TextArea';
import { appendDictation, useSpeechDictation } from '../../hooks/useSpeechDictation';
import { useRecordedDictation } from '../../hooks/useRecordedDictation';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';

import './copilot-composer.css';

/** Part du maximum à partir de laquelle le compteur passe en alerte. */
const NEAR_LIMIT_RATIO = 0.95;

export interface CopilotComposerProps {
  value: string;
  onChange(value: string): void;
  /** Reçoit le texte brut ; l'appelant le nettoie et ignore le vide. */
  onSubmit(value: string): void;
  onStop(): void;
  streaming: boolean;
  transcribe?(audio: Blob, signal: AbortSignal, durationSeconds: number): Promise<string>;
  files?: File[];
  onFilesChange?(files: File[]): void;
  maxChars?: number;
  maxRows?: number;
  inputRef?: React.Ref<TextAreaRef>;
  /** Focalise la saisie au montage. */
  autoFocus?: boolean;
}

/**
 * Zone de saisie d'ImmoCopilot, commune au tiroir et à la page : Entrée envoie,
 * Maj+Entrée saute une ligne, la zone grandit avec le texte. Porte le bouton de
 * dictée (masqué si le navigateur n'a pas la Web Speech API).
 */
export const CopilotComposer: React.FC<CopilotComposerProps> = ({
  value,
  onChange,
  onSubmit,
  onStop,
  streaming,
  transcribe,
  files = [],
  onFilesChange,
  maxChars,
  maxRows = 8,
  inputRef,
  autoFocus = false
}) => {
  const { language, t } = useAssistantTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const hintId = useId();
  // Après un envoi, le bouton qui avait le focus disparaît : on rend le focus à la saisie.
  const refocusInput = () => window.setTimeout(() => rootRef.current?.querySelector('textarea')?.focus(), 0);
  useEffect(() => {
    if (autoFocus) rootRef.current?.querySelector('textarea')?.focus();
  }, [autoFocus]);
  const [fileError, setFileError] = useState('');
  function addFiles(selection: FileList | null) {
    if (!selection?.length) return;
    const pending = [...files, ...Array.from(selection)];
    if (
      pending.length > 5 ||
      pending.some(file => file.size === 0 || file.size > 10 * 1024 * 1024 || !/\.(csv|txt|xlsx|pdf)$/i.test(file.name))
    ) {
      setFileError(t('Ajoutez jusqu’à cinq fichiers CSV, TXT, XLSX ou PDF de 10 Mo chacun.'));
      return;
    }
    setFileError('');
    onFilesChange?.(pending);
  }
  const dictation = useSpeechDictation({
    language,
    translate: t,
    onFinal: text => onChange(appendDictation(value, text))
  });
  const recorded = useRecordedDictation(
    dictation.supported ? undefined : transcribe,
    text => onChange(appendDictation(value, text).slice(0, maxChars)),
    t
  );
  const listening = dictation.listening || recorded.phase === 'recording';
  const recordingBusy = recorded.phase !== 'idle';
  const dictationError = dictation.error || recorded.error;
  const microphoneLabel = listening ? t('Arrêter la dictée') : t('Dicter un message');
  // Le texte provisoire s'affiche à la suite de la saisie, sans y être encore écrit.
  const shown = dictation.interim ? appendDictation(value, dictation.interim) : value;

  const hintHidden = listening || recorded.phase === 'processing' || Boolean(dictationError);
  const nearLimit = maxChars !== undefined && maxChars > 0 && shown.length >= maxChars * NEAR_LIMIT_RATIO;
  const canSend = !recordingBusy && (value.trim() !== '' || files.length > 0);

  return (
    <div ref={rootRef} className={`it-composer${streaming ? ' it-composer--busy' : ''}`}>
      <Input.TextArea
        dir="auto"
        ref={inputRef}
        className="it-composer-input"
        variant="borderless"
        value={shown}
        // Pendant la reconnaissance, le texte provisoire n'est pas éditable.
        onChange={e => {
          if (!dictation.interim) onChange(e.target.value);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!streaming && !recordingBusy && (value.trim() || files.length)) onSubmit(value);
          }
        }}
        maxLength={maxChars}
        autoSize={{ minRows: 1, maxRows }}
        placeholder={dictation.listening ? t('Parlez, je vous écoute…') : t('Écrivez votre message…')}
        aria-label={t('Votre message')}
        aria-describedby={hintId}
      />
      {onFilesChange && (
        <>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.txt,.xlsx,.pdf"
            multiple
            hidden
            onChange={event => {
              addFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
          {fileError && (
            <div role="alert" className="it-composer-error">
              <ExclamationCircleOutlined aria-hidden />
              <span>{fileError}</span>
            </div>
          )}
          {files.length > 0 && (
            <div className="it-composer-files">
              {files.map((file, index) => (
                <span key={index} className="it-composer-chip">
                  <PaperClipOutlined aria-hidden />
                  <span className="it-composer-chip-name" dir="auto" title={file.name}>
                    {file.name}
                  </span>
                  <Button
                    type="text"
                    shape="circle"
                    size="small"
                    className="it-composer-chip-remove"
                    icon={<CloseOutlined aria-hidden />}
                    disabled={streaming}
                    onClick={() => {
                      setFileError('');
                      onFilesChange(files.filter((_, i) => i !== index));
                    }}
                    aria-label={t('Retirer {{name}}', { name: file.name })}
                  />
                </span>
              ))}
            </div>
          )}
        </>
      )}
      <div className="it-composer-bar">
        <div className="it-composer-bar-start">
          {onFilesChange && (
            <Button
              type="text"
              shape="circle"
              className="it-composer-btn"
              icon={<PaperClipOutlined aria-hidden />}
              onClick={() => fileInput.current?.click()}
              disabled={streaming || files.length >= 5}
              aria-label={t('Joindre des fichiers')}
              title={t('Joindre des fichiers')}
            />
          )}
          {(dictation.supported || recorded.supported) && (
            <Button
              type="text"
              shape="circle"
              className={`it-composer-btn${listening ? ' it-composer-mic--active' : ''}`}
              icon={<AudioOutlined />}
              onClick={dictation.supported ? dictation.toggle : () => void recorded.toggle()}
              disabled={streaming || (recordingBusy && !listening)}
              aria-pressed={listening}
              aria-label={microphoneLabel}
              title={microphoneLabel}
            />
          )}
          {listening && (
            <span role="status" className="it-composer-status it-composer-status--listening">
              {t('Écoute en cours…')}
            </span>
          )}
          {recorded.phase === 'processing' && (
            <span role="status" className="it-composer-status">
              {t('Transcription en cours…')}
            </span>
          )}
          {!listening && dictationError && (
            <span role="status" className="it-composer-status">
              {dictationError}
            </span>
          )}
        </div>
        <div className="it-composer-bar-end">
          {maxChars !== undefined && (
            <span
              role="status"
              aria-live="off"
              dir="ltr"
              className={`it-composer-counter${nearLimit ? ' it-composer-counter--limit' : ''}`}
            >
              {t('{{count}} / {{max}}', { count: shown.length, max: maxChars })}
            </span>
          )}
          {streaming ? (
            <Button
              shape="circle"
              className="it-composer-btn"
              icon={<StopOutlined />}
              onClick={onStop}
              aria-label={t('Arrêter la réponse')}
              title={t('Arrêter la réponse')}
            />
          ) : (
            <Button
              type="primary"
              shape="circle"
              className="it-composer-btn"
              icon={<SendOutlined />}
              disabled={!canSend}
              onClick={() => {
                onSubmit(value);
                refocusInput();
              }}
              aria-label={t('Envoyer')}
              title={t('Envoyer')}
            />
          )}
        </div>
      </div>
      {/* Aide discrète, lue avec le champ (aria-describedby) ; reste dans le DOM même masquée. */}
      <span id={hintId} className={`it-composer-hint${hintHidden ? ' it-composer-hint--hidden' : ''}`}>
        {t('Entrée pour envoyer, Maj+Entrée pour un saut de ligne')}
      </span>
    </div>
  );
};
