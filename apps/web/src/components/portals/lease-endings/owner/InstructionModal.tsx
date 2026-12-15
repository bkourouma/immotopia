import React, { useState } from 'react';
import { Alert, Input, Modal, Radio, Space, Typography } from 'antd';
import {
  sendOwnerInstruction,
  type OwnerInstructionInput,
  type OwnerLeaseEnding
} from '../../../../services/portal-lease-ending-service';
import { t } from '../../../../i18n/t';
import { instructionLabel } from './labels';
import { apiMessage, apiStatus } from './api-error';

const CHOICES: Array<OwnerInstructionInput['value']> = ['RENEW', 'REPOSSESS', 'AGENCY_DECIDES'];
const NOTE_MAX = 1000;

export interface InstructionModalProps {
  lease: OwnerLeaseEnding;
  onClose: () => void;
  onSent: (updated: OwnerLeaseEnding) => void;
}

/** Instructions du propriétaire pour le terme d'un bail : trois choix explicites, aucun par défaut. */
export const InstructionModal: React.FC<InstructionModalProps> = ({ lease, onClose, onSent }) => {
  const [value, setValue] = useState<OwnerInstructionInput['value'] | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!value || sending) return;
    setSending(true);
    setError(null);
    try {
      const trimmed = note.trim();
      const updated = await sendOwnerInstruction(lease.leaseId, { value, note: trimmed ? trimmed : null });
      onSent(updated);
    } catch (e) {
      setError(
        apiStatus(e) === 409
          ? t('Une instruction a déjà été donnée pour ce terme. Actualisez la page pour la consulter.')
          : apiMessage(e, t('Envoi impossible. Veuillez réessayer.'))
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open
      title={t('Mes instructions pour le bail {{n}}', { n: lease.leaseNumber })}
      onCancel={sending ? undefined : onClose}
      closable={!sending}
      maskClosable={false}
      okText={t('Envoyer mes instructions')}
      cancelText={t('Annuler')}
      onOk={submit}
      okButtonProps={{ disabled: !value || sending, loading: sending }}
      cancelButtonProps={{ disabled: sending }}
    >
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        <Typography.Text type="secondary">
          {t('Que souhaitez-vous faire à l’échéance de ce bail ? Votre choix sera transmis à l’agence.')}
        </Typography.Text>
        <Radio.Group value={value} onChange={e => setValue(e.target.value)} disabled={sending}>
          <Space orientation="vertical">
            {CHOICES.map(choice => (
              <Radio key={choice} value={choice}>
                {instructionLabel(choice)}
              </Radio>
            ))}
          </Space>
        </Radio.Group>
        <div>
          <label htmlFor="owner-instruction-note">{t('Note (facultative)')}</label>
          <Input.TextArea
            id="owner-instruction-note"
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            showCount
            rows={3}
            disabled={sending}
          />
        </div>
        {error && <Alert type="error" showIcon message={error} role="alert" />}
      </Space>
    </Modal>
  );
};
