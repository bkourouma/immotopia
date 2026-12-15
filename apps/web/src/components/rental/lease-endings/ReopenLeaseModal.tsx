import React, { useEffect, useState } from 'react';
import { Alert, App, Input, Modal, Space, Typography } from 'antd';
import { reopenLease } from '../../../services/lease-archive-service';
import { writeErrorMessage } from '../../../utils/error-handler';
import { t } from '../../../i18n/t';

const { Text } = Typography;

export const REOPEN_REASON_MIN = 10;
export const REOPEN_REASON_MAX = 1000;

export interface ReopenLeaseModalProps {
  open: boolean;
  tenantId: string;
  leaseId: string;
  onClose: () => void;
  onDone: () => void;
}

export const ReopenLeaseModal: React.FC<ReopenLeaseModalProps> = ({ open, tenantId, leaseId, onClose, onDone }) => {
  const { message } = App.useApp();
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setReason('');
      setTouched(false);
      setSubmitError(null);
    }
  }, [open]);

  const length = reason.trim().length;
  const tooShort = length < REOPEN_REASON_MIN;
  const validationError =
    touched && tooShort ? t('Le motif doit contenir au moins {{n}} caractères.', { n: REOPEN_REASON_MIN }) : null;

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleOk = async () => {
    setTouched(true);
    if (tooShort) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await reopenLease(tenantId, leaseId, { reason: reason.trim() });
      message.success(t('Le bail est rouvert.'));
      onDone();
    } catch (error) {
      setSubmitError(
        writeErrorMessage(
          error,
          t('Une erreur est survenue lors de la réouverture du bail.'),
          t('Seul un administrateur peut rouvrir un bail clos.')
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('Rouvrir le bail')}
      onCancel={handleClose}
      onOk={() => void handleOk()}
      okText={t('Rouvrir le bail')}
      cancelText={t('Annuler')}
      confirmLoading={submitting}
      destroyOnHidden
      maskClosable={false}
    >
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Alert type="warning" showIcon message={t("La réouverture est tracée au journal d'audit.")} />
        <div>
          <label htmlFor="reopen-lease-reason">
            <Text strong>{t('Motif de la réouverture')}</Text>
          </label>
          <Input.TextArea
            id="reopen-lease-reason"
            rows={4}
            maxLength={REOPEN_REASON_MAX}
            showCount
            value={reason}
            status={validationError ? 'error' : undefined}
            onChange={event => setReason(event.target.value)}
            onBlur={() => setTouched(true)}
            disabled={submitting}
            aria-required="true"
            aria-invalid={validationError ? true : undefined}
          />
          {validationError && (
            <div role="alert">
              <Text type="danger">{validationError}</Text>
            </div>
          )}
        </div>
        {submitError && (
          <Alert type="error" showIcon closable message={submitError} onClose={() => setSubmitError(null)} />
        )}
      </Space>
    </Modal>
  );
};

export default ReopenLeaseModal;
