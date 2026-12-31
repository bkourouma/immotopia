import { describe, expect, it } from 'vitest';
import {
  compareCells,
  csvSeparator,
  exportableTable,
  formatArtifactCell,
  neutralizeFormula,
  safeFilename,
  sanitizeArtifact,
  toCsv
} from '../../utils/copilot-artifact';

describe('sanitizeArtifact', () => {
  it('garde les 100 lignes et la pagination d’une liste, et rejette une pagination invalide', () => {
    const list = {
      kind: 'table',
      id: 't',
      title: 'Contacts',
      columns: [{ key: 'name', label: 'Nom' }],
      rows: Array.from({ length: 100 }, (_, i) => ({ name: `C${i}` }))
    };
    const clean = sanitizeArtifact({ ...list, page: { total: 245, offset: 100 } });
    expect(clean).toMatchObject({ page: { total: 245, offset: 100 } });
    expect(clean?.kind === 'table' && clean.rows).toHaveLength(100);
    for (const page of [{ total: -1, offset: 0 }, { total: 2.5, offset: 0 }, { total: '3', offset: 0 }, { total: 3 }]) {
      expect(sanitizeArtifact({ ...list, page })).not.toHaveProperty('page');
    }
  });
  it('conserve les liens de provenance locatifs filtrés et rejette les paramètres libres', () => {
    const provenance = {
      source: 'Paiements locatifs',
      period: '2025-10',
      calculatedAt: '2025-11-01T00:00:00Z',
      rules: []
    };
    const artifact = {
      kind: 'table',
      id: 't',
      title: 'Bilan',
      columns: [{ key: 'amount', label: 'Montant' }],
      rows: [{ amount: 80 }]
    };
    const payments = '/tenant/t1/rental/payments?receivedFrom=2025-10-01&receivedTo=2025-10-31';
    const overdue = '/tenant/t1/rental/installments?dueFrom=2025-10-01&dueTo=2025-10-31&overdue=1';
    const balances = '/tenant/t1/finance/owner-accounts?soldeDu=1';
    for (const href of [payments, overdue, balances]) {
      expect(sanitizeArtifact({ ...artifact, provenance: { ...provenance, href } })).toMatchObject({
        provenance: { href }
      });
    }
    expect(
      sanitizeArtifact({ ...artifact, provenance: { ...provenance, href: payments + '&redirect=//example.invalid' } })
    ).not.toHaveProperty('provenance');
  });
  it('conserve le dessin et la seconde dimension sans accepter une couleur arbitraire', () => {
    const item = sanitizeArtifact({
      kind: 'chart',
      id: 'heat',
      title: 'Chaleur',
      chartType: 'heatmap',
      xKey: 'month',
      groupKey: 'zone',
      groupLabel: 'Zone',
      series: [{ key: 'count', label: 'Nombre' }],
      data: [{ month: 'Janvier', zone: 'Nord', count: 0 }],
      scene: {
        width: 640,
        height: 300,
        marks: [
          { kind: 'rect', x: 1, y: 1, w: 50, h: 30, color: 'E7EDF4' },
          { kind: 'rect', x: 1, y: 1, w: 50, h: 30, color: 'url(https://example.invalid)' },
          { kind: 'rect', x: 1, y: 1, w: 750, h: 30, color: 'FFFFFF' }
        ]
      }
    });
    expect(item).toMatchObject({ groupKey: 'zone', scene: { marks: [{ kind: 'rect', color: 'E7EDF4' }] } });
    expect(item && exportableTable(item)?.rows).toEqual([{ month: 'Janvier', zone: 'Nord', count: 0 }]);
  });
  it('conserve les colonnes et les totaux du tableau croisé pour l’export', () => {
    const columns = Array.from({ length: 51 }, (_, index) => ({ key: `c${index}`, label: `Colonne ${index}` }));
    const table = sanitizeArtifact({
      kind: 'table',
      id: 'pivot',
      title: 'Tableau croisé',
      columns,
      rows: [{ c0: 'Cocody', c49: 7 }],
      totals: { c0: 'Total', c49: 7, c50: 9 }
    });
    if (table?.kind !== 'table') throw new Error('table attendue');
    expect(table.columns).toHaveLength(50);
    expect(table.totals).toMatchObject({ c0: 'Total', c49: 7 });
    expect(table.totals).not.toHaveProperty('c50');
    expect(exportableTable(table)?.rows.at(-1)).toEqual(table.totals);
  });
  it('accepte un tableau, un texte et un graphique bien formés', () => {
    expect(
      sanitizeArtifact({ kind: 'table', id: 't', title: 'T', columns: [{ key: 'a', label: 'A' }], rows: [{ a: 1 }] })
    ).toMatchObject({ kind: 'table', rows: [{ a: 1 }] });
    expect(sanitizeArtifact({ kind: 'markdown', id: 'm', title: 'M', content: 'x' })).toMatchObject({
      kind: 'markdown'
    });
    expect(
      sanitizeArtifact({
        kind: 'chart',
        id: 'c',
        title: 'C',
        chartType: 'bar',
        xKey: 'x',
        series: [{ key: 'y', label: 'Y' }],
        data: [{ x: 'a', y: 2 }]
      })
    ).toMatchObject({ kind: 'chart', chartType: 'bar' });
  });

  it('ignore ce qui est mal formé', () => {
    expect(sanitizeArtifact(null)).toBeNull();
    expect(sanitizeArtifact({ kind: 'table', id: 't', title: 'T' })).toBeNull();
    expect(sanitizeArtifact({ kind: 'table', id: '', title: 'T', columns: [], rows: [] })).toBeNull();
    expect(sanitizeArtifact({ kind: 'inconnu', id: 'x', title: 'T' })).toBeNull();
    expect(
      sanitizeArtifact({ kind: 'chart', id: 'c', title: 'C', chartType: 'radar', xKey: 'x', series: [], data: [] })
    ).toBeNull();
  });

  it('tronque aux limites de l’API et nettoie les cellules', () => {
    const columns = Array.from({ length: 30 }, (_, i) => ({ key: `c${i}`, label: `C${i}` }));
    const rows = Array.from({ length: 1100 }, (_, i) => ({ c0: i, c1: { x: 1 } as unknown as string }));
    const table = sanitizeArtifact({ kind: 'table', id: 't', title: 'T', columns, rows });
    if (table?.kind !== 'table') throw new Error('table attendue');
    expect(table.columns).toHaveLength(20);
    expect(table.rows).toHaveLength(1000);
    expect(table.truncated).toBe(true);
    expect(table.rows[0].c1).toBeNull();

    const md = sanitizeArtifact({ kind: 'markdown', id: 'm', title: 'M', content: 'a'.repeat(30000) });
    if (md?.kind !== 'markdown') throw new Error('texte attendu');
    expect(md.content).toHaveLength(20000);

    const chart = sanitizeArtifact({
      kind: 'chart',
      id: 'c',
      title: 'C',
      chartType: 'line',
      xKey: 'x',
      series: Array.from({ length: 9 }, (_, i) => ({ key: `s${i}`, label: `S${i}` })),
      data: Array.from({ length: 300 }, (_, i) => ({ x: String(i) }))
    });
    if (chart?.kind !== 'chart') throw new Error('graphique attendu');
    expect(chart.series).toHaveLength(6);
    expect(chart.data).toHaveLength(200);
  });
});

