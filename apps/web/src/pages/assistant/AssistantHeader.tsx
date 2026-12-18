import React from 'react';
import { ArrowLeftOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import logoImmoTopia from '../../assets/logo-immotopia-inverse.png';
import { useShellHeaderSlot } from '../../components/shell/shell-header-slot';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import './assistant-header.css';

export interface AssistantHeaderProps {
  backTo: string;
  /** Emplacement de droite, par exemple le bouton liste sur mobile. */
  children?: React.ReactNode;
}

export function AssistantHeader({ backTo, children }: AssistantHeaderProps) {
  const { t } = useAssistantTranslation();
  const backLabel = t('Retour à l’application');
  // Cloche, messagerie et compte : la coquille masque son en-tête sur cette page
  // et nous remet ses actions (voir AppShell).
  const shellActions = useShellHeaderSlot();
  return (
    <div className="assistant-header" role="region" aria-label={t('ImmoCopilot')}>
      <img className="assistant-header__logo" src={logoImmoTopia} alt="ImmoTopia" />
      <span className="assistant-header__separator" aria-hidden="true" />
      <h1 className="assistant-header__title">{t('ImmoCopilot')}</h1>
      <div className="assistant-header__actions">
        {children}
        {shellActions ? <div className="assistant-header__shell">{shellActions}</div> : null}
        <Link to={backTo} className="assistant-header__back" aria-label={backLabel}>
          <ArrowLeftOutlined className="assistant-header__back-icon" aria-hidden="true" />
          <span className="assistant-header__back-text">{backLabel}</span>
        </Link>
      </div>
    </div>
  );
}

export default AssistantHeader;
