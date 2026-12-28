import { Readable } from 'stream';
import { Workbook } from 'exceljs';
import { neutralizeFormulaCell } from '../../src/lib/ai/artifact-formula-guard';
import { buildArtifactCsv, buildArtifactXlsx } from '../../src/lib/ai/artifact-spreadsheet';
import type { CopilotArtifact } from '../../src/lib/ai/contracts';
import { runWithLanguage } from '../../src/i18n';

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

  it('protège les en-têtes et les valeurs du CSV', () => {
    const csv = runWithLanguage('fr', () => buildArtifactCsv(artifact)).toString('utf8');
    expect(csv).toContain('"\'\uFF1DENTETE";"Solde"');
    expect(csv).toContain('"\'\u00A0@SUM(A1)";-1250,5');
    expect(csv).toContain('"-1 250,5";"\'\n=1"');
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
