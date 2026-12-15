import React, { useState } from 'react';
import { Alert, Checkbox, Input, Modal, Space, Typography } from 'antd';
import {
  grantOwnerConsent,
  type OwnerLegalCase,
  type OwnerLegalCaseDetail
} from '../../../../services/portal-lease-ending-service';
import { t } from '../../../../i18n/t';
import { apiMessage, apiStatus } from './api-error';

const NOTE_MAX = 1000;

export interface ConsentModalProps {
  caseId: OwnerLegalCaseDetail['id'];
  decision: 'GRANTED' | 'REFUSED';
  onClose: () => void;
  onDone: (updated: OwnerLegalCase) => void;
}

/** Confirmation de la décision du propriétaire : rien n'est envoyé avant la case cochée. */
export const ConsentModal: React.FC<ConsentModalProps> = ({ caseId, decision, onClose, onDone }) => {
  const [note, setNote] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const granting = decision === 'GRANTED';

  const submit = async () => {
    if (!confirmed || sending) return;
    setSending(true);
    setError(null);
    try {
      const trimmed = note.trim();
      const updated = await grantOwnerConsent(caseId, { decision, note: trimmed ? trimmed : null, confirm: true });
      onDone(updated);
    } catch (e) {
      // Un dossier ou un bail clos porte son propre code : le message du serveur le dit mieux que
      // « une décision a déjà été enregistrée ».
      const code = (e as { response?: { data?: { code?: unknown } } })?.response?.data?.code;
      const closed = code === 'LEGAL_CASE_CLOSED' || code === 'LEASE_CLOSED';
      setError(
        apiStatus(e) === 409 && !closed
          ? t('Une décision a déjà été enregistrée pour cette procédure. Actualisez la page pour la consulter.')
          : apiMessage(e, t('Envoi impossible. Veuillez réessayer.'))
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      open
      title={granting ? t('Donner mon accord') : t('Refuser la poursuite de la procédure')}
      onCancel={sending ? undefined : onClose}
      closable={!sending}
      maskClosable={false}
      okText={granting ? t('Confirmer mon accord') : t('Confirmer mon refus')}
      cancelText={t('Annuler')}
      onOk={submit}
      okButtonProps={{ disabled: !confirmed || sending, loading: sending, danger: !granting }}
      cancelButtonProps={{ disabled: sending }}
    >
      <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
        <Typography.Text>
          {granting
            ? t('Votre accord permet à l’agence de poursuivre la procédure devant le tribunal.')
            : t('En refusant, l’agence ne poursuivra pas la procédure devant le tribunal.')}
        </Typography.Text>
        <div>
          <label htmlFor="owner-consent-note">{t('Note (facultative)')}</label>
          <Input.TextArea
            id="owner-consent-note"
            value={note}
            onChange={e => setNote(e.target.value)}
            maxLength={NOTE_MAX}
            showCount
            rows={3}
            disabled={sending}
          />
        </div>
        <Checkbox checked={confirmed} onChange={e => setConfirmed(e.target.checked)} disabled={sending}>
          {t('Je confirme ma décision')}
        </Checkbox>
        {error && <Alert type="error" showIcon message={error} role="alert" />}
      </Space>
    </Modal>
  );
};
