import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Alert, App, Button, Checkbox, Dropdown, Input, Select, Space, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { SortOrder } from 'antd/es/table/interface';
import { MoreOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  bulkUpdateLeaseEndingTerms,
  getLeaseEndings,
  type BulkEndingTermsInput,
  type ExpectedAction,
  type LeaseEndingCounterKey,
  type LeaseEndingPeriod,
  type LeaseEndingRow,
  type LeaseEndingSort,
  type LeaseEndingsParams,
  type LeaseSituation,
  type LeaseType,
  type RenewalMode
} from '../../services/lease-endings-service';
import {
  bulkGenerateLeaseEndingDocuments,
  type BulkGenerateResult
} from '../../services/lease-ending-documents-service';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { useListParams } from '../../hooks/useListParams';
import { collectAllPages } from '../../utils/table-export/collect';
import { handleApiError } from '../../utils/error-handler';
import { entityKeyPrefix, queryKey, STALE_TIME } from '../../lib/query-keys';
import { DataCard, DataView, MoneyValue, PageHeader, StateBlock, StatusTag } from '../../components/primitives';
import type { StatusTone } from '../../components/primitives';
import {
  BULK_MAX_LEASES,
  BulkRenewalModeModal,
  bulkLimitMessage
} from '../../components/rental/lease-endings/BulkRenewalModeModal';
import {
  BULK_DOCUMENTS_MAX_LEASES,
  bulkDocumentsLimitMessage,
  counterLabel,
  situationLabel
} from '../../components/rental/lease-endings/lease-ending-labels';
import { BulkNoticesResultModal } from '../../components/rental/lease-endings/BulkNoticesResultModal';
import { LEASE_TAB_PARAM } from './lease-detail-tabs';
import { listContacts } from '../../services/crm-service';
import { listProperties } from '../../services/property-service';
import { listAssignableMembers } from '../../services/membership-service';
import { contactDisplayName } from '../../utils/contact-display';
import { localizedList, localizedRecord } from '../../i18n/localized';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';

/**
 * Fins de bail (spec 053, partie B) : le tableau de pilotage des échéances.
 *
 * Les filtres, le tri et la page vivent dans l'URL (`useListParams`) ; les
 * filtres multiples y sont écrits en liste séparée par des virgules. Le serveur
 * filtre, trie et pagine ; l'export rejoue la liste page par page avec les
 * MÊMES paramètres que l'écran.
 */

const FILTER_KEYS = [
  'period',
  'from',
  'to',
  'counter',
  'renewalMode',
  'leaseType',
  'situation',
  'ownerClientId',
  'propertyId',
  'managerUserId',
  'search'
] as const;
type FilterKey = (typeof FILTER_KEYS)[number];
type Filters = Record<FilterKey, string>;

const DEFAULT_PERIOD: LeaseEndingPeriod = '90d';
const DEFAULT_PAGE_SIZE = 20;

const PERIODS = localizedList(() => [
  { value: '30d', label: t('30 jours') },
  { value: '60d', label: t('60 jours') },
  { value: '90d', label: t('90 jours') },
  { value: 'current_quarter', label: t('Trimestre en cours') },
  { value: 'next_quarter', label: t('Trimestre suivant') },
  { value: 'current_year', label: t('Année') },
  { value: 'custom', label: t('Dates libres') }
]);

const COUNTER_KEYS: LeaseEndingCounterKey[] = [
  'overdue',
  'actionRequired',
  'tacitRenewalPlanned',
  'noticesInProgress',
  'exitsInProgress',
  'inLitigation'
];

const RENEWAL_VALUES = ['TACIT', 'EXPRESS_AGREEMENT', 'NON_RENEWABLE', 'UNSET'] as const;
const TYPE_VALUES = ['HABITATION', 'PROFESSIONAL', 'OTHER'] as const;
const SITUATION_VALUES: LeaseSituation[] = [
  'UPCOMING',
  'TACIT_RENEWAL_PLANNED',
  'NOTICE_IN_PROGRESS',
  'OVERDUE',
  'ENDED',
  'HOLDING_OVER',
  'EXIT_IN_PROGRESS',
  'IN_LITIGATION',
  'CLOSED',
  'OPEN_ENDED'
];

