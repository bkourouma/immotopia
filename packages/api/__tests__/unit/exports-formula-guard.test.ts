/* eslint-disable @typescript-eslint/no-explicit-any -- `Buffer` d'exceljs vs celui de Node, mocks Prisma. */
/**
 * Chaque point d'écriture CSV/Excel de l'API applique la règle commune
 * (`lib/formula-guard.ts`), et les fichiers relus par une machine restent
 * identiques octet pour octet sur des données ordinaires.
 */
const listFindFirst = jest.fn();
const subscriberFindMany = jest.fn();
const subscriberFindUnique = jest.fn(async () => null);
const subscriberCreate = jest.fn(async (_args: any) => ({}));
jest.mock('../../src/utils/database', () => ({
  prisma: {
    newsletterList: { findFirst: (...a: any[]) => listFindFirst(...a) },
    newsletterSubscriber: {
      findMany: (...a: any[]) => subscriberFindMany(...a),
      findUnique: () => subscriberFindUnique(),
      create: (a: any) => subscriberCreate(a)
    }
  }
}));
jest.mock('../../src/services/email-service', () => ({ emailService: { sendEmail: jest.fn() } }));
jest.mock('../../src/services/newsletter-campaign.service', () => ({
  escapeHtml: (v: string) => v,
  resolveRecipients: jest.fn()
}));

import ExcelJS from 'exceljs';
import { csvCell as sharedCell, toCsvString } from '../../src/lib/csv';
import { csvCell as tenantCell } from '../../src/services/tenant-data-export/csv';
import { buildWorkbook } from '../../src/lib/patrimoine/export/workbook';
import { toCsv, toXlsx } from '../../src/lib/accounting-exports/service';
import { assistantUsageCsv } from '../../src/lib/ai/provider-usage-report';
import { generateRevenueReportExcel } from '../../src/utils/report-generator';
import { GENERIC_CSV_ADAPTER } from '../../src/lib/direct-debit/file-formats/generic-csv';
import { exportToCsv, importFromCsv } from '../../src/services/newsletter-subscriber.service';
import { neutralizeCommaCsvText, neutralizeFormula } from '../../src/lib/formula-guard';
import { FORMULA_TEXTS, SAFE_TEXTS } from '../helpers/formula-guard-cases';

const quoted = (text: string) => `"${text.replace(/"/g, '""')}"`;
const load = async (buffer: Buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  return workbook;
};
/** Colonne A à partir de la ligne 2. */
const column = (sheet: ExcelJS.Worksheet, count: number, index = 1) =>
  Array.from({ length: count }, (_, i) => sheet.getRow(i + 2).getCell(index).value);
/** La relecture XML altère les sauts de ligne et contrôles : on ne juge que l'apostrophe. */
const expectNeutralized = (values: unknown[]) => {
  expect(values.filter(v => typeof v !== 'string' || !v.startsWith("'"))).toEqual([]);
};
/** `''` peut être relu `null`. */
const plainSafe = SAFE_TEXTS.filter(v => v !== '');

