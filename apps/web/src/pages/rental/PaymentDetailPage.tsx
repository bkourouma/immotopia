import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { App, Tag, Space, Typography, Card, Descriptions, Select, Modal, Alert, Empty, Row, Col } from 'antd';
import {
  DollarOutlined,
  CreditCardOutlined,
  CalendarOutlined,
  FileTextOutlined,
  CloseOutlined
} from '@ant-design/icons';
import {
  getPayment,
  RentalPayment,
  RentalPaymentStatus,
  RentalDepositMovementType,
  allocatePayment,
  AllocatePaymentRequest,
  updatePaymentStatus
} from '../../services/rental-service';
import { PaymentReceiptButton } from '../../components/rental/PaymentReceiptButton';
import { AllocatePaymentForm } from '../../components/rental/AllocatePaymentForm';
import { OnlineCheckoutStatus } from '../../components/rental/OnlineCheckoutStatus';
import { t } from '../../i18n/t';
import { nomDeLaPersonne, formatMontantLocatif, libellePeriodeEcheance } from '../../lib/rental-labels';
import {
  libelleMethodePaiement,
  libelleOperateurMobileMoney,
  libelleStatutPaiement,
  statutsAtteignables
} from '../../lib/rental-payment-status';

import { activeLocale } from '../../i18n/format';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { HelpButton, HelpSectionTitle } from '../../help';
import { PageHeader } from '../../components/primitives/PageHeader';
import { StateBlock } from '../../components/primitives/StateBlock';
import { SkeletonDetail } from '../../components/primitives/Skeleton';
const { Text } = Typography;

