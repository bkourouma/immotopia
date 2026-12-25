import React from 'react';
import { Alert, Descriptions, Drawer, Skeleton } from 'antd';
import { useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { getRetention } from '../../services/finance-retentions-service';
import { RETENTION_SOURCE_TYPE_LABELS, RETENTION_STATUS_LABELS } from '../../types/finance-retentions-types';
import { detailKey, STALE_TIME } from '../../lib/query-keys';
import { MoneyValue } from '../primitives';
import { activeLocale } from '../../i18n/format';
import { HelpSectionTitle } from '../../help';
import { t } from '../../i18n/t';

interface Props {
  tenantId: string;
  /** `null` : panneau fermé. */
  retentionId: string | null;
  onClose: () => void;
}

function formatDay(value: string | null): string {
  if (!value) return '—';
  const day = dayjs(value);
  return day.isValid() ? day.format('DD/MM/YYYY') : '—';
}

/** Détail d'une retenue de garantie, en lecture seule. */
export const RetentionDetailDrawer: React.FC<Props> = ({ tenantId, retentionId, onClose }) => {
  const {
    data: retention,
    isPending,
    error
  } = useQuery({
    queryKey: detailKey('retentions', tenantId, retentionId ?? ''),
    queryFn: () => getRetention(tenantId, retentionId as string),
    enabled: Boolean(retentionId),
    staleTime: STALE_TIME.list
  });

  return (
    <Drawer
      title={<HelpSectionTitle title={t('Détail de la retenue')} helpId="finance.retenues.tableau" />}
      open={Boolean(retentionId)}
      onClose={onClose}
      destroyOnHidden
      width={520}
    >
      {error ? (
        <Alert type="error" showIcon message={t('Impossible de charger le détail de la retenue.')} />
      ) : isPending || !retention ? (
        <Skeleton active />
      ) : (
        <Descriptions column={1} bordered size="small">
          <Descriptions.Item label={t('Pièce retenue')}>{retention.sourceLabel}</Descriptions.Item>
          <Descriptions.Item label={t('Nature de la pièce')}>
            {RETENTION_SOURCE_TYPE_LABELS[retention.sourceType]}
          </Descriptions.Item>
          <Descriptions.Item label={t('Tiers')}>{retention.thirdPartyLabel}</Descriptions.Item>
          <Descriptions.Item label={t('Chantier')}>{retention.siteLabel ?? t('Hors chantier')}</Descriptions.Item>
          <Descriptions.Item label={t('Montant de la pièce')}>
            <MoneyValue value={retention.baseAmount} />
          </Descriptions.Item>
          <Descriptions.Item label={t('Taux')}>
            {`${retention.ratePercent.toLocaleString(activeLocale(), { maximumFractionDigits: 2 })} %`}
          </Descriptions.Item>
          <Descriptions.Item label={t('Retenu')}>
            <MoneyValue value={retention.amount} />
          </Descriptions.Item>
          <Descriptions.Item label={t('Statut')}>{RETENTION_STATUS_LABELS[retention.status]}</Descriptions.Item>
          <Descriptions.Item label={t('Posée le')}>{formatDay(retention.createdAt)}</Descriptions.Item>
          <Descriptions.Item label={t('Libération prévue')}>
            {formatDay(retention.plannedReleaseDate)}
          </Descriptions.Item>
          <Descriptions.Item label={t('Libérée le')}>{formatDay(retention.releasedAt)}</Descriptions.Item>
        </Descriptions>
      )}
    </Drawer>
  );
};
