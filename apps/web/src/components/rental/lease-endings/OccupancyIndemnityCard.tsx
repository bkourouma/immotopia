import React, { useCallback, useEffect, useState } from 'react';
import { Alert, App, Button, Card, Descriptions, Form, Input, Modal, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import { Link } from 'react-router-dom';
import { ConfirmAction, StateBlock, formatMoney } from '../../primitives';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import {
  enableOccupancyIndemnity,
  stopOccupancyIndemnity,
  type OccupancyIndemnityResult
} from '../../../services/legal-cases-service';
import { getLease } from '../../../services/rental-service';
import type { RentalLease } from '../../../services/rental-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { LEASE_TAB_PARAM } from '../../../pages/rental/lease-detail-tabs';

/**
 * Indemnité d'occupation (spec 053, H9 et H17) : s'active à la main sur un bail
 * TERMINÉ dont les clés ne sont pas rendues ; traitée comme un loyer ; s'arrête
 * à la remise des clés ou sur action du gestionnaire.
 */

export interface OccupancyIndemnityCardProps {
  tenantId: string;
  leaseId: string;
  readOnly: boolean;
}

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

type FormValues = { amount?: string; from?: string };

type IndemnityState = { result: OccupancyIndemnityResult; kind: 'enabled' | 'stopped' };

/** État déduit des colonnes du bail ; null si l'indemnité n'a jamais été activée (ou colonnes absentes). */
function indemnityFromLease(lease: RentalLease): IndemnityState | null {
  const enabledAt = lease.occupancy_indemnity_enabled_at;
  if (!enabledAt) return null;
  const stoppedAt = lease.occupancy_indemnity_stopped_at ?? null;
  const amount = lease.occupancy_indemnity_amount;
  return {
    kind: stoppedAt ? 'stopped' : 'enabled',
    result: {
      enabledAt,
      amount: amount === null || amount === undefined || amount === '' ? null : String(amount),
      stoppedAt,
      generatedInstallmentIds: []
    }
  };
}

export const OccupancyIndemnityCard: React.FC<OccupancyIndemnityCardProps> = ({ tenantId, leaseId, readOnly }) => {
  const { message } = App.useApp();
  const { permissions } = useMyMenuAccess(tenantId);
  const canWrite =
    permissions === null || (permissions.has('RENTAL_LEASES_EDIT') && permissions.has('RENTAL_INSTALLMENTS_GENERATE'));

  const [lease, setLease] = useState<RentalLease | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  /** Dernier résultat d'action : l'emporte sur le bail relu jusqu'au prochain rechargement. */
  const [state, setState] = useState<{ result: OccupancyIndemnityResult; kind: 'enabled' | 'stopped' } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form] = Form.useForm<FormValues>();

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setLoadFailed(false);
      try {
        const response = await getLease(tenantId, leaseId);
        setLease(response.data);
        // L'état du bail relu fait foi : le résultat d'action n'a servi que jusque-là.
        if (!silent) setState(null);
      } catch {
        // Relecture silencieuse ratée : on garde l'écran et le résultat d'action.
        if (!silent) setLoadFailed(true);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [tenantId, leaseId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <StateBlock variant="loading" />;
  if (loadFailed || !lease) return <StateBlock variant="error" onRetry={() => void load()} />;

  const ended = lease.status === 'ENDED';
  const keysReturned = Boolean(lease.keys_returned_at);
  const available = ended && !keysReturned;

  if (!available) {
    const reason = !ended
      ? t("L'indemnité d'occupation ne s'applique qu'à un bail terminé dont le locataire est resté dans les lieux.")
      : t("Les clés ont été rendues : l'indemnité d'occupation ne peut plus être activée.");
    return (
      <Card title={t("Indemnité d'occupation")} style={{ marginTop: 16 }}>
        <Typography.Text type="secondary">{reason}</Typography.Text>
      </Card>
    );
  }

  const writable = !readOnly && canWrite;
  const leaseState = indemnityFromLease(lease);
  const current = state ?? leaseState;
  const result = current?.result ?? null;

  const openModal = () => {
    setError(null);
    form.setFieldsValue({ amount: '', from: '' });
    setModalOpen(true);
  };

  const handleEnable = async (values: FormValues) => {
    const amount = (values.amount ?? '').trim().replace(',', '.');
    const from = (values.from ?? '').trim();
    setSaving(true);
    setError(null);
    try {
      // Montant envoyé seulement s'il est saisi : sinon l'API applique le dernier loyer hors charges.
      const res = await enableOccupancyIndemnity(tenantId, leaseId, {
        ...(amount ? { amount } : {}),
        ...(from ? { from } : {})
      });
      setState({ result: res, kind: 'enabled' });
      void load(true);
      setModalOpen(false);
      message.success(t("Indemnité d'occupation activée."));
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de l'activation de l'indemnité d'occupation."),
          t("Vous n'avez pas le droit d'activer l'indemnité d'occupation.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStop = async () => {
    try {
      const res = await stopOccupancyIndemnity(tenantId, leaseId);
      setState({ result: res, kind: 'stopped' });
      void load(true);
      message.success(t("Indemnité d'occupation arrêtée."));
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de l'arrêt de l'indemnité d'occupation."),
          t("Vous n'avez pas le droit d'arrêter l'indemnité d'occupation.")
        )
      );
    }
  };

  const running = current?.kind === 'enabled';
  const stopped = current?.kind === 'stopped';

  return (
    <Card title={t("Indemnité d'occupation")} style={{ marginTop: 16 }}>
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t(
            "Le locataire est resté après la fin du bail. L'indemnité équivaut au dernier loyer, est traitée comme un loyer pour les honoraires et le reversement, et s'arrête à la remise des clés."
          )}
        </Typography.Paragraph>
        {result && (
          <Descriptions size="small" column={1} bordered>
            <Descriptions.Item label={t('Activée le')}>{formatDay(result.enabledAt)}</Descriptions.Item>
            <Descriptions.Item label={t('Montant')}>
              {result.amount ? formatMoney(result.amount, { currency: lease.currency, fractionDigits: 2 }) : '—'}
            </Descriptions.Item>
            <Descriptions.Item label={t('Arrêtée le')}>{formatDay(result.stoppedAt)}</Descriptions.Item>
            {state && (
              <Descriptions.Item label={t('Échéances générées')}>
                {result.generatedInstallmentIds.length}
              </Descriptions.Item>
            )}
          </Descriptions>
        )}
        {state?.kind === 'enabled' && (result?.unbilledPeriods?.length ?? 0) > 0 && (
          <Alert
            type="warning"
            showIcon
            message={t("Des périodes n'ont pas été facturées automatiquement et sont à facturer à la main.")}
            description={
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {result?.unbilledPeriods?.map(p => (
                  <li key={`${p.periodFrom}-${p.periodTo}`}>
                    {t('du {{from}} au {{to}} : {{amount}}', {
                      from: formatDay(p.periodFrom),
                      to: formatDay(p.periodTo),
                      amount: formatMoney(p.amount, { currency: lease.currency, fractionDigits: 2 })
                    })}
                  </li>
                ))}
              </ul>
            }
          />
        )}
        {stopped && (
          <Alert
            type="info"
            showIcon
            message={t("L'indemnité est arrêtée ; les échéances déjà émises restent dues.")}
          />
        )}
        {result && (
          <Link to={`/tenant/${tenantId}/rental/leases/${leaseId}?${LEASE_TAB_PARAM}=installments`}>
            {t('Voir les échéances du bail')}
          </Link>
        )}
        <Space wrap>
          {!running && (
            <Button type="primary" disabled={!writable} onClick={openModal}>
              {t("Activer l'indemnité d'occupation")}
            </Button>
          )}
          {!stopped && (
            <ConfirmAction
              danger
              title={t("Arrêter l'indemnité d'occupation ?")}
              description={t('Les échéances déjà émises restent. Aucune nouvelle échéance ne sera générée.')}
              okText={t('Oui, arrêter')}
              disabled={!writable}
              onConfirm={handleStop}
            >
              <Button disabled={!writable}>{t("Arrêter l'indemnité d'occupation")}</Button>
            </ConfirmAction>
          )}
        </Space>
      </Space>

      <Modal
        open={modalOpen}
        title={t("Activer l'indemnité d'occupation")}
        onCancel={() => !saving && setModalOpen(false)}
        onOk={() => form.submit()}
        okText={t('Activer')}
        cancelText={t('Annuler')}
        confirmLoading={saving}
        destroyOnHidden
        maskClosable={false}
        forceRender
      >
        <Form<FormValues> form={form} layout="vertical" onFinish={handleEnable}>
          {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
          <Typography.Paragraph type="secondary">
            {t(
              "Équivaut au dernier loyer, traitée comme un loyer pour les honoraires et le reversement, s'arrête à la remise des clés."
            )}
          </Typography.Paragraph>
          <Form.Item
            name="amount"
            label={t('Montant mensuel')}
            extra={t('Loyer hors charges à la fin du bail')}
            rules={[
              {
                validator: (_, value: string | undefined) => {
                  const normalized = (value ?? '').trim().replace(',', '.');
                  if (!normalized) return Promise.resolve();
                  return AMOUNT_PATTERN.test(normalized) && Number(normalized) > 0
                    ? Promise.resolve()
                    : Promise.reject(new Error(t('Saisissez un montant supérieur à zéro (deux décimales au plus).')));
                }
              }
            ]}
          >
            <Input inputMode="decimal" suffix={lease.currency} placeholder={t('Loyer hors charges à la fin du bail')} />
          </Form.Item>
          <Form.Item
            name="from"
            label={t('Date de départ (facultative)')}
            rules={[
              {
                validator: (_, value: string | undefined) =>
                  !value || DAY_PATTERN.test(value.trim())
                    ? Promise.resolve()
                    : Promise.reject(new Error(t('Date invalide (AAAA-MM-JJ).')))
              }
            ]}
          >
            <Input type="date" />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
};

export default OccupancyIndemnityCard;