export const PaymentDetailPage: React.FC = () => {
  const { message, modal } = App.useApp();

  const { tenantId, paymentId } = useParams<{ tenantId: string; paymentId: string }>();
  const navigate = useNavigate();
  // Affecter ou changer le statut d'un paiement exige RENTAL_PAYMENTS_ALLOCATE :
  // le Comptable, en lecture seule, ne doit pas voir d'action qui répondrait 403.
  const { permissions } = useMyMenuAccess(tenantId);
  const peutAffecter = permissions === null || permissions.has('RENTAL_PAYMENTS_ALLOCATE');
  const [payment, setPayment] = useState<RentalPayment | null>(null);
  const [loading, setLoading] = useState(true);
  // Échec du chargement : remplace l'écran, il n'y a rien d'autre à montrer.
  const [error, setError] = useState<string | null>(null);
  // Refus d'une action (statut, affectation) : s'affiche en bandeau, le paiement
  // reste à l'écran pour qu'on puisse corriger et recommencer.
  const [actionError, setActionError] = useState<string | null>(null);
  const [showAllocateForm, setShowAllocateForm] = useState(false);
  const [isAllocating, setIsAllocating] = useState(false);

  useEffect(() => {
    if (tenantId && paymentId) {
      loadPayment();
    }
  }, [tenantId, paymentId]);

  const loadPayment = async () => {
    if (!tenantId || !paymentId) return;
    setLoading(true);
    setError(null);
    setActionError(null);
    try {
      const response = await getPayment(tenantId, paymentId);
      if (response.success) {
        setPayment(response.data);
      } else {
        setError(t('Erreur lors du chargement du paiement'));
      }
    } catch (err: any) {
      setError(err.response?.data?.message || t('Erreur lors du chargement du paiement'));
    } finally {
      setLoading(false);
    }
  };

  const handleStatusChange = async (newStatus: RentalPaymentStatus) => {
    if (!tenantId || !paymentId) return;
    setActionError(null);
    try {
      await updatePaymentStatus(tenantId, paymentId, newStatus);
      await loadPayment();
      message.success(t('Statut mis à jour avec succès'));
    } catch (err: any) {
      // Le message de l'API dit pourquoi (« ne peut pas passer à… »), il ne doit
      // ni être remplacé par un texte générique ni faire disparaître le paiement.
      setActionError(err.response?.data?.message || t('Erreur lors de la mise à jour du statut'));
    }
  };

  /**
   * Annuler ou déclarer échoué un paiement défait ses affectations aux
   * échéances et la collecte de dépôt de garantie qui s'y rattache : on
   * demande confirmation avant de le faire.
   */
  const demanderChangementStatut = (newStatus: RentalPaymentStatus) => {
    if (newStatus === 'CANCELED' || newStatus === 'FAILED') {
      // Un paiement annulé ou échoué annule définitivement sa quittance : on le dit.
      const quittance = payment?.receipt;
      const numero = quittance?.document_number;
      modal.confirm({
        title: t('Annuler ce paiement ?'),
        content: (
          <>
            <p>
              {t(
                'Les affectations aux échéances et la collecte du dépôt de garantie rattachées à ce paiement seront défaites.'
              )}
            </p>
            {quittance && (
              <p>
                {numero
                  ? t('La quittance {{numero}} de ce paiement sera annulée définitivement.', { numero })
                  : t('La quittance de ce paiement sera annulée définitivement.')}
              </p>
            )}
          </>
        ),
        okText: t('Confirmer'),
        cancelText: t('Retour'),
        okButtonProps: { danger: true },
        onOk: () => handleStatusChange(newStatus)
      });
      return;
    }
    void handleStatusChange(newStatus);
  };

  const getStatusTag = (status: RentalPaymentStatus) => {
    const couleurs: Record<RentalPaymentStatus, string> = {
      PENDING: 'default',
      SUCCESS: 'success',
      FAILED: 'error',
      CANCELED: 'default',
      REFUNDED: 'warning',
      PARTIALLY_REFUNDED: 'warning'
    };
    return <Tag color={couleurs[status] || 'default'}>{libelleStatutPaiement(status)}</Tag>;
  };

  const getMethodLabel = libelleMethodePaiement;

  const formatDate = (dateString: string | null | undefined) => {
    if (!dateString) return '-';
    return new Date(dateString).toLocaleDateString(activeLocale());
  };

  const formatCurrency = (amount: number, currency: string = 'FCFA') => formatMontantLocatif(amount, currency);

  const getDepositMovementTypeLabel = (type: RentalDepositMovementType | string) => {
    const labels: Record<string, string> = {
      [RentalDepositMovementType.COLLECT]: t('Collecte (dépôt de garantie)'),
      [RentalDepositMovementType.HOLD]: t('Mise en retenue'),
      [RentalDepositMovementType.RELEASE]: t('Libération'),
      [RentalDepositMovementType.REFUND]: t('Remboursement'),
      [RentalDepositMovementType.FORFEIT]: t('Retenue définitive'),
      [RentalDepositMovementType.ADJUSTMENT]: t('Ajustement')
    };
    return labels[type] || type;
  };

  const handleAllocatePayment = async (data: AllocatePaymentRequest) => {
    if (!tenantId || !paymentId) return;
    setIsAllocating(true);
    setActionError(null);
    try {
      await allocatePayment(tenantId, paymentId, data);
      setShowAllocateForm(false);
      await loadPayment();
      message.success(t('Paiement alloué avec succès'));
    } finally {
      // Un refus de l'API remonte au formulaire d'affectation, qui affiche son
      // message dans la fenêtre (restée ouverte) sans toucher à l'écran.
      setIsAllocating(false);
    }
  };

  // Allocated = to installments + to deposit (e.g. collect)
  const toInstallments = payment?.allocations?.reduce((sum, alloc) => sum + Number(alloc.amount || 0), 0) || 0;
  const toDeposit = payment?.depositMovements?.reduce((sum, m) => sum + Number(m.amount || 0), 0) || 0;
  const allocatedAmount = toInstallments + toDeposit;
  // Un paiement échoué ou annulé n'a encaissé aucun argent : rien de disponible (comme la liste).
  const sansEncaissement = payment?.status === 'FAILED' || payment?.status === 'CANCELED';
  const availableAmount = sansEncaissement ? 0 : (payment?.amount || 0) - allocatedAmount;

  const statutsDisponibles = payment ? statutsAtteignables(payment.status) : [];

  if (loading) {
    return <SkeletonDetail aria-label={t('Chargement du paiement')} />;
  }

  if (error || !payment) {
    return (
      <StateBlock
        variant="error"
        title={t('Paiement non chargé')}
        description={error || t('Paiement non trouvé')}
        actions={[
          { label: t('Réessayer'), onClick: () => void loadPayment(), primary: true },
          { label: t('Retour aux paiements'), onClick: () => navigate(`/tenant/${tenantId}/rental/payments`) }
        ]}
      />
    );
  }

  const peutAllouer = peutAffecter && Boolean(payment.lease_id) && availableAmount > 0 && payment.status === 'SUCCESS';

  return (
    <>
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        {actionError && (
          <Alert
            message={t('Erreur')}
            description={actionError}
            type="error"
            showIcon
            closable
            onClose={() => setActionError(null)}
          />
        )}
        <PageHeader
          title={`${t('Paiement #')}${payment.id.slice(0, 8)}`}
          subtitle={
            <Space size="small" wrap>
              {getStatusTag(payment.status)}
              <span>{t('Détails du paiement')}</span>
              <Text strong>{formatCurrency(payment.amount, payment.currency)}</Text>
              {availableAmount > 0 && (
                <Text type="secondary">
                  {t('{{montant}} disponible', { montant: formatCurrency(availableAmount, payment.currency) })}
                </Text>
              )}
            </Space>
          }
          breadcrumbs={[
            payment.lease_id
              ? { label: t('Bail'), to: `/tenant/${tenantId}/rental/leases/${payment.lease_id}` }
              : { label: t('Paiements'), to: `/tenant/${tenantId}/rental/payments` },
            { label: t('Paiement #') + payment.id.slice(0, 8) }
          ]}
          extra={
            <Space>
              <PaymentReceiptButton
                tenantId={tenantId}
                payment={payment}
                type="default"
                icon
                onChanged={() => void loadPayment()}
              />
              <HelpButton helpId="locatif.paiements.fiche.statut" size="small" />
              <Select
                showSearch
                optionFilterProp="label"
                aria-label={t('Statut')}
                value={payment.status}
                // Seuls les changements que l'API accepte sont proposés ; « Remboursé »
                // est définitif, le sélecteur n'a alors plus rien à offrir.
                disabled={!peutAffecter || statutsDisponibles.length === 0}
                options={[payment.status, ...statutsDisponibles].map(statut => ({
                  value: statut,
                  label: libelleStatutPaiement(statut)
                }))}
                onChange={value => demanderChangementStatut(value as RentalPaymentStatus)}
                style={{ width: 220 }}
              />
            </Space>
          }
          primaryAction={
            peutAllouer ? { label: t('Allouer aux échéances'), onClick: () => setShowAllocateForm(true) } : undefined
          }
        />

        <Row gutter={16}>
          <Col xs={24} md={12}>
            <Card
              title={
                <Space>
                  <DollarOutlined />
                  <HelpSectionTitle
                    title={t('Informations financières')}
                    helpId="locatif.paiements.fiche.informations"
                  />
                </Space>
              }
            >
              <Descriptions column={1} bordered>
                <Descriptions.Item label={t('Locataire')}>
                  {nomDeLaPersonne(payment.renterClient?.user ?? payment.lease?.primaryRenter?.user)}
                </Descriptions.Item>
                <Descriptions.Item label={t('Montant')}>
                  <Text strong>{formatCurrency(payment.amount, payment.currency)}</Text>
                </Descriptions.Item>
                <Descriptions.Item label={t('Montant alloué')}>
                  {formatCurrency(allocatedAmount, payment.currency)}
                </Descriptions.Item>
                <Descriptions.Item label={t('Montant disponible')}>
                  <Text strong>{formatCurrency(availableAmount, payment.currency)}</Text>
                </Descriptions.Item>
                <Descriptions.Item label={t('Méthode de paiement')}>{getMethodLabel(payment.method)}</Descriptions.Item>
                <Descriptions.Item label={t('Statut')}>{getStatusTag(payment.status)}</Descriptions.Item>
                {payment.receipt && (
                  <Descriptions.Item label={t('Quittance de loyer')}>
                    {payment.receipt.document_number || t('Émise')}
                    {payment.receipt.issued_at && ` – ${formatDate(payment.receipt.issued_at)}`}
                  </Descriptions.Item>
                )}
                {payment.mm_operator && (
                  <Descriptions.Item label={t('Opérateur Mobile Money')}>
                    {libelleOperateurMobileMoney(payment.mm_operator)}
                  </Descriptions.Item>
                )}
                {payment.mm_phone && (
                  <Descriptions.Item label={t('Numéro de téléphone')}>{payment.mm_phone}</Descriptions.Item>
                )}
              </Descriptions>
            </Card>
          </Col>

          <Col xs={24} md={12}>
            <Card
              title={
                <Space>
                  <CalendarOutlined />
                  <span>{t('Dates')}</span>
                </Space>
              }
            >
              <Descriptions column={1} bordered>
                {/* Le jour où le locataire a payé passe avant le jour de la saisie. */}
                <Descriptions.Item label={t('Date du règlement')}>
                  {formatDate(payment.succeeded_at ?? payment.initiated_at)}
                </Descriptions.Item>
                <Descriptions.Item label={t("Date d'initiation")}>{formatDate(payment.initiated_at)}</Descriptions.Item>
                {/* Chaque date n'a de sens que dans son état : un paiement réactivé garde
                    parfois la trace de son ancienne annulation (BUG-2026-11-04-050). */}
                {payment.failed_at && payment.status === 'FAILED' && (
                  <Descriptions.Item label={t("Date d'échec")}>{formatDate(payment.failed_at)}</Descriptions.Item>
                )}
                {payment.canceled_at && payment.status === 'CANCELED' && (
                  <Descriptions.Item label={t("Date d'annulation")}>
                    {formatDate(payment.canceled_at)}
                  </Descriptions.Item>
                )}
              </Descriptions>
            </Card>
          </Col>
        </Row>

        {payment.onlineCheckout ? (
          <Card
            title={
              <Space>
                <CreditCardOutlined />
                <span>{t('Paiement en ligne')}</span>
              </Space>
            }
          >
            <OnlineCheckoutStatus
              tenantId={tenantId as string}
              paymentId={payment.id}
              checkout={payment.onlineCheckout}
              onChecked={() => void loadPayment()}
            />
          </Card>
        ) : null}

        <Card
          title={
            <Space>
              <FileTextOutlined />
              <HelpSectionTitle title={t('Utilisation du paiement')} helpId="locatif.paiements.fiche.utilisation" />
            </Space>
          }
        >
          <Space direction="vertical" style={{ width: '100%' }} size="large">
            {/* Allocations aux échéances */}
            <div>
              <Text strong style={{ display: 'block', marginBottom: 8 }}>
                {t('Allocations aux échéances')}
              </Text>
              {payment.allocations && payment.allocations.length > 0 ? (
                <Space direction="vertical" style={{ width: '100%' }} size="middle">
                  {payment.allocations.map(allocation => (
                    <Card key={allocation.id} size="small" style={{ border: '1px solid #d9d9d9' }}>
                      <Row justify="space-between" align="middle">
                        <Col flex="auto">
                          {allocation.installment ? (
                            <>
                              <Text strong>
                                {t('Échéance de loyer')}{' '}
                                {libellePeriodeEcheance(
                                  allocation.installment.period_month,
                                  allocation.installment.period_year
                                )}{' '}
                                – {formatDate(allocation.installment.due_date)}
                              </Text>
                              <br />
                              <Text type="secondary">
                                {t('Montant alloué :')} {formatCurrency(allocation.amount, allocation.currency)}
                              </Text>
                            </>
                          ) : (
                            <>
                              <Text strong>
                                {t('Échéance ID:')} {allocation.installment_id.slice(0, 8)}
                              </Text>
                              <br />
                              <Text type="secondary">
                                {t('Montant alloué :')} {formatCurrency(allocation.amount, allocation.currency)}
                              </Text>
                            </>
                          )}
                        </Col>
                        <Col>
                          <Text type="secondary">{formatDate(allocation.created_at)}</Text>
                        </Col>
                      </Row>
                    </Card>
                  ))}
                </Space>
              ) : (
                <Text type="secondary">{t('Aucune allocation aux échéances.')}</Text>
              )}
            </div>

            {/* Allocations au dépôt de garantie */}
            <div>
              <Text strong style={{ display: 'block', marginBottom: 8 }}>
                {t('Allocation au dépôt de garantie')}
              </Text>
              {payment.depositMovements && payment.depositMovements.length > 0 ? (
                <Space direction="vertical" style={{ width: '100%' }} size="middle">
                  {payment.depositMovements.map(movement => (
                    <Card key={movement.id} size="small" style={{ border: '1px solid #d9d9d9' }}>
                      <Row justify="space-between" align="middle">
                        <Col flex="auto">
                          <Text strong>{getDepositMovementTypeLabel(movement.type || 'COLLECT')}</Text>
                          <br />
                          <Text type="secondary">
                            {t('Montant :')} {formatCurrency(Number(movement.amount), payment.currency)}
                          </Text>
                        </Col>
                        <Col>
                          {movement.created_at && <Text type="secondary">{formatDate(movement.created_at)}</Text>}
                        </Col>
                      </Row>
                    </Card>
                  ))}
                </Space>
              ) : (
                <Text type="secondary">{t('Aucune allocation au dépôt de garantie.')}</Text>
              )}
            </div>

            {!payment.allocations?.length && !payment.depositMovements?.length && (
              <Empty
                description={
                  <>
                    <p>{t('Aucune utilisation enregistrée pour ce paiement.')}</p>
                    {payment.lease_id && availableAmount > 0 && payment.status === 'SUCCESS' && (
                      <Text type="secondary" style={{ fontSize: '12px', display: 'block', marginTop: 8 }}>
                        {t(
                          'Utilisez « Allouer aux échéances », en haut de la page, pour affecter ce paiement à une ou plusieurs échéances.'
                        )}
                      </Text>
                    )}
                  </>
                }
              />
            )}
          </Space>
        </Card>

        <Modal
          title={
            <Space>
              <FileTextOutlined />
              <span>{t('Allouer le paiement aux échéances')}</span>
            </Space>
          }
          open={showAllocateForm}
          onCancel={() => setShowAllocateForm(false)}
          footer={null}
          width={800}
          destroyOnClose
        >
          <div style={{ marginBottom: 16 }}>
            <Text type="secondary">
              {t('Montant disponible:')} <Text strong>{formatCurrency(availableAmount, payment.currency)}</Text>
            </Text>
          </div>
          <AllocatePaymentForm
            tenantId={tenantId!}
            payment={payment}
            onSubmit={handleAllocatePayment}
            onCancel={() => setShowAllocateForm(false)}
            loading={isAllocating}
          />
        </Modal>
      </Space>
    </>
  );
};
