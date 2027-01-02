import { describe, expect, it } from 'vitest';
import type { AnalysisTable, ArtifactCell } from '../../types/copilot';
import {
  buildTableChart,
  normalizeTableChart,
  proposeTableChart,
  resolveTableChart,
  ROW_COUNT,
  tableChartChoices,
  type TableChartConfig
} from '../../utils/copilot-artifact-chart';
import { sanitizeArtifact } from '../../utils/copilot-artifact';

const texts = {
  t: (text: string, values?: Record<string, unknown>) =>
    text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values?.[key]))
};

function table(
  columns: AnalysisTable['columns'],
  values: ArtifactCell[][],
  extra: Partial<AnalysisTable> = {}
): AnalysisTable {
  return {
    kind: 'table',
    id: 't',
    title: 'Résultat',
    columns,
    rows: values.map(row => Object.fromEntries(columns.map((column, i) => [column.key, row[i]]))),
    ...extra
  };
}

const col = (
  key: string,
  type?: AnalysisTable['columns'][number]['type'],
  extra: Partial<AnalysisTable['columns'][number]> = {}
) => ({ key, label: key, ...(type ? { type } : {}), ...extra });

function draw(source: AnalysisTable, config = proposeTableChart(source)) {
  if (!config) throw new Error('proposition attendue');
  const chart = buildTableChart(source, config, texts);
  if (!chart) throw new Error('graphique attendu');
  return chart;
}
const points = (source: AnalysisTable, config?: TableChartConfig) =>
  draw(source, config ?? proposeTableChart(source)).data.map(row => [row.category, row.value]);

const renters = table(
  [col('name'), col('type'), col('status'), col('roles')],
  Array.from({ length: 53 }, (_, i) => [
    `Locataire ${i}`,
    i % 3 === 0 ? 'Société' : 'Personne',
    i % 10 === 0 ? 'Prospect' : 'Client actif',
    'Locataire'
  ])
);

describe('proposition', () => {
  it('compte les locataires par une colonne parlante, jamais par le nom ni le rôle', () => {
    const config = proposeTableChart(renters);
    expect(config).toMatchObject({ chartType: 'donut', dimension: 'type', measure: ROW_COUNT });
    expect(points(renters)).toEqual([
      ['Personne', 35],
      ['Société', 18]
    ]);
    expect(draw(renters).series[0].label).toBe('Nombre de lignes');
  });

  it('ne propose rien pour des noms uniques ou une colonne constante', () => {
    expect(
      proposeTableChart(
        table(
          [col('name'), col('role')],
          [
            ['A', 'x'],
            ['B', 'x']
          ]
        )
      )
    ).toBeUndefined();
    expect(proposeTableChart(table([col('name')], []))).toBeUndefined();
  });

  it('préfère la courbe sur le temps, barres sous 4 points, sans la ligne de total', () => {
    const columns = [col('due', 'date'), col('rent', 'currency')];
    const source = table(
      columns,
      [
        ['2026-01-31', 100],
        ['2026-01-02', 50],
        ['2026-04-01', 10]
      ],
      { totals: { due: 'Total', rent: 160 } }
    );
    const chart = draw(source);
    expect(chart).toMatchObject({ chartType: 'line', xPeriod: 'month', xLabel: 'due' });
    expect(points(source)).toEqual([
      ['2026-01-01', 150],
      ['2026-02-01', 0],
      ['2026-03-01', 0],
      ['2026-04-01', 10]
    ]);
    expect(
      proposeTableChart(
        table(columns, [
          ['2026-01-31', 1],
          ['2026-02-01', 2]
        ])
      )?.chartType
    ).toBe('bar');
  });

  it('passe à l’année au-delà de 36 mois et garde la période d’une colonne de regroupement', () => {
    const columns = [col('due', 'date'), col('rent', 'number')];
    expect(
      points(
        table(columns, [
          ['2022-05-01', 1],
          ['2026-05-01', 2]
        ])
      )
    ).toEqual([
      ['2022-01-01', 1],
      ['2023-01-01', 0],
      ['2024-01-01', 0],
      ['2025-01-01', 0],
      ['2026-01-01', 2]
    ]);
    const monthly = table(
      [col('month', 'date', { period: 'month' }), col('rent', 'number')],
      [
        ['2022-01-01', 1],
        ['2026-01-01', 2]
      ]
    );
    expect(draw(monthly).xPeriod).toBe('month');
  });

  it('traite une colonne d’années entières comme une dimension', () => {
    const source = table(
      [col('année', 'number'), col('total', 'number')],
      [
        [2024, 5],
        [2026, 7]
      ]
    );
    expect(proposeTableChart(source)).toMatchObject({ dimension: 'année', measure: 'total' });
    expect(points(source)).toEqual([
      ['2024-01-01', 5],
      ['2025-01-01', 0],
      ['2026-01-01', 7]
    ]);
  });

  it('classe les catégories, regroupe en « Autres » sans écraser la vraie', () => {
    const names = ['Autres', ...Array.from({ length: 14 }, (_, i) => `B${i}`)];
    const source = table(
      [col('bien'), col('loyer', 'number')],
      names.map((name, i) => [name, 100 - i])
    );
    const data = points(source);
    expect(data).toHaveLength(13);
    expect(data[0]).toEqual(['Autres', 100]);
    expect(data[12]).toEqual(['Autres (2)', 88 + 87 + 86]);
  });

  it('écarte le reste d’une moyenne avec une notice', () => {
    const source = table(
      [col('bien'), col('taux', 'number', { totals: 'AVERAGE_ONLY' })],
      Array.from({ length: 15 }, (_, i) => [`B${i}`, i])
    );
    const chart = draw(source);
    expect(chart.data).toHaveLength(12);
    expect(chart.notices).toContain('12 catégories affichées sur 15.');
  });
});

