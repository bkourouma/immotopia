import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CopilotArtifact } from '../../types/copilot';
import { downloadCsv } from '../../utils/copilot-artifact-export';
import { neutralizeFormulaCell, toGuardedCsv } from '../../utils/copilot-formula-guard';
import { saveBlob } from '../../utils/save-blob';

vi.mock('../../utils/save-blob', () => ({ saveBlob: vi.fn() }));

// Même liste de cas côté API et côté web : la règle est copiée, pas partagée.
const DANGEROUS = [
  '=1+1',
  '+1',
  '-1+2',
  '-SUM(A1)',
  '-',
  '+225 07 00 00 00 00',
  '@SUM(A1)',
  '\uFF1D1+1',
  '\uFF0B1',
  '\uFF0Dcmd',
  '\uFF20SUM(A1)',
  '\uFE66A1',
  '\uFE62A1',
  '\uFE63A1',
  '\uFE6BA1',
  '\u2212A1',
  ' =1',
  '   -cmd',
  '\u00A0=1',
  '\u2003=1',
  '\u3000@a',
  '\u200B=1',
  '\u200C=1',
  '\u200D=1',
  '\u2060=1',
  '\uFEFF=1',
  '\u200E=1',
  '\u200F+a',
  '\u202E=1',
  '\u061C=1',
  '\u2066=1',
  '\u00AD=1',
  '\u2800=1',
  '\t=1',
  '\n=1',
  '\r\n=1',
  '\tx',
  '\rx',
  ' \u200B\t\n\uFF1D1',
  ' -5',
  '-12,5 %',
  '-1 25'
];
const UNTOUCHED = [
  '',
  'Villa',
  'a=b',
  'Total - net',
  '\u2014',
  '\u2013 note',
  '\u200BVilla',
  '12,5',
  '-5',
  '-12.5',
  '-1 250,5',
  '-1\u00A0250,5',
  '-1\u202F250,5',
  '-1,250.50',
  '-1.250,50',
  '\u22125',
  "'=1"
];

const readBlob = (blob: Blob) =>
  new Promise<string>(resolve => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });

describe('règle anti-formule des exports navigateur', () => {
  afterEach(() => vi.mocked(saveBlob).mockClear());

  it.each(DANGEROUS)('neutralise %j', value => {
    expect(neutralizeFormulaCell(value)).toBe(`'${value}`);
  });

  it.each(UNTOUCHED)('laisse %j', value => {
    expect(neutralizeFormulaCell(value)).toBe(value);
  });

  it('ne touche ni aux nombres ni aux vides', () => {
    expect(neutralizeFormulaCell(-5)).toBe(-5);
    expect(neutralizeFormulaCell(null)).toBeNull();
    expect(toGuardedCsv([{ key: 'a', label: 'A' }], [{ a: -12.5 }, { a: null }], ';')).toBe('A\r\n-12,5\r\n');
  });

  it('met entre guillemets les deux séparateurs', () => {
    expect(toGuardedCsv([{ key: 'a', label: 'A' }], [{ a: 'x;=1' }, { a: 'x,=1' }], ',')).toBe('A\r\n"x;=1"\r\n"x,=1"');
  });

  it('protège en-têtes, valeurs et provenance du CSV téléchargé', async () => {
    const artifact: CopilotArtifact = {
      kind: 'table',
      id: 't',
      title: 'T',
      columns: [{ key: 'a', label: '\uFF1DENTETE' }],
      rows: [{ a: '\u200B=1' }, { a: '-1 250,5' }],
      provenance: {
        source: '\u00A0@source',
        href: '/tenant/x/rental',
        period: '-1 250,5',
        calculatedAt: '2026-12-28T00:00:00Z',
        rules: ['\t=regle']
      }
    };
    downloadCsv(artifact);
    const csv = await readBlob(vi.mocked(saveBlob).mock.calls[0][0]);
    expect(csv).toContain('\'\uFF1DENTETE\r\n\'\u200B=1\r\n"-1 250,5"');
    expect(csv).toContain("'\u00A0@source");
    expect(csv).toContain("'\t=regle");
  });
});
