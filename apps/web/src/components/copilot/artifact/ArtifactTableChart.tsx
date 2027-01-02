import React, { Suspense, useId, useMemo, useRef, useState } from 'react';
import { BarChartOutlined, TableOutlined } from '@ant-design/icons';
import { Button, Select, Skeleton, Tooltip } from 'antd';
import { useAssistantTranslation } from '../../../i18n/useAssistantTranslation';
import type { AnalysisTable, CopilotArtifact } from '../../../types/copilot';
import {
  buildTableChart,
  normalizeTableChart,
  proposeTableChart,
  resolveTableChart,
  ROW_COUNT,
  tableChartChoices,
  type TableChartConfig,
  type TableChartType,
  type TableChartView
} from '../../../utils/copilot-artifact-chart';
import { knownEnumLabel } from '../copilot-labels';

// recharts reste hors du bundle de la page : chargé à l'affichage d'un graphique.
const ArtifactChart = React.lazy(() => import('./ArtifactChart'));

/**
 * État « tableau ou graphique » d'un résultat. `views` survit au démontage du
 * panneau (agrandissement, fermeture) ; sans lui, l'état reste local.
 */
export function useTableChart(
  artifact: CopilotArtifact | undefined,
  ready: boolean,
  views?: Map<string, TableChartView>
) {
  const own = useRef(new Map<string, TableChartView>());
  const store = views ?? own.current;
  const [, setRevision] = useState(0);
  const table = ready && artifact?.kind === 'table' ? artifact : undefined;
  const proposal = useMemo(() => table && proposeTableChart(table), [table]);
  const view = table && store.get(table.id);
  const shown = Boolean(view?.shown && proposal);
  const stored = view?.config;
  const config = useMemo(
    () => (shown && table && proposal ? resolveTableChart(table, stored, proposal) : undefined),
    [shown, table, stored, proposal]
  );
  const save = (next: TableChartView) => {
    if (!table) return;
    store.set(table.id, next);
    setRevision(value => value + 1);
  };
  return {
    table,
    config,
    available: Boolean(proposal),
    toggle: () => save({ shown: !shown, config: stored }),
    change: (next: TableChartConfig) => save({ shown: true, config: next })
  };
}

export type TableChartState = ReturnType<typeof useTableChart>;

/** Bascule entre le tableau et son graphique, à côté de « Télécharger ». */
export function TableChartButton({ chart }: { chart: TableChartState }) {
  const { t } = useAssistantTranslation();
  if (!chart.table) return null;
  if (chart.config) {
    return (
      <Button icon={<TableOutlined aria-hidden />} onClick={chart.toggle}>
        {t('Afficher le tableau')}
      </Button>
    );
  }
  const button = (
    <Button icon={<BarChartOutlined aria-hidden />} disabled={!chart.available} onClick={chart.toggle}>
      {t('Créer un graphique')}
    </Button>
  );
  if (chart.available) return button;
  const reason = t('Ces données ne se prêtent pas à un graphique.');
  return (
    <Tooltip title={reason} trigger={['hover', 'focus']}>
      {/* Un bouton désactivé ne reçoit ni survol ni focus : le span porte l'explication. */}
      <span tabIndex={0} title={reason}>
        {button}
      </span>
    </Tooltip>
  );
}

function Setting({
  label,
  value,
  options,
  onChange
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div style={{ display: 'grid', gap: 4, flex: '1 1 140px', minWidth: 0 }}>
      <label htmlFor={id}>{label}</label>
      <Select id={id} value={value} options={options} onChange={onChange} style={{ width: '100%' }} />
    </div>
  );
}

function ChartSettings({
  table,
  config,
  onChange
}: {
  table: AnalysisTable;
  config: TableChartConfig;
  onChange(config: TableChartConfig): void;
}) {
  const { t } = useAssistantTranslation();
  const choices = useMemo(() => tableChartChoices(table, config), [table, config]);
  const typeLabels: Record<TableChartType, string> = {
    bar: t('Barres'),
    horizontal_bar: t('Barres horizontales'),
    line: t('Courbe'),
    area: t('Aires'),
    pie: t('Secteurs'),
    donut: t('Anneau')
  };
  const apply = (change: Partial<TableChartConfig>) => {
    const next = normalizeTableChart(table, { ...config, ...change });
    if (next) onChange(next);
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBlockEnd: 12 }}>
      <Setting
        label={t('Présentation')}
        value={config.chartType}
        options={choices.chartTypes.map(value => ({ value, label: typeLabels[value] }))}
        onChange={value => apply({ chartType: value as TableChartType })}
      />
      <Setting
        label={t('Regrouper par')}
        value={config.dimension}
        options={choices.dimensions}
        onChange={dimension => apply({ dimension })}
      />
      <Setting
        label={t('Valeur')}
        value={config.measure}
        options={choices.measures.map(item =>
          item.value === ROW_COUNT ? { ...item, label: t('Nombre de lignes') } : item
        )}
        onChange={measure => apply({ measure })}
      />
      {choices.aggregations.length > 1 && (
        <Setting
          label={t('Calcul')}
          value={config.aggregation}
          options={choices.aggregations.map(value => ({
            value,
            label: value === 'sum' ? t('Somme') : t('Valeur moyenne')
          }))}
          onChange={value => apply({ aggregation: value === 'average' ? 'average' : 'sum' })}
        />
      )}
      {choices.currencies.length > 1 && (
        <Setting
          label={t('Devise')}
          value={config.currency ?? ''}
          options={choices.currencies.map(value => ({ value, label: value }))}
          onChange={currency => apply({ currency })}
        />
      )}
    </div>
  );
}

export function ArtifactTableChart({
  table,
  config,
  onChange
}: {
  table: AnalysisTable;
  config: TableChartConfig;
  onChange(config: TableChartConfig): void;
}) {
  const { t, locale } = useAssistantTranslation();
  // `t` change à chaque rendu : ce témoin suit la langue et le chargement de son catalogue.
  const language = `${locale} ${t('Nombre de lignes')}`;
  // Référence stable : le graphique garde son zoom d'un rendu à l'autre.
  const chart = useMemo(
    () => buildTableChart(table, config, { t, enumLabel: (value, column) => knownEnumLabel(value, t, column) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [table, config, language]
  );
  return (
    <div>
      <ChartSettings table={table} config={config} onChange={onChange} />
      {chart && (
        <Suspense fallback={<Skeleton active aria-label={t("Chargement de l'écran")} />}>
          <ArtifactChart artifact={chart} />
        </Suspense>
      )}
    </div>
  );
}
