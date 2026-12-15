import React, { useMemo, useState } from 'react';
import { Alert, App, DatePicker, Form, Input, InputNumber, Modal, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { refundDeposit, type LeaseExitDossier } from '../../../services/lease-exit-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { centsToMoney, formatExitCents, moneyToCents } from './FinalStatementCard';

export interface DepositRefundModalProps {
  open: boolean;
  tenantId: string;
  exit: LeaseExitDossier;
  onClose: () => void;
  onDone: (exit: LeaseExitDossier) => void;
}

type FormValues = {
  refundAmount?: number | null;
  forfeitAmount?: number | null;
  paidAt?: Dayjs;
  method?: string;
  reference?: string;
};

const METHODS: Array<{ value: string; label: () => string }> = [
  { value: 'CASH', label: () => t('Espèces') },
  { value: 'BANK_TRANSFER', label: () => t('Virement') },
  { value: 'MOBILE_MONEY', label: () => t('Mobile Money') },
  { value: 'CHECK', label: () => t('Chèque') },
  { value: 'OTHER', label: () => t('Autre') }
];

function toCents(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 100) : 0;
}

/**
 * Plan d'une restitution déjà engagée (au moins une part faite ou en cours) : ses montants sont verrouillés,
 * la relance doit repartir des mêmes. Lecture tolérante : un champ absent n'est jamais une erreur.
 */
type EngagedPlan = {
  refund: string;
  forfeit: string;
  paidAt: string | null;
  method: string | null;
  reference: string | null;
};

function readEngagedPlan(exit: LeaseExitDossier): EngagedPlan | null {
  const step = exit.steps.find(item => item.code === 'DEPOSIT_REFUND');
  if (!step || step.status !== 'IN_PROGRESS') return null;
  const current = (step.data as { current?: unknown } | null)?.current;
  if (typeof current !== 'object' || current === null) return null;
  const plan = current as {
    refundAmount?: unknown;
    forfeitAmount?: unknown;
    paidAt?: unknown;
    method?: unknown;
    reference?: unknown;
    parts?: unknown;
  };
  const parts = Array.isArray(plan.parts) ? (plan.parts as Array<{ status?: unknown }>) : [];
  const engaged = parts.some(part => part?.status === 'DONE' || part?.status === 'IN_FLIGHT');
  if (!engaged) return null;
  return {
    refund: typeof plan.refundAmount === 'string' ? plan.refundAmount : '0',
    forfeit: typeof plan.forfeitAmount === 'string' ? plan.forfeitAmount : '0',
    paidAt: typeof plan.paidAt === 'string' ? plan.paidAt : null,
    method: typeof plan.method === 'string' ? plan.method : null,
    reference: typeof plan.reference === 'string' ? plan.reference : null
  };
}

