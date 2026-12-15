import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Input, Modal, Select, Typography } from 'antd';
import {
  listLegalPartners,
  openLegalCase,
  type LegalCaseDetail,
  type LegalCaseReason,
  type LegalCaseTrack,
  type LegalPartner,
  type LegalPartnerKind,
  type OpenLegalCaseInput
} from '../../../services/legal-cases-service';
import { NO_SELF_HELP_NOTICE, partnerKindLabel, reasonLabel, trackLabel } from './legal-case-labels';
import { handleApiError } from '../../../utils/error-handler';
import { t } from '../../../i18n/t';

const { Text } = Typography;

/**
 * Ouverture d'un dossier contentieux (déguerpissement) depuis un bail ou une
 * échéance impayée (spec 053, lot 3). Le rappel « pas de voie de fait » reste
 * affiché en permanence.
 */

export interface OpenLegalCaseModalProps {
  tenantId: string;
  leaseId: string;
  open: boolean;
  sourceInstallmentId?: string | null;
  defaultReason?: LegalCaseReason;
  onClose: () => void;
  onOpened: (legalCase: LegalCaseDetail) => void;
}

const REASONS: LegalCaseReason[] = ['UNPAID_RENT', 'HOLDING_OVER', 'OTHER_BREACH', 'ABANDONMENT'];
const TRACKS: LegalCaseTrack[] = ['HABITATION', 'PROFESSIONAL', 'ABANDONMENT'];

type FormError = { code: string | null; message: string };

function readError(err: unknown): FormError {
  const plain = err as { response?: { data?: { code?: string; message?: unknown } }; code?: string } | null;
  const code = plain?.response?.data?.code ?? (typeof plain?.code === 'string' ? plain.code : null);
  // Le message de l'API fait foi (LEGAL_CASE_OPEN, LEASE_CLOSED…).
  const apiMessage = plain?.response?.data?.message;
  return { code, message: typeof apiMessage === 'string' && apiMessage ? apiMessage : handleApiError(err) };
}

function partnerOptions(partners: LegalPartner[]) {
  return partners.map(partner => ({ value: partner.id, label: partner.name }));
}

