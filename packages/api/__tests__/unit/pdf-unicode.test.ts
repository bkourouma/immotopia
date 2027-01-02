/**
 * Polices des PDF en espagnol, chinois et wolof : le document produit est relu
 * (ToUnicode et programme de police embarqué), sans « ? » ni glyphe manquant ;
 * le français garde Helvetica.
 */
jest.mock('../../src/utils/database', () => ({ prisma: {} }));

import { PDFDict, PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { runWithLanguage, t, type Language } from '../../src/i18n';
import {
  drawDocumentHeader,
  drawSignatureBlock,
  fontsOf,
  issuerIdentityLines,
  truncate,
  type DocumentBranding
} from '../../src/lib/documents/document-branding';
import { drawDocumentFooters, drawPartyBlock, wrapToWidth } from '../../src/lib/documents/document-layout';
import {
  hasNonWinAnsi,
  pdfLanguage,
  runConsentDocument,
  runOfficialDocument,
  sanitizeForPdf
} from '../../src/lib/documents/pdf-text';
import { embedPdfFont, pdfFontFamily } from '../../src/lib/documents/pdf-unicode';
import { TextFace, embedUnicodeFonts } from '../../src/lib/signature/seal-text';
import { readPdfText } from '../helpers/pdf-text-extract';

const WINANSI = Array.from({ length: 0x100 }, (_, code) => String.fromCharCode(code))
  // Sans le trait d'union conditionnel (U+00AD), invisible : la police Unicode ne l'imprime pas.
  .filter(char => /[\x20-\x7e\xa1-\xac\xae-\xff]/.test(char))
  .join('')
  .concat('ŒœŠšŸŽžƒˆ˜–—‘’‚“”„†‡•…‰‹›€™');

const SAMPLES = {
  fr: { name: 'Agence Éléonore', title: 'Relevé de compte', body: 'Loyer de février : 150 000 FCFA, 45 m²' },
  es: { name: 'Agencia Muñoz', title: '¿Estado de cuenta?', body: 'Alquiler del año: 150 000 FCFA, ¡pagado!' },
  zh: {
    name: '阿比让房产有限公司',
    title: '租金对账单',
    body: '二〇二七年一月租金：150 000 FCFA（已付），面积 45 m²。'
  },
  wo: { name: 'Kër Njàŋ', title: 'Xaalisu luyaas bi', body: 'Ŋoom ñëw nañu, ŋàññ: 150 000 FCFA, 45 m²' }
} as const;

type Sample = keyof typeof SAMPLES;

function branding(name: string): DocumentBranding {
  return {
    issuer: {
      kind: 'AGENCY',
      name,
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
    syndicate: { name, address: null, registrationNo: 'IM-1', cadastralReference: 'C-2', logo: null }
  };
}

/** Document de deux pages avec en-tête, parties, corps, signature et pied de page. */
async function produce(sample: Sample, body: string = SAMPLES[sample].body): Promise<Buffer> {
  const { name, title } = SAMPLES[sample];
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const top = await drawDocumentHeader(pdfDoc, page, branding(name), { title, titleRight: 'N° 12', subtitle: body });
  let y = await drawPartyBlock(pdfDoc, page, top, [
    { title, lines: [name, body] },
    { title: name, lines: [name] }
  ]);
  const { regular } = await fontsOf(pdfDoc);
  for (const line of wrapToWidth(body, regular, 10, 200, 20)) {
    page.drawText(line, { x: 40, y, size: 10, font: regular });
    y -= 14;
  }
  await drawSignatureBlock(pdfDoc, pdfDoc.addPage([595, 842]), branding(name), { x: 40, y: 400, label: title });
  await drawDocumentFooters(pdfDoc, { issuerName: name, reference: 'REF-1' });
  return Buffer.from(await pdfDoc.save());
}

const produceIn = (language: Sample) => runWithLanguage(language, () => produce(language));
/** Les lignes chinoises se recollent sans espace. */
const compact = (text: string) => text.replace(/\s+/g, '');

describe('document complet relu', () => {
  it.each(['zh', 'wo'] as const)('%s : police Unicode, aucun « ? », aucun glyphe manquant', async language => {
    const { name, title, body } = SAMPLES[language];
    const pdf = await readPdfText(await produceIn(language));
    expect(pdf.pages).toHaveLength(2);
    expect(pdf.missingGlyphs).toEqual([]);
    expect(pdf.text).not.toContain('?');
    for (const expected of [name, title, body]) expect(compact(pdf.text)).toContain(compact(expected));
    expect(compact(pdf.pages[1].join(' '))).toContain(
      compact(t('Page {{page}}/{{total}}', { page: 2, total: 2 }, language))
    );
    const expectedFont =
      language === 'zh' ? /^[A-Z]{6}\+NotoSansSC-(Regular|Bold)$/ : /^[A-Z]{6}\+LiberationSans(-Bold)?$/;
    expect(pdf.fonts).toHaveLength(2);
    for (const font of pdf.fonts) expect(font).toMatch(expectedFont);
  });

  it('wo : « ŋ » et « Ŋ » sont écrits', async () => {
    const pdf = await readPdfText(await produceIn('wo'));
    expect(pdf.text).toContain('ŋàññ');
    expect(pdf.text).toContain('Ŋoom');
  });

  it.each(['fr', 'es'] as const)('%s : Helvetica, comme avant', async language => {
    const { name, title, body } = SAMPLES[language];
    const pdf = await readPdfText(await produceIn(language));
    expect(pdf.fonts.sort()).toEqual(['Helvetica', 'Helvetica-Bold']);
    for (const expected of [name, title, body]) expect(compact(pdf.text)).toContain(compact(expected));
  });

  it('fr : du chinois saisi donne « ? » sans planter', async () => {
    const pdf = await readPdfText(await runWithLanguage('fr', () => produce('fr', 'Locataire 张三')));
    expect(pdf.fonts.sort()).toEqual(['Helvetica', 'Helvetica-Bold']);
    expect(pdf.text).toContain('Locataire ??');
  });

  it('fr : libellés d’identité inchangés', () => {
    expect(issuerIdentityLines(branding('A').issuer)).toEqual([
      'Cocody, Abidjan',
      'Tél. +225 27 00 00 - contact@agence.test',
      'RCCM CI-ABJ-1 - NCC 123'
    ]);
  });
});

describe('embedPdfFont', () => {
  it.each(['fr', 'en', 'es', 'ar'] as const)('%s : la police standard demandée', async language => {
    await runWithLanguage(language, async () => {
      const font = await embedPdfFont(await PDFDocument.create(), StandardFonts.TimesRomanItalic);
      expect(pdfFontFamily()).toBe('standard');
      expect(font.name).toBe('Times-Italic');
    });
  });

  it('choisit graisse et italique, et partage une police par document', async () => {
    await runWithLanguage('wo', async () => {
      const doc = await PDFDocument.create();
      const names = [];
      for (const name of [
        StandardFonts.Helvetica,
        StandardFonts.HelveticaBold,
        StandardFonts.TimesRomanItalic,
        StandardFonts.HelveticaBoldOblique
      ]) {
        names.push((await embedPdfFont(doc, name)).name);
      }
      expect(names).toEqual([
        'LiberationSans',
        'LiberationSans-Bold',
        'LiberationSans-Italic',
        'LiberationSans-BoldItalic'
      ]);
      expect(await embedPdfFont(doc, StandardFonts.Helvetica)).toBe((await fontsOf(doc)).regular);
      expect((await embedPdfFont(doc, StandardFonts.ZapfDingbats)).name).toBe('ZapfDingbats');
    });
  });

  it('wo : mêmes chasses que Helvetica, donc même mise en page qu’en français', async () => {
    const doc = await PDFDocument.create();
    const helvetica = await doc.embedFont(StandardFonts.Helvetica);
    const liberation = await runWithLanguage('wo', () => embedPdfFont(doc, StandardFonts.Helvetica));
    // Sans paire crénée : Helvetica applique un crénage dans pdf-lib, la police Unicode non.
    for (const char of '0123456789 abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZéèëñà.,:-') {
      expect(liberation.widthOfTextAtSize(char, 1000)).toBeCloseTo(helvetica.widthOfTextAtSize(char, 1000), -1);
    }
  });

  it('se mesure comme une police ordinaire', async () => {
    const font = await runWithLanguage('zh', async () =>
      embedPdfFont(await PDFDocument.create(), StandardFonts.Helvetica)
    );
    expect(font.widthOfTextAtSize('租金', 10)).toBeCloseTo(20);
    expect(font.heightAtSize(10)).toBeGreaterThan(8);
    expect(font.sizeAtHeight(font.heightAtSize(10))).toBeCloseTo(10);
    expect(font.getCharacterSet()).toContain('租'.codePointAt(0));
  });

  it('un second enregistrement après un nouveau dessin reste lisible', async () => {
    await runWithLanguage('zh', async () => {
      const doc = await PDFDocument.create();
      const font = await embedPdfFont(doc, StandardFonts.Helvetica);
      doc.addPage().drawText('租金', { font });
      await doc.save();
      // Nouvelle page : pdf-lib fige le contenu d'une page déjà enregistrée, quelle que soit la police.
      doc.addPage().drawText('押金', { font });
      const pdf = await readPdfText(await doc.save());
      expect(pdf.pages).toEqual([['租金'], ['押金']]);
      expect(pdf.missingGlyphs).toEqual([]);
      const descriptors = doc.context
        .enumerateIndirectObjects()
        .filter(([, object]) => object instanceof PDFDict && object.has(PDFName.of('FontFile2')));
      expect(descriptors).toHaveLength(1);
    });
  });

  it('une police demandée mais jamais dessinée ne pèse rien', async () => {
    await runWithLanguage('zh', async () => {
      const doc = await PDFDocument.create();
      doc.addPage();
      await fontsOf(doc);
      const bytes = await doc.save();
      expect(bytes.length).toBeLessThan(3000);
      await expect(PDFDocument.load(bytes)).resolves.toBeInstanceOf(PDFDocument);
    });
  });

  it('un même document peut mêler une partie française', async () => {
    await runWithLanguage('zh', async () => {
      const doc = await PDFDocument.create();
      const chinese = await fontsOf(doc);
      const french = await runOfficialDocument(() => fontsOf(doc));
      expect(chinese.regular.name).toBe('NotoSansSC-Regular');
      expect(french.regular.name).toBe('Helvetica');
    });
  });

  it('laisse TextFace confier l’arabe à sa police liée', async () => {
    await runWithLanguage('zh', async () => {
      const doc = await PDFDocument.create();
      const page = doc.addPage();
      const { regular } = await fontsOf(doc);
      const face = new TextFace(regular, (await embedUnicodeFonts(doc))!.regular);
      expect(face.clean('محمد')).toBe('محمد');
      face.draw(page, '租金', { x: 10, y: 40, size: 10, color: { type: 'RGB', red: 0, green: 0, blue: 0 } as never });
      expect((await readPdfText(await doc.save())).fonts).toEqual([expect.stringContaining('NotoSansSC')]);
    });
  });
});

describe('sanitizeForPdf', () => {
  const clean = (language: Language, text: string) => runWithLanguage(language, () => sanitizeForPdf(text));

  it.each(['fr', 'en', 'es', 'ar'] as const)('%s : hors WinAnsi, « ? »', language => {
    expect(clean(language, 'Njàŋ 租\u202F1\n2')).toBe('Njà? ? 1 2');
    expect(clean(language, WINANSI)).toBe(WINANSI);
  });

  it.each(['fr', 'en', 'ar'] as const)(
    '%s : toute espace Unicode devient simple, la largeur nulle disparaît',
    language => {
      const spaces =
        Array.from({ length: 11 }, (_, i) => String.fromCharCode(0x2000 + i)).join('') + '\u00A0\u202F\u205F\u3000';
      expect(clean(language, `1${spaces}2`)).toBe(`1${' '.repeat(spaces.length)}2`);
      expect(clean(language, 'Lo\u200Byer\uFEFF')).toBe('Loyer');
    }
  );

  it('zh et wo gardent ce que leur police écrit, et nettoient contrôles et espaces fines', () => {
    expect(clean('zh', '租金：1\u202F500\u00A0€\n（已付）\u200B')).toBe('租金：1 500 € （已付）');
    expect(clean('wo', 'Njàŋ Ŋ\t1\u202F500')).toBe('Njàŋ Ŋ 1 500');
    expect(clean('wo', 'e\u0301')).toBe('é');
  });

  it('wo ne perd aucun caractère que Helvetica écrivait', () => {
    expect(clean('wo', WINANSI)).toBe(WINANSI);
    expect(hasNonWinAnsi(WINANSI)).toBe(false);
  });

  it.each(['zh', 'wo'] as const)(
    '%s : un caractère non couvert donne « ? », et le texte se dessine',
    async language => {
      await runWithLanguage(language, async () => {
        const text = sanitizeForPdf('A 😀 محمد \uD83D B');
        expect(text).toMatch(/^A \? \?{4} +B$/);
        const doc = await PDFDocument.create();
        const { regular } = await fontsOf(doc);
        doc.addPage().drawText(text, { font: regular });
        expect((await readPdfText(await doc.save())).text).toBe(text);
      });
    }
  );

  it('un texte français non nettoyé ne lève jamais en zh ou wo', async () => {
    for (const language of ['zh', 'wo'] as const) {
      const font = await runWithLanguage(language, async () =>
        embedPdfFont(await PDFDocument.create(), StandardFonts.Helvetica)
      );
      expect(() => font.encodeText(WINANSI)).not.toThrow();
      expect(font.widthOfTextAtSize(WINANSI, 10)).toBeGreaterThan(0);
    }
  });
});

describe('truncate', () => {
  it('tient dans la largeur et ne coupe pas un sinogramme codé sur deux unités', async () => {
    await runWithLanguage('zh', async () => {
      const { regular } = await fontsOf(await PDFDocument.create());
      const rare = String.fromCodePoint(regular.getCharacterSet().find(code => code > 0xffff) ?? 0);
      expect(rare).toHaveLength(2);
      const text = rare.repeat(40);
      for (let width = 30; width < 60; width += 3) {
        const cut = truncate(text, regular, 10, width);
        expect(cut.replaceAll(rare, '')).toBe('...');
        expect(cut.length).toBeGreaterThan(3);
        expect(regular.widthOfTextAtSize(cut, 10)).toBeLessThanOrEqual(width);
      }
    });
  });
});

describe('langue des documents', () => {
  const during = (language: Language, run: typeof runOfficialDocument) =>
    runWithLanguage(language, () => run(() => pdfLanguage()));

  it('pdfLanguage suit la requête', () => {
    for (const language of ['fr', 'en', 'ar', 'es', 'zh', 'wo'] as const) {
      expect(runWithLanguage(language, pdfLanguage)).toBe(language);
    }
  });

  it('les pièces officielles sortent en français pour es, zh et wo', () => {
    expect((['fr', 'en', 'ar', 'es', 'zh', 'wo'] as const).map(l => during(l, runOfficialDocument))).toEqual([
      'fr',
      'en',
      'ar',
      'fr',
      'fr',
      'fr'
    ]);
  });

  it('les consentements sortent en français pour wo seulement', () => {
    expect((['fr', 'en', 'ar', 'es', 'zh', 'wo'] as const).map(l => during(l, runConsentDocument))).toEqual([
      'fr',
      'en',
      'ar',
      'es',
      'zh',
      'fr'
    ]);
  });

  it('une pièce officielle demandée en chinois est un document français complet', async () => {
    const pdf = await readPdfText(await runWithLanguage('zh', () => runOfficialDocument(() => produce('fr'))));
    expect(pdf.fonts.sort()).toEqual(['Helvetica', 'Helvetica-Bold']);
    expect(pdf.text).toContain('Tél. +225');
  });
});
