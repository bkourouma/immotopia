import React, { useState } from 'react';
import { Alert, App, Button, Checkbox, Form, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { ConfirmAction, MoneyValue, StateBlock } from '../../primitives';
import {
  createLegalCost,
  deleteLegalCost,
  getLegalCase,
  updateLegalCost,
  type LegalCaseCost,
  type LegalCaseDetail,
  type LegalCostInput,
  type LegalCostNature
} from '../../../services/legal-cases-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { costNatureLabel } from './legal-case-labels';

const { Text } = Typography;

export interface LegalCostsPanelProps {
  tenantId: string;
  legalCase: LegalCaseDetail;
  readOnly: boolean;
  onChanged: (next: LegalCaseDetail) => void;
}

const NATURES: LegalCostNature[] = ['BAILIFF_FEES', 'LAWYER_FEES', 'COURT_FEES', 'STORAGE_FEES', 'OTHER'];

type CostFormValues = {
  nature: LegalCostNature;
  label: string;
  amount: string;
  incurredOn: string;
  advancedBy: 'AGENCY' | 'OWNER';
  recoverableFromTenant?: boolean;
  recoveredAmount?: string;
};

/**
 * Montant saisi (« 150 000,5 » ou « 150000.50 ») → chaîne décimale à deux décimales
 * (« 150000.50 »), ou null si la saisie n'est pas un montant.
 */
function normalizeMoneyInput(raw: string | undefined): string | null {
  const compact = (raw ?? '').replace(/\s/g, '').replace(',', '.');
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(compact);
  if (!match) return null;
  return `${match[1]}.${(match[2] ?? '').padEnd(2, '0')}`;
}

/** Montant décimal en centimes entiers : toute comparaison passe par ici, jamais par des flottants. */
function toCents(money: string): number {
  const [whole, fraction = ''] = money.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0').slice(0, 2));
}

function formatDay(value: string): string {
  const date = dayjs(value);
  return date.isValid() ? date.format(dateFormat('short')) : '—';
}

function toInput(values: CostFormValues, current: LegalCaseCost | null): LegalCostInput {
  return {
    nature: values.nature,
    label: values.label.trim(),
    amount: normalizeMoneyInput(values.amount) ?? '0.00',
    incurredOn: values.incurredOn,
    advancedBy: values.advancedBy,
    recoverableFromTenant: Boolean(values.recoverableFromTenant),
    recoveredAmount: normalizeMoneyInput(values.recoveredAmount) ?? '0.00',
    // Le champ n'est pas saisi ici : on renvoie l'existant pour ne pas le effacer.
    receiptDocumentId: current?.receiptDocumentId ?? null
  };
}

function initialValuesFor(cost: LegalCaseCost | null): Partial<CostFormValues> {
  if (!cost) {
    return { advancedBy: 'AGENCY', recoverableFromTenant: false, incurredOn: dayjs().format('YYYY-MM-DD') };
  }
  return {
    nature: cost.nature,
    label: cost.label,
    amount: cost.amount,
    incurredOn: dayjs(cost.incurredOn).format('YYYY-MM-DD'),
    advancedBy: cost.advancedBy,
    recoverableFromTenant: cost.recoverableFromTenant,
    recoveredAmount: cost.recoveredAmount
  };
}

const CostModal: React.FC<{
  cost: LegalCaseCost | null;
  saving: boolean;
  error: string | null;
  onCancel: () => void;
  onSubmit: (values: CostFormValues) => void;
}> = ({ cost, saving, error, onCancel, onSubmit }) => {
  const [form] = Form.useForm<CostFormValues>();
  const amountRules = [
    { required: true, message: t('Saisissez un montant.') },
    {
      validator: (_: unknown, value: string | undefined) => {
        const normalized = normalizeMoneyInput(value);
        if (!normalized) return Promise.reject(new Error(t('Saisissez un montant valide.')));
        if (toCents(normalized) <= 0) return Promise.reject(new Error(t('Le montant doit être supérieur à 0.')));
        return Promise.resolve();
      }
    }
  ];

  return (
    <Modal
      open
      title={cost ? t('Modifier le frais') : t('Ajouter un frais')}
      okText={cost ? t('Enregistrer') : t('Ajouter')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      onOk={() => form.submit()}
      onCancel={() => !saving && onCancel()}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<CostFormValues>
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={initialValuesFor(cost)}
        onFinish={onSubmit}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form.Item name="nature" label={t('Nature')} rules={[{ required: true, message: t('Choisissez une nature.') }]}>
          <Select options={NATURES.map(value => ({ value, label: costNatureLabel(value) }))} />
        </Form.Item>
        <Form.Item
          name="label"
          label={t('Libellé')}
          rules={[
            { required: true, whitespace: true, message: t('Saisissez un libellé.') },
            { max: 200, message: t('200 caractères au maximum.') }
          ]}
        >
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="amount" label={t('Montant')} rules={amountRules}>
          <Input inputMode="decimal" />
        </Form.Item>
        <Form.Item name="incurredOn" label={t('Date')} rules={[{ required: true, message: t('Choisissez une date.') }]}>
          <Input type="date" />
        </Form.Item>
        <Form.Item
          name="advancedBy"
          label={t('Avancé par')}
          rules={[{ required: true, message: t('Choisissez qui a avancé le frais.') }]}
        >
          <Select
            options={[
              { value: 'AGENCY', label: t('Agence') },
              { value: 'OWNER', label: t('Propriétaire') }
            ]}
          />
        </Form.Item>
        <Form.Item name="recoverableFromTenant" valuePropName="checked">
          <Checkbox>{t('À récupérer sur le locataire')}</Checkbox>
        </Form.Item>
        <Form.Item
          name="recoveredAmount"
          label={t('Montant récupéré')}
          rules={[
            ({ getFieldValue }) => ({
              validator: (_: unknown, value: string | undefined) => {
                if (!value || value.trim() === '') return Promise.resolve();
                const recovered = normalizeMoneyInput(value);
                const amount = normalizeMoneyInput(getFieldValue('amount'));
                if (!recovered) return Promise.reject(new Error(t('Saisissez un montant valide.')));
                if (amount && toCents(recovered) > toCents(amount)) {
                  return Promise.reject(new Error(t('Le montant récupéré ne peut pas dépasser le montant du frais.')));
                }
                return Promise.resolve();
              }
            })
          ]}
        >
          <Input inputMode="decimal" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export const LegalCostsPanel: React.FC<LegalCostsPanelProps> = ({ tenantId, legalCase, readOnly, onChanged }) => {
  const { message } = App.useApp();
  const [editor, setEditor] = useState<{ cost: LegalCaseCost | null } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canWrite = !readOnly && legalCase.status !== 'CLOSED';
  const costs = legalCase.costs;

  const openEditor = (cost: LegalCaseCost | null) => {
    setError(null);
    setEditor({ cost });
  };
  const closeEditor = () => {
    setError(null);
    setEditor(null);
  };

  const handleSubmit = async (values: CostFormValues) => {
    if (!editor) return;
    const input = toInput(values, editor.cost);
    setSaving(true);
    setError(null);
    try {
      const next = editor.cost
        ? await updateLegalCost(tenantId, legalCase.id, editor.cost.id, input)
        : await createLegalCost(tenantId, legalCase.id, input);
      setEditor(null);
      onChanged(next);
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t('Impossible d’enregistrer ce frais.'),
          t("Vous n'avez pas le droit de modifier ce dossier.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (cost: LegalCaseCost) => {
    try {
      await deleteLegalCost(tenantId, legalCase.id, cost.id);
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t('Impossible de supprimer ce frais.'),
          t("Vous n'avez pas le droit de supprimer ce frais.")
        )
      );
      return;
    }
    try {
      onChanged(await getLegalCase(tenantId, legalCase.id));
      message.success(t('Frais supprimé.'));
    } catch {
      message.error(t('Le frais est supprimé, mais le dossier n’a pas pu être relu. Rechargez la page.'));
    }
  };

  const columns: ColumnsType<LegalCaseCost> = [
    { title: t('Nature'), dataIndex: 'nature', render: (value: LegalCostNature) => costNatureLabel(value) },
    { title: t('Libellé'), dataIndex: 'label' },
    {
      title: t('Montant'),
      dataIndex: 'amount',
      align: 'end',
      render: (value: string, cost) => <MoneyValue value={value} currency={cost.currency} fractionDigits={2} />
    },
    { title: t('Date'), dataIndex: 'incurredOn', render: (value: string) => formatDay(value) },
    {
      title: t('Avancé par'),
      dataIndex: 'advancedBy',
      render: (value: LegalCaseCost['advancedBy']) => (value === 'AGENCY' ? t('Agence') : t('Propriétaire'))
    },
    {
      title: t('À récupérer sur le locataire'),
      dataIndex: 'recoverableFromTenant',
      render: (value: boolean) => (value ? t('Oui') : t('Non'))
    },
    {
      title: t('Récupéré'),
      dataIndex: 'recoveredAmount',
      align: 'end',
      render: (value: string, cost) => <MoneyValue value={value} currency={cost.currency} fractionDigits={2} />
    },
    {
      title: t('Justificatif'),
      dataIndex: 'receiptDocumentId',
      render: (value: string | null) => (value ? <Tag color="green">{t('Joint')}</Tag> : <Tag>{t('Absent')}</Tag>)
    }
  ];

  if (canWrite) {
    columns.push({
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_: unknown, cost: LegalCaseCost) => (
        <Space size="small" wrap>
          <Button size="small" onClick={() => openEditor(cost)}>
            {t('Modifier')}
          </Button>
          <ConfirmAction
            title={t('Supprimer le frais « {{label}} » ?', { label: cost.label })}
            description={t('Le frais sera retiré du dossier.')}
            okText={t('Supprimer')}
            danger
            onConfirm={() => handleDelete(cost)}
          >
            <Button size="small" danger>
              {t('Supprimer')}
            </Button>
          </ConfirmAction>
        </Space>
      )
    });
  }

  const totals = [
    { label: t('Engagés'), value: legalCase.costsTotals.engaged },
    { label: t('À récupérer sur le locataire'), value: legalCase.costsTotals.recoverable },
    { label: t('Récupérés'), value: legalCase.costsTotals.recovered }
  ];

  return (
    <div>
      <Alert
        type="info"
        showIcon
        message={t('Suivi seul : aucune écriture comptable, aucune facture, aucun mouvement de trésorerie.')}
        style={{ marginBottom: 16 }}
      />

      <Space size="large" wrap style={{ marginBottom: 16 }}>
        {totals.map(item => (
          <Space key={item.label} orientation="vertical" size={0}>
            <Text type="secondary">{item.label}</Text>
            <MoneyValue value={item.value} currency={legalCase.currency} fractionDigits={2} />
          </Space>
        ))}
      </Space>

      {canWrite && (
        <Space style={{ marginBottom: 16, width: '100%', justifyContent: 'flex-end' }} wrap>
          <Button type="primary" onClick={() => openEditor(null)}>
            {t('Ajouter un frais')}
          </Button>
        </Space>
      )}

      {costs.length === 0 ? (
        <StateBlock
          variant="empty"
          title={t('Aucun frais')}
          description={t('Aucun frais de procédure n’est enregistré pour ce dossier.')}
        />
      ) : (
        <Table<LegalCaseCost>
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={costs}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      )}

      {editor && (
        <CostModal cost={editor.cost} saving={saving} error={error} onCancel={closeEditor} onSubmit={handleSubmit} />
      )}
    </div>
  );
};

export default LegalCostsPanel;
