import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { App, Card, Button, Modal, Tag, Space, Spin, DatePicker, Empty, Typography, Table as AntTable } from 'antd';
import {
  PlusOutlined,
  SendOutlined,
  EditOutlined,
  EyeOutlined,
  CalendarOutlined,
  StopOutlined,
  UnorderedListOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { CampaignForm } from '../../components/newsletter/CampaignForm';
import { useListSearch } from '../../hooks/useListSearch';
import {
  newsletterService,
  type NewsletterCampaignFilters,
  type NewsletterList,
  type NewsletterTemplate,
  type NewsletterCampaign,
  type NewsletterCampaignRecipient
} from '../../services/newsletter.service';
import { Table, useConfirmAction } from '../../components/primitives';
import { collectAllPages } from '../../utils/table-export/collect';
import { t } from '../../i18n/t';
import { localizedRecord } from '../../i18n/localized';
import { HelpSectionTitle } from '../../help';

const statusColors: Record<string, string> = {
  DRAFT: 'default',
  SCHEDULED: 'blue',
  SENDING: 'processing',
  SENT: 'success',
  CANCELLED: 'default',
  FAILED: 'error'
};

const statusLabels: Record<string, string> = localizedRecord(() => ({
  DRAFT: t('Brouillon'),
  SCHEDULED: t('Planifiée'),
  SENDING: t('En cours'),
  SENT: t('Envoyée'),
  CANCELLED: t('Annulée'),
  FAILED: t('Échec')
}));

export function NewsletterCampaignsPage() {
  const { message } = App.useApp();
  const confirmAction = useConfirmAction();

  const { tenantId } = useParams<{ tenantId: string }>();
  const [campaigns, setCampaigns] = useState<NewsletterCampaign[]>([]);
  const [lists, setLists] = useState<NewsletterList[]>([]);
  const [templates, setTemplates] = useState<NewsletterTemplate[]>([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState<NewsletterCampaign | null>(null);
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [scheduleDate, setScheduleDate] = useState<dayjs.Dayjs | null>(null);
  const [saving, setSaving] = useState(false);

  // Recherche multicritères, portée par l'URL (?q=…&status=DRAFT,SENT&page=2) : le
  // statut et la page survivent au rechargement, et l'export reprend les mêmes critères.
  const search = useListSearch({
    criteria: [
      {
        key: 'q',
        type: 'text',
        label: t('Rechercher'),
        placeholder: t('Objet de la campagne, nom de la liste…')
      },
      {
        key: 'status',
        type: 'multiSelect',
        label: t('Statut'),
        primary: true,
        options: Object.entries(statusLabels).map(([value, label]) => ({ value, label }))
      },
      {
        key: 'listId',
        type: 'select',
        label: t('Liste de diffusion'),
        primary: true,
        options: lists.map(list => ({ value: list.id, label: list.name }))
      },
      { key: 'created', type: 'dateRange', label: t('Créée du / au'), api: ['from', 'to'] }
    ]
  });
  // Dernière recherche, relue par les rechargements après une action (envoi, annulation…).
  const paramsRef = useRef(search.apiParams);
  paramsRef.current = search.apiParams;
  const paramsKey = JSON.stringify(search.apiParams);

  const loadCampaigns = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    try {
      const data = await newsletterService.listCampaigns(tenantId, paramsRef.current as NewsletterCampaignFilters);
      setCampaigns(data.campaigns);
      setPagination(data.pagination);
    } catch (e) {
      message.error((e as Error).message || t('Erreur lors du chargement'));
    } finally {
      setLoading(false);
    }
  }, [tenantId, message]);

  const loadListsAndTemplates = useCallback(async () => {
    if (!tenantId) return;
    try {
      const [listsData, templatesData] = await Promise.all([
        newsletterService.listLists(tenantId),
        newsletterService.listTemplates(tenantId)
      ]);
      setLists(listsData);
      setTemplates(templatesData);
    } catch (e) {
      message.error((e as Error).message || 'Erreur');
    }
  }, [tenantId, message]);

  useEffect(() => {
    loadCampaigns();
  }, [loadCampaigns, paramsKey]);

  useEffect(() => {
    loadListsAndTemplates();
  }, [loadListsAndTemplates]);

  const handleCreateCampaign = async (values: {
    listId: string;
    templateId?: string;
    subject: string;
    bodyHtml: string;
  }) => {
    if (!tenantId) return;
    setSaving(true);
    try {
      await newsletterService.createCampaign(tenantId, values);
      message.success(t('Campagne créée'));
      setCreateModalOpen(false);
      loadCampaigns();
    } catch (e) {
      message.error((e as Error).message || 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateCampaign = async (values: {
    listId: string;
    templateId?: string;
    subject: string;
    bodyHtml: string;
  }) => {
    if (!tenantId || !selectedCampaign) return;
    setSaving(true);
    try {
      await newsletterService.updateCampaign(tenantId, selectedCampaign.id, {
        subject: values.subject,
        bodyHtml: values.bodyHtml,
        templateId: values.templateId
      });
      message.success(t('Campagne mise à jour'));
      setEditModalOpen(false);
      setSelectedCampaign(null);
      loadCampaigns();
    } catch (e) {
      message.error((e as Error).message || 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  const handleSendCampaign = async (campaign: NewsletterCampaign) => {
    if (!tenantId) return;
    confirmAction({
      title: t('Envoyer la campagne'),
      description: t('Êtes-vous sûr de vouloir envoyer « {{subject}} » à tous les abonnés actifs ?', {
        subject: campaign.subject
      }),
      okText: t('Envoyer la newsletter'),
      onConfirm: async () => {
        try {
          await newsletterService.sendCampaign(tenantId, campaign.id);
          message.success(t('Campagne envoyée'));
          loadCampaigns();
        } catch (e) {
          message.error((e as Error).message || 'Erreur');
          throw e;
        }
      }
    });
  };

  const handleScheduleCampaign = async () => {
    if (!tenantId || !selectedCampaign || !scheduleDate) return;
    setSaving(true);
    try {
      await newsletterService.scheduleCampaign(tenantId, selectedCampaign.id, scheduleDate.toISOString());
      message.success(t('Campagne planifiée'));
      setScheduleModalOpen(false);
      setSelectedCampaign(null);
      setScheduleDate(null);
      loadCampaigns();
    } catch (e) {
      message.error((e as Error).message || 'Erreur');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelCampaign = async (campaign: NewsletterCampaign) => {
    if (!tenantId) return;
    confirmAction({
      title: t('Annuler la campagne'),
      description: t("Annuler l'envoi planifié de « {{subject}} » ?", { subject: campaign.subject }),
      okText: t('Annuler la campagne'),
      danger: true,
      onConfirm: async () => {
        try {
          await newsletterService.cancelCampaign(tenantId, campaign.id);
          message.success(t('Campagne annulée'));
          loadCampaigns();
        } catch (e) {
          message.error((e as Error).message || 'Erreur');
          throw e;
        }
      }
    });
  };

  const [journalCampaign, setJournalCampaign] = useState<NewsletterCampaign | null>(null);
  const [journalRows, setJournalRows] = useState<NewsletterCampaignRecipient[]>([]);
  const [journalPage, setJournalPage] = useState({ current: 1, pageSize: 20, total: 0 });
  const [journalLoading, setJournalLoading] = useState(false);

  const loadJournal = async (campaign: NewsletterCampaign, page = 1, limit = 20) => {
    if (!tenantId) return;
    setJournalLoading(true);
    try {
      const data = await newsletterService.getCampaignRecipients(tenantId, campaign.id, { page, limit });
      setJournalRows(data.recipients);
      setJournalPage({ current: page, pageSize: limit, total: data.pagination.total });
    } catch (e) {
      message.error((e as Error).message || t('Erreur lors du chargement'));
    } finally {
      setJournalLoading(false);
    }
  };

  const openJournal = (campaign: NewsletterCampaign) => {
    setJournalCampaign(campaign);
    setJournalRows([]);
    void loadJournal(campaign);
  };

  const handlePreview = async (campaignId: string) => {
    if (!tenantId) return;
    try {
      const p = await newsletterService.getPreview(tenantId, campaignId);
      setPreview(p);
      setPreviewModalOpen(true);
    } catch (e) {
      message.error((e as Error).message || 'Erreur');
    }
  };

  const columns = [
    {
      title: t('Sujet'),
      dataIndex: 'subject',
      key: 'subject',
      exportValue: (r: NewsletterCampaign) => `${r.subject} — ${statusLabels[r.status] ?? r.status}`,
      render: (v: string, r: NewsletterCampaign) => (
        <Space>
          <Typography.Text strong>{v}</Typography.Text>
          <Tag color={statusColors[r.status]}>{statusLabels[r.status]}</Tag>
        </Space>
      )
    },
    {
      title: t('Liste'),
      dataIndex: 'listName',
      key: 'listName'
    },
    {
      title: t('Statistiques'),
      key: 'stats',
      exportValue: (r: NewsletterCampaign) =>
        r.status === 'SENT' || r.status === 'SENDING' || r.status === 'FAILED'
          ? [
              `${t('Mails envoyés')} : ${r.sentCount ?? 0}`,
              `${t('Mails ouverts')} : ${r.openCount ?? 0}`,
              (r.failedCount ?? 0) > 0 ? `${t('Retournés:')} ${r.failedCount}` : ''
            ]
              .filter(Boolean)
              .join(' — ')
          : '',
      render: (_: unknown, r: NewsletterCampaign) =>
        r.status === 'SENT' || r.status === 'SENDING' || r.status === 'FAILED' ? (
          <Space wrap size="middle">
            <span title={t('Mails envoyés')}>
              {t('Envoyés:')} {r.sentCount ?? 0}
            </span>
            <span title={t('Mails ouverts')}>
              {t('Ouverts :')} {r.openCount ?? 0}
            </span>
            {(r.unsubscribeCount ?? 0) > 0 && (
              <span title={t('Désabonné')}>
                {t('Désabonné')} : {r.unsubscribeCount}
              </span>
            )}
            {(r.failedCount ?? 0) > 0 && (
              <span style={{ color: '#ff4d4f' }} title={t('Retournés / email invalide')}>
                {t('Retournés:')} {r.failedCount}
              </span>
            )}
          </Space>
        ) : (
          '—'
        )
    },
    {
      title: t('Date'),
      dataIndex: 'sentAt',
      key: 'sentAt',
      render: (_: unknown, r: NewsletterCampaign) => {
        if (r.sentAt) return dayjs(r.sentAt).format('DD/MM/YYYY HH:mm');
        if (r.scheduledAt)
          return (
            <>
              {t('Planifié:')} {dayjs(r.scheduledAt).format('DD/MM/YYYY HH:mm')}
            </>
          );
        return dayjs(r.createdAt).format('DD/MM/YYYY');
      }
    },
    {
      title: '',
      key: 'actions',
      render: (_: unknown, record: NewsletterCampaign) => (
        <Space>
          {record.status === 'DRAFT' && (
            <>
              <Button
                type="link"
                size="small"
                icon={<EditOutlined />}
                onClick={() => {
                  setSelectedCampaign(record);
                  setEditModalOpen(true);
                }}
              >
                {t('Modifier')}
              </Button>
              <Button type="link" size="small" icon={<EyeOutlined />} onClick={() => handlePreview(record.id)}>
                {t('Aperçu')}
              </Button>
              <Button
                type="link"
                size="small"
                icon={<CalendarOutlined />}
                onClick={() => {
                  setSelectedCampaign(record);
                  setScheduleDate(null);
                  setScheduleModalOpen(true);
                }}
              >
                {t('Planifier')}
              </Button>
              <Button type="primary" size="small" icon={<SendOutlined />} onClick={() => handleSendCampaign(record)}>
                {t('Envoyer')}
              </Button>
            </>
          )}
          {(record.status === 'SENT' || record.status === 'FAILED' || record.status === 'SENDING') && (
            <Button type="link" size="small" icon={<UnorderedListOutlined />} onClick={() => openJournal(record)}>
              {t("Journal d'envoi")}
            </Button>
          )}
          {record.status === 'SCHEDULED' && (
            <Button
              type="link"
              size="small"
              danger
              icon={<StopOutlined />}
              onClick={() => handleCancelCampaign(record)}
            >
              {t('Annuler')}
            </Button>
          )}
        </Space>
      )
    }
  ];

  return (
    <>
      <div style={{ padding: 24 }}>
        <div className="it-toolbar" style={{ marginBottom: 16 }}>
          <Typography.Title level={4} style={{ margin: 0 }}>
            {t('Campagnes newsletter')}
          </Typography.Title>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateModalOpen(true)}>
            {t('Nouvelle campagne')}
          </Button>
        </div>

        <Card>
          <Table
            aria-label={t('Campagnes newsletter')}
            helpId="communication.newsletter.campagnes.tableau"
            search={search.searchProps}
            exportFilename={t('Campagnes newsletter')}
            exportFetchAll={() =>
              collectAllPages<NewsletterCampaign>(async (page, limit) => {
                const data = await newsletterService.listCampaigns(tenantId as string, {
                  ...(search.filterParams as NewsletterCampaignFilters),
                  page,
                  limit
                });
                return { items: data.campaigns ?? [], total: data.pagination?.total ?? 0 };
              })
            }
            scroll={{ x: 'max-content' }}
            loading={loading}
            columns={columns}
            dataSource={campaigns}
            rowKey="id"
            pagination={search.tablePagination(pagination.total)}
            locale={
              search.isFiltered
                ? undefined
                : {
                    emptyText: (
                      <Empty description={t('Aucune campagne pour le moment.')}>
                        <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateModalOpen(true)}>
                          {t('Nouvelle campagne')}
                        </Button>
                      </Empty>
                    )
                  }
            }
          />
        </Card>
      </div>

      <Modal
        title={
          <HelpSectionTitle title={t('Nouvelle campagne')} helpId="communication.newsletter.campagnes.formulaire" />
        }
        open={createModalOpen}
        onCancel={() => setCreateModalOpen(false)}
        footer={null}
        width={800}
        destroyOnClose
      >
        <CampaignForm
          lists={lists}
          templates={templates}
          loading={!lists.length}
          saving={saving}
          onSubmit={handleCreateCampaign}
        />
      </Modal>

      <Modal
        title={
          <HelpSectionTitle title={t('Modifier la campagne')} helpId="communication.newsletter.campagnes.formulaire" />
        }
        open={editModalOpen}
        onCancel={() => {
          setEditModalOpen(false);
          setSelectedCampaign(null);
        }}
        footer={null}
        width={800}
        destroyOnClose
      >
        {selectedCampaign && (
          <CampaignForm
            lists={lists}
            templates={templates}
            campaign={selectedCampaign}
            loading={false}
            saving={saving}
            onSubmit={handleUpdateCampaign}
            onPreview={handlePreview}
          />
        )}
      </Modal>

      <Modal
        title={<HelpSectionTitle title={t('Aperçu')} helpId="communication.newsletter.campagnes.apercu" />}
        open={previewModalOpen}
        onCancel={() => {
          setPreviewModalOpen(false);
          setPreview(null);
        }}
        footer={null}
        width={700}
      >
        {preview && (
          <div>
            <p>
              <strong>{t('Sujet :')}</strong> {preview.subject}
            </p>
            {/*
              Campaign HTML is authored by users in the template editor, so it is
              untrusted. Rendering it with dangerouslySetInnerHTML executed that
              markup inside the app (stored XSS). A sandboxed iframe with no
              allow-scripts and no allow-same-origin renders it inert instead.
            */}
            <iframe
              title={t('Aperçu de la campagne')}
              sandbox=""
              srcDoc={preview.html}
              style={{ border: '1px solid #d9d9d9', width: '100%', height: 400, background: '#fff' }}
            />
          </div>
        )}
      </Modal>

      <Modal
        title={t("Journal d'envoi")}
        open={journalCampaign !== null}
        onCancel={() => setJournalCampaign(null)}
        footer={null}
        width={800}
      >
        {journalCampaign && (
          <>
            <p>
              <strong>{t('Sujet :')}</strong> {journalCampaign.subject}
            </p>
            <AntTable<NewsletterCampaignRecipient>
              size="small"
              rowKey="id"
              loading={journalLoading}
              dataSource={journalRows}
              scroll={{ x: 'max-content' }}
              pagination={{
                ...journalPage,
                onChange: (page, pageSize) => void loadJournal(journalCampaign, page, pageSize)
              }}
              columns={[
                { title: t('Email'), dataIndex: 'email', key: 'email' },
                {
                  title: t('Statut'),
                  dataIndex: 'status',
                  key: 'status',
                  render: (s: string) =>
                    s === 'SENT' ? <Tag color="success">{t('Envoyée')}</Tag> : <Tag color="error">{t('Échec')}</Tag>
                },
                {
                  title: t('Date'),
                  dataIndex: 'sentAt',
                  key: 'sentAt',
                  render: (v: string | null) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—')
                },
                {
                  title: t('Ouverts :'),
                  dataIndex: 'openedAt',
                  key: 'openedAt',
                  render: (v: string | null) => (v ? dayjs(v).format('DD/MM/YYYY HH:mm') : '—')
                },
                {
                  title: t('Retournés / email invalide'),
                  dataIndex: 'failureReason',
                  key: 'failureReason',
                  render: (v: string | null) => v || '—'
                }
              ]}
            />
          </>
        )}
      </Modal>

      <Modal
        title={
          <HelpSectionTitle title={t("Planifier l'envoi")} helpId="communication.newsletter.campagnes.planification" />
        }
        open={scheduleModalOpen}
        onOk={handleScheduleCampaign}
        onCancel={() => {
          setScheduleModalOpen(false);
          setSelectedCampaign(null);
          setScheduleDate(null);
        }}
        confirmLoading={saving}
        okText={t("Planifier l'envoi")}
        okButtonProps={{ disabled: !scheduleDate || (scheduleDate && scheduleDate.isBefore(dayjs())) }}
      >
        <p>{t("Sélectionnez la date et l'heure d'envoi :")}</p>
        <DatePicker
          showTime
          needConfirm={false}
          format="DD/MM/YYYY HH:mm"
          value={scheduleDate}
          onChange={v => setScheduleDate(v)}
          disabledDate={d => d && d.isBefore(dayjs(), 'day')}
          style={{ width: '100%' }}
        />
      </Modal>
    </>
  );
}
