import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, App, Button, Card, Form, InputNumber, Select, Space, Switch, Tag, Typography } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import { PageHeader, StateBlock } from '../../components/primitives';
import { usePermissions } from '../../hooks/usePermissions';
import {
  getLeaseEndingSettings,
  saveLeaseEndingSettings,
  type LeaseEndingSettings,
  type LeaseEndingSettingsData,
  type LeaseType,
  type Warning
} from '../../services/lease-endings-service';
import { t } from '../../i18n/t';

const { Text, Paragraph } = Typography;

const LEASE_TYPES: LeaseType[] = ['HABITATION', 'PROFESSIONAL', 'OTHER'];

function leaseTypeLabel(type: string): string {
  if (type === 'HABITATION') return t('Habitation');
  if (type === 'PROFESSIONAL') return t('Professionnel');
  return t('Autre');
}

function weekdayOptions(): Array<{ value: number; label: string }> {
  return [
    { value: 1, label: t('Lundi') },
    { value: 2, label: t('Mardi') },
    { value: 3, label: t('Mercredi') },
    { value: 4, label: t('Jeudi') },
    { value: 5, label: t('Vendredi') },
    { value: 6, label: t('Samedi') },
    { value: 7, label: t('Dimanche') }
  ];
}

/** Libellé d'un avertissement renvoyé par l'API (H5 : jamais bloquant). */
function warningText(w: Warning): string {
  if (w.code === 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM') {
    const party = w.params.party === 'tenant' ? t('du locataire') : t('du bailleur');
    const base = t('Préavis {{party}} ({{type}}) : {{months}} mois, sous le minimum légal de {{min}} mois.', {
      party,
      type: leaseTypeLabel(String(w.params.leaseType)),
      months: w.params.months,
      min: w.params.minimumMonths
    });
    return w.legalRef ? `${base} ${w.legalRef}` : base;
  }
  return w.legalRef ? `${t('Valeur à vérifier.')} ${w.legalRef}` : t('Valeur à vérifier.');
}

function sortDesc(values: number[]): number[] {
  return [...values].sort((a, b) => b - a);
}

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Bornes identiques à celles du serveur ; renvoie la liste des problèmes. */
export function validateLeaseEndingSettings(s: LeaseEndingSettings): string[] {
  const errors: string[] = [];
  if (s.alertDaysBefore.length < 1 || s.alertDaysBefore.length > 10) {
    errors.push(t('Indiquez entre 1 et 10 paliers d’alerte.'));
  }
  if (new Set(s.alertDaysBefore).size !== s.alertDaysBefore.length) {
    errors.push(t('Les paliers d’alerte doivent être distincts.'));
  }
  if (!s.alertDaysBefore.every(v => isInt(v, 0, 365))) {
    errors.push(t('Chaque palier d’alerte est compris entre 0 et 365 jours.'));
  }
  if (!isInt(s.noticeDeadlineAlertDays, 0, 120)) {
    errors.push(t('L’alerte avant la date limite de congé est comprise entre 0 et 120 jours.'));
  }
  if (!isInt(s.retentionYears, 1, 50)) errors.push(t('La conservation est comprise entre 1 et 50 ans.'));
  if (!isInt(s.formalNoticeDays, 1, 90)) errors.push(t('Le délai de mise en demeure est compris entre 1 et 90 jours.'));
  if (!isInt(s.depositRefundAlertDays, 0, 30)) {
    errors.push(t('L’alerte avant la restitution du dépôt est comprise entre 0 et 30 jours.'));
  }
  if (!isInt(s.weeklyDigestWeekday, 1, 7)) errors.push(t('Le jour du récapitulatif est invalide.'));
  for (const type of LEASE_TYPES) {
    const pair = s.noticeMonths[type];
    if (!isInt(pair.landlord, 0, 60) || !isInt(pair.tenant, 0, 60)) {
      errors.push(t('Les préavis par défaut sont compris entre 0 et 60 mois.'));
      break;
    }
  }
  return errors;
}

/**
 * `/tenant/:tenantId/settings/fin-de-bail` — réglages de fin de bail de
 * l'agence (spec 053, contracts §1.6).
 *
 * Enregistrement : `RENTAL_LEASES_ARCHIVE` (H15). Sans ce droit, l'écran reste
 * lisible mais tous les champs sont en lecture seule et le bouton est absent.
 */
