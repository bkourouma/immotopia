import React, { useEffect, useState } from 'react';
import { Alert, App, Descriptions, Drawer, Form, Input, Modal, Select, Spin } from 'antd';
import dayjs from 'dayjs';
import { MoneyValue, devisePourAffichage } from '../primitives/MoneyValue';
import {
  getContract,
  linkContract,
  listBudgets,
  listContractLinks,
  SyndicContractLink
} from '../../services/syndic-service';
import { BudgetLineItem, MaintenanceContract } from '../../types/syndic-types';
import { contractStatusLabels } from './labels';
import { LinkedProviderInvoices } from './LinkedProviderInvoices';
import { t } from '../../i18n/t';

type BudgetLine = BudgetLineItem & { budgetLabel: string };

async function loadBudgetLines(tenantId: string, syndicId: string): Promise<BudgetLine[]> {
  const budgets = await listBudgets(tenantId, syndicId);
  return budgets.flatMap(budget => (budget.lines || []).map(line => ({ ...line, budgetLabel: budget.label })));
}

const lineLabel = (line: BudgetLine) => `${line.budgetLabel} · ${line.category} — ${line.description}`;
const formatDate = (value: string) => dayjs(value).format('DD/MM/YYYY');

/** Fiche en lecture d'un contrat de maintenance. */
export const ContractDetailDrawer: React.FC<{
  tenantId: string;
  syndicId: string;
  contractId: string | null;
  onClose: () => void;
}> = ({ tenantId, syndicId, contractId, onClose }) => {
  const [contract, setContract] = useState<MaintenanceContract | null>(null);
  const [links, setLinks] = useState<SyndicContractLink[]>([]);
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setContract(null);
    setLinks([]);
    setError(null);
    if (!contractId) return;
    let active = true;
    getContract(tenantId, syndicId, contractId)
      .then(data => active && setContract(data))
      .catch(err => active && setError(err.response?.data?.error || t('Impossible de charger le contrat')));
    // Compléments : leur échec ne masque pas la fiche.
    listContractLinks(tenantId, syndicId)
      .then(data => active && setLinks(data.filter(link => link.maintenanceContractId === contractId)))
      .catch(() => undefined);
    loadBudgetLines(tenantId, syndicId)
      .then(data => active && setLines(data))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [tenantId, syndicId, contractId]);

  const linkText = (link: SyndicContractLink) => {
    const line = lines.find(item => item.id === link.budgetLineItemId);
    return [link.scope, line ? lineLabel(line) : null].filter(Boolean).join(' · ') || t('Rattaché');
  };

  return (
    <Drawer
      title={t('Contrat de maintenance')}
      open={Boolean(contractId)}
      onClose={onClose}
      width={560}
      destroyOnHidden
    >
      {error ? <Alert type="error" message={error} showIcon /> : null}
      {!contract && !error ? <Spin /> : null}
      {contract ? (
        <>
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label={t('Prestataire')}>
              {contract.provider?.name || contract.providerId}
            </Descriptions.Item>
            <Descriptions.Item label={t('Nature')}>{contract.nature}</Descriptions.Item>
            <Descriptions.Item label={t('Début')}>{formatDate(contract.startDate)}</Descriptions.Item>
            <Descriptions.Item label={t('Fin')}>
              {contract.endDate ? formatDate(contract.endDate) : t('Sans fin')}
            </Descriptions.Item>
            <Descriptions.Item label={t('Montant annuel')}>
              {contract.annualAmount ? (
                <MoneyValue value={contract.annualAmount} currency={contract.currency} />
              ) : (
                t('Non renseigné')
              )}
            </Descriptions.Item>
            <Descriptions.Item label={t('Devise')}>{devisePourAffichage(contract.currency)}</Descriptions.Item>
            <Descriptions.Item label={t('Alerte renouvellement (jours)')}>
              {contract.renewalAlertDays}
            </Descriptions.Item>
            <Descriptions.Item label={t('Statut')}>{contractStatusLabels[contract.status]}</Descriptions.Item>
            <Descriptions.Item label={t('Rattachements')}>
              {links.length ? links.map(link => <div key={link.id}>{linkText(link)}</div>) : t('Aucun rattachement')}
            </Descriptions.Item>
          </Descriptions>
          <h4>{t('Factures liées')}</h4>
          <LinkedProviderInvoices tenantId={tenantId} syndicId={syndicId} contractId={contract.id} />
        </>
      ) : null}
    </Drawer>
  );
};

interface LinkValues {
  maintenanceContractId: string;
  scope?: string;
  budgetLineItemId?: string;
}

/**
 * Rattache un contrat existant de la copropriété (périmètre, ligne de budget).
 * Un contrat déjà rattaché n'est plus proposé : l'API n'a ni modification ni retrait de rattachement.
 */
export const LinkContractModal: React.FC<{
  tenantId: string;
  syndicId: string;
  contracts: MaintenanceContract[];
  open: boolean;
  onClose: () => void;
}> = ({ tenantId, syndicId, contracts, open, onClose }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<LinkValues>();
  const [links, setLinks] = useState<SyndicContractLink[] | null>(null);
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setLinks(null);
    listContractLinks(tenantId, syndicId)
      .then(setLinks)
      .catch(err => message.error(err.response?.data?.error || t('Impossible de charger les rattachements')));
    loadBudgetLines(tenantId, syndicId)
      .then(setLines)
      .catch(() => setLines([]));
  }, [open, tenantId, syndicId]);

  const linked = new Set((links ?? []).map(link => link.maintenanceContractId));

  const submit = async () => {
    let values: LinkValues;
    try {
      values = await form.validateFields();
    } catch {
      return;
    }
    setSubmitting(true);
    try {
      await linkContract(tenantId, syndicId, {
        maintenanceContractId: values.maintenanceContractId,
        scope: values.scope?.trim() || undefined,
        budgetLineItemId: values.budgetLineItemId || undefined
      });
      message.success(t('Contrat lié à la copropriété'));
      onClose();
    } catch (err: any) {
      message.error(err.response?.data?.error || t('Liaison du contrat impossible'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title={t('Lier un contrat existant')}
      open={open}
      onCancel={onClose}
      onOk={() => void submit()}
      okText={t('Lier le contrat')}
      cancelText={t('Annuler')}
      confirmLoading={submitting}
      okButtonProps={{ disabled: links === null }}
      destroyOnHidden
    >
      <Form form={form} layout="vertical">
        <Form.Item
          label={t('Contrat')}
          name="maintenanceContractId"
          rules={[{ required: true, message: t('Choisissez le contrat à lier') }]}
        >
          <Select
            showSearch
            optionFilterProp="label"
            loading={links === null}
            disabled={links === null}
            notFoundContent={t('Aucun contrat à lier')}
            options={contracts
              .filter(contract => !linked.has(contract.id))
              .map(contract => ({
                value: contract.id,
                label: `${contract.nature} — ${contract.provider?.name || contract.providerId}`
              }))}
          />
        </Form.Item>
        <Form.Item label={t('Périmètre')} name="scope">
          <Input />
        </Form.Item>
        <Form.Item label={t('Ligne de budget')} name="budgetLineItemId">
          <Select
            allowClear
            showSearch
            optionFilterProp="label"
            options={lines.map(line => ({ value: line.id, label: lineLabel(line) }))}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
};
