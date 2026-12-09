import React, { useState, useEffect } from 'react';
import { Button, Form, Input, InputNumber, Select, Space, Alert, Row, Col, Spin } from 'antd';
import {
  CreateDepositMovementRequest,
  RentalSecurityDeposit,
  RentalDepositMovementType,
  RentalPayment,
  RentalPaymentStatus,
  listPayments
} from '../../services/rental-service';
import { libelleMethodePaiement } from '../../lib/rental-payment-status';
import { formatMontantLocatif } from '../../lib/rental-labels';
import { montantSaisiProps } from '../../utils/montant-saisi';
import { TreasuryAccountSelector } from '../finance/TreasuryAccountSelector';
import { t } from '../../i18n/t';

import { activeLocale } from '../../i18n/format';
const { TextArea } = Input;

/**
 * Adaptateur Form.Item : `value` et `onChange` sont injectés par le formulaire,
 * alors que `TreasuryAccountSelector` les exige explicitement. Pas de moyen de
 * paiement dans ce formulaire : tous les comptes actifs sont proposés.
 */
const RefundTreasuryAccountField: React.FC<{
  tenantId: string;
  value?: string | null;
  onChange?: (id: string | null) => void;
}> = ({ tenantId, value, onChange }) => (
  <TreasuryAccountSelector
    tenantId={tenantId}
    paymentMethod="OTHER"
    direction="out"
    value={value}
    onChange={id => onChange?.(id)}
  />
);

/** Montant d'un paiement encore libre : ni affecté à une échéance, ni versé au dépôt. */
function availableAmount(p: RentalPayment): number {
  const allocated = (p.allocations || []).reduce((sum, a) => sum + Number(a.amount), 0);
  const deposited = (p.depositMovements || []).reduce((sum, m) => sum + Number(m.amount), 0);
  return Number(p.amount) - allocated - deposited;
}

interface DepositMovementFormProps {
  tenantId: string;
  deposit: RentalSecurityDeposit;
  leaseId?: string;
  onSubmit: (data: CreateDepositMovementRequest) => Promise<void>;
  onCancel?: () => void;
  loading?: boolean;
}

