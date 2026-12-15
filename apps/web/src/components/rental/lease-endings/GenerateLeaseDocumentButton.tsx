import React, { useEffect, useState } from 'react';
import { Alert, App, Button, Form, Input, InputNumber, Modal, Select } from 'antd';
import {
  generateLeaseEndingDocument,
  type GenerateLeaseEndingDocumentBody,
  type GenerateLeaseEndingDocumentExtra,
  type GenerateLeaseEndingDocumentResult
} from '../../../services/lease-ending-documents-service';
import {
  listLeaseAttachments,
  type DocumentRef,
  type DocumentType053
} from '../../../services/lease-attachments-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { t } from '../../../i18n/t';

const { TextArea } = Input;

export interface GenerateLeaseDocumentButtonProps {
  tenantId: string;
  leaseId: string;
  docType: DocumentType053;
  source?: {
    noticeId?: string;
    exitId?: string;
    legalCaseId?: string;
    paymentPlanId?: string;
    leaseEventId?: string;
  };
  /** Étape de procédure que le document accompagne (une étape du dossier de contentieux du bail). */
  legalCaseStepId?: string;
  label?: string;
  disabled?: boolean;
  onGenerated?: (result: GenerateLeaseEndingDocumentResult) => void;
}

/** Modèles à faire relire par un juriste (contracts.md §5.2 : modèles 5, 6, 14, 15, 16, 17). */
const REVIEW_REQUIRED: ReadonlySet<DocumentType053> = new Set<DocumentType053>([
  'LANDLORD_REPOSSESSION_NOTICE',
  'NON_RENEWAL_NOTICE',
  'PAYMENT_FORMAL_NOTICE',
  'TERMINATION_REQUEST_LETTER',
  'PAYMENT_PLAN_AGREEMENT',
  'VACATE_COMMITMENT'
]);

/** Types dont la génération demande des champs `extra`. */
const EXTRA_TYPES: ReadonlySet<DocumentType053> = new Set<DocumentType053>([
  'EXIT_INSPECTION_CONVOCATION',
  'PAYMENT_FORMAL_NOTICE',
  'LEGAL_TRANSMITTAL_SLIP',
  'RENEWAL_PROPOSAL',
  'VACATE_COMMITMENT'
]);

export function isReviewRequired(docType: DocumentType053): boolean {
  return REVIEW_REQUIRED.has(docType);
}

type FormValues = {
  meetingAt?: string;
  meetingPlace?: string;
  documentsToBring?: string;
  paymentDeadlineDays?: number | null;
  attachmentIds?: string[];
  recipientPartnerId?: string;
  proposedRent?: string;
  proposedTermMonths?: number | null;
  vacateBy?: string;
};

function buildExtra(docType: DocumentType053, v: FormValues): GenerateLeaseEndingDocumentExtra | undefined {
  const clean = (s?: string) => (s && s.trim() ? s.trim() : undefined);
  switch (docType) {
    case 'EXIT_INSPECTION_CONVOCATION':
      return {
        meetingAt: v.meetingAt ? new Date(v.meetingAt).toISOString() : undefined,
        meetingPlace: clean(v.meetingPlace),
        documentsToBring: clean(v.documentsToBring)
      };
    case 'PAYMENT_FORMAL_NOTICE':
      return v.paymentDeadlineDays != null ? { paymentDeadlineDays: v.paymentDeadlineDays } : undefined;
    case 'LEGAL_TRANSMITTAL_SLIP':
      return {
        attachmentIds: v.attachmentIds && v.attachmentIds.length > 0 ? v.attachmentIds : undefined,
        recipientPartnerId: clean(v.recipientPartnerId)
      };
    case 'RENEWAL_PROPOSAL':
      return {
        proposedRent: clean(v.proposedRent)?.replace(',', '.'),
        proposedTermMonths: v.proposedTermMonths ?? undefined
      };
    case 'VACATE_COMMITMENT':
      return { vacateBy: clean(v.vacateBy) };
    default:
      return undefined;
  }
}

