import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Form, Input, Modal, Select, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined } from '@ant-design/icons';
import { useParams } from 'react-router-dom';
import { ConfirmAction, PageHeader, StateBlock } from '../../components/primitives';
import { partnerKindLabel } from '../../components/rental/lease-endings/legal-case-labels';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { t } from '../../i18n/t';
import {
  createLegalPartner,
  listLegalPartners,
  updateLegalPartner,
  type LegalPartner,
  type LegalPartnerInput,
  type LegalPartnerKind
} from '../../services/legal-cases-service';
import type { Pagination } from '../../services/lease-endings-service';
import { isPermissionDenied, writeErrorMessage } from '../../utils/error-handler';

/**
 * Carnet des intervenants juridiques (spec 053, lot 3) : commissaires de justice
 * (huissiers), avocats, autres. Un intervenant ne se supprime jamais : il se
 * désactive, pour que le journal des dossiers reste complet.
 */

const PAGE_SIZE = 20;
const KINDS: LegalPartnerKind[] = ['BAILIFF', 'LAWYER', 'OTHER'];

type ActiveFilter = 'active' | 'inactive' | 'all';
type LoadError = { kind: 'forbidden' | 'error' };

type FormValues = {
  kind: LegalPartnerKind;
  name: string;
  contactName?: string;
  jurisdiction?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
};

const orNull = (value: string | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  return trimmed.length > 0 ? trimmed : null;
};

function toInput(values: FormValues, isActive?: boolean): LegalPartnerInput {
  return {
    kind: values.kind,
    name: values.name.trim(),
    contactName: orNull(values.contactName),
    jurisdiction: orNull(values.jurisdiction),
    phone: orNull(values.phone),
    email: orNull(values.email),
    address: orNull(values.address),
    notes: orNull(values.notes),
    ...(isActive === undefined ? {} : { isActive })
  };
}

function partnerToInput(partner: LegalPartner, isActive: boolean): LegalPartnerInput {
  return {
    kind: partner.kind,
    name: partner.name,
    contactName: partner.contactName,
    jurisdiction: partner.jurisdiction,
    phone: partner.phone,
    email: partner.email,
    address: partner.address,
    notes: partner.notes,
    isActive
  };
}

