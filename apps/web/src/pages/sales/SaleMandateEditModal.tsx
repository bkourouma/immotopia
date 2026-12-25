import React, { useState } from 'react';
import { Alert, App, DatePicker, Form, Input, InputNumber, Modal, Radio } from 'antd';
import dayjs from 'dayjs';
import { updateSaleMandate } from '../../services/sales-service';
import type {
  SaleCommissionMode,
  SaleCommissionPayer,
  SaleMandateDto,
  SaleMandateType,
  UpdateSaleMandateInput
} from '../../services/sales-service';
import { montantSaisiProps } from '../../utils/montant-saisi';
import { onAntFormValidationFailed } from '../../lib/antFormFailure';
import { t } from '../../i18n/t';
import { AgentSelect } from './selectors';
import { COMMISSION_PAYER_LABELS } from './helpers';

interface EditFormValues {
  mandateType: SaleMandateType;
  askingPrice: number;
  minimumPrice?: number | null;
  commissionMode: SaleCommissionMode;
  commissionRate?: number | null;
  commissionFixedAmount?: number | null;
  commissionPayer: SaleCommissionPayer;
  agentUserId?: string | null;
  agentSharePercent?: number | null;
  period: [dayjs.Dayjs, dayjs.Dayjs | null];
  notes?: string | null;
}

/** Les dates arrivent en ISO : seul le jour compte (pas de décalage de fuseau). */
const jour = (iso: string) => dayjs(iso.slice(0, 10));

function valeursInitiales(m: SaleMandateDto): EditFormValues {
  return {
    mandateType: m.mandateType,
    askingPrice: m.askingPrice,
    minimumPrice: m.minimumPrice,
    commissionMode: m.commissionMode,
    commissionRate: m.commissionRate,
    commissionFixedAmount: m.commissionFixedAmount,
    commissionPayer: m.commissionPayer,
    agentUserId: m.agentUserId,
    agentSharePercent: m.agentSharePercent,
    period: [jour(m.startDate), m.endDate ? jour(m.endDate) : null],
    notes: m.notes
  };
}

/**
 * Corps du PATCH. Sur un mandat signé, l'API refuse tout changement d'un champ
 * imprimé : seuls le prix plancher, la part du négociateur et les notes partent.
 */
function corps(values: EditFormValues, mandate: SaleMandateDto): UpdateSaleMandateInput {
  const libres: UpdateSaleMandateInput = {
    minimumPrice: values.minimumPrice ?? null,
    agentSharePercent: values.agentSharePercent ?? null,
    notes: values.notes?.trim() || null
  };
  if (mandate.signedAt) return libres;
  const agent = values.agentUserId ?? null;
  return {
    ...libres,
    mandateType: values.mandateType,
    askingPrice: values.askingPrice,
    commissionMode: values.commissionMode,
    commissionRate: values.commissionMode === 'PERCENT' ? (values.commissionRate ?? null) : null,
    commissionFixedAmount: values.commissionMode === 'FIXED' ? (values.commissionFixedAmount ?? null) : null,
    commissionPayer: values.commissionPayer,
    // Envoyé seulement s'il change : l'API revérifie que le négociateur est actif.
    ...(agent !== mandate.agentUserId ? { agentUserId: agent } : {}),
    startDate: values.period[0].format('YYYY-MM-DD'),
    endDate: values.period[1] ? values.period[1].format('YYYY-MM-DD') : null
  };
}

interface Props {
  tenantId: string;
  mandate: SaleMandateDto;
  onClose: () => void;
  onSaved: () => void;
}

