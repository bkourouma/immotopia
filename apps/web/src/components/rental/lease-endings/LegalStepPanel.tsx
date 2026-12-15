import React, { useMemo, useState } from 'react';
import {
  Alert,
  App,
  Button,
  Card,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Tag,
  Typography
} from 'antd';
import dayjs from 'dayjs';
import { StatusTag, type StatusTone } from '../../primitives';
import { saveBlob } from '../../../utils/save-blob';
import { GenerateLeaseDocumentButton } from './GenerateLeaseDocumentButton';
import { AttachmentUploadModal } from './AttachmentUploadModal';
import { phaseLabel, stepStatusLabel } from './legal-case-labels';
import {
  getLegalCase,
  updateLegalCaseStep,
  type LegalCaseDetail,
  type LegalCaseStep
} from '../../../services/legal-cases-service';
import {
  downloadLeaseAttachment,
  type DocumentRef,
  type DocumentType053
} from '../../../services/lease-attachments-service';
import type { StepStatus } from '../../../services/lease-exit-service';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { writeErrorMessage } from '../../../utils/error-handler';

const { Text } = Typography;
const { TextArea } = Input;

export interface LegalStepPanelProps {
  tenantId: string;
  legalCase: LegalCaseDetail;
  readOnly: boolean;
  /** Remplace le dossier en mémoire par la version renvoyée par l'API. */
  onChanged: (next: LegalCaseDetail) => void;
}

/**
 * Message lisible d'une erreur de l'API du contentieux. Le refus de la phase
 * judiciaire sans accord du propriétaire (H7) a son propre texte.
 */
export function legalErrorMessage(error: unknown, fallback: string): string {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  if (code === 'LEGAL_CONSENT_REQUIRED') {
    return t(
      "La phase judiciaire est bloquée : l'accord du propriétaire n'est pas encore accordé. Enregistrez-le avant de poursuivre."
    );
  }
  return writeErrorMessage(error, fallback, t("Vous n'avez pas le droit de modifier ce dossier."));
}

