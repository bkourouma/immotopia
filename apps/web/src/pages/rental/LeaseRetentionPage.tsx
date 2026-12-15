import React, { useCallback, useEffect, useRef, useState } from 'react';
import { App, Button, Select, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, StateBlock } from '../../components/primitives';
import { downloadDossierZip } from '../../components/rental/lease-endings/LeaseClosureBanner';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { listRetention, type RetentionRow, type RetentionStatus } from '../../services/lease-archive-service';
import { isPermissionDenied, writeErrorMessage } from '../../utils/error-handler';
import { dateFormat } from '../../i18n/format';
import { t } from '../../i18n/t';

const PAGE_SIZE = 20;

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

export default function LeaseRetentionPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { message } = App.useApp();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canExport =
    ready &&
    (permissions === null || (permissions.has('RENTAL_LEASES_VIEW') && permissions.has('RENTAL_DOCUMENTS_VIEW')));

  const [status, setStatus] = useState<RetentionStatus>('expired');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<RetentionRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'forbidden' | 'error' | null>(null);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const current = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listRetention(tenantId, { status, page, limit: PAGE_SIZE });
      if (current !== seq.current) return;
      setRows(result.data ?? []);
      setTotal(result.pagination?.total ?? 0);
    } catch (e) {
      if (current !== seq.current) return;
      setError(isPermissionDenied(e) ? 'forbidden' : 'error');
    } finally {
      if (current === seq.current) setLoading(false);
    }
  }, [tenantId, status, page]);

  useEffect(() => {
    void load();
    return () => {
      seq.current += 1;
    };
  }, [load]);

  const handleExport = async (row: RetentionRow) => {
    if (!tenantId) return;
    setExportingId(row.lease.id);
    try {
      await downloadDossierZip(tenantId, row.lease.id, row.lease.leaseNumber);
      message.success(t('Le dossier du bail est téléchargé.'));
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t("Impossible d'exporter le dossier du bail."),
          t("Vous n'avez pas le droit d'exporter ce dossier.")
        )
      );
    } finally {
      setExportingId(null);
    }
  };

  const columns: ColumnsType<RetentionRow> = [
    {
      title: t('Bail'),
      key: 'lease',
      render: (_: unknown, row) => (
        <Link to={`/tenant/${tenantId}/rental/leases/${row.lease.id}`}>{row.lease.leaseNumber}</Link>
      )
    },
    { title: t('Bien'), key: 'property', render: (_: unknown, row) => row.lease.property?.title ?? '—' },
    { title: t('Locataire'), key: 'renter', render: (_: unknown, row) => row.lease.renter?.name ?? '—' },
    { title: t('Date de clôture'), key: 'closedAt', render: (_: unknown, row) => formatDay(row.closedAt) },
    {
      title: t('Fin de conservation'),
      key: 'retentionUntil',
      render: (_: unknown, row) => formatDay(row.retentionUntil)
    },
    {
      title: t('Suppression'),
      key: 'purgeable',
      render: (_: unknown, row) =>
        row.purgeable ? (
          <Tag>{t('Aucune purge automatique')}</Tag>
        ) : (
          <Tag color="warning">{t('Dossier contentieux ouvert')}</Tag>
        )
    },
    ...(canExport
      ? [
          {
            title: '',
            key: 'actions',
            align: 'end' as const,
            render: (_: unknown, row: RetentionRow) => (
              <Button
                size="small"
                loading={exportingId === row.lease.id}
                disabled={exportingId !== null}
                onClick={() => void handleExport(row)}
              >
                {t('Exporter le dossier')}
              </Button>
            )
          }
        ]
      : [])
  ];

  return (
    <>
      <PageHeader
        title={t('Conservation des baux')}
        subtitle={t(
          "Les baux clos sont conservés pendant la durée réglée pour l'agence, sans suppression automatique."
        )}
      />
      <Space wrap size="middle" style={{ marginBlockEnd: 16, width: '100%' }}>
        <Select<RetentionStatus>
          aria-label={t('Conservation')}
          style={{ minWidth: 220 }}
          value={status}
          onChange={value => {
            setStatus(value);
            setPage(1);
          }}
          options={[
            { value: 'expired', label: t('Conservation échue') },
            { value: 'upcoming', label: t('À venir') },
            { value: 'all', label: t('Tous') }
          ]}
        />
      </Space>

      {error === 'forbidden' ? (
        <StateBlock
          variant="forbidden"
          title={t('Accès refusé')}
          description={t("Vous n'avez pas le droit de consulter la conservation des baux.")}
        />
      ) : error ? (
        <StateBlock variant="error" onRetry={() => void load()} />
      ) : !loading && rows.length === 0 ? (
        <StateBlock
          variant="empty"
          title={t('Aucun bail à afficher')}
          description={t('Aucun bail clos ne correspond à ce filtre.')}
        />
      ) : (
        <Table<RetentionRow>
          rowKey={row => row.lease.id}
          loading={loading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: page,
            pageSize: PAGE_SIZE,
            total,
            showSizeChanger: false,
            onChange: next => setPage(next)
          }}
        />
      )}
    </>
  );
}