export default function LeaseEndingSettingsPage() {
  const { tenantId = '' } = useParams<{ tenantId: string }>();
  const { message } = App.useApp();
  const { can } = usePermissions(tenantId);
  const canEdit = can('RENTAL_LEASES_ARCHIVE');

  const [data, setData] = useState<LeaseEndingSettingsData | null>(null);
  const [draft, setDraft] = useState<LeaseEndingSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [newStage, setNewStage] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const result = await getLeaseEndingSettings(tenantId);
      setData(result);
      setDraft({ ...result.settings, alertDaysBefore: sortDesc(result.settings.alertDaysBefore) });
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <>
        <PageHeader title={t('Réglages de fin de bail')} />
        <StateBlock variant="loading" />
      </>
    );
  }

  if (loadError || !draft || !data) {
    return (
      <>
        <PageHeader title={t('Réglages de fin de bail')} />
        <StateBlock variant="error" onRetry={() => void load()} />
      </>
    );
  }

  const patch = (changes: Partial<LeaseEndingSettings>) => {
    setDraft(prev => (prev ? { ...prev, ...changes } : prev));
    setErrors([]);
  };

  const patchNotice = (type: LeaseType, party: 'landlord' | 'tenant', value: number | null) => {
    setDraft(prev =>
      prev
        ? {
            ...prev,
            noticeMonths: {
              ...prev.noticeMonths,
              [type]: { ...prev.noticeMonths[type], [party]: value as number }
            }
          }
        : prev
    );
    setErrors([]);
  };

  const addStage = () => {
    if (newStage === null || !isInt(newStage, 0, 365)) {
      setErrors([t('Chaque palier d’alerte est compris entre 0 et 365 jours.')]);
      return;
    }
    if (draft.alertDaysBefore.includes(newStage)) {
      setErrors([t('Ce palier existe déjà.')]);
      return;
    }
    if (draft.alertDaysBefore.length >= 10) {
      setErrors([t('Indiquez entre 1 et 10 paliers d’alerte.')]);
      return;
    }
    patch({ alertDaysBefore: sortDesc([...draft.alertDaysBefore, newStage]) });
    setNewStage(null);
  };

  const removeStage = (value: number) => {
    if (draft.alertDaysBefore.length <= 1) {
      setErrors([t('Indiquez entre 1 et 10 paliers d’alerte.')]);
      return;
    }
    patch({ alertDaysBefore: draft.alertDaysBefore.filter(v => v !== value) });
  };

  const handleSave = async () => {
    const problems = validateLeaseEndingSettings(draft);
    if (problems.length > 0) {
      setErrors(problems);
      return;
    }
    setSaving(true);
    setErrors([]);
    try {
      const result = await saveLeaseEndingSettings(tenantId, {
        ...draft,
        alertDaysBefore: sortDesc(draft.alertDaysBefore)
      });
      setData(result);
      setDraft({ ...result.settings, alertDaysBefore: sortDesc(result.settings.alertDaysBefore) });
      message.success(t('Réglages enregistrés'));
    } catch (e: any) {
      setErrors([e?.response?.data?.message || t('Erreur lors de l’enregistrement des réglages')]);
    } finally {
      setSaving(false);
    }
  };

  const readOnly = !canEdit;

  const stageLabel = (value: number) => (value === 0 ? t('Le jour même') : t('{{n}} jours avant', { n: value }));

  const switchRow = (label: string, key: keyof LeaseEndingSettings, extra?: string) => (
    <Form.Item label={label} extra={extra}>
      <Switch
        aria-label={label}
        checked={Boolean(draft[key])}
        disabled={readOnly}
        onChange={checked => patch({ [key]: checked } as Partial<LeaseEndingSettings>)}
      />
    </Form.Item>
  );

  const numberRow = (label: string, key: keyof LeaseEndingSettings, min: number, max: number, unit: string) => (
    <Form.Item label={label}>
      <Space>
        <InputNumber
          aria-label={label}
          min={min}
          max={max}
          precision={0}
          value={draft[key] as number}
          disabled={readOnly}
          onChange={value => patch({ [key]: value } as unknown as Partial<LeaseEndingSettings>)}
        />
        <Text type="secondary">{unit}</Text>
      </Space>
    </Form.Item>
  );

  return (
    <>
      <PageHeader
        title={t('Réglages de fin de bail')}
        subtitle={data.isDefault ? <Tag>{t('Valeurs par défaut')}</Tag> : undefined}
      />

      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {readOnly && (
          <Alert
            type="info"
            showIcon
            message={t('Seuls les profils qui peuvent clôturer et archiver un bail modifient ces réglages.')}
          />
        )}

        {data.warnings.length > 0 && (
          <Alert
            type="warning"
            showIcon
            message={t('Certaines valeurs sont sous le minimum légal. Elles restent enregistrables.')}
            description={
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {data.warnings.map((w, i) => (
                  <li key={`${w.code}-${i}`}>{warningText(w)}</li>
                ))}
              </ul>
            }
          />
        )}

        {errors.length > 0 && (
          <Alert
            type="error"
            showIcon
            message={
              <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                {errors.map(e => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            }
          />
        )}

        <Form layout="vertical" disabled={readOnly}>
          <Card title={t('Reconduction')} style={{ marginBottom: 16 }}>
            {switchRow(
              t('Reconduction tacite automatique'),
              'autoTacitRenewal',
              t('Les baux à reconduction tacite arrivés à terme sont reconduits sans action du gestionnaire.')
            )}
          </Card>

          <Card title={t('Alertes')} style={{ marginBottom: 16 }}>
            <Form.Item
              label={t('Paliers d’alerte avant le terme')}
              extra={t('De 1 à 10 paliers distincts, de 0 à 365 jours. 0 = le jour même.')}
            >
              <Space wrap>
                {draft.alertDaysBefore.map(value => (
                  <Tag
                    key={value}
                    closable={!readOnly}
                    onClose={event => {
                      event.preventDefault();
                      removeStage(value);
                    }}
                  >
                    {stageLabel(value)}
                  </Tag>
                ))}
              </Space>
              {!readOnly && (
                <Space style={{ marginBlockStart: 8 }}>
                  <InputNumber
                    aria-label={t('Nouveau palier (jours)')}
                    min={0}
                    max={365}
                    precision={0}
                    value={newStage}
                    onChange={value => setNewStage(value)}
                    onPressEnter={addStage}
                  />
                  <Button icon={<PlusOutlined />} onClick={addStage}>
                    {t('Ajouter un palier')}
                  </Button>
                </Space>
              )}
            </Form.Item>

            {switchRow(t('Alerte hebdomadaire des baux échus'), 'weeklyOverdueAlert')}
            {numberRow(t('Alerte avant la date limite de congé'), 'noticeDeadlineAlertDays', 0, 120, t('jours avant'))}
            {switchRow(t('Alerter le locataire'), 'alertTenant')}
            {switchRow(t('Alerter le propriétaire'), 'alertOwner')}
            {switchRow(t('Récapitulatif hebdomadaire'), 'weeklyDigestEnabled')}
            <Form.Item label={t('Jour du récapitulatif')}>
              <Select
                aria-label={t('Jour du récapitulatif')}
                style={{ minWidth: 180 }}
                value={draft.weeklyDigestWeekday}
                disabled={readOnly || !draft.weeklyDigestEnabled}
                options={weekdayOptions()}
                onChange={value => patch({ weeklyDigestWeekday: value })}
              />
            </Form.Item>
          </Card>

          <Card title={t('Dossier de sortie et conservation')} style={{ marginBottom: 16 }}>
            {numberRow(t('Durée de conservation'), 'retentionYears', 1, 50, t('ans'))}
            {numberRow(t('Délai de mise en demeure'), 'formalNoticeDays', 1, 90, t('jours'))}
            {numberRow(t('Alerte avant la restitution du dépôt'), 'depositRefundAlertDays', 0, 30, t('jours avant'))}
          </Card>

          <Card title={t('Préavis par défaut (en mois)')}>
            <Paragraph type="secondary">{t('Appliqués quand le bail ne fixe pas son propre préavis.')}</Paragraph>
            {LEASE_TYPES.map(type => (
              <Space key={type} wrap align="center" style={{ display: 'flex', marginBlockEnd: 12 }}>
                <Text strong style={{ display: 'inline-block', minWidth: 120 }}>
                  {leaseTypeLabel(type)}
                </Text>
                <Space>
                  <Text>{t('Bailleur')}</Text>
                  <InputNumber
                    aria-label={`${leaseTypeLabel(type)} — ${t('Bailleur')}`}
                    min={0}
                    max={60}
                    precision={0}
                    value={draft.noticeMonths[type].landlord}
                    disabled={readOnly}
                    onChange={value => patchNotice(type, 'landlord', value)}
                  />
                </Space>
                <Space>
                  <Text>{t('Locataire')}</Text>
                  <InputNumber
                    aria-label={`${leaseTypeLabel(type)} — ${t('Locataire')}`}
                    min={0}
                    max={60}
                    precision={0}
                    value={draft.noticeMonths[type].tenant}
                    disabled={readOnly}
                    onChange={value => patchNotice(type, 'tenant', value)}
                  />
                </Space>
              </Space>
            ))}
          </Card>
        </Form>

        {canEdit && (
          <Space style={{ justifyContent: 'flex-end', display: 'flex' }}>
            <Button type="primary" loading={saving} onClick={() => void handleSave()}>
              {t('Enregistrer')}
            </Button>
          </Space>
        )}
      </Space>
    </>
  );
}