describe.each([
  ['lib/csv « ; »', (v: string) => sharedCell(v, ';'), neutralizeFormula, /[;"\r\n\t]/],
  ['lib/csv « , »', (v: string) => sharedCell(v, ','), neutralizeCommaCsvText, /[,"\r\n\t]/],
  ['export d’agence', (v: string) => tenantCell(v), neutralizeFormula, /[";\r\n]/]
] as const)('%s', (_name, cell, rule, needsQuotes) => {
  it.each([...FORMULA_TEXTS, ...SAFE_TEXTS])('%j', value => {
    const text = rule(value) as string;
    expect(cell(value)).toBe(needsQuotes.test(text) ? quoted(text) : text);
  });
});

it('lib/csv « , » : neutralise aussi chaque morceau après « ; » ou un saut de ligne', () => {
  expect(sharedCell('x;=1+1', ',')).toBe("x;'=1+1");
  expect(sharedCell('x;=1+1', ';')).toBe('"x;=1+1"');
});

describe('classeurs Excel', () => {
  it('patrimoine : cellules et en-têtes', async () => {
    const texts = [...FORMULA_TEXTS, ...plainSafe];
    const workbook = await load(
      await buildWorkbook([
        {
          name: 'S',
          columns: [
            { header: '=1+1', key: 'a' },
            { header: 'Montant', key: 'n', money: true }
          ],
          rows: texts.map(a => ({ a, n: -350000 }))
        }
      ])
    );
    const sheet = workbook.getWorksheet('S')!;
    expect(sheet.getCell('A1').value).toBe("'=1+1");
    const values = column(sheet, texts.length);
    expectNeutralized(values.slice(0, FORMULA_TEXTS.length));
    const safe = values.slice(FORMULA_TEXTS.length);
    expect(safe).toEqual(plainSafe);
    expect(sheet.getCell('B2').value).toBe(-350000);
  });

  it('exports comptables : libellé hostile neutralisé, solde négatif resté nombre', async () => {
    const texts = [...FORMULA_TEXTS, ...plainSafe];
    const workbook = await load(
      await toXlsx([{ sheet: 'S', headers: ['=1+1', 'Solde'], rows: texts.map(a => [a, -350000.5]), money: [1] }])
    );
    const sheet = workbook.getWorksheet('S')!;
    expect(sheet.getCell('A1').value).toBe("'=1+1");
    const values = column(sheet, texts.length);
    expectNeutralized(values.slice(0, FORMULA_TEXTS.length));
    expect(values.slice(FORMULA_TEXTS.length)).toEqual(plainSafe);
    expect(sheet.getCell('B2').value).toBe(-350000.5);
  });

  it('rapport de revenus : adresse hostile', async () => {
    const texts = [...FORMULA_TEXTS, ...plainSafe];
    const workbook = await load(
      await generateRevenueReportExcel(
        {
          startDate: new Date('2026-01-01'),
          endDate: new Date('2026-12-31'),
          totalRevenue: 0,
          paymentCount: 0,
          revenuesByProperty: texts.map(propertyAddress => ({ propertyAddress, revenue: -5, paymentCount: 1 })),
          revenuesByMonth: []
        },
        't1'
      )
    );
    const sheet = workbook.worksheets[1];
    const values = column(sheet, texts.length);
    expectNeutralized(values.slice(0, FORMULA_TEXTS.length));
    expect(values.slice(FORMULA_TEXTS.length)).toEqual(plainSafe);
    expect(sheet.getCell('B2').value).toBe(-5);
  });
});

it('rapport d’usage IA : règle commune', () => {
  for (const value of [...FORMULA_TEXTS, ...SAFE_TEXTS]) {
    const csv = assistantUsageCsv({
      from: '2026-01-01',
      to: '2026-01-31',
      hasNext: false,
      items: [{ agency: value, calls: 1 } as any]
    });
    expect(csv).toContain(`;"2026-01-31";${quoted(neutralizeFormula(value) as string)};`);
  }
});

describe('fichiers relus par une machine : sortie inchangée (figée)', () => {
  it('remise bancaire GENERIC_CSV', () => {
    const out = GENERIC_CSV_ADAPTER.build({
      reference: 'REM-2026-0001',
      creditorIdentifier: 'CI00ZZZ123456',
      creditorLabel: 'Agence Les Rôniers - Cocody',
      collectionDate: new Date('2027-01-05T00:00:00.000Z'),
      lines: [
        {
          reference: 'REM-2026-0001-001',
          mandateReference: 'MDT-000123',
          mandateSignedAt: new Date('2026-03-15T00:00:00.000Z'),
          holderName: "N'Guessan Aya",
          iban: 'CI93CI0080111301134291200589',
          amount: 250000,
          periodMonth: 1,
          periodYear: 2027,
          leaseNumber: 'BAIL-2026-014'
        },
        {
          reference: 'REM-2026-0001-002',
          mandateReference: 'MDT-000124',
          mandateSignedAt: null,
          holderName: 'Koffi; Jean',
          iban: 'CI93CI0080111301134291200590',
          amount: -1250.5,
          periodMonth: 1,
          periodYear: 2027,
          lotNumber: 'A-12'
        }
      ]
    } as any);
    expect(out.toString('utf8')).toBe(
      '\uFEFFreference_remise;numero_emetteur;creancier;date_echeance;reference_operation;reference_mandat;' +
        'date_signature_mandat;titulaire;iban;montant;devise;libelle\r\n' +
        'REM-2026-0001;CI00ZZZ123456;Agence Les Rôniers - Cocody;2027-01-05;REM-2026-0001-001;MDT-000123;' +
        "2026-03-15;N'Guessan Aya;CI93CI0080111301134291200589;250000;XOF;LOYER 01/2027 BAIL-2026-014\r\n" +
        'REM-2026-0001;CI00ZZZ123456;Agence Les Rôniers - Cocody;2027-01-05;REM-2026-0001-002;MDT-000124;' +
        ';"Koffi; Jean";CI93CI0080111301134291200590;-1250.50;XOF;CHARGES LOT A-12 01/2027'
    );
  });

  it('CSV comptable « ; »', () => {
    const out = toCsv({
      sheet: 'S',
      headers: ['Date', 'Compte', 'Référence', 'Libellé', 'Solde'],
      rows: [
        ['05/01/2027', '411000', 'FA-2027-001', 'Loyer - janvier', -350000],
        ['06/01/2027', '521000', '-', 'Virement CI93 CI008 ; agence', -1250.5],
        ['07/01/2027', '706000', '+225 07 00 00 00 00', '-12,5', 0]
      ],
      money: [4]
    });
    expect(out).toBe(
      '\uFEFFDate;Compte;Référence;Libellé;Solde\r\n' +
        '05/01/2027;411000;FA-2027-001;Loyer - janvier;-350000\r\n' +
        '06/01/2027;521000;-;"Virement CI93 CI008 ; agence";-1250,5\r\n' +
        '07/01/2027;706000;+225 07 00 00 00 00;-12,5;0\r\n'
    );
  });

  it('CSV comptable « , »', () => {
    const out = toCsvString([
      ['Date', 'Compte', 'Libellé', 'Solde'],
      [new Date('2027-01-05T00:00:00.000Z'), '411000', 'Loyer, janvier ; lot A-12', -350000.5]
    ]);
    expect(out).toBe(
      '\uFEFFDate,Compte,Libellé,Solde\r\n2027-01-05T00:00:00.000Z,411000,"Loyer, janvier ; lot A-12",-350000.5'
    );
  });
});

it('newsletter : un export puis un import rendent les valeurs d’origine', async () => {
  const originals = [
    { email: '+tag@exemple.test', name: '=1+1' },
    { email: '-contact@exemple.test', name: '+SUM(A1)' },
    { email: 'a@exemple.test', name: '@Aya' },
    { email: 'b@exemple.test', name: "N'Guessan, Aya" },
    { email: 'c@exemple.test', name: "'Tanti' Awa" }
  ];
  listFindFirst.mockResolvedValue({ id: 'l1', tenantId: 't1', type: 'MANUAL' });
  subscriberFindMany.mockResolvedValue(originals.map(o => ({ ...o, status: 'ACTIVE' })));
  const csv = await exportToCsv('t1', 'l1');
  await importFromCsv('t1', 'l1', Buffer.from(csv, 'utf-8'));
  expect(subscriberCreate.mock.calls.map(([a]) => ({ email: a.data.email, name: a.data.name }))).toEqual(originals);
});