describe('colonnes non additionnables', () => {
  const grouped = (extra: Partial<AnalysisTable['columns'][number]>, ...unit: ArtifactCell[]) =>
    table(
      [col('bien'), col('unit'), col('value', 'number', extra)],
      [
        ['A', unit[0] ?? 'x', 10],
        ['A', unit[1] ?? 'x', 20],
        ['B', unit[2] ?? 'y', 30]
      ]
    );
  const choicesFor = (source: AnalysisTable) =>
    tableChartChoices(source, {
      chartType: 'horizontal_bar',
      dimension: 'bien',
      measure: 'value',
      aggregation: 'average'
    });

  it('AVERAGE_ONLY ne propose que la moyenne, sans secteurs', () => {
    const source = grouped({ totals: 'AVERAGE_ONLY' });
    expect(proposeTableChart(source)).toMatchObject({ measure: 'value', aggregation: 'average' });
    expect(choicesFor(source).aggregations).toEqual(['average']);
    expect(choicesFor(source).chartTypes).toEqual(['bar', 'horizontal_bar']);
    expect(draw(source).series[0].label).toBe('Valeur moyenne · value');
  });

  it('NEVER exclut la colonne dès que les lignes se regroupent', () => {
    const source = grouped({ totals: 'NEVER' });
    expect(choicesFor(source).measures.map(item => item.value)).toEqual([ROW_COUNT]);
    expect(proposeTableChart(source)?.measure).toBe(ROW_COUNT);
  });

  it('within : permis seulement si les colonnes citées sont constantes dans chaque groupe', () => {
    const allowed = grouped({ totals: 'NEVER', within: ['unit'] });
    expect(choicesFor(allowed).aggregations).toEqual(['sum', 'average']);
    expect(choicesFor(allowed).chartTypes).not.toContain('pie');
    expect(choicesFor(grouped({ within: ['unit'] }, 'x', 'z')).measures).toHaveLength(1);
    expect(choicesFor(grouped({ within: ['absente'] })).measures).toHaveLength(1);
  });

  it('montre la valeur telle quelle avec une ligne par catégorie, sans secteurs', () => {
    const source = table(
      [col('compte'), col('solde', 'number', { totals: 'NEVER' }), col('loyer', 'number')],
      [
        ['A', 5, 1],
        ['B', 9, 2]
      ]
    );
    const config: TableChartConfig = {
      chartType: 'pie',
      dimension: 'compte',
      measure: 'solde',
      aggregation: 'sum'
    };
    expect(normalizeTableChart(source, config)?.chartType).toBe('horizontal_bar');
    const chart = draw(source, { ...config, chartType: 'bar' });
    expect(chart.series[0].label).toBe('solde');
    expect(chart.data.map(row => row.value)).toEqual([9, 5]);
  });
});

