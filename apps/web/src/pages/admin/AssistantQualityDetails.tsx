import { Card, Typography } from 'antd';
import dayjs from 'dayjs';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Table } from '../../components/primitives';
import { CHART_SERIES } from '../../components/patrimoine/chart-palette';
import { copilotToolLabel } from '../../components/copilot/copilot-labels';
import { dateFormat, formatNumber, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/t';
import type { CopilotToolName } from '../../types/copilot';
import type { QualityAgency, QualityCategories, QualityDay, QualityTool } from '../../services/ai-quality-service';

/** Courbe par jour et tableaux de l'écran « Qualité de l'assistant ». */

export function unanswered(categories: QualityCategories): number {
  const { partial, tool_failed, max_rounds, refused, error } = categories;
  return partial + tool_failed + max_rounds + refused + error;
}

const axisTick = { fill: 'var(--text-secondary)' };
const day = (date: string) => dayjs(date).format(dateFormat('short'));

export function QualityDailyChart({ daily }: { daily: QualityDay[] }) {
  const points = daily.map(d => ({ date: d.date, turns: d.turns, unanswered: unanswered(d.categories) }));
  return (
    <Card title={t('Évolution par jour')}>
      <div role="img" aria-label={t('Courbes par jour des tours et des tours sans réponse')} style={{ height: 280 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
            <XAxis dataKey="date" tickFormatter={day} tick={axisTick} stroke="var(--border-default)" />
            <YAxis allowDecimals={false} tick={axisTick} stroke="var(--border-default)" />
            <Tooltip
              formatter={value => formatNumber(Number(value))}
              labelFormatter={label => day(String(label))}
              contentStyle={{
                background: 'var(--surface-raised)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-primary)'
              }}
            />
            <Legend wrapperStyle={{ whiteSpace: 'normal' }} />
            <Line
              dataKey="turns"
              name={t('Total des tours')}
              stroke={CHART_SERIES.primary.color}
              strokeWidth={2}
              dot={false}
            />
            <Line
              dataKey="unanswered"
              name={t('Tours sans réponse')}
              stroke={CHART_SERIES.tertiary.color}
              strokeDasharray={CHART_SERIES.tertiary.dash}
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Typography.Text type="secondary">
        {t('Sans réponse : réponses partielles, échecs d’outil, limites d’étapes atteintes, refus et erreurs.')}
      </Typography.Text>
    </Card>
  );
}

const count = (value: number) => formatNumber(value);

export function QualityAgencyTable({ agencies }: { agencies: QualityAgency[] }) {
  const rows = agencies.map(a => ({
    tenantId: a.tenantId,
    agency: a.agency ?? '—',
    turns: a.turns,
    answeredShare: a.turns ? (a.categories.answered / a.turns) * 100 : 0,
    unanswered: unanswered(a.categories),
    clarification: a.categories.clarification_asked,
    aborted: a.categories.aborted,
    unclassified: a.categories.unclassified,
    helpful: a.helpful,
    unhelpful: a.unhelpful
  }));
  const numeric = (title: string, dataIndex: string) => ({ title, dataIndex, align: 'end' as const, render: count });
  return (
    <Card title={t('Par agence')}>
      <Table
        size="small"
        exportFilename={t('Qualité par agence')}
        rowKey="tenantId"
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={rows}
        columns={[
          { title: t('Agence'), dataIndex: 'agency', render: (name: string) => <bdi>{name}</bdi> },
          numeric(t('Tours'), 'turns'),
          {
            title: t('% répondu'),
            dataIndex: 'answeredShare',
            align: 'end',
            render: (value: number) => formatPercent(value)
          },
          numeric(t('Sans réponse'), 'unanswered'),
          numeric(t('Précisions demandées'), 'clarification'),
          numeric(t('Interrompus'), 'aborted'),
          numeric(t('Non classés'), 'unclassified'),
          numeric(t('Avis +'), 'helpful'),
          numeric(t('Avis -'), 'unhelpful')
        ]}
      />
    </Card>
  );
}

/** Libellé du copilote si l'outil est connu, sinon son nom technique. */
function toolName(tool: string | null) {
  if (tool === null) return t('Outil inconnu');
  return copilotToolLabel(tool as CopilotToolName) ?? <bdi>{tool}</bdi>;
}

export function QualityToolTable({ tools }: { tools: QualityTool[] }) {
  return (
    <Card title={t('Par outil')}>
      <Typography.Paragraph type="secondary">
        {t('Seuls les outils ayant au moins un échec ou un refus sont listés.')}
      </Typography.Paragraph>
      <Table
        size="small"
        exportFilename={t('Qualité par outil')}
        rowKey={row => row.tool ?? ''}
        pagination={false}
        scroll={{ x: 'max-content' }}
        dataSource={tools}
        columns={[
          { title: t('Outil'), dataIndex: 'tool', render: toolName },
          { title: t('Appels'), dataIndex: 'calls', align: 'end', render: count },
          { title: t('Échecs'), dataIndex: 'failed', align: 'end', render: count },
          { title: t('Refus'), dataIndex: 'denied', align: 'end', render: count }
        ]}
      />
    </Card>
  );
}
