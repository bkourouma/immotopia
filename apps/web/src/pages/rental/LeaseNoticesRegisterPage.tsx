import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { DataCard, DataView, PageHeader, StateBlock } from '../../components/primitives';
import { noticeStatusColor, noticeStatusLabel } from '../../components/rental/lease-endings/NoticeTimeline';
import { noticeKindLabel } from '../../components/rental/lease-endings/NoticeFormModal';
import {
  listNotices,
  type NoticeKind,
  type NoticeRegisterParams,
  type NoticeRegisterRow,
  type NoticeRegisterSort,
  type NoticeStatus
} from '../../services/lease-notices-service';
import { useListSearch } from '../../hooks/useListSearch';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { collectAllPages } from '../../utils/table-export/collect';
import { dateFormat } from '../../i18n/format';
import { t } from '../../i18n/t';
import type { SearchCriterion } from '../../utils/list-search';

const KINDS: NoticeKind[] = [
  'LANDLORD_NOTICE',
  'TENANT_NOTICE',
  'RENEWAL_REQUEST',
  'RENEWAL_RESPONSE',
  'TERMINATION_REQUEST'
];
const STATUSES: NoticeStatus[] = ['DRAFT', 'NOTIFIED', 'CONTESTED', 'WITHDRAWN', 'EFFECTIVE'];
const SORT_FIELDS: NoticeRegisterSort[] = ['createdAt', 'requestedEffectiveDate', 'receivedAt'];

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

/** Critères déclarés à l'affichage : les libellés suivent la langue active. */
function noticeCriteria(): SearchCriterion[] {
  return [
    {
      key: 'q',
      type: 'text',
      label: t('Rechercher'),
      placeholder: t('Numéro de bail, bien, locataire…'),
      api: 'search'
    },
    {
      key: 'kind',
      type: 'multiSelect',
      label: t('Nature'),
      primary: true,
      // Transmis en liste par le service : pas de traduction automatique en texte.
      api: false,
      options: KINDS.map(value => ({ value, label: noticeKindLabel(value) }))
    },
    {
      key: 'status',
      type: 'multiSelect',
      label: t('Statut'),
      primary: true,
      api: false,
      options: STATUSES.map(value => ({ value, label: noticeStatusLabel(value) }))
    },
    { key: 'periode', type: 'dateRange', label: t('Créé entre le'), primary: true, api: ['from', 'to'] }
  ];
}

function pick<T extends string>(raw: unknown, allowed: readonly T[]): T[] {
  return Array.isArray(raw) ? (raw.filter(v => (allowed as readonly string[]).includes(v)) as T[]) : [];
}

export default function LeaseNoticesRegisterPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();

  const search = useListSearch({
    criteria: noticeCriteria(),
    defaultPageSize: 20,
    defaultSort: { field: 'createdAt', order: 'desc' },
    // Le serveur attend `sort` et `order` séparés : on les construit nous-mêmes.
    apiNames: { sort: false },
    ariaLabel: t('Rechercher dans les congés et préavis')
  });

  const sort = search.sort ?? { field: 'createdAt', order: 'desc' as const };
  const sortField: NoticeRegisterSort = (SORT_FIELDS as string[]).includes(sort.field)
    ? (sort.field as NoticeRegisterSort)
    : 'createdAt';

  const kind = pick(search.values.kind, KINDS);
  const status = pick(search.values.status, STATUSES);
  const filterParams: NoticeRegisterParams = {
    ...(kind.length ? { kind } : {}),
    ...(status.length ? { status } : {}),
    ...(search.filterParams.search ? { search: String(search.filterParams.search) } : {}),
    ...(search.filterParams.from ? { from: String(search.filterParams.from) } : {}),
    ...(search.filterParams.to ? { to: String(search.filterParams.to) } : {}),
    sort: sortField,
    order: sort.order
  };
  const params: NoticeRegisterParams = { ...filterParams, page: search.page, limit: search.pageSize };

  const { data, isPending, isFetching, error, refetch } = useQuery({
    queryKey: queryKey('lease-notices-register', tenantId, params as Record<string, unknown>),
    queryFn: () => listNotices(tenantId as string, params),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  if (!tenantId) {
    return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;
  }

  const rows = data?.data ?? [];
  const total = data?.pagination?.total ?? 0;
  const leaseUrl = (row: NoticeRegisterRow) => `/tenant/${tenantId}/rental/leases/${row.leaseId}?onglet=notices`;
  // La colonne triable affiche la date demandée, celle que le serveur trie (`requestedEffectiveDate`).
  const requestedText = (row: NoticeRegisterRow) => formatDay(row.requestedEffectiveDate);
  // Date retenue : absente pour un congé tardif (« Aucune »), sinon « — ».
  const retainedText = (row: NoticeRegisterRow) =>
    row.effectiveDate ? formatDay(row.effectiveDate) : row.isLate ? t('Aucune') : '—';

  const columns: ColumnsType<NoticeRegisterRow> = [
    {
      title: t('Bail'),
      key: 'lease',
      render: (_, row) => <Link to={leaseUrl(row)}>{row.lease.leaseNumber}</Link>
    },
    { title: t('Bien'), key: 'property', render: (_, row) => row.lease.property.title },
    { title: t('Locataire'), key: 'renter', render: (_, row) => row.lease.renter.name },
    { title: t('Nature'), key: 'kind', render: (_, row) => noticeKindLabel(row.kind) },
    {
      title: t('Statut'),
      key: 'status',
      render: (_, row) => <Tag color={noticeStatusColor(row.status)}>{noticeStatusLabel(row.status)}</Tag>
    },
    {
      title: t("Date d'effet demandée"),
      key: 'requestedEffectiveDate',
      sorter: true,
      render: (_, row) => requestedText(row)
    },
    { title: t("Date d'effet retenue"), key: 'effectiveDate', render: (_, row) => retainedText(row) },
    {
      title: t('Tardif'),
      key: 'isLate',
      render: (_, row) => (row.isLate ? <Tag color="red">{t('Tardif')}</Tag> : t('Non'))
    },
    { title: t('Reçu le'), key: 'receivedAt', sorter: true, render: (_, row) => formatDay(row.receivedAt) },
    { title: t('Créé le'), key: 'createdAt', sorter: true, render: (_, row) => formatDay(row.createdAt) },
    { title: t('Pièces'), key: 'documentsCount', align: 'end', render: (_, row) => row.documentsCount }
  ];

  return (
    <>
      <PageHeader
        title={t('Congés et préavis')}
        subtitle={t("Registre des congés, préavis et demandes de renouvellement de l'agence")}
      />
      <DataView<NoticeRegisterRow>
        items={rows}
        total={total}
        search={search.searchProps}
        {...search.dataViewProps}
        export={{
          filename: t('Congés et préavis'),
          fetchAll: () =>
            collectAllPages<NoticeRegisterRow>(async (page, limit) => {
              const result = await listNotices(tenantId, { ...filterParams, page, limit });
              return { items: result.data, total: result.pagination.total };
            })
        }}
        loading={isPending}
        isReloading={isFetching && !isPending}
        error={error ? t('Impossible de charger les congés et préavis.') : null}
        errorCause={error}
        onRetry={() => void refetch()}
        emptyDescription={t('Aucun congé ni préavis enregistré.')}
        columns={columns}
        rowKey={row => row.id}
        aria-label={t('Congés et préavis')}
        renderCard={row => (
          <DataCard
            title={row.lease.leaseNumber}
            subtitle={`${row.lease.property.title} · ${row.lease.renter.name}`}
            aria-label={`${t('Congé')} ${row.lease.leaseNumber}`}
            status={<Tag color={noticeStatusColor(row.status)}>{noticeStatusLabel(row.status)}</Tag>}
            fields={[
              { label: t('Nature'), value: noticeKindLabel(row.kind) },
              { label: t("Date d'effet demandée"), value: requestedText(row) },
              { label: t("Date d'effet retenue"), value: retainedText(row) },
              ...(row.isLate ? [{ label: t('Tardif'), value: <Tag color="red">{t('Tardif')}</Tag> }] : []),
              { label: t('Reçu le'), value: formatDay(row.receivedAt) },
              { label: t('Pièces'), value: row.documentsCount }
            ]}
            onOpen={() => navigate(leaseUrl(row))}
            primaryAction={{ label: t('Ouvrir le bail'), onClick: () => navigate(leaseUrl(row)) }}
          />
        )}
      />
    </>
  );
}