const RENEWAL_LABELS = localizedRecord(() => ({
  TACIT: t('Tacite'),
  EXPRESS_AGREEMENT: t('Sur accord exprès'),
  NON_RENEWABLE: t('Non renouvelable'),
  UNSET: t('À préciser')
}));

const TYPE_LABELS = localizedRecord(() => ({
  HABITATION: t('Habitation'),
  PROFESSIONAL: t('Professionnel'),
  OTHER: t('Autre')
}));

const SITUATION_TONES: Record<LeaseSituation, StatusTone> = {
  UPCOMING: 'neutral',
  TACIT_RENEWAL_PLANNED: 'info',
  NOTICE_IN_PROGRESS: 'warning',
  OVERDUE: 'danger',
  ENDED: 'neutral',
  HOLDING_OVER: 'danger',
  EXIT_IN_PROGRESS: 'warning',
  IN_LITIGATION: 'danger',
  CLOSED: 'neutral',
  OPEN_ENDED: 'neutral'
};

// ---------------------------------------------------------------- utilitaires

/** Jour AAAA-MM-JJ affiché sans décalage de fuseau. */
function formatDay(day: string | null | undefined): string {
  if (!day) return '—';
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString(activeLocale(), { timeZone: 'UTC' });
}

function splitCsv<T extends string>(value: string | undefined, allowed: readonly T[]): T[] {
  if (!value) return [];
  const wanted = new Set(value.split(','));
  // Ordre canonique : l'URL et la requête restent stables quel que soit l'ordre de clic.
  return allowed.filter(item => wanted.has(item));
}

const EXPECTED_WITH_DATE: Partial<Record<ExpectedAction['code'], (date: string) => string>> = {
  NOTIFY_NOTICE_BEFORE: date => t('Notifier le congé avant le {{date}}', { date }),
  WILL_BE_RENEWED_ON: date => t('Sera reconduit le {{date}}', { date }),
  AWAIT_RENEWAL_REQUEST: date => t('Demande de renouvellement attendue du preneur avant le {{date}}', { date }),
  ANSWER_RENEWAL_REQUEST: date => t('Répondre à la demande avant le {{date}}', { date })
};

function expectedActionLabel(action: ExpectedAction): string {
  const withDate = EXPECTED_WITH_DATE[action.code];
  if (withDate) return action.deadline ? withDate(formatDay(action.deadline)) : withDate('—');
  switch (action.code) {
    case 'DECIDE_RENEW_OR_NOTICE':
      return t('Décider : renouveler ou donner congé');
    case 'ORGANIZE_EXIT':
      return t('Organiser la sortie');
    case 'REGULARIZE':
      return t('Régulariser');
    case 'QUALIFY_RENEWAL':
      return t('Reconduction à préciser');
    default:
      return '—';
  }
}

function renewalLabel(mode: RenewalMode | null): string {
  return RENEWAL_LABELS[mode ?? 'UNSET'];
}

function daysText(days: number | null): string {
  if (days === null) return '—';
  if (days < 0) return t('{{count}} jours de retard', { count: Math.abs(days) });
  return String(days);
}

function errorMessage(error: unknown): string {
  const status =
    (error as { response?: { status?: number }; statusCode?: number } | null)?.response?.status ??
    (error as { statusCode?: number } | null)?.statusCode;
  // Le 400 « Réduisez la période ou ajoutez un filtre. » est affiché tel que le serveur le dit.
  if (status !== 400) return t('Impossible de charger les fins de bail.');
  const fromServer = (error as { response?: { data?: { message?: unknown } } } | null)?.response?.data?.message;
  return typeof fromServer === 'string' && fromServer ? fromServer : handleApiError(error);
}

// ------------------------------------------------------------- sous-composants

interface CounterBarProps {
  counters: Record<LeaseEndingCounterKey, number> | undefined;
  active: string | undefined;
  onToggle: (key: LeaseEndingCounterKey) => void;
}

