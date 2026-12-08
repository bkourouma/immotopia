import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Card,
  Button,
  Tag,
  Space,
  Row,
  Col,
  Typography,
  Alert,
  Descriptions,
  Empty,
  Tabs,
  List,
  Statistic
} from 'antd';
import type { TabsProps } from 'antd';
import {
  ArrowLeftOutlined,
  FileTextOutlined,
  UserOutlined,
  CalendarOutlined,
  DollarOutlined,
  SafetyOutlined,
  WalletOutlined
} from '@ant-design/icons';
import { ownerPortalService } from '../../services/ownerPortalService';
import { ListSearch, Table } from '../../components/primitives';
import { listPagination, noResults, useLeaseDetailsSearch, useLeaseTabs } from './search/useLeaseDetailsSearch';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { PageHeader, SkeletonDetail, StateBlock } from '../../components/primitives';

import { activeLocale, formatFcfa } from '../../i18n/format';
const { Title, Text } = Typography;
const { TabPane } = Tabs;

interface LeaseDetailsData {
  lease: {
    id: string;
    lease_number: string;
    start_date: string;
    end_date: string | null;
    rent_amount: number;
    service_charge_amount: number;
    security_deposit_amount: number;
    status: string;
    property: {
      id: string;
      address: string;
      title: string;
    };
    primaryRenter: {
      user: {
        fullName: string;
        email: string;
      };
    };
    coRenters: Array<{
      user: {
        fullName: string;
        email: string;
      };
    }>;
  };
  installments: Array<{
    id: string;
    period_year: number;
    period_month: number;
    due_date: string;
    status: string;
    amount_rent: number;
    amount_service: number;
    amount_other_fees: number;
    penalty_amount: number;
    amount_paid: number;
  }>;
  paymentHistory: Array<{
    id: string;
    amount: number;
    succeeded_at: string;
    method: string;
    allocations: Array<{
      amount: number;
      installment: {
        period_year: number;
        period_month: number;
      };
    }>;
  }>;
  balance: {
    totalDue: number;
    totalPaid: number;
    /** Reste dû : échéances exigibles (échues) non soldées. */
    remaining: number;
    /** Échéances à venir non soldées, séparées du reste dû. */
    upcoming: number;
  };
  deposit: {
    target_amount: number;
    held_amount: number;
    /** Solde actuel du dépôt (collecté - remboursé - confisqué) : le montant détenu. */
    current_balance?: number;
    refunded_amount: number;
    movements: Array<{
      id: string;
      type: string;
      amount: number;
      created_at: string;
      note: string | null;
    }>;
  } | null;
}

const formatCurrency = (amount: number) => {
  return formatFcfa(amount);
};

const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleDateString(activeLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};

const getStatusTag = (status: string) => {
  const statusMap: Record<string, { label: string; color: string }> = {
    ACTIVE: { label: t('Actif'), color: 'success' },
    ENDED: { label: t('Terminé'), color: 'default' },
    SUSPENDED: { label: t('Suspendu'), color: 'warning' },
    CANCELED: { label: t('Annulé'), color: 'error' },
    DRAFT: { label: t('Brouillon'), color: 'default' }
  };
  const config = statusMap[status] || { label: status, color: 'default' };
  return <Tag color={config.color}>{config.label}</Tag>;
};

const getPaymentMethodLabel = (method: string) => {
  const methods: Record<string, string> = {
    CASH: t('Espèces'),
    BANK_TRANSFER: t('Virement bancaire'),
    CHECK: t('Chèque'),
    MOBILE_MONEY: t('Mobile Money'),
    DIRECT_DEBIT: t('Prélèvement bancaire'),
    CARD: 'Carte',
    OTHER: 'Autre'
  };
  return methods[method] || method;
};

const getInstallmentStatusTag = (status: string) => {
  const statusMap: Record<string, { label: string; color: string }> = {
    DUE: { label: t('Échéance'), color: 'warning' },
    OVERDUE: { label: t('En retard'), color: 'error' },
    PAID: { label: t('Payé'), color: 'success' },
    PARTIAL: { label: t('Partiel'), color: 'processing' },
    DRAFT: { label: t('Brouillon'), color: 'default' }
  };
  const config = statusMap[status] || { label: status, color: 'default' };
  return <Tag color={config.color}>{config.label}</Tag>;
};

