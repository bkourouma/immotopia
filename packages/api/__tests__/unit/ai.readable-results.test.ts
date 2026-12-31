/** Mois et années lisibles dans les résultats, et libellés français dans les refus de requête. */
import { randomUUID } from 'node:crypto';
import { artifactExportSections } from '../../src/lib/ai/artifact-pdf';
import type { AnalysisTable, CopilotToolContext } from '../../src/lib/ai/contracts';
import { compileDataQuery } from '../../src/lib/ai/data-layer/query';
import { withColumnLabels } from '../../src/lib/ai/data-layer/query/refusal';
import { dataRegistry, rowPermissionKeys } from '../../src/lib/ai/data-layer/registry';
import { chartAnalysisTool } from '../../src/lib/ai/tools/chart-analysis';
import { pivotAnalysisTool } from '../../src/lib/ai/tools/pivot-analysis';

const access = {
  permissions: new Set([...dataRegistry.entities.flatMap(entity => entity.permissions), ...rowPermissionKeys()]),
  features: null,
  ownAssetsOnly: false
};
const compile = (sql: string) => compileDataQuery(sql, { access });

const table: AnalysisTable = {
  kind: 'table',
  id: randomUUID(),
  title: 'Encaissements',
  columns: [
    { key: 'month', label: 'Mois', type: 'date', period: 'month' },
    { key: 'amount', label: 'Montant', type: 'number' }
  ],
  rows: [
    { month: '2024-02-01', amount: 2 },
    { month: '2024-01-01', amount: 1 }
  ],
  provenance: {
    source: 'Paiements',
    href: '/tenant/agency/rental/payments',
    period: '2024',
    calculatedAt: '2025-12-01T00:00:00Z',
    rules: []
  }
};
const ctx = (): CopilotToolContext => ({
  tenantId: 'agency',
  userId: 'owner',
  conversationId: 'chat',
  requestId: 'turn',
  permissions: new Set(['PROPERTIES_VIEW']),
  seenLeaseIds: new Set(),
  signal: new AbortController().signal,
  analysisTables: new Map([[table.id, table]])
});
const artifactOf = (result: { uiEvent?: unknown }) => (result.uiEvent as { artifact: any }).artifact;

describe('regroupement par mois ou par année', () => {
  it('marque la colonne issue d’une troncature au mois ou à l’année, elle seule', () => {
    const { columns } = compile(
      "SELECT date_trunc('month', start_date) AS m, date_trunc('year', start_date) AS y, date_trunc('quarter', start_date) AS q, start_date FROM rental_leases"
    );
    expect(columns.map(column => column.period)).toEqual(['month', 'year', undefined, undefined]);
  });

  it('s’exporte en clair sans toucher aux lignes', () => {
    const [grid] = artifactExportSections(table);
    expect(grid.kind === 'grid' && grid.rows.map(row => row[0])).toEqual(['février 2024', 'janvier 2024']);
    expect(table.rows[0].month).toBe('2024-02-01');
  });

  it('le graphique garde la valeur triée et annonce la période', async () => {
    const chart = artifactOf(
      await chartAnalysisTool.execute(
        { sourceId: table.id, title: 'G', dimension: 'month', measure: 'amount', chartType: 'bar' },
        ctx()
      )
    );
    expect(chart.xPeriod).toBe('month');
    expect(chart.data.map((row: { category: string }) => row.category)).toEqual(['2024-01-01', '2024-02-01']);
    const [grid] = artifactExportSections(chart);
    expect(grid.kind === 'grid' && grid.rows[0][0]).toBe('janvier 2024');
  });

  it('le tableau croisé garde la période de sa dimension et nomme ses colonnes en clair', async () => {
    const values = [{ key: 'amount', operation: 'sum' as const }];
    const inRows = artifactOf(
      await pivotAnalysisTool.execute(
        { sourceId: table.id, title: 'P', rows: ['month'], columns: [], values, filters: [] },
        ctx()
      )
    );
    expect(inRows.columns[0]).toMatchObject({ key: 'month', period: 'month' });
    expect(inRows.rows.map((row: { month: string }) => row.month)).toEqual(['2024-01-01', '2024-02-01']);
    const inColumns = artifactOf(
      await pivotAnalysisTool.execute(
        { sourceId: table.id, title: 'P', rows: ['amount'], columns: ['month'], values, filters: [] },
        ctx()
      )
    );
    expect(inColumns.columns[1].label).toMatch(/^janvier 2024 \//);
  });
});

describe('refus de requête', () => {
  const refusal = (sql: string) => {
    try {
      compile(sql);
    } catch (error) {
      return withColumnLabels((error as Error).message, sql, access, dataRegistry);
    }
    throw new Error('requête acceptée');
  };

  it('ajoute le libellé français au nom technique, qui reste intact', () => {
    const message = refusal('SELECT reference, count(*) FROM properties');
    const label = dataRegistry.entities
      .find(entity => entity.name === 'properties')!
      .columns.find(column => column.name === 'reference')!.label;
    expect(message).toContain(`« reference » (${label})`);
  });

  it('ne libelle pas un nom qui n’est pas une colonne des vues citées', () => {
    expect(refusal('SELECT nope FROM properties')).toContain('« nope » inconnue');
  });
});