const ExtraFields: React.FC<{ docType: DocumentType053; tenantId: string; leaseId: string }> = ({
  docType,
  tenantId,
  leaseId
}) => {
  const [attachments, setAttachments] = useState<DocumentRef[]>([]);

  useEffect(() => {
    if (docType !== 'LEGAL_TRANSMITTAL_SLIP') return;
    let active = true;
    listLeaseAttachments(tenantId, leaseId, { origin: 'ALL', limit: 100 })
      .then(r => active && setAttachments(r.data))
      .catch(() => active && setAttachments([]));
    return () => {
      active = false;
    };
  }, [docType, tenantId, leaseId]);

  switch (docType) {
    case 'EXIT_INSPECTION_CONVOCATION':
      return (
        <>
          <Form.Item
            name="meetingAt"
            label={t('Date et heure du rendez-vous')}
            rules={[{ required: true, message: t("Indiquez la date et l'heure du rendez-vous.") }]}
          >
            <Input type="datetime-local" />
          </Form.Item>
          <Form.Item
            name="meetingPlace"
            label={t('Lieu du rendez-vous')}
            rules={[{ max: 500, message: t('500 caractères au maximum.') }]}
          >
            <Input maxLength={500} />
          </Form.Item>
          <Form.Item
            name="documentsToBring"
            label={t('Documents à apporter')}
            rules={[{ max: 2000, message: t('2000 caractères au maximum.') }]}
          >
            <TextArea rows={3} maxLength={2000} />
          </Form.Item>
        </>
      );
    case 'PAYMENT_FORMAL_NOTICE':
      return (
        <Form.Item
          name="paymentDeadlineDays"
          label={t('Délai de paiement (jours)')}
          extra={t("Laissez vide pour appliquer le réglage de l'agence.")}
        >
          <InputNumber min={1} max={365} precision={0} style={{ width: '100%' }} />
        </Form.Item>
      );
    case 'LEGAL_TRANSMITTAL_SLIP':
      return (
        <>
          <Form.Item
            name="attachmentIds"
            label={t('Pièces à lister')}
            rules={[{ type: 'array', max: 100, message: t('100 pièces au maximum.') }]}
          >
            <Select
              mode="multiple"
              optionFilterProp="label"
              placeholder={t('Choisir des pièces du bail')}
              options={attachments.map(a => ({
                value: a.id,
                label: a.title ?? a.originalFilename ?? a.documentNumber ?? a.id
              }))}
            />
          </Form.Item>
          <Form.Item name="recipientPartnerId" label={t('Identifiant du destinataire')}>
            <Input />
          </Form.Item>
        </>
      );
    case 'RENEWAL_PROPOSAL':
      return (
        <>
          <Form.Item
            name="proposedRent"
            label={t('Loyer proposé')}
            rules={[
              { required: true, message: t('Indiquez le loyer proposé.') },
              { pattern: /^\d+([.,]\d{1,2})?$/, message: t('Montant invalide.') }
            ]}
          >
            <Input inputMode="decimal" />
          </Form.Item>
          <Form.Item
            name="proposedTermMonths"
            label={t('Durée proposée (mois)')}
            rules={[{ required: true, message: t('Indiquez la durée proposée.') }]}
          >
            <InputNumber min={1} max={600} precision={0} style={{ width: '100%' }} />
          </Form.Item>
        </>
      );
    case 'VACATE_COMMITMENT':
      return (
        <Form.Item
          name="vacateBy"
          label={t('Libération des lieux au plus tard le')}
          rules={[{ required: true, message: t('Indiquez la date de libération.') }]}
        >
          <Input type="date" />
        </Form.Item>
      );
    default:
      return null;
  }
};

export const GenerateLeaseDocumentButton: React.FC<GenerateLeaseDocumentButtonProps> = ({
  tenantId,
  leaseId,
  docType,
  source,
  legalCaseStepId,
  label,
  disabled,
  onGenerated
}) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const review = REVIEW_REQUIRED.has(docType);
  const needsModal = review || EXTRA_TYPES.has(docType);

  const run = async (values: FormValues) => {
    setBusy(true);
    setError(null);
    try {
      const body: GenerateLeaseEndingDocumentBody = {
        docType,
        leaseId,
        ...(source?.noticeId ? { noticeId: source.noticeId } : {}),
        ...(source?.exitId ? { exitId: source.exitId } : {}),
        ...(source?.legalCaseId ? { legalCaseId: source.legalCaseId } : {}),
        ...(source?.paymentPlanId ? { paymentPlanId: source.paymentPlanId } : {}),
        ...(source?.leaseEventId ? { leaseEventId: source.leaseEventId } : {}),
        ...(legalCaseStepId ? { legalCaseStepId } : {})
      };
      const extra = buildExtra(docType, values);
      if (extra) body.extra = extra;
      const result = await generateLeaseEndingDocument(tenantId, body);
      message.success(t('Document généré.'));
      setOpen(false);
      form.resetFields();
      onGenerated?.(result);
    } catch (e) {
      const response = (e as { response?: { status?: number; data?: { code?: string } } })?.response;
      if (response?.status === 501 || response?.data?.code === 'NOT_IMPLEMENTED') {
        // Squelette du lot 0 : pas une panne, la génération n'est simplement pas livrée.
        setOpen(false);
        message.info(t("Cette génération n'est pas encore disponible."));
      } else {
        const text = writeErrorMessage(
          e,
          t('Une erreur est survenue lors de la génération du document.'),
          t("Vous n'avez pas le droit de générer ce document.")
        );
        if (needsModal) setError(text);
        else message.error(text);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClick = () => {
    setError(null);
    if (needsModal) setOpen(true);
    else void run({});
  };

  return (
    <>
      <Button onClick={handleClick} disabled={disabled} loading={busy && !open}>
        {label ?? t('Générer le document')}
      </Button>
      {needsModal && (
        <Modal
          open={open}
          title={label ?? t('Générer le document')}
          onCancel={() => !busy && setOpen(false)}
          onOk={() => form.submit()}
          okText={t('Générer')}
          cancelText={t('Annuler')}
          confirmLoading={busy}
          destroyOnHidden
          maskClosable={false}
        >
          <Form<FormValues> form={form} layout="vertical" preserve={false} onFinish={run}>
            {review && (
              <Alert
                type="warning"
                showIcon
                message={t('Modèle à faire relire par un juriste avant diffusion.')}
                style={{ marginBottom: 16 }}
              />
            )}
            {error && <Alert type="error" showIcon message={error} style={{ marginBottom: 16 }} />}
            <ExtraFields docType={docType} tenantId={tenantId} leaseId={leaseId} />
          </Form>
        </Modal>
      )}
    </>
  );
};

export default GenerateLeaseDocumentButton;