export const OpenLegalCaseModal: React.FC<OpenLegalCaseModalProps> = ({
  tenantId,
  leaseId,
  open,
  sourceInstallmentId,
  defaultReason,
  onClose,
  onOpened
}) => {
  const [reason, setReason] = useState<LegalCaseReason>(defaultReason ?? 'UNPAID_RENT');
  const [track, setTrack] = useState<LegalCaseTrack | undefined>(undefined);
  const [bailiffId, setBailiffId] = useState<string | undefined>(undefined);
  const [lawyerId, setLawyerId] = useState<string | undefined>(undefined);
  const [note, setNote] = useState('');
  const [bailiffs, setBailiffs] = useState<LegalPartner[]>([]);
  const [lawyers, setLawyers] = useState<LegalPartner[]>([]);
  const [partnersFailed, setPartnersFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<FormError | null>(null);

  // À chaque ouverture : formulaire neuf et annuaire relu.
  useEffect(() => {
    if (!open) return undefined;
    setReason(defaultReason ?? 'UNPAID_RENT');
    setTrack(undefined);
    setBailiffId(undefined);
    setLawyerId(undefined);
    setNote('');
    setError(null);
    setPartnersFailed(false);
    let cancelled = false;
    const load = (kind: LegalPartnerKind) => listLegalPartners(tenantId, { kind, active: true, limit: 200 });
    Promise.all([load('BAILIFF'), load('LAWYER')])
      .then(([bailiffPage, lawyerPage]) => {
        if (cancelled) return;
        setBailiffs(bailiffPage.data);
        setLawyers(lawyerPage.data);
      })
      .catch(() => {
        if (!cancelled) setPartnersFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tenantId, defaultReason]);

  const submit = async () => {
    const input: OpenLegalCaseInput = { reason };
    if (track) input.track = track;
    if (sourceInstallmentId) input.sourceInstallmentId = sourceInstallmentId;
    if (bailiffId) input.bailiffPartnerId = bailiffId;
    if (lawyerId) input.lawyerPartnerId = lawyerId;
    if (note.trim()) input.note = note.trim();
    setSubmitting(true);
    setError(null);
    try {
      const created = await openLegalCase(tenantId, leaseId, input);
      onOpened(created);
    } catch (err) {
      setError(readError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const fieldLabel = (text: string) => (
    <div style={{ marginBottom: 'var(--space-1)', marginTop: 'var(--space-3)' }}>
      <Text strong>{text}</Text>
    </div>
  );

  return (
    <Modal
      open={open}
      title={t('Ouvrir un dossier contentieux')}
      onCancel={onClose}
      onOk={() => void submit()}
      okText={t('Ouvrir le dossier')}
      cancelText={t('Annuler')}
      confirmLoading={submitting}
      destroyOnClose
      maskClosable={!submitting}
    >
      <Text type="secondary">{t('Déguerpissement')}</Text>

      <Alert type="warning" showIcon style={{ marginTop: 'var(--space-3)' }} message={NO_SELF_HELP_NOTICE()} />

      {error && (
        <Alert
          type="error"
          showIcon
          style={{ marginTop: 'var(--space-3)' }}
          message={
            error.code === 'LEGAL_CASE_OPEN'
              ? error.message || t('Un dossier est déjà ouvert pour ce bail et ce motif')
              : error.message
          }
          description={
            error.code === 'LEGAL_CASE_OPEN' ? (
              <Link to={`/tenant/${tenantId}/rental/legal-cases`} onClick={onClose}>
                {t('Voir les dossiers contentieux')}
              </Link>
            ) : undefined
          }
        />
      )}

      {fieldLabel(t('Motif'))}
      <Select<LegalCaseReason>
        style={{ width: '100%' }}
        aria-label={t('Motif')}
        value={reason}
        onChange={setReason}
        options={REASONS.map(value => ({ value, label: reasonLabel(value) }))}
      />

      {fieldLabel(t('Piste de procédure (facultatif)'))}
      <Select<LegalCaseTrack>
        allowClear
        style={{ width: '100%' }}
        aria-label={t('Piste de procédure')}
        placeholder={t('Choisie selon le motif et le type de bail')}
        value={track}
        onChange={value => setTrack(value ?? undefined)}
        options={TRACKS.map(value => ({ value, label: trackLabel(value) }))}
      />
      <Text type="secondary" style={{ fontSize: 'var(--font-size-caption)' }}>
        {t('Laissée vide, la piste est choisie par défaut selon le motif et le type de bail.')}
      </Text>

      {fieldLabel(`${partnerKindLabel('BAILIFF')} ${t('(facultatif)')}`)}
      <Select<string>
        allowClear
        showSearch
        optionFilterProp="label"
        style={{ width: '100%' }}
        aria-label={partnerKindLabel('BAILIFF')}
        placeholder={t('Aucun pour le moment')}
        value={bailiffId}
        onChange={value => setBailiffId(value ?? undefined)}
        options={partnerOptions(bailiffs)}
      />

      {fieldLabel(`${partnerKindLabel('LAWYER')} ${t('(facultatif)')}`)}
      <Select<string>
        allowClear
        showSearch
        optionFilterProp="label"
        style={{ width: '100%' }}
        aria-label={partnerKindLabel('LAWYER')}
        placeholder={t('Aucun pour le moment')}
        value={lawyerId}
        onChange={value => setLawyerId(value ?? undefined)}
        options={partnerOptions(lawyers)}
      />
      {partnersFailed && (
        <Text type="danger" style={{ display: 'block' }}>
          {t('L’annuaire des intervenants n’a pas pu être chargé : vous pourrez les choisir plus tard.')}
        </Text>
      )}

      {fieldLabel(t('Note (facultatif)'))}
      <Input.TextArea
        rows={3}
        maxLength={2000}
        aria-label={t('Note')}
        value={note}
        onChange={event => setNote(event.target.value)}
      />
    </Modal>
  );
};

export default OpenLegalCaseModal;
