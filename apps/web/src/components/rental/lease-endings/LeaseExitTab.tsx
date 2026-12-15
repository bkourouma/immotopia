import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Descriptions, Input, Modal, Select, Space, Typography } from 'antd';
import dayjs from 'dayjs';
import { StateBlock, StatusTag, type StatusTone } from '../../primitives';
import {
  cancelExit,
  completeExit,
  getLeaseExit,
  openLeaseExit,
  recordKeysHandover,
  type ExitReason,
  type ExitStatus,
  type ExitStepCode,
  type KeysHandoverInput,
  type LeaseExitDossier
} from '../../../services/lease-exit-service';
import { isPermissionDenied, writeErrorMessage } from '../../../utils/error-handler';
import { dateFormat, formatNumber } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { ExitStepCard } from './ExitStepCard';

const { Text } = Typography;
const { TextArea } = Input;

export interface LeaseExitTabProps {
  tenantId: string;
  leaseId: string;
  readOnly: boolean;
}

/** Longueur maximale du motif d'annulation (même plafond que l'API). */
const CANCEL_REASON_MAX = 1000;

export const EXIT_REASONS: readonly ExitReason[] = [
  'LANDLORD_NOTICE',
  'TENANT_NOTICE',
  'TERMINATION',
  'TERM_REACHED',
  'EVICTION',
  'ABANDONMENT',
  'MUTUAL_AGREEMENT'
];

export function exitReasonLabel(reason: ExitReason): string {
  switch (reason) {
    case 'LANDLORD_NOTICE':
      return t('Congé du bailleur');
    case 'TENANT_NOTICE':
      return t('Congé du locataire');
    case 'TERMINATION':
      return t('Résiliation');
    case 'TERM_REACHED':
      return t('Terme atteint');
    case 'EVICTION':
      return t('Expulsion');
    case 'ABANDONMENT':
      return t('Abandon des lieux');
    case 'MUTUAL_AGREEMENT':
      return t('Accord amiable');
    default:
      return reason;
  }
}

export const EXIT_STEP_CODES: readonly ExitStepCode[] = [
  'ANNOUNCEMENT',
  'PRE_VISIT',
  'RELETTING',
  'EXIT_INSPECTION',
  'KEYS_HANDOVER',
  'FINAL_STATEMENT',
  'DEPOSIT_REFUND',
  'END_CERTIFICATE',
  'CLOSING'
];

export function exitStepLabel(code: ExitStepCode | string): string {
  switch (code) {
    case 'ANNOUNCEMENT':
      return t('Annonce du départ');
    case 'PRE_VISIT':
      return t('Pré-visite');
    case 'RELETTING':
      return t('Remise en location');
    case 'EXIT_INSPECTION':
      return t('État des lieux de sortie');
    case 'KEYS_HANDOVER':
      return t('Remise des clés');
    case 'FINAL_STATEMENT':
      return t('Décompte final');
    case 'DEPOSIT_REFUND':
      return t('Restitution du dépôt de garantie');
    case 'END_CERTIFICATE':
      return t('Attestation de fin de bail');
    case 'CLOSING':
      return t('Clôture');
    default:
      return code;
  }
}

export function exitStatusInfo(status: ExitStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'COMPLETED':
      return { label: t('Terminée'), tone: 'success' };
    case 'CANCELED':
      return { label: t('Annulée'), tone: 'neutral' };
    case 'OPEN':
    default:
      return { label: t('Ouverte'), tone: 'info' };
  }
}

/** Compte à rebours de la date limite de restitution : vert, orange (7 jours ou moins), rouge (dépassée). */
export function depositCountdown(daysLeft: number | null): { tone: StatusTone; text: string } | null {
  if (daysLeft === null || daysLeft === undefined) return null;
  if (daysLeft < 0) return { tone: 'danger', text: t('Dépassée de {{n}} jour(s)', { n: Math.abs(daysLeft) }) };
  if (daysLeft === 0) return { tone: 'warning', text: t("Échéance aujourd'hui") };
  return { tone: daysLeft > 7 ? 'success' : 'warning', text: t('{{n}} jour(s) restant(s)', { n: daysLeft }) };
}

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

