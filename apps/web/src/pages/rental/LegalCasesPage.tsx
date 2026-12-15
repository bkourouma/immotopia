import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Input, Select, Space, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PageHeader, DataView, DataCard, StatCard, StatusTag, MoneyValue } from '../../components/primitives';
import {
  listLegalCases,
  type LegalCaseReason,
  type LegalCasesResponse,
  type LegalCasesSort,
  type LegalCaseStatus,
  type LegalCaseSummary,
  type LegalPhase
} from '../../services/legal-cases-service';
import { consentLabel, phaseLabel, reasonLabel } from '../../components/rental/lease-endings/legal-case-labels';
import { useListParams, type Sort } from '../../hooks/useListParams';
import { handleApiError } from '../../utils/error-handler';
import { activeLocale } from '../../i18n/format';
import { t } from '../../i18n/t';

const { Text } = Typography;

/**
 * Contentieux et expulsions (spec 053, lot 3) : liste des dossiers du parc.
 *
 * Lecture seule : un dossier s'ouvre depuis un bail ou une échéance impayée.
 * Filtres, tri et page vivent dans l'URL (`useListParams`) ; le statut par
 * défaut est « Ouverts » (défaut de l'API aussi).
 */

const FILTER_KEYS = ['status', 'phase', 'reason', 'q'] as const;
type Filters = Record<(typeof FILTER_KEYS)[number], string>;

const SORT_FIELDS: readonly LegalCasesSort[] = ['nextDeadline', 'openedAt', 'currentClaim', 'reference'];
const DEFAULT_SORT: Sort = { field: 'nextDeadline', order: 'asc' };
const PHASES: LegalPhase[] = ['AMICABLE', 'PRELIMINARY', 'JUDICIAL', 'ENFORCEMENT', 'CLOSING'];
const REASONS: LegalCaseReason[] = ['UNPAID_RENT', 'HOLDING_OVER', 'OTHER_BREACH', 'ABANDONMENT'];

type StatusChoice = 'OPEN' | 'CLOSED' | 'ALL';

function statusesFor(choice: StatusChoice): LegalCaseStatus[] {
  if (choice === 'ALL') return ['OPEN', 'CLOSED'];
  return [choice];
}

function isStatusChoice(value: string | undefined): value is StatusChoice {
  return value === 'OPEN' || value === 'CLOSED' || value === 'ALL';
}

function isOneOf<T extends string>(value: string | undefined, allowed: readonly T[]): value is T {
  return value !== undefined && (allowed as readonly string[]).includes(value);
}

/** Jour AAAA-MM-JJ (UTC) écrit dans la langue active. */
function formatDay(day: string | null): string {
  if (!day) return '—';
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString(activeLocale(), { timeZone: 'UTC' });
}

function stepText(item: LegalCaseSummary): string {
  return item.currentStepLabel ?? '—';
}

