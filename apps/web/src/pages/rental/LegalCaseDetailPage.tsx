import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  Collapse,
  Descriptions,
  Form,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  Typography
} from 'antd';
import dayjs from 'dayjs';
import { MoneyValue, PageHeader, SkeletonDetail, StateBlock, StatusTag } from '../../components/primitives';
import { LeaseAttachmentsPanel } from '../../components/rental/lease-endings/LeaseAttachmentsPanel';
import { LegalCostsPanel } from '../../components/rental/lease-endings/LegalCostsPanel';
import { LegalHearingsPanel } from '../../components/rental/lease-endings/LegalHearingsPanel';
import { LegalStepPanel, legalErrorMessage } from '../../components/rental/lease-endings/LegalStepPanel';
import { PaymentPlanPanel } from '../../components/rental/lease-endings/PaymentPlanPanel';
import {
  NO_SELF_HELP_NOTICE,
  consentLabel,
  outcomeLabel,
  partnerKindLabel,
  phaseLabel,
  reasonLabel,
  trackLabel
} from '../../components/rental/lease-endings/legal-case-labels';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { dateFormat } from '../../i18n/format';
import { t } from '../../i18n/t';
import {
  closeLegalCase,
  getLegalCase,
  getLegalCaseJournal,
  listLegalPartners,
  recordOwnerConsent,
  updateLegalCase,
  type ExitAction,
  type LegalCaseDetail,
  type LegalJournalEntry,
  type LegalOutcome,
  type LegalPartner
} from '../../services/legal-cases-service';
import { listLeaseAttachments, type DocumentRef } from '../../services/lease-attachments-service';
import { LEASE_TAB_PARAM } from './lease-detail-tabs';

const { Text } = Typography;
const { TextArea } = Input;

const OUTCOMES: LegalOutcome[] = [
  'SETTLED',
  'PLAN_HONORED',
  'VOLUNTARY_DEPARTURE',
  'EVICTION_EXECUTED',
  'CLAIM_REJECTED',
  'ABANDONED',
  'IRRECOVERABLE'
];

/** Issues qui supposent une libération des lieux : le dossier de sortie est obligatoire. */
const OUTCOMES_NEEDING_EXIT: ReadonlySet<LegalOutcome> = new Set<LegalOutcome>([
  'EVICTION_EXECUTED',
  'VOLUNTARY_DEPARTURE'
]);

function fmtDay(value: string | null | undefined, format: 'short' | 'dateTime' = 'short'): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat(format)) : '—';
}

function todayIso(): string {
  return dayjs().format('YYYY-MM-DD');
}

// ---------- Créance et frais ----------

const ClaimCard: React.FC<{ legalCase: LegalCaseDetail }> = ({ legalCase }) => {
  const rows = [
    {
      key: 'rent',
      label: t('Loyers'),
      open: legalCase.claimBreakdownAtOpening.rent,
      now: legalCase.currentClaimBreakdown.rent
    },
    {
      key: 'charges',
      label: t('Charges'),
      open: legalCase.claimBreakdownAtOpening.charges,
      now: legalCase.currentClaimBreakdown.charges
    },
    {
      key: 'penalties',
      label: t('Pénalités'),
      open: legalCase.claimBreakdownAtOpening.penalties,
      now: legalCase.currentClaimBreakdown.penalties
    },
    {
      key: 'occupancy',
      label: t("Indemnités d'occupation"),
      open: legalCase.claimBreakdownAtOpening.occupancyIndemnities,
      now: legalCase.currentClaimBreakdown.occupancyIndemnities
    },
    {
      key: 'costs',
      label: t('Frais'),
      open: legalCase.claimBreakdownAtOpening.costs,
      now: legalCase.currentClaimBreakdown.costs
    },
    {
      key: 'total',
      label: t('Total'),
      open: legalCase.claimBreakdownAtOpening.total,
      now: legalCase.currentClaimBreakdown.total
    }
  ];
  const money = (v: string) => <MoneyValue value={v} currency={legalCase.currency} />;
  return (
    <Card title={t('Créance')} size="small">
      <Table
        size="small"
        pagination={false}
        rowKey="key"
        dataSource={rows}
        scroll={{ x: 'max-content' }}
        columns={[
          { title: t('Poste'), dataIndex: 'label' },
          { title: t("À l'ouverture"), dataIndex: 'open', align: 'end', render: money },
          { title: t('Courante'), dataIndex: 'now', align: 'end', render: money }
        ]}
      />
      <Descriptions size="small" column={{ xs: 1, md: 3 }} style={{ marginTop: 16 }}>
        <Descriptions.Item label={t('Frais engagés')}>{money(legalCase.costsTotals.engaged)}</Descriptions.Item>
        <Descriptions.Item label={t('Frais à récupérer')}>{money(legalCase.costsTotals.recoverable)}</Descriptions.Item>
        <Descriptions.Item label={t('Frais récupérés')}>{money(legalCase.costsTotals.recovered)}</Descriptions.Item>
      </Descriptions>
      <Text type="secondary">{t('Suivi seul : aucune écriture comptable')}</Text>
    </Card>
  );
};

