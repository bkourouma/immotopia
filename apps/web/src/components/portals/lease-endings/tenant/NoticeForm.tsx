import React, { useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Checkbox, Input, Modal, Space, Typography } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { t } from '../../../../i18n/t';
import { dateFormat } from '../../../../i18n/format';
import { submitTenantNotice, type SubmitTenantNoticeResult } from '../../../../services/portal-lease-ending-service';
import {
  NOTICE_FILE_ACCEPT,
  NOTICE_REASON_MAX,
  addDaysIso,
  checkNoticeFile,
  isValidIsoDay,
  previewEffectiveDate,
  toIsoDay,
  type NoticeFileProblem
} from './noticeDates';

const { Text, Paragraph } = Typography;

export function formatDay(day: string | null | undefined): string {
  if (!day) return '—';
  const parsed = dayjs(day);
  return parsed.isValid() ? parsed.format(dateFormat('short')) : day;
}

function fileProblemMessage(problem: NoticeFileProblem): string | null {
  switch (problem) {
    case 'TOO_LARGE':
      return t('Ce fichier dépasse 5 Mo. Choisissez un fichier plus léger.');
    case 'BAD_TYPE':
      return t('Ce type de fichier n’est pas accepté. Formats acceptés : PDF, Word, JPEG, PNG, TIFF.');
    case 'EMPTY':
      return t('Ce fichier est vide.');
    default:
      return null;
  }
}

/** Message affiché pour une erreur du serveur, sans jamais effacer la saisie. */
export function noticeErrorMessage(error: unknown): string {
  const response = (error as { response?: { status?: number; data?: { message?: unknown; error?: unknown } } })
    ?.response;
  const status = response?.status;
  if (status === 409) return t('Un préavis est déjà en cours sur ce bail.');
  if (status === 403) return t('Votre portail est en lecture seule : vous ne pouvez plus déposer de préavis.');
  if (status === 429) return t('Trop de dépôts en peu de temps. Réessayez dans quelques minutes.');
  if (status === 400) {
    const serverMessage = response?.data?.message ?? response?.data?.error;
    if (typeof serverMessage === 'string' && serverMessage.trim()) return serverMessage;
    return t('Votre demande n’a pas pu être validée. Vérifiez les informations saisies.');
  }
  return t('L’envoi du préavis a échoué. Réessayez dans un instant.');
}

interface NoticeFormProps {
  tenantNoticeMonths: number;
  /** Appelé après un envoi réussi (le parent recharge les données). */
  onSubmitted: (result: SubmitTenantNoticeResult) => void;
}

