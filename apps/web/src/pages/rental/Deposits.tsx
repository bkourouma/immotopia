import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { App, Button, Tag, Space, Typography, Empty, Alert, Card, Row, Col, Spin } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined, SafetyOutlined, ArrowUpOutlined, ArrowDownOutlined } from '@ant-design/icons';
import {
  getDeposit,
  createDeposit,
  createDepositMovement,
  applyInspectionDeductions,
  listDepositMovements,
  RentalSecurityDeposit,
  RentalDepositMovement,
  CreateDepositMovementRequest,
  RentalDepositMovementType
} from '../../services/rental-service';
import { DepositMovementForm } from '../../components/rental/DepositMovementForm';
import { Table } from '../../components/primitives';
import { t } from '../../i18n/t';
import { formatMontantLocatif } from '../../lib/rental-labels';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { HelpButton, HelpSectionTitle } from '../../help';

import { activeLocale } from '../../i18n/format';
const { Text, Title } = Typography;

/**
 * Le dépôt renvoyé par l'API porte aussi les cumuls (`held_amount`, …), que
 * l'interface du service ne déclare pas ; les décimaux Prisma arrivent en chaîne.
 */
type DepositWithHold = RentalSecurityDeposit & {
  held_amount?: number | string | null;
  refunded_amount?: number | string | null;
  forfeited_amount?: number | string | null;
};

/**
 * Statut affiché : « Soldé » quand le dépôt a été entièrement restitué ou
 * retenu (solde nul après remboursement ou retenue), « Complet » quand le
 * montant cible est atteint, « En attente » sinon.
 */
function depositStatus(deposit: DepositWithHold): 'SETTLED' | 'COMPLETE' | 'PENDING' {
  const sorti = (Number(deposit.refunded_amount ?? 0) || 0) + (Number(deposit.forfeited_amount ?? 0) || 0);
  if (sorti > 0 && Number(deposit.current_balance) <= 0) return 'SETTLED';
  return Number(deposit.current_balance) >= Number(deposit.target_amount) ? 'COMPLETE' : 'PENDING';
}

/**
 * Sens d'un mouvement sur le montant REMBOURSABLE (détenu moins bloqué) : la
 * collecte, l'ajustement et la libération l'augmentent ; le blocage, le
 * remboursement et la retenue définitive le réduisent.
 */
const MOUVEMENTS_POSITIFS = new Set(['COLLECT', 'ADJUSTMENT', 'RELEASE']);

interface DepositsProps {
  leaseId?: string;
}

