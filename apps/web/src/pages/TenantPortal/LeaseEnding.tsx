import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, App, Button, Card, Col, Descriptions, List, Row, Space, Typography } from 'antd';
import { DownloadOutlined } from '@ant-design/icons';
import { PageHeader, SkeletonDetail, StateBlock, StatusTag } from '../../components/primitives';
import type { StatusTone } from '../../components/primitives';
import { NoticeForm, formatDay } from '../../components/portals/lease-endings/tenant/NoticeForm';
import { t } from '../../i18n/t';
import {
  downloadTenantLeaseEndingDocument,
  getTenantLeaseEnding,
  type TenantLeaseEnding,
  type SubmitTenantNoticeResult,
  type TenantLeaseEndingNotice
} from '../../services/portal-lease-ending-service';
import { saveBlob } from '../../utils/save-blob';
import { ReadOnlyBanner } from './readOnly';

const { Text, Paragraph } = Typography;

const IN_PROGRESS = new Set(['DRAFT', 'NOTIFIED', 'CONTESTED']);

function renewalLabel(mode: TenantLeaseEnding['renewalMode']): string {
  switch (mode) {
    case 'TACIT':
      return t('Reconduction tacite');
    case 'EXPRESS_AGREEMENT':
      return t('Reconduction sur accord exprès');
    case 'NON_RENEWABLE':
      return t('Non reconductible');
    default:
      return t('À préciser');
  }
}

const NOTICE_STATUS: Record<string, { label: () => string; tone: StatusTone }> = {
  DRAFT: { label: () => t('En préparation'), tone: 'neutral' },
  NOTIFIED: { label: () => t('Reçu'), tone: 'info' },
  CONTESTED: { label: () => t('Contesté'), tone: 'warning' },
  WITHDRAWN: { label: () => t('Retiré'), tone: 'neutral' },
  EFFECTIVE: { label: () => t('Pris en compte'), tone: 'success' }
};

function documentFileName(prefix: string, blob: Blob): string {
  const type = blob.type;
  if (type === 'application/pdf' || !type) return `${prefix}.pdf`;
  if (type.includes('wordprocessingml')) return `${prefix}.docx`;
  if (type === 'application/msword') return `${prefix}.doc`;
  return prefix;
}

