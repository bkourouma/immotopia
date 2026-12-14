import React from 'react';
import {
  BarChartOutlined,
  BellOutlined,
  CheckSquareOutlined,
  DatabaseOutlined,
  EllipsisOutlined,
  FileTextOutlined,
  GlobalOutlined,
  HistoryOutlined,
  ShareAltOutlined,
  TeamOutlined,
  UsergroupAddOutlined
} from '@ant-design/icons';
import { Button, Dropdown, Select } from 'antd';
import type { MenuProps } from 'antd';
import { HelpButton } from '../../help';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { assistantLanguageCodes, assistantLanguages } from '../../i18n/assistant-language';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import './assistant-toolbar.css';

export interface AssistantToolbarProps {
  title: React.ReactNode;
  languageValue: string;
  onLanguageChange(value: string): void;
  languageDisabled: boolean;
  onOpenAnalyses(): void;
  onOpenReports(): void;
  onOpenTasks(): void;
  onOpenShares(): void;
  onOpenRentalAlerts(): void;
  onOpenNotify(): void;
  onShareConversation(): void;
  canOpenRentalAlerts: boolean;
  canShareConversation: boolean;
  showHistoryButton: boolean;
  onOpenHistory(): void;
  hasResults: boolean;
  showResults: boolean;
  resultsCount: number;
  resultsRef?: React.Ref<HTMLButtonElement>;
  onOpenResults(): void;
}

export function AssistantToolbar(props: AssistantToolbarProps) {
  const { t } = useAssistantTranslation();
  const { screens } = useBreakpoint();
  // Replié seulement quand un écran étroit est réellement mesuré (pas de repli par défaut).
  const compact = !screens.md && Boolean(screens.xs || screens.sm);

  const shortcuts = [
    { key: 'analyses', label: t('Mes analyses'), icon: <BarChartOutlined />, onClick: props.onOpenAnalyses },
    { key: 'reports', label: t('Rapports'), icon: <FileTextOutlined />, onClick: props.onOpenReports },
    { key: 'tasks', label: t('Tâches'), icon: <CheckSquareOutlined />, onClick: props.onOpenTasks }
  ];

  const menuItems: NonNullable<MenuProps['items']> = [
    ...(compact ? shortcuts.map(({ key, label, icon, onClick }) => ({ key, label, icon, onClick })) : []),
    { key: 'shares', label: t('Partages'), icon: <ShareAltOutlined />, onClick: props.onOpenShares },
    ...(props.canOpenRentalAlerts
      ? [
          {
            key: 'rental-alerts',
            label: t('Alertes locatives'),
            icon: <BellOutlined />,
            onClick: props.onOpenRentalAlerts
          }
        ]
      : []),
    { key: 'notify', label: t('Notifier des collègues'), icon: <TeamOutlined />, onClick: props.onOpenNotify },
    ...(props.canShareConversation
      ? [
          {
            key: 'share-conversation',
            label: t('Partager la conversation'),
            icon: <UsergroupAddOutlined />,
            onClick: props.onShareConversation
          }
        ]
      : [])
  ];

  const languageLabel = t('Langue de l’assistant');

  return (
    <div className="assistant-toolbar">
      <h2 className="assistant-toolbar__title">{props.title}</h2>
      <div className="assistant-toolbar__actions">
        {props.showHistoryButton ? (
          <Button
            className="assistant-toolbar__btn"
            icon={<HistoryOutlined aria-hidden="true" />}
            onClick={props.onOpenHistory}
          >
            {t('Historique')}
          </Button>
        ) : null}
        {props.showResults ? (
          <>
            <Button
              ref={props.resultsRef}
              className="assistant-toolbar__btn"
              icon={<DatabaseOutlined aria-hidden="true" />}
              onClick={props.onOpenResults}
            >
              {t('Résultats ({{count}})', { count: props.resultsCount })}
            </Button>
            {props.hasResults ? <HelpButton helpId="communication.assistant.resultats" size="small" /> : null}
          </>
        ) : null}
        {!compact
          ? shortcuts.map(({ key, label, icon, onClick }) => (
              <Button
                key={key}
                type="text"
                className="assistant-toolbar__btn"
                icon={React.cloneElement(icon, { 'aria-hidden': true })}
                onClick={onClick}
              >
                {label}
              </Button>
            ))
          : null}
        <Dropdown menu={{ items: menuItems }} trigger={['click']} placement="bottomRight">
          <Button
            type="text"
            className="assistant-toolbar__btn assistant-toolbar__more"
            aria-label={t('Plus d’actions')}
            icon={<EllipsisOutlined aria-hidden="true" />}
          />
        </Dropdown>
        <Select
          className="assistant-toolbar__language"
          size="middle"
          value={props.languageValue}
          onChange={props.onLanguageChange}
          disabled={props.languageDisabled}
          aria-label={languageLabel}
          suffixIcon={<GlobalOutlined aria-hidden="true" />}
          popupMatchSelectWidth={false}
          options={[
            { value: '', label: t('Langue de l’interface') },
            ...assistantLanguageCodes.map(code => ({ value: code, label: assistantLanguages[code].label }))
          ]}
        />
      </div>
    </div>
  );
}

export default AssistantToolbar;
