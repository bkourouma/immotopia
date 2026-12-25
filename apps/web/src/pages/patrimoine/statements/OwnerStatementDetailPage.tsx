import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, App, Button, Card, Descriptions, Space, Tag } from 'antd';
import {
  getOwnerStatementById,
  recomputeOwnerStatement,
  updateOwnerStatementStatus
} from '../../../services/patrimoine-service';
import type { OwnerStatement } from '../../../types/patrimoine-types';
import { useAuth } from '../../../hooks/useAuth';
import { ConfirmAction, MoneyValue, PageHeader, StateBlock, StatusTag, Table } from '../../../components/primitives';
import { OwnerStatementSecureLinks } from '../../../components/patrimoine/OwnerStatementSecureLinks';
import {
  isLegacyStatement,
  statementStatusLabel,
  totalDepositRetained,
  totalWithholdingTax
} from '../../../components/patrimoine/owner-statement-helpers';
import { t } from '../../../i18n/t';
import { statementApiErrorMessage } from './statement-errors';

import { activeLocale } from '../../../i18n/format';
function statementItemTypeLabel(type: OwnerStatement['items'][number]['type']): string {
  if (type === 'RENT_COLLECTED') return t('Loyer encaissé');
  if (type === 'EXPENSE_DEDUCTED') return t('Dépense déduite');
  if (type === 'MANAGEMENT_FEE') return t('Honoraires de gestion');
  if (type === 'MANAGEMENT_FEE_VAT') return t('TVA sur honoraires');
  if (type === 'ADVANCE') return t('Avance');
  if (type === 'OTHER') return t('Autre');
  return type;
}

function ownerLabel(statement: OwnerStatement): string {
  const fullName = `${statement.owner?.firstName || ''} ${statement.owner?.lastName || ''}`.trim();
  return fullName || statement.owner?.email || statement.ownerContactId;
}

function propertyLabel(item: OwnerStatement['items'][number]): string {
  return item.property?.title || item.property?.internalReference || item.propertyId;
}

/** « 10 % », « 12,5 % ». */
function rateLabel(rate: number | string | null): string {
  if (rate === null || rate === undefined) return '';
  return `${Number(rate).toLocaleString(activeLocale())} %`;
}