function responseOf(error: unknown): { status?: number; data?: { code?: unknown; errors?: unknown } } | undefined {
  return (error as { response?: { status?: number; data?: { code?: unknown; errors?: unknown } } } | null)?.response;
}

function isConflict(error: unknown, code: string): boolean {
  const response = responseOf(error);
  return response?.status === 409 && response.data?.code === code;
}

function fieldErrors(error: unknown): Array<{ field: string; message: string }> {
  const errors = responseOf(error)?.data?.errors;
  if (!Array.isArray(errors)) return [];
  return errors
    .filter((e): e is { field?: unknown; message?: unknown } => typeof e === 'object' && e !== null)
    .map(e => ({
      field: typeof e.field === 'string' ? e.field : '',
      message: typeof e.message === 'string' ? e.message : ''
    }))
    .filter(e => e.message.length > 0);
}

export const LeaseExitTab: React.FC<LeaseExitTabProps> = ({ tenantId, leaseId, readOnly }) => {
  const { message } = App.useApp();
  const [exit, setExit] = useState<LeaseExitDossier | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<'forbidden' | 'error' | null>(null);
  // Formulaire d'ouverture affiché alors qu'une sortie terminée ou annulée existe.
  const [reopening, setReopening] = useState(false);

  const [reason, setReason] = useState<ExitReason | undefined>(undefined);
  const [plannedDate, setPlannedDate] = useState('');
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);

  const [completeOpen, setCompleteOpen] = useState(false);
  const [completeNote, setCompleteNote] = useState('');
  const [completing, setCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [missing, setMissing] = useState<Array<{ field: string; message: string }>>([]);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [canceling, setCanceling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  // Remise des clés enregistrée mais bien non remis en disponibilité : données gardées pour la rejouer à l'identique.
  const [relistingRetry, setRelistingRetry] = useState<KeysHandoverInput | null>(null);
  const [retrying, setRetrying] = useState(false);

  const seq = useRef(0);

  const load = useCallback(async () => {
    const current = ++seq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getLeaseExit(tenantId, leaseId);
      if (current !== seq.current) return;
      setExit(data);
    } catch (e) {
      if (current !== seq.current) return;
      setLoadError(isPermissionDenied(e) ? 'forbidden' : 'error');
    } finally {
      if (current === seq.current) setLoading(false);
    }
  }, [tenantId, leaseId]);

  useEffect(() => {
    void load();
    return () => {
      seq.current += 1;
    };
  }, [load]);

  /** Une écriture réussie remplace la sortie en état. */
  const replaceExit = (next: LeaseExitDossier) => {
    seq.current += 1;
    setExit(next);
    // Seule une réponse de remise des clés porte `propertyRelisting` : elle ouvre ou referme l'alerte.
    const relisting = (next as { propertyRelisting?: { status?: string } }).propertyRelisting;
    if (relisting) {
      const input = (next as { keysHandoverInput?: KeysHandoverInput }).keysHandoverInput;
      setRelistingRetry(relisting.status === 'FAILED' && input ? input : null);
    }
  };

  const handleRetryRelisting = async () => {
    if (!exit || !relistingRetry) return;
    setRetrying(true);
    try {
      const updated = await recordKeysHandover(tenantId, exit.id, relistingRetry);
      const failed = updated.propertyRelisting?.status === 'FAILED';
      const next: LeaseExitDossier & { keysHandoverInput?: KeysHandoverInput } = failed
        ? { ...updated, keysHandoverInput: relistingRetry }
        : updated;
      replaceExit(next);
      if (!failed) {
        setRelistingRetry(null);
        message.success(t('Le bien est de nouveau disponible.'));
      }
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t('Impossible de rejouer la remise des clés.'),
          t("Vous n'avez pas le droit d'enregistrer la remise des clés de ce bail.")
        )
      );
    } finally {
      setRetrying(false);
    }
  };

  const handleOpen = async () => {
    if (!reason) {
      setOpenError(t('Choisissez le motif de la sortie.'));
      return;
    }
    setOpening(true);
    setOpenError(null);
    try {
      const created = await openLeaseExit(tenantId, leaseId, {
        reason,
        plannedDepartureDate: plannedDate ? plannedDate : null
      });
      replaceExit(created);
      setReopening(false);
      setReason(undefined);
      setPlannedDate('');
    } catch (e) {
      if (isConflict(e, 'EXIT_ALREADY_OPEN')) {
        message.info(t('Une sortie est déjà ouverte pour ce bail.'));
        setReopening(false);
        await load();
      } else {
        setOpenError(
          writeErrorMessage(e, t("Impossible d'ouvrir la sortie."), t("Vous n'avez pas le droit d'ouvrir une sortie."))
        );
      }
    } finally {
      setOpening(false);
    }
  };

  const handleComplete = async () => {
    if (!exit) return;
    setCompleting(true);
    setCompleteError(null);
    setMissing([]);
    try {
      const note = completeNote.trim();
      const done = await completeExit(tenantId, exit.id, note ? { note } : {});
      replaceExit(done);
      setCompleteOpen(false);
      setCompleteNote('');
      message.success(t('La sortie est terminée.'));
    } catch (e) {
      setCompleteError(
        writeErrorMessage(
          e,
          t('Impossible de terminer la sortie.'),
          t("Vous n'avez pas le droit de terminer cette sortie.")
        )
      );
      if (isConflict(e, 'EXIT_STEP_ORDER')) setMissing(fieldErrors(e));
    } finally {
      setCompleting(false);
    }
  };

  const handleCancel = async () => {
    if (!exit) return;
    const text = cancelReason.trim();
    if (!text) {
      setCancelError(t("Le motif de l'annulation est obligatoire."));
      return;
    }
    setCanceling(true);
    setCancelError(null);
    try {
      const canceled = await cancelExit(tenantId, exit.id, { reason: text });
      replaceExit(canceled);
      setCancelOpen(false);
      setCancelReason('');
      message.success(t('La sortie est annulée.'));
    } catch (e) {
      setCancelError(
        writeErrorMessage(
          e,
          t("Impossible d'annuler la sortie."),
          t("Vous n'avez pas le droit d'annuler cette sortie.")
        )
      );
    } finally {
      setCanceling(false);
    }
  };

  if (loading && !exit) {
    return <StateBlock variant="loading" />;
  }
  if (loadError === 'forbidden') {
    return (
      <StateBlock
        variant="forbidden"
        title={t('Accès refusé')}
        description={t("Vous n'avez pas le droit de consulter la sortie de ce bail.")}
      />
    );
  }
  if (loadError) {
    return (
      <StateBlock
        variant="error"
        title={t('Impossible de charger la sortie')}
        description={t('Une erreur est survenue. Vous pouvez réessayer.')}
        onRetry={() => void load()}
      />
    );
  }

  const showOpenForm = exit === null || reopening;

  if (showOpenForm) {
    return (
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {exit === null && <Alert type="info" showIcon message={t('Aucune sortie en cours pour ce bail.')} />}
        {!readOnly && (
          <Card size="small" title={t('Ouvrir la sortie')}>
            <Space direction="vertical" size="small" style={{ width: '100%' }}>
              <label htmlFor="exit-reason">
                <Text strong>{t('Motif de la sortie')}</Text>
              </label>
              <Select<ExitReason>
                id="exit-reason"
                style={{ width: '100%', maxWidth: 360 }}
                placeholder={t('Choisir un motif')}
                value={reason}
                onChange={value => {
                  setReason(value);
                  setOpenError(null);
                }}
                options={EXIT_REASONS.map(r => ({ value: r, label: exitReasonLabel(r) }))}
              />
              <label htmlFor="exit-planned-date">
                <Text strong>{t('Date de départ prévue (facultatif)')}</Text>
              </label>
              <Input
                id="exit-planned-date"
                type="date"
                style={{ width: '100%', maxWidth: 220 }}
                value={plannedDate}
                onChange={e => setPlannedDate(e.target.value)}
              />
              {openError && <Alert type="error" showIcon message={openError} />}
              <Space wrap>
                <Button type="primary" loading={opening} onClick={() => void handleOpen()}>
                  {t('Ouvrir la sortie')}
                </Button>
                {exit !== null && (
                  <Button
                    onClick={() => {
                      setReopening(false);
                      setOpenError(null);
                    }}
                  >
                    {t('Retour')}
                  </Button>
                )}
              </Space>
            </Space>
          </Card>
        )}
      </Space>
    );
  }

  const dossier = exit as LeaseExitDossier;
  const isOpen = dossier.status === 'OPEN';
  const stepsReadOnly = readOnly || !isOpen;
  const statusInfo = exitStatusInfo(dossier.status);
  const steps = [...dossier.steps].sort((a, b) => a.position - b.position);
  const depositStep = dossier.steps.find(s => s.code === 'DEPOSIT_REFUND');
  const depositSettled = depositStep?.status === 'DONE' || depositStep?.status === 'NOT_APPLICABLE';
  const countdown = depositCountdown(dossier.depositRefundDaysLeft);
  const depositHeld = Number(dossier.provisionalStatement?.depositHeld ?? 0);
  const overdueWithDeposit =
    dossier.depositRefundDaysLeft !== null &&
    dossier.depositRefundDaysLeft < 0 &&
    Number.isFinite(depositHeld) &&
    depositHeld > 0;
  const keysReturned = Boolean(dossier.keysReturnedAt);

  return (
    <Space direction="vertical" size="middle" style={{ width: '100%' }}>
      {dossier.status === 'COMPLETED' && (
        <Alert
          type="success"
          showIcon
          message={t('Sortie terminée le {{date}}', { date: formatDay(dossier.completedAt) })}
        />
      )}
      {dossier.status === 'CANCELED' && (
        <Alert
          type="warning"
          showIcon
          message={t('Sortie annulée le {{date}}', { date: formatDay(dossier.canceledAt) })}
          description={
            <span>
              {t('Motif de l’annulation')} : {dossier.cancelReason ?? '—'}
            </span>
          }
          action={
            !readOnly ? (
              <Button size="small" onClick={() => setReopening(true)}>
                {t('Ouvrir une nouvelle sortie')}
              </Button>
            ) : undefined
          }
        />
      )}
      {relistingRetry && (
        <Alert
          type="warning"
          showIcon
          closable
          onClose={() => setRelistingRetry(null)}
          message={t("Le bien n'a pas pu être remis en disponibilité.")}
          action={
            !stepsReadOnly ? (
              <Button size="small" loading={retrying} disabled={retrying} onClick={() => void handleRetryRelisting()}>
                {t('Réessayer')}
              </Button>
            ) : undefined
          }
        />
      )}
      {overdueWithDeposit && (
        <Alert
          type="error"
          showIcon
          message={t('La date limite de restitution du dépôt de garantie est dépassée')}
          description={t('Dépôt encore détenu : {{amount}} {{currency}}. Dépassée de {{n}} jour(s).', {
            amount: formatNumber(depositHeld),
            currency: dossier.provisionalStatement.currency,
            n: Math.abs(dossier.depositRefundDaysLeft ?? 0)
          })}
        />
      )}

      <Card size="small">
        <Descriptions column={{ xs: 1, sm: 2, lg: 3 }} size="small" colon={false}>
          <Descriptions.Item label={t('Motif')}>{exitReasonLabel(dossier.reason)}</Descriptions.Item>
          <Descriptions.Item label={t('État')}>
            <StatusTag status={`EXIT_${dossier.status}`} tone={statusInfo.tone} label={statusInfo.label} />
          </Descriptions.Item>
          <Descriptions.Item label={t('Départ prévu')}>{formatDay(dossier.plannedDepartureDate)}</Descriptions.Item>
          <Descriptions.Item label={t('Remise des clés')}>{formatDay(dossier.keysReturnedAt)}</Descriptions.Item>
          <Descriptions.Item label={t('Date limite de restitution du dépôt')}>
            <Space size="small" wrap>
              <span>{formatDay(dossier.depositRefundDeadline)}</span>
              {countdown && isOpen && !depositSettled && (
                <StatusTag status="DEPOSIT_DEADLINE" tone={countdown.tone} label={countdown.text} />
              )}
            </Space>
          </Descriptions.Item>
        </Descriptions>
        {!readOnly && isOpen && (
          <Space wrap style={{ marginBlockStart: 8 }}>
            <Button
              type="primary"
              onClick={() => {
                setCompleteError(null);
                setMissing([]);
                setCompleteOpen(true);
              }}
            >
              {t('Terminer la sortie')}
            </Button>
            <Button
              danger
              disabled={keysReturned}
              onClick={() => {
                setCancelError(null);
                setCancelOpen(true);
              }}
            >
              {t('Annuler la sortie')}
            </Button>
            {keysReturned && (
              <Text type="secondary">{t('Les clés ont été remises : la sortie ne peut plus être annulée.')}</Text>
            )}
          </Space>
        )}
      </Card>

      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {steps.map(step => (
          <ExitStepCard
            key={step.id}
            tenantId={tenantId}
            leaseId={leaseId}
            exit={dossier}
            step={step}
            readOnly={stepsReadOnly}
            onChanged={replaceExit}
          />
        ))}
      </Space>

      <Modal
        open={completeOpen}
        title={t('Terminer la sortie')}
        onCancel={() => setCompleteOpen(false)}
        onOk={() => void handleComplete()}
        okText={t('Terminer la sortie')}
        cancelText={t('Fermer')}
        confirmLoading={completing}
        destroyOnClose
      >
        <Space direction="vertical" size="small" style={{ width: '100%' }}>
          <Text>{t('Le dossier sera clos. Le bail, lui, n’est pas clos par cette action.')}</Text>
          <label htmlFor="exit-complete-note">
            <Text strong>{t('Note (facultatif)')}</Text>
          </label>
          <TextArea
            id="exit-complete-note"
            rows={3}
            maxLength={2000}
            value={completeNote}
            onChange={e => setCompleteNote(e.target.value)}
          />
          {completeError && (
            <Alert
              type="error"
              showIcon
              message={completeError}
              description={
                missing.length > 0 ? (
                  <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                    {missing.map((m, i) => (
                      <li key={`${m.field}-${i}`}>
                        {m.field ? `${exitStepLabel(m.field)} : ` : ''}
                        {m.message}
                      </li>
                    ))}
                  </ul>
                ) : undefined
              }
            />
          )}
        </Space>
      </Modal>

      <Modal
        open={cancelOpen}
        title={t('Annuler la sortie')}
        onCancel={() => setCancelOpen(false)}
        onOk={() => void handleCancel()}
        okText={t('Annuler la sortie')}
        okButtonProps={{ danger: true, disabled: cancelReason.trim().length === 0 }}
        cancelText={t('Fermer')}
        confirmLoading={canceling}
        destroyOnClose
      >
        <Space direction="vertical" size="small" style={{ width: '100%' }}>
          <label htmlFor="exit-cancel-reason">
            <Text strong>{t("Motif de l'annulation")}</Text>
          </label>
          <TextArea
            id="exit-cancel-reason"
            rows={3}
            maxLength={CANCEL_REASON_MAX}
            showCount
            value={cancelReason}
            onChange={e => setCancelReason(e.target.value)}
          />
          {cancelError && <Alert type="error" showIcon message={cancelError} />}
        </Space>
      </Modal>
    </Space>
  );
};

export default LeaseExitTab;
