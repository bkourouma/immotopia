import React, { useEffect, useState } from 'react';
import { Button, Dropdown, Input, Modal, Skeleton, Switch, Typography } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  EllipsisOutlined,
  InboxOutlined,
  MessageOutlined,
  PlusOutlined,
  PushpinFilled,
  PushpinOutlined,
  SearchOutlined
} from '@ant-design/icons';
import { useAssistantTranslation } from '../../i18n/useAssistantTranslation';
import { feedback } from '../../lib/feedback';
import { copilotService } from '../../services/copilot-service';
import type { AssistantConversationSummary } from '../../types/copilot';
import './conversation-history.css';

interface Props {
  tenantId: string;
  activeId: string | null;
  disabled: boolean;
  refresh: number;
  onSelect(id: string | null): void;
  onArchive(id: string, archived: boolean): void;
  onNew?(): void;
  newDisabled?: boolean;
}

export function ConversationHistory({
  tenantId,
  activeId,
  disabled,
  refresh,
  onSelect,
  onArchive,
  onNew,
  newDisabled
}: Props) {
  const { t, locale } = useAssistantTranslation();
  const [q, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [items, setItems] = useState<AssistantConversationSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string>();
  const [limit, setLimit] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  // Faux tant que la première lecture n'a pas répondu : pas de « vide » trompeur au chargement.
  const [loaded, setLoaded] = useState(false);
  const [rename, setRename] = useState<AssistantConversationSummary>();
  const [remove, setRemove] = useState<AssistantConversationSummary>();
  const [title, setTitle] = useState('');

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const rows: AssistantConversationSummary[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < limit; page++) {
          const result = await copilotService.listConversations(tenantId, { q, archived, cursor });
          if (cancelled) return;
          rows.push(...result.items);
          cursor = result.nextCursor;
          if (!cursor) break;
        }
        if (!cancelled) {
          setItems(rows);
          setNextCursor(cursor);
          setLoaded(true);
        }
      } catch {
        if (!cancelled) feedback.error(t('L’historique des conversations n’a pas pu être chargé.'));
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tenantId, q, archived, limit, refresh, revision]);

  async function mutate(run: () => Promise<void>, close?: () => void) {
    setBusy(true);
    try {
      await run();
      setRevision(value => value + 1);
      close?.();
    } catch {
      feedback.error(t('La conversation n’a pas pu être modifiée.'));
    } finally {
      setBusy(false);
    }
  }

  function submitRename() {
    if (!rename) return;
    void mutate(
      () => copilotService.updateConversation(tenantId, rename.id, { title: title.trim() }),
      () => setRename(undefined)
    );
  }

  function formatDate(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  }

  function actionItems(item: AssistantConversationSummary) {
    return [
      {
        key: 'rename',
        icon: <EditOutlined aria-hidden="true" />,
        label: t('Renommer'),
        onClick: () => {
          setRename(item);
          setTitle(item.title);
        }
      },
      {
        key: 'pin',
        icon: <PushpinOutlined aria-hidden="true" />,
        label: item.pinned ? t('Désépingler') : t('Épingler'),
        onClick: () => void mutate(() => copilotService.updateConversation(tenantId, item.id, { pinned: !item.pinned }))
      },
      {
        key: 'archive',
        icon: <InboxOutlined aria-hidden="true" />,
        label: item.archived ? t('Désarchiver') : t('Archiver'),
        onClick: () =>
          void mutate(
            () => copilotService.updateConversation(tenantId, item.id, { archived: !item.archived }),
            () => onArchive(item.id, !item.archived)
          )
      },
      { type: 'divider' as const },
      {
        key: 'delete',
        icon: <DeleteOutlined aria-hidden="true" />,
        danger: true,
        label: t('Supprimer'),
        onClick: () => setRemove(item)
      }
    ];
  }

  return (
    <div className="it-history">
      {onNew && (
        <Button
          type="primary"
          block
          icon={<PlusOutlined aria-hidden="true" />}
          disabled={newDisabled}
          onClick={onNew}
          className="it-history-new"
        >
          {t('Nouvelle conversation')}
        </Button>
      )}
      <Input
        className="it-history-search"
        prefix={<SearchOutlined aria-hidden="true" />}
        allowClear
        aria-label={t('Rechercher une conversation')}
        placeholder={t('Rechercher une conversation')}
        value={q}
        maxLength={200}
        onChange={event => {
          setQuery(event.target.value);
          setLimit(1);
        }}
      />
      <div className="it-history-toggle">
        <Typography.Text type="secondary">{t('Archivées')}</Typography.Text>
        <Switch
          size="small"
          aria-label={t('Conversations archivées')}
          checked={archived}
          onChange={value => {
            setArchived(value);
            setLimit(1);
          }}
        />
      </div>
      <ul className="it-history-list">
        {!loaded && (
          <li className="it-history-skeleton" aria-hidden="true">
            <Skeleton active title={false} paragraph={{ rows: 4, width: '100%' }} />
          </li>
        )}
        {loaded && items.length === 0 && (
          <li role="status" className="it-history-empty">
            <MessageOutlined aria-hidden="true" />
            <Typography.Text type="secondary">
              {q.trim()
                ? t('Aucune conversation ne correspond à votre recherche.')
                : archived
                  ? t('Aucune conversation archivée.')
                  : t('Aucune conversation pour le moment.')}
            </Typography.Text>
          </li>
        )}
        {items.map(item => {
          const active = item.id === activeId;
          const date = formatDate(item.updatedAt);
          return (
            <li key={item.id} className={`it-history-row${active ? ' it-history-row--active' : ''}`}>
              <button
                type="button"
                className="it-history-main"
                disabled={disabled}
                aria-current={active ? 'true' : undefined}
                onClick={() => onSelect(item.id)}
              >
                {item.pinned && (
                  <PushpinFilled
                    className="it-history-pin"
                    role="img"
                    aria-label={t('Épinglée')}
                    title={t('Épinglée')}
                  />
                )}
                <span className="it-history-text">
                  <span className="it-history-title" title={item.title}>
                    {item.title}
                  </span>
                  {date && <span className="it-history-meta">{date}</span>}
                </span>
              </button>
              <Dropdown trigger={['click']} menu={{ items: actionItems(item) }}>
                <Button
                  type="text"
                  size="small"
                  className="it-history-actions"
                  icon={<EllipsisOutlined aria-hidden="true" />}
                  disabled={busy || disabled}
                  aria-label={t('Actions : {{title}}', { title: item.title })}
                />
              </Dropdown>
            </li>
          );
        })}
      </ul>
      {nextCursor && (
        <Button className="it-history-more" onClick={() => setLimit(value => value + 1)}>
          {t('Charger plus')}
        </Button>
      )}
      <Modal
        open={!!rename}
        title={t('Renommer la conversation')}
        okText={t('Enregistrer')}
        cancelText={t('Annuler')}
        onCancel={() => setRename(undefined)}
        confirmLoading={busy}
        okButtonProps={{ disabled: !title.trim() }}
        onOk={submitRename}
      >
        <Input
          aria-label={t('Titre de la conversation')}
          value={title}
          maxLength={200}
          onChange={event => setTitle(event.target.value)}
          onPressEnter={() => {
            if (title.trim() && !busy) submitRename();
          }}
        />
      </Modal>
      <Modal
        open={!!remove}
        title={t('Supprimer la conversation')}
        okText={t('Supprimer')}
        cancelText={t('Annuler')}
        onCancel={() => setRemove(undefined)}
        okButtonProps={{ danger: true }}
        confirmLoading={busy}
        onOk={() =>
          remove &&
          void mutate(
            () => copilotService.deleteConversation(tenantId, remove.id),
            () => {
              setRemove(undefined);
              // Seule la suppression de la conversation ouverte referme l'écran.
              if (remove.id === activeId) onSelect(null);
            }
          )
        }
      >
        <p style={{ marginBlockStart: 0 }}>{remove?.title}</p>
        <p style={{ marginBlockEnd: 0 }}>{t('Cette conversation et ses messages seront supprimés.')}</p>
      </Modal>
    </div>
  );
}
