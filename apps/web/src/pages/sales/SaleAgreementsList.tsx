import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ColumnsType } from 'antd/es/table';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { listSaleAgreements } from '../../services/sales-service';
import type { SaleAgreementDto, SaleAgreementStatus, SaleListPage } from '../../services/sales-service';
import { useListSearch } from '../../hooks/useListSearch';
import type { SearchCriterion } from '../../utils/list-search';
import { collectAllPages } from '../../utils/table-export/collect';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { DataCard, DataView, MoneyValue } from '../../components/primitives';
import { localizedList } from '../../i18n/localized';
import { t } from '../../i18n/t';
import { SaleStatusTag } from './SaleStatusTag';

const STATUS_OPTIONS = localizedList(() => [
  { value: 'DRAFT', label: t('Brouillon') },
  { value: 'SIGNED', label: t('Signé') },
  { value: 'COMPLETED', label: t('Acte signé') },
  { value: 'CANCELLED', label: t('Annulé') }
]);

/** L'API des compromis ne filtre que par statut (un seul à la fois). */
async function chargerPage(
  tenantId: string,
  status: SaleAgreementStatus | undefined,
  page: number,
  limit: number
): Promise<SaleListPage<SaleAgreementDto>> {
  return (await listSaleAgreements(tenantId, { status, page, limit })) as SaleListPage<SaleAgreementDto>;
}

/** Liste des compromis de l'agence, onglet « Compromis » de `SaleMandates`. */
export const SaleAgreementsList: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const navigate = useNavigate();
  const criteres: SearchCriterion[] = [
    { key: 'status', type: 'select', label: t('Statut'), primary: true, options: STATUS_OPTIONS }
  ];
  const recherche = useListSearch({ criteria: criteres, paramPrefix: 'cmp', defaultPageSize: 20 });
  const status = recherche.filterParams.status as SaleAgreementStatus | undefined;

  const { data, isPending, isFetching, isPlaceholderData, error, refetch } = useQuery({
    queryKey: queryKey('sale-agreements', tenantId, recherche.apiParams),
    queryFn: () => chargerPage(tenantId, status, recherche.page, recherche.pageSize),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });
  const total = data?.total ?? 0;
  const { clampPage } = recherche;
  useEffect(() => {
    if (data && !isPlaceholderData) clampPage?.(total);
  }, [data, total, isPlaceholderData, clampPage]);

  const lien = (a: SaleAgreementDto) => `/tenant/${tenantId}/sales/agreements/${a.id}`;

  const colonnes: ColumnsType<SaleAgreementDto> = [
    { title: t('Numéro'), key: 'numero', render: (_, a) => <Link to={lien(a)}>{a.number}</Link> },
    { title: t('Bien'), key: 'bien', render: (_, a) => a.propertyLabel },
    { title: t('Vendeur'), key: 'vendeur', render: (_, a) => a.sellerName },
    { title: t('Acquéreur'), key: 'acquereur', render: (_, a) => a.buyerName },
    {
      title: t('Prix convenu'),
      key: 'prix',
      align: 'end',
      exportValue: a => a.price,
      render: (_, a) => <MoneyValue value={a.price} />
    },
    {
      title: t('Mandat'),
      key: 'mandat',
      render: (_, a) => <Link to={`/tenant/${tenantId}/sales/mandates/${a.mandateId}`}>{a.mandateNumber}</Link>
    },
    { title: t('Statut'), key: 'statut', render: (_, a) => <SaleStatusTag kind="agreement" status={a.status} /> }
  ];

  return (
    <DataView<SaleAgreementDto>
      items={data?.items ?? []}
      total={total}
      {...recherche.dataViewProps}
      search={recherche.searchProps}
      export={{
        filename: t('Compromis'),
        fetchAll: () => collectAllPages((page, limit) => chargerPage(tenantId, status, page, limit))
      }}
      loading={isPending}
      isReloading={isFetching && !isPending}
      error={error ? t('Impossible de charger les compromis.') : null}
      errorCause={error}
      onRetry={() => refetch()}
      emptyDescription={t('Aucun compromis enregistré.')}
      columns={colonnes}
      rowKey={a => a.id}
      aria-label={t('Compromis')}
      renderCard={a => (
        <DataCard
          title={a.propertyLabel}
          subtitle={`${a.number} · ${a.buyerName}`}
          highlight={<MoneyValue value={a.price} />}
          fields={[{ label: t('Statut'), value: <SaleStatusTag kind="agreement" status={a.status} /> }]}
          onOpen={() => navigate(lien(a))}
        />
      )}
    />
  );
};