export default function TenantLeaseEnding(): React.ReactElement {
  const { message } = App.useApp();
  const [data, setData] = useState<TenantLeaseEnding | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [attachmentLost, setAttachmentLost] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const alive = useRef(true);

  const load = useCallback(async (silent: boolean) => {
    if (!silent) setLoading(true);
    try {
      const result = await getTenantLeaseEnding();
      if (alive.current) setData(result);
    } catch {
      // Au premier chargement, `data` reste nul et l'écran d'erreur s'affiche ; ensuite on garde l'existant.
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void load(false);
    return () => {
      alive.current = false;
    };
  }, [load]);

  const download = async (documentId: string, prefix: string) => {
    setDownloading(documentId);
    try {
      const { blob, filename } = await downloadTenantLeaseEndingDocument(documentId);
      saveBlob(blob, filename ?? documentFileName(prefix, blob));
    } catch {
      message.error(t('Erreur lors du téléchargement du document'));
    } finally {
      if (alive.current) setDownloading(null);
    }
  };

  const onSubmitted = (result: SubmitTenantNoticeResult) => {
    setSubmitted(true);
    setAttachmentLost(result?.attachmentSaved === false);
    message.success(t('Votre préavis a bien été envoyé.'));
    void load(true);
  };

  if (loading && !data) {
    return (
      <>
        <PageHeader title={t('Mon départ')} />
        <SkeletonDetail />
      </>
    );
  }

  if (!data) {
    return (
      <>
        <PageHeader title={t('Mon départ')} />
        <StateBlock
          variant="error"
          title={t('Impossible de charger les informations de votre départ')}
          description={t('Vérifiez votre connexion puis réessayez.')}
          onRetry={() => void load(false)}
        />
      </>
    );
  }

  const notices = data.notices ?? [];
  const endCertificate = data.exit?.endCertificate ?? null;
  const noticeInProgress = notices.some(notice => IN_PROGRESS.has(notice.status));
  const readOnly = data.readOnly || (!data.canSubmitNotice && !noticeInProgress);

  const renderNotice = (notice: TenantLeaseEndingNotice) => {
    const status = NOTICE_STATUS[notice.status];
    const acknowledgment = notice.acknowledgment;
    return (
      <List.Item key={notice.id} data-testid="lease-ending-notice">
        <Space direction="vertical" size={4} style={{ width: '100%' }}>
          <Space wrap>
            <StatusTag status={notice.status} tone={status?.tone} label={status ? status.label() : notice.status} />
            {notice.receivedAt && (
              <Text type="secondary">{t('Reçu le {{date}}', { date: formatDay(notice.receivedAt) })}</Text>
            )}
          </Space>
          <Descriptions size="small" column={{ xs: 1, sm: 2 }}>
            <Descriptions.Item label={t('Date de départ souhaitée')}>
              {formatDay(notice.requestedEffectiveDate)}
            </Descriptions.Item>
            <Descriptions.Item label={t('Date d’effet retenue')}>{formatDay(notice.effectiveDate)}</Descriptions.Item>
          </Descriptions>
          {notice.isLate && (
            <Alert
              type="warning"
              showIcon
              message={t(
                'Votre date souhaitée est antérieure à la fin du préavis légal : la date d’effet retenue est la date de fin du préavis.'
              )}
            />
          )}
          {acknowledgment && (
            <div>
              <Button
                icon={<DownloadOutlined />}
                loading={downloading === acknowledgment.documentId}
                onClick={() => void download(acknowledgment.documentId, 'accuse-de-reception-preavis')}
              >
                {t('Télécharger l’accusé de réception')}
              </Button>
            </div>
          )}
        </Space>
      </List.Item>
    );
  };

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={t('Mon départ')}
        subtitle={t('Suivez la fin de votre bail et donnez votre préavis en ligne.')}
      />

      {readOnly && <ReadOnlyBanner />}

      {noticeInProgress && (
        <Alert
          type="info"
          showIcon
          role="status"
          data-testid="lease-ending-notice-in-progress"
          message={t('Un préavis est déjà en cours sur votre bail.')}
          description={t('Vous ne pouvez pas en déposer un second tant que celui-ci n’est pas clos.')}
        />
      )}

      {submitted && (
        <Alert
          type="success"
          showIcon
          role="status"
          message={t('Votre préavis a bien été envoyé.')}
          closable
          onClose={() => setSubmitted(false)}
        />
      )}

      {attachmentLost && (
        <Alert
          type="warning"
          showIcon
          role="alert"
          data-testid="lease-ending-attachment-lost"
          message={t(
            'Votre préavis est enregistré, mais la pièce jointe n’a pas pu l’être : renvoyez-la plus tard ou contactez l’agence.'
          )}
          closable
          onClose={() => setAttachmentLost(false)}
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={data.exit ? 12 : 24}>
          <Card title={t('Mon bail')} style={{ height: '100%' }}>
            <Descriptions column={1} size="small">
              <Descriptions.Item label={t('Date de fin du bail')}>
                {data.endDate ? formatDay(data.endDate) : t('Durée indéterminée')}
              </Descriptions.Item>
              <Descriptions.Item label={t('Reconduction')}>{renewalLabel(data.renewalMode)}</Descriptions.Item>
              <Descriptions.Item label={t('Durée du préavis')}>
                {t('{{months}} mois', { months: data.tenantNoticeMonths })}
              </Descriptions.Item>
              <Descriptions.Item label={t('Dernière date pour déposer un préavis et partir au terme')}>
                {formatDay(data.latestNoticeDateForEnd)}
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>

        {data.exit && (
          <Col xs={24} lg={12}>
            <Card title={t('Ma sortie')} style={{ height: '100%' }} data-testid="lease-ending-exit">
              <Descriptions column={1} size="small">
                <Descriptions.Item label={t('État')}>
                  {data.exit.status === 'COMPLETED' ? t('Terminée') : t('En cours')}
                </Descriptions.Item>
                <Descriptions.Item label={t('État des lieux de sortie')}>
                  {formatDay(data.exit.exitInspectionAt)}
                </Descriptions.Item>
                <Descriptions.Item label={t('Remise des clés')}>
                  {formatDay(data.exit.keysReturnedAt)}
                </Descriptions.Item>
                <Descriptions.Item label={t('Date limite de restitution du dépôt de garantie')}>
                  {formatDay(data.exit.depositRefundDeadline)}
                </Descriptions.Item>
              </Descriptions>
              {endCertificate && (
                <Button
                  icon={<DownloadOutlined />}
                  loading={downloading === endCertificate.documentId}
                  onClick={() => void download(endCertificate.documentId, 'attestation-de-fin-de-bail')}
                >
                  {t('Télécharger l’attestation de fin de bail')}
                </Button>
              )}
            </Card>
          </Col>
        )}
      </Row>

      <Card title={t('Mes préavis')}>
        {notices.length === 0 ? (
          <Paragraph type="secondary" style={{ marginBottom: 0 }}>
            {t('Vous n’avez déposé aucun préavis.')}
          </Paragraph>
        ) : (
          <List itemLayout="vertical" dataSource={notices} renderItem={renderNotice} />
        )}
      </Card>

      {data.canSubmitNotice && !data.readOnly && (
        <NoticeForm tenantNoticeMonths={data.tenantNoticeMonths} onSubmitted={onSubmitted} />
      )}
    </Space>
  );
}
