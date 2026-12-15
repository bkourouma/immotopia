import React, { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Card, Form, Input, InputNumber, Modal, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { ConfirmAction, StateBlock, formatMoney } from '../../primitives';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import {
  createPaymentPlan,
  listPaymentPlans,
  updatePaymentPlan,
  type PaymentPlan,
  type PaymentPlanLine
} from '../../../services/legal-cases-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { GenerateLeaseDocumentButton } from './GenerateLeaseDocumentButton';
import { planLineStatusLabel, planStatusLabel } from './legal-case-labels';

/**
 * Échéancier amiable (protocole d'accord), spec 053 lot 3. Les montants sont des
 * chaînes décimales : les totaux se calculent en centimes entiers, jamais en
 * nombres à virgule.
 */

export interface PaymentPlanPanelProps {
  tenantId: string;
  leaseId: string;
  legalCaseId?: string | null;
  plans?: PaymentPlan[];
  readOnly: boolean;
  onChanged?: () => void;
}

const MAX_LINES = 60;
const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** « 1500.5 » ou « 1500,50 » → 150050 ; null si invalide ou nul. */
export function parseCents(value: string | undefined | null): number | null {
  const normalized = (value ?? '').trim().replace(',', '.');
  if (!AMOUNT_PATTERN.test(normalized)) return null;
  const [whole, frac = ''] = normalized.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

export function centsToDecimal(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

type LineValues = { dueDate?: string; amount?: string };
type CreateValues = { startDate: string; graceDays: number; notes?: string; lines: LineValues[] };

function linesTotalCents(lines: LineValues[] | undefined): number {
  return (lines ?? []).reduce((sum, line) => sum + (parseCents(line?.amount) ?? 0), 0);
}

const CreatePlanModal: React.FC<{
  open: boolean;
  tenantId: string;
  leaseId: string;
  legalCaseId: string | null;
  onClose: () => void;
  onCreated: () => void;
}> = ({ open, tenantId, leaseId, legalCaseId, onClose, onCreated }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<CreateValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const watched = Form.useWatch('lines', form);
  const total = linesTotalCents(watched);

  useEffect(() => {
    if (open) setError(null);
  }, [open]);

  const handleFinish = async (values: CreateValues) => {
    const lines = values.lines ?? [];
    for (let i = 1; i < lines.length; i += 1) {
      if (!(String(lines[i].dueDate) > String(lines[i - 1].dueDate))) {
        setError(t('Les dates des échéances doivent être strictement croissantes.'));
        return;
      }
    }
    setSaving(true);
    setError(null);
    try {
      await createPaymentPlan(tenantId, leaseId, {
        legalCaseId,
        startDate: values.startDate,
        graceDays: values.graceDays,
        notes: (values.notes ?? '').trim() || null,
        lines: lines.map(line => ({
          dueDate: String(line.dueDate),
          amount: centsToDecimal(parseCents(line.amount) ?? 0)
        }))
      });
      message.success(t('Échéancier créé.'));
      onCreated();
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de la création de l'échéancier."),
          t("Vous n'avez pas le droit de gérer le contentieux.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Nouvel échéancier amiable')}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={t("Créer l'échéancier")}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
      width={640}
    >
      <Form<CreateValues>
        form={form}
        layout="vertical"
        preserve={false}
        onFinish={handleFinish}
        initialValues={{ graceDays: 5, lines: [{}] }}
      >
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        <Form.Item
          name="startDate"
          label={t('Date de début')}
          rules={[{ required: true, pattern: DAY_PATTERN, message: t('Saisissez la date de début.') }]}
        >
          <Input type="date" />
        </Form.Item>
        <Form.Item
          name="graceDays"
          label={t('Délai de tolérance (jours)')}
          rules={[
            {
              required: true,
              type: 'number',
              min: 0,
              max: 60,
              message: t('Saisissez un nombre de jours entre 0 et 60.')
            }
          ]}
        >
          <InputNumber min={0} max={60} precision={0} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="notes" label={t('Notes')}>
          <Input.TextArea rows={2} maxLength={2000} />
        </Form.Item>
        <Typography.Text strong>{t('Échéances')}</Typography.Text>
        <Form.List name="lines">
          {(fields, { add, remove }) => (
            <div style={{ marginTop: 8 }}>
              {fields.map((field, index) => (
                <Space key={field.key} align="start" wrap style={{ display: 'flex', marginBottom: 8 }}>
                  <Form.Item
                    name={[field.name, 'dueDate']}
                    rules={[{ required: true, pattern: DAY_PATTERN, message: t('Date requise.') }]}
                    style={{ marginBottom: 0 }}
                  >
                    <Input type="date" aria-label={t("Date de l'échéance {{n}}", { n: index + 1 })} />
                  </Form.Item>
                  <Form.Item
                    name={[field.name, 'amount']}
                    rules={[
                      {
                        validator: (_, value: string | undefined) =>
                          parseCents(value) !== null
                            ? Promise.resolve()
                            : Promise.reject(new Error(t('Montant invalide.')))
                      }
                    ]}
                    style={{ marginBottom: 0 }}
                  >
                    <Input
                      inputMode="decimal"
                      placeholder={t('Montant')}
                      aria-label={t("Montant de l'échéance {{n}}", { n: index + 1 })}
                    />
                  </Form.Item>
                  <Button
                    icon={<DeleteOutlined />}
                    aria-label={t("Retirer l'échéance {{n}}", { n: index + 1 })}
                    disabled={fields.length <= 1}
                    onClick={() => remove(field.name)}
                  />
                </Space>
              ))}
              <Button icon={<PlusOutlined />} disabled={fields.length >= MAX_LINES} onClick={() => add({})}>
                {t('Ajouter une échéance')}
              </Button>
            </div>
          )}
        </Form.List>
        <Typography.Paragraph style={{ marginTop: 16, marginBottom: 0 }}>
          {t('Total')} :{' '}
          <strong data-testid="plan-total">{formatMoney(centsToDecimal(total), { fractionDigits: 2 })}</strong>
        </Typography.Paragraph>
      </Form>
    </Modal>
  );
};

const SignModal: React.FC<{
  plan: PaymentPlan | null;
  tenantId: string;
  onClose: () => void;
  onSaved: () => void;
}> = ({ plan, tenantId, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!plan) return;
    if (!DAY_PATTERN.test(date)) {
      setError(t('Date invalide.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updatePaymentPlan(tenantId, plan.id, { signedAt: date });
      message.success(t('Signature enregistrée.'));
      onSaved();
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de l'enregistrement de la signature."),
          t("Vous n'avez pas le droit de gérer le contentieux.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={plan !== null}
      title={t('Enregistrer la signature')}
      onCancel={() => !saving && onClose()}
      onOk={() => void submit()}
      okText={t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
    >
      {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
      <Typography.Text>{t('Date de signature du protocole')}</Typography.Text>
      <Input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label={t('Date de signature')} />
    </Modal>
  );
};

export const PaymentPlanPanel: React.FC<PaymentPlanPanelProps> = ({
  tenantId,
  leaseId,
  legalCaseId,
  plans,
  readOnly,
  onChanged
}) => {
  const { message } = App.useApp();
  const { permissions } = useMyMenuAccess(tenantId);
  const canManage = permissions === null || permissions.has('RENTAL_LITIGATION_MANAGE');
  const writable = !readOnly && canManage;

  const controlled = plans !== undefined;
  const [loaded, setLoaded] = useState<PaymentPlan[]>([]);
  const [loading, setLoading] = useState(!controlled);
  const [loadFailed, setLoadFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [signing, setSigning] = useState<PaymentPlan | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadFailed(false);
    try {
      setLoaded(await listPaymentPlans(tenantId, leaseId));
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, [tenantId, leaseId]);

  useEffect(() => {
    if (!controlled) void load();
  }, [controlled, load]);

  const changed = () => {
    if (!controlled) void load();
    onChanged?.();
  };

  const cancelPlan = async (plan: PaymentPlan) => {
    try {
      await updatePaymentPlan(tenantId, plan.id, { status: 'CANCELED' });
      message.success(t('Échéancier annulé.'));
      changed();
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de l'annulation de l'échéancier."),
          t("Vous n'avez pas le droit de gérer le contentieux.")
        )
      );
    }
  };

  const list = controlled ? plans : loaded;

  const lineColumns = (currency: string): ColumnsType<PaymentPlanLine> => [
    { title: t('Échéance'), dataIndex: 'dueDate', key: 'dueDate', render: (v: string) => formatDay(v) },
    {
      title: t('Montant'),
      dataIndex: 'amount',
      key: 'amount',
      align: 'end',
      render: (v: string) => formatMoney(v, { currency, fractionDigits: 2 })
    },
    {
      title: t('Payé'),
      dataIndex: 'paidAmount',
      key: 'paidAmount',
      align: 'end',
      render: (v: string) => formatMoney(v, { currency, fractionDigits: 2 })
    },
    {
      title: t('Statut'),
      dataIndex: 'status',
      key: 'status',
      render: (v: PaymentPlanLine['status']) => planLineStatusLabel(v)
    }
  ];

  const renderPlan = (plan: PaymentPlan) => {
    const money = (v: string) => formatMoney(v, { currency: plan.currency, fractionDigits: 2 });
    return (
      <Card
        key={plan.id}
        size="small"
        style={{ marginBottom: 12 }}
        title={`${t('Échéancier')} — ${planStatusLabel(plan.status)}`}
        extra={
          writable && plan.status === 'ACTIVE' ? (
            <Space wrap>
              {!plan.signedAt && (
                <Button size="small" onClick={() => setSigning(plan)}>
                  {t('Enregistrer la signature')}
                </Button>
              )}
              <ConfirmAction
                danger
                title={t('Annuler cet échéancier ?')}
                description={t('Les échéances restant à venir ne seront plus suivies.')}
                okText={t('Oui, annuler')}
                cancelText={t('Retour')}
                onConfirm={() => cancelPlan(plan)}
              >
                <Button size="small" danger>
                  {t('Annuler le plan')}
                </Button>
              </ConfirmAction>
            </Space>
          ) : undefined
        }
      >
        {plan.status === 'BROKEN' && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            message={t('Rupture signalée')}
            description={
              plan.brokenAt
                ? t("L'échéancier n'a pas été respecté (signalé le {{date}}).", { date: formatDay(plan.brokenAt) })
                : t("L'échéancier n'a pas été respecté.")
            }
          />
        )}
        <Space wrap size="large" style={{ marginBottom: 12 }}>
          <span>
            {t('Total')} : <strong>{money(plan.totalAmount)}</strong>
          </span>
          <span>
            {t('Payé')} : <strong>{money(plan.paidTotal)}</strong>
          </span>
          <span>
            {t('Reste')} : <strong>{money(plan.remaining)}</strong>
          </span>
          <span>
            {t('Début')} : {formatDay(plan.startDate)}
          </span>
          <span>
            {t('Délai de tolérance')} : {plan.graceDays} {t('jours')}
          </span>
          {plan.signedAt && (
            <span>
              {t('Signé le')} {formatDay(plan.signedAt)}
            </span>
          )}
        </Space>
        {plan.notes && <Typography.Paragraph type="secondary">{plan.notes}</Typography.Paragraph>}
        {canManage && plan.status !== 'CANCELED' && plan.lines.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <GenerateLeaseDocumentButton
              tenantId={tenantId}
              leaseId={leaseId}
              docType="PAYMENT_PLAN_AGREEMENT"
              source={{ paymentPlanId: plan.id }}
              label={t('Générer le protocole d’accord')}
              disabled={readOnly}
              onGenerated={changed}
            />
          </div>
        )}
        <Table<PaymentPlanLine>
          rowKey="sequence"
          size="small"
          columns={lineColumns(plan.currency)}
          dataSource={plan.lines}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      </Card>
    );
  };

  return (
    <div>
      <Space style={{ marginBottom: 12, width: '100%', justifyContent: 'space-between' }} wrap>
        <Typography.Title level={5} style={{ margin: 0 }}>
          {t('Échéancier amiable')}
        </Typography.Title>
        {writable && (
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreating(true)}>
            {t('Créer un échéancier')}
          </Button>
        )}
      </Space>
      {loading ? (
        <StateBlock variant="loading" />
      ) : loadFailed ? (
        <StateBlock variant="error" onRetry={() => void load()} />
      ) : list.length === 0 ? (
        <StateBlock
          variant="empty"
          title={t('Aucun échéancier')}
          description={t("Aucun protocole d'accord n'a été enregistré pour ce bail.")}
        />
      ) : (
        list.map(renderPlan)
      )}
      <CreatePlanModal
        open={creating}
        tenantId={tenantId}
        leaseId={leaseId}
        legalCaseId={legalCaseId ?? null}
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          changed();
        }}
      />
      <SignModal
        plan={signing}
        tenantId={tenantId}
        onClose={() => setSigning(null)}
        onSaved={() => {
          setSigning(null);
          changed();
        }}
      />
    </div>
  );
};

export default PaymentPlanPanel;
