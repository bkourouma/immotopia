import React, { useEffect, useState } from 'react';
import { App, Card, List, Row, Col, Typography } from 'antd';
import { getTenantActivity, TenantActivity } from '../../../services/admin-subscription-service';
import { StatCard, StatusTag, StateBlock, SkeletonDetail } from '../../primitives';
import { getModuleKeyLabelFr } from '../../../constants/module-labels';
import { activeLocale } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { HelpButton } from '../../../help';

const { Text } = Typography;

/**
 * Onglet Activité de la fiche agence (lot G4).
 *
 * Branche `GET /api/admin/tenants/:tenantId/activity`, jamais affiché jusque
 * là (constat #10 du plan multi-tenant). Ne pas confondre avec
 * `GET .../stats`, déjà utilisé par l'onglet Statistiques : deux endpoints,
 * deux formes de réponse différentes.
 */

function formatDateTime(value: string | null | undefined): string {
  if (!value) return t('Jamais');
  return new Date(value).toLocaleDateString(activeLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export const ActivityTab: React.FC<{ tenantId: string }> = ({ tenantId }) => {
  const { message } = App.useApp();
  const [activity, setActivity] = useState<TenantActivity | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    getTenantActivity(tenantId)
      .then(data => {
        if (!cancelled) setActivity(data);
      })
      .catch((err: any) => {
        if (!cancelled) {
          setFailed(true);
          message.error(err.response?.data?.message || t("Erreur lors du chargement de l'activité"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, attempt]);

  if (loading) {
    return <SkeletonDetail aria-label={t("Chargement de l'activité")} />;
  }

  if (failed) {
    return <StateBlock variant="error" onRetry={() => setAttempt(n => n + 1)} />;
  }

  if (!activity) {
    return <StateBlock variant="empty" title={t("Aucune donnée d'activité pour cette agence.")} description="" />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <HelpButton helpId="administration.plateforme-agences.detail.activite" />
      </div>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={8}>
          <StatCard label={t('Collaborateurs')} value={activity.memberships.total} />
        </Col>
        <Col xs={24} sm={8}>
          <StatCard label={t('Collaborateurs actifs')} value={activity.memberships.active} tone="positive" />
        </Col>
        <Col xs={24} sm={8}>
          <StatCard label={t('Collaborateurs désactivés')} value={activity.memberships.disabled} tone="warning" />
        </Col>
      </Row>

      <Card title={t('Dernière connexion')}>
        <Text>{formatDateTime(activity.lastLogin)}</Text>
      </Card>

      {activity.subscription && (
        <Card title={t('Abonnement')}>
          <p>
            {/* `plan` est `null` pour une agence créée avec des packs (planKey
                déprécié, BUG-2026-09-28-002) : pas de nom d'offre à afficher
                dans ce cas, seulement le statut. */}
            {activity.subscription.plan
              ? t('Offre {{value}}', { value: activity.subscription.plan })
              : t('Abonnement par packs')}{' '}
            — <StatusTag status={activity.subscription.status} />
          </p>
          <p>
            {t('Fin de la période en cours : {{value}}', {
              value: formatDateTime(activity.subscription.currentPeriodEnd)
            })}
          </p>
        </Card>
      )}

      {activity.modules && (
        <Card title={t('Modules activés ({{value}})', { value: activity.modules.enabled })}>
          <List
            size="small"
            dataSource={activity.modules.modules}
            locale={{ emptyText: t('Aucun module activé') }}
            renderItem={item => (
              <List.Item>
                <Text>{getModuleKeyLabelFr(item.key)}</Text>
                <Text type="secondary">{formatDateTime(item.enabledAt)}</Text>
              </List.Item>
            )}
          />
        </Card>
      )}
    </div>
  );
};
