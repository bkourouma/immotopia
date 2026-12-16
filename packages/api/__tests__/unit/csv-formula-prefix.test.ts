/**
 * Injection de formule CSV : une seule définition (`lib/csv.ts`
 * `FORMULA_START`) pour l'export courant et l'export complet d'agence.
 */
import { csvCell as sharedCell } from '../../src/lib/csv';
import { csvCell as exportCell } from '../../src/services/tenant-data-export/csv';

const DANGEREUX = [
  '=1+1',
  '+1+1',
  '-1+1',
  '@SUM(A1)',
  '  =1+1',
  ' \t@x',
  '＝1+1',
  '＋1',
  '－1+1',
  '＠x',
  '\t=1',
  '\r=1'
];

describe('préfixe de formule CSV', () => {
  it.each(DANGEREUX)('neutralise %j dans les deux exports', valeur => {
    for (const cell of [sharedCell, exportCell]) {
      const out = cell(valeur as never);
      expect(out.replace(/^"/, '').startsWith("'")).toBe(true);
    }
  });

  it('neutralise toujours un +/- suivi d autre chose qu un nombre ou un telephone', () => {
    for (const v of ['+SUM(1)', '-2+3', '+1+1', '+cmd|calc', '=+225 07', '@+225 07 00 00', '\t+225 07 00 00 00']) {
      expect(sharedCell(v).replace(/^"/, '').startsWith("'")).toBe(true);
    }
  });

  it('ne touche ni les nombres ni le texte courant', () => {
    expect(sharedCell(-350000)).toBe('-350000');
    expect(sharedCell('-350000')).toBe('-350000');
    expect(sharedCell('-')).toBe('-');
    expect(sharedCell('Villa Cocody')).toBe('Villa Cocody');
    expect(sharedCell('-1500')).toBe('-1500');
    expect(sharedCell('+225 07 00 00 00 00')).toBe('+225 07 00 00 00 00');
    expect(sharedCell('+2250700000000')).toBe('+2250700000000');
    expect(exportCell(-12)).toBe('-12');
    expect(exportCell('Villa Cocody')).toBe('Villa Cocody');
  });
});
