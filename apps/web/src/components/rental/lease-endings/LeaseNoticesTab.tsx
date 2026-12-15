import React, { useMemo, useState } from 'react';
import { Alert, App, Button, Card, Checkbox, Form, Input, Modal, Select, Space, Tag, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { StateBlock } from '../../primitives';
import {
  contestNotice,
  listLeaseNotices,
  makeNoticeEffective,
  notifyNotice,
  withdrawNotice,
  type Notice,
  type NoticeDelivery
} from '../../../services/lease-notices-service';
import { getLeaseEndingTerms } from '../../../services/lease-endings-service';
import type { DocumentType053 } from '../../../services/lease-attachments-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { queryKey, STALE_TIME } from '../../../lib/query-keys';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { GenerateLeaseDocumentButton } from './GenerateLeaseDocumentButton';
import { LeaseAttachmentsPanel } from './LeaseAttachmentsPanel';
import {
  NoticeFormModal,
  describeWarning,
  noticeDeliveryLabel,
  noticeKindLabel,
  noticeReasonLabel
} from './NoticeFormModal';
import { NoticeTimeline, noticeStatusColor, noticeStatusLabel } from './NoticeTimeline';

const { Text } = Typography;
const { TextArea } = Input;

export const NOTICES_QUERY_ENTITY = 'lease-notices';

type ActionKind = 'notify' | 'contest' | 'withdraw' | 'effective';

/** Nature dont la prise d'effet résilie le bail (les autres : renouvellement). */
const TERMINATING_KINDS: ReadonlySet<Notice['kind']> = new Set<Notice['kind']>([
  'LANDLORD_NOTICE',
  'TENANT_NOTICE',
  'TERMINATION_REQUEST'
]);

/** Modes de remise proposés à la saisie (le portail n'est pas un choix du gestionnaire). */
const MANUAL_DELIVERIES: NoticeDelivery[] = ['BAILIFF', 'HAND_DELIVERY_RECEIPT', 'REGISTERED_LETTER', 'ACCEPTED_EMAIL'];

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

function today(): string {
  return dayjs().format('YYYY-MM-DD');
}

/** Documents générables selon la nature (et le motif) du congé. */
function generatableDocuments(notice: Notice): { docType: DocumentType053; label: string }[] {
  switch (notice.kind) {
    case 'LANDLORD_NOTICE':
      return [
        ...(notice.reason === 'REPOSSESSION_FOR_OCCUPATION'
          ? [{ docType: 'LANDLORD_REPOSSESSION_NOTICE' as const, label: t('Congé pour reprise') }]
          : []),
        { docType: 'NON_RENEWAL_NOTICE', label: t('Notification de non-renouvellement') }
      ];
    case 'TENANT_NOTICE':
      return [{ docType: 'TENANT_NOTICE_ACKNOWLEDGMENT', label: t('Accusé de réception du préavis') }];
    case 'RENEWAL_REQUEST':
    case 'RENEWAL_RESPONSE':
      return [{ docType: 'RENEWAL_REQUEST_RESPONSE', label: t('Réponse à la demande de renouvellement') }];
    case 'TERMINATION_REQUEST':
      return [{ docType: 'TERMINATION_REQUEST_LETTER', label: t('Lettre de demande de résiliation') }];
    default:
      return [];
  }
}

// ==================== Modale d'action ====================

type ActionValues = {
  deliveryMethod?: NoticeDelivery;
  sentAt?: string;
  receivedAt?: string;
  contestedAt?: string;
  note?: string;
  reason?: string;
  effectiveDate?: string;
  openExit?: boolean;
};

const ActionModal: React.FC<{
  tenantId: string;
  action: ActionKind | null;
  notice: Notice | null;
  onClose: () => void;
  onDone: (action: ActionKind, notice: Notice, exitId: string | null) => void;
}> = ({ tenantId, action, notice, onClose, onDone }) => {
  const [form] = Form.useForm<ActionValues>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!action || !notice) return null;

  const terminating = TERMINATING_KINDS.has(notice.kind);
  const titles: Record<ActionKind, string> = {
    notify: t('Notifier le congé'),
    contest: t('Enregistrer une contestation'),
    withdraw: t('Retirer le congé'),
    effective: t('Rendre le congé effectif')
  };
  const okTexts: Record<ActionKind, string> = {
    notify: t('Notifier'),
    contest: t('Enregistrer la contestation'),
    withdraw: t('Retirer'),
    effective: t('Rendre effectif')
  };

  const initialValues: ActionValues = {
    deliveryMethod: notice.deliveryMethod ?? undefined,
    sentAt: notice.sentAt ?? today(),
    receivedAt: notice.receivedAt ?? undefined,
    contestedAt: today(),
    effectiveDate: notice.effectiveDate ?? undefined,
    openExit: true
  };

  const run = async (values: ActionValues) => {
    setBusy(true);
    setError(null);
    try {
      let updated: Notice;
      let exitId: string | null = null;
      if (action === 'notify') {
        updated = await notifyNotice(tenantId, notice.id, {
          deliveryMethod: values.deliveryMethod as NoticeDelivery,
          sentAt: values.sentAt as string,
          receivedAt: values.receivedAt ? values.receivedAt : null
        });
      } else if (action === 'contest') {
        updated = await contestNotice(tenantId, notice.id, {
          contestedAt: values.contestedAt as string,
          note: (values.note ?? '').trim()
        });
      } else if (action === 'withdraw') {
        updated = await withdrawNotice(tenantId, notice.id, { reason: (values.reason ?? '').trim() });
      } else {
        const result = await makeNoticeEffective(tenantId, notice.id, {
          ...(values.effectiveDate ? { effectiveDate: values.effectiveDate } : {}),
          ...(terminating ? { openExit: values.openExit ?? true } : {})
        });
        updated = result.notice;
        exitId = result.exitId;
      }
      onDone(action, updated, exitId);
    } catch (e) {
      setError(
        writeErrorMessage(e, t("L'action a échoué. Réessayez."), t("Vous n'avez pas le droit de modifier ce congé."))
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      title={titles[action]}
      okText={okTexts[action]}
      cancelText={t('Annuler')}
      okButtonProps={{ danger: action === 'withdraw' }}
      confirmLoading={busy}
      onCancel={() => !busy && onClose()}
      onOk={() => form.submit()}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<ActionValues> form={form} layout="vertical" preserve={false} initialValues={initialValues} onFinish={run}>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}

        {action === 'notify' && (
          <>
            <Form.Item
              name="deliveryMethod"
              label={t('Mode de remise')}
              rules={[{ required: true, message: t('Indiquez le mode de remise.') }]}
            >
              <Select
                options={(MANUAL_DELIVERIES.includes(notice.deliveryMethod as NoticeDelivery) || !notice.deliveryMethod
                  ? MANUAL_DELIVERIES
                  : [...MANUAL_DELIVERIES, notice.deliveryMethod]
                ).map(d => ({ value: d, label: noticeDeliveryLabel(d) }))}
              />
            </Form.Item>
            <Form.Item
              name="sentAt"
              label={t("Date d'envoi")}
              rules={[{ required: true, message: t("Indiquez la date d'envoi.") }]}
            >
              <Input type="date" />
            </Form.Item>
            <Form.Item
              name="receivedAt"
              label={t('Date de réception')}
              dependencies={['sentAt']}
              rules={[
                ({ getFieldValue }) => ({
                  validator: (_rule, value?: string) => {
                    const sent = getFieldValue('sentAt') as string | undefined;
                    return value && sent && value < sent
                      ? Promise.reject(new Error(t("La réception ne peut pas précéder l'envoi.")))
                      : Promise.resolve();
                  }
                })
              ]}
            >
              <Input type="date" />
            </Form.Item>
          </>
        )}

        {action === 'contest' && (
          <>
            <Form.Item
              name="contestedAt"
              label={t('Date de la contestation')}
              rules={[{ required: true, message: t('Indiquez la date de la contestation.') }]}
            >
              <Input type="date" />
            </Form.Item>
            <Form.Item
              name="note"
              label={t('Note')}
              rules={[
                { required: true, whitespace: true, message: t('Indiquez la teneur de la contestation.') },
                { max: 5000, message: t('5000 caractères au maximum.') }
              ]}
            >
              <TextArea rows={4} maxLength={5000} />
            </Form.Item>
          </>
        )}

        {action === 'withdraw' && (
          <Form.Item
            name="reason"
            label={t('Motif du retrait')}
            rules={[
              { required: true, whitespace: true, message: t('Indiquez le motif du retrait.') },
              { max: 1000, message: t('1000 caractères au maximum.') }
            ]}
          >
            <TextArea rows={3} maxLength={1000} />
          </Form.Item>
        )}

        {action === 'effective' && (
          <>
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              message={
                terminating
                  ? t(
                      'Rendre ce congé effectif résilie le bail : les échéances futures sont annulées et le prorata est calculé.'
                    )
                  : t('Rendre cette réponse effective applique le renouvellement du bail.')
              }
            />
            {notice.isLate && terminating && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 16 }}
                message={t('Ce congé est tardif : saisissez la date d’effet convenue.')}
              />
            )}
            <Form.Item
              name="effectiveDate"
              label={t("Date d'effet")}
              extra={notice.isLate ? undefined : t('Laissez vide pour retenir la date calculée.')}
              rules={
                notice.isLate && terminating ? [{ required: true, message: t("Indiquez la date d'effet.") }] : undefined
              }
            >
              <Input type="date" />
            </Form.Item>
            {terminating && (
              <Form.Item name="openExit" valuePropName="checked">
                <Checkbox>{t('Ouvrir le dossier de sortie')}</Checkbox>
              </Form.Item>
            )}
          </>
        )}
      </Form>
    </Modal>
  );
};