export const Deposits: React.FC<DepositsProps> = ({ leaseId: propLeaseId }) => {
  const { message, modal } = App.useApp();

  const { tenantId, leaseId: paramLeaseId } = useParams<{ tenantId: string; leaseId?: string }>();
  const leaseId = propLeaseId || paramLeaseId;
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const peutModifierDepot = ready && (permissions === null || permissions.has('RENTAL_DEPOSITS_EDIT'));
  const peutCreerDepot = ready && (permissions === null || permissions.has('RENTAL_DEPOSITS_CREATE'));
  const [creation, setCreation] = useState(false);
  const [deposit, setDeposit] = useState<DepositWithHold | null>(null);
  const [movements, setMovements] = useState<RentalDepositMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showMovementForm, setShowMovementForm] = useState(false);

  useEffect(() => {
    if (tenantId && leaseId) {
      loadDeposit();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, leaseId]);

  // Movements depend on the deposit id, which is only known once loadDeposit
  // resolves. Calling both in the effect above meant loadMovements always
  // early-returned and movements never appeared on first render.
  useEffect(() => {
    if (tenantId && deposit?.id) {
      loadMovements();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, deposit?.id]);

  // Numéro de la dernière lecture lancée. Sous React.StrictMode l'effet de
  // chargement part deux fois (deux GET simultanés) : seule la réponse de la
  // lecture la plus récente compte, sinon une réponse en erreur pouvait afficher
  // son bandeau « Erreur » à côté des données de l'autre (BUG-2026-11-03-020).
  const lastLoad = useRef(0);

  const loadDeposit = async () => {
    if (!tenantId || !leaseId) return;
    const thisLoad = ++lastLoad.current;
    setLoading(true);
    setError(null);
    try {
      const response = await getDeposit(tenantId, leaseId);
      if (thisLoad !== lastLoad.current) return;
      if (response.success) {
        setDeposit(response.data);
      } else {
        // No deposit yet: it is created server-side on the first movement.
        setDeposit(null);
      }
    } catch (err: any) {
      if (thisLoad !== lastLoad.current) return;
      if (err.response?.status === 404) {
        // Deposit doesn't exist yet, that's okay
        setDeposit(null);
      } else {
        setError(err.response?.data?.message || t('Erreur lors du chargement du dépôt'));
      }
    } finally {
      if (thisLoad === lastLoad.current) setLoading(false);
    }
  };

  const loadMovements = async () => {
    if (!tenantId || !deposit?.id) return;
    try {
      const response = await listDepositMovements(tenantId, deposit.id);
      if (response.success) {
        setMovements(response.data);
      }
    } catch (err: any) {
      console.error('Error loading movements:', err);
    }
  };

  const handleCreateMovement = async (data: CreateDepositMovementRequest) => {
    if (!tenantId || !deposit) return;
    try {
      await createDepositMovement(tenantId, deposit.id, data);
      setShowMovementForm(false);
      await loadDeposit();
      await loadMovements();
      message.success(t('Mouvement enregistré avec succès.'));
    } catch (err: any) {
      const msg = err?.response?.data?.message || t("Erreur lors de l'enregistrement du mouvement.");
      message.error(msg);
      throw err;
    }
  };

  const handleCreateDeposit = async () => {
    if (!tenantId || !leaseId) return;
    setCreation(true);
    try {
      await createDeposit(tenantId, leaseId);
      await loadDeposit();
      message.success(t('Dépôt de garantie créé.'));
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('Erreur lors de la création du dépôt de garantie.'));
    } finally {
      setCreation(false);
    }
  };

  const confirmCreateDeposit = () => {
    modal.confirm({
      title: t('Créer le dépôt de garantie'),
      content: t(
        'Le montant cible est repris du bail. S’il est nul, renseignez le montant du dépôt en modifiant le bail : le montant cible suivra.'
      ),
      okText: t('Créer'),
      cancelText: t('Annuler'),
      onOk: handleCreateDeposit
    });
  };

  const handleApplyInspectionDeductions = async () => {
    const info = deposit?.exit_inspection_deductions;
    if (!tenantId || !leaseId || !info) return;
    try {
      const response = await applyInspectionDeductions(tenantId, leaseId, info.inspectionId);
      await loadDeposit();
      await loadMovements();
      const uncovered = Number(response.data?.uncoveredAmount ?? 0) || 0;
      const currency = deposit?.currency;
      if (uncovered > 0) {
        message.success(
          t('Retenues imputées sur le dépôt : {{applied}}. Reste non couvert par le dépôt : {{uncovered}}.', {
            applied: formatMontantLocatif(response.data.appliedAmount, currency),
            uncovered: formatMontantLocatif(uncovered, currency)
          })
        );
      } else {
        message.success(t('Retenues de l’état des lieux imputées sur le dépôt.'));
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || t("Erreur lors de l'imputation des retenues."));
    }
  };

  const confirmApplyInspectionDeductions = () => {
    const info = deposit?.exit_inspection_deductions;
    if (!info) return;
    modal.confirm({
      title: t('Imputer sur le dépôt'),
      content: t(
        'Une retenue définitive de {{montant}} sera enregistrée sur le dépôt, au titre de l’état des lieux de sortie du {{date}}.',
        { montant: formatMontantLocatif(info.total, deposit?.currency), date: formatDate(info.inspectionDate) }
      ),
      okText: t('Imputer sur le dépôt'),
      cancelText: t('Annuler'),
      onOk: handleApplyInspectionDeductions
    });
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString(activeLocale());
  };

  const formatCurrency = (amount: number, currency: string = 'FCFA') => formatMontantLocatif(amount, currency);

  const getMovementTypeLabel = (type: string) => {
    const typeMap: Record<string, string> = {
      COLLECT: t('Collecte'),
      HOLD: t('Blocage'),
      RELEASE: t('Libération'),
      REFUND: t('Remboursement'),
      FORFEIT: t('Retenue définitive'),
      ADJUSTMENT: t('Ajustement')
    };
    return typeMap[type] || type;
  };

  const getMovementTypeIcon = (type: string) => {
    if (MOUVEMENTS_POSITIFS.has(type)) {
      return <ArrowUpOutlined style={{ color: '#52c41a' }} />;
    }
    if (type === 'REFUND' || type === 'FORFEIT') {
      return <ArrowDownOutlined style={{ color: '#ff4d4f' }} />;
    }
    return <SafetyOutlined style={{ color: '#1890ff' }} />;
  };

  // If used as standalone page (not in tab)
  const isStandalone = !propLeaseId;

  if (loading) {
    const loadingContent = (
      <div style={{ textAlign: 'center', padding: '48px 0' }}>
        <Spin size="large" />
      </div>
    );
    if (isStandalone) {
      return <>{loadingContent}</>;
    }
    return loadingContent;
  }

  const heldAmount = Number(deposit?.held_amount ?? 0) || 0;

  const content = (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <Row gutter={[16, 16]} justify="space-between" align="middle">
          <Col xs={24} sm={24} md={12} lg={14}>
            <Title level={2} style={{ margin: 0 }}>
              <HelpSectionTitle title={t('Dépôt de garantie')} helpId="locatif.depots.onglet" />
            </Title>
            <Text type="secondary">{t('Gérez le dépôt de garantie du bail')}</Text>
          </Col>
          <Col xs={24} sm={24} md={12} lg={10}>
            <div style={{ width: '100%', display: 'flex', justifyContent: 'flex-end' }}>
              {deposit && peutModifierDepot && (
                <Space>
                  <HelpButton helpId="locatif.depots.mouvement" />
                  <Button type="primary" icon={<PlusOutlined />} onClick={() => setShowMovementForm(true)}>
                    {t('Nouveau mouvement')}
                  </Button>
                </Space>
              )}
            </div>
          </Col>
        </Row>

        {error && (
          <Alert
            message={t('Erreur')}
            description={error}
            type="error"
            showIcon
            action={
              <Button size="small" onClick={() => void loadDeposit()}>
                {t('Réessayer')}
              </Button>
            }
            closable
            onClose={() => setError(null)}
          />
        )}

        {deposit ? (
          <>
            <Card>
              <Row gutter={16}>
                <Col xs={24} md={8}>
                  <div>
                    <Text type="secondary">{t('Montant cible')}</Text>
                    <Title level={3} style={{ margin: '8px 0 0 0' }}>
                      {formatCurrency(deposit.target_amount, deposit.currency)}
                    </Title>
                  </div>
                </Col>
                <Col xs={24} md={8}>
                  <div>
                    <Text type="secondary">{t('Solde actuel')}</Text>
                    <HelpButton size="small" helpId="locatif.depots.solde" />
                    <Title level={3} style={{ margin: '8px 0 0 0' }}>
                      {formatCurrency(deposit.current_balance, deposit.currency)}
                    </Title>
                  </div>
                </Col>
                <Col xs={24} md={8}>
                  <div>
                    <Text type="secondary">{t('Statut')}</Text>
                    <div style={{ marginTop: 8 }}>
                      <Tag color={depositStatus(deposit) === 'PENDING' ? 'default' : 'success'}>
                        {depositStatus(deposit) === 'SETTLED'
                          ? t('Soldé')
                          : depositStatus(deposit) === 'COMPLETE'
                            ? t('Complet')
                            : t('En attente')}
                      </Tag>
                    </div>
                  </div>
                </Col>
              </Row>
              {heldAmount > 0 && (
                <Row gutter={16} style={{ marginTop: 16 }}>
                  <Col xs={24} md={8}>
                    <Text type="secondary">{t('Bloqué')}</Text>
                    <Title level={4} style={{ margin: '4px 0 0 0' }}>
                      {formatCurrency(heldAmount, deposit.currency)}
                    </Title>
                  </Col>
                  <Col xs={24} md={8}>
                    <Text type="secondary">{t('Remboursable')}</Text>
                    <Title level={4} style={{ margin: '4px 0 0 0' }}>
                      {formatCurrency(Math.max(0, Number(deposit.current_balance) - heldAmount), deposit.currency)}
                    </Title>
                  </Col>
                </Row>
              )}
            </Card>

            {deposit.exit_inspection_deductions && !deposit.exit_inspection_deductions.applied && (
              <Alert
                type="info"
                showIcon
                message={t('État des lieux de sortie du {{date}} : {{montant}} de retenues à imputer sur le dépôt.', {
                  date: formatDate(deposit.exit_inspection_deductions.inspectionDate),
                  montant: formatCurrency(deposit.exit_inspection_deductions.total, deposit.currency)
                })}
                action={
                  peutModifierDepot ? (
                    <Button type="primary" size="small" onClick={confirmApplyInspectionDeductions}>
                      {t('Imputer sur le dépôt')}
                    </Button>
                  ) : undefined
                }
              />
            )}
            {deposit.exit_inspection_deductions?.applied && (
              <Text type="secondary">{t('Retenues de l’état des lieux imputées')}</Text>
            )}

            {showMovementForm && peutModifierDepot && (
              <Card>
                <DepositMovementForm
                  tenantId={tenantId!}
                  deposit={deposit}
                  leaseId={leaseId}
                  onSubmit={handleCreateMovement}
                  onCancel={() => setShowMovementForm(false)}
                />
              </Card>
            )}

            <Card title={t('Historique des mouvements')}>
              <Table
                helpId="locatif.depots.historique"
                exportFilename={t('Historique des mouvements')}
                dataSource={movements}
                loading={loading}
                rowKey="id"
                scroll={{ x: 'max-content' }}
                locale={{
                  emptyText: t('Aucun mouvement enregistré')
                }}
                columns={[
                  {
                    title: t('Date'),
                    key: 'created_at',
                    render: (_, record) => formatDate(record.created_at)
                  },
                  {
                    title: t('Type'),
                    key: 'type',
                    render: (_, record) => (
                      <Space>
                        {getMovementTypeIcon(record.type)}
                        <span>{getMovementTypeLabel(record.type)}</span>
                      </Space>
                    )
                  },
                  {
                    title: t('Montant'),
                    key: 'amount',
                    // Montant signé, en nombre pur : Excel peut le sommer.
                    exportValue: record =>
                      MOUVEMENTS_POSITIFS.has(record.type) ? Number(record.amount) : -Number(record.amount),
                    render: (_, record) => {
                      const isPositive = MOUVEMENTS_POSITIFS.has(record.type);
                      return (
                        <Text type={isPositive ? 'success' : 'danger'} strong>
                          {isPositive ? '+' : '-'}
                          {formatCurrency(record.amount, record.currency)}
                        </Text>
                      );
                    }
                  },
                  {
                    title: t('Note'),
                    key: 'note',
                    render: (_, record) => record.note || '-'
                  }
                ]}
              />
            </Card>
          </>
        ) : (
          // En cas d'échec du chargement, le bandeau d'erreur parle seul : dire
          // « aucun dépôt configuré » serait faux.
          !error && (
            <Empty description={t('Aucun dépôt de garantie configuré pour ce bail')}>
              {peutCreerDepot && (
                <Button type="primary" icon={<PlusOutlined />} loading={creation} onClick={confirmCreateDeposit}>
                  {t('Créer le dépôt de garantie')}
                </Button>
              )}
            </Empty>
          )
        )}
      </Space>
    </>
  );

  if (isStandalone) {
    return <>{content}</>;
  }

  return content;
};