const CounterBar: React.FC<CounterBarProps> = ({ counters, active, onToggle }) => (
  <div
    role="group"
    aria-label={t('Compteurs')}
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
      gap: 'var(--space-3)',
      marginBottom: 'var(--space-4)'
    }}
  >
    {COUNTER_KEYS.map(key => {
      const label = counterLabel(key);
      const pressed = active === key;
      return (
        <button
          key={key}
          type="button"
          aria-pressed={pressed}
          onClick={() => onToggle(key)}
          style={{
            textAlign: 'start',
            cursor: 'pointer',
            padding: 'var(--space-3)',
            borderRadius: 'var(--radius-md, 8px)',
            border: pressed ? '2px solid var(--color-primary)' : '1px solid var(--border-subtle)',
            background: pressed ? 'var(--color-primary-bg)' : 'var(--surface-raised, transparent)',
            color: 'var(--text-primary)'
          }}
        >
          <span style={{ display: 'block', fontSize: 'var(--font-size-sm)' }}>{label}</span>
          <strong style={{ fontSize: 'var(--font-size-xl, 24px)' }}>{counters ? counters[key] : '—'}</strong>
        </button>
      );
    })}
  </div>
);

interface RemoteOption {
  value: string;
  label: string;
}

interface RemoteFilterSelectProps {
  label: string;
  value: string | undefined;
  /** Charge une liste bornée ; `query` est la recherche saisie (vide au départ). */
  load: (query: string) => Promise<RemoteOption[]>;
  /** Vrai : le serveur filtre selon la saisie ; faux : la liste est filtrée sur place. */
  remote: boolean;
  onChange: (value: string | undefined) => void;
}

/** Sélecteur avec recherche ; effacer la valeur revient à « Tous » (aucun id n'est envoyé). */
const RemoteFilterSelect: React.FC<RemoteFilterSelectProps> = ({ label, value, load, remote, onChange }) => {
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<RemoteOption[]>([]);
  const [labels, setLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () => {
        load(remote ? query.trim() : '')
          .then(found => {
            if (cancelled) return;
            setOptions(found);
            setLabels(previous => ({ ...previous, ...Object.fromEntries(found.map(o => [o.value, o.label])) }));
          })
          .catch(() => {
            if (!cancelled) setOptions([]);
          });
      },
      query ? 300 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [load, remote, query]);

  // La valeur choisie reste affichable même quand la recherche ne la renvoie plus.
  const shown =
    value && !options.some(option => option.value === value)
      ? [{ value, label: labels[value] ?? value }, ...options]
      : options;

  return (
    <Select
      showSearch
      allowClear
      aria-label={label}
      placeholder={label}
      style={{ minWidth: 220 }}
      value={value || undefined}
      options={shown}
      filterOption={
        remote
          ? false
          : (input, option) =>
              String(option?.label ?? '')
                .toLowerCase()
                .includes(input.toLowerCase())
      }
      onSearch={remote ? setQuery : undefined}
      onChange={next => onChange(next ? String(next) : undefined)}
      onOpenChange={open => {
        if (!open) setQuery('');
      }}
    />
  );
};

const SELECT_LIMIT = 50;

const loadOwners =
  (tenantId: string) =>
  async (search: string): Promise<RemoteOption[]> => {
    const response = await listContacts(tenantId, {
      role: ['PROPRIETAIRE'],
      search: search || undefined,
      limit: SELECT_LIMIT
    });
    return (response.contacts ?? []).map(contact => ({ value: contact.id, label: contactDisplayName(contact) }));
  };

const loadProperties =
  (tenantId: string) =>
  async (search: string): Promise<RemoteOption[]> => {
    const response = await listProperties(tenantId, { q: search || undefined, limit: SELECT_LIMIT });
    return (response.properties ?? []).map(property => ({
      value: property.id,
      label: property.title?.trim() || property.internalReference || t('Sans libellé')
    }));
  };

const loadManagers = (tenantId: string) => async (): Promise<RemoteOption[]> => {
  const response = await listAssignableMembers(tenantId);
  return (response.data?.members ?? []).map(member => ({
    value: member.userId ?? member.user.id,
    label: member.user.fullName || member.user.email
  }));
};

interface FiltersBarProps {
  tenantId: string;
  filters: Filters;
  onChange: (next: Partial<Record<FilterKey, string | undefined>>) => void;
}