describe('CSV', () => {
  it('préfixe d’une apostrophe les cellules texte qui ressemblent à une formule', () => {
    for (const bad of ['=1+1', '+1+1', '-1+1', '@SUM(A1)', '\tx', '\rx']) {
      expect(neutralizeFormula(bad)).toBe(`'${bad}`);
    }
    expect(neutralizeFormula('Villa')).toBe('Villa');
    expect(neutralizeFormula('a=b')).toBe('a=b');
  });

  it('neutralise les formules dans les valeurs et dans les en-têtes', () => {
    const csv = toCsv([{ key: 'a', label: '=HEADER' }], [{ a: '=cmd|calc' }, { a: -5 }, { a: null }], ',');
    expect(csv).toBe("'=HEADER\r\n'=cmd|calc\r\n-5\r\n");
  });

  it('échappe guillemets, séparateurs et sauts de ligne', () => {
    const csv = toCsv(
      [
        { key: 'a', label: 'Nom' },
        { key: 'b', label: 'Note' }
      ],
      [{ a: 'Dupont; Jean', b: 'dit "oui"\nok' }],
      ';'
    );
    expect(csv).toBe('Nom;Note\r\n"Dupont; Jean";"dit ""oui""\nok"');
  });

  it('utilise la virgule décimale avec « ; » et choisit le séparateur selon la langue', () => {
    expect(toCsv([{ key: 'a', label: 'A' }], [{ a: 12.5 }], ';')).toBe('A\r\n12,5');
    expect(toCsv([{ key: 'a', label: 'A' }], [{ a: 12.5 }], ',')).toBe('A\r\n12.5');
    expect(csvSeparator('fr-FR')).toBe(';');
    expect(csvSeparator('ar')).toBe(';');
    expect(csvSeparator('en-US')).toBe(',');
  });
});

describe('mise en forme', () => {
  it('formate nombre, date et vide', () => {
    expect(formatArtifactCell(null, 'number')).toBe('');
    expect(formatArtifactCell(1234.5, 'number')).toMatch(/1\D?234[,.]5/);
    expect(formatArtifactCell('2026-03-05', 'date')).toBe('05/03/2026');
    expect(formatArtifactCell('pas une date', 'date')).toBe('pas une date');
    expect(formatArtifactCell('<b>x</b>')).toBe('<b>x</b>');
  });

  it('trie en plaçant les vides en dernier', () => {
    expect(compareCells(2, 10)).toBeLessThan(0);
    expect(compareCells('a2', 'a10')).toBeLessThan(0);
    expect(compareCells(null, 1)).toBeGreaterThan(0);
    expect(compareCells(1, null)).toBeLessThan(0);
  });
});

describe('safeFilename', () => {
  it('assainit les noms de fichiers', () => {
    expect(safeFilename('Loyers / mars 2026')).toBe('Loyers-mars-2026');
    expect(safeFilename('../../etc/passwd')).toBe('etc-passwd');
    expect(safeFilename('Écarts Été')).toBe('Écarts-Été');
    expect(safeFilename('***')).toBe('artefact');
    expect(safeFilename('a'.repeat(200)).length).toBeLessThanOrEqual(80);
  });
});