describe('devises, vides et tableaux partiels', () => {
  const amounts = table(
    [col('bien'), col('amount', 'currency'), col('currency')],
    [
      ['A', 10, 'XOF'],
      ['A', 5, 'FCFA'],
      ['B', 7, 'EUR'],
      ['C', 2, 'XOF']
    ]
  );

  it('écarte et signale les lignes sans devise', () => {
    const source = table(
      [col('name'), col('amount', 'currency'), col('currency')],
      [
        ['A', 10, 'XOF'],
        ['A', 5, null],
        ['B', 2, 'FCFA']
      ]
    );
    expect(points(source)).toEqual([
      ['A', 10],
      ['B', 2]
    ]);
    expect(draw(source).notices?.[0]).toContain('XOF');
  });

  it('ne mélange jamais les devises', () => {
    const config = proposeTableChart(amounts);
    expect(config).toMatchObject({ measure: 'amount', currency: 'XOF' });
    const chart = draw(amounts);
    expect(chart.data.map(row => [row.category, row.value])).toEqual([
      ['A', 15],
      ['C', 2]
    ]);
    expect(chart.series[0].label).toBe('Somme · amount · XOF');
    expect(chart.notices?.[0]).toContain('XOF');
    expect(tableChartChoices(amounts, config!).currencies).toEqual(['XOF', 'EUR']);
  });

  it('nomme les cellules vides et ne met pas 0 à une catégorie sans valeur', () => {
    const source = table(
      [col('bien'), col('loyer', 'number')],
      [
        ['A', 1],
        ['', 2],
        ['C', null]
      ]
    );
    expect(points(source)).toEqual([
      ['Non renseigné', 2],
      ['A', 1],
      ['C', null]
    ]);
  });

  it('laisse null les mois vides d’une moyenne', () => {
    const source = table(
      [col('due', 'date'), col('taux', 'number', { totals: 'AVERAGE_ONLY' })],
      [
        ['2026-01-01', 1],
        ['2026-03-01', 3]
      ]
    );
    expect(points(source).map(point => point[1])).toEqual([1, null, 3]);
  });

  it('signale un tableau coupé ou paginé', () => {
    expect(draw({ ...renters, truncated: true }).notices).toEqual([
      'Graphique calculé sur les 53 lignes affichées, pas sur tout le résultat.'
    ]);
    expect(draw({ ...renters, page: { total: 90, offset: 0 } }).notices?.[0]).toContain('53 lignes affichées sur 90');
    expect(draw(renters).notices).toBeUndefined();
  });

  it('plafonne les périodes et garde les plus récentes', () => {
    const source = table(
      [col('due', 'date'), col('v', 'number')],
      [
        ['1700-01-01', 1],
        ['2026-01-01', 2]
      ]
    );
    const chart = draw(source);
    expect(chart.data).toHaveLength(200);
    expect(chart.data[199].category).toBe('2026-01-01');
    expect(chart.notices?.[0]).toContain('200 périodes');
  });
});

describe('réglages conservés', () => {
  it('garde un réglage valide, sinon repart de la proposition', () => {
    const proposal = proposeTableChart(renters)!;
    const chosen = { ...proposal, dimension: 'status', chartType: 'bar' as const };
    expect(resolveTableChart(renters, chosen, proposal)).toBe(chosen);
    expect(resolveTableChart(renters, { ...chosen, dimension: 'disparue' }, proposal)).toBe(proposal);
  });
});

describe('sanitizeArtifact', () => {
  it('conserve totals et within, aux valeurs exactes et bornés', () => {
    const clean = sanitizeArtifact({
      kind: 'table',
      id: 't',
      title: 'x',
      columns: [
        { key: 'a', totals: 'NEVER', within: [...Array.from({ length: 25 }, (_, i) => `c${i}`), 3] },
        { key: 'b', totals: 'AVERAGE_ONLY', within: 'c' },
        { key: 'c', totals: 'never', within: [] }
      ],
      rows: []
    });
    if (clean?.kind !== 'table') throw new Error('tableau attendu');
    expect(clean.columns[0].within).toHaveLength(20);
    expect(clean.columns[1]).toMatchObject({ totals: 'AVERAGE_ONLY' });
    expect(clean.columns[1].within).toBeUndefined();
    expect(clean.columns[2]).toEqual({ key: 'c', label: 'c' });
  });
});
