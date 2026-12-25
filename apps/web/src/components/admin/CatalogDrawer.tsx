import React, { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Drawer, Form, Input, InputNumber, Modal, Space, Switch, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  listCatalog,
  updateCatalogItem,
  type CatalogEntry,
  type CatalogItemPatch
} from '../../services/subscription-v2-service';
import { MoneyValue, StateBlock, StatusTag, Table } from '../primitives';
import { t } from '../../i18n/t';

const { Text } = Typography;

type FormValues = {
  name: string;
  description?: string;
  monthlyPrice: number;
  setupPrice: number;
  isSellable: boolean;
};

/** Champs réellement modifiés : la route ne reçoit que ceux-là. */
function diffPatch(entry: CatalogEntry, values: FormValues): CatalogItemPatch {
  const patch: CatalogItemPatch = {};
  const name = values.name.trim();
  const description = values.description?.trim() || null;
  if (name !== entry.name) patch.name = name;
  if (description !== (entry.description || null)) patch.description = description;
  if (values.monthlyPrice !== entry.monthlyPrice) patch.monthlyPrice = values.monthlyPrice;
  if (values.setupPrice !== entry.setupPrice) patch.setupPrice = values.setupPrice;
  if (values.isSellable !== entry.isSellable) patch.isSellable = values.isSellable;
  return patch;
}

const ImpactNotice: React.FC = () => (
  <Alert
    type="warning"
    showIcon
    message={t('Effet sur les abonnés existants')}
    description={
      <ul style={{ margin: 0, paddingInlineStart: 'var(--space-4)' }}>
        <li>{t('Les prix déjà souscrits sont figés : l’abonnement récurrent en cours ne change pas.')}</li>
        <li>
          {t(
            'Les nouveaux prix s’appliquent aux prochains ajouts, changements de pack et devis. Le prix d’une extension s’applique aussi aux prochains dépassements facturés des abonnés existants.'
          )}
        </li>
        <li>{t('La mise en route d’une première facture pas encore émise utilise le prix du catalogue.')}</li>
        <li>{t('Un nouveau nom apparaît aussi chez les abonnés existants.')}</li>
        <li>{t('Une offre retirée de la vente reste active pour ceux qui l’ont souscrite.')}</li>
        <li>{t('Un réalignement du catalogue au déploiement peut écraser cette modification.')}</li>
      </ul>
    }
  />
);

const EditModal: React.FC<{ entry: CatalogEntry | null; onClose: () => void; onSaved: () => Promise<void> }> = ({
  entry,
  onClose,
  onSaved
}) => {
  const { message, modal } = App.useApp();
  const [form] = Form.useForm<FormValues>();

  useEffect(() => {
    if (entry) {
      form.setFieldsValue({
        name: entry.name,
        description: entry.description ?? '',
        monthlyPrice: entry.monthlyPrice,
        setupPrice: entry.setupPrice,
        isSellable: entry.isSellable
      });
    }
  }, [entry, form]);

  const save = async (target: CatalogEntry, patch: CatalogItemPatch) => {
    try {
      await updateCatalogItem(target.code, patch);
      message.success(t('Offre mise à jour'));
      onClose();
      await onSaved();
    } catch (err: any) {
      message.error(err.response?.data?.message || t('Erreur lors de la mise à jour'));
    }
  };

  const review = async () => {
    if (!entry) return;
    const values = await form.validateFields();
    const patch = diffPatch(entry, values);
    if (Object.keys(patch).length === 0) {
      message.info(t('Aucune modification à enregistrer.'));
      return;
    }
    const priceLine = (label: string, before: number, after: number) => (
      <p>
        {label} : <MoneyValue value={before} /> → <MoneyValue value={after} />
        {before === after ? ` (${t('inchangé')})` : ''}
      </p>
    );
    modal.confirm({
      title: t('Modifier l’offre « {{value}} » ?', { value: entry.name }),
      width: 560,
      content: (
        <div>
          {priceLine(t('Prix mensuel HT'), entry.monthlyPrice, values.monthlyPrice)}
          {priceLine(t('Mise en route HT'), entry.setupPrice, values.setupPrice)}
          <ImpactNotice />
        </div>
      ),
      okText: t('Confirmer la modification'),
      cancelText: t('Annuler'),
      onOk: () => save(entry, patch)
    });
  };

  const hasPriceRules = Boolean(entry?.rules?.byHeldPacks?.length || entry?.rules?.lotTiers?.length);

  return (
    <Modal
      title={t('Modifier l’offre')}
      open={!!entry}
      onCancel={onClose}
      onOk={() => void review()}
      okText={t('Vérifier les changements')}
      cancelText={t('Annuler')}
      destroyOnHidden
    >
      {hasPriceRules && (
        <Alert
          style={{ marginBottom: 'var(--space-3)' }}
          type="info"
          showIcon
          message={t(
            'Cette offre a des prix particuliers (selon les packs ou paliers) que ce formulaire ne modifie pas.'
          )}
        />
      )}
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item label={t('Nom')} name="name" rules={[{ required: true, whitespace: true }, { max: 120 }]}>
          <Input />
        </Form.Item>
        <Form.Item label={t('Description')} name="description" rules={[{ max: 500 }]}>
          <Input.TextArea rows={2} />
        </Form.Item>
        <Form.Item label={t('Prix mensuel HT')} name="monthlyPrice" rules={[{ required: true }]}>
          <InputNumber min={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label={t('Mise en route HT')} name="setupPrice" rules={[{ required: true }]}>
          <InputNumber min={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item label={t('En vente')} name="isSellable" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Form>
    </Modal>
  );
};

/** Catalogue des offres (super-admin) : la page Agences n'est montée que sous la garde SUPER_ADMIN. */
export const CatalogDrawer: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const [entries, setEntries] = useState<CatalogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CatalogEntry | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setEntries(await listCatalog(true));
    } catch (err: any) {
      setError(err.response?.data?.message || t('Erreur lors du chargement du catalogue'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const columns: ColumnsType<CatalogEntry> = [
    {
      title: t('Offre'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string, entry) => (
        <Space direction="vertical" size={0}>
          <Text strong>{name}</Text>
          <Text type="secondary">{entry.code}</Text>
        </Space>
      )
    },
    { title: t('Prix mensuel HT'), dataIndex: 'monthlyPrice', key: 'monthly', render: v => <MoneyValue value={v} /> },
    { title: t('Mise en route HT'), dataIndex: 'setupPrice', key: 'setup', render: v => <MoneyValue value={v} /> },
    {
      title: t('En vente'),
      dataIndex: 'isSellable',
      key: 'sellable',
      render: (v: boolean) => (
        <StatusTag status={v ? 'ACTIVE' : 'ENDED'} tone={v ? 'success' : 'neutral'} label={v ? t('Oui') : t('Non')} />
      )
    },
    {
      title: t('Actions'),
      key: 'actions',
      render: (_, entry) => (
        <Button size="small" onClick={() => setEditing(entry)}>
          {t('Modifier')}
        </Button>
      )
    }
  ];

  return (
    <Drawer title={t('Catalogue des offres')} open={open} onClose={onClose} width="min(900px, 100%)">
      {error ? (
        <StateBlock variant="error" description={error} onRetry={() => void load()} />
      ) : (
        <Table<CatalogEntry>
          aria-label={t('Catalogue des offres')}
          exportFilename={t('Catalogue des offres')}
          rowKey="code"
          size="small"
          loading={loading}
          columns={columns}
          dataSource={entries}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      )}
      <EditModal entry={editing} onClose={() => setEditing(null)} onSaved={load} />
    </Drawer>
  );
};
