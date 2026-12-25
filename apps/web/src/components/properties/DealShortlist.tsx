import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Card, List, Select, Space, Tag, Typography } from 'antd';
import { getMatches, updatePropertyStatus } from '../../services/crm-service';
import type { CrmDealPropertyStatus } from '../../types/crm-types';
import { dealPropertyStatusLabel, dealPropertyStatusLabels } from '../../utils/crm-labels';
import { writeErrorMessage } from '../../utils/error-handler';
import { t } from '../../i18n/t';
import { StateBlock } from '../primitives';

interface ShortlistItem {
  id: string;
  propertyId: string;
  matchScore: number | null;
  status: CrmDealPropertyStatus;
  property?: { id: string; title: string; internalReference: string } | null;
}

interface DealShortlistProps {
  tenantId: string;
  dealId: string;
  /** Changer la valeur recharge la sélection (après un ajout). */
  refreshKey: number;
  onLoaded?: (propertyIds: string[]) => void;
}

/** Correspondances déjà retenues pour l'affaire, avec leur statut. */
export function DealShortlist({ tenantId, dealId, refreshKey, onLoaded }: DealShortlistProps) {
  const { message } = App.useApp();
  const [items, setItems] = useState<ShortlistItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    getMatches(tenantId, dealId)
      .then(response => {
        if (!active) return;
        const list = (response?.matches ?? []) as unknown as ShortlistItem[];
        setItems(list);
        onLoaded?.(list.map(item => item.propertyId));
      })
      .catch(error => {
        if (!active) return;
        // Sans le droit de consulter les correspondances, le bloc n'est pas affiché.
        if (error?.response?.status === 403) setForbidden(true);
        else setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId, dealId, refreshKey, attempt]);

  const changeStatus = async (item: ShortlistItem, status: CrmDealPropertyStatus) => {
    setUpdatingId(item.propertyId);
    try {
      await updatePropertyStatus(tenantId, dealId, item.propertyId, status);
      setItems(previous => previous.map(row => (row.id === item.id ? { ...row, status } : row)));
      message.success(t('Statut du bien mis à jour'));
    } catch (error) {
      message.error(
        writeErrorMessage(
          error,
          t('Erreur lors de la mise à jour du statut'),
          t("Vous n'avez pas les droits nécessaires pour modifier la shortlist.")
        )
      );
    } finally {
      setUpdatingId(null);
    }
  };

  if (forbidden) return null;

  const statusOptions = Object.keys(dealPropertyStatusLabels()).map(value => ({
    value: value as CrmDealPropertyStatus,
    label: dealPropertyStatusLabel(value)
  }));

  return (
    <Card title={t('Biens sélectionnés pour cette affaire')}>
      {failed ? (
        <StateBlock
          variant="error"
          description={t('Impossible de charger les biens sélectionnés.')}
          onRetry={() => setAttempt(value => value + 1)}
        />
      ) : (
        <List
          loading={loading}
          dataSource={items}
          locale={{ emptyText: t('Aucun bien sélectionné pour le moment') }}
          renderItem={item => {
            const title = item.property?.title || item.property?.internalReference || t('Bien');
            return (
              <List.Item key={item.id}>
                <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
                  <Space wrap>
                    <Link to={`/tenant/${tenantId}/properties/${item.propertyId}`}>{title}</Link>
                    {item.property?.internalReference ? (
                      <Typography.Text type="secondary">{item.property.internalReference}</Typography.Text>
                    ) : null}
                    {item.matchScore !== null && item.matchScore !== undefined ? (
                      <Tag>
                        {Math.round(item.matchScore)}
                        {t('% de correspondance')}
                      </Tag>
                    ) : null}
                  </Space>
                  <Select
                    aria-label={`${t('Statut du bien dans la sélection')} : ${title}`}
                    style={{ minWidth: 180 }}
                    value={item.status}
                    options={statusOptions}
                    loading={updatingId === item.propertyId}
                    disabled={updatingId !== null}
                    onChange={status => void changeStatus(item, status)}
                  />
                </Space>
              </List.Item>
            );
          }}
        />
      )}
    </Card>
  );
}
