import React, { useState } from 'react';
import { Alert, App, DatePicker, Form, Input, InputNumber, Modal } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import {
  recordKeysHandover,
  type ExitMeters,
  type KeysHandoverInput,
  type KeysHandoverResponse,
  type LeaseExitDossier
} from '../../../services/lease-exit-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';

/**
 * Dossier transmis à `onDone` quand la remise en disponibilité du bien a échoué : il porte les données
 * saisies, pour que l'onglet Sortie puisse rejouer la remise des clés à l'identique.
 */
export type KeysHandoverDone = KeysHandoverResponse & { keysHandoverInput?: KeysHandoverInput };

export interface KeysHandoverModalProps {
  open: boolean;
  tenantId: string;
  exit: LeaseExitDossier;
  onClose: () => void;
  onDone: (exit: LeaseExitDossier) => void;
}

type FormValues = {
  keysReturnedAt?: Dayjs;
  keysCount?: number;
  electricity?: string;
  water?: string;
  gas?: string;
  tenantNewAddress?: string;
};

function initialValues(exit: LeaseExitDossier): FormValues {
  return {
    keysReturnedAt: exit.keysReturnedAt ? dayjs(exit.keysReturnedAt) : dayjs(),
    keysCount: exit.keysCount ?? undefined,
    electricity: exit.meters?.electricity ?? '',
    water: exit.meters?.water ?? '',
    gas: exit.meters?.gas ?? '',
    tenantNewAddress: exit.tenantNewAddress ?? ''
  };
}

export const KeysHandoverModal: React.FC<KeysHandoverModalProps> = ({ open, tenantId, exit, onClose, onDone }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleClose = () => {
    if (submitting) return;
    setSubmitError(null);
    onClose();
  };

  const handleFinish = async (values: FormValues) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const meters: ExitMeters = {};
      if (values.electricity?.trim()) meters.electricity = values.electricity.trim();
      if (values.water?.trim()) meters.water = values.water.trim();
      if (values.gas?.trim()) meters.gas = values.gas.trim();
      const input: KeysHandoverInput = {
        keysReturnedAt: (values.keysReturnedAt ?? dayjs()).toDate().toISOString(),
        keysCount: Number(values.keysCount),
        meters,
        tenantNewAddress: values.tenantNewAddress?.trim() ? values.tenantNewAddress.trim() : null
      };
      const updated = await recordKeysHandover(tenantId, exit.id, input);
      message.success(t('Remise des clés enregistrée.'));
      const done: KeysHandoverDone =
        updated.propertyRelisting?.status === 'FAILED' ? { ...updated, keysHandoverInput: input } : updated;
      onDone(done);
    } catch (error) {
      setSubmitError(
        writeErrorMessage(
          error,
          t('Une erreur est survenue lors de la remise des clés.'),
          t("Vous n'avez pas le droit d'enregistrer la remise des clés de ce bail.")
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Remise des clés')}
      onCancel={handleClose}
      onOk={() => form.submit()}
      okText={t('Enregistrer la remise')}
      cancelText={t('Annuler')}
      confirmLoading={submitting}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        preserve={false}
        onFinish={handleFinish}
        initialValues={initialValues(exit)}
      >
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message={t(
            "La remise des clés fixe la date limite de restitution du dépôt de garantie à un mois et remet le bien « Disponible » s'il n'est occupé par aucun autre bail."
          )}
        />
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

        <Form.Item
          name="keysReturnedAt"
          label={t('Date et heure de la remise')}
          rules={[
            { required: true, message: t('Indiquez la date de la remise.') },
            {
              validator: (_rule, value: Dayjs | undefined) =>
                value && value.isAfter(dayjs().add(1, 'day'))
                  ? Promise.reject(new Error(t('La date de remise ne peut pas dépasser demain.')))
                  : Promise.resolve()
            }
          ]}
        >
          <DatePicker
            showTime={{ format: 'HH:mm' }}
            format={`${dateFormat('short')} HH:mm`}
            allowClear={false}
            style={{ width: '100%' }}
          />
        </Form.Item>

        <Form.Item
          name="keysCount"
          label={t('Nombre de clés rendues')}
          rules={[
            { required: true, message: t('Indiquez le nombre de clés.') },
            { type: 'integer', min: 0, max: 100, message: t('Entrez un nombre entier entre 0 et 100.') }
          ]}
        >
          <InputNumber min={0} max={100} precision={0} style={{ width: '100%' }} />
        </Form.Item>

        <Form.Item name="electricity" label={t("Relevé du compteur d'électricité")}>
          <Input maxLength={50} />
        </Form.Item>
        <Form.Item name="water" label={t("Relevé du compteur d'eau")}>
          <Input maxLength={50} />
        </Form.Item>
        <Form.Item name="gas" label={t('Relevé du compteur de gaz')}>
          <Input maxLength={50} />
        </Form.Item>

        <Form.Item name="tenantNewAddress" label={t('Nouvelle adresse du locataire')}>
          <Input.TextArea rows={2} maxLength={500} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default KeysHandoverModal;