const FiltersBar: React.FC<FiltersBarProps> = ({ tenantId, filters, onChange }) => {
  const owners = useMemo(() => loadOwners(tenantId), [tenantId]);
  const properties = useMemo(() => loadProperties(tenantId), [tenantId]);
  const managers = useMemo(() => loadManagers(tenantId), [tenantId]);
  const period = filters.period || DEFAULT_PERIOD;
  const [search, setSearch] = useState(filters.search ?? '');
  const multi = (
    label: string,
    key: 'renewalMode' | 'leaseType' | 'situation',
    options: Array<{ value: string; label: string }>
  ) => (
    <Select
      mode="multiple"
      allowClear
      maxTagCount="responsive"
      aria-label={label}
      placeholder={label}
      style={{ minWidth: 190 }}
      value={filters[key] ? filters[key].split(',') : []}
      options={options}
      onChange={(values: string[]) => onChange({ [key]: values.length ? values.join(',') : undefined })}
    />
  );

  return (
    <div style={{ marginBottom: 'var(--space-4)' }}>
      <Space wrap align="start" size="middle">
        <Select
          aria-label={t('Période')}
          style={{ minWidth: 190 }}
          value={period}
          options={PERIODS}
          onChange={value =>
            onChange({ period: value === DEFAULT_PERIOD ? undefined : value, from: undefined, to: undefined })
          }
        />
        {period === 'custom' && (
          <>
            <Input
              type="date"
              aria-label={t('Du')}
              value={filters.from ?? ''}
              onChange={event => onChange({ from: event.target.value || undefined })}
            />
            <Input
              type="date"
              aria-label={t('Au')}
              value={filters.to ?? ''}
              onChange={event => onChange({ to: event.target.value || undefined })}
            />
          </>
        )}
        {multi(
          t('Reconduction'),
          'renewalMode',
          RENEWAL_VALUES.map(value => ({ value, label: RENEWAL_LABELS[value] }))
        )}
        {multi(
          t('Type'),
          'leaseType',
          TYPE_VALUES.map(value => ({ value, label: TYPE_LABELS[value] }))
        )}
        {multi(
          t('Situation'),
          'situation',
          SITUATION_VALUES.map(value => ({ value, label: situationLabel(value) }))
        )}
        <RemoteFilterSelect
          label={t('Propriétaire : tous')}
          value={filters.ownerClientId}
          load={owners}
          remote
          onChange={value => onChange({ ownerClientId: value })}
        />
        <RemoteFilterSelect
          label={t('Bien : tous')}
          value={filters.propertyId}
          load={properties}
          remote
          onChange={value => onChange({ propertyId: value })}
        />
        <RemoteFilterSelect
          label={t('Gestionnaire : tous')}
          value={filters.managerUserId}
          load={managers}
          remote={false}
          onChange={value => onChange({ managerUserId: value })}
        />
        <Input.Search
          allowClear
          aria-label={t('Rechercher')}
          placeholder={t('N° de bail, bien, locataire, propriétaire…')}
          value={search}
          onChange={event => {
            setSearch(event.target.value);
            if (!event.target.value) onChange({ search: undefined });
          }}
          onSearch={value => onChange({ search: value.trim() || undefined })}
          style={{ minWidth: 260 }}
        />
      </Space>
      <Typography.Paragraph type="secondary" style={{ margin: 'var(--space-2) 0 0' }}>
        {t('Les baux échus non traités s’affichent toujours, quelle que soit la période.')}
      </Typography.Paragraph>
    </div>
  );
};

// ----------------------------------------------------------------------- page

type SelectionMap = ReadonlyMap<string, string>;

const SORT_KEYS: readonly LeaseEndingSort[] = [
  'priority',
  'endDate',
  'daysRemaining',
  'deadline',
  'leaseNumber',
  'property',
  'renter',
  'owner',
  'leaseType',
  'renewalMode',
  'situation',
  'balanceDue',
  'manager'
];