/** Modification d'un mandat de vente actif (le bien et le vendeur ne changent pas). */
export const SaleMandateEditModal: React.FC<Props> = ({ tenantId, mandate, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<EditFormValues>();
  const [saving, setSaving] = useState(false);
  const commissionMode = Form.useWatch('commissionMode', form) ?? mandate.commissionMode;
  const signe = Boolean(mandate.signedAt);

  const soumettre = async (values: EditFormValues) => {
    setSaving(true);
    try {
      await updateSaleMandate(tenantId, mandate.id, corps(values, mandate));
      message.success(t('Mandat modifié.'));
      onClose();
      onSaved();
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('La modification du mandat a échoué.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={t('Modifier le mandat {{number}}', { number: mandate.number })}
      open
      onCancel={onClose}
      onOk={() => form.submit()}
      confirmLoading={saving}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      width={640}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 'var(--space-3)' }}
        message={
          signe
            ? t('Mandat signé : ses conditions sont figées. Seuls le prix plancher, la part et les notes changent.')
            : t('Modifier les conditions annule la demande de signature en cours.')
        }
      />
      <Form<EditFormValues>
        form={form}
        layout="vertical"
        initialValues={valeursInitiales(mandate)}
        onFinish={soumettre}
        onFinishFailed={onAntFormValidationFailed(form)}
      >
        <Form.Item label={t('Type de mandat')} name="mandateType" rules={[{ required: true }]}>
          <Radio.Group disabled={signe}>
            <Radio value="SIMPLE">{t('Simple')}</Radio>
            <Radio value="EXCLUSIVE">{t('Exclusif')}</Radio>
          </Radio.Group>
        </Form.Item>
        <Form.Item
          label={t('Prix demandé')}
          name="askingPrice"
          rules={[{ required: true, message: t('Le prix demandé est requis') }]}
        >
          <InputNumber style={{ width: '100%' }} min={1} disabled={signe} {...montantSaisiProps} />
        </Form.Item>
        <Form.Item label={t('Prix plancher (confidentiel)')} name="minimumPrice">
          <InputNumber style={{ width: '100%' }} min={1} {...montantSaisiProps} />
        </Form.Item>
        <Form.Item label={t('Honoraires — mode')} name="commissionMode" rules={[{ required: true }]}>
          <Radio.Group disabled={signe}>
            <Radio value="PERCENT">{t('Pourcentage')}</Radio>
            <Radio value="FIXED">{t('Forfait')}</Radio>
          </Radio.Group>
        </Form.Item>
        {commissionMode === 'FIXED' ? (
          <Form.Item
            label={t('Forfait des honoraires')}
            name="commissionFixedAmount"
            rules={[{ required: true, message: t('Le forfait est requis') }]}
          >
            <InputNumber style={{ width: '100%' }} min={1} disabled={signe} {...montantSaisiProps} />
          </Form.Item>
        ) : (
          <Form.Item
            label={t("Taux d'honoraires (%)")}
            name="commissionRate"
            rules={[
              { required: true, message: t('Le taux est requis') },
              { type: 'number', min: 0.01, max: 20, message: t('Le taux doit être compris entre 0 et 20 %') }
            ]}
          >
            <InputNumber style={{ width: '100%' }} min={0} max={20} step={0.5} disabled={signe} />
          </Form.Item>
        )}
        <Form.Item label={t('Honoraires à la charge de')} name="commissionPayer" rules={[{ required: true }]}>
          <Radio.Group disabled={signe}>
            <Radio value="SELLER">{COMMISSION_PAYER_LABELS.SELLER}</Radio>
            <Radio value="BUYER">{COMMISSION_PAYER_LABELS.BUYER}</Radio>
          </Radio.Group>
        </Form.Item>
        <Form.Item label={t('Négociateur')} name="agentUserId">
          <AgentSelect tenantId={tenantId} disabled={signe} />
        </Form.Item>
        <Form.Item label={t('Part du négociateur (%)')} name="agentSharePercent">
          <InputNumber style={{ width: '100%' }} min={0} max={100} />
        </Form.Item>
        <Form.Item
          label={t('Période du mandat')}
          name="period"
          rules={[{ required: true, message: t('La date de début est requise') }]}
        >
          <DatePicker.RangePicker
            style={{ width: '100%' }}
            allowEmpty={[false, true]}
            format="DD/MM/YYYY"
            disabled={signe}
          />
        </Form.Item>
        <Form.Item label={t('Notes')} name="notes">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
};