export const DepositRefundModal: React.FC<DepositRefundModalProps> = ({ open, tenantId, exit, onClose, onDone }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const statement = exit.finalStatement;
  const currency = statement?.currency ?? exit.provisionalStatement.currency;
  // Dépôt détenu ACTUEL (restitutions déjà faites déduites), pas le détenu figé au décompte.
  const heldCents = statement ? Math.max(moneyToCents(exit.provisionalStatement.depositHeld), 0) : 0;
  const balanceCents = statement ? moneyToCents(statement.balance) : 0;
  const maxRefundCents = Math.min(Math.max(balanceCents, 0), heldCents);
  // Règle serveur : retenue <= détenu - max(solde à restituer, 0).
  const maxForfeitCents = Math.max(heldCents - Math.max(balanceCents, 0), 0);
  const engagedPlan = useMemo(() => readEngagedPlan(exit), [exit]);
  const locked = Boolean(engagedPlan);
  const noDeposit = Boolean(statement) && heldCents <= 0 && !locked;

  const initial = useMemo<FormValues>(() => {
    if (engagedPlan) {
      const paid = engagedPlan.paidAt ? dayjs(engagedPlan.paidAt) : dayjs();
      return {
        refundAmount: moneyToCents(engagedPlan.refund) / 100,
        forfeitAmount: moneyToCents(engagedPlan.forfeit) / 100,
        paidAt: paid.isValid() ? paid : dayjs(),
        method: engagedPlan.method ?? 'BANK_TRANSFER',
        reference: engagedPlan.reference ?? ''
      };
    }
    return {
      refundAmount: maxRefundCents / 100,
      forfeitAmount: (heldCents - maxRefundCents) / 100,
      paidAt: dayjs(),
      method: 'BANK_TRANSFER',
      reference: ''
    };
  }, [engagedPlan, heldCents, maxRefundCents]);

  const watched = Form.useWatch([], form);
  const refundCents = toCents(watched?.refundAmount ?? initial.refundAmount);
  const forfeitCents = toCents(watched?.forfeitAmount ?? initial.forfeitAmount);

  let amountError: string | null = null;
  if (statement && !noDeposit && !locked) {
    if (refundCents > maxRefundCents) {
      amountError = t('La restitution ne peut pas dépasser le solde du décompte arrêté : {{max}}.', {
        max: formatExitCents(maxRefundCents, currency)
      });
    } else if (forfeitCents > maxForfeitCents) {
      amountError = t(
        'La retenue dépasse celle du décompte arrêté ({{max}} au plus) : réarrêtez le décompte avec cette retenue et son motif.',
        { max: formatExitCents(maxForfeitCents, currency) }
      );
    } else if (refundCents + forfeitCents > heldCents) {
      amountError = t('La restitution et la retenue ne peuvent pas dépasser le dépôt détenu : {{held}}.', {
        held: formatExitCents(heldCents, currency)
      });
    }
  }

  const handleClose = () => {
    if (submitting) return;
    setSubmitError(null);
    onClose();
  };

  const handleFinish = async (values: FormValues) => {
    if (!statement || amountError) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      const updated = await refundDeposit(tenantId, exit.id, {
        refundAmount: noDeposit ? '0.00' : centsToMoney(toCents(values.refundAmount)),
        forfeitAmount: noDeposit ? '0.00' : centsToMoney(toCents(values.forfeitAmount)),
        paidAt: (noDeposit ? dayjs() : (values.paidAt ?? dayjs())).format('YYYY-MM-DD'),
        method: noDeposit ? 'OTHER' : (values.method ?? 'OTHER'),
        reference: !noDeposit && values.reference?.trim() ? values.reference.trim() : null
      });
      message.success(t('Restitution du dépôt enregistrée.'));
      onDone(updated);
    } catch (error) {
      setSubmitError(
        writeErrorMessage(
          error,
          t('Une erreur est survenue lors de la restitution du dépôt.'),
          t("Vous n'avez pas le droit de restituer le dépôt de garantie de ce bail.")
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const disabled = !statement;

  return (
    <Modal
      open={open}
      title={t('Restitution du dépôt de garantie')}
      onCancel={handleClose}
      onOk={() => form.submit()}
      okText={noDeposit ? t("Constater l'absence de dépôt") : t('Confirmer la restitution')}
      cancelText={t('Annuler')}
      okButtonProps={{ disabled: disabled || Boolean(amountError) }}
      confirmLoading={submitting}
      destroyOnHidden
      maskClosable={false}
    >
      {!statement && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={t("Arrêtez d'abord le décompte final : la restitution se calcule sur le décompte arrêté.")}
        />
      )}
      {locked && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={t('Une restitution est déjà engagée : relancez-la avec les mêmes montants.')}
        />
      )}
      {noDeposit && (
        <Alert type="info" showIcon style={{ marginBottom: 16 }} message={t('Aucun dépôt de garantie à restituer.')} />
      )}
      {submitError && (
        <Alert
          type="error"
          showIcon
          closable
          message={submitError}
          onClose={() => setSubmitError(null)}
          style={{ marginBottom: 16 }}
        />
      )}
      <Form<FormValues>
        form={form}
        layout="vertical"
        preserve={false}
        onFinish={handleFinish}
        initialValues={initial}
        disabled={disabled || submitting || locked}
      >
        {statement && !noDeposit && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message={t('Dépôt détenu : {{held}}. Solde du décompte arrêté : {{balance}}.', {
              held: formatExitCents(heldCents, currency),
              balance: formatExitCents(balanceCents, currency)
            })}
          />
        )}
        {!noDeposit && (
          <>
            <Form.Item name="refundAmount" label={t('Montant restitué au locataire')}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="forfeitAmount" label={t('Montant conservé (retenue)')}>
              <InputNumber min={0} precision={2} style={{ width: '100%' }} />
            </Form.Item>
            {amountError && <Alert type="error" showIcon style={{ marginBottom: 16 }} message={amountError} />}
            <Form.Item
              name="paidAt"
              label={t('Date de paiement')}
              rules={[{ required: true, message: t('Indiquez la date de paiement.') }]}
            >
              <DatePicker format={dateFormat('short')} allowClear={false} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="method" label={t('Moyen de paiement')}>
              <Select options={METHODS.map(method => ({ value: method.value, label: method.label() }))} />
            </Form.Item>
            <Form.Item name="reference" label={t('Référence (facultative)')}>
              <Input maxLength={100} />
            </Form.Item>
          </>
        )}
      </Form>
    </Modal>
  );
};

export default DepositRefundModal;