function toApiParams(
  filters: Filters,
  sort: { field: string; order: 'asc' | 'desc' } | null,
  page: number,
  limit: number
): LeaseEndingsParams {
  const period = (filters.period || DEFAULT_PERIOD) as LeaseEndingPeriod;
  const sortField =
    sort && (SORT_KEYS as readonly string[]).includes(sort.field) ? (sort.field as LeaseEndingSort) : null;
  const params: LeaseEndingsParams = {
    period,
    from: period === 'custom' ? filters.from : undefined,
    to: period === 'custom' ? filters.to : undefined,
    counter: (filters.counter || undefined) as LeaseEndingCounterKey | undefined,
    renewalMode: splitCsv(filters.renewalMode, RENEWAL_VALUES),
    leaseType: splitCsv(filters.leaseType, TYPE_VALUES) as LeaseType[],
    situation: splitCsv(filters.situation, SITUATION_VALUES),
    ownerClientId: filters.ownerClientId || undefined,
    propertyId: filters.propertyId || undefined,
    managerUserId: filters.managerUserId || undefined,
    search: filters.search || undefined,
    sort: sortField ?? undefined,
    order: sortField && sort ? sort.order : undefined,
    page,
    limit
  };
  return Object.fromEntries(
    Object.entries(params).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0))
  ) as LeaseEndingsParams;
}