export const DepositMovementForm: React.FC<DepositMovementFormProps> = ({
  tenantId,
  deposit,
  leaseId,
  onSubmit,
  onCancel,
  loading = false
}) => {
  const [form] = Form.useForm();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [payments, setPayments] = useState<RentalPayment[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);
  const [movementType, setMovementType] = useState<string>(RentalDepositMovementType.COLLECT);

  // Load payments when type is COLLECT and leaseId is available.
  // Un paiement ne sert qu'à une destination : on ne propose que ceux dont le
  // montant encore libre (montant - affecté aux échéances - déjà déposé en
  // garantie) couvre le dépôt attendu.
  useEffect(() => {
    const loadPayments = async () => {
      if (movementType === RentalDepositMovementType.COLLECT && leaseId && tenantId) {
        setLoadingPayments(true);
        try {
          const response = await listPayments(tenantId, {
            leaseId,
            status: RentalPaymentStatus.SUCCESS
          });
          if (response.success) {
            const all = response.data || [];
            const target = Number(deposit?.target_amount || 0);
            setPayments(all.filter(p => availableAmount(p) >= target));
          }
        } catch (err) {
          console.error('Error loading payments:', err);
        } finally {
          setLoadingPayments(false);
        }
      } else {
        setPayments([]);
      }
    };

    loadPayments();
  }, [movementType, leaseId, tenantId, deposit?.target_amount]);

  // Pour une Collecte, le montant doit être égal au montant cible du dépôt (règle backend).
  useEffect(() => {
    if (movementType === RentalDepositMovementType.COLLECT && deposit?.target_amount != null) {
      form.setFieldsValue({ amount: Number(deposit.target_amount) });
    }
  }, [movementType, deposit?.target_amount, form]);

  const handleSubmit = async (values: any) => {
    setSubmitError(null);
    setIsSubmitting(true);
    try {
      const amountNum = values.amount != null ? Number(values.amount) : 0;
      const submitData: CreateDepositMovementRequest = {
        type: values.type,
        amount: amountNum,
        paymentId: values.paymentId && String(values.paymentId).trim() ? values.paymentId : undefined,
        installmentId: values.installmentId && String(values.installmentId).trim() ? values.installmentId : undefined,
        note: values.note && String(values.note).trim() ? values.note : undefined,
        treasuryAccountId: values.treasuryAccountId ?? undefined
      };

      await onSubmit(submitData);
      form.resetFields();
    } catch (error: any) {
      if (error.response?.data?.message) {
        setSubmitError(error.response.data.message);
      } else {
        setSubmitError(t("Une erreur est survenue lors de l'enregistrement du mouvement"));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={handleSubmit}
      initialValues={{
        type: RentalDepositMovementType.COLLECT
      }}
    >
      {submitError && (
        <Alert
          message={submitError}
          type="error"
          showIcon
          closable
          onClose={() => setSubmitError(null)}
          style={{ marginBottom: 16 }}
        />
      )}

      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item
            label={t('Type de mouvement')}
            name="type"
            rules={[{ required: true, message: t('Le type de mouvement est requis') }]}
          >
            <Select
              showSearch
              optionFilterProp="children"
              onChange={value => {
                setMovementType(value);
                // Reset paymentId et treasuryAccountId quand le type change. Le montant
                // pré-rempli d'une collecte (le montant cible) ne doit pas rester sur
                // un remboursement ou une retenue définitive : on le vide.
                form.setFieldsValue({
                  paymentId: undefined,
                  treasuryAccountId: undefined,
                  ...(value !== RentalDepositMovementType.COLLECT ? { amount: undefined } : {})
                });
              }}
            >
              <Select.Option value={RentalDepositMovementType.COLLECT}>{t('Collecte')}</Select.Option>
              <Select.Option value={RentalDepositMovementType.HOLD}>{t('Blocage')}</Select.Option>
              <Select.Option value={RentalDepositMovementType.RELEASE}>{t('Libération')}</Select.Option>
              <Select.Option value={RentalDepositMovementType.REFUND}>{t('Remboursement')}</Select.Option>
              <Select.Option value={RentalDepositMovementType.FORFEIT}>{t('Retenue définitive')}</Select.Option>
              <Select.Option value={RentalDepositMovementType.ADJUSTMENT}>{t('Ajustement')}</Select.Option>
            </Select>
          </Form.Item>
        </Col>

        {movementType === RentalDepositMovementType.COLLECT && (
          <Col xs={24} md={12}>
            <Form.Item
              label={t('Paiement associé')}
              name="paymentId"
              rules={[{ required: true, message: t('Le paiement est requis pour une collecte') }]}
              extra={t(
                'Choisissez le paiement qui correspond à la collecte du dépôt. Le montant ci-dessous sera rempli automatiquement.'
              )}
            >
              <Select
                placeholder={t('Sélectionner un paiement')}
                loading={loadingPayments}
                notFoundContent={loadingPayments ? <Spin size="small" /> : t('Aucun paiement trouvé')}
                showSearch
                optionFilterProp="children"
                filterOption={(input, option) =>
                  (option?.children as unknown as string)?.toLowerCase().includes(input.toLowerCase())
                }
                onChange={() => {
                  // Pour une Collecte, le montant doit rester égal au montant cible du dépôt (règle backend).
                  if (deposit?.target_amount != null) {
                    form.setFieldsValue({ amount: Number(deposit.target_amount) });
                  }
                }}
              >
                {payments.map(payment => (
                  <Select.Option key={payment.id} value={payment.id}>
                    {formatMontantLocatif(payment.amount, payment.currency)} - {libelleMethodePaiement(payment.method)}{' '}
                    - {new Date(payment.created_at).toLocaleDateString(activeLocale())}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
          </Col>
        )}

        <Col xs={24} md={12}>
          <Form.Item
            label={t('Montant')}
            name="amount"
            rules={[
              { required: true, message: t('Le montant est requis') },
              { type: 'number', min: 0.01, message: t('Le montant doit être supérieur à 0') }
            ]}
            extra={
              movementType === RentalDepositMovementType.COLLECT
                ? t('Pour une collecte, ce montant doit être égal au montant cible du dépôt (rempli automatiquement).')
                : undefined
            }
          >
            <InputNumber
              style={{ width: '100%' }}
              min={0}
              step={1000}
              {...montantSaisiProps}
              placeholder={t('Ex: 500 000')}
            />
          </Form.Item>
        </Col>

        {movementType === RentalDepositMovementType.REFUND && (
          <Col xs={24} md={12}>
            <Form.Item
              label={t('Compte de trésorerie')}
              name="treasuryAccountId"
              extra={t('Compte débité pour le remboursement du dépôt de garantie au locataire.')}
            >
              <RefundTreasuryAccountField tenantId={tenantId} />
            </Form.Item>
          </Col>
        )}

        <Col xs={24}>
          <Form.Item
            label={t('Note')}
            name="note"
            rules={
              movementType === RentalDepositMovementType.ADJUSTMENT
                ? [
                    {
                      validator: (_rule, value) =>
                        String(value ?? '').trim().length >= 10
                          ? Promise.resolve()
                          : Promise.reject(
                              new Error(t("Une note d'au moins 10 caractères est obligatoire pour un ajustement"))
                            )
                    }
                  ]
                : undefined
            }
            extra={
              movementType === RentalDepositMovementType.ADJUSTMENT
                ? t(
                    "Réservé aux administrateurs de l'agence. Le montant détenu ne peut pas dépasser le montant prévu du dépôt."
                  )
                : undefined
            }
          >
            <TextArea
              rows={3}
              placeholder={
                movementType === RentalDepositMovementType.ADJUSTMENT
                  ? t("Motif de l'ajustement (10 caractères minimum)")
                  : t('Note optionnelle sur le mouvement...')
              }
            />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item>
        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          {onCancel && (
            <Button onClick={onCancel} disabled={isSubmitting || loading}>
              {t('Annuler')}
            </Button>
          )}
          <Button type="primary" htmlType="submit" loading={isSubmitting || loading}>
            {t('Enregistrer')}
          </Button>
        </Space>
      </Form.Item>
    </Form>
  );
};
