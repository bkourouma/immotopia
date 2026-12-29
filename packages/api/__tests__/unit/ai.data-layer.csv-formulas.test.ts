import { Readable } from 'stream';
import { Workbook } from 'exceljs';
import { neutralizeCommaCsvText, neutralizeFormula as neutralizeFormulaCell } from '../../src/lib/formula-guard';
import { buildArtifactCsv, buildArtifactXlsx } from '../../src/lib/ai/artifact-spreadsheet';
import type { CopilotArtifact } from '../../src/lib/ai/contracts';
import { runWithLanguage } from '../../src/i18n';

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

const artifact: CopilotArtifact = {
  kind: 'table',
  id: 't',
  title: '\u200B=TITRE',
  columns: [
    { key: 'a', label: '\uFF1DENTETE' },
    { key: 'b', label: 'Solde' }
  ],
  rows: [
    { a: '\u00A0@SUM(A1)', b: -1250.5 },
    { a: '-1 250,5', b: '\n=1' }
  ]
};

describe('règle anti-formule des exports serveur', () => {
  it.each(DANGEROUS)('neutralise %j', value => {
    expect(neutralizeFormulaCell(value)).toBe(`'${value}`);
  });

  it.each(UNTOUCHED)('laisse %j', value => {
    expect(neutralizeFormulaCell(value)).toBe(value);
  });

  it('ne touche ni aux nombres ni aux vides', () => {
    expect(neutralizeFormulaCell(-5)).toBe(-5);
    expect(neutralizeFormulaCell(null)).toBeNull();
  });

  it.each([...DANGEROUS, ...COMMA_CASES.map(([value]) => value)])('ne neutralise pas deux fois %j', value => {
    const once = neutralizeFormulaCell(value);
    expect(neutralizeFormulaCell(once)).toBe(once);
    const comma = neutralizeCommaCsvText(value);
    expect(neutralizeCommaCsvText(comma)).toBe(comma);
    expect(comma.startsWith("''")).toBe(false);
  });

  it('protège les en-têtes et les valeurs du CSV', () => {
    const csv = runWithLanguage('fr', () => buildArtifactCsv(artifact)).toString('utf8');
    expect(csv).toContain('"\'\uFF1DENTETE";"Solde"');
    expect(csv).toContain('"\'\u00A0@SUM(A1)";-1250,5');
    expect(csv).toContain('"-1 250,5";"\' =1"');
  });

  it.each(ONE_LINE)('tient %j sur une ligne du CSV', (value, expected) => {
    const table: CopilotArtifact = {
      kind: 'table',
      id: 't',
      title: 'T',
      columns: [{ key: 'a', label: value }],
      rows: [{ a: value }]
    };
    const csv = runWithLanguage('fr', () => buildArtifactCsv(table)).toString('utf8');
    expect(csv.slice(1).split('\r\n').slice(0, 2)).toEqual([`"${expected}"`, `"${expected}"`]);
  });

  it.each(COMMA_CASES)('CSV à virgules : %j', (value, expected) => {
    expect(neutralizeCommaCsvText(value)).toBe(expected);
    const table: CopilotArtifact = {
      kind: 'table',
      id: 't',
      title: 'T',
      columns: [{ key: 'a', label: value }],
      rows: [{ a: value }]
    };
    const written = `"${expected.replace(/"/g, '""')}"`;
    const csv = runWithLanguage('en', () => buildArtifactCsv(table)).toString('utf8');
    expect(csv.slice(1).split('\r\n').slice(0, 2)).toEqual([written, written]);
  });

  it('retire du classeur les caractères interdits en XML, sans abîmer les émojis ni découvrir de formule', async () => {
    const bad = '\uFFFE\uFFFF\uD800\u0000\u0008\u000B\u001F';
    const table: CopilotArtifact = {
      kind: 'table',
      id: 't',
      title: `Titre ${bad}\u{1F3E0}`,
      columns: [{ key: 'a', label: `En\uDC00tête${bad}` }],
      rows: [{ a: `${bad}=1+1` }, { a: 'Villa \u{1F600}\tA\nB' }]
    };
    const workbook = new Workbook();
    await workbook.xlsx.read(Readable.from([await buildArtifactXlsx(table)]));
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('A1').value).toBe('Titre \u{1F3E0}');
    expect(sheet.getCell('A2').value).toBe('Entête');
    expect(sheet.getCell('A3').value).toBe("'=1+1");
    expect(sheet.getCell('A4').value).toBe('Villa \u{1F600}\tA\nB');
  });

  it('protège le titre, les en-têtes et les valeurs du classeur, sans abîmer les nombres', async () => {
    const workbook = new Workbook();
    await workbook.xlsx.read(Readable.from([await buildArtifactXlsx(artifact)]));
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('A1').value).toBe("'\u200B=TITRE");
    expect(sheet.getCell('A2').value).toBe("'\uFF1DENTETE");
    expect(sheet.getCell('A3').value).toBe("'\u00A0@SUM(A1)");
    expect(sheet.getCell('B3').value).toBe(-1250.5);
    expect(sheet.getCell('A4').value).toBe('-1 250,5');
    expect(sheet.getCell('B4').value).toBe("'\n=1");
  });
});