// ==================== Carte d'un congé ====================

const NoticeCard: React.FC<{
  tenantId: string;
  leaseId: string;
  notice: Notice;
  readOnly: boolean;
  onEdit: (notice: Notice) => void;
  onAction: (action: ActionKind, notice: Notice) => void;
  onGenerated: () => void;
}> = ({ tenantId, leaseId, notice, readOnly, onEdit, onAction, onGenerated }) => {
  const [expanded, setExpanded] = useState(false);

  const effectiveText = notice.effectiveDate
    ? formatDay(notice.effectiveDate)
    : notice.isLate
      ? t('Aucune : le bail sera reconduit')
      : '—';

  const hasDelivery = Boolean(notice.deliveryMethod || notice.sentAt || notice.receivedAt);
  const status = notice.status;
  const canWithdraw = status === 'DRAFT' || status === 'NOTIFIED' || status === 'CONTESTED';
  const documents = generatableDocuments(notice);

  return (
    <Card
      size="small"
      style={{ marginBottom: 'var(--space-3)' }}
      data-testid={`notice-${notice.id}`}
      title={
        <Space size={[8, 4]} wrap>
          <Text strong>{noticeKindLabel(notice.kind)}</Text>
          <Tag color={noticeStatusColor(status)}>{noticeStatusLabel(status)}</Tag>
          {notice.isLate && <Tag color="red">{t('Tardif')}</Tag>}
        </Space>
      }
      extra={
        <Button type="link" size="small" aria-expanded={expanded} onClick={() => setExpanded(v => !v)}>
          {expanded ? t('Masquer le détail') : t('Afficher le détail')}
        </Button>
      }
    >
      <Space orientation="vertical" size="small" style={{ width: '100%' }}>
        <div>
          <Text type="secondary">{t('Motif')} : </Text>
          {notice.reason ? noticeReasonLabel(notice.reason) : '—'}
        </div>
        <div>
          <Text type="secondary">{t("Date d'effet retenue")} : </Text>
          {effectiveText}
          {notice.requestedEffectiveDate && (
            <Text type="secondary">
              {' '}
              ({t('demandée pour le {{date}}', { date: formatDay(notice.requestedEffectiveDate) })})
            </Text>
          )}
        </div>
        <div>
          <Text type="secondary">{t('Remise')} : </Text>
          {hasDelivery ? (
            <>
              {noticeDeliveryLabel(notice.deliveryMethod)}
              {notice.sentAt && <> · {t('envoyé le {{date}}', { date: formatDay(notice.sentAt) })}</>}
              {notice.receivedAt && <> · {t('reçu le {{date}}', { date: formatDay(notice.receivedAt) })}</>}
            </>
          ) : (
            t('Pas encore remis')
          )}
        </div>

        {notice.warnings.map((w, index) => (
          <Alert key={`${w.code}-${index}`} type="warning" showIcon message={describeWarning(w)} />
        ))}

        {!readOnly && (
          <Space size={[8, 8]} wrap>
            {status === 'DRAFT' && (
              <>
                <Button size="small" onClick={() => onEdit(notice)}>
                  {t('Modifier')}
                </Button>
                <Button size="small" type="primary" onClick={() => onAction('notify', notice)}>
                  {t('Notifier')}
                </Button>
              </>
            )}
            {status === 'NOTIFIED' && (
              <Button size="small" onClick={() => onAction('contest', notice)}>
                {t('Enregistrer une contestation')}
              </Button>
            )}
            {(status === 'NOTIFIED' || status === 'CONTESTED') && (
              <Button size="small" type="primary" onClick={() => onAction('effective', notice)}>
                {t('Rendre effectif')}
              </Button>
            )}
            {canWithdraw && (
              <Button size="small" danger onClick={() => onAction('withdraw', notice)}>
                {t('Retirer')}
              </Button>
            )}
          </Space>
        )}

        {expanded && (
          <Space orientation="vertical" size="middle" style={{ width: '100%', marginTop: 'var(--space-2)' }}>
            <NoticeTimeline notice={notice} />
            {documents.length > 0 && (
              <Space size={[8, 8]} wrap>
                {documents.map(doc => (
                  <GenerateLeaseDocumentButton
                    key={doc.docType}
                    tenantId={tenantId}
                    leaseId={leaseId}
                    docType={doc.docType}
                    source={{ noticeId: notice.id }}
                    label={doc.label}
                    disabled={readOnly}
                    onGenerated={onGenerated}
                  />
                ))}
              </Space>
            )}
            <LeaseAttachmentsPanel
              tenantId={tenantId}
              leaseId={leaseId}
              readOnly={readOnly}
              context={{ noticeId: notice.id }}
            />
          </Space>
        )}
      </Space>
    </Card>
  );
};

