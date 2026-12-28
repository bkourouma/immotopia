import { Alert, Col, DatePicker, Row, Space, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { useEffect, useState } from 'react';
import { PageHeader, SkeletonDetail, StatCard, StateBlock } from '../../components/primitives';
import { dateFormat, formatNumber, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/t';
import {
  getAssistantQuality,
  QUALITY_CATEGORIES,
  type AssistantQualityReport,
  type QualityCategory,
  type QualityPeriod
} from '../../services/ai-quality-service';
import { handleApiError } from '../../utils/error-handler';
import { QualityAgencyTable, QualityDailyChart, QualityToolTable } from './AssistantQualityDetails';

const maxDays = 92;

function useQualityReport(period: QualityPeriod) {
  const [report, setReport] = useState<AssistantQualityReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    getAssistantQuality(period, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setReport(data);
        setLoading(false);
      })
      .catch(reason => {
        if (controller.signal.aborted) return;
        setError(handleApiError(reason));
        setLoading(false);
      });
    return () => controller.abort();
  }, [period, attempt]);
  return { report, loading, error, retry: () => setAttempt(value => value + 1) };
}

/** Jours futurs et plages de plus de 92 jours inclus : impossibles à choisir. */
function outOfRange(current: Dayjs, info: { from?: Dayjs }) {
  if (current.isAfter(dayjs(), 'day')) return true;
  return Boolean(info.from) && Math.abs(current.diff(info.from, 'day')) >= maxDays;
}

function categoryLabels(): Record<QualityCategory, string> {
  return {
    answered: t('Répondu'),
    partial: t('Réponse partielle'),
    clarification_asked: t('Précision demandée'),
    tool_failed: t('Échec d’outil'),
    max_rounds: t('Limite d’étapes atteinte'),
    refused: t('Refusé'),
    error: t('Erreur'),
    aborted: t('Interrompu'),
    unclassified: t('Non classé')
  };
}

function QualityTiles({ report }: { report: AssistantQualityReport }) {
  const labels = categoryLabels();
  const { turns, categories } = report.totals;
  const share = (value: number) => formatPercent(turns ? (value / turns) * 100 : 0);
  const tiles = [
    { label: t('Tours'), value: turns, hint: undefined as string | undefined },
    ...QUALITY_CATEGORIES.map(key => ({
      label: labels[key],
      value: categories[key],
      hint:
        key === 'unclassified'
          ? `${share(categories[key])} · ${t('Tours antérieurs au classement')}`
          : share(categories[key])
    })),
    { label: t('Avis positifs'), value: report.feedback.helpful, hint: undefined },
    { label: t('Avis négatifs'), value: report.feedback.unhelpful, hint: undefined }
  ];
  return (
    <Row gutter={[16, 16]}>
      {tiles.map(tile => (
        <Col key={tile.label} xs={12} md={8} xl={6}>
          <StatCard label={tile.label} value={formatNumber(tile.value)} hint={tile.hint} />
        </Col>
      ))}
    </Row>
  );
}

function QualityContent({ report }: { report: AssistantQualityReport }) {
  // Des avis sans tour (réponse ancienne notée pendant la période) restent affichés.
  if (report.totals.turns === 0 && report.feedback.helpful + report.feedback.unhelpful === 0) {
    return (
      <StateBlock
        variant="empty"
        title={t('Aucun tour sur la période')}
        description={t('Choisissez une autre période pour consulter la qualité des réponses.')}
      />
    );
  }
  return (
    <>
      <QualityTiles report={report} />
      <QualityDailyChart daily={report.daily} />
      <QualityAgencyTable agencies={report.agencies} total={report.agenciesTotal} />
      <QualityToolTable tools={report.tools} total={report.toolsTotal} />
    </>
  );
}

/** Admin › Qualité de l'assistant : où ImmoCopilot ne répond pas, sans lire les conversations. */
export function AssistantQualityPage() {
  const [period, setPeriod] = useState<QualityPeriod>({});
  const { report, loading, error, retry } = useQualityReport(period);
  const from = period.from ?? report?.from;
  const to = period.to ?? report?.to;
  return (
    <Space orientation="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={t('Qualité de l’assistant')}
        subtitle={t('Voyez où ImmoCopilot ne répond pas, sans lire les conversations.')}
      />
      <label style={{ display: 'inline-flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
        <Typography.Text>{t('Période (UTC)')}</Typography.Text>
        <DatePicker.RangePicker
          allowClear={false}
          format={dateFormat('short')}
          disabledDate={outOfRange}
          value={from && to ? [dayjs(from), dayjs(to)] : null}
          onChange={range => {
            if (range?.[0] && range[1]) {
              setPeriod({ from: range[0].format('YYYY-MM-DD'), to: range[1].format('YYYY-MM-DD') });
            }
          }}
        />
      </label>
      {error ? (
        <StateBlock
          variant="error"
          title={t('Impossible de charger la qualité de l’assistant')}
          description={error}
          onRetry={retry}
        />
      ) : loading || !report ? (
        <SkeletonDetail rows={6} aria-label={t('Chargement de la qualité de l’assistant')} />
      ) : (
        <>
          {report.truncated && (
            <Alert
              type="warning"
              showIcon
              message={t('Volume trop important : seuls les événements les plus récents de la période sont comptés.')}
            />
          )}
          <QualityContent report={report} />
        </>
      )}
    </Space>
  );
}