export function NoticeForm({ tenantNoticeMonths, onSubmitted }: NoticeFormProps): React.ReactElement {
  const today = toIsoDay(new Date());
  const tomorrow = addDaysIso(today, 1);

  const [requested, setRequested] = useState('');
  const [reason, setReason] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

  const dateError = useMemo(() => {
    if (!requested) return t('Indiquez la date à laquelle vous souhaitez partir.');
    if (!isValidIsoDay(requested)) return t('Cette date n’est pas valide.');
    if (requested < tomorrow) return t('La date de départ doit être au plus tôt demain.');
    return null;
  }, [requested, tomorrow]);

  const preview = requested && !dateError ? previewEffectiveDate(requested, today, tenantNoticeMonths) : null;

  const onFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    if (!picked) {
      setFile(null);
      setFileError(null);
      return;
    }
    const problem = checkNoticeFile(picked);
    if (problem) {
      setFile(null);
      setFileError(fileProblemMessage(problem));
      if (fileInput.current) fileInput.current.value = '';
      return;
    }
    setFile(picked);
    setFileError(null);
  };

  const clearFile = () => {
    setFile(null);
    setFileError(null);
    if (fileInput.current) fileInput.current.value = '';
  };

  const openConfirmation = () => {
    setTouched(true);
    setServerError(null);
    if (dateError || fileError) return;
    setConfirmed(false);
    setConfirmOpen(true);
  };

  const send = async () => {
    if (sending.current || !confirmed || dateError) return;
    sending.current = true;
    setSubmitting(true);
    setServerError(null);
    try {
      const result = await submitTenantNotice(file, {
        requestedEffectiveDate: requested,
        reasonDetails: reason.trim() ? reason.trim() : null,
        confirm: true
      });
      setConfirmOpen(false);
      onSubmitted(result);
    } catch (error) {
      // La saisie (date, motif, fichier) est conservée.
      setConfirmOpen(false);
      setConfirmed(false);
      setServerError(noticeErrorMessage(error));
    } finally {
      sending.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Card title={t('Donner mon préavis')} data-testid="lease-ending-notice-form">
      <Space direction="vertical" size="middle" style={{ width: '100%' }}>
        <Paragraph type="secondary" style={{ marginBottom: 0 }}>
          {t(
            'Votre préavis légal est de {{months}} mois. Votre départ sera effectif à la fin de ce préavis au plus tôt.',
            {
              months: tenantNoticeMonths
            }
          )}
        </Paragraph>

        {serverError && (
          <Alert
            type="error"
            showIcon
            role="alert"
            message={serverError}
            closable
            onClose={() => setServerError(null)}
          />
        )}

        <div>
          <label htmlFor="lease-ending-requested-date">
            <Text strong>{t('Date de départ souhaitée')}</Text>
          </label>
          <Input
            id="lease-ending-requested-date"
            type="date"
            size="large"
            min={tomorrow}
            value={requested}
            onChange={event => setRequested(event.target.value)}
            status={touched && dateError ? 'error' : undefined}
            style={{ marginTop: 4, maxWidth: 260 }}
            aria-describedby="lease-ending-date-help"
          />
          <div id="lease-ending-date-help">{touched && dateError && <Text type="danger">{dateError}</Text>}</div>
        </div>

        {preview && (
          <Alert
            type={preview.isEarlierThanNotice ? 'warning' : 'info'}
            showIcon
            data-testid="lease-ending-effective-preview"
            message={t('Date d’effet prévue : {{date}}', { date: formatDay(preview.effectiveDate) })}
            description={
              preview.isEarlierThanNotice
                ? t(
                    'Votre date souhaitée est antérieure à la fin du préavis légal : la date d’effet retenue est la date de fin du préavis.'
                  )
                : t('Aperçu indicatif : la date d’effet définitive est confirmée à la réception de votre préavis.')
            }
          />
        )}

        <div>
          <label htmlFor="lease-ending-reason">
            <Text strong>{t('Motif (facultatif)')}</Text>
          </label>
          <Input.TextArea
            id="lease-ending-reason"
            rows={4}
            maxLength={NOTICE_REASON_MAX}
            showCount
            value={reason}
            onChange={event => setReason(event.target.value)}
            style={{ marginTop: 4 }}
          />
        </div>

        <div>
          <label htmlFor="lease-ending-file">
            <Text strong>{t('Pièce jointe (facultatif)')}</Text>
          </label>
          <div style={{ marginTop: 4 }}>
            <input
              id="lease-ending-file"
              ref={fileInput}
              type="file"
              accept={NOTICE_FILE_ACCEPT}
              onChange={onFileChange}
              style={{ maxWidth: '100%' }}
            />
          </div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {t('Un seul fichier, 5 Mo au maximum. Formats acceptés : PDF, Word, JPEG, PNG, TIFF.')}
          </Text>
          {file && (
            <div>
              <Text>{file.name}</Text>{' '}
              <Button type="link" size="small" onClick={clearFile}>
                {t('Retirer')}
              </Button>
            </div>
          )}
          {fileError && (
            <div role="alert">
              <Text type="danger">{fileError}</Text>
            </div>
          )}
        </div>

        <div style={{ textAlign: 'end' }}>
          <Button type="primary" size="large" icon={<SendOutlined />} onClick={openConfirmation} disabled={submitting}>
            {t('Envoyer mon préavis')}
          </Button>
        </div>
      </Space>

      <Modal
        open={confirmOpen}
        title={t('Confirmer votre préavis')}
        onCancel={() => (submitting ? undefined : setConfirmOpen(false))}
        maskClosable={false}
        footer={[
          <Button key="cancel" onClick={() => setConfirmOpen(false)} disabled={submitting}>
            {t('Annuler')}
          </Button>,
          <Button
            key="confirm"
            type="primary"
            danger
            loading={submitting}
            disabled={!confirmed || submitting}
            onClick={() => void send()}
          >
            {t('Confirmer et envoyer')}
          </Button>
        ]}
      >
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Alert type="warning" showIcon message={t('Cet envoi engage votre départ')} />
          <div>
            <div>
              <Text type="secondary">{t('Date de départ souhaitée')} : </Text>
              <Text strong>{formatDay(requested)}</Text>
            </div>
            <div>
              <Text type="secondary">{t('Date d’effet calculée')} : </Text>
              <Text strong data-testid="lease-ending-confirm-effective">
                {preview ? formatDay(preview.effectiveDate) : '—'}
              </Text>
            </div>
            <div>
              <Text type="secondary">{t('Durée du préavis légal')} : </Text>
              <Text strong>{t('{{months}} mois', { months: tenantNoticeMonths })}</Text>
            </div>
          </div>
          {preview?.isEarlierThanNotice && (
            <Text type="warning">
              {t(
                'Votre date souhaitée est antérieure à la fin du préavis légal : la date d’effet retenue est la date de fin du préavis.'
              )}
            </Text>
          )}
          <Checkbox checked={confirmed} onChange={event => setConfirmed(event.target.checked)} disabled={submitting}>
            {t('Je confirme vouloir quitter le logement à cette date')}
          </Checkbox>
        </Space>
      </Modal>
    </Card>
  );
}