export default function LeaseEndingsPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const canEdit = ready && (permissions === null || permissions.has('RENTAL_LEASES_EDIT'));
  const canGenerateDocuments = ready && (permissions === null || permissions.has('RENTAL_DOCUMENTS_GENERATE'));
  const canSeeLitigation = ready && (permissions === null || permissions.has('RENTAL_LITIGATION_VIEW'));

  const list = useListParams<Filters>({ filterKeys: FILTER_KEYS, defaultPageSize: DEFAULT_PAGE_SIZE });
  const { filters, sort, page, pageSize } = list;
  const [selection, setSelection] = useState<SelectionMap>(new Map());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [noticesResult, setNoticesResult] = useState<{
    result: BulkGenerateResult;
    leaseNumbers: ReadonlyMap<string, string>;
  } | null>(null);
  const { message } = App.useApp();
  const canSelect = canEdit || canGenerateDocuments;

  const period = filters.period || DEFAULT_PERIOD;
  const customIncomplete = period === 'custom' && !(filters.from && filters.to);
  const apiParams = useMemo(() => toApiParams(filters, sort, page, pageSize), [filters, sort, page, pageSize]);

  const query = useQuery({
    queryKey: queryKey('lease-endings', tenantId, apiParams as Record<string, unknown>),
    queryFn: () => getLeaseEndings(tenantId as string, apiParams),
    enabled: Boolean(tenantId) && !customIncomplete,
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const toggleOne = useCallback((row: LeaseEndingRow, checked: boolean) => {
    setSelection(previous => {
      const next = new Map(previous);
      if (checked) next.set(row.lease.id, row.lease.leaseNumber);
      else next.delete(row.lease.id);
      return next;
    });
  }, []);

  if (!tenantId) return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;

  const rows = query.data?.data ?? [];
  const total = query.data?.pagination?.total ?? 0;
  const leasePath = (leaseId: string, tab?: string) =>
    `/tenant/${tenantId}/rental/leases/${leaseId}${tab ? `?${LEASE_TAB_PARAM}=${tab}` : ''}`;

  const rowMenu = (row: LeaseEndingRow) => {
    const go = (tab?: string) => () => navigate(leasePath(row.lease.id, tab));
    const items: Array<{ key: string; label: string; onClick: () => void }> = [
      { key: 'open', label: t('Ouvrir le bail'), onClick: go() }
    ];
    if (canEdit) {
      items.push(
        { key: 'renew', label: t('Renouveler'), onClick: go('lifecycle') },
        { key: 'notice', label: t('Enregistrer un congé'), onClick: go('notices') },
        { key: 'received', label: t('Enregistrer un préavis reçu'), onClick: go('notices') }
      );
    }
    items.push({ key: 'exit', label: t('Ouvrir le dossier de sortie'), onClick: go('exit') });
    if (canSeeLitigation) items.push({ key: 'legal', label: t('Ouvrir un dossier contentieux'), onClick: go('legal') });
    if (canEdit) items.push({ key: 'letter', label: t('Générer le courrier'), onClick: go('ending') });
    return items;
  };

  const sortOrder = (field: LeaseEndingSort): SortOrder | null =>
    sort?.field === field ? (sort.order === 'asc' ? 'ascend' : 'descend') : null;

  const sortable = (field: LeaseEndingSort) => ({ dataIndex: field, sorter: true, sortOrder: sortOrder(field) });

  const allChecked = rows.length > 0 && rows.every(row => selection.has(row.lease.id));
  const someChecked = rows.some(row => selection.has(row.lease.id));

  const columns: ColumnsType<LeaseEndingRow> = [
    ...(canSelect
      ? [
          {
            key: 'select',
            exportable: false,
            width: 48,
            title: (
              <Checkbox
                aria-label={t('Sélectionner tous les baux de la page')}
                checked={allChecked}
                indeterminate={someChecked && !allChecked}
                onChange={event => rows.forEach(row => toggleOne(row, event.target.checked))}
              />
            ),
            render: (_: unknown, row: LeaseEndingRow) => (
              <Checkbox
                aria-label={t('Sélectionner le bail {{lease_number}}', { lease_number: row.lease.leaseNumber })}
                checked={selection.has(row.lease.id)}
                onChange={event => toggleOne(row, event.target.checked)}
              />
            )
          }
        ]
      : []),
    {
      title: t('Bail et bien'),
      ...sortable('leaseNumber'),
      exportValue: row => `${row.lease.leaseNumber} — ${row.lease.property.title}`,
      render: (_, row) => (
        <>
          <Link to={leasePath(row.lease.id)} style={{ fontWeight: 600 }}>
            {row.lease.leaseNumber}
          </Link>
          <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>
            {row.lease.property.title}
          </div>
        </>
      )
    },
    { title: t('Locataire'), ...sortable('renter'), render: (_, row) => row.lease.renter.name },
    { title: t('Propriétaire'), ...sortable('owner'), render: (_, row) => row.owner?.name ?? '—' },
    { title: t('Type'), ...sortable('leaseType'), render: (_, row) => TYPE_LABELS[row.leaseType] },
    { title: t('Terme'), ...sortable('endDate'), render: (_, row) => formatDay(row.endDate) },
    {
      title: t('Jours restants'),
      ...sortable('daysRemaining'),
      exportValue: row => row.daysRemaining ?? '',
      render: (_, row) =>
        row.daysRemaining !== null && row.daysRemaining < 0 ? (
          <Typography.Text type="danger">{daysText(row.daysRemaining)}</Typography.Text>
        ) : (
          <span>{daysText(row.daysRemaining)}</span>
        )
    },
    { title: t('Reconduction'), ...sortable('renewalMode'), render: (_, row) => renewalLabel(row.renewalMode) },
    {
      // Non triable : le tri `deadline` du serveur porte sur l'échéance de l'action attendue, pas sur ce congé.
      title: t('Date limite de congé'),
      key: 'noticeDeadline',
      exportValue: row => row.noticeDeadline ?? '',
      render: (_, row) => <NoticeDeadline row={row} />
    },
    {
      title: t('Action attendue'),
      ...sortable('deadline'),
      exportValue: row => expectedActionLabel(row.expectedAction),
      render: (_, row) => <ExpectedActionCell action={row.expectedAction} noticeDeadline={row.noticeDeadline} />
    },
    {
      title: t('Situation'),
      ...sortable('situation'),
      exportValue: row => situationLabel(row.situation),
      render: (_, row) => (
        <StatusTag status={row.situation} tone={SITUATION_TONES[row.situation]} label={situationLabel(row.situation)} />
      )
    },
    {
      title: t('Solde dû'),
      ...sortable('balanceDue'),
      align: 'end',
      exportValue: row => Number(row.balanceDue),
      render: (_, row) => <MoneyValue value={row.balanceDue} currency={row.currency} />
    },
    { title: t('Gestionnaire'), ...sortable('manager'), render: (_, row) => row.manager?.fullName ?? '—' },
    {
      title: t('Actions'),
      key: 'actions',
      exportable: false,
      align: 'end',
      render: (_, row) => (
        <Dropdown menu={{ items: rowMenu(row) }} trigger={['click']} placement="bottomRight">
          <Button
            icon={<MoreOutlined />}
            aria-label={t('Actions pour le bail {{lease_number}}', { lease_number: row.lease.leaseNumber })}
          />
        </Dropdown>
      )
    }
  ];

  const runBulk = async (input: Omit<BulkEndingTermsInput, 'leaseIds'>) => {
    if (selection.size > BULK_MAX_LEASES) throw new Error(bulkLimitMessage());
    const result = await bulkUpdateLeaseEndingTerms(tenantId, { ...input, leaseIds: [...selection.keys()] });
    await queryClient.invalidateQueries({ queryKey: entityKeyPrefix('lease-endings', tenantId) });
    return result;
  };

  const generateNotices = async () => {
    if (selection.size > BULK_DOCUMENTS_MAX_LEASES) {
      message.warning(bulkDocumentsLimitMessage());
      return;
    }
    const leaseNumbers = new Map(selection);
    setGenerating(true);
    try {
      const result = await bulkGenerateLeaseEndingDocuments(tenantId, {
        docType: 'LEASE_END_NOTICE',
        leaseIds: [...leaseNumbers.keys()]
      });
      setNoticesResult({ result, leaseNumbers });
      // Les baux générés quittent la sélection ; les échecs y restent pour un nouvel essai.
      const failed = new Set(result.failed.map(item => item.leaseId));
      setSelection(new Map([...leaseNumbers].filter(([id]) => failed.has(id))));
    } catch (error) {
      message.error(handleApiError(error));
    } finally {
      setGenerating(false);
    }
  };

  const exportAll = () =>
    collectAllPages<LeaseEndingRow>(async (exportPage, limit) => {
      const response = await getLeaseEndings(tenantId, { ...apiParams, page: exportPage, limit });
      return { items: response.data ?? [], total: response.pagination?.total ?? 0 };
    });

  const periodRange = query.data?.period;
  const isFiltered = Boolean(
    filters.counter ||
    filters.renewalMode ||
    filters.leaseType ||
    filters.situation ||
    filters.ownerClientId ||
    filters.propertyId ||
    filters.managerUserId ||
    filters.search
  );

  return (
    <>
      <PageHeader
        title={t('Fins de bail')}
        subtitle={
          periodRange
            ? t('Du {{from}} au {{to}}', { from: formatDay(periodRange.from), to: formatDay(periodRange.to) })
            : t('Gestion locative')
        }
      />

      <CounterBar
        counters={query.data?.counters}
        active={filters.counter}
        onToggle={key => list.setFilters({ counter: filters.counter === key ? undefined : key })}
      />

      <FiltersBar tenantId={tenantId} filters={filters} onChange={next => list.setFilters(next)} />

      {canSelect && selection.size > 0 && (
        <div
          role="region"
          aria-label={t('Actions groupées')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-3)',
            marginBottom: 'var(--space-3)',
            flexWrap: 'wrap'
          }}
        >
          <Typography.Text aria-live="polite">
            {selection.size > 1
              ? t('{{count}} baux sélectionnés', { count: selection.size })
              : t('{{count}} bail sélectionné', { count: selection.size })}
          </Typography.Text>
          {canEdit && selection.size > BULK_MAX_LEASES && (
            <Typography.Text type="danger">{bulkLimitMessage()}</Typography.Text>
          )}
          {canEdit && (
            <Button type="primary" onClick={() => setBulkOpen(true)}>
              {t('Qualifier la reconduction')}
            </Button>
          )}
          {canGenerateDocuments && (
            <>
              {selection.size > BULK_DOCUMENTS_MAX_LEASES && (
                <Typography.Text type="danger">{bulkDocumentsLimitMessage()}</Typography.Text>
              )}
              <Button
                loading={generating}
                disabled={selection.size > BULK_DOCUMENTS_MAX_LEASES}
                onClick={() => void generateNotices()}
              >
                {t('Générer les avis d’échéance de la sélection')}
              </Button>
            </>
          )}
          <Button onClick={() => setSelection(new Map())}>{t('Tout désélectionner')}</Button>
        </div>
      )}

      {customIncomplete ? (
        <Alert type="info" showIcon message={t('Renseignez les deux dates pour afficher la période.')} />
      ) : (
        <DataView<LeaseEndingRow>
          aria-label={t('Fins de bail')}
          export={{ filename: t('Fins de bail'), fetchAll: exportAll }}
          scrollX={1650}
          items={rows}
          total={total}
          page={page}
          pageSize={pageSize}
          onPageChange={(nextPage, nextSize) => {
            if (nextSize !== pageSize) list.setPageSize(nextSize);
            else list.setPage(nextPage);
          }}
          sort={sort}
          onSortChange={list.setSort}
          loading={query.isPending}
          isReloading={query.isFetching && !query.isPending}
          error={query.error ? errorMessage(query.error) : null}
          errorCause={query.error}
          onRetry={() => query.refetch()}
          isFiltered={isFiltered}
          onClearFilters={() => list.clearFilters()}
          emptyDescription={t('Aucun bail n’arrive à échéance sur cette période.')}
          columns={columns}
          rowKey={row => row.lease.id}
          renderCard={row => (
            <DataCard
              title={row.lease.leaseNumber}
              aria-label={t('Bail {{lease_number}}, {{value}}', {
                lease_number: row.lease.leaseNumber,
                value: row.lease.property.title
              })}
              subtitle={`${row.lease.property.title} · ${row.lease.renter.name}`}
              status={
                <StatusTag
                  status={row.situation}
                  tone={SITUATION_TONES[row.situation]}
                  label={situationLabel(row.situation)}
                />
              }
              highlight={<MoneyValue value={row.balanceDue} currency={row.currency} />}
              fields={[
                ...(canSelect
                  ? [
                      {
                        label: t('Sélection'),
                        value: (
                          <Checkbox
                            aria-label={t('Sélectionner le bail {{lease_number}}', {
                              lease_number: row.lease.leaseNumber
                            })}
                            checked={selection.has(row.lease.id)}
                            onChange={event => toggleOne(row, event.target.checked)}
                          />
                        )
                      }
                    ]
                  : []),
                { label: t('Propriétaire'), value: row.owner?.name ?? '—' },
                { label: t('Type'), value: TYPE_LABELS[row.leaseType] },
                { label: t('Terme'), value: formatDay(row.endDate) },
                { label: t('Jours restants'), value: daysText(row.daysRemaining) },
                { label: t('Reconduction'), value: renewalLabel(row.renewalMode) },
                { label: t('Date limite de congé'), value: <NoticeDeadline row={row} /> },
                {
                  label: t('Action attendue'),
                  value: <ExpectedActionCell action={row.expectedAction} noticeDeadline={row.noticeDeadline} />
                },
                { label: t('Gestionnaire'), value: row.manager?.fullName ?? '—' }
              ]}
              onOpen={() => navigate(leasePath(row.lease.id))}
              secondaryActions={rowMenu(row)}
            />
          )}
        />
      )}

      <BulkNoticesResultModal
        open={noticesResult !== null}
        result={noticesResult?.result ?? null}
        leaseNumbers={noticesResult?.leaseNumbers ?? new Map()}
        onClose={() => setNoticesResult(null)}
      />

      <BulkRenewalModeModal
        open={bulkOpen}
        selection={selection}
        onSubmit={runBulk}
        onClose={done => {
          setBulkOpen(false);
          if (done) setSelection(new Map());
        }}
      />
    </>
  );
}

