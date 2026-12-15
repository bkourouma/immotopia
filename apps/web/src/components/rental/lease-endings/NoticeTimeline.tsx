import React from 'react';
import { Tag, Timeline, Typography } from 'antd';
import dayjs from 'dayjs';
import type { Notice, NoticeStatus } from '../../../services/lease-notices-service';
import { dateFormat } from '../../../i18n/format';
import { t } from '../../../i18n/t';
import { noticeDeliveryLabel } from './NoticeFormModal';

/** Chronologie d'un congé (spec 053, partie D) : présentation pure, aucun appel réseau. */

const { Text } = Typography;

/** Textes français (clés de traduction) et couleur de Tag de chaque statut. */
export const NOTICE_STATUS_LABELS: Record<NoticeStatus, { label: string; color: string }> = {
  DRAFT: { label: 'Brouillon', color: 'default' },
  NOTIFIED: { label: 'Notifié', color: 'blue' },
  CONTESTED: { label: 'Contesté', color: 'orange' },
  WITHDRAWN: { label: 'Retiré', color: 'default' },
  EFFECTIVE: { label: 'Effectif', color: 'green' }
};

export function noticeStatusLabel(status: NoticeStatus | null | undefined): string {
  return status && NOTICE_STATUS_LABELS[status] ? t(NOTICE_STATUS_LABELS[status].label) : '—';
}

export function noticeStatusColor(status: NoticeStatus | null | undefined): string {
  return status && NOTICE_STATUS_LABELS[status] ? NOTICE_STATUS_LABELS[status].color : 'default';
}

function day(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('short')) : '—';
}

function instant(value: string | null | undefined): string {
  if (!value) return '—';
  const d = dayjs(value);
  return d.isValid() ? d.format(dateFormat('dateTime')) : '—';
}

export interface NoticeTimelineProps {
  notice: Notice;
}

type Step = { key: string; color?: string; title: string; lines: string[] };

function buildSteps(notice: Notice): Step[] {
  const steps: Step[] = [];

  steps.push({
    key: 'created',
    title: t('Congé créé'),
    lines: [
      instant(notice.createdAt),
      ...(notice.createdBy?.fullName ? [t('Par {{name}}', { name: notice.createdBy.fullName })] : [])
    ]
  });

  if (notice.notifiedAt) {
    const lines = [instant(notice.notifiedAt)];
    if (notice.deliveryMethod)
      lines.push(t('Mode de remise : {{mode}}', { mode: noticeDeliveryLabel(notice.deliveryMethod) }));
    if (notice.sentAt) lines.push(t('Envoyé le {{date}}', { date: day(notice.sentAt) }));
    if (notice.receivedAt) lines.push(t('Reçu le {{date}}', { date: day(notice.receivedAt) }));
    steps.push({ key: 'notified', color: 'blue', title: t('Notifié'), lines });
  }

  if (notice.contestedAt) {
    steps.push({
      key: 'contested',
      color: 'orange',
      title: t('Contesté'),
      lines: [instant(notice.contestedAt), ...(notice.contestNote ? [notice.contestNote] : [])]
    });
  }

  if (notice.withdrawnAt) {
    steps.push({
      key: 'withdrawn',
      color: 'gray',
      title: t('Retiré'),
      lines: [instant(notice.withdrawnAt), ...(notice.withdrawnReason ? [notice.withdrawnReason] : [])]
    });
  }

  if (notice.effectiveAt) {
    const lines = [instant(notice.effectiveAt)];
    if (notice.terminationEventId) lines.push(t('Bail résilié'));
    if (notice.exitId) lines.push(t('Dossier de sortie ouvert'));
    steps.push({ key: 'effective', color: 'green', title: t('Devenu effectif'), lines });
  }

  return steps;
}

export const NoticeTimeline: React.FC<NoticeTimelineProps> = ({ notice }) => {
  const steps = buildSteps(notice);

  const milestones: { key: string; label: string; value: string }[] = [
    {
      key: 'effectiveDate',
      label: t("Date d'effet retenue"),
      value: notice.effectiveDate
        ? day(notice.effectiveDate)
        : notice.isLate
          ? t('Aucune : le bail sera reconduit')
          : '—'
    }
  ];
  if (notice.contestationDeadline) {
    milestones.push({
      key: 'contestationDeadline',
      label: t('Fin du délai de contestation'),
      value: day(notice.contestationDeadline)
    });
  }
  if (notice.occupyByDate) {
    milestones.push({ key: 'occupyByDate', label: t("Date limite d'occupation"), value: day(notice.occupyByDate) });
  }

  return (
    <div data-testid="notice-timeline">
      {notice.isLate && (
        <Tag color="red" className="mb-2">
          {t('Tardif')}
        </Tag>
      )}
      <Timeline
        items={[
          ...steps.map(step => ({
            key: step.key,
            color: step.color,
            children: (
              <div>
                <Text strong>{step.title}</Text>
                {step.lines.map((line, index) => (
                  <div key={index}>
                    <Text type="secondary">{line}</Text>
                  </div>
                ))}
              </div>
            )
          })),
          ...milestones.map(m => ({
            key: m.key,
            color: 'gray',
            children: (
              <div>
                <Text strong>{m.label}</Text>
                <div>
                  <Text type="secondary">{m.value}</Text>
                </div>
              </div>
            )
          }))
        ]}
      />
    </div>
  );
};

export default NoticeTimeline;
