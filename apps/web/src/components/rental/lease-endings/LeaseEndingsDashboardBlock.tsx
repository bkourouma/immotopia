import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, Skeleton, Typography } from 'antd';
import {
  getLeaseEndingCounters,
  type LeaseEndingCounterKey,
  type LeaseEndingCounters
} from '../../../services/lease-endings-service';
import { t } from '../../../i18n/t';

const { Text } = Typography;

const COUNTER_KEYS: LeaseEndingCounterKey[] = [
  'overdue',
  'actionRequired',
  'tacitRenewalPlanned',
  'noticesInProgress',
  'exitsInProgress',
  'inLitigation'
];

function counterLabel(key: LeaseEndingCounterKey): string {
  switch (key) {
    case 'overdue':
      return t('Échus à régulariser');
    case 'actionRequired':
      return t('Action requise avant le terme');
    case 'tacitRenewalPlanned':
      return t('Reconduction tacite prévue');
    case 'noticesInProgress':
      return t('Congés et préavis en cours');
    case 'exitsInProgress':
      return t('Sorties en cours');
    default:
      return t('En contentieux');
  }
}

/**
 * Bloc « Fins de bail » du tableau de bord (spec 053, partie B) : les six
 * compteurs de la période de 90 jours, chacun menant à l'écran filtré. Un échec
 * de lecture reste discret et ne perturbe pas le reste du tableau de bord.
 */
export const LeaseEndingsDashboardBlock: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const navigate = useNavigate();
  const [counters, setCounters] = useState<LeaseEndingCounters | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    getLeaseEndingCounters(tenantId, { period: '90d' })
      .then(result => {
        if (!cancelled) setCounters(result.counters);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  const base = `/tenant/${tenantId}/rental/lease-endings`;

  return (
    <Card
      title={t('Fins de bail')}
      size="small"
      style={{ marginBlockEnd: 16 }}
      extra={
        <Button type="link" onClick={() => navigate(base)}>
          {t('Voir toutes les fins de bail')}
        </Button>
      }
    >
      {loading ? (
        <Skeleton active paragraph={{ rows: 1 }} title={false} />
      ) : failed || !counters ? (
        <Text type="secondary">{t('Les fins de bail ne sont pas disponibles pour le moment.')}</Text>
      ) : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          {COUNTER_KEYS.map(key => (
            <Button
              key={key}
              type="default"
              onClick={() => navigate(`${base}?counter=${key}`)}
              aria-label={`${counterLabel(key)} : ${counters[key] ?? 0}`}
              style={{ height: 'auto', padding: '8px 12px', whiteSpace: 'normal', textAlign: 'start' }}
            >
              <div style={{ fontSize: 24, fontWeight: 600 }}>{counters[key] ?? 0}</div>
              <div>{counterLabel(key)}</div>
            </Button>
          ))}
        </div>
      )}
    </Card>
  );
};

export default LeaseEndingsDashboardBlock;