/** Jour local AAAA-MM-JJ, pour comparer à une date sans heure. */
function todayDay(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const NoticeDeadline: React.FC<{ row: LeaseEndingRow }> = ({ row }) => {
  const day = row.noticeDeadline?.slice(0, 10);
  if (!day) return <span>—</span>;
  const open = row.lease.status === 'ACTIVE' && row.situation !== 'CLOSED' && row.situation !== 'ENDED';
  return day < todayDay() && open ? (
    <Typography.Text type="danger">{formatDay(day)}</Typography.Text>
  ) : (
    <span>{formatDay(day)}</span>
  );
};

const ExpectedActionCell: React.FC<{ action: ExpectedAction; noticeDeadline?: string | null }> = ({
  action,
  noticeDeadline
}) => {
  const label = expectedActionLabel(action);
  // La date limite de congé a sa colonne : on ne la répète pas sous l'action.
  const duplicate = Boolean(
    action.deadline && noticeDeadline && action.deadline.slice(0, 10) === noticeDeadline.slice(0, 10)
  );
  const showDeadline = action.deadline && !duplicate && !EXPECTED_WITH_DATE[action.code] && action.code !== 'NONE';
  const body = (
    <>
      <span>{label}</span>
      {showDeadline && (
        <div style={{ fontSize: 'var(--font-size-sm)' }}>
          {t('Date limite : {{date}}', { date: formatDay(action.deadline) })}
        </div>
      )}
    </>
  );
  return action.overdue ? <Typography.Text type="danger">{body}</Typography.Text> : <>{body}</>;
};