function formatDay(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

function stepTone(status: StepStatus): StatusTone {
  switch (status) {
    case 'IN_PROGRESS':
      return 'info';
    case 'DONE':
      return 'success';
    default:
      return 'neutral';
  }
}

/** Source que le registre des documents exige pour un type (alignée sur `doc-type-registry.ts`). */
export type LegalStepDocSource = { legalCaseId?: string; exitId?: string; paymentPlanId?: string };

/**
 * Source à envoyer pour un document proposé sur une étape du dossier, ou `null` quand elle n'est
 * pas disponible ici (le bouton n'est alors pas proposé : l'API répondrait 400).
 * - protocole d'accord : l'échéancier du dossier, seulement s'il y en a un seul en cours ;
 * - décompte de sortie : le dossier de sortie, s'il existe ;
 * - les autres types : le dossier de contentieux.
 */
export function legalStepDocSource(docType: DocumentType053, legalCase: LegalCaseDetail): LegalStepDocSource | null {
  switch (docType) {
    case 'PAYMENT_PLAN_AGREEMENT': {
      const active = (legalCase.paymentPlans ?? []).filter(plan => plan.status === 'ACTIVE');
      return active.length === 1 ? { paymentPlanId: active[0].id } : null;
    }
    case 'EXIT_FINAL_STATEMENT':
      return legalCase.exitId ? { exitId: legalCase.exitId } : null;
    case 'PAYMENT_FORMAL_NOTICE':
    case 'TERMINATION_REQUEST_LETTER':
    case 'VACATE_COMMITMENT':
    case 'LEGAL_TRANSMITTAL_SLIP':
    case 'LEGAL_CASE_FOLLOWUP_SHEET':
      return { legalCaseId: legalCase.id };
    default:
      return null;
  }
}

function docTypeLabel(docType: DocumentType053): string {
  switch (docType) {
    case 'PAYMENT_FORMAL_NOTICE':
      return t('Mise en demeure de payer');
    case 'TERMINATION_REQUEST_LETTER':
      return t('Demande de résiliation');
    case 'PAYMENT_PLAN_AGREEMENT':
      return t('Protocole d’échéancier');
    case 'VACATE_COMMITMENT':
      return t('Engagement de libération');
    case 'LEGAL_TRANSMITTAL_SLIP':
      return t('Bordereau de transmission');
    case 'LEGAL_CASE_FOLLOWUP_SHEET':
      return t('Fiche de suivi du dossier');
    case 'EXIT_FINAL_STATEMENT':
      return t('Décompte de sortie');
    default:
      return t('Générer le document');
  }
}

// ---------- Champs de données des étapes (schémas stricts côté API) ----------

type FieldKind = 'date' | 'number' | 'money' | 'text' | 'select';

type FieldDef = {
  name: string;
  label: string;
  kind: FieldKind;
  required?: boolean;
  help?: string;
  min?: number;
  max?: number;
  options?: Array<{ value: string; label: string }>;
};

function fieldsFor(code: string): FieldDef[] | null {
  switch (code) {
    case 'COMMAND_TO_VACATE':
      return [
        { name: 'servedOn', label: t('Date de signification du commandement'), kind: 'date', required: true },
        {
          name: 'vacateBy',
          label: t('Libération au plus tôt le'),
          kind: 'date',
          help: t('La libération ne peut pas être datée à moins de 8 jours après la signification')
        }
      ];
    case 'GRACE_PERIOD':
      return [
        {
          name: 'months',
          label: t('Durée accordée (mois)'),
          kind: 'number',
          required: true,
          min: 1,
          max: 3,
          help: t('3 mois au plus')
        },
        { name: 'startOn', label: t('Début du délai'), kind: 'date' },
        { name: 'until', label: t('Jusqu’au'), kind: 'date' }
      ];
    case 'FORMAL_NOTICE':
      return [
        { name: 'sentOn', label: t('Envoyée le'), kind: 'date' },
        { name: 'receivedOn', label: t('Reçue le'), kind: 'date' },
        { name: 'claimedAmount', label: t('Montant réclamé'), kind: 'money' }
      ];
    case 'DECISION':
      return [
        { name: 'decidedOn', label: t('Date de la décision'), kind: 'date', required: true },
        {
          name: 'result',
          label: t('Résultat'),
          kind: 'select',
          required: true,
          options: [
            { value: 'EVICTION_ORDERED', label: t('Expulsion ordonnée') },
            { value: 'DELAY_GRANTED', label: t('Délai accordé') },
            { value: 'REJECTED', label: t('Demande rejetée') }
          ]
        },
        { name: 'appealFiledOn', label: t('Appel formé le'), kind: 'date' }
      ];
    case 'VACATING_OR_EVICTION':
      return [
        {
          name: 'mode',
          label: t('Mode'),
          kind: 'select',
          required: true,
          options: [
            { value: 'VOLUNTARY_DEPARTURE', label: t('Départ volontaire') },
            { value: 'EVICTION', label: t('Expulsion exécutée par le commissaire de justice') }
          ]
        },
        { name: 'executedOn', label: t('Date d’exécution'), kind: 'date', required: true },
        { name: 'reportOn', label: t('Date du procès-verbal'), kind: 'date' },
        { name: 'operationsEndedOn', label: t('Fin des opérations le'), kind: 'date' }
      ];
    default:
      return null;
  }
}

function dataKeyLabel(key: string): string {
  switch (key) {
    case 'servedOn':
      return t('Signifié le');
    case 'vacateBy':
      return t('Libération au plus tôt le');
    case 'months':
      return t('Durée (mois)');
    case 'startOn':
      return t('Début');
    case 'until':
      return t('Jusqu’au');
    case 'sentOn':
      return t('Envoyée le');
    case 'receivedOn':
      return t('Reçue le');
    case 'claimedAmount':
      return t('Montant réclamé');
    case 'decidedOn':
      return t('Décision du');
    case 'result':
      return t('Résultat');
    case 'appealFiledOn':
      return t('Appel formé le');
    case 'mode':
      return t('Mode');
    case 'executedOn':
      return t('Exécuté le');
    case 'reportOn':
      return t('Procès-verbal du');
    case 'operationsEndedOn':
      return t('Fin des opérations le');
    default:
      return key;
  }
}

function dataValueLabel(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDay(value);
  if (key === 'result') {
    if (value === 'EVICTION_ORDERED') return t('Expulsion ordonnée');
    if (value === 'DELAY_GRANTED') return t('Délai accordé');
    if (value === 'REJECTED') return t('Demande rejetée');
  }
  if (key === 'mode') {
    if (value === 'VOLUNTARY_DEPARTURE') return t('Départ volontaire');
    if (value === 'EVICTION') return t('Expulsion exécutée par le commissaire de justice');
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

type FormValues = Record<string, unknown> & { note?: string; json?: string };

/** Construit le corps `data` : seules les clés renseignées partent (schémas stricts). */
function buildData(fields: FieldDef[] | null, values: FormValues): Record<string, unknown> | undefined | 'invalid' {
  if (fields) {
    const data: Record<string, unknown> = {};
    for (const f of fields) {
      const raw = values[f.name];
      if (raw === undefined || raw === null || raw === '') continue;
      data[f.name] = typeof raw === 'string' ? raw.trim() : raw;
    }
    return Object.keys(data).length > 0 ? data : undefined;
  }
  const text = typeof values.json === 'string' ? values.json.trim() : '';
  if (!text) return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return 'invalid';
    return Object.keys(parsed as object).length > 0 ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return 'invalid';
  }
}

// ---------- Modale de saisie ----------

type EditTarget = { step: LegalCaseStep; status: StepStatus };

const StepEditModal: React.FC<{
  tenantId: string;
  legalCaseId: string;
  target: EditTarget | null;
  onClose: () => void;
  onSaved: (next: LegalCaseDetail) => void;
}> = ({ tenantId, legalCaseId, target, onClose, onSaved }) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const step = target?.step ?? null;
  const fields = step ? fieldsFor(step.code) : null;
  const watched = Form.useWatch([], form) as FormValues | undefined;

  const initial = useMemo<FormValues>(() => {
    if (!step) return {};
    const base: FormValues = { note: step.note ?? '' };
    if (fields) {
      for (const f of fields) {
        const v = step.data?.[f.name];
        if (v !== undefined && v !== null) base[f.name] = v;
      }
    } else {
      base.json = step.data && Object.keys(step.data).length > 0 ? JSON.stringify(step.data, null, 2) : '';
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recalculé à l'ouverture sur une autre étape
  }, [step?.id, target?.status]);

  // Avertissement non bloquant : libération datée à moins de 8 jours de la signification.
  const earlyVacate = (() => {
    if (step?.code !== 'COMMAND_TO_VACATE') return false;
    const served = typeof watched?.servedOn === 'string' ? dayjs(watched.servedOn) : null;
    const vacate = typeof watched?.vacateBy === 'string' ? dayjs(watched.vacateBy) : null;
    return Boolean(served?.isValid() && vacate?.isValid() && vacate.diff(served, 'day') < 8);
  })();

  const handleFinish = async (values: FormValues) => {
    if (!target || !step) return;
    const data = buildData(fields, values);
    if (data === 'invalid') {
      setError(t('Saisissez un objet JSON valide, par exemple {"clé": "valeur"}.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const note = typeof values.note === 'string' && values.note.trim() ? values.note.trim() : undefined;
      const next = await updateLegalCaseStep(tenantId, legalCaseId, step.code, {
        status: target.status,
        ...(note !== undefined ? { note } : {}),
        ...(data !== undefined ? { data } : {})
      });
      message.success(t('Étape mise à jour.'));
      onSaved(next);
    } catch (e) {
      setError(legalErrorMessage(e, t("Une erreur est survenue lors de la mise à jour de l'étape.")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={target !== null}
      title={step ? step.label : ''}
      onCancel={() => !saving && onClose()}
      onOk={() => form.submit()}
      okText={target?.status === 'DONE' && step?.status !== 'DONE' ? t('Marquer fait') : t('Enregistrer')}
      cancelText={t('Annuler')}
      confirmLoading={saving}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<FormValues> form={form} layout="vertical" preserve={false} initialValues={initial} onFinish={handleFinish}>
        {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
        {earlyVacate && (
          <Alert
            type="warning"
            showIcon
            message={t('La libération ne peut pas être datée à moins de 8 jours après la signification')}
            style={{ marginBottom: 16 }}
          />
        )}
        {fields?.map(f => (
          <Form.Item
            key={f.name}
            name={f.name}
            label={f.label}
            extra={f.help}
            rules={[
              ...(f.required ? [{ required: true, message: t('Ce champ est obligatoire.') }] : []),
              ...(f.kind === 'money'
                ? [{ pattern: /^\d+([.,]\d{1,2})?$/, message: t('Montant attendu (ex. 150000 ou 150000.50).') }]
                : [])
            ]}
            normalize={
              f.kind === 'money' ? (v: unknown) => (typeof v === 'string' ? v.replace(',', '.') : v) : undefined
            }
          >
            {f.kind === 'date' ? (
              <Input type="date" />
            ) : f.kind === 'number' ? (
              <InputNumber min={f.min} max={f.max} precision={0} style={{ width: '100%' }} />
            ) : f.kind === 'select' ? (
              <Select options={f.options} allowClear={!f.required} />
            ) : (
              <Input inputMode={f.kind === 'money' ? 'decimal' : undefined} />
            )}
          </Form.Item>
        ))}
        {!fields && (
          <Form.Item
            name="json"
            label={t('Données de l’étape (JSON)')}
            extra={t('Facultatif. Un objet clé/valeur, par exemple {"sentOn": "2026-12-01"}.')}
          >
            <TextArea rows={5} dir="ltr" spellCheck={false} />
          </Form.Item>
        )}
        <Form.Item name="note" label={t('Note')} rules={[{ max: 2000, message: t('2000 caractères au maximum.') }]}>
          <TextArea rows={3} maxLength={2000} />
        </Form.Item>
      </Form>
    </Modal>
  );
};

// ---------- Pièces d'une étape ----------

const StepDocuments: React.FC<{ tenantId: string; leaseId: string; documents: DocumentRef[] }> = ({
  tenantId,
  leaseId,
  documents
}) => {
  const { message } = App.useApp();
  const [busyId, setBusyId] = useState<string | null>(null);

  const download = async (doc: DocumentRef) => {
    setBusyId(doc.id);
    try {
      const blob = await downloadLeaseAttachment(tenantId, leaseId, doc.id);
      saveBlob(blob, doc.originalFilename ?? doc.title ?? 'document');
    } catch (e) {
      message.error(
        writeErrorMessage(
          e,
          t('Une erreur est survenue lors du téléchargement de la pièce.'),
          t("Vous n'avez pas le droit de télécharger cette pièce.")
        )
      );
    } finally {
      setBusyId(null);
    }
  };

  if (documents.length === 0) return null;
  return (
    <ul style={{ margin: 0, paddingInlineStart: 20 }}>
      {documents.map(doc => (
        <li key={doc.id}>
          <Space size="small" wrap>
            <Text>{doc.title ?? doc.originalFilename ?? t('Pièce')}</Text>
            <Text type="secondary">{formatDay(doc.documentDate ?? doc.createdAt)}</Text>
            <Button size="small" type="link" loading={busyId === doc.id} onClick={() => void download(doc)}>
              {t('Télécharger')}
            </Button>
          </Space>
        </li>
      ))}
    </ul>
  );
};

// ---------- Panneau ----------

export const LegalStepPanel: React.FC<LegalStepPanelProps> = ({ tenantId, legalCase, readOnly, onChanged }) => {
  const [target, setTarget] = useState<EditTarget | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploadStepCode, setUploadStepCode] = useState<string | null>(null);

  const steps = useMemo(() => [...legalCase.steps].sort((a, b) => a.position - b.position), [legalCase.steps]);

  const quickChange = async (step: LegalCaseStep, status: StepStatus) => {
    setBusyCode(step.code);
    setError(null);
    try {
      onChanged(await updateLegalCaseStep(tenantId, legalCase.id, step.code, { status }));
    } catch (e) {
      setError(legalErrorMessage(e, t("Une erreur est survenue lors de la mise à jour de l'étape.")));
    } finally {
      setBusyCode(null);
    }
  };

  const refresh = async () => {
    try {
      onChanged(await getLegalCase(tenantId, legalCase.id));
    } catch {
      // La pièce est générée ; le prochain rechargement l'affichera.
    }
  };

  return (
    <section aria-label={t('Étapes de la procédure')}>
      {error && (
        <Alert
          type="error"
          showIcon
          closable
          message={error}
          onClose={() => setError(null)}
          style={{ marginBottom: 12 }}
        />
      )}
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        {steps.map(step => {
          const fields = fieldsFor(step.code);
          const dataEntries = Object.entries(step.data ?? {});
          const isCurrent = legalCase.currentStepCode === step.code && legalCase.status === 'OPEN';
          const canAct = !readOnly;
          const busy = busyCode === step.code;
          return (
            <Card
              key={step.id}
              size="small"
              data-testid={`legal-step-${step.code}`}
              style={isCurrent ? { borderColor: 'var(--color-primary)' } : undefined}
              title={
                <Space size="small" wrap>
                  <Text strong>{`${step.position}. ${step.label}`}</Text>
                  <StatusTag status={step.status} tone={stepTone(step.status)} label={stepStatusLabel(step.status)} />
                  <Tag>{phaseLabel(step.phase)}</Tag>
                  {step.optional && <Tag>{t('Facultative')}</Tag>}
                </Space>
              }
            >
              <Space direction="vertical" size={6} style={{ width: '100%' }}>
                {step.legalRef && (
                  <Text type="secondary">
                    {t('Base légale')} : {step.legalRef}
                  </Text>
                )}
                {step.dueDate && (
                  <Text>
                    {t('Échéance')} : {formatDay(step.dueDate)}
                  </Text>
                )}
                {step.doneAt && (
                  <Text type="secondary">
                    {t('Fait le')} {formatDay(step.doneAt)}
                    {step.doneBy?.fullName ? ` · ${step.doneBy.fullName}` : ''}
                  </Text>
                )}
                {step.note && <Text>{step.note}</Text>}
                {dataEntries.length > 0 && (
                  <Text type="secondary">
                    {dataEntries.map(([k, v]) => `${dataKeyLabel(k)} : ${dataValueLabel(k, v)}`).join(' · ')}
                  </Text>
                )}
                <StepDocuments tenantId={tenantId} leaseId={legalCase.lease.id} documents={step.documents} />

                {(canAct || step.suggestedDocTypes.length > 0) && (
                  <Space size="small" wrap>
                    {canAct && step.status === 'TODO' && (
                      <Button size="small" loading={busy} onClick={() => void quickChange(step, 'IN_PROGRESS')}>
                        {t('Démarrer')}
                      </Button>
                    )}
                    {canAct && (step.status === 'TODO' || step.status === 'IN_PROGRESS') && (
                      <Button size="small" type="primary" onClick={() => setTarget({ step, status: 'DONE' })}>
                        {t('Marquer fait')}
                      </Button>
                    )}
                    {canAct && (step.status === 'IN_PROGRESS' || step.status === 'DONE') && (
                      <Button size="small" onClick={() => setTarget({ step, status: step.status })}>
                        {fields ? t('Saisir les données') : t('Modifier la note et les données')}
                      </Button>
                    )}
                    {canAct && step.optional && (step.status === 'TODO' || step.status === 'IN_PROGRESS') && (
                      <Popconfirm
                        title={t('Marquer cette étape sans objet ?')}
                        okText={t('Sans objet')}
                        cancelText={t('Annuler')}
                        onConfirm={() => quickChange(step, 'NOT_APPLICABLE')}
                      >
                        <Button size="small" loading={busy}>
                          {t('Sans objet')}
                        </Button>
                      </Popconfirm>
                    )}
                    {canAct && (
                      <Button size="small" onClick={() => setUploadStepCode(step.code)}>
                        {t('Ajouter une pièce')}
                      </Button>
                    )}
                    {step.suggestedDocTypes.map(docType => {
                      const source = legalStepDocSource(docType, legalCase);
                      if (!source) return null;
                      return (
                        <GenerateLeaseDocumentButton
                          key={docType}
                          tenantId={tenantId}
                          leaseId={legalCase.lease.id}
                          docType={docType}
                          source={source}
                          legalCaseStepId={step.id}
                          label={docTypeLabel(docType)}
                          disabled={readOnly}
                          onGenerated={() => void refresh()}
                        />
                      );
                    })}
                  </Space>
                )}
              </Space>
            </Card>
          );
        })}
      </Space>

      <AttachmentUploadModal
        open={uploadStepCode !== null}
        tenantId={tenantId}
        leaseId={legalCase.lease.id}
        context={{ legalCaseId: legalCase.id, legalCaseStepCode: uploadStepCode ?? undefined }}
        onClose={() => setUploadStepCode(null)}
        onUploaded={() => {
          setUploadStepCode(null);
          void refresh();
        }}
      />

      <StepEditModal
        tenantId={tenantId}
        legalCaseId={legalCase.id}
        target={target}
        onClose={() => setTarget(null)}
        onSaved={next => {
          setTarget(null);
          onChanged(next);
        }}
      />
    </section>
  );
};

export default LegalStepPanel;
