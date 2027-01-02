/**
 * PDF du patrimoine, de la valeur nette et de l'état des lieux en espagnol,
 * chinois et wolof : le document est relu, sans « ? » ni glyphe manquant, avec
 * les données saisies et les formats de date et de nombre de la langue.
 * Aucune traduction précise n'est affirmée.
 */
const mockPrisma = {
  tenant: { findUnique: jest.fn() },
  syndicate: { findFirst: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

import ExcelJS from 'exceljs';
import { runWithLanguage, type Language } from '../../src/i18n';
import type { DocumentBranding } from '../../src/lib/documents/document-branding';
import { buildInspectionPdfModel, renderInspectionPdf } from '../../src/lib/lease-inspections/inspection-pdf';
import type { PatrimoineExportData } from '../../src/lib/patrimoine/export/data';
import type { NetWorthExportData } from '../../src/lib/patrimoine/export/net-worth-data';
import { buildNetWorthPdf } from '../../src/lib/patrimoine/export/net-worth-pdf';
import { buildPatrimoinePdf } from '../../src/lib/patrimoine/export/pdf';
import { buildWorkbook } from '../../src/lib/patrimoine/export/workbook';
import { readPdfText } from '../helpers/pdf-text-extract';

const DATE = new Date('2026-10-01T12:00:00Z');

const CASES = [
  { language: 'es', name: 'Agencia Muñoz', data: 'Señor Peña', date: '01/10/2026', money: '125.000.000,00 XOF' },
  { language: 'zh', name: '阿比让房产公司', data: '张伟的公寓', date: '2026/10/01', money: '125,000,000.00 XOF' },
  { language: 'wo', name: 'Kër Njàŋ', data: 'Ŋoom ŋàññ', date: '01/10/2026', money: '125 000 000,00 XOF' }
] as const;

/** Les lignes chinoises se recollent sans espace. */
const compact = (text: string) => text.replace(/\s+/g, '');

async function check(bytes: Buffer, expected: readonly string[]) {
  const pdf = await readPdfText(bytes);
  expect(pdf.missingGlyphs).toEqual([]);
  expect(pdf.text).not.toContain('?');
  for (const value of expected) expect(compact(pdf.text)).toContain(compact(value));
  return pdf;
}

function patrimoine(data: string): PatrimoineExportData {
  return {
    scope: 'AGENCY',
    generatedAt: DATE,
    overview: {
      totalProperties: 1,
      occupiedProperties: 1,
      occupancyRate: 0.755,
      totalEstimatedValue: 125000000,
      totalLoanBalance: 32000000,
      totalExpensesThisYear: 1500000,
      totalAnnualRent: 9600000
    },
    properties: [
      {
        id: 'p1',
        internalReference: 'REF-001',
        title: data,
        propertyType: 'APPARTEMENT',
        status: 'AVAILABLE',
        address: data,
        valuations: [{ valuatedAt: DATE, estimatedValue: 125000000, currency: 'XOF', method: 'MANUAL' }],
        loans: [
          {
            lender: data,
            capitalAmount: 50000000,
            remainingCapital: 32000000,
            interestRate: 6.5,
            monthlyPayment: 850000,
            currency: 'XOF',
            startDate: DATE,
            endDate: DATE,
            status: 'ACTIVE'
          }
        ],
        expenses: [],
        workPrograms: [
          {
            title: data,
            status: 'PLANNED',
            estimatedCost: 4500000,
            actualCost: null,
            currency: 'XOF',
            plannedDate: DATE,
            completedDate: null
          }
        ],
        documents: [{ type: 'INSURANCE', label: data, expiresAt: DATE, state: 'EXPIRED', daysRemaining: -1 }],
        yield: {
          currentValue: 125000000,
          annualRent: 9600000,
          annualExpenses: 1500000,
          grossYield: 7.68,
          netYield: 6.1,
          netNetYield: 4.2,
          latentCapitalGain: null
        }
      }
    ]
  } as PatrimoineExportData;
}

function netWorth(data: string): NetWorthExportData {
  return {
    generatedAt: DATE,
    asOf: DATE,
    currency: 'XOF',
    totalAssets: 125000000,
    totalDebts: 32000000,
    netWorth: 93000000,
    lowReliabilityShare: 12.5,
    byClass: [{ assetClass: 'REAL_ESTATE', count: 1, value: 125000000, share: 100 }],
    assets: [
      {
        id: 'a1',
        name: data,
        assetClass: 'REAL_ESTATE',
        currency: 'XOF',
        originalValue: 125000000,
        valueXof: 125000000,
        valuatedAt: DATE,
        reliability: 'LOW',
        stale: false
      }
    ],
    excludedAssets: [{ id: 'a2', name: data, assetClass: 'REAL_ESTATE', reason: 'NO_VALUATION' }],
    debts: [
      {
        id: 'd1',
        lender: data,
        assetName: null,
        currency: 'XOF',
        remainingCapital: 32000000,
        valueXof: null,
        endDate: DATE
      }
    ],
    history: [{ date: '2026-09-01', totalAssets: 1, totalDebts: 0, netWorth: 1 }],
    totals: { assets: 2, excludedAssets: 1, debts: 1 },
    truncated: { assets: true, excludedAssets: false, debts: false }
  } as unknown as NetWorthExportData;
}

const branding = (name: string): DocumentBranding => ({
  issuer: {
    kind: 'AGENCY',
    name,
    legalName: null,
    address: null,
    phone: null,
    email: null,
    rccm: null,
    taxId: null
  },
  issuerLogo: null,
  signature: null,
  stamp: null,
  syndicate: null
});

/** État des lieux de sortie sur plusieurs pages, avec photo sautée et photos omises. */
const inspectionModel = (data: string) =>
  buildInspectionPdfModel({
    type: 'EXIT',
    inspectionDate: DATE,
    finalizedAt: DATE,
    tenantPresent: true,
    tenantSignatoryName: null,
    agentSignatoryName: data,
    keysCount: 2,
    meters: { electricity: '12', water: data, gas: null },
    generalComment: `${data} `.repeat(60),
    rooms: Array.from({ length: 4 }, (_, i) => ({
      id: `r${i}`,
      name: data,
      items: Array.from({ length: 12 }, (_, j) => ({
        id: `i${i}-${j}`,
        label: data,
        condition: 'GOOD' as const,
        comment: data,
        kind: 'FURNITURE' as const,
        quantity: 1,
        replacementValue: 1250000
      }))
    })),
    deductions: [{ id: 'x', label: data, amount: 1500.5, source: 'KEYS', roomId: null, itemId: null }],
    lease: { number: 'B1', propertyTitle: data, propertyAddress: data, renterNames: [data], ownerName: data },
    photos: [{ label: data, caption: data, image: null }],
    photosOmitted: 2
  });

beforeEach(() => {
  mockPrisma.tenant.findUnique.mockReset();
});

describe.each(CASES)('$language', ({ language, name, data, date, money }) => {
  const run = <T>(callback: () => T) => runWithLanguage(language as Language, callback);
  beforeEach(() => mockPrisma.tenant.findUnique.mockResolvedValue({ name }));

  it('PDF du patrimoine', async () => {
    await check(await run(() => buildPatrimoinePdf('t1', patrimoine(data))), [name, data, date, money]);
  });

  it('PDF de la situation patrimoniale', async () => {
    await check(await run(() => buildNetWorthPdf('t1', netWorth(data))), [name, data, date, money]);
  });

  it('PDF de l’état des lieux', async () => {
    const { model, bytes } = await run(async () => {
      const built = inspectionModel(data);
      return { model: built, bytes: await renderInspectionPdf(built, branding(name)) };
    });
    const amount = { es: '1.250.000 FCFA', zh: '1,250,000 FCFA', wo: '1 250 000 FCFA' }[language];
    const pdf = await check(bytes, [name, data, date, amount]);
    expect(pdf.pages.length).toBeGreaterThan(1);
    expect(model.fileName).toBe('etat-des-lieux-sortie-2026-10-01.pdf');
  });

  it('classeur : dates dans l’ordre de la langue, nom de feuille refusé par Excel assaini', async () => {
    const buffer = await run(() =>
      buildWorkbook([{ name: 'a/b:c', columns: [{ header: 'd', key: 'd', date: true }], rows: [{ d: DATE }] }])
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const [sheet] = workbook.worksheets;
    expect(sheet.name).toBe('a b c');
    expect(sheet.getColumn(1).numFmt).toBe(language === 'zh' ? 'yyyy/mm/dd' : 'dd/mm/yyyy');
  });
});

describe('fr : du chinois saisi ne fait pas planter', () => {
  beforeEach(() => mockPrisma.tenant.findUnique.mockResolvedValue({ name: '阿比让' }));

  it('patrimoine, valeur nette et état des lieux : Helvetica, « ? » à la place', async () => {
    const data = '张伟';
    const documents = await runWithLanguage('fr', async () => [
      await buildPatrimoinePdf('t1', patrimoine(data)),
      await buildNetWorthPdf('t1', netWorth(data)),
      await renderInspectionPdf(inspectionModel(data), branding(data))
    ]);
    for (const bytes of documents) {
      const pdf = await readPdfText(bytes);
      expect(pdf.text).toContain('??');
      expect(pdf.fonts.sort()).toEqual(['Helvetica', 'Helvetica-Bold']);
    }
  });
});
