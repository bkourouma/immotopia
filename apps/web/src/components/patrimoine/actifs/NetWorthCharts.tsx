import React from 'react';
import { Card, Progress, Typography } from 'antd';
import { Table } from '../../primitives';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { NetWorthHistoryPoint, NetWorthResult } from '../../../services/patrimoine-assets-service';
import { t } from '../../../i18n/t';
import { HelpSectionTitle } from '../../../help';
import { activeLocale } from '../../../i18n/format';
import { ASSET_CLASS_COLORS, assetClassLabel } from './asset-classes';
import { formatAmount, formatShare } from './asset-format';
import { useBreakpoint } from '../../../hooks/useBreakpoint';
import { CHART_SERIES, compactNumber } from '../chart-palette';
import { computeClassBreakdown, type ClassBreakdownRow } from './net-worth-helpers';

/**
 * Répartition par classe : barre empilée et liste avec la part de chaque classe.
 *
 * La barre est du HTML et du CSS, pas un graphique recharts : un anneau tirait
 * trois fichiers de plus dans la carte des dépendances du chunk d'entrée, dont
 * le budget est mesuré par `npm run measure:entry` (REFONTE_UI_UX.md §8.1).
 */
export const ClassBreakdownCard: React.FC<{ result: NetWorthResult }> = ({ result }) => {
  const rows = computeClassBreakdown(result);
  return (
    <Card title={<HelpSectionTitle title={t('Répartition par classe')} helpId="patrimoine.valeur-nette.repartition" />}>
      <div
        role="img"
        aria-label={t('Répartition par classe')}
        style={{
          display: 'flex',
          height: 14,
          borderRadius: 7,
          overflow: 'hidden',
          marginBottom: 'var(--space-4)'
        }}
      >
        {rows.map(row => (
          <div
            key={row.assetClass}
            title={`${assetClassLabel(row.assetClass)} — ${formatShare(row.share)}`}
            style={{ flex: row.value, background: ASSET_CLASS_COLORS[row.assetClass] }}
          />
        ))}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', alignItems: 'center' }}>
        <Table<ClassBreakdownRow>
          helpId="patrimoine.valeur-nette.repartition.tableau"
          exportFilename={t('Répartition par classe')}
          style={{ flex: '1 1 320px', minWidth: 0 }}
          size="small"
          rowKey="assetClass"
          pagination={false}
          dataSource={rows}
          scroll={{ x: 'max-content' }}
          columns={[
            {
              title: t('Classe'),
              dataIndex: 'assetClass',
              render: (value: ClassBreakdownRow['assetClass']) => (
                <span>
                  <span
                    aria-hidden="true"
                    style={{
                      display: 'inline-block',
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      marginInlineEnd: 8,
                      background: ASSET_CLASS_COLORS[value]
                    }}
                  />
                  {assetClassLabel(value)}
                </span>
              )
            },
            { title: t('Nombre d’actifs'), dataIndex: 'count', align: 'end' },
            {
              title: t('Valeur'),
              dataIndex: 'value',
              align: 'end',
              render: (value: number) => formatAmount(value, 'XOF')
            },
            {
              title: t('Part'),
              dataIndex: 'share',
              render: (share: number) => (
                <div style={{ minWidth: 110 }}>
                  <Progress percent={Math.round(share * 1000) / 10} showInfo={false} size="small" />
                  <span>{formatShare(share)}</span>
                </div>
              )
            }
          ]}
        />
      </div>
    </Card>
  );
};

function monthLabel(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString(activeLocale(), { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

/** Courbe d'évolution de la valeur nette (12 derniers mois par défaut côté serveur). */
export const NetWorthHistoryCard: React.FC<{ points: NetWorthHistoryPoint[] }> = ({ points }) => {
  const { isMobile } = useBreakpoint();
  const compact = (value: unknown) => compactNumber(value, activeLocale());
  const full = (value: unknown) => formatAmount(Number(Array.isArray(value) ? value[0] : (value ?? 0)), 'XOF');
  const first = points[0];
  const last = points[points.length - 1];
  const summary = first
    ? t(
        'Courbes de la valeur nette, du total des actifs et du total des dettes, de {{debut}} à {{fin}} : valeur nette de {{valeurDebut}} à {{valeurFin}}.',
        {
          debut: monthLabel(first.date),
          fin: monthLabel(last.date),
          valeurDebut: full(first.netWorth),
          valeurFin: full(last.netWorth)
        }
      )
    : t('Courbes de la valeur nette, du total des actifs et du total des dettes : aucune donnée.');
  return (
    <Card
      title={<HelpSectionTitle title={t('Évolution de la valeur nette')} helpId="patrimoine.valeur-nette.evolution" />}
    >
      <div role="img" aria-label={summary} style={{ width: '100%', height: isMobile ? 240 : 300 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={points} margin={{ top: 8, right: isMobile ? 8 : 20, left: isMobile ? 0 : 12, bottom: 8 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="date" tickFormatter={monthLabel} />
            <YAxis width={isMobile ? 48 : 70} tickFormatter={compact} />
            <Tooltip formatter={full} labelFormatter={label => monthLabel(String(label))} />
            <Legend wrapperStyle={{ whiteSpace: 'normal' }} />
            <Line
              type="monotone"
              dataKey="netWorth"
              name={t('Valeur nette')}
              stroke={CHART_SERIES.primary.color}
              strokeWidth={3}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="totalAssets"
              name={t('Total des actifs')}
              stroke={CHART_SERIES.secondary.color}
              strokeDasharray={CHART_SERIES.secondary.dash}
              strokeWidth={2}
              dot={false}
            />
            <Line
              type="monotone"
              dataKey="totalDebts"
              name={t('Total des dettes')}
              stroke={CHART_SERIES.tertiary.color}
              strokeDasharray={CHART_SERIES.tertiary.dash}
              strokeWidth={2}
              dot={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Typography.Text
        type="secondary"
        style={{ display: 'block', marginTop: 'var(--space-3)', fontSize: 'var(--font-size-sm)' }}
      >
        {t("Les dettes affichées sont celles d'aujourd'hui, à toutes les dates.")}
      </Typography.Text>
    </Card>
  );
};
