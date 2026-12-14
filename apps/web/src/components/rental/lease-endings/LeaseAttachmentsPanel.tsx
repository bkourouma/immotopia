import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App, Button, Checkbox, Form, Input, Modal, Radio, Select, Space, Table, Tag, Tooltip, Alert } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { StateBlock } from '../../primitives';
import {
  downloadLeaseAttachment,
  listLeaseAttachments,
  updateLeaseAttachment,
  type AttachmentCategory,
  type DocumentRef
} from '../../../services/lease-attachments-service';
import type { Pagination } from '../../../services/lease-endings-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import {
  AttachmentUploadModal,
  ATTACHMENT_CATEGORIES,
  attachmentCategoryLabel,
  type AttachmentContext
} from './AttachmentUploadModal';

export interface LeaseAttachmentsPanelProps {
  tenantId: string;
  leaseId: string;
  readOnly: boolean;
  /** Filtre sur noticeId / exitId / legalCaseId ; sert aussi de rattachement au dépôt. */
  context?: AttachmentContext;
}

type OriginFilter = 'ALL' | 'GENERATED' | 'UPLOADED';
type LoadError = { kind: 'forbidden' | 'error'; message: string };

const PAGE_SIZE = 20;

function formatSize(bytes: number | null): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} ${t('o')}`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ${t('Ko')}`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ${t('Mo')}`;
}

function formatDay(value: string | null, format: 'short' | 'dateTime' = 'short'): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat(format)) : '—';
}

/** Enregistre un Blob sous un nom de fichier, sans route navigateur ni chemin disque. */
function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

type EditValues = {
  title: string;
  category: AttachmentCategory;
  visibleToTenant: boolean;
  visibleToOwner: boolean;
};

const EditModal: React.FC<{
  tenantId: string;
  leaseId: string;
  doc: DocumentRef | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ tenantId, leaseId, doc, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<EditValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
  }, [doc?.id]);

  const handleFinish = async (values: EditValues) => {
    if (!doc) return;
    setSaving(true);
    setError(null);
    try {
      await updateLeaseAttachment(tenantId, leaseId, doc.id, {
        title: values.title.trim(),
        category: values.category,
        visibleToTenant: Boolean(values.visibleToTenant),
        visibleToOwner: Boolean(values.visibleToOwner)
      });
      message.success(t('Pièce modifiée.'));
      onSaved();
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t('Une erreur est survenue lors de la modification de la pièce.'),
          t("Vous n'avez pas le droit de modifier cette pièce.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={doc !== null}
      title={t('Modifier la pièce')}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
    >
      {doc && (
        <Form<EditValues>
          form={form}
          layout="vertical"
          preserve={false}
          onFinish={handleFinish}
          initialValues={{
            title: doc.title ?? '',
            category: doc.category ?? 'OTHER',
            visibleToTenant: doc.visibleToTenant,
            visibleToOwner: doc.visibleToOwner
          }}
        >
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
          <Form.Item
            name="category"
            label={t('Catégorie')}
            rules={[{ required: true, message: t('Choisissez une catégorie.') }]}
          >
            <Select options={ATTACHMENT_CATEGORIES.map(value => ({ value, label: attachmentCategoryLabel(value) }))} />
          </Form.Item>
          <Form.Item
            name="title"
            label={t('Titre')}
            rules={[
              { required: true, whitespace: true, message: t('Saisissez un titre.') },
              { max: 200, message: t('200 caractères au maximum.') }
            ]}
          >
            <Input maxLength={200} />
          </Form.Item>
          <Form.Item name="visibleToTenant" valuePropName="checked" style={{ marginBottom: 4 }}>
            <Checkbox>{t('Visible par le locataire')}</Checkbox>
          </Form.Item>
          <Form.Item name="visibleToOwner" valuePropName="checked">
            <Checkbox>{t('Visible par le propriétaire')}</Checkbox>
          </Form.Item>
        </Form>
      )}
    </Modal>
  );
};

export const LeaseAttachmentsPanel: React.FC<LeaseAttachmentsPanelProps> = ({
  tenantId,
  leaseId,
  readOnly,
  context
}) => {
  const { message } = App.useApp();
  const [items, setItems] = useState<DocumentRef[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [origin, setOrigin] = useState<OriginFilter>('ALL');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentRef | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const noticeId = context?.noticeId;
  const exitId = context?.exitId;
  const legalCaseId = context?.legalCaseId;

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await listLeaseAttachments(tenantId, leaseId, {
        origin,
        page,
        limit: PAGE_SIZE,
        ...(noticeId ? { noticeId } : {}),
        ...(exitId ? { exitId } : {}),
        ...(legalCaseId ? { legalCaseId } : {})
      });
      if (seq !== requestSeq.current) return;
      setItems(result.data);
      setPagination(result.pagination);
    } catch (e) {
      if (seq !== requestSeq.current) return;
      const status = (e as { response?: { status?: number } })?.response?.status;
      setLoadError(
        status === 403 || status === 404
          ? { kind: 'forbidden', message: t("Vous n'avez pas accès aux pièces de ce bail.") }
          : { kind: 'error', message: t('Impossible de charger les pièces de ce bail.') }
      );
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, [tenantId, leaseId, origin, page, noticeId, exitId, legalCaseId]);

  useEffect(() => {
    void load();
    return () => {
      // Invalide une réponse tardive après démontage ou changement de filtre.
      requestSeq.current++;
    };
  }, [load]);

  const handleDownload = async (doc: DocumentRef) => {
    setDownloadingId(doc.id);
    try {
      const blob = await downloadLeaseAttachment(tenantId, leaseId, doc.id);
      saveBlob(blob, doc.originalFilename ?? doc.title ?? t('document'));
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t('Le téléchargement a échoué.'),
          t("Vous n'avez pas le droit de télécharger cette pièce.")
        )
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const columns: ColumnsType<DocumentRef> = [
    {
      title: t('Origine'),
      dataIndex: 'origin',
      render: (value: DocumentRef['origin']) =>
        value === 'GENERATED' ? <Tag color="blue">{t('Généré')}</Tag> : <Tag>{t('Déposé')}</Tag>
    },
    {
      title: t('Catégorie'),
      dataIndex: 'category',
      render: (value: AttachmentCategory | null) => attachmentCategoryLabel(value)
    },
    {
      title: t('Titre'),
      dataIndex: 'title',
      render: (value: string | null, doc) => value ?? doc.originalFilename ?? doc.documentNumber ?? '—'
    },
    { title: t('Date du document'), dataIndex: 'documentDate', render: (v: string | null) => formatDay(v) },
    { title: t('Taille'), dataIndex: 'sizeBytes', render: (v: number | null) => formatSize(v) },
    {
      title: t('Empreinte'),
      dataIndex: 'fileHash',
      render: (v: string | null) =>
        v ? (
          <Tooltip title={v}>
            <code>{v.slice(0, 8)}</code>
          </Tooltip>
        ) : (
          '—'
        )
    },
    { title: t('Déposé par'), dataIndex: 'createdBy', render: (v: DocumentRef['createdBy']) => v?.fullName ?? '—' },
    { title: t('Date de dépôt'), dataIndex: 'createdAt', render: (v: string) => formatDay(v, 'dateTime') },
    {
      title: t('Visibilité'),
      key: 'visibility',
      render: (_: unknown, doc) => (
        <Space size={4} wrap>
          {doc.visibleToTenant && <Tag color="green">{t('Locataire')}</Tag>}
          {doc.visibleToOwner && <Tag color="green">{t('Propriétaire')}</Tag>}
          {!doc.visibleToTenant && !doc.visibleToOwner && <Tag>{t('Interne')}</Tag>}
        </Space>
      )
    },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_: unknown, doc) => (
        <Space size="small">
          <Button size="small" loading={downloadingId === doc.id} onClick={() => handleDownload(doc)}>
            {t('Télécharger')}
          </Button>
          {!readOnly && doc.origin === 'UPLOADED' && (
            <Button size="small" onClick={() => setEditing(doc)}>
              {t('Modifier')}
            </Button>
          )}
        </Space>
      )
    }
  ];

  const onOriginChange = (value: OriginFilter) => {
    setOrigin(value);
    setPage(1);
  };

  const renderBody = () => {
    if (loadError) {
      return (
        <StateBlock
          variant={loadError.kind === 'forbidden' ? 'forbidden' : 'error'}
          title={loadError.kind === 'forbidden' ? t('Accès non autorisé') : undefined}
          description={loadError.message}
          onRetry={loadError.kind === 'error' ? () => void load() : undefined}
        />
      );
    }
    if (loading && items.length === 0) return <StateBlock variant="loading" />;
    if (!loading && items.length === 0) {
      return (
        <StateBlock
          variant={origin === 'ALL' ? 'empty' : 'no-results'}
          title={origin === 'ALL' ? t('Aucune pièce') : undefined}
          description={origin === 'ALL' ? t("Aucune pièce n'a encore été générée ou déposée pour ce bail.") : undefined}
        />
      );
    }
    return (
      <Table<DocumentRef>
        rowKey="id"
        size="small"
        columns={columns}
        dataSource={items}
        loading={loading}
        scroll={{ x: 'max-content' }}
        pagination={{
          current: pagination.page,
          pageSize: pagination.limit,
          total: pagination.total,
          showSizeChanger: false,
          onChange: next => setPage(next)
        }}
      />
    );
  };

  return (
    <div>
      <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'space-between' }} wrap>
        <Radio.Group
          aria-label={t('Origine')}
          value={origin}
          onChange={e => onOriginChange(e.target.value as OriginFilter)}
          optionType="button"
          options={[
            { value: 'ALL', label: t('Tous') },
            { value: 'GENERATED', label: t('Générés') },
            { value: 'UPLOADED', label: t('Déposés') }
          ]}
        />
        {!readOnly && (
          <Button type="primary" onClick={() => setUploadOpen(true)}>
            {t('Déposer une pièce')}
          </Button>
        )}
      </Space>

      {renderBody()}

      {!readOnly && (
        <>
          <AttachmentUploadModal
            open={uploadOpen}
            tenantId={tenantId}
            leaseId={leaseId}
            context={context}
            onClose={() => setUploadOpen(false)}
            onUploaded={() => {
              setUploadOpen(false);
              if (page !== 1) setPage(1);
              else void load();
            }}
          />
          <EditModal
            tenantId={tenantId}
            leaseId={leaseId}
            doc={editing}
            onClose={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              void load();
            }}
          />
        </>
      )}
    </div>
  );
};

export default LeaseAttachmentsPanel;
