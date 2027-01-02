/**
 * Langues des pièces officielles et de l'autorisation de prélèvement : demandées
 * en `es`, `zh` ou `wo`, les pièces officielles sortent en français ;
 * l'autorisation est traduite en `es` et `zh`, française en `wo`. Les catalogues
 * sont simulés : aucune traduction réelle n'est affirmée ici.
 */
jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/services/audit-service', () => ({ recordAuditEvent: jest.fn(), logAuditEvent: jest.fn() }));

const mockCatalog = (mark: string): Record<string, string> =>
  Object.fromEntries(
    [
      'Tél.',
      'RCCM',
      'Copropriété',
      'Signatures',
      'AUTORISATION DE PRÉLÈVEMENT',
      'Créancier (bénéficiaire du prélèvement)',
      'Nom',
      "Numéro d'émetteur",
      'À renseigner par le créancier',
      'Banque du créancier',
      'Débiteur (titulaire du compte à débiter)',
      'Titulaire du compte',
      'Locataire',
      'IBAN',
      'Code banque',
      'Conditions du prélèvement',
      'Bail',
      'Bien loué',
      'Jour de prélèvement',
      'Montant maximal',
      'Sans plafond',
      'des appels de charges de copropriété de ce lot',
      'du loyer et des charges de mon bail',
      'Fait à ____________________, le ____ / ____ / ________',
      'Signature du titulaire du compte',
      '(précédée de « Bon pour autorisation »)',
      'Le créancier',
      'MANDAT DE GESTION',
      'MANDAT DE VENTE SIMPLE',
      'Les parties'
    ].map(key => [key, `${mark} ${key.startsWith('Fait') ? '____ / ____' : ''}`.trim()])
  );
const mockSentences = (mark: string): Record<string, string> => ({
  'Référence du mandat : {{reference}}': `${mark} {{reference}}`,
  'Autorisation de prélèvement {{reference}}': `${mark} {{reference}}`,
  'Le {{day}} de chaque mois': `${mark} {{day}}`,
  "En signant ce formulaire, j'autorise {{creditor}} à envoyer des instructions à ma banque pour débiter mon compte, et ma banque à débiter mon compte conformément à ces instructions, au titre {{purpose}}. Je peux révoquer cette autorisation à tout moment en prévenant le créancier et ma banque par écrit. Je serai prévenu avant chaque prélèvement.": `${mark} {{creditor}} {{purpose}} ${mark.repeat(40)}`,
  'Ce document est à signer, à remettre au créancier et à déposer auprès de la banque du débiteur. Il contient des coordonnées bancaires : ne le laissez pas à la portée de tiers.':
    mark
});
jest.mock('../../src/i18n/locales/es.json', () => ({ ...mockCatalog('Año'), ...mockSentences('Año') }));
jest.mock('../../src/i18n/locales/zh.json', () => ({ ...mockCatalog('授权'), ...mockSentences('授权') }));
jest.mock('../../src/i18n/locales/wo.json', () => ({ ...mockCatalog('Ŋaam'), ...mockSentences('Ŋaam') }));

import { PDFDocument } from 'pdf-lib';
import { runWithLanguage, type Language } from '../../src/i18n';
import { prisma } from '../../src/utils/database';
import { renderManagementMandatePdf } from '../../src/lib/properties/management-mandate-pdf';
import { renderSaleMandatePdf } from '../../src/lib/sales/mandate-pdf';
import { renderAuthorizationPdf } from '../../src/lib/direct-debit/authorization-pdf';
import type { DocumentBranding } from '../../src/lib/documents/document-branding';
import { renderClauseDocumentPdf } from '../../src/lib/documents/clause-document-pdf';
import { renderSaleAgreementPdf, type AgreementPdfData } from '../../src/lib/sales/agreement-pdf';
import { sealSignedPdf } from '../../src/lib/signature/seal';
import {
  buildPlatformInvoicePdf,
  type PlatformInvoicePdfPayload
} from '../../src/lib/subscription/platform-invoice-pdf';
import { renderChargeCallNoticePdf, type ChargeCallNoticeData } from '../../src/lib/syndics/charge-call-notice-pdf';
import { readPdfText } from '../helpers/pdf-text-extract';

const OTHERS: Language[] = ['es', 'zh', 'wo'];

const branding: DocumentBranding = {
  issuer: {
    kind: 'AGENCY',
    name: 'Agence Test',
    legalName: null,
    address: 'Cocody, Abidjan',
    phone: '+225 27 00 00',
    email: 'contact@agence.test',
    rccm: 'CI-ABJ-1',
    taxId: '123'
  },
  issuerLogo: null,
  signature: null,
  stamp: null,
  syndicate: { name: 'Résidence Test', address: null, registrationNo: 'IM-1', cadastralReference: null, logo: null }
};

