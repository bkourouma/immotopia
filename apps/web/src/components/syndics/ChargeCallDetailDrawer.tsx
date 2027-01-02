import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Descriptions, Drawer, Spin, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { MoneyValue } from '../primitives/MoneyValue';
import { Table } from '../primitives';
import { getChargeCall } from '../../services/syndic-service';
import { ChargeCall, ChargeCallStatus, ChargePayment } from '../../types/syndic-types';
import { formatLotLabel } from '../../utils/syndic-lot-label';
import { displayCurrency } from '../../utils/syndic-currency';
import { paymentMethodLabel } from './labels';
import { dateFormat } from '../../i18n/format';
import { t } from '../../i18n/t';
import { useBreakpoint } from '../../hooks/useBreakpoint';

const { Title, Text } = Typography;

/** Champs que `GET .../charges/:chargeId` renvoie en plus de ceux de la liste. */
type ChargeCallDetail = ChargeCall & {
  noticeSentAt?: string | null;
  lot?: ChargeCall['lot'] & {
    owner?: { firstName?: string | null; lastName?: string | null; legalName?: string | null } | null;
  };
};

function ownerName(call: ChargeCallDetail): string {
  const owner = call.lot?.owner;
  if (!owner) return '—';
  return owner.legalName || [owner.firstName, owner.lastName].filter(Boolean).join(' ') || '—';
}

const day = (value?: string | null) => (value ? dayjs(value).format(dateFormat('short')) : '—');

interface ChargeCallDetailDrawerProps {
  tenantId: string;
  /** Appel cliqué dans la liste ; `null` : tiroir fermé. */
  charge: ChargeCall | null;
  /** Libellés et couleurs des statuts (ceux du tableau). */
  statusConfig: Record<ChargeCallStatus, { color: string; label: string }>;
  fundName?: string;
  onClose: () => void;
}

/** Fiche d'un appel de charges, en lecture seule : montants, échéance et règlements affectés. */
export const ChargeCallDetailDrawer: React.FC<ChargeCallDetailDrawerProps> = ({
  tenantId,
  charge,
  statusConfig,
  fundName,
  onClose
}) => {
  const [detail, setDetail] = useState<ChargeCallDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { isMobile } = useBreakpoint();
  const chargeId = charge?.id;
  const syndicId = charge?.syndicateId;

  useEffect(() => {
    if (!chargeId || !syndicId) return;
    let cancelled = false;
    setDetail(null);
    setError(null);
    getChargeCall(tenantId, syndicId, chargeId)
      .then(data => {
        if (!cancelled) setDetail(data);
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.response?.data?.error || t("Impossible de charger l'appel de charges"));
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, syndicId, chargeId, attempt]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);

  // Jamais la fiche d'un autre appel pendant le chargement du suivant.
  const call = detail && detail.id === chargeId ? detail : null;
  const currency = displayCurrency(call?.currency);
  const money = (value: number | string | undefined) => <MoneyValue value={value ?? 0} currency={currency} />;

  const columns: ColumnsType<ChargePayment> = [
    { title: t('Date'), dataIndex: 'paidAt', key: 'paidAt', render: (value: string) => day(value) },
    {
      title: t('Moyen de paiement'),
      dataIndex: 'method',
      key: 'method',
      render: (value: string | null) => paymentMethodLabel(value) || '—'
    },
    { title: t('Référence'), dataIndex: 'reference', key: 'reference', render: (value: string | null) => value || '—' },
    {
      title: t('Origine'),
      dataIndex: 'source',
      key: 'source',
      render: (value: ChargePayment['source']) => (value === 'ADVANCE' ? t('Avance') : t('Paiement'))
    },
    {
      title: t('Montant'),
      dataIndex: 'amount',
      key: 'amount',
      align: 'end',
      exportValue: row => Number(row.amount),
      render: (value: number | string) => money(value)
    }
  ];

  return (
    <Drawer
      title={charge ? t('Appel de charges {{period}}', { period: charge.period }) : t('Appel de charges')}
      open={Boolean(charge)}
      onClose={onClose}
      width={isMobile ? '100%' : 640}
      destroyOnHidden
    >
      {error ? (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button size="small" onClick={retry}>
              {t('Réessayer')}
            </Button>
          }
        />
      ) : !call ? (
        <div style={{ padding: 24, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : (
        <>
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label={t('Lot')}>{formatLotLabel(call.lot, call.lotId)}</Descriptions.Item>
            <Descriptions.Item label={t('Copropriétaire')}>{ownerName(call)}</Descriptions.Item>
            <Descriptions.Item label={t('Statut')}>
              <Tag color={statusConfig[call.status].color}>{statusConfig[call.status].label}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('Montant')}>{money(call.amount)}</Descriptions.Item>
            <Descriptions.Item label={t('Payé')}>{money(call.paidAmount)}</Descriptions.Item>
            <Descriptions.Item label={t('Reste')}>{money(call.outstandingAmount)}</Descriptions.Item>
            <Descriptions.Item label={t('Échéance')}>{day(call.dueDate)}</Descriptions.Item>
            {call.periodStart && call.periodEnd ? (
              <Descriptions.Item label={t('Période couverte')}>
                {day(call.periodStart)} – {day(call.periodEnd)}
              </Descriptions.Item>
            ) : null}
            {call.fundId ? <Descriptions.Item label={t('Fonds')}>{fundName ?? t('Fonds')}</Descriptions.Item> : null}
            <Descriptions.Item label={t('Créé le')}>{day(call.createdAt)}</Descriptions.Item>
            <Descriptions.Item label={t('Dernier avis envoyé le')}>{day(call.noticeSentAt)}</Descriptions.Item>
          </Descriptions>
          <Title level={5} style={{ marginBlockStart: 24 }}>
            {t('Règlements affectés')}
          </Title>
          {call.payments && call.payments.length > 0 ? (
            <Table<ChargePayment>
              exportFilename={t('Règlements affectés')}
              rowKey="id"
              columns={columns}
              dataSource={call.payments}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              scroll={{ x: 520 }}
            />
          ) : (
            <Text type="secondary">{t('Aucun règlement pour le moment')}</Text>
          )}
        </>
      )}
    </Drawer>
  );
};
