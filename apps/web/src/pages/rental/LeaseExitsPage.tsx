import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, Select, Space, Switch, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader, StateBlock, StatusTag } from '../../components/primitives';
import {
  EXIT_STEP_CODES,
  depositCountdown,
  exitReasonLabel,
  exitStatusInfo,
  exitStepLabel
} from '../../components/rental/lease-endings/LeaseExitTab';
import {
  listExits,
  type ExitStatus,
  type ExitStepCode,
  type LeaseExitListRow
} from '../../services/lease-exit-service';
import { isPermissionDenied } from '../../utils/error-handler';
import { dateFormat } from '../../i18n/format';
import { t } from '../../i18n/t';

const { Text } = Typography;

const PAGE_SIZE = 20;
const STATUSES: readonly ExitStatus[] = ['OPEN', 'COMPLETED', 'CANCELED'];

/** Première étape ni faite ni sans objet ; `null` quand toutes le sont. */
export function currentStepCode(steps: LeaseExitListRow['steps']): ExitStepCode | null {
  const ordered = [...steps].sort((a, b) => a.position - b.position);
  const found = ordered.find(s => s.status !== 'DONE' && s.status !== 'NOT_APPLICABLE');
  return found ? found.code : null;
}

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

export default function LeaseExitsPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();

  const [statuses, setStatuses] = useState<ExitStatus[]>(['OPEN']);
  const [step, setStep] = useState<ExitStepCode | undefined>(undefined);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [rows, setRows] = useState<LeaseExitListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<'forbidden' | 'error' | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const current = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listExits(tenantId, {
        status: statuses,
        step,
        depositOverdue: overdueOnly ? true : undefined,
        search: search.trim() ? search.trim() : undefined,
        page,
        limit: PAGE_SIZE
      });
      if (current !== seq.current) return;
      setRows(result.data ?? []);
      setTotal(result.pagination?.total ?? 0);
    } catch (e) {
      if (current !== seq.current) return;
      setError(isPermissionDenied(e) ? 'forbidden' : 'error');
    } finally {
      if (current === seq.current) setLoading(false);
    }
  }, [tenantId, statuses, step, overdueOnly, search, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const open = (row: LeaseExitListRow) => navigate(`/tenant/${tenantId}/rental/leases/${row.lease.id}?onglet=exit`);

  const columns: ColumnsType<LeaseExitListRow> = [
    {
      title: t('Bail'),
      key: 'lease',
      render: (_: unknown, row) => (
        <Space direction="vertical" size={0}>
          <Text strong>{row.lease.leaseNumber}</Text>
          <Text type="secondary">{exitReasonLabel(row.reason)}</Text>
        </Space>
      )
    },
    { title: t('Bien'), key: 'property', render: (_: unknown, row) => row.lease.property?.title ?? '—' },
    { title: t('Locataire'), key: 'renter', render: (_: unknown, row) => row.lease.renter?.name ?? '—' },
    {
      title: t('Étape courante'),
      key: 'step',
      render: (_: unknown, row) => {
        const code = currentStepCode(row.steps);
        return code ? exitStepLabel(code) : '—';
      }
    },
    { title: t('Remise des clés'), key: 'keys', render: (_: unknown, row) => formatDay(row.keysReturnedAt) },
    {
      title: t('Restitution du dépôt'),
      key: 'deadline',
      render: (_: unknown, row) => {
        const depositStep = row.steps.find(s => s.code === 'DEPOSIT_REFUND');
        const settled = depositStep?.status === 'DONE' || depositStep?.status === 'NOT_APPLICABLE';
        const countdown = row.status === 'OPEN' && !settled ? depositCountdown(row.depositRefundDaysLeft) : null;
        return (
          <Space size="small" wrap>
            <span>{formatDay(row.depositRefundDeadline)}</span>
            {countdown && <StatusTag status="DEPOSIT_DEADLINE" tone={countdown.tone} label={countdown.text} />}
          </Space>
        );
      }
    },
    {
      title: t('État'),
      key: 'status',
      render: (_: unknown, row) => {
        const info = exitStatusInfo(row.status);
        return <StatusTag status={`EXIT_${row.status}`} tone={info.tone} label={info.label} />;
      }
    },
    {
      title: '',
      key: 'actions',
      align: 'end',
      render: (_: unknown, row) => (
        <Button
          size="small"
          onClick={event => {
            event.stopPropagation();
            open(row);
          }}
        >
          {t('Ouvrir')}
        </Button>
      )
    }
  ];

  const filtered =
    statuses.length !== 1 || statuses[0] !== 'OPEN' || step !== undefined || overdueOnly || search !== '';

  return (
    <>
      <PageHeader
        title={t('Sorties')}
        subtitle={t("Dossiers de sortie des locataires, de l'annonce du départ à l'attestation de fin de bail")}
      />
      <Space wrap size="middle" style={{ marginBlockEnd: 16, width: '100%' }}>
        <Select<ExitStatus[]>
          mode="multiple"
          aria-label={t('État')}
          style={{ minWidth: 220 }}
          placeholder={t('État')}
          value={statuses}
          onChange={value => {
            setStatuses(value);
            setPage(1);
          }}
          options={STATUSES.map(s => ({ value: s, label: exitStatusInfo(s).label }))}
        />
        <Select<ExitStepCode>
          allowClear
          aria-label={t('Étape courante')}
          style={{ minWidth: 240 }}
          placeholder={t('Étape courante')}
          value={step}
          onChange={value => {
            setStep(value);
            setPage(1);
          }}
          options={EXIT_STEP_CODES.map(c => ({ value: c, label: exitStepLabel(c) }))}
        />
        <Space size="small">
          <Switch
            id="exits-overdue"
            checked={overdueOnly}
            onChange={checked => {
              setOverdueOnly(checked);
              setPage(1);
            }}
          />
          <label htmlFor="exits-overdue">{t('Restitution du dépôt en retard')}</label>
        </Space>
        <Input.Search
          allowClear
          style={{ minWidth: 260 }}
          placeholder={t('N° de bail, bien ou locataire')}
          aria-label={t('Rechercher')}
          value={searchInput}
          onChange={e => {
            setSearchInput(e.target.value);
            if (e.target.value === '') {
              setSearch('');
              setPage(1);
            }
          }}
          onSearch={value => {
            setSearch(value);
            setPage(1);
          }}
        />
      </Space>

      {error === 'forbidden' ? (
        <StateBlock
          variant="forbidden"
          title={t('Accès refusé')}
          description={t("Vous n'avez pas le droit de consulter les sorties.")}
        />
      ) : error ? (
        <StateBlock variant="error" onRetry={() => void load()} />
      ) : !loading && rows.length === 0 ? (
        <StateBlock
          variant={filtered ? 'no-results' : 'empty'}
          title={filtered ? undefined : t('Aucune sortie en cours')}
          description={filtered ? undefined : t("Les sorties s'ouvrent depuis la fiche d'un bail.")}
        />
      ) : (
        <Table<LeaseExitListRow>
          rowKey="id"
          loading={loading}
          columns={columns}
          dataSource={rows}
          scroll={{ x: 'max-content' }}
          onRow={row => ({ onClick: () => open(row), style: { cursor: 'pointer' } })}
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
