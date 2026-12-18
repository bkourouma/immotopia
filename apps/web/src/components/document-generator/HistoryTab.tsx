import React, { useCallback, useMemo, useState } from 'react';
import { App, Button, Select, Space, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { MenuProps } from 'antd';
import { CloseCircleOutlined, DownloadOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ConfirmAction, DataCard, DataView, StatusTag, useConfirmAction } from '../primitives';
import { t } from '../../i18n/t';
import { entityKeyPrefix, queryKey, STALE_TIME } from '../../lib/query-keys';
import {
  downloadGeneratedDocument,
  listHistory,
  voidGeneratedDocument
} from '../../services/document-generator-service';
import type { DocumentTypeDef, GeneratedDocumentRow } from '../../types/document-generator';
import { saveBlob } from '../../utils/save-blob';
import { describeDownloadError } from '../../utils/download-error';
import { handleApiError } from '../../utils/error-handler';
import { safeFormatDate } from '../../utils/date-utils';

const { Text } = Typography;

const PAGE_SIZE_DEFAULT = 10;
const ENTITY = 'document-generator';
/** Valeur « sans filtre » du sélecteur de type (une chaîne vide n'est pas une option valable). */
const ALL_TYPES = '__all__';

export interface HistoryTabProps {
  tenantId: string;
  types: DocumentTypeDef[];
}

/**
 * Onglet « Historique » du Générateur de documents : documents déjà produits
 * par l'agence, paginés par le serveur. Un document annulé (VOID) reste
 * consultable et téléchargeable ; seule l'annulation est retirée.
 */
export function HistoryTab({ tenantId, types }: HistoryTabProps) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const confirmAction = useConfirmAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_DEFAULT);
  const [typeKey, setTypeKey] = useState<string | undefined>(undefined);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: queryKey(ENTITY, tenantId, { part: 'history', page, pageSize, typeKey }),
    queryFn: () => listHistory(tenantId, { page, pageSize, typeKey }),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const errorMessage = error ? handleApiError(error) : null;

  const typeLabel = useCallback((key: string) => types.find(type => type.key === key)?.label ?? key, [types]);

  const typeOptions = useMemo(
    () => [
      { value: ALL_TYPES, label: t('Tous les types') },
      ...types.map(type => ({ value: type.key, label: type.label }))
    ],
    [types]
  );

  const handleDownload = async (row: GeneratedDocumentRow) => {
    setDownloadingId(row.id);
    try {
      const fallbackName = `${row.number || row.title || t('document')}.${row.format}`;
      const { blob, filename } = await downloadGeneratedDocument(tenantId, row.id, fallbackName);
      saveBlob(blob, filename);
    } catch (err) {
      message.error(await describeDownloadError(err));
    } finally {
      setDownloadingId(null);
    }
  };

  // Ne relance pas l'erreur : `<ConfirmAction>` garderait sa fenêtre ouverte sur un rejet non géré.
  const handleVoid = async (row: GeneratedDocumentRow) => {
    try {
      await voidGeneratedDocument(tenantId, row.id);
      await queryClient.invalidateQueries({ queryKey: entityKeyPrefix(ENTITY, tenantId) });
      message.success(t('Le document {{number}} a été annulé.', { number: row.number }));
    } catch (err) {
      message.error(handleApiError(err));
    }
  };

  const confirmTexts = (row: GeneratedDocumentRow) => ({
    title: t('Annuler le document {{number}} ?', { number: row.number }),
    description: t(
      'Le document passera au statut « Annulé ». Il restera dans l’historique et téléchargeable, mais ne sera plus valable.'
    ),
    okText: t('Annuler le document'),
    cancelText: t('Conserver')
  });

  /** Une ligne annulée est atténuée, sans perdre en lisibilité. */
  const dim = (row: GeneratedDocumentRow, node: React.ReactNode) =>
    row.status === 'VOID' ? <span style={{ opacity: 0.6 }}>{node}</span> : node;

  const columns: ColumnsType<GeneratedDocumentRow> = [
    {
      title: t('Numéro'),
      dataIndex: 'number',
      key: 'number',
      width: 150,
      render: (_: unknown, row) =>
        dim(
          row,
          <Text strong style={{ whiteSpace: 'nowrap' }}>
            {row.number || '—'}
          </Text>
        )
    },
    {
      title: t('Type'),
      dataIndex: 'typeKey',
      key: 'typeKey',
      width: 200,
      exportValue: (row: GeneratedDocumentRow) => typeLabel(row.typeKey),
      render: (_: unknown, row) => dim(row, typeLabel(row.typeKey))
    },
    {
      title: t('Titre'),
      dataIndex: 'title',
      key: 'title',
      width: 260,
      render: (_: unknown, row) => dim(row, row.title || '—')
    },
    {
      title: t('Bien'),
      dataIndex: 'propertyLabel',
      key: 'propertyLabel',
      width: 200,
      exportValue: (row: GeneratedDocumentRow) => row.propertyLabel ?? '—',
      render: (_: unknown, row) => dim(row, row.propertyLabel || '—')
    },
    {
      title: t('Date'),
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 170,
      exportValue: (row: GeneratedDocumentRow) => safeFormatDate(row.createdAt, undefined, '—'),
      render: (_: unknown, row) =>
        dim(row, <span style={{ whiteSpace: 'nowrap' }}>{safeFormatDate(row.createdAt, undefined, '—')}</span>)
    },
    {
      title: t('Auteur'),
      dataIndex: 'createdByName',
      key: 'createdByName',
      width: 160,
      exportValue: (row: GeneratedDocumentRow) => row.createdByName ?? '—',
      render: (_: unknown, row) => dim(row, row.createdByName || '—')
    },
    {
      title: t('Statut'),
      dataIndex: 'status',
      key: 'status',
      width: 110,
      exportValue: (row: GeneratedDocumentRow) => (row.status === 'VOID' ? t('Annulé') : t('Final')),
      render: (_: unknown, row) => <StatusTag status={row.status} />
    },
    {
      title: t('Actions'),
      key: 'actions',
      width: 230,
      render: (_: unknown, row) => (
        <Space wrap={false}>
          <Button
            type="link"
            icon={<DownloadOutlined />}
            loading={downloadingId === row.id}
            aria-label={t('Télécharger le document {{number}}', { number: row.number })}
            onClick={() => handleDownload(row)}
          >
            {t('Télécharger')}
          </Button>
          {row.status !== 'VOID' && row.canVoid && (
            <ConfirmAction {...confirmTexts(row)} danger onConfirm={() => handleVoid(row)}>
              <Button
                type="link"
                danger
                icon={<CloseCircleOutlined />}
                aria-label={t('Annuler le document {{number}}', { number: row.number })}
              >
                {t('Annuler')}
              </Button>
            </ConfirmAction>
          )}
        </Space>
      )
    }
  ];

  const secondaryActions = (row: GeneratedDocumentRow): MenuProps['items'] =>
    row.status === 'VOID' || !row.canVoid
      ? undefined
      : [
          {
            key: 'void',
            label: t('Annuler'),
            icon: <CloseCircleOutlined />,
            danger: true,
            onClick: () => confirmAction({ ...confirmTexts(row), danger: true, onConfirm: () => handleVoid(row) })
          }
        ];

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      <Select
        value={typeKey ?? ALL_TYPES}
        options={typeOptions}
        showSearch
        optionFilterProp="label"
        style={{ minWidth: 240, maxWidth: '100%' }}
        aria-label={t('Filtrer par type de document')}
        onChange={value => {
          setTypeKey(value === ALL_TYPES ? undefined : value);
          setPage(1);
        }}
      />
      <DataView<GeneratedDocumentRow>
        aria-label={t('Documents générés')}
        columns={columns}
        scrollX={1480}
        items={items}
        total={total}
        page={page}
        pageSize={pageSize}
        onPageChange={(nextPage, nextSize) => {
          setPage(nextPage);
          setPageSize(nextSize);
        }}
        loading={isLoading}
        isReloading={isFetching && !isLoading}
        error={errorMessage}
        errorCause={error}
        onRetry={() => void refetch()}
        isFiltered={Boolean(typeKey)}
        onClearFilters={() => {
          setTypeKey(undefined);
          setPage(1);
        }}
        emptyDescription={t(
          'Aucun document généré pour le moment. Les documents que vous produirez depuis l’onglet « Nouveau document » apparaîtront ici.'
        )}
        export={false}
        rowKey={row => row.id}
        renderCard={row => (
          <DataCard
            title={row.title || row.number}
            aria-label={t('Document {{number}}', { number: row.number })}
            subtitle={row.number}
            status={<StatusTag status={row.status} />}
            fields={[
              { label: t('Type'), value: typeLabel(row.typeKey) },
              { label: t('Bien'), value: row.propertyLabel || '—' },
              { label: t('Date'), value: safeFormatDate(row.createdAt, undefined, '—') },
              { label: t('Auteur'), value: row.createdByName || '—' }
            ]}
            primaryAction={{
              label: t('Télécharger'),
              icon: <DownloadOutlined />,
              loading: downloadingId === row.id,
              onClick: () => void handleDownload(row)
            }}
            secondaryActions={secondaryActions(row)}
          />
        )}
      />
    </Space>
  );
}

export default HistoryTab;
