/**
 * PDF non officiels (rapports, relevés, bon de caisse, bons de stock) en
 * espagnol, chinois et wolof : relus, sans « ? » ni glyphe manquant. Aucune
 * traduction précise n'est affirmée : les catalogues arrivent à part.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const mockPrisma: any = { tenant: { findUnique: jest.fn() }, syndicate: { findFirst: jest.fn() } };
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

import { PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { runWithLanguage, type Language } from '../../src/i18n';
import { buildCashVoucherPdf } from '../../src/controllers/finance-sites-controller';
import { buildAccountStatementPdf } from '../../src/lib/finance/statement-pdf';
import { buildSlipPdfModel, renderStockPdf } from '../../src/lib/finance/stock-bons-pdf';
import { buildOwnerAccountStatementPdf } from '../../src/lib/syndics/owner-account-statement';
import { generateOccupancyReportPDF, generateRevenueReportPDF } from '../../src/utils/report-generator';
import { readPdfText } from '../helpers/pdf-text-extract';

const SAMPLES = {
  es: { name: 'Agencia Muñoz', label: 'Alquiler del año, señor Peña', date: '01/09/2026' },
  zh: {
    name: '阿比让房产有限公司',
    label: '二〇二六年九月租金（已付）第三栋公寓及停车位与物业管理费用明细',
    date: '2026/09/01'
  },
  wo: { name: 'Kër Njàŋ', label: 'Ŋoom ñëw nañu, ŋàññ', date: '01/09/2026' }
} as const;

type Sample = { name: string; label: string; date: string };

const DAY = new Date('2026-09-01T12:00:00Z');

beforeEach(() => {
  mockPrisma.syndicate.findFirst.mockResolvedValue(null);
});

function useAgency(name: string) {
  mockPrisma.tenant.findUnique.mockResolvedValue({ name, logoUrl: null, financeSettings: null });
}

const branding = (name: string): any => ({
  issuer: {
    kind: 'AGENCY',
    name,
    legalName: null,
    address: 'Cocody, Abidjan',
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

const GENERATORS: Record<string, (s: Sample) => Promise<Buffer>> = {
  'rapport de revenus': s =>
    generateRevenueReportPDF(
      {
        startDate: DAY,
        endDate: DAY,
        totalRevenue: 987654321,
        paymentCount: 2,
        revenuesByProperty: [{ propertyAddress: s.label, revenue: 650000, paymentCount: 2 }],
        revenuesByMonth: []
      },
      'tenant-a'
    ),
  "rapport d'occupation": s =>
    generateOccupancyReportPDF(
      {
        asOfDate: DAY,
        totalProperties: 40,
        occupiedProperties: 20,
        availableProperties: 20,
        occupancyRate: 50,
        properties: Array.from({ length: 30 }, () => ({ address: s.label, status: s.name }))
      },
      'tenant-a'
    ),
  'relevé de tiers': s =>
    buildAccountStatementPdf({
      tenantId: 'tenant-a',
      accountLabel: s.label,
      kind: 'SUPPLIER',
      currency: 'XOF',
      openingBalance: -1234567,
      closingBalance: 7654321,
      periodFrom: DAY,
      periodTo: DAY,
      filteredTotals: { debit: 500000, credit: 425000 },
      movements: Array.from({ length: 70 }, () => ({
        movementDate: DAY,
        type: 'INSTALLMENT',
        label: s.label,
        amountBilled: 1234567,
        amountSettled: 0,
        balanceAfter: 1234567
      })) as any
    }),
  'bon de caisse': s =>
    buildCashVoucherPdf({
      tenantId: 'tenant-a',
      number: '2026-0001',
      beneficiary: s.name,
      amount: 1234567,
      currency: 'XOF',
      reason: s.label,
      voucherDate: DAY,
      siteName: s.label,
      costCategoryLabel: s.name,
      status: 'VALIDATED',
      validatedAt: DAY
    }),
  'relevé de copropriétaire': s =>
    buildOwnerAccountStatementPdf(
      {
        syndicateName: s.name,
        lotNumber: 'A-12',
        ownerName: s.name,
        currency: 'XOF',
        openingBalance: 1234567,
        closingBalance: -2500,
        transactions: Array.from({ length: 80 }, () => ({
          transactionDate: DAY,
          type: 'CHARGE_CALL',
          label: s.label,
          debit: 1234567,
          credit: null,
          balanceAfter: 1234567
        }))
      },
      branding(s.name)
    ),
  'bon de stock': s =>
    renderStockPdf(
      buildSlipPdfModel({
        slip: {
          kind: 'RECEIPT',
          number: 'BR-2026-00001',
          documentDate: DAY,
          createdAt: DAY,
          snapshot: {
            location: s.label,
            site: s.name,
            taker: null,
            requestedBy: null,
            invoice: { reference: 'F-1', supplierName: s.name },
            author: s.name,
            lines: []
          }
        },
        movements: Array.from({ length: 60 }, (_, index) => ({
          id: `m${index}`,
          itemId: 'i1',
          itemReference: 'CIM-35',
          itemLabel: s.label,
          itemUnit: 'sac',
          quantity: 1234.5,
          unitCost: 5250.5,
          totalValue: 6481868,
          currency: 'XOF'
        })) as any,
        attachments: [{ purpose: 'SIGNED_SLIP', removed: false, createdAt: DAY, sha256: 'a'.repeat(64) }] as any,
        ctx: { valuesVisible: true } as any,
        printedAt: DAY
      }),
      branding(s.name)
    )
};

const DECLARED = { es: 'es-ES', zh: 'zh-CN', wo: 'wo-SN' } as const;

async function declaredLanguage(bytes: Buffer): Promise<string | undefined> {
  const catalog = (await PDFDocument.load(bytes, { updateMetadata: false })).catalog;
  return catalog.lookupMaybe(PDFName.of('Lang'), PDFString, PDFHexString)?.decodeText();
}

describe.each(Object.keys(GENERATORS))('PDF : %s', title => {
  it.each(['es', 'zh', 'wo'] as const)('%s : texte relu sans « ? » ni glyphe manquant', async language => {
    const sample = SAMPLES[language];
    useAgency(sample.name);
    const bytes = await runWithLanguage(language, () => GENERATORS[title](sample));
    const pdf = await readPdfText(bytes);

    expect(await declaredLanguage(bytes)).toBe(DECLARED[language]);
    expect(pdf.missingGlyphs).toEqual([]);
    expect(pdf.text).not.toContain('?');
    expect(pdf.text).toContain(sample.label.slice(0, 8));
    expect(pdf.text).toContain(sample.date);
  });

  it.each(['fr', 'en'] as Language[])('%s : des données chinoises ou en ŋ ne font pas lever', async language => {
    const sample = { ...SAMPLES.zh, label: `${SAMPLES.zh.label} ŋ` };
    useAgency(sample.name);
    const pdf = await readPdfText(await runWithLanguage(language, () => GENERATORS[title](sample)));

    expect(pdf.missingGlyphs).toEqual([]);
    expect(pdf.fonts.every(font => font.startsWith('Helvetica'))).toBe(true);
  });
});
