import React, { useState } from 'react';
import { App, Form, Input, Modal, Select } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { managerMaintenanceService } from '../../../services/maintenance-service';
import { linkSyndicMaintenanceRequest } from '../../../services/syndic-service';
import { t } from '../../../i18n/t';

interface LinkMaintenanceRequestModalProps {
  tenantId: string;
  syndicId: string;
  lotOptions: { value: string; label: string }[];
  onClose: () => void;
}

/**
 * Rattache une demande de maintenance à la copropriété (`incidents/link`) : le
 * lien porte sur la copropriété et, au choix, un lot ou les parties communes.
 */
export const LinkMaintenanceRequestModal: React.FC<LinkMaintenanceRequestModalProps> = ({
  tenantId,
  syndicId,
  lotOptions,
  onClose
}) => {
  const { message } = App.useApp();
  const [form] = Form.useForm();
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const isCommonArea = Form.useWatch('isCommonArea', form);
  const tickets = useQuery({
    queryKey: ['syndic-link-maintenance-tickets', tenantId, search],
    queryFn: () => managerMaintenanceService.listTickets(tenantId, { search: search || undefined, limit: 20 })
  });

  const submit = async () => {
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    setSaving(true);
    try {
      await linkSyndicMaintenanceRequest(tenantId, syndicId, {
        maintenanceRequestId: values.maintenanceRequestId,
        lotId: values.isCommonArea ? undefined : values.lotId || undefined,
        isCommonArea: values.isCommonArea,
        costImputation: values.costImputation,
        imputationDetail: values.imputationDetail?.trim() || undefined
      });
      message.success(t('Demande de maintenance rattachée'));
      onClose();
    } catch (err: any) {
      message.error(
        err?.response?.status === 409
          ? t('Cette demande est déjà rattachée à une copropriété.')
          : err?.response?.data?.message || err?.response?.data?.error || t('Rattachement impossible')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={t('Rattacher une demande de maintenance')}
      onCancel={onClose}
      onOk={() => void submit()}
      okText={t('Rattacher')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
    >
      <Form form={form} layout="vertical" initialValues={{ isCommonArea: false, costImputation: 'SYNDICATE' }}>
        <Form.Item
          label={t('Demande de maintenance')}
          name="maintenanceRequestId"
          rules={[{ required: true, message: t('Choisissez une demande') }]}
          validateStatus={tickets.isError ? 'error' : undefined}
          help={tickets.isError ? t('Impossible de charger les demandes de maintenance') : undefined}
        >
          <Select
            showSearch
            filterOption={false}
            onSearch={setSearch}
            loading={tickets.isLoading}
            options={(tickets.data?.data ?? []).map(ticket => ({
              value: ticket.id,
              label: ticket.property?.title ? `${ticket.title} — ${ticket.property.title}` : ticket.title
            }))}
          />
        </Form.Item>
        <Form.Item label={t('Parties communes')} name="isCommonArea">
          <Select
            options={[
              { value: true, label: t('Oui') },
              { value: false, label: t('Non') }
            ]}
          />
        </Form.Item>
        {!isCommonArea && (
          <Form.Item label={t('Lot (optionnel)')} name="lotId">
            <Select allowClear showSearch optionFilterProp="label" options={lotOptions} />
          </Form.Item>
        )}
        <Form.Item label={t('Prise en charge du coût')} name="costImputation">
          <Select
            options={[
              { value: 'SYNDICATE', label: t('Copropriété') },
              { value: 'LOT_OWNER', label: t('Propriétaire du lot') },
              { value: 'LOT_TENANT', label: t('Locataire du lot') },
              { value: 'MIXED', label: t('Répartition mixte') }
            ]}
          />
        </Form.Item>
        <Form.Item label={t('Précisions sur la prise en charge (optionnel)')} name="imputationDetail">
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
    </Modal>
  );
};
