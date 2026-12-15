import React, { useEffect, useState } from 'react';
import { Alert, App, Button, Card, Checkbox, Collapse, Input, Space, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import { StatusTag, type StatusTone } from '../../primitives';
import {
  getLeaseExit,
  updateExit,
  updateExitStep,
  type ExitStep,
  type ExitStepCode,
  type LeaseExitDossier,
  type StepStatus
} from '../../../services/lease-exit-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { useMyMenuAccess } from '../../../hooks/useMenuAccess';
import { LEASE_TAB_PARAM } from '../../../pages/rental/lease-detail-tabs';
import { dateFormat, formatNumber } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { GenerateLeaseDocumentButton } from './GenerateLeaseDocumentButton';
import { LeaseAttachmentsPanel } from './LeaseAttachmentsPanel';
import { KeysHandoverModal } from './KeysHandoverModal';
import { FinalStatementCard } from './FinalStatementCard';
import { DepositRefundModal } from './DepositRefundModal';

const { Text } = Typography;
const { TextArea } = Input;

export interface ExitStepCardProps {
  tenantId: string;
  leaseId: string;
  exit: LeaseExitDossier;
  step: ExitStep;
  readOnly: boolean;
  onChanged: (exit: LeaseExitDossier) => void;
}

/** Étapes dont l'état se change par `updateExitStep` (les autres ont leur propre action). */
const GENERIC_STATUS_STEPS: ReadonlySet<ExitStepCode> = new Set<ExitStepCode>([
  'ANNOUNCEMENT',
  'PRE_VISIT',
  'EXIT_INSPECTION',
  'END_CERTIFICATE'
]);

/** Étapes dont la note passe par `updateExitStep`. */
const NOTE_STEPS: ReadonlySet<ExitStepCode> = new Set<ExitStepCode>([
  'ANNOUNCEMENT',
  'PRE_VISIT',
  'RELETTING',
  'EXIT_INSPECTION',
  'END_CERTIFICATE'
]);

function stepLabel(code: ExitStepCode): string {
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

function statusInfo(status: StepStatus): { label: string; tone: StatusTone } {
  switch (status) {
    case 'IN_PROGRESS':
      return { label: t('En cours'), tone: 'info' };
    case 'DONE':
      return { label: t('Faite'), tone: 'success' };
    case 'NOT_APPLICABLE':
      return { label: t('Sans objet'), tone: 'neutral' };
    case 'TODO':
    default:
      return { label: t('À faire'), tone: 'warning' };
  }
}

function formatDay(value: string | null | undefined, format: 'short' | 'dateTime' = 'short'): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat(format)) : '—';
}

function formatMoney(amount: string, currency: string): string {
  const n = Number(amount);
  return `${Number.isFinite(n) ? formatNumber(n) : amount} ${currency}`;
}

type Repair = { label: string; done: boolean };

function readRepairs(data: Record<string, unknown> | null): Repair[] {
  const raw = data?.repairs;
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is { label: unknown; done?: unknown } => typeof r === 'object' && r !== null)
    .map(r => ({ label: typeof r.label === 'string' ? r.label : '', done: r.done === true }))
    .filter(r => r.label.length > 0);
}