// ---------- Accord du propriétaire ----------

type ConsentValues = { status: 'GRANTED' | 'REFUSED'; at: string; note?: string; documentId?: string };

const ConsentModal: React.FC<{
  tenantId: string;
  legalCase: LegalCaseDetail;
  open: boolean;
  onClose: () => void;
  onSaved: (next: LegalCaseDetail) => void;
}> = ({ tenantId, legalCase, open, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<ConsentValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [docs, setDocs] = useState<DocumentRef[]>([]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setError(null);
    listLeaseAttachments(tenantId, legalCase.lease.id, {
      origin: 'ALL',
      legalCaseId: legalCase.id,
      category: 'OWNER_CONSENT',
      limit: 100
    })
      .then(r => active && setDocs(r.data))
      .catch(() => active && setDocs([]));
    return () => {
      active = false;
    };
  }, [open, tenantId, legalCase.id, legalCase.lease.id]);

  const handleFinish = async (values: ConsentValues) => {
    setSaving(true);
    setError(null);
    try {
      const note = values.note?.trim();
      const next = await recordOwnerConsent(tenantId, legalCase.id, {
        status: values.status,
        at: values.at,
        ...(values.documentId ? { documentId: values.documentId } : {}),
        ...(note ? { note } : {})
      });
      message.success(t('Accord du propriétaire enregistré.'));
      onSaved(next);
    } catch (e) {
      setError(legalErrorMessage(e, t("Une erreur est survenue lors de l'enregistrement de l'accord.")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t("Enregistrer l'accord du propriétaire")}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<ConsentValues>
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={{ status: 'GRANTED', at: todayIso() }}
        onFinish={handleFinish}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form.Item name="status" label={t('Décision')} rules={[{ required: true }]}>
          <Radio.Group
            options={[
              { value: 'GRANTED', label: t('Accord accordé') },
              { value: 'REFUSED', label: t('Accord refusé') }
            ]}
          />
        </Form.Item>
        <Form.Item name="at" label={t('Date')} rules={[{ required: true, message: t('Indiquez la date.') }]}>
          <Input type="date" />
        </Form.Item>
        {docs.length > 0 && (
          <Form.Item name="documentId" label={t('Pièce justificative')}>
            <Select
              allowClear
              options={docs.map(d => ({ value: d.id, label: d.title ?? d.originalFilename ?? t('Pièce') }))}
            />
          </Form.Item>
        )}
        <Form.Item name="note" label={t('Note')} rules={[{ max: 2000, message: t('2000 caractères au maximum.') }]}>
          <TextArea rows={3} maxLength={2000} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

const ConsentCard: React.FC<{ legalCase: LegalCaseDetail; readOnly: boolean; onRecord: () => void }> = ({
  legalCase,
  readOnly,
  onRecord
}) => {
  const consent = legalCase.ownerConsent;
  const blocked = consent.status === 'PENDING' || consent.status === 'REFUSED';
  return (
    <Card title={t('Accord du propriétaire')} size="small">
      <Space direction="vertical" size="small" style={{ width: '100%' }}>
        <Text strong>{consentLabel(consent.status)}</Text>
        {consent.at && (
          <Text type="secondary">
            {fmtDay(consent.at)}
            {consent.via === 'OWNER_PORTAL' ? ` · ${t('via le portail propriétaire')}` : ''}
          </Text>
        )}
        {consent.note && <Text>{consent.note}</Text>}
        {blocked && (
          <Alert
            type={consent.status === 'REFUSED' ? 'error' : 'warning'}
            showIcon
            message={t("La phase judiciaire est bloquée tant que l'accord du propriétaire n'est pas accordé.")}
          />
        )}
        {blocked && !readOnly && (
          <div>
            <Button type="primary" onClick={onRecord}>
              {t("Enregistrer l'accord du propriétaire")}
            </Button>
          </div>
        )}
      </Space>
    </Card>
  );
};

// ---------- Intervenants et provision ----------

type PartiesValues = {
  bailiffPartnerId?: string | null;
  lawyerPartnerId?: string | null;
  court?: string;
  docketNumber?: string;
  provisionRequestedAmount?: string;
  provisionReceivedAmount?: string;
};

const MONEY_RULE = { pattern: /^\d+([.,]\d{1,2})?$/, message: t('Montant attendu (ex. 150000 ou 150000.50).') };

const PartiesModal: React.FC<{
  tenantId: string;
  legalCase: LegalCaseDetail;
  open: boolean;
  onClose: () => void;
  onSaved: (next: LegalCaseDetail) => void;
}> = ({ tenantId, legalCase, open, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<PartiesValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bailiffs, setBailiffs] = useState<LegalPartner[]>([]);
  const [lawyers, setLawyers] = useState<LegalPartner[]>([]);

  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setError(null);
    listLegalPartners(tenantId, { kind: 'BAILIFF', active: true, limit: 100 })
      .then(r => active && setBailiffs(r.data))
      .catch(() => active && setBailiffs([]));
    listLegalPartners(tenantId, { kind: 'LAWYER', active: true, limit: 100 })
      .then(r => active && setLawyers(r.data))
      .catch(() => active && setLawyers([]));
    return () => {
      active = false;
    };
  }, [open, tenantId]);

  const money = (v?: string) => (v && v.trim() ? v.trim().replace(',', '.') : null);

  const handleFinish = async (values: PartiesValues) => {
    setSaving(true);
    setError(null);
    try {
      const next = await updateLegalCase(tenantId, legalCase.id, {
        bailiffPartnerId: values.bailiffPartnerId ?? null,
        lawyerPartnerId: values.lawyerPartnerId ?? null,
        court: values.court?.trim() || null,
        docketNumber: values.docketNumber?.trim() || null,
        provisionRequestedAmount: money(values.provisionRequestedAmount),
        provisionReceivedAmount: money(values.provisionReceivedAmount)
      });
      message.success(t('Dossier mis à jour.'));
      onSaved(next);
    } catch (e) {
      setError(legalErrorMessage(e, t('Une erreur est survenue lors de la modification du dossier.')));
    } finally {
      setSaving(false);
    }
  };

  const opts = (list: LegalPartner[], current: { id: string; name: string } | null) => {
    const base = list.map(p => ({ value: p.id, label: p.name }));
    return current && !base.some(o => o.value === current.id)
      ? [{ value: current.id, label: current.name }, ...base]
      : base;
  };

  return (
    <Modal
      open={open}
      title={t('Intervenants et provision')}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<PartiesValues>
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={{
          bailiffPartnerId: legalCase.bailiff?.id ?? null,
          lawyerPartnerId: legalCase.lawyer?.id ?? null,
          court: legalCase.court ?? '',
          docketNumber: legalCase.docketNumber ?? '',
          provisionRequestedAmount: legalCase.provision.requestedAmount ?? '',
          provisionReceivedAmount: legalCase.provision.receivedAmount ?? ''
        }}
        onFinish={handleFinish}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form.Item name="bailiffPartnerId" label={partnerKindLabel('BAILIFF')}>
          <Select allowClear options={opts(bailiffs, legalCase.bailiff)} />
        </Form.Item>
        <Form.Item name="lawyerPartnerId" label={partnerKindLabel('LAWYER')}>
          <Select allowClear options={opts(lawyers, legalCase.lawyer)} />
        </Form.Item>
        <Form.Item name="court" label={t('Tribunal')} rules={[{ max: 200, message: t('200 caractères au maximum.') }]}>
          <Input maxLength={200} />
        </Form.Item>
        <Form.Item
          name="docketNumber"
          label={t('Numéro de rôle')}
          rules={[{ max: 80, message: t('80 caractères au maximum.') }]}
        >
          <Input maxLength={80} />
        </Form.Item>
        <Form.Item name="provisionRequestedAmount" label={t('Provision demandée')} rules={[MONEY_RULE]}>
          <Input inputMode="decimal" />
        </Form.Item>
        <Form.Item name="provisionReceivedAmount" label={t('Provision reçue')} rules={[MONEY_RULE]}>
          <Input inputMode="decimal" />
        </Form.Item>
      </Form>
    </Modal>
  );
};

const PartiesCard: React.FC<{ legalCase: LegalCaseDetail; readOnly: boolean; onEdit: () => void }> = ({
  legalCase,
  readOnly,
  onEdit
}) => (
  <Card
    title={t('Intervenants et provision')}
    size="small"
    extra={
      !readOnly && (
        <Button size="small" onClick={onEdit}>
          {t('Modifier')}
        </Button>
      )
    }
  >
    <Descriptions size="small" column={{ xs: 1, md: 2 }}>
      <Descriptions.Item label={partnerKindLabel('BAILIFF')}>{legalCase.bailiff?.name ?? '—'}</Descriptions.Item>
      <Descriptions.Item label={partnerKindLabel('LAWYER')}>{legalCase.lawyer?.name ?? '—'}</Descriptions.Item>
      <Descriptions.Item label={t('Tribunal')}>{legalCase.court ?? '—'}</Descriptions.Item>
      <Descriptions.Item label={t('Numéro de rôle')}>{legalCase.docketNumber ?? '—'}</Descriptions.Item>
      <Descriptions.Item label={t('Provision demandée')}>
        <MoneyValue value={legalCase.provision.requestedAmount} currency={legalCase.currency} />
      </Descriptions.Item>
      <Descriptions.Item label={t('Provision reçue')}>
        <MoneyValue value={legalCase.provision.receivedAmount} currency={legalCase.currency} />
      </Descriptions.Item>
    </Descriptions>
  </Card>
);

// ---------- Journal ----------

const JOURNAL_LIMIT = 20;

const JournalSection: React.FC<{ tenantId: string; caseId: string }> = ({ tenantId, caseId }) => {
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<LegalJournalEntry[]>([]);
  const [page, setPage] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadPage = useCallback(
    async (next: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await getLegalCaseJournal(tenantId, caseId, { page: next, limit: JOURNAL_LIMIT });
        setEntries(prev => (next === 1 ? res.data : [...prev, ...res.data]));
        setPage(next);
        setTotalPages(res.pagination.totalPages);
      } catch (e) {
        setError(legalErrorMessage(e, t('Impossible de charger le journal.')));
      } finally {
        setLoading(false);
      }
    },
    [tenantId, caseId]
  );

  useEffect(() => {
    if (open && page === 0 && !loading) void loadPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement à la première ouverture
  }, [open]);

  return (
    <Collapse
      onChange={keys => setOpen(Array.isArray(keys) ? keys.length > 0 : Boolean(keys))}
      items={[
        {
          key: 'journal',
          label: t('Journal du dossier'),
          children: (
            <Space direction="vertical" style={{ width: '100%' }}>
              {error && <Alert type="error" showIcon message={error} />}
              {!error && !loading && entries.length === 0 && <Text type="secondary">{t('Aucun événement.')}</Text>}
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {entries.map(e => (
                  <li key={e.id}>
                    <Text>{e.label}</Text>{' '}
                    <Text type="secondary">
                      {fmtDay(e.occurredAt, 'dateTime')}
                      {e.user?.fullName ? ` · ${e.user.fullName}` : ''}
                    </Text>
                  </li>
                ))}
              </ul>
              {page < totalPages && (
                <Button loading={loading} onClick={() => void loadPage(page + 1)}>
                  {t('Charger la suite')}
                </Button>
              )}
            </Space>
          )
        }
      ]}
    />
  );
};

// ---------- Clôture ----------

type CloseValues = { outcome: LegalOutcome; exitAction: ExitAction; closingNote?: string };

const CloseModal: React.FC<{
  tenantId: string;
  legalCase: LegalCaseDetail;
  open: boolean;
  onClose: () => void;
  onClosed: (next: LegalCaseDetail, exitId: string | null) => void;
}> = ({ tenantId, legalCase, open, onClose, onClosed }) => {
  const [form] = Form.useForm<CloseValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFinish = async (values: CloseValues) => {
    setSaving(true);
    setError(null);
    try {
      const note = values.closingNote?.trim();
      const res = await closeLegalCase(tenantId, legalCase.id, {
        outcome: values.outcome,
        exitAction: values.exitAction,
        ...(note ? { closingNote: note } : {})
      });
      onClosed(res.legalCase, res.exitId);
    } catch (e) {
      setError(legalErrorMessage(e, t('Une erreur est survenue lors de la clôture du dossier.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Clore le dossier')}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={t('Clore le dossier')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<CloseValues>
        form={form}
        layout="vertical"
        preserve={false}
        initialValues={{ exitAction: 'OPEN_EXIT' }}
        onFinish={handleFinish}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form.Item
          name="outcome"
          label={t('Issue du dossier')}
          rules={[{ required: true, message: t("Choisissez l'issue du dossier.") }]}
        >
          <Radio.Group style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {OUTCOMES.map(o => (
              <Radio key={o} value={o}>
                {outcomeLabel(o)}
              </Radio>
            ))}
          </Radio.Group>
        </Form.Item>
        <Form.Item
          name="exitAction"
          label={t('Dossier de sortie')}
          dependencies={['outcome']}
          rules={[
            ({ getFieldValue }) => ({
              validator: (_rule, value: ExitAction) =>
                value === 'NONE' && OUTCOMES_NEEDING_EXIT.has(getFieldValue('outcome') as LegalOutcome)
                  ? Promise.reject(new Error(t('Cette issue exige un dossier de sortie : ouvrez-le ou terminez-le.')))
                  : Promise.resolve()
            })
          ]}
        >
          <Radio.Group style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Radio value="OPEN_EXIT">{t('Ouvrir le dossier de sortie')}</Radio>
            <Radio value="COMPLETE_EXIT">{t('Terminer le dossier de sortie')}</Radio>
            <Radio value="NONE">{t('Aucune')}</Radio>
          </Radio.Group>
        </Form.Item>
        <Form.Item
          name="closingNote"
          label={t('Note de clôture')}
          rules={[{ max: 2000, message: t('2000 caractères au maximum.') }]}
        >
          <TextArea rows={3} maxLength={2000} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ---------- Page ----------

const LegalCaseDetailPage: React.FC = () => {
  const { tenantId, caseId } = useParams<{ tenantId: string; caseId: string }>();
  const navigate = useNavigate();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const [legalCase, setLegalCase] = useState<LegalCaseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [partiesOpen, setPartiesOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [closedExitId, setClosedExitId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!tenantId || !caseId) return;
    setLoading(true);
    setError(null);
    try {
      setLegalCase(await getLegalCase(tenantId, caseId));
    } catch (e) {
      setError(legalErrorMessage(e, t('Impossible de charger le dossier.')));
    } finally {
      setLoading(false);
    }
  }, [tenantId, caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!tenantId || !caseId) {
    return <StateBlock variant="error" title={t('Dossier introuvable')} />;
  }
  if (loading && !legalCase) {
    return <SkeletonDetail aria-label={t('Chargement du dossier')} />;
  }
  if (error || !legalCase) {
    return (
      <StateBlock
        variant="error"
        title={t('Dossier non chargé')}
        description={error ?? t('Dossier introuvable')}
        actions={[
          { label: t('Réessayer'), onClick: () => void load(), primary: true },
          { label: t('Retour aux dossiers'), onClick: () => navigate(`/tenant/${tenantId}/rental/legal-cases`) }
        ]}
      />
    );
  }

  const closed = legalCase.status === 'CLOSED';
  const canManage = ready && (permissions === null || permissions.has('RENTAL_LITIGATION_MANAGE'));
  const readOnly = !canManage || closed;
  const exitId = closedExitId ?? legalCase.exitId;
  const leaseLink = `/tenant/${tenantId}/rental/leases/${legalCase.lease.id}`;

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={legalCase.reference}
        subtitle={t('Déguerpissement')}
        breadcrumbs={[
          { label: t('Contentieux et expulsions'), to: `/tenant/${tenantId}/rental/legal-cases` },
          { label: legalCase.reference }
        ]}
        primaryAction={readOnly ? undefined : { label: t('Clore le dossier'), onClick: () => setCloseOpen(true) }}
      />

      <Alert type="warning" showIcon message={NO_SELF_HELP_NOTICE()} />

      <Card size="small">
        <Descriptions size="small" column={{ xs: 1, md: 2, xl: 3 }}>
          <Descriptions.Item label={t('Bail')}>
            <Link to={leaseLink}>{legalCase.lease.leaseNumber}</Link>
          </Descriptions.Item>
          <Descriptions.Item label={t('Bien')}>{legalCase.lease.property.title}</Descriptions.Item>
          <Descriptions.Item label={t('Locataire')}>{legalCase.lease.renter.name}</Descriptions.Item>
          <Descriptions.Item label={t('Motif')}>{reasonLabel(legalCase.reason)}</Descriptions.Item>
          <Descriptions.Item label={t('Piste')}>{trackLabel(legalCase.track)}</Descriptions.Item>
          <Descriptions.Item label={t('Statut')}>
            <StatusTag
              status={legalCase.status}
              tone={closed ? 'neutral' : 'info'}
              label={closed ? t('Clos') : t('Ouvert')}
            />
          </Descriptions.Item>
          <Descriptions.Item label={t('Phase')}>{phaseLabel(legalCase.phase)}</Descriptions.Item>
          <Descriptions.Item label={t('Étape en cours')}>{legalCase.currentStepLabel ?? '—'}</Descriptions.Item>
          <Descriptions.Item label={t('Prochaine échéance')}>{fmtDay(legalCase.nextDeadline)}</Descriptions.Item>
          <Descriptions.Item label={t('Accord du propriétaire')}>
            {consentLabel(legalCase.ownerConsent.status)}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      {closed && (
        <Alert
          type="info"
          showIcon
          message={legalCase.outcome ? `${t('Dossier clos')} : ${outcomeLabel(legalCase.outcome)}` : t('Dossier clos')}
          description={
            <Space direction="vertical" size={4}>
              {legalCase.closingNote && <Text>{legalCase.closingNote}</Text>}
              {legalCase.closedAt && <Text type="secondary">{fmtDay(legalCase.closedAt)}</Text>}
            </Space>
          }
        />
      )}
      {exitId && <Link to={`${leaseLink}?${LEASE_TAB_PARAM}=exit`}>{t('Voir le dossier de sortie')}</Link>}

      <ClaimCard legalCase={legalCase} />
      <ConsentCard legalCase={legalCase} readOnly={readOnly} onRecord={() => setConsentOpen(true)} />
      <PartiesCard legalCase={legalCase} readOnly={readOnly} onEdit={() => setPartiesOpen(true)} />

      <Card title={t('Étapes de la procédure')} size="small">
        <LegalStepPanel tenantId={tenantId} legalCase={legalCase} readOnly={readOnly} onChanged={setLegalCase} />
      </Card>

      <Card title={t('Audiences')} size="small">
        <LegalHearingsPanel tenantId={tenantId} legalCase={legalCase} readOnly={readOnly} onChanged={setLegalCase} />
      </Card>
      <Card title={t('Frais de procédure')} size="small">
        <LegalCostsPanel tenantId={tenantId} legalCase={legalCase} readOnly={readOnly} onChanged={setLegalCase} />
      </Card>
      <Card title={t('Échéancier amiable')} size="small">
        <PaymentPlanPanel
          tenantId={tenantId}
          leaseId={legalCase.lease.id}
          legalCaseId={legalCase.id}
          plans={legalCase.paymentPlans}
          readOnly={readOnly}
          onChanged={() => void load()}
        />
      </Card>
      <Card title={t('Pièces du dossier')} size="small">
        <LeaseAttachmentsPanel
          tenantId={tenantId}
          leaseId={legalCase.lease.id}
          readOnly={readOnly}
          context={{ legalCaseId: legalCase.id }}
        />
      </Card>

      <JournalSection tenantId={tenantId} caseId={legalCase.id} />

      <ConsentModal
        tenantId={tenantId}
        legalCase={legalCase}
        open={consentOpen}
        onClose={() => setConsentOpen(false)}
        onSaved={next => {
          setConsentOpen(false);
          setLegalCase(next);
        }}
      />
      <PartiesModal
        tenantId={tenantId}
        legalCase={legalCase}
        open={partiesOpen}
        onClose={() => setPartiesOpen(false)}
        onSaved={next => {
          setPartiesOpen(false);
          setLegalCase(next);
        }}
      />
      <CloseModal
        tenantId={tenantId}
        legalCase={legalCase}
        open={closeOpen}
        onClose={() => setCloseOpen(false)}
        onClosed={(next, newExitId) => {
          setCloseOpen(false);
          setClosedExitId(newExitId);
          setLegalCase(next);
        }}
      />
    </Space>
  );
};

export default LegalCaseDetailPage;