const getDepositMovementTypeLabel = (type: string) => {
  const types: Record<string, string> = {
    COLLECT: 'Collecte',
    HOLD: t('Détention'),
    RELEASE: t('Libération'),
    REFUND: 'Remboursement',
    FORFEIT: t('Retenue définitive'),
    ADJUSTMENT: 'Ajustement'
  };
  return types[type] || type;
};

export default function LeaseDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<LeaseDetailsData | null>(null);
  const tabsProps = useLeaseTabs();
  const { installmentsSearch, paymentsSearch } = useLeaseDetailsSearch(data, getPaymentMethodLabel);

  useEffect(() => {
    if (id) {
      loadLeaseDetails();
    }
  }, [id]);

  const loadLeaseDetails = async () => {
    if (!id) return;

    try {
      setLoading(true);
      setError(null);
      const response = await ownerPortalService.getLeaseDetails(id);
      if (response.data?.success && response.data?.data) {
        setData(response.data.data);
      } else {
        setError(t('Erreur lors du chargement des détails'));
      }
    } catch (err: any) {
      setError(err.response?.data?.message || t('Erreur lors du chargement des détails'));
    } finally {
      setLoading(false);
    }
  };

  const leasesCrumb = { label: t('Mes baux'), to: '/owner/leases' };

  if (loading && !data) {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Bail')} breadcrumbs={[leasesCrumb, { label: t('Détail') }]} />
        <SkeletonDetail aria-label={t('Chargement des détails')} />
      </Space>
    );
  }

  if (error || !data) {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Bail')} breadcrumbs={[leasesCrumb, { label: t('Détail') }]} />
        <StateBlock
          variant="error"
          title={t('Impossible de charger ce bail')}
          description={error ?? undefined}
          actions={[
            { label: t('Réessayer'), onClick: () => void loadLeaseDetails(), primary: true },
            { label: t('Retour à la liste'), onClick: () => navigate('/owner/leases') }
          ]}
        />
      </Space>
    );
  }

  const installmentColumns = [
    {
      title: t('Période'),
      key: 'period',
      exportValue: (record: any) => `${record.period_year}-${String(record.period_month).padStart(2, '0')}`,
      render: (record: any) => `${record.period_year}-${String(record.period_month).padStart(2, '0')}`
    },
    {
      title: t("Date d'échéance"),
      dataIndex: 'due_date',
      key: 'due_date',
      render: (date: string) => formatDate(date)
    },
    {
      title: t('Montant'),
      key: 'amount',
      exportValue: (record: any) =>
        Number(record.amount_rent) +
        Number(record.amount_service) +
        Number(record.amount_other_fees) +
        Number(record.penalty_amount || 0),
      render: (record: any) =>
        formatCurrency(
          Number(record.amount_rent) +
            Number(record.amount_service) +
            Number(record.amount_other_fees) +
            Number(record.penalty_amount || 0)
        )
    },
    {
      title: t('Payé'),
      dataIndex: 'amount_paid',
      key: 'amount_paid',
      render: (amount: number) => formatCurrency(Number(amount))
    },
    {
      title: t('Statut'),
      dataIndex: 'status',
      key: 'status',
      render: (status: string) => getInstallmentStatusTag(status)
    }
  ];

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={`${t('Bail')} ${data.lease.lease_number}`}
        subtitle={data.lease.property.address}
        breadcrumbs={[leasesCrumb, { label: t('Détail') }]}
      />

      <Tabs {...tabsProps}>
        {/* T067: Lease Information Section */}
        <TabPane
          tab={
            <>
              <FileTextOutlined /> {t('Informations')}
            </>
          }
          key="info"
        >
          <Card
            title={
              <HelpSectionTitle
                title={t('Informations du bail')}
                helpId="portails.proprietaire.bail-detail.informations"
              />
            }
          >
            <Descriptions column={{ xs: 1, sm: 2 }} bordered>
              <Descriptions.Item label={t('Propriété')}>{data.lease.property.address}</Descriptions.Item>
              <Descriptions.Item label={t('Numéro de bail')}>{data.lease.lease_number}</Descriptions.Item>
              <Descriptions.Item label={t('Date de début')}>{formatDate(data.lease.start_date)}</Descriptions.Item>
              <Descriptions.Item label={t('Date de fin')}>
                {data.lease.end_date ? formatDate(data.lease.end_date) : t('Non définie')}
              </Descriptions.Item>
              <Descriptions.Item label={t('Loyer mensuel')}>
                {formatCurrency(Number(data.lease.rent_amount))}
              </Descriptions.Item>
              <Descriptions.Item label={t('Charges')}>
                {formatCurrency(Number(data.lease.service_charge_amount))}
              </Descriptions.Item>
              <Descriptions.Item label={t('Dépôt de garantie')}>
                {formatCurrency(Number(data.lease.security_deposit_amount))}
              </Descriptions.Item>
              <Descriptions.Item label={t('Statut')}>{getStatusTag(data.lease.status)}</Descriptions.Item>
            </Descriptions>
          </Card>
        </TabPane>

        {/* T068: Renters Section */}
        <TabPane
          tab={
            <>
              <UserOutlined /> {t('Locataires')}
            </>
          }
          key="renters"
        >
          <Card
            title={
              <HelpSectionTitle
                title={t('Locataire principal')}
                helpId="portails.proprietaire.bail-detail.locataires"
              />
            }
          >
            <Descriptions column={{ xs: 1, sm: 2 }} bordered>
              <Descriptions.Item label={t('Nom')}>{data.lease.primaryRenter.user.fullName}</Descriptions.Item>
              <Descriptions.Item label={t('Email')}>{data.lease.primaryRenter.user.email}</Descriptions.Item>
            </Descriptions>
          </Card>

          {data.lease.coRenters.length > 0 && (
            <Card title={t('Co-locataires')} style={{ marginTop: 16 }}>
              <List
                pagination={{ pageSize: 20, hideOnSinglePage: true }}
                dataSource={data.lease.coRenters}
                renderItem={coRenter => (
                  <List.Item>
                    <List.Item.Meta title={coRenter.user.fullName} description={coRenter.user.email} />
                  </List.Item>
                )}
              />
            </Card>
          )}
        </TabPane>

        {/* T069: Installment Schedule Section */}
        <TabPane
          tab={
            <>
              <CalendarOutlined /> {t('Échéances')}
            </>
          }
          key="installments"
        >
          <Card title={t('Calendrier des échéances')}>
            {data.installments.length > 0 ? (
              <Table
                helpId="portails.proprietaire.bail-detail.echeances"
                aria-label={t('Calendrier des échéances')}
                exportFilename={t('Calendrier des échéances')}
                exportFetchAll={installmentsSearch.exportAll}
                scroll={{ x: 'max-content' }}
                columns={installmentColumns}
                {...installmentsSearch.tableProps}
                search={installmentsSearch.search}
                rowKey="id"
              />
            ) : (
              <Empty description={t('Aucune échéance')} />
            )}
          </Card>
        </TabPane>

        {/* T070: Payment History Section */}
        <TabPane
          tab={
            <>
              <WalletOutlined /> {t('Historique des paiements')}
            </>
          }
          key="payments"
        >
          <Card
            title={
              <HelpSectionTitle
                title={t('Historique des paiements')}
                helpId="portails.proprietaire.bail-detail.paiements"
              />
            }
          >
            <ListSearch {...paymentsSearch.search} />
            {data.paymentHistory.length > 0 ? (
              <List
                pagination={listPagination(paymentsSearch)}
                locale={{ emptyText: noResults(paymentsSearch.clear) }}
                dataSource={paymentsSearch.pageItems}
                renderItem={payment => (
                  <List.Item>
                    <List.Item.Meta
                      title={
                        <Space>
                          <Text strong>{formatCurrency(payment.amount)}</Text>
                          <Tag>{getPaymentMethodLabel(payment.method)}</Tag>
                        </Space>
                      }
                      description={
                        <Space direction="vertical" size={0}>
                          <Text type="secondary">{formatDate(payment.succeeded_at)}</Text>
                          {payment.allocations.length > 0 && (
                            <Text type="secondary" style={{ fontSize: 12 }}>
                              {t('Allocations :')}{' '}
                              {payment.allocations.map((allocation, idx) => {
                                const inst = allocation.installment;
                                const periodLabel = inst
                                  ? `${inst.period_year}-${String(inst.period_month).padStart(2, '0')}`
                                  : '-';
                                return (
                                  <span key={idx}>
                                    {periodLabel} ({formatCurrency(allocation.amount)})
                                    {idx < payment.allocations.length - 1 ? ', ' : ''}
                                  </span>
                                );
                              })}
                            </Text>
                          )}
                        </Space>
                      }
                    />
                  </List.Item>
                )}
              />
            ) : (
              <Empty description={t('Aucun paiement')} />
            )}
          </Card>
        </TabPane>

        {/* T071: Balance Section */}
        <TabPane
          tab={
            <>
              <DollarOutlined /> {t('Solde')}
            </>
          }
          key="balance"
        >
          <Card
            title={<HelpSectionTitle title={t('Solde du bail')} helpId="portails.proprietaire.bail-detail.solde" />}
          >
            <Row gutter={[16, 16]}>
              <Col xs={24} sm={12} lg={8}>
                <Statistic
                  title={t('Total dû')}
                  value={formatCurrency(data.balance.totalDue)}
                  prefix={<DollarOutlined />}
                  valueStyle={{ color: '#ff4d4f' }}
                />
              </Col>
              <Col xs={24} sm={12} lg={8}>
                <Statistic
                  title={t('Total payé')}
                  value={formatCurrency(data.balance.totalPaid)}
                  prefix={<DollarOutlined />}
                  valueStyle={{ color: '#52c41a' }}
                />
              </Col>
              <Col xs={24} sm={12} lg={8}>
                <Statistic
                  title={t('Reste à payer')}
                  value={formatCurrency(data.balance.remaining)}
                  prefix={<DollarOutlined />}
                  valueStyle={{
                    color: data.balance.remaining > 0 ? '#ff4d4f' : '#52c41a',
                    fontWeight: 'bold'
                  }}
                />
              </Col>
            </Row>
            {data.balance.upcoming > 0 && (
              <Alert
                message={t('Échéances à venir (non exigibles)')}
                description={t(
                  '{{value}} seront dus aux prochaines échéances ; ce montant n’est pas inclus dans le reste à payer.',
                  {
                    value: formatCurrency(data.balance.upcoming)
                  }
                )}
                type="info"
                showIcon
                style={{ marginTop: 16 }}
              />
            )}
            {data.balance.remaining > 0 && (
              <Alert
                message={t('Montant en attente de paiement')}
                description={t('Il reste {{value}} à payer pour ce bail.', {
                  value: formatCurrency(data.balance.remaining)
                })}
                type="warning"
                showIcon
                style={{ marginTop: 16 }}
              />
            )}
          </Card>
        </TabPane>

        {/* T072: Security Deposit Section */}
        <TabPane
          tab={
            <>
              <SafetyOutlined /> {t('Dépôt de garantie')}
            </>
          }
          key="deposit"
        >
          {data.deposit ? (
            <>
              <Card
                title={
                  <HelpSectionTitle title={t('Dépôt de garantie')} helpId="portails.proprietaire.bail-detail.depot" />
                }
              >
                <Row gutter={[16, 16]}>
                  <Col xs={24} sm={12} lg={8}>
                    <Statistic
                      title={t('Montant cible')}
                      value={formatCurrency(Number(data.deposit.target_amount))}
                      prefix={<SafetyOutlined />}
                    />
                  </Col>
                  <Col xs={24} sm={12} lg={8}>
                    <Statistic
                      title={t('Montant détenu')}
                      value={formatCurrency(Number(data.deposit.current_balance ?? data.deposit.held_amount))}
                      prefix={<SafetyOutlined />}
                      valueStyle={{ color: '#1890ff' }}
                    />
                  </Col>
                  <Col xs={24} sm={12} lg={8}>
                    <Statistic
                      title={t('Montant remboursé')}
                      value={formatCurrency(Number(data.deposit.refunded_amount))}
                      prefix={<SafetyOutlined />}
                      valueStyle={{ color: '#52c41a' }}
                    />
                  </Col>
                </Row>
              </Card>

              {data.deposit.movements.length > 0 && (
                <Card title={t('Historique des mouvements')} style={{ marginTop: 16 }}>
                  <List
                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                    dataSource={data.deposit.movements}
                    renderItem={movement => (
                      <List.Item>
                        <List.Item.Meta
                          title={
                            <Space>
                              <Text strong>{getDepositMovementTypeLabel(movement.type)}</Text>
                              <Text>{formatCurrency(movement.amount)}</Text>
                            </Space>
                          }
                          description={
                            <Space direction="vertical" size={0}>
                              <Text type="secondary">{formatDate(movement.created_at)}</Text>
                              {movement.note && <Text type="secondary">{movement.note}</Text>}
                            </Space>
                          }
                        />
                      </List.Item>
                    )}
                  />
                </Card>
              )}
            </>
          ) : (
            <Empty description={t('Aucun dépôt de garantie enregistré')} />
          )}
        </TabPane>
      </Tabs>
    </Space>
  );
}