export const ExitStepCard: React.FC<ExitStepCardProps> = ({ tenantId, leaseId, exit, step, readOnly, onChanged }) => {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const { permissions, ready: permissionsReady } = useMyMenuAccess(tenantId);
  // Restituer le dépôt écrit des mouvements de dépôt : droit propre, en plus de celui des baux.
  const canRefundDeposit = permissionsReady && (permissions === null || permissions.has('RENTAL_DEPOSITS_EDIT'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState(step.note ?? '');
  const [newRepair, setNewRepair] = useState('');
  const [availableFrom, setAvailableFrom] = useState(exit.availableFrom ?? '');
  const [keysOpen, setKeysOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);

  useEffect(() => setNote(step.note ?? ''), [step.note]);
  useEffect(() => setAvailableFrom(exit.availableFrom ?? ''), [exit.availableFrom]);

  const code = step.code;
  const info = statusInfo(step.status);
  const locked = readOnly || busy;
  const leasePath = `/tenant/${tenantId}/rental/leases/${leaseId}`;
  const goToTab = (tab: string) => navigate(`${leasePath}?${LEASE_TAB_PARAM}=${tab}`);

  /** Exécute un appel d'écriture ; succès -> onChanged, échec -> message du serveur. */
  const run = async (action: () => Promise<LeaseExitDossier>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      onChanged(await action());
      return true;
    } catch (e) {
      setError(
        writeErrorMessage(
          e,
          t("Une erreur est survenue lors de l'enregistrement de l'étape."),
          t("Vous n'avez pas le droit de modifier cette étape.")
        )
      );
      return false;
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (status: StepStatus) => run(() => updateExitStep(tenantId, exit.id, code, { status }));

  const saveNote = () =>
    run(() => updateExitStep(tenantId, exit.id, code, { status: step.status, note: note.trim() ? note.trim() : null }));

  /** Une pièce vient d'être générée : le dossier ne la renvoie pas, on le relit. */
  const refreshAfterGeneration = async () => {
    try {
      const fresh = await getLeaseExit(tenantId, leaseId);
      if (fresh) onChanged(fresh);
    } catch {
      // Le document est généré ; l'actualisation de la liste n'est pas critique.
    }
  };

  const generateProps = {
    tenantId,
    leaseId,
    disabled: readOnly,
    onGenerated: () => void refreshAfterGeneration()
  };

  // Étape 2 : remises en état demandées.
  const repairs = readRepairs(step.data);
  const saveRepairs = (next: Repair[]) =>
    run(() =>
      updateExitStep(tenantId, exit.id, code, { status: step.status, data: { ...(step.data ?? {}), repairs: next } })
    );
  const addRepair = async () => {
    const label = newRepair.trim();
    if (!label) return;
    if (await saveRepairs([...repairs, { label, done: false }])) setNewRepair('');
  };

  // Étape 3 : date de disponibilité.
  const saveAvailableFrom = (value: string | null) =>
    run(() => updateExit(tenantId, exit.id, { availableFrom: value })).then(ok => {
      if (ok) message.success(t('Date de disponibilité enregistrée.'));
    });

  const statement = exit.finalStatement;
  const depositHeld = Number(exit.provisionalStatement.depositHeld);
  const noDeposit = !Number.isFinite(depositHeld) || depositHeld <= 0;
  const daysLeft = exit.depositRefundDaysLeft;

  const renderDeadline = () => {
    if (!exit.depositRefundDeadline) return null;
    const showTag = step.status !== 'DONE' && step.status !== 'NOT_APPLICABLE' && daysLeft !== null;
    let tone: StatusTone = 'success';
    let text = '';
    if (showTag && daysLeft !== null) {
      if (daysLeft < 0) {
        tone = 'danger';
        text = t('Dépassée de {{n}} jour(s)', { n: Math.abs(daysLeft) });
      } else {
        tone = daysLeft > 7 ? 'success' : 'warning';
        text = daysLeft === 0 ? t("Échéance aujourd'hui") : t('{{n}} jour(s) restant(s)', { n: daysLeft });
      }
    }
    return (
      <Space wrap>
        <Text>
          {t('Date limite de restitution')} : <strong>{formatDay(exit.depositRefundDeadline)}</strong>
        </Text>
        {showTag && <StatusTag status="DEPOSIT_DEADLINE" tone={tone} label={text} />}
      </Space>
    );
  };

  const actionRow = (children: React.ReactNode) => <Space wrap>{children}</Space>;

  const renderBody = (): React.ReactNode => {
    switch (code) {
      case 'ANNOUNCEMENT':
        return exit.noticeId ? (
          actionRow(
            <GenerateLeaseDocumentButton
              {...generateProps}
              docType="TENANT_NOTICE_ACKNOWLEDGMENT"
              source={{ noticeId: exit.noticeId }}
            />
          )
        ) : (
          <Text type="secondary">{t("Aucun congé n'est rattaché à cette sortie.")}</Text>
        );

      case 'PRE_VISIT':
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Text strong>{t('Remises en état demandées')}</Text>
            {repairs.length === 0 && (
              <Text type="secondary">{t("Aucune remise en état demandée pour l'instant.")}</Text>
            )}
            {repairs.map((r, index) => (
              <div key={`${r.label}-${index}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Checkbox
                  checked={r.done}
                  disabled={locked}
                  onChange={e =>
                    void saveRepairs(repairs.map((x, i) => (i === index ? { ...x, done: e.target.checked } : x)))
                  }
                >
                  <span style={r.done ? { textDecoration: 'line-through' } : undefined}>{r.label}</span>
                </Checkbox>
                {!readOnly && (
                  <Button
                    type="link"
                    danger
                    size="small"
                    disabled={locked}
                    onClick={() => void saveRepairs(repairs.filter((_, i) => i !== index))}
                  >
                    {t('Supprimer')}
                  </Button>
                )}
              </div>
            ))}
            {!readOnly && (
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  value={newRepair}
                  maxLength={200}
                  disabled={locked}
                  placeholder={t('Ex. : repeindre le salon')}
                  aria-label={t('Nouvelle remise en état')}
                  onChange={e => setNewRepair(e.target.value)}
                  onPressEnter={() => void addRepair()}
                />
                <Button onClick={() => void addRepair()} disabled={locked || !newRepair.trim()}>
                  {t('Ajouter')}
                </Button>
              </Space.Compact>
            )}
          </Space>
        );

      case 'RELETTING': {
        const keysReturned = Boolean(exit.keysReturnedAt);
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            <label htmlFor={`exit-available-${step.id}`}>
              <Text strong>{t('Disponible à la location à partir du')}</Text>
            </label>
            <Space wrap>
              <Input
                id={`exit-available-${step.id}`}
                type="date"
                value={availableFrom}
                disabled={locked || keysReturned}
                onChange={e => setAvailableFrom(e.target.value)}
                style={{ width: 180 }}
              />
              {!readOnly && (
                <>
                  <Button
                    type="primary"
                    onClick={() => void saveAvailableFrom(availableFrom)}
                    disabled={locked || keysReturned || !availableFrom || availableFrom === (exit.availableFrom ?? '')}
                  >
                    {t('Enregistrer la date')}
                  </Button>
                  <Button
                    onClick={() => void saveAvailableFrom(null)}
                    disabled={locked || keysReturned || !exit.availableFrom}
                  >
                    {t('Retirer la date')}
                  </Button>
                </>
              )}
            </Space>
            {keysReturned && (
              <Text type="secondary">{t('Les clés sont rendues : la date ne peut plus être modifiée.')}</Text>
            )}
          </Space>
        );
      }

      case 'EXIT_INSPECTION':
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            <Text type="secondary">
              {exit.exitInspectionId
                ? t(
                    "Un état des lieux de sortie existe. L'étape ne peut être marquée faite qu'une fois cet état des lieux finalisé."
                  )
                : t(
                    "Aucun état des lieux de sortie n'est encore créé. Ouvrez l'onglet des états des lieux pour le préparer."
                  )}
            </Text>
            {actionRow(
              <>
                <Button onClick={() => goToTab('inspections')}>{t("Ouvrir l'état des lieux de sortie")}</Button>
                <GenerateLeaseDocumentButton
                  {...generateProps}
                  docType="EXIT_INSPECTION_CONVOCATION"
                  source={{ exitId: exit.id }}
                />
              </>
            )}
          </Space>
        );

      case 'KEYS_HANDOVER':
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            {exit.keysReturnedAt ? (
              <div>
                <div>
                  {t('Clés rendues le')} <strong>{formatDay(exit.keysReturnedAt, 'dateTime')}</strong>
                  {exit.keysCount !== null && <> — {t('{{n}} clé(s)', { n: exit.keysCount })}</>}
                </div>
                {exit.meters && (
                  <div>
                    {t('Compteurs')} :{' '}
                    {[
                      exit.meters.electricity ? `${t('électricité')} ${exit.meters.electricity}` : null,
                      exit.meters.water ? `${t('eau')} ${exit.meters.water}` : null,
                      exit.meters.gas ? `${t('gaz')} ${exit.meters.gas}` : null
                    ]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </div>
                )}
                {exit.tenantNewAddress && (
                  <div>
                    {t('Nouvelle adresse')} : {exit.tenantNewAddress}
                  </div>
                )}
              </div>
            ) : (
              <Text type="secondary">{t("Les clés n'ont pas encore été rendues.")}</Text>
            )}
            {actionRow(
              <>
                {!readOnly && !(exit.keysReturnedAt && statement) && (
                  <Button type="primary" onClick={() => setKeysOpen(true)} disabled={busy}>
                    {exit.keysReturnedAt ? t('Corriger la remise des clés') : t('Constater la remise des clés')}
                  </Button>
                )}
                <GenerateLeaseDocumentButton
                  {...generateProps}
                  docType="KEYS_HANDOVER_REPORT"
                  source={{ exitId: exit.id }}
                  disabled={readOnly || !exit.keysReturnedAt}
                />
              </>
            )}
            {exit.keysReturnedAt && statement && !readOnly && (
              <Text type="secondary">
                {t('Le décompte est arrêté : la remise des clés ne peut plus être corrigée.')}
              </Text>
            )}
          </Space>
        );

      case 'FINAL_STATEMENT':
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            <FinalStatementCard
              tenantId={tenantId}
              leaseId={leaseId}
              exit={exit}
              readOnly={readOnly}
              onChanged={onChanged}
            />
            {statement &&
              actionRow(
                <GenerateLeaseDocumentButton
                  {...generateProps}
                  docType="EXIT_FINAL_STATEMENT"
                  source={{ exitId: exit.id }}
                />
              )}
          </Space>
        );

      case 'DEPOSIT_REFUND':
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            {renderDeadline()}
            {noDeposit ? (
              <Text type="secondary">{t('Aucun dépôt de garantie à restituer.')}</Text>
            ) : (
              <Text>
                {t('Dépôt détenu')} :{' '}
                <strong>
                  {formatMoney(exit.provisionalStatement.depositHeld, exit.provisionalStatement.currency)}
                </strong>
              </Text>
            )}
            {!statement && !readOnly && (
              <Text type="secondary">{t("Arrêtez d'abord le décompte final pour pouvoir restituer le dépôt.")}</Text>
            )}
            {!readOnly && step.status !== 'DONE' && !canRefundDeposit && (
              <Text type="secondary">
                {t("Restituer le dépôt demande le droit de modifier les dépôts de garantie, que vous n'avez pas.")}
              </Text>
            )}
            {actionRow(
              <>
                {!readOnly && step.status !== 'DONE' && (
                  <Button
                    type="primary"
                    onClick={() => setRefundOpen(true)}
                    disabled={busy || !statement || !canRefundDeposit}
                  >
                    {t('Restituer le dépôt')}
                  </Button>
                )}
                <GenerateLeaseDocumentButton
                  {...generateProps}
                  docType="DEPOSIT_REFUND_LETTER"
                  source={{ exitId: exit.id }}
                />
              </>
            )}
          </Space>
        );

      case 'END_CERTIFICATE': {
        if (!statement) {
          return (
            <Text type="secondary">{t("Arrêtez le décompte final avant d'établir l'attestation de fin de bail.")}</Text>
          );
        }
        const balance = Number(statement.balance);
        const owes = balance < 0;
        const refundDone = exit.steps.find(s => s.code === 'DEPOSIT_REFUND')?.status === 'DONE';
        const refundPending = balance > 0 && !refundDone;
        let blockedReason: string | null = null;
        if (owes) {
          blockedReason = t('Le locataire doit encore {{montant}}.', {
            montant: formatMoney(String(Math.abs(balance)), statement.currency)
          });
        } else if (refundPending) {
          blockedReason = t("Restituez d'abord le dépôt de garantie.");
        }
        return (
          <Space direction="vertical" style={{ width: '100%' }}>
            {blockedReason && <Alert type="warning" showIcon message={blockedReason} />}
            {actionRow(
              <>
                <GenerateLeaseDocumentButton
                  {...generateProps}
                  disabled={readOnly || blockedReason !== null}
                  docType="LEASE_END_CERTIFICATE"
                  source={{ exitId: exit.id }}
                  label={t('Attestation de fin de bail')}
                />
                {owes && (
                  <>
                    <Button onClick={() => goToTab('legal')} disabled={readOnly}>
                      {t('Mettre en place un échéancier')}
                    </Button>
                    <Button onClick={() => goToTab('legal')} disabled={readOnly}>
                      {t('Ouvrir un dossier contentieux')}
                    </Button>
                  </>
                )}
              </>
            )}
          </Space>
        );
      }

      case 'CLOSING':
        return <Text type="secondary">{t('Se termine par le bouton Terminer la sortie.')}</Text>;

      default:
        return null;
    }
  };

  const showStatusActions = !readOnly && GENERIC_STATUS_STEPS.has(code);
  const documents = step.documents ?? [];

  return (
    <Card
      size="small"
      title={
        <Space wrap>
          <span>
            {step.position}. {stepLabel(code)}
          </span>
          <StatusTag status={`EXIT_STEP_${step.status}`} tone={info.tone} label={info.label} />
        </Space>
      }
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {step.doneAt && (
          <Text type="secondary">
            {t('Le {{date}}', { date: formatDay(step.doneAt, 'dateTime') })}
            {step.doneBy?.fullName ? ` — ${step.doneBy.fullName}` : ''}
          </Text>
        )}

        {error && <Alert type="error" showIcon closable message={error} onClose={() => setError(null)} />}

        {renderBody()}

        {showStatusActions && (
          <Space wrap>
            {step.status !== 'DONE' && (
              <Button type="primary" onClick={() => void setStatus('DONE')} disabled={busy} loading={busy}>
                {t('Marquer faite')}
              </Button>
            )}
            {step.status === 'TODO' && (
              <Button onClick={() => void setStatus('IN_PROGRESS')} disabled={busy}>
                {t('En cours')}
              </Button>
            )}
            {step.status !== 'NOT_APPLICABLE' && step.status !== 'DONE' && (
              <Button onClick={() => void setStatus('NOT_APPLICABLE')} disabled={busy}>
                {t('Sans objet')}
              </Button>
            )}
            {step.status !== 'TODO' && (
              <Button onClick={() => void setStatus('TODO')} disabled={busy}>
                {t('Remettre à faire')}
              </Button>
            )}
          </Space>
        )}

        {NOTE_STEPS.has(code) && (
          <div>
            <label htmlFor={`exit-note-${step.id}`}>
              <Text type="secondary">{t("Note de l'étape")}</Text>
            </label>
            <TextArea
              id={`exit-note-${step.id}`}
              rows={2}
              maxLength={2000}
              value={note}
              readOnly={readOnly}
              disabled={busy}
              onChange={e => setNote(e.target.value)}
            />
            {!readOnly && (
              <Button
                size="small"
                style={{ marginTop: 8 }}
                onClick={() => void saveNote()}
                disabled={busy || note.trim() === (step.note ?? '').trim()}
              >
                {t('Enregistrer la note')}
              </Button>
            )}
          </div>
        )}

        <Collapse
          size="small"
          destroyOnHidden
          items={[
            {
              key: 'pieces',
              label: `${t("Pièces de l'étape")}${documents.length > 0 ? ` (${documents.length})` : ''}`,
              children: (
                <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                  {documents.length > 0 && (
                    <ul style={{ margin: 0, paddingInlineStart: 20 }}>
                      {documents.map(doc => (
                        <li key={doc.id}>
                          {doc.title ?? doc.originalFilename ?? doc.documentNumber ?? doc.id}
                          {doc.createdAt ? ` — ${formatDay(doc.createdAt)}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                  <LeaseAttachmentsPanel
                    tenantId={tenantId}
                    leaseId={leaseId}
                    readOnly={readOnly}
                    context={{ exitId: exit.id, exitStepCode: code }}
                  />
                </Space>
              )
            }
          ]}
        />
      </Space>

      {keysOpen && (
        <KeysHandoverModal
          open={keysOpen}
          tenantId={tenantId}
          exit={exit}
          onClose={() => setKeysOpen(false)}
          onDone={updated => {
            setKeysOpen(false);
            onChanged(updated);
          }}
        />
      )}
      {refundOpen && (
        <DepositRefundModal
          open={refundOpen}
          tenantId={tenantId}
          exit={exit}
          onClose={() => setRefundOpen(false)}
          onDone={updated => {
            setRefundOpen(false);
            onChanged(updated);
          }}
        />
      )}
    </Card>
  );
};

export default ExitStepCard;