export const OwnerStatementDetailPage: React.FC = () => {
  const { message } = App.useApp();
  const { tenantId, id } = useParams<{ tenantId: string; id: string }>();
  const { tenantMembership, hasPermission } = useAuth();
  const effectiveTenantId = tenantId || tenantMembership?.tenantId;

  const [loading, setLoading] = useState(true);
  const [recomputing, setRecomputing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statement, setStatement] = useState<OwnerStatement | null>(null);

  const load = useCallback(async () => {
    if (!effectiveTenantId || !id) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getOwnerStatementById(effectiveTenantId, id);
      setStatement(data);
    } catch (e: any) {
      setError(statementApiErrorMessage(e, t('Erreur de chargement du détail du relevé')));
    } finally {
      setLoading(false);
    }
  }, [effectiveTenantId, id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRecompute = async () => {
    if (!effectiveTenantId || !statement) return;
    setRecomputing(true);
    try {
      const data = await recomputeOwnerStatement(effectiveTenantId, statement.id);
      setStatement(data);
      message.success(t('Relevé recalculé. Vérifiez-le avant de le renvoyer au propriétaire.'));
    } catch (e: any) {
      message.error(statementApiErrorMessage(e, t('Échec du recalcul du relevé')));
    } finally {
      setRecomputing(false);
    }
  };

  const handleStatus = async (status: 'DRAFT' | 'SENT') => {
    if (!effectiveTenantId || !statement) return;
    try {
      await updateOwnerStatementStatus(effectiveTenantId, statement.id, status);
      message.success(status === 'SENT' ? t('Relevé marqué comme envoyé.') : t('Relevé repassé en brouillon.'));
      await load();
    } catch (e: any) {
      message.error(statementApiErrorMessage(e, t('Échec de la modification du relevé')));
    }
  };

  const legacy = statement ? isLegacyStatement(statement) : false;
  const canEdit = Boolean(effectiveTenantId && hasPermission?.(effectiveTenantId, 'OWNER_STATEMENTS_EDIT'));

  // « Payé » ne vient que d'un reversement ; un relevé de l'ancien calcul ne se marque pas envoyé.
  const statusActions = () => {
    if (!statement || !canEdit) return null;
    if (statement.status === 'DRAFT' && !legacy) {
      return (
        <ConfirmAction
          title={t('Marquer ce relevé comme envoyé ?')}
          description={t('À utiliser pour une remise en main propre : aucun message n’est envoyé au propriétaire.')}
          okText={t('Marquer comme envoyé')}
          onConfirm={() => handleStatus('SENT')}
        >
          <Button>{t('Marquer comme envoyé')}</Button>
        </ConfirmAction>
      );
    }
    if (statement.status === 'SENT') {
      return (
        <ConfirmAction
          title={t('Repasser ce relevé en brouillon ?')}
          okText={t('Repasser en brouillon')}
          onConfirm={() => handleStatus('DRAFT')}
        >
          <Button>{t('Repasser en brouillon')}</Button>
        </ConfirmAction>
      );
    }
    return null;
  };

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={t('Détail du relevé')}
        subtitle={statement ? `${ownerLabel(statement)} · ${statement.period}` : undefined}
        breadcrumbs={[
          { label: t('Relevés de gérance'), to: `/tenant/${effectiveTenantId}/patrimoine/statements` },
          { label: t('Détail du relevé') }
        ]}
      />
      {error && !statement ? (
        <Card>
          <StateBlock variant="error" title={error} onRetry={() => void load()} />
        </Card>
      ) : null}

      {statement && legacy ? (
        <Alert
          type="warning"
          showIcon
          message={t("Relevé calculé selon l'ancienne méthode")}
          description={
            statement.status === 'PAID'
              ? t(
                  "Le loyer du contrat y figure comme loyer encaissé, et aucun honoraire n'est déduit. Ce relevé est déjà réglé : il ne peut plus être recalculé, l'écart se régularise sur le relevé suivant."
                )
              : t(
                  "Le loyer du contrat y figure comme loyer encaissé, et aucun honoraire n'est déduit. Recalculez-le avant de l'envoyer : il repassera en brouillon."
                )
          }
          action={
            statement.status !== 'PAID' ? (
              <Button type="primary" loading={recomputing} onClick={() => void handleRecompute()}>
                {t('Recalculer')}
              </Button>
            ) : undefined
          }
        />
      ) : null}

      {/* Taux nul ET aucun honoraire : rien n'était paramétré. Un taux nul avec
          des honoraires veut seulement dire que les baux du relevé n'ont pas
          tous le même taux. Sans aucun encaissement, il n'y a rien à déduire :
          pas d'alerte. */}
      {statement &&
      !legacy &&
      statement.managementFeeRate === null &&
      Number(statement.totalManagementFees) === 0 &&
      Number(statement.totalRevenue) > 0 ? (
        <Alert
          type="info"
          showIcon
          message={t("Aucun honoraire déduit : le taux de l'agence n'était pas fixé au moment du calcul")}
          description={
            <Space wrap>
              <Link to={`/tenant/${effectiveTenantId}/settings/finance`}>{t('Fixer le taux d’honoraires')}</Link>
              {statement.status === 'DRAFT' ? (
                <Button size="small" loading={recomputing} onClick={() => void handleRecompute()}>
                  {t('Recalculer')}
                </Button>
              ) : null}
            </Space>
          }
        />
      ) : null}

      {error && !statement ? null : (
        <>
          <Card loading={loading} extra={statusActions()} title={t('Relevé')}>
            {statement ? (
              <Descriptions bordered column={{ xs: 1, sm: 2 }}>
                <Descriptions.Item label={t('Période')}>{statement.period}</Descriptions.Item>
                <Descriptions.Item label={t('Statut')}>
                  <Space size={4} wrap>
                    <StatusTag status={statement.status} label={statementStatusLabel(statement.status)} />
                    {legacy ? <StatusTag status="LEGACY" tone="warning" label={t('Ancien calcul')} /> : null}
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label={t('Propriétaire')} span="filled">
                  {ownerLabel(statement)}
                </Descriptions.Item>

                {legacy ? (
                  <>
                    <Descriptions.Item label={t('Loyers (loyer du contrat)')}>
                      <MoneyValue value={statement.totalRevenue} />
                    </Descriptions.Item>
                    <Descriptions.Item label={t('Dépenses')}>
                      <MoneyValue value={statement.totalExpenses} />
                    </Descriptions.Item>
                  </>
                ) : (
                  <>
                    <Descriptions.Item label={t('Loyers appelés')}>
                      <MoneyValue value={statement.totalRentDue} />
                    </Descriptions.Item>
                    <Descriptions.Item label={t('Loyers encaissés')}>
                      <MoneyValue value={statement.totalRevenue} />
                    </Descriptions.Item>
                    <Descriptions.Item label={t('Restant dû par les locataires')} span="filled">
                      <MoneyValue value={statement.totalArrears} />
                    </Descriptions.Item>
                    <Descriptions.Item
                      label={
                        statement.managementFeeRate !== null
                          ? t('Honoraires de gestion ({{rate}})', { rate: rateLabel(statement.managementFeeRate) })
                          : t('Honoraires de gestion')
                      }
                    >
                      <MoneyValue value={statement.totalManagementFees} />
                    </Descriptions.Item>
                    <Descriptions.Item
                      label={
                        statement.vatRate !== null
                          ? t('TVA sur honoraires ({{rate}})', { rate: rateLabel(statement.vatRate) })
                          : t('TVA sur honoraires')
                      }
                    >
                      <MoneyValue value={statement.totalManagementFeesVat} />
                    </Descriptions.Item>
                    <Descriptions.Item label={t('Dépenses')} span="filled">
                      <MoneyValue value={statement.totalExpenses} />
                    </Descriptions.Item>
                    <Descriptions.Item label={t('Retenue à la source')}>
                      <MoneyValue value={totalWithholdingTax(statement)} />
                    </Descriptions.Item>
                    <Descriptions.Item label={t('Dépôt de garantie conservé')}>
                      <MoneyValue value={totalDepositRetained(statement)} />
                    </Descriptions.Item>
                  </>
                )}

                <Descriptions.Item label={t('Net à reverser')}>
                  <strong>
                    <MoneyValue value={statement.netAmount} signed />
                  </strong>
                </Descriptions.Item>
                <Descriptions.Item label={t('Envoyé le')}>
                  {statement.sentAt ? new Date(statement.sentAt).toLocaleString(activeLocale()) : '-'}
                </Descriptions.Item>
              </Descriptions>
            ) : null}
          </Card>

          <Card title={t('Lignes du relevé')} loading={loading}>
            <Table
              helpId="patrimoine.releve.lignes"
              exportFilename={t('Lignes du relevé')}
              scroll={{ x: 'max-content' }}
              rowKey="id"
              dataSource={statement?.items ?? []}
              pagination={false}
              columns={[
                {
                  title: t('Bien'),
                  key: 'property',
                  render: (_: unknown, record: OwnerStatement['items'][number]) => propertyLabel(record)
                },
                { title: t('Libellé'), dataIndex: 'label' },
                {
                  title: t('Type'),
                  dataIndex: 'type',
                  render: (value: OwnerStatement['items'][number]['type']) => <Tag>{statementItemTypeLabel(value)}</Tag>
                },
                {
                  title: t('Montant'),
                  dataIndex: 'amount',
                  align: 'end' as const,
                  render: (value: number) => <MoneyValue value={value} />
                }
              ]}
            />
          </Card>
        </>
      )}

      {statement && effectiveTenantId ? (
        <OwnerStatementSecureLinks tenantId={effectiveTenantId} statementId={statement.id} />
      ) : null}
    </Space>
  );
};