const notice: ChargeCallNoticeData = {
  chargeCallId: 'call-1',
  period: { label: 'T1 2027' } as ChargeCallNoticeData['period'],
  issuedAt: '2027-01-05',
  dueDate: '2027-01-31',
  currency: 'FCFA',
  amount: 150000,
  advanceImputed: 10000,
  paid: 0,
  outstanding: 140000,
  lot: { number: 'A-12', type: 'Appartement', label: null },
  coowner: { name: 'Awa Traoré', address: 'Cocody' },
  paymentMethods: [{ type: 'CASH', label: 'Caisse', provider: null, accountRef: null }]
};

const agreement: AgreementPdfData = {
  number: 'CV-2027-0001',
  price: 25000000,
  depositAmount: 1000000,
  depositHolder: 'NOTARY',
  notaryName: 'Koffi',
  expectedDeedDate: '2027-03-01',
  financing: 'LOAN',
  seller: { name: 'Awa Traoré' },
  buyer: { name: 'Société Test', company: true, representative: 'Jean Kouadio' },
  property: { title: 'Villa', reference: 'B-1', address: 'Cocody', zone: null },
  currency: 'XOF',
  conditions: [{ label: 'Obtention du prêt', dueDate: '2027-02-01' }],
  milestones: [{ label: 'Acompte', dueDate: null, amount: 500000 }]
};

const invoice: PlatformInvoicePdfPayload = {
  invoiceNumber: 'F-2027-1',
  nature: 'PERIOD',
  status: 'ISSUED',
  issueDate: new Date('2027-01-01'),
  dueDate: new Date('2027-01-15'),
  periodStart: new Date('2027-01-01'),
  periodEnd: new Date('2027-02-01'),
  currency: 'FCFA',
  issuer: {
    name: 'Éditeur Test',
    address: 'Abidjan',
    phone: '+225 01',
    email: null,
    rccm: 'CI-1',
    taxId: '9'
  } as never,
  customer: { name: 'Agence Test', address: null, taxId: null, email: null, phone: null } as never,
  lines: [{ kind: 'PACK' as never, label: 'Abonnement', quantity: 1, unitPrice: 1000, amount: 1000 }],
  amountExclTax: 1000,
  taxRate: 18,
  taxAmount: 180,
  amountTotal: 1180
};

const clauses = {
  title: 'Mandat de gestion',
  sections: [{ title: 'Parties', rows: [{ label: 'Mandant', value: 'Awa Traoré' }], paragraphs: ['Clause unique.'] }],
  signatures: [{ role: 'Le mandant', name: 'Awa Traoré' }],
  closing: 'Document établi pour signature.'
};

const OFFICIAL: Array<[string, () => Promise<Buffer>]> = [
  ['avis d’appel de charges', () => renderChargeCallNoticePdf(notice, branding)],
  ['document à clauses', () => renderClauseDocumentPdf(clauses, branding)],
  ['compromis de vente', () => renderSaleAgreementPdf(agreement, branding)],
  ['facture de plateforme', () => buildPlatformInvoicePdf(invoice)]
];

const read = async (language: Language, render: () => Promise<Buffer>) =>
  readPdfText(await runWithLanguage(language, render));

describe.each(OFFICIAL)('pièce officielle : %s', (_name, render) => {
  it.each(OTHERS)('sort en français pour une requête %s', async language => {
    const french = await read('fr', render);
    const pdf = await read(language, render);
    expect(pdf.text).toBe(french.text);
    expect(pdf.fonts).toEqual(french.fonts);
    expect(pdf.missingGlyphs).toEqual([]);
    expect(pdf.text).not.toContain('?');
  });

  it('garde « Tél. » dans l’identité en anglais', async () => {
    const pdf = await read('en', render);
    expect(pdf.text).toContain('Tél. +225');
  });
});

