import React, { useState } from 'react';
import { useInRouterContext, useParams } from 'react-router-dom';
import { Button, Space, Tag, Tooltip, Typography } from 'antd';
import {
  BankOutlined,
  EyeOutlined,
  FilePdfOutlined,
  FileWordOutlined,
  LinkOutlined,
  WalletOutlined
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { MoneyValue } from '../primitives/MoneyValue';
import { DataCard, DataView, Table } from '../primitives';
import type { MenuProps } from 'antd';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import type { ListSearchBinding } from '../../utils/list-search';
import type { ExportFetchAllResult } from '../primitives/ExportMenu';
import { ChargeCall, ChargeCallStatus } from '../../types/syndic-types';
import { formatLotLabel } from '../../utils/syndic-lot-label';
import { t } from '../../i18n/t';
import { dateFormat } from '../../i18n/format';
import { ChargeCallDetailDrawer } from './ChargeCallDetailDrawer';

import { localizedRecord } from '../../i18n/localized';
const { Text } = Typography;

/** Libellé et couleur d'un statut d'appel de charges, partagés avec la modale de paiement par lot. */
export const chargeCallStatusConfig: Record<ChargeCallStatus, { color: string; label: string }> = localizedRecord(
  () => ({
    PENDING: { color: 'gold', label: t('En attente') },
    PARTIAL: { color: 'blue', label: t('Partiel') },
    PAID: { color: 'green', label: t('Payé') },
    OVERDUE: { color: 'red', label: t('En retard') }
  })
);

function buildLotLabel(item: ChargeCall): string {
  return formatLotLabel(item.lot, item.lotId);
}

function recurrenceLabel(item: ChargeCall): string {
  if (!item.isRecurring) return t('Non');

  const frequencyMap: Record<'MONTHLY' | 'QUARTERLY' | 'ANNUAL', string> = {
    MONTHLY: t('Mensuelle'),
    QUARTERLY: t('Trimestrielle'),
    ANNUAL: t('Annuelle')
  };
  const frequency = item.recurrenceFrequency ? frequencyMap[item.recurrenceFrequency] : t('Récurrente');
  const occurrences = item.recurrenceCount ? ` (${item.recurrenceCount} occ.)` : '';
  return t('Oui - {{frequency}}{{occurrences}}', { frequency: frequency, occurrences: occurrences });
}

/** Lot S2 : préfère les totaux calculés côté API (affectations) au repli sur `payments[]`. */
function computePaidAmount(item: ChargeCall): number {
  if (item.paidAmount !== undefined) return Number(item.paidAmount);
  return (item.payments || []).reduce((sum, payment) => sum + Number(payment.amount), 0);
}

function computeOutstandingAmount(item: ChargeCall): number {
  if (item.outstandingAmount !== undefined) return Number(item.outstandingAmount);
  return Math.max(0, Number(item.amount) - computePaidAmount(item));
}

/** Devises que le paiement en ligne accepte (le serveur refuse les autres : `isSupportedCurrency`). */
const ONLINE_PAYMENT_CURRENCIES = ['XOF', 'FCFA'];

/**
 * Un lien « Payer cet appel » n'a de sens que pour un appel à reste dû, non
 * soldé, en francs CFA (spec 042, R8 : le serveur refuse le reste en 400).
 */
export function canOfferChargePaymentLink(item: ChargeCall): boolean {
  return (
    item.status !== 'PAID' &&
    Math.round(computeOutstandingAmount(item)) > 0 &&
    ONLINE_PAYMENT_CURRENCIES.includes((item.currency ?? '').trim().toUpperCase())
  );
}

/** Pagination serveur : la page affichée, sa taille et le total des appels filtrés. */
export interface ChargeCallTablePagination {
  page: number;
  limit: number;
  total: number;
  onChange: (page: number, limit: number) => void;
}

interface ChargeCallTableProps {
  items: ChargeCall[];
  loading?: boolean;
  /**
   * Pagination serveur. Absente : liste fournie en entier (appels d'un seul
   * lot, par exemple), paginée localement.
   */
  pagination?: ChargeCallTablePagination;
  /** Export de tout le jeu filtré (pas seulement la page affichée), en mode pagination serveur. */
  exportFetchAll?: () => Promise<ExportFetchAllResult<ChargeCall>>;
  /**
   * Callback pour l'action « Enregistrer un paiement » (FR-005). Optionnel :
   * quand il n'est pas fourni, la colonne Actions ne s'affiche pas, pour que
   * ce composant reste utilisable en lecture seule ailleurs.
   */
  onRecordPayment?: (charge: ChargeCall) => void;
  /** Callback pour l'action « Avis d'appel (PDF) » (lot S4). Optionnel, même règle que ci-dessus. */
  onDownloadNotice?: (charge: ChargeCall) => void;
  onDownloadNoticeWord?: (charge: ChargeCall) => void;
  /**
   * Fonds de la copropriété : quand la liste est fournie, une colonne « Fonds »
   * affiche le fonds qui reçoit en entier ce qui est payé sur l'appel.
   */
  funds?: Array<{ id: string; name: string }>;
  /** Callback pour l'action « Affecter à un fonds ». Optionnel, même règle que les autres actions. */
  onAssignFund?: (charge: ChargeCall) => void;
  /**
   * Callback pour l'action « Lien de paiement » (spec 042, lien « Payer cet
   * appel »). Optionnel, même règle que les autres actions : l'appelant ne le
   * fournit que si la copropriété a un paiement en ligne utilisable. Le bouton
   * n'apparaît ensuite que pour un appel à reste dû (`canOfferChargePaymentLink`).
   */
  onPaymentLink?: (charge: ChargeCall) => void;
  /**
   * Appels visés par une déclaration de paiement mobile money en attente
   * (spec 047) : la colonne « Statut » y ajoute la pastille « Paiement déclaré ».
   */
  declaredPendingCallIds?: ReadonlySet<string>;
  /**
   * Recherche multicritères de la liste (`useListSearch(...).searchProps`) : la barre se pose au-dessus du
   * tableau. Absente : liste fournie en entier, sans barre. Sous critère actif, le tableau vide propose d'effacer.
   */
  search?: ListSearchBinding;
  /** Fiche d'aide du tableau (le « ? » de l'en-tête). */
  helpId?: string;
}

const ChargeCallTableView: React.FC<ChargeCallTableProps & { tenantId?: string }> = ({
  tenantId,
  items,
  loading = false,
  pagination,
  exportFetchAll,
  onRecordPayment,
  onDownloadNotice,
  onDownloadNoticeWord,
  funds,
  onAssignFund,
  onPaymentLink,
  declaredPendingCallIds,
  search,
  helpId
}) => {
  const { isDesktop } = useBreakpoint();
  const [viewed, setViewed] = useState<ChargeCall | null>(null);
  const fundNames = new Map((funds || []).map(fund => [fund.id, fund.name]));

  /** Statut en texte (jamais la couleur seule) + pastille « Paiement déclaré » si un paiement attend validation. */
  const statusTags = (item: ChargeCall) => {
    const config = chargeCallStatusConfig[item.status];
    const declaredPending = item.status !== 'PAID' && declaredPendingCallIds?.has(item.id);
    return (
      <>
        <Tag color={config.color}>{config.label}</Tag>
        {declaredPending ? (
          <Tooltip title={t('Un copropriétaire a déclaré un paiement mobile money, en attente de votre validation.')}>
            <Tag color="processing">{t('Paiement déclaré')}</Tag>
          </Tooltip>
        ) : null}
      </>
    );
  };
  const columns: ColumnsType<ChargeCall> = [
    {
      title: t('Période'),
      dataIndex: 'period',
      key: 'period',
      width: 110,
      render: (value: string) => (
        <Text strong style={{ whiteSpace: 'nowrap' }}>
          {value}
        </Text>
      )
    },
    {
      title: t('Lot'),
      dataIndex: ['lot', 'lotNumber'],
      key: 'lotNumber',
      width: 280,
      render: (_: unknown, item: ChargeCall) => <span style={{ whiteSpace: 'nowrap' }}>{buildLotLabel(item)}</span>
    },
    {
      title: t('Montant'),
      key: 'amount',
      align: 'end',
      exportValue: (item: ChargeCall) => Number(item.amount),
      render: (_: unknown, item: ChargeCall) => <MoneyValue value={item.amount} />
    },
    {
      title: t('Échéance'),
      dataIndex: 'dueDate',
      key: 'dueDate',
      width: 120,
      render: (value: string, item: ChargeCall) => {
        const isLate = dayjs(value).isBefore(dayjs(), 'day') && item.status !== 'PAID';
        return (
          <Text type={isLate ? 'danger' : undefined} style={{ whiteSpace: 'nowrap' }}>
            {dayjs(value).format(dateFormat('short'))}
          </Text>
        );
      }
    },
    {
      title: t('Charge récurrente'),
      key: 'isRecurring',
      render: (_: unknown, item: ChargeCall) => recurrenceLabel(item)
    },
    {
      title: t('Payé'),
      key: 'paid',
      align: 'end',
      exportValue: (item: ChargeCall) => computePaidAmount(item),
      render: (_: unknown, item: ChargeCall) => <MoneyValue value={computePaidAmount(item)} />
    },
    {
      title: t('Reste'),
      key: 'outstanding',
      align: 'end',
      exportValue: (item: ChargeCall) => computeOutstandingAmount(item),
      render: (_: unknown, item: ChargeCall) => <MoneyValue value={computeOutstandingAmount(item)} />
    },
    {
      title: t('Statut'),
      dataIndex: 'status',
      key: 'status',
      render: (_value: ChargeCallStatus, item: ChargeCall) => statusTags(item)
    },
    ...(funds
      ? [
          {
            title: t('Fonds'),
            key: 'fund',
            render: (_: unknown, item: ChargeCall) =>
              item.fundId ? (fundNames.get(item.fundId) ?? t('Fonds')) : <Text type="secondary">—</Text>
          }
        ]
      : []),
    ...(tenantId || onRecordPayment || onDownloadNotice || onDownloadNoticeWord || onAssignFund || onPaymentLink
      ? [
          {
            title: t('Actions'),
            key: 'actions',
            fixed: 'end' as const,
            render: (_: unknown, item: ChargeCall) => (
              <Space size={4} wrap>
                {tenantId ? (
                  <Tooltip title={t("Consulter l'appel de charges")}>
                    <Button
                      type="text"
                      icon={<EyeOutlined />}
                      aria-label={t("Consulter l'appel de charges")}
                      onClick={() => setViewed(item)}
                    />
                  </Tooltip>
                ) : null}
                {onRecordPayment ? (
                  <Tooltip title={t('Enregistrer un paiement')}>
                    <Button
                      type="text"
                      icon={<WalletOutlined />}
                      aria-label={t('Enregistrer un paiement')}
                      disabled={item.status === 'PAID'}
                      onClick={() => onRecordPayment(item)}
                    />
                  </Tooltip>
                ) : null}
                {onDownloadNotice ? (
                  <Tooltip title={t("Avis d'appel (PDF)")}>
                    <Button
                      type="text"
                      icon={<FilePdfOutlined />}
                      aria-label={t("Avis d'appel (PDF)")}
                      onClick={() => onDownloadNotice(item)}
                    />
                  </Tooltip>
                ) : null}
                {onDownloadNoticeWord ? (
                  <Button size="small" icon={<FileWordOutlined />} onClick={() => onDownloadNoticeWord(item)}>
                    {t("Avis d'appel (Word)")}
                  </Button>
                ) : null}
                {onAssignFund ? (
                  <Tooltip title={t('Affecter à un fonds')}>
                    <Button
                      type="text"
                      icon={<BankOutlined />}
                      aria-label={t('Affecter à un fonds')}
                      onClick={() => onAssignFund(item)}
                    />
                  </Tooltip>
                ) : null}
                {onPaymentLink && canOfferChargePaymentLink(item) ? (
                  <Button size="small" icon={<LinkOutlined />} onClick={() => onPaymentLink(item)}>
                    {t('Lien de paiement')}
                  </Button>
                ) : null}
              </Space>
            )
          }
        ]
      : [])
  ];

  /** Carte mobile : une action principale visible (paiement), le reste derrière « ⋮ ». */
  const renderCard = (item: ChargeCall) => {
    const isLate = dayjs(item.dueDate).isBefore(dayjs(), 'day') && item.status !== 'PAID';
    const menu: NonNullable<MenuProps['items']> = [];
    if (tenantId) {
      menu.push({
        key: 'view',
        icon: <EyeOutlined />,
        label: t("Consulter l'appel de charges"),
        onClick: () => setViewed(item)
      });
    }
    if (onDownloadNotice) {
      menu.push({
        key: 'pdf',
        icon: <FilePdfOutlined />,
        label: t("Avis d'appel (PDF)"),
        onClick: () => onDownloadNotice(item)
      });
    }
    if (onDownloadNoticeWord) {
      menu.push({
        key: 'word',
        icon: <FileWordOutlined />,
        label: t("Avis d'appel (Word)"),
        onClick: () => onDownloadNoticeWord(item)
      });
    }
    if (onAssignFund) {
      menu.push({
        key: 'fund',
        icon: <BankOutlined />,
        label: t('Affecter à un fonds'),
        onClick: () => onAssignFund(item)
      });
    }
    if (onPaymentLink && canOfferChargePaymentLink(item)) {
      menu.push({
        key: 'link',
        icon: <LinkOutlined />,
        label: t('Lien de paiement'),
        onClick: () => onPaymentLink(item)
      });
    }
    return (
      <DataCard
        title={item.period}
        subtitle={buildLotLabel(item)}
        highlight={<MoneyValue value={item.amount} />}
        status={statusTags(item)}
        fields={[
          {
            label: t('Échéance'),
            value: (
              <Text type={isLate ? 'danger' : undefined}>
                {dayjs(item.dueDate).format(dateFormat('short'))}
                {isLate ? ` · ${t('dépassée')}` : ''}
              </Text>
            )
          },
          { label: t('Payé'), value: <MoneyValue value={computePaidAmount(item)} /> },
          { label: t('Reste'), value: <MoneyValue value={computeOutstandingAmount(item)} /> },
          ...(item.fundId ? [{ label: t('Fonds'), value: fundNames.get(item.fundId) ?? t('Fonds') }] : []),
          ...(item.isRecurring ? [{ label: t('Charge récurrente'), value: recurrenceLabel(item) }] : [])
        ]}
        primaryAction={
          onRecordPayment && item.status !== 'PAID'
            ? { label: t('Enregistrer un paiement'), icon: <WalletOutlined />, onClick: () => onRecordPayment(item) }
            : undefined
        }
        secondaryActions={menu.length > 0 ? menu : undefined}
      />
    );
  };

  const drawer =
    tenantId && viewed ? (
      <ChargeCallDetailDrawer
        tenantId={tenantId}
        charge={viewed}
        statusConfig={chargeCallStatusConfig}
        fundName={viewed?.fundId ? fundNames.get(viewed.fundId) : undefined}
        onClose={() => setViewed(null)}
      />
    ) : null;

  // Sous 992 px : cartes (pagination serveur seulement ; une liste locale garde le tableau).
  if (!isDesktop && pagination) {
    return (
      <>
        {drawer}
        <DataView<ChargeCall>
          aria-label={t('Appels de charges')}
          helpId={helpId}
          columns={columns}
          items={items}
          total={pagination.total}
          page={pagination.page}
          pageSize={pagination.limit}
          onPageChange={pagination.onChange}
          loading={loading}
          isReloading={loading}
          search={search}
          export={{ filename: t('Appels de charges'), fetchAll: exportFetchAll }}
          emptyDescription={t(
            'Aucun appel de charges pour le moment : créez le premier avec « Nouvel appel de charges ».'
          )}
          rowKey={item => item.id}
          renderCard={renderCard}
        />
      </>
    );
  }

  return (
    <>
      {drawer}
      <Table
        helpId={helpId}
        exportFilename={t('Appels de charges')}
        rowKey="id"
        columns={columns}
        dataSource={items}
        loading={loading}
        exportFetchAll={exportFetchAll}
        pagination={
          pagination
            ? {
                current: pagination.page,
                pageSize: pagination.limit,
                total: pagination.total,
                showSizeChanger: true,
                pageSizeOptions: [10, 20, 50, 100],
                onChange: pagination.onChange
              }
            : { pageSize: 10, hideOnSinglePage: true }
        }
        search={search}
        locale={search && search.activeCount > 0 ? undefined : { emptyText: t('Aucun appel de charges') }}
        scroll={{ x: 1200 }}
      />
    </>
  );
};

/** L'agence vient de l'URL de la page : « Consulter » n'est proposé que sous une route d'agence. */
const RoutedChargeCallTable: React.FC<ChargeCallTableProps> = props => {
  const { tenantId } = useParams<{ tenantId: string }>();
  return <ChargeCallTableView {...props} tenantId={tenantId} />;
};

export const ChargeCallTable: React.FC<ChargeCallTableProps> = props =>
  useInRouterContext() ? <RoutedChargeCallTable {...props} /> : <ChargeCallTableView {...props} />;
