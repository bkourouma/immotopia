import React, { useEffect, useState } from 'react';
import { Alert, App, Checkbox, Form, Input, Modal, Select, Typography } from 'antd';
import {
  uploadLeaseAttachment,
  type AttachmentCategory,
  type DocumentRef,
  type UploadAttachmentPayload
} from '../../../services/lease-attachments-service';
import type { ExitStepCode } from '../../../services/lease-exit-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { t } from '../../../i18n/t';

const { TextArea } = Input;
const { Text } = Typography;

/** Rattachement d'une pièce à une procédure (spec 053, contracts.md §5.1). */
export type AttachmentContext = {
  noticeId?: string;
  exitId?: string;
  exitStepCode?: string;
  legalCaseId?: string;
  legalCaseStepCode?: string;
  paymentPlanId?: string;
};

export interface AttachmentUploadModalProps {
  open: boolean;
  tenantId: string;
  leaseId: string;
  context?: AttachmentContext;
  onClose: () => void;
  onUploaded: (doc: DocumentRef) => void;
}

/** 10 Mo, comme le middleware d'envoi de l'API. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  tif: 'image/tiff',
  tiff: 'image/tiff'
};

export const ATTACHMENT_ACCEPT = Object.keys(ALLOWED_TYPES)
  .map(ext => `.${ext}`)
  .join(',');

export const ATTACHMENT_CATEGORIES: AttachmentCategory[] = [
  'SERVED_ACT',
  'COURT_DECISION',
  'ACKNOWLEDGMENT_OF_RECEIPT',
  'PROOF_OF_DELIVERY',
  'INCOMING_LETTER',
  'PHOTO',
  'OWNER_CONSENT',
  'COST_RECEIPT',
  'SIGNED_COPY',
  'OTHER'
];

/** Libellé traduit d'une catégorie (résolu à chaque appel pour suivre la langue). */
export function attachmentCategoryLabel(category: AttachmentCategory | null | undefined): string {
  switch (category) {
    case 'SERVED_ACT':
      return t('Acte signifié');
    case 'COURT_DECISION':
      return t('Décision de justice');
    case 'ACKNOWLEDGMENT_OF_RECEIPT':
      return t('Accusé de réception');
    case 'PROOF_OF_DELIVERY':
      return t('Preuve de remise');
    case 'INCOMING_LETTER':
      return t('Courrier reçu');
    case 'PHOTO':
      return t('Photo');
    case 'OWNER_CONSENT':
      return t('Accord du propriétaire');
    case 'COST_RECEIPT':
      return t('Justificatif de frais');
    case 'SIGNED_COPY':
      return t('Copie signée');
    case 'OTHER':
      return t('Autre');
    default:
      return '—';
  }
}

/** Renvoie un message d'erreur si le fichier est refusé côté client, sinon null. */
export function validateAttachmentFile(file: File): string | null {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return t('Ce fichier dépasse la taille maximale de 10 Mo.');
  }
  if (file.size === 0) {
    return t('Ce fichier est vide.');
  }
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  const expectedMime = ALLOWED_TYPES[ext];
  const mimeOk = !file.type || Object.values(ALLOWED_TYPES).includes(file.type);
  if (!expectedMime || !mimeOk) {
    return t('Format refusé. Formats acceptés : PDF, DOC, DOCX, JPEG, PNG, TIFF.');
  }
  return null;
}

type FormValues = {
  category?: AttachmentCategory;
  title?: string;
  documentDate?: string;
  description?: string;
  visibleToTenant?: boolean;
  visibleToOwner?: boolean;
};

