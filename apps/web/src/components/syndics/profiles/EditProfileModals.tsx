import React, { useState } from 'react';
import { App, Form, Input, InputNumber, Modal, Select } from 'antd';
import { updateLotOwnerProfile, updateLotTenantProfile } from '../../../services/syndic-service';
import type { LotOwnerProfile, LotTenantProfile } from '../../../types/syndic-types';
import { t } from '../../../i18n/t';
import { profileContactName } from './profile-labels';

/** Jour (AAAA-MM-JJ) d'une date de l'API, pour un champ `date`. */
const day = (value?: string | null) => (value ? value.slice(0, 10) : '');
const toIso = (value: string) => new Date(value).toISOString();

/** Message de l'API : erreur de champ, puis `message`, puis `error`. */
function errorMessage(err: unknown, fallback: string): string {
  const data = (err as { response?: { data?: any } } | null)?.response?.data;
  return data?.errors?.[0]?.message || data?.message || data?.error || fallback;
}

interface EditModalProps<T> {
  tenantId: string;
  syndicId: string;
  profile: T;
  onClose: () => void;
  onSaved: () => void;
}

function useSave(onClose: () => void, onSaved: () => void, success: string, failure: string) {
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const save = async (changes: object, send: () => Promise<unknown>) => {
    // Rien n'a changé : l'API refuse une modification vide (400).
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await send();
      message.success(success);
      onClose();
      onSaved();
    } catch (err) {
      message.error(errorMessage(err, failure));
    } finally {
      setSaving(false);
    }
  };
  return { saving, save };
}

export const EditOwnerProfileModal: React.FC<EditModalProps<LotOwnerProfile>> = ({
  tenantId,
  syndicId,
  profile,
  onClose,
  onSaved
}) => {
  const [form] = Form.useForm();
  const { saving, save } = useSave(
    onClose,
    onSaved,
    t('Profil propriétaire mis à jour'),
    t('Modification du profil propriétaire impossible')
  );
  const initial = {
    ownershipPercentage: Number(profile.ownershipPercentage),
    ownedSince: day(profile.ownedSince),
    ownedUntil: day(profile.ownedUntil)
  };

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    const changes: Parameters<typeof updateLotOwnerProfile>[3] = {};
    if (values.ownershipPercentage !== initial.ownershipPercentage) {
      changes.ownershipPercentage = values.ownershipPercentage;
    }
    if (values.ownedSince !== initial.ownedSince) changes.ownedSince = toIso(values.ownedSince);
    if ((values.ownedUntil || '') !== initial.ownedUntil) {
      changes.ownedUntil = values.ownedUntil ? toIso(values.ownedUntil) : null;
    }
    await save(changes, () => updateLotOwnerProfile(tenantId, syndicId, profile.id, changes));
  };

  return (
    <Modal
      open
      title={t('Modifier le profil propriétaire de {{name}}', {
        name: profileContactName(profile.contact, profile.contactId)
      })}
      onCancel={onClose}
      onOk={() => void submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
    >
      <Form form={form} layout="vertical" initialValues={initial}>
        <Form.Item
          label={t('Part de propriété (%)')}
          name="ownershipPercentage"
          rules={[{ required: true, message: t('Indiquez la part de propriété (ex. 100)') }]}
        >
          <InputNumber min={0.01} max={100} step={0.01} inputMode="decimal" style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item
          label={t('Date de début')}
          name="ownedSince"
          rules={[{ required: true, message: t('Choisissez la date de début de propriété') }]}
        >
          <Input type="date" />
        </Form.Item>
        <Form.Item label={t('Date de fin (optionnel)')} name="ownedUntil">
          <Input type="date" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const EditTenantProfileModal: React.FC<EditModalProps<LotTenantProfile>> = ({
  tenantId,
  syndicId,
  profile,
  onClose,
  onSaved
}) => {
  const [form] = Form.useForm();
  const { saving, save } = useSave(
    onClose,
    onSaved,
    t('Profil locataire mis à jour'),
    t('Modification du profil locataire impossible')
  );
  const initial = {
    tenantSince: day(profile.tenantSince),
    tenantUntil: day(profile.tenantUntil),
    chargesBilledToTenant: profile.chargesBilledToTenant
  };

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    const changes: Parameters<typeof updateLotTenantProfile>[3] = {};
    if (values.tenantSince !== initial.tenantSince) changes.tenantSince = toIso(values.tenantSince);
    if ((values.tenantUntil || '') !== initial.tenantUntil) {
      changes.tenantUntil = values.tenantUntil ? toIso(values.tenantUntil) : null;
    }
    if (values.chargesBilledToTenant !== initial.chargesBilledToTenant) {
      changes.chargesBilledToTenant = values.chargesBilledToTenant;
    }
    await save(changes, () => updateLotTenantProfile(tenantId, syndicId, profile.id, changes));
  };

  return (
    <Modal
      open
      title={t('Modifier le profil locataire de {{name}}', {
        name: profileContactName(profile.contact, profile.contactId)
      })}
      onCancel={onClose}
      onOk={() => void submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
    >
      <Form form={form} layout="vertical" initialValues={initial}>
        <Form.Item
          label={t("Date d'entrée")}
          name="tenantSince"
          rules={[{ required: true, message: t("Choisissez la date d'entrée du locataire") }]}
        >
          <Input type="date" />
        </Form.Item>
        {/* Le serveur ne vérifie pas l'ordre des dates à la modification : contrôle ici. */}
        <Form.Item
          label={t('Date de sortie (optionnel)')}
          name="tenantUntil"
          dependencies={['tenantSince']}
          rules={[
            ({ getFieldValue }) => ({
              validator: (_, value) =>
                !value || value >= getFieldValue('tenantSince')
                  ? Promise.resolve()
                  : Promise.reject(new Error(t("La date de sortie doit suivre la date d'entrée")))
            })
          ]}
        >
          <Input type="date" />
        </Form.Item>
        <Form.Item label={t('Charges facturées au locataire')} name="chargesBilledToTenant">
          <Select
            options={[
              { value: true, label: t('Oui') },
              { value: false, label: t('Non') }
            ]}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
