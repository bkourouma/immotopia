import { Workbook } from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CopilotArtifact } from '../../types/copilot';
import { downloadCsv, downloadXlsx } from '../../utils/copilot-artifact-export';
import { toGuardedCsv } from '../../utils/copilot-artifact-csv';
import { neutralizeCommaCsvText, neutralizeFormula as neutralizeFormulaCell } from '../../utils/formula-guard';
import { saveBlob } from '../../utils/save-blob';

vi.mock('../../utils/save-blob', () => ({ saveBlob: vi.fn() }));

// Même liste de cas côté API et côté web : la règle est copiée, pas partagée.
const DANGEROUS = [
  '=1+1',
  '-1+2',
  '-SUM(A1)',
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
  '-1 25',
  // Cas repris de la règle des autres exports (PR 311).
  '=HYPERLINK("http://exemple.test";"x")',
  "=cmd|' /C calc'!A0",
  '+1+1',
  '+SUM(1)',
  '+cmd|calc',
  '-2+3',
  '- point de liste',
  '\u207AA1',
  '\u202F=1',
  '\u3164=1',
  '\u0000=1',
  '\r=1',
  '\u2028=1',
  '\t+225 07 00 00 00',
  '=+225 07',
  '@+225 07 00 00',
  '+225 07 00 00 00+A1',
  '+225 07 00 00 00\n=1'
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
  "'=1",
  ' ',
  '2026-12-28',
  '28/12/2026',
  '2026-12-28T10:00:00.000Z',
  '1 250 000',
  '+1',
  '+5',
  '-350000',
  '-12,5',
  '-1\u202F250\u202F000',
  '+2250700000000',
  '+225 07 00 00 00 00',
  '+33 (0)1.23.45.67.89',
  '-',
  ' - '
];

const ONE_LINE: Array<[string, string]> = [
  ['a\r\nb', 'a b'],
  ['a\rb\nc', 'a b c'],
  ['a\u2028b\u2029c\u0085d', 'a b c d'],
  ['\n=1', "' =1"],
  ['\r\n=1', "' =1"],
  ['\rx', "' x"],
  ['\u2028=1', "' =1"]
];

// Excel découpe un CSV à virgules sur « ; » : reproduit dans Excel avec un guillemet ou un « ; » dans une cellule.
const COMMA_CASES: Array<[string, string]> = [
  ["Koné;=cmd|' /C calc'!A0;x", "Koné;'=cmd|' /C calc'!A0;x"],
  ['x;=1+1;', "x;'=1+1;"],
  ['x;"=1+1;', 'x;\'"=1+1;'],
  ['x;""=1+1', 'x;\'""=1+1'],
  ['x;" "@A1', 'x;\'" "@A1'],
  ['=1+1', "'=1+1"],
  ['Client;VIP;-5', 'Client;VIP;-5'],
  ['Résidence "A";"B"', 'Résidence "A";"B"']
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

  it.each(ONE_LINE)('tient %j sur une ligne du CSV', (value, expected) => {
    const csv = toGuardedCsv([{ key: 'a', label: value }], [{ a: value }], ';');
    expect(csv.split('\r\n')).toEqual([expected, expected]);
  });

  it('met entre guillemets les deux séparateurs', () => {
    expect(toGuardedCsv([{ key: 'a', label: 'A' }], [{ a: 'x;=1' }, { a: 'x,=1' }], ',')).toBe(
      'A\r\n"x;\'=1"\r\n"x,=1"'
    );
  });

  it.each(COMMA_CASES)('CSV à virgules : %j', (value, expected) => {
    expect(neutralizeCommaCsvText(value)).toBe(expected);
    // Le CSV navigateur ne met entre guillemets que les cellules qui en ont besoin.
    const written = /["\t;,]/.test(expected) ? `"${expected.replace(/"/g, '""')}"` : expected;
    expect(toGuardedCsv([{ key: 'a', label: value }], [{ a: value }], ',').split('\r\n')).toEqual([written, written]);
  });

  it.each([...DANGEROUS, ...COMMA_CASES.map(([value]) => value)])('ne neutralise pas deux fois %j', value => {
    const once = neutralizeFormulaCell(value);
    expect(neutralizeFormulaCell(once)).toBe(once);
    const comma = neutralizeCommaCsvText(value);
    expect(neutralizeCommaCsvText(comma)).toBe(comma);
    expect(comma.startsWith("''")).toBe(false);
  });

  it("ne met qu'une apostrophe dans le classeur téléchargé", async () => {
    const artifact: CopilotArtifact = {
      kind: 'table',
      id: 't',
      title: 'T',
      columns: [{ key: 'a', label: '=ENTETE' }],
      rows: [{ a: '\n=1' }, { a: -5 }],
      provenance: {
        source: '@source',
        href: '/tenant/x/rental',
        period: '2026',
        calculatedAt: '2026-12-28T00:00:00Z',
        rules: ['=regle']
      }
    };
    await downloadXlsx(artifact);
    const blob = vi.mocked(saveBlob).mock.calls[0][0];
    const data = await new Promise<ArrayBuffer>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blob);
    });
    const workbook = new Workbook();
    await workbook.xlsx.load(data);
    const [sheet, provenance] = workbook.worksheets;
    expect(sheet.getCell('A1').value).toBe("'=ENTETE");
    expect(sheet.getCell('A2').value).toBe("'\n=1");
    expect(sheet.getCell('A3').value).toBe(-5);
    const texts: unknown[] = [];
    provenance.eachRow(row => row.eachCell(cell => texts.push(cell.value)));
    expect(texts).toContain("'@source");
    expect(texts).toContain("'=regle");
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