describe('mandats lus en base : le modèle aussi est rédigé en français', () => {
  const owner = { fullName: 'Awa Traoré', email: 'awa@test.ci' };
  const property = { title: 'Villa', internalReference: 'B-1', address: 'Cocody', locationZone: null, currency: 'XOF' };
  beforeAll(() => {
    Object.assign(prisma, {
      tenant: { findUnique: async () => ({ name: 'Agence Test' }) },
      tenantClient: { findFirst: async () => null },
      propertyOwnershipShare: { findMany: async () => [] },
      propertyMandate: {
        findFirst: async () => ({
          id: 'm-1',
          startDate: new Date('2027-01-01'),
          endDate: null,
          isActive: true,
          scope: { location: true },
          ownerUserId: 'u-1',
          property,
          owner
        })
      },
      saleMandate: {
        findFirst: async () => ({
          id: 's-1',
          year: 2027,
          sequence: 1,
          status: 'ACTIVE',
          mandateType: 'SIMPLE',
          askingPrice: 1000000,
          commissionMode: 'PERCENT',
          commissionRate: 5,
          commissionFixedAmount: null,
          commissionPayer: 'SELLER',
          startDate: new Date('2027-01-01'),
          endDate: null,
          propertyId: 'p-1',
          sellerClientId: 'c-1',
          property,
          sellerClient: { user: owner },
          agentUser: null
        })
      }
    });
  });

  it.each([
    ['mandat de gestion', () => renderManagementMandatePdf('t-1', 'm-1')],
    ['mandat de vente', () => renderSaleMandatePdf('t-1', 's-1')]
  ] as Array<[string, () => Promise<{ pdf: Buffer; data: object } | null>]>)(
    '%s : identique au français en es, zh et wo, même empreinte de données',
    async (_name, load) => {
      const french = await runWithLanguage('fr', load);
      const expected = await readPdfText(french!.pdf);
      expect(expected.text).toContain('MANDAT DE');
      for (const language of OTHERS) {
        const result = await runWithLanguage(language, load);
        const pdf = await readPdfText(result!.pdf);
        expect(pdf.text).toBe(expected.text);
        expect(pdf.missingGlyphs).toEqual([]);
        expect(result!.data).toEqual(french!.data);
      }
    }
  );
});

describe('saisie chinoise dans une requête qui reste en police standard', () => {
  const chinese = { ...clauses, title: '租赁合同', closing: '王小明' };

  it.each(['fr', 'es'] as Language[])('ne plante pas en %s', async language => {
    const pdf = await runWithLanguage(language, () => renderClauseDocumentPdf(chinese, branding));
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('autorisation de prélèvement', () => {
  const data = {
    reference: 'MDT-2027-0001',
    creditorLabel: 'Compte loyers',
    creditorIdentifier: null,
    creditorBankName: 'Banque Test',
    debtorName: 'Awa Traore',
    holderName: 'Mariam Kone',
    iban: 'CI93CI0080111301134291200589',
    bankCode: 'CI008',
    leaseNumber: 'BAIL-001',
    propertyLabel: 'Villa - Cocody',
    maxAmount: null,
    collectionDay: 5,
    currency: 'FCFA'
  };
  const render = () => renderAuthorizationPdf(data, { ...branding, syndicate: null });

  it.each([
    ['es', 'Año'],
    ['zh', '授权']
  ] as Array<[Language, string]>)('est traduite en %s, sans « ? » ni glyphe manquant', async (language, mark) => {
    const buffer = await runWithLanguage(language, render);
    const pdf = await readPdfText(buffer);
    expect(pdf.text).toContain(mark);
    expect(pdf.text).not.toContain('?');
    expect(pdf.text).not.toContain('Titulaire du compte');
    expect(pdf.missingGlyphs).toEqual([]);
    expect((await PDFDocument.load(buffer)).getPageCount()).toBe(1);
  });

  it.each(['wo', 'en'] as Language[])('reste en français en %s', async language => {
    const french = await read('fr', render);
    const pdf = await read(language, render);
    expect(french.text).toContain('Titulaire du compte');
    expect(pdf.text).toBe(french.text);
    expect(pdf.missingGlyphs).toEqual([]);
  });
});

describe('certificat de signature', () => {
  it.each(['zh', 'wo'] as Language[])('se scelle en français sans erreur en %s avec un nom chinois', async language => {
    const source = await PDFDocument.create();
    source.addPage();
    const sourcePdf = Buffer.from(await source.save());
    const { pdf } = await runWithLanguage(language, () =>
      sealSignedPdf({
        sourcePdf,
        title: '租赁合同 — Ŋoom',
        requestId: 'r-1',
        language,
        sourceHash: 'a'.repeat(64),
        chainHead: null,
        sealedAt: new Date('2027-01-02T10:00:00Z'),
        signers: [
          {
            fullName: '王小明 𠀋 Ŋàŋ',
            role: 'LOCATAIRE',
            channel: 'EMAIL',
            signedAt: new Date('2027-01-02T09:00:00Z'),
            ipTruncated: null,
            mode: 'TYPED',
            typed: '王小明',
            png: null,
            consentTextHash: null
          }
        ]
      })
    );
    expect((await readPdfText(pdf)).text).toContain('Certificat de signature');
  });
});