const PartnerModal: React.FC<{
  open: boolean;
  partner: LegalPartner | null;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}> = ({ open, partner, tenantId, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) setError(null);
  }, [open, partner?.id]);

  const handleFinish = async (values: FormValues) => {
    setSaving(true);
    setError(null);
    try {
      if (partner) {
        await updateLegalPartner(tenantId, partner.id, toInput(values, partner.isActive));
        message.success(t('Intervenant modifié.'));
      } else {
        await createLegalPartner(tenantId, toInput(values));
        message.success(t('Intervenant ajouté.'));
      }
      onSaved();
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de l'enregistrement de l'intervenant."),
          t("Vous n'avez pas le droit de gérer les intervenants juridiques.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={partner ? t("Modifier l'intervenant") : t('Ajouter un intervenant')}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        preserve={false}
        onFinish={handleFinish}
        initialValues={{
          kind: partner?.kind ?? 'BAILIFF',
          name: partner?.name ?? '',
          contactName: partner?.contactName ?? '',
          jurisdiction: partner?.jurisdiction ?? '',
          phone: partner?.phone ?? '',
          email: partner?.email ?? '',
          address: partner?.address ?? '',
          notes: partner?.notes ?? ''
        }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form.Item name="kind" label={t('Type')} rules={[{ required: true, message: t('Choisissez un type.') }]}>
          <Select options={KINDS.map(kind => ({ value: kind, label: partnerKindLabel(kind) }))} />
        </Form.Item>
        <Form.Item
          name="name"
          label={t("Nom de l'étude ou du cabinet")}
          rules={[
            {
              required: true,
              whitespace: true,
              message: t('Saisissez le nom.')
            }
          ]}
        >
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="contactName" label={t('Contact')}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item name="jurisdiction" label={t('Ressort')}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item
          name="phone"
          label={t('Téléphone')}
          rules={[{ max: 40, message: t('Le téléphone ne doit pas dépasser 40 caractères.') }]}
        >
          <Input maxLength={40} inputMode="tel" />
        </Form.Item>
        <Form.Item
          name="email"
          label={t('E-mail')}
          rules={[{ type: 'email', message: t('Saisissez une adresse e-mail valide.') }]}
        >
          <Input maxLength={200} inputMode="email" />
        </Form.Item>
        <Form.Item name="address" label={t('Adresse')}>
          <Input.TextArea rows={2} maxLength={500} />
        </Form.Item>
        <Form.Item name="notes" label={t('Notes')}>
          <Input.TextArea rows={3} maxLength={2000} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

export default function LegalPartnersPage() {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { message } = App.useApp();
  const { permissions } = useMyMenuAccess(tenantId);
  const canView = permissions === null || permissions.has('RENTAL_LITIGATION_VIEW');
  const canManage = permissions === null || permissions.has('RENTAL_LITIGATION_MANAGE');

  const [kind, setKind] = useState<LegalPartnerKind | undefined>(undefined);
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('active');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<LegalPartner[]>([]);
  const [pagination, setPagination] = useState<Pagination>({ page: 1, limit: PAGE_SIZE, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<LoadError | null>(null);
  const [editing, setEditing] = useState<LegalPartner | null>(null);
  const [creating, setCreating] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    if (!tenantId) return;
    const request = ++requestRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await listLegalPartners(tenantId, {
        kind,
        active: activeFilter === 'active' ? true : activeFilter === 'inactive' ? false : 'all',
        search: search || undefined,
        page,
        limit: PAGE_SIZE
      });
      if (request !== requestRef.current) return;
      setItems(result.data);
      setPagination(result.pagination);
    } catch (e) {
      if (request !== requestRef.current) return;
      setLoadError({ kind: isPermissionDenied(e) ? 'forbidden' : 'error' });
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [tenantId, kind, activeFilter, search, page]);

  useEffect(() => {
    if (canView) void load();
  }, [load, canView]);

  const setActive = async (partner: LegalPartner, isActive: boolean) => {
    if (!tenantId) return;
    try {
      await updateLegalPartner(tenantId, partner.id, partnerToInput(partner, isActive));
      message.success(isActive ? t('Intervenant réactivé.') : t('Intervenant désactivé.'));
      await load();
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de la modification de l'intervenant."),
          t("Vous n'avez pas le droit de gérer les intervenants juridiques.")
        )
      );
    }
  };

  const columns: ColumnsType<LegalPartner> = [
    {
      title: t('Étude ou cabinet'),
      dataIndex: 'name',
      key: 'name',
      render: (name: string) => <strong>{name}</strong>
    },
    {
      title: t('Type'),
      dataIndex: 'kind',
      key: 'kind',
      render: (value: LegalPartnerKind) => partnerKindLabel(value)
    },
    { title: t('Contact'), dataIndex: 'contactName', key: 'contactName', render: (v: string | null) => v ?? '—' },
    { title: t('Ressort'), dataIndex: 'jurisdiction', key: 'jurisdiction', render: (v: string | null) => v ?? '—' },
    { title: t('Téléphone'), dataIndex: 'phone', key: 'phone', render: (v: string | null) => v ?? '—' },
    { title: t('E-mail'), dataIndex: 'email', key: 'email', render: (v: string | null) => v ?? '—' },
    {
      title: t('Dossiers ouverts'),
      dataIndex: 'openCasesCount',
      key: 'openCasesCount',
      align: 'end',
      render: (value: number) => value
    },
    {
      title: t('Statut'),
      dataIndex: 'isActive',
      key: 'isActive',
      render: (value: boolean) => <Tag color={value ? 'green' : 'default'}>{value ? t('Actif') : t('Inactif')}</Tag>
    },
    ...(canManage
      ? [
          {
            title: t('Actions'),
            key: 'actions',
            align: 'end' as const,
            render: (_: unknown, partner: LegalPartner) => (
              <Space size="small" wrap>
                <Button size="small" onClick={() => setEditing(partner)}>
                  {t('Modifier')}
                </Button>
                {partner.isActive ? (
                  <ConfirmAction
                    title={t("Désactiver l'intervenant « {{name}} » ?", { name: partner.name })}
                    description={t(
                      'Il ne sera plus proposé pour les nouveaux dossiers. Les dossiers existants le conservent.'
                    )}
                    okText={t('Oui, désactiver')}
                    onConfirm={() => setActive(partner, false)}
                  >
                    <Button size="small">{t('Désactiver')}</Button>
                  </ConfirmAction>
                ) : (
                  <Button size="small" onClick={() => void setActive(partner, true)}>
                    {t('Réactiver')}
                  </Button>
                )}
              </Space>
            )
          }
        ]
      : [])
  ];

  return (
    <>
      <PageHeader
        title={t('Intervenants juridiques')}
        subtitle={t('Commissaires de justice (huissiers), avocats et autres intervenants des dossiers de contentieux.')}
        primaryAction={
          canManage
            ? { label: t('Ajouter un intervenant'), onClick: () => setCreating(true), icon: <PlusOutlined /> }
            : undefined
        }
      />
      {!canView ? (
        <StateBlock variant="forbidden" />
      ) : (
        <>
          <Space wrap style={{ marginBottom: 16, width: '100%' }}>
            <Select<LegalPartnerKind | undefined>
              allowClear
              placeholder={t('Tous les types')}
              aria-label={t('Type')}
              style={{ minWidth: 240 }}
              value={kind}
              onChange={value => {
                setKind(value);
                setPage(1);
              }}
              options={KINDS.map(k => ({ value: k, label: partnerKindLabel(k) }))}
            />
            <Select<ActiveFilter>
              aria-label={t('Statut')}
              style={{ minWidth: 160 }}
              value={activeFilter}
              onChange={value => {
                setActiveFilter(value);
                setPage(1);
              }}
              options={[
                { value: 'active', label: t('Actifs') },
                { value: 'inactive', label: t('Inactifs') },
                { value: 'all', label: t('Tous') }
              ]}
            />
            <Input.Search
              allowClear
              aria-label={t('Rechercher')}
              placeholder={t('Rechercher un intervenant')}
              style={{ minWidth: 240 }}
              value={searchInput}
              onChange={event => setSearchInput(event.target.value)}
              onSearch={value => {
                setSearch(value.trim());
                setPage(1);
              }}
            />
          </Space>
          {loadError ? (
            <StateBlock
              variant={loadError.kind === 'forbidden' ? 'forbidden' : 'error'}
              onRetry={loadError.kind === 'error' ? () => void load() : undefined}
            />
          ) : !loading && items.length === 0 ? (
            <StateBlock
              variant={kind || search || activeFilter !== 'active' ? 'no-results' : 'empty'}
              title={t('Aucun intervenant')}
              description={t('Aucun intervenant ne correspond à ces critères.')}
            />
          ) : (
            <Table<LegalPartner>
              rowKey="id"
              size="small"
              columns={columns}
              dataSource={items}
              loading={loading}
              scroll={{ x: 'max-content' }}
              pagination={{
                current: pagination.page,
                pageSize: pagination.limit,
                total: pagination.total,
                showSizeChanger: false,
                onChange: next => setPage(next)
              }}
            />
          )}
        </>
      )}
      <PartnerModal
        open={creating || editing !== null}
        partner={editing}
        tenantId={tenantId ?? ''}
        onClose={() => {
          setCreating(false);
          setEditing(null);
        }}
        onSaved={() => {
          setCreating(false);
          setEditing(null);
          void load();
        }}
      />
    </>
  );
}