// ==================== Onglet ====================

export const LeaseNoticesTab: React.FC<{ tenantId: string; leaseId: string; readOnly: boolean }> = ({
  tenantId,
  leaseId,
  readOnly
}) => {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Notice | null>(null);
  const [action, setAction] = useState<{ kind: ActionKind; notice: Notice } | null>(null);

  const listKey = queryKey(NOTICES_QUERY_ENTITY, tenantId, { leaseId });
  const { data, isPending, error, refetch } = useQuery({
    queryKey: listKey,
    queryFn: () => listLeaseNotices(tenantId, leaseId),
    staleTime: STALE_TIME.list
  });

  // Type du bail : sert aux listes de motifs de la modale. Sans réponse, la modale s'en passe.
  const { data: terms } = useQuery({
    queryKey: queryKey('lease-ending-terms', tenantId, { leaseId }),
    queryFn: () => getLeaseEndingTerms(tenantId, leaseId),
    staleTime: STALE_TIME.reference,
    retry: false
  });

  const notices = useMemo(
    () => [...(data ?? [])].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)),
    [data]
  );

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: listKey });
    // La résiliation ou le renouvellement changent le bail, ses échéances et la sortie.
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['leases', tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['lease-endings', tenantId] })
    ]);
  };

  const handleDone = (kind: ActionKind, _notice: Notice, exitId: string | null) => {
    setAction(null);
    void refresh();
    switch (kind) {
      case 'notify':
        message.success(t('Congé notifié.'));
        break;
      case 'contest':
        message.success(t('Contestation enregistrée.'));
        break;
      case 'withdraw':
        message.success(t('Congé retiré.'));
        break;
      default:
        message.success(
          exitId
            ? t("Congé rendu effectif. Le dossier de sortie est ouvert : retrouvez-le dans l'onglet Sortie.")
            : t('Congé rendu effectif.')
        );
    }
  };

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (notice: Notice) => {
    setEditing(notice);
    setFormOpen(true);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const renderBody = () => {
    if (error) {
      const status = (error as { response?: { status?: number } })?.response?.status;
      return status === 403 ? (
        <StateBlock
          variant="forbidden"
          title={t('Accès non autorisé')}
          description={t("Vous n'avez pas le droit de consulter les congés et préavis de ce bail.")}
        />
      ) : (
        <StateBlock
          variant="error"
          description={t('Impossible de charger les congés et préavis de ce bail.')}
          onRetry={() => void refetch()}
        />
      );
    }
    if (isPending) return <StateBlock variant="loading" />;
    if (notices.length === 0) {
      return (
        <StateBlock
          variant="empty"
          title={t('Aucun congé ni préavis')}
          description={t('Aucun congé ni préavis enregistré pour ce bail')}
        />
      );
    }
    return (
      <div role="list" aria-label={t('Congés et préavis')}>
        {notices.map(notice => (
          <div role="listitem" key={notice.id}>
            <NoticeCard
              tenantId={tenantId}
              leaseId={leaseId}
              notice={notice}
              readOnly={readOnly}
              onEdit={openEdit}
              onAction={(kind, n) => setAction({ kind, notice: n })}
              onGenerated={() => void refresh()}
            />
          </div>
        ))}
      </div>
    );
  };

  return (
    <div>
      {!readOnly && (
        <div style={{ marginBottom: 'var(--space-4)', textAlign: 'end' }}>
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>
            {t('Nouveau congé ou préavis')}
          </Button>
        </div>
      )}

      {renderBody()}

      {formOpen && (
        <NoticeFormModal
          open
          tenantId={tenantId}
          leaseId={leaseId}
          leaseType={terms?.leaseType}
          notice={editing}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            void refresh();
          }}
        />
      )}

      <ActionModal
        tenantId={tenantId}
        action={action?.kind ?? null}
        notice={action?.notice ?? null}
        onClose={() => setAction(null)}
        onDone={handleDone}
      />
    </div>
  );
};

export default LeaseNoticesTab;