export const AttachmentUploadModal: React.FC<AttachmentUploadModalProps> = ({
  open,
  tenantId,
  leaseId,
  context,
  onClose,
  onUploaded
}) => {
  const { message } = App.useApp();
  const [form] = Form.useForm<FormValues>();
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setFile(null);
      setFileError(null);
      setSubmitError(null);
    }
  }, [open]);

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    setSubmitError(null);
    if (!picked) {
      setFile(null);
      setFileError(null);
      return;
    }
    const problem = validateAttachmentFile(picked);
    if (problem) {
      setFile(null);
      setFileError(problem);
      event.target.value = '';
      return;
    }
    setFile(picked);
    setFileError(null);
    // Titre proposé à partir du nom du fichier, modifiable.
    if (!form.getFieldValue('title')) {
      form.setFieldsValue({ title: picked.name.replace(/\.[^.]+$/, '').slice(0, 200) });
    }
  };

  const handleClose = () => {
    if (submitting) return;
    form.resetFields();
    onClose();
  };

  const handleFinish = async (values: FormValues) => {
    if (!file) {
      setFileError(t('Choisissez un fichier.'));
      return;
    }
    setSubmitError(null);
    setSubmitting(true);
    try {
      const payload: UploadAttachmentPayload = {
        category: values.category as AttachmentCategory,
        title: (values.title ?? '').trim(),
        documentDate: values.documentDate ? values.documentDate : null,
        description: values.description?.trim() ? values.description.trim() : null,
        visibleToTenant: Boolean(values.visibleToTenant),
        visibleToOwner: Boolean(values.visibleToOwner),
        ...(context?.noticeId ? { noticeId: context.noticeId } : {}),
        ...(context?.exitId ? { exitId: context.exitId } : {}),
        ...(context?.exitId && context.exitStepCode ? { exitStepCode: context.exitStepCode as ExitStepCode } : {}),
        ...(context?.legalCaseId ? { legalCaseId: context.legalCaseId } : {}),
        ...(context?.legalCaseId && context.legalCaseStepCode ? { legalCaseStepCode: context.legalCaseStepCode } : {}),
        ...(context?.paymentPlanId ? { paymentPlanId: context.paymentPlanId } : {})
      };
      const doc = await uploadLeaseAttachment(tenantId, leaseId, file, payload);
      message.success(t('Pièce déposée.'));
      form.resetFields();
      onUploaded(doc);
    } catch (error) {
      setSubmitError(
        writeErrorMessage(
          error,
          t('Une erreur est survenue lors du dépôt de la pièce.'),
          t("Vous n'avez pas le droit de déposer une pièce sur ce bail.")
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Déposer une pièce')}
      onCancel={handleClose}
      onOk={() => form.submit()}
      okText={t('Déposer')}
      cancelText={t('Annuler')}
      confirmLoading={submitting}
      destroyOnHidden
      maskClosable={false}
    >
      <Form<FormValues>
        form={form}
        layout="vertical"
        preserve={false}
        onFinish={handleFinish}
        initialValues={{ visibleToTenant: false, visibleToOwner: false }}
      >
        {submitError && (
          <Alert
            type="error"
            showIcon
            closable
            message={submitError}
            onClose={() => setSubmitError(null)}
            style={{ marginBottom: 16 }}
          />
        )}

        <Form.Item
          label={<label htmlFor="attachment-file">{t('Fichier')}</label>}
          validateStatus={fileError ? 'error' : undefined}
          help={fileError ?? t('PDF, DOC, DOCX, JPEG, PNG ou TIFF, 10 Mo au maximum.')}
          required
        >
          <input
            id="attachment-file"
            type="file"
            accept={ATTACHMENT_ACCEPT}
            onChange={handleFile}
            disabled={submitting}
          />
        </Form.Item>

        <Form.Item
          name="category"
          label={t('Catégorie')}
          rules={[{ required: true, message: t('Choisissez une catégorie.') }]}
        >
          <Select
            placeholder={t('Choisir une catégorie')}
            options={ATTACHMENT_CATEGORIES.map(value => ({ value, label: attachmentCategoryLabel(value) }))}
          />
        </Form.Item>

        <Form.Item
          name="title"
          label={t('Titre')}
          rules={[
            { required: true, whitespace: true, message: t('Saisissez un titre.') },
            { max: 200, message: t('200 caractères au maximum.') }
          ]}
        >
          <Input maxLength={200} />
        </Form.Item>

        <Form.Item name="documentDate" label={t('Date du document')}>
          <Input type="date" />
        </Form.Item>

        <Form.Item
          name="description"
          label={t('Description')}
          rules={[{ max: 2000, message: t('2000 caractères au maximum.') }]}
        >
          <TextArea rows={3} />
        </Form.Item>

        <Form.Item name="visibleToTenant" valuePropName="checked" style={{ marginBottom: 4 }}>
          <Checkbox>{t('Visible par le locataire')}</Checkbox>
        </Form.Item>
        <Form.Item name="visibleToOwner" valuePropName="checked" style={{ marginBottom: 4 }}>
          <Checkbox>{t('Visible par le propriétaire')}</Checkbox>
        </Form.Item>
        <Text type="secondary">
          {t("Les pièces d'une procédure ne doivent être partagées qu'en connaissance de cause.")}
        </Text>
      </Form>
    </Modal>
  );
};

export default AttachmentUploadModal;