const LegalCasesPage: React.FC = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  const navigate = useNavigate();
  const { page, pageSize, sort, filters, isFiltered, setFilters, clearFilters, setPage, setPageSize, setSort } =
    useListParams<Filters>({
      filterKeys: FILTER_KEYS,
      defaultPageSize: 20,
      defaultSort: DEFAULT_SORT
    });

  const statusChoice: StatusChoice = isStatusChoice(filters.status) ? filters.status : 'OPEN';
  const phase = isOneOf(filters.phase, PHASES) ? filters.phase : undefined;
  const reason = isOneOf(filters.reason, REASONS) ? filters.reason : undefined;
  const search = filters.q?.trim() || undefined;
  const sortField = sort && isOneOf(sort.field, SORT_FIELDS) ? sort.field : DEFAULT_SORT.field;
  const sortOrder = sort && isOneOf(sort.field, SORT_FIELDS) ? sort.order : DEFAULT_SORT.order;

  const [response, setResponse] = useState<LegalCasesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [searchText, setSearchText] = useState(filters.q ?? '');

  useEffect(() => {
    setSearchText(filters.q ?? '');
  }, [filters.q]);

  useEffect(() => {
    if (!tenantId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    listLegalCases(tenantId, {
      status: statusesFor(statusChoice),
      phase: phase ? [phase] : undefined,
      reason: reason ? [reason] : undefined,
      search,
      sort: sortField as LegalCasesSort,
      order: sortOrder,
      page,
      limit: pageSize
    })
      .then(result => {
        if (!cancelled) setResponse(result);
      })
      .catch(err => {
        if (!cancelled) setError(handleApiError(err) || t('Les dossiers n’ont pas pu être chargés.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, statusChoice, phase, reason, search, sortField, sortOrder, page, pageSize, reloadKey]);

  const openCase = (item: LegalCaseSummary) => {
    if (tenantId) navigate(`/tenant/${tenantId}/rental/legal-cases/${item.id}`);
  };

  const sortOf = (field: LegalCasesSort) => (sortField === field ? (sortOrder === 'asc' ? 'ascend' : 'descend') : null);

  const columns: ColumnsType<LegalCaseSummary> = useMemo(
    () => [
      {
        title: t('Référence'),
        key: 'reference',
        sorter: true,
        sortOrder: sortOf('reference'),
        render: (_, item) => (
          <a
            href={`/tenant/${tenantId}/rental/legal-cases/${item.id}`}
            onClick={event => {
              event.preventDefault();
              openCase(item);
            }}
          >
            {item.reference}
          </a>
        )
      },
      {
        title: t('Bail, bien et locataire'),
        key: 'lease',
        render: (_, item) => (
          <div>
            <div>{item.lease.leaseNumber}</div>
            <Text type="secondary">
              {item.lease.property.title} · {item.lease.renter.name}
            </Text>
          </div>
        )
      },
      { title: t('Motif'), key: 'reason', render: (_, item) => reasonLabel(item.reason) },
      {
        title: t('Phase et étape'),
        key: 'phase',
        render: (_, item) => (
          <div>
            <div>{phaseLabel(item.phase)}</div>
            <Text type="secondary">{stepText(item)}</Text>
          </div>
        )
      },
      {
        title: t('Prochaine échéance'),
        key: 'nextDeadline',
        sorter: true,
        sortOrder: sortOf('nextDeadline'),
        render: (_, item) => formatDay(item.nextDeadline)
      },
      {
        title: t('Créance courante'),
        key: 'currentClaim',
        sorter: true,
        sortOrder: sortOf('currentClaim'),
        align: 'end',
        render: (_, item) => <MoneyValue value={item.currentClaim} currency={item.currency} />
      },
      {
        title: t('Accord du propriétaire'),
        key: 'consent',
        render: (_, item) => consentLabel(item.ownerConsentStatus)
      },
      { title: t('Statut'), key: 'status', render: (_, item) => <StatusTag status={item.status} /> }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenantId, sortField, sortOrder]
  );

  const totals = response?.totals;
  const items = response?.data ?? [];

  return (
    <>
      <PageHeader
        title={t('Contentieux et expulsions')}
        subtitle={t('Suivi des procédures d’expulsion (déguerpissement)')}
      />

      {totals && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 'var(--space-4)',
            marginBottom: 'var(--space-4)'
          }}
        >
          <StatCard label={t('Dossiers ouverts')} value={totals.openCases} />
          <StatCard
            label={t('Créance en contentieux')}
            value={<MoneyValue value={totals.claimInLitigation} />}
            tone={Number(totals.claimInLitigation) > 0 ? 'warning' : 'neutral'}
          />
        </div>
      )}

      <Space wrap size="middle" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
        <Input.Search
          allowClear
          style={{ minWidth: 240 }}
          placeholder={t('Référence, bail, bien ou locataire')}
          aria-label={t('Rechercher un dossier')}
          value={searchText}
          onChange={event => setSearchText(event.target.value)}
          onSearch={value => setFilters({ q: value.trim() || undefined })}
        />
        <Select<StatusChoice>
          style={{ minWidth: 150 }}
          aria-label={t('Statut')}
          value={statusChoice}
          onChange={value => setFilters({ status: value === 'OPEN' ? undefined : value })}
          options={[
            { value: 'OPEN', label: t('Ouverts') },
            { value: 'CLOSED', label: t('Clôturés') },
            { value: 'ALL', label: t('Tous') }
          ]}
        />
        <Select<LegalPhase>
          allowClear
          style={{ minWidth: 170 }}
          aria-label={t('Phase')}
          placeholder={t('Toutes les phases')}
          value={phase}
          onChange={value => setFilters({ phase: value ?? undefined })}
          options={PHASES.map(value => ({ value, label: phaseLabel(value) }))}
        />
        <Select<LegalCaseReason>
          allowClear
          style={{ minWidth: 200 }}
          aria-label={t('Motif')}
          placeholder={t('Tous les motifs')}
          value={reason}
          onChange={value => setFilters({ reason: value ?? undefined })}
          options={REASONS.map(value => ({ value, label: reasonLabel(value) }))}
        />
      </Space>

      <DataView<LegalCaseSummary>
        aria-label={t('Dossiers contentieux')}
        items={items}
        total={response?.pagination.total ?? 0}
        page={page}
        pageSize={pageSize}
        onPageChange={(nextPage, nextSize) => {
          if (nextSize !== pageSize) setPageSize(nextSize);
          else setPage(nextPage);
        }}
        loading={loading}
        isReloading={loading && items.length > 0}
        error={error}
        onRetry={() => setReloadKey(key => key + 1)}
        isFiltered={isFiltered}
        onClearFilters={() => {
          clearFilters();
          setSearchText('');
        }}
        emptyDescription={t(
          'Aucun dossier contentieux. On ouvre un dossier depuis la fiche d’un bail ou depuis une échéance impayée : cet écran ne sert qu’à les suivre.'
        )}
        sort={{ field: sortField, order: sortOrder }}
        onSortChange={next => setSort(next)}
        rowKey={item => item.id}
        scrollX={1100}
        columns={columns}
        export={false}
        renderCard={item => (
          <DataCard
            title={item.reference}
            subtitle={`${item.lease.leaseNumber} · ${item.lease.property.title}`}
            status={<StatusTag status={item.status} />}
            highlight={<MoneyValue value={item.currentClaim} currency={item.currency} />}
            onOpen={() => openCase(item)}
            fields={[
              { label: t('Locataire'), value: item.lease.renter.name },
              { label: t('Motif'), value: reasonLabel(item.reason) },
              { label: t('Phase et étape'), value: `${phaseLabel(item.phase)} · ${stepText(item)}` },
              { label: t('Prochaine échéance'), value: formatDay(item.nextDeadline) },
              { label: t('Accord du propriétaire'), value: consentLabel(item.ownerConsentStatus) }
            ]}
          />
        )}
      />
    </>
  );
};

export default LegalCasesPage;
