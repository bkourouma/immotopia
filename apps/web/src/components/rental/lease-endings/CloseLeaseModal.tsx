import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Checkbox, Input, Modal, Space, Spin, Typography } from 'antd';
import { MoneyValue } from '../../primitives';
import {
  closeLease,
  getLeaseClosureCheck,
  type ClosureBlocker,
  type ClosureCheck
} from '../../../services/lease-archive-service';
import { isPermissionDenied, writeErrorMessage } from '../../../utils/error-handler';
import { t } from '../../../i18n/t';

const { Text } = Typography;

/** Plafond de la note de clôture (même limite que l'API). */
export const CLOSE_NOTE_MAX = 1000;

export interface CloseLeaseModalProps {
  open: boolean;
  tenantId: string;
  leaseId: string;
  /** Devise du bail, pour afficher le solde. */
  currency?: string;
  onClose: () => void;
  onDone: () => void;
}

function isNotClosable(error: unknown): boolean {
  const response = (error as { response?: { status?: number; data?: { code?: unknown } } } | null)?.response;
  return response?.status === 409 && response.data?.code === 'LEASE_NOT_CLOSABLE';
}

/** Messages de la liste `errors` d'une réponse 409 (repli si la relecture des blocages échoue). */
function conflictMessages(error: unknown): string[] {
  const errors = (error as { response?: { data?: { errors?: unknown } } } | null)?.response?.data?.errors;
  if (!Array.isArray(errors)) return [];
  return errors
    .map(e => (typeof e === 'object' && e !== null ? (e as { message?: unknown }).message : undefined))
    .filter((m): m is string => typeof m === 'string' && m.length > 0);
}

export const CloseLeaseModal: React.FC<CloseLeaseModalProps> = ({
  open,
  tenantId,
  leaseId,
  currency,
  onClose,
  onDone
}) => {
  const { message } = App.useApp();
  const [check, setCheck] = useState<ClosureCheck | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [archive, setArchive] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fallbackBlockers, setFallbackBlockers] = useState<string[]>([]);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const current = ++seq.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await getLeaseClosureCheck(tenantId, leaseId);
      if (current !== seq.current) return;
      setCheck(result);
      setFallbackBlockers([]);
    } catch (error) {
      if (current !== seq.current) return;
      setCheck(null);
      setLoadError(
        isPermissionDenied(error)
          ? t("Vous n'avez pas le droit de clore ce bail.")
          : t('Impossible de vérifier si le bail peut être clos.')
      );
    } finally {
      if (current === seq.current) setLoading(false);
    }
  }, [tenantId, leaseId]);

  useEffect(() => {
    if (!open) return undefined;
    setNote('');
    setArchive(true);
    setSubmitError(null);
    setFallbackBlockers([]);
    void load();
    return () => {
      seq.current += 1;
    };
  }, [open, load]);

  const handleClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleOk = async () => {
    if (!check?.closable) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const trimmed = note.trim();
      await closeLease(tenantId, leaseId, { note: trimmed ? trimmed : null, archive });
      message.success(t('Le bail est clos.'));
      onDone();
    } catch (error) {
      if (isNotClosable(error)) {
        setFallbackBlockers(conflictMessages(error));
        await load();
      } else {
        setSubmitError(
          writeErrorMessage(
            error,
            t('Une erreur est survenue lors de la clôture du bail.'),
            t("Vous n'avez pas le droit de clore ce bail.")
          )
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const blockers: ClosureBlocker[] = check?.blockers ?? [];
  const blockerMessages =
    blockers.length > 0 ? blockers.map(b => b.message) : check && !check.closable ? fallbackBlockers : [];

  return (
    <Modal
      open={open}
      title={t('Clore le bail')}
      onCancel={handleClose}
      onOk={() => void handleOk()}
      okText={t('Clore le bail')}
      cancelText={t('Annuler')}
      okButtonProps={{ disabled: !check?.closable || loading }}
      confirmLoading={submitting}
      destroyOnHidden
      maskClosable={false}
    >
      {loading && !check ? (
        <div style={{ textAlign: 'center', padding: 24 }}>
          <Spin />
        </div>
      ) : loadError ? (
        <Alert
          type="error"
          showIcon
          message={loadError}
          action={
            <a
              role="button"
              tabIndex={0}
              onClick={() => void load()}
              onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') void load();
              }}
            >
              {t('Réessayer')}
            </a>
          }
        />
      ) : check ? (
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          {check.closable ? (
            <Alert type="success" showIcon message={t('Le bail peut être clos.')} />
          ) : (
            <Alert
              type="warning"
              showIcon
              message={t('Le bail ne peut pas encore être clos.')}
              description={
                blockerMessages.length > 0 ? (
                  <ul style={{ margin: 0, paddingInlineStart: 20 }} aria-label={t('Blocages')}>
                    {blockerMessages.map((text, index) => (
                      <li key={`${index}-${text}`}>{text}</li>
                    ))}
                  </ul>
                ) : undefined
              }
            />
          )}
          <div>
            <Text type="secondary">{t('Solde du bail')} : </Text>
            <Text strong>
              <MoneyValue value={check.balance} currency={currency} fractionDigits={2} />
            </Text>
            {check.irrecoverable && (
              <div>
                <Text type="warning">{t('Créance déclarée irrécouvrable')}</Text>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="close-lease-note">
              <Text strong>{t('Note (facultative)')}</Text>
            </label>
            <Input.TextArea
              id="close-lease-note"
              rows={3}
              maxLength={CLOSE_NOTE_MAX}
              showCount
              value={note}
              onChange={event => setNote(event.target.value)}
              disabled={submitting}
            />
          </div>
          <Checkbox checked={archive} onChange={event => setArchive(event.target.checked)} disabled={submitting}>
            {t('Archiver aussi le bail')}
          </Checkbox>
          <Text type="secondary">{t('Une fois clos, le bail passe en lecture seule.')}</Text>
          {submitError && (
            <Alert type="error" showIcon closable message={submitError} onClose={() => setSubmitError(null)} />
          )}
        </Space>
      ) : null}
    </Modal>
  );
};

export default CloseLeaseModal;
