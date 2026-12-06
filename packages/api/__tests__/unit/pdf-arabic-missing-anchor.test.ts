/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Ancres GPOS nulles (fontkit 1.1.1) : « فِ », espace + voyelle brève, « ﷲ » + voyelle,
 * marques coraniques… faisaient lever `Cannot read properties of null (reading
 * 'xCoordinate')` dans `GPOSProcessor.getAnchor`. La garde de
 * `fontkit-anchor-guard.ts` traite l'ancre absente comme HarfBuzz : la sous-table ne
 * s'applique pas, les sous-tables suivantes gardent leur chance et ce qu'une table
 * précédente a déjà placé reste en place.
 */
import { createHash } from 'crypto';
import * as fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import {
  arabicFaces,
  drawArabicText,
  truncateWithEllipsis,
  withPdfEllipsis,
  type ArabicFaces
} from '../../src/lib/documents/pdf-arabic';
import { logger } from '../../src/utils/logger';
import { guardMissingAnchors } from '../../src/lib/signature/fontkit-anchor-guard';
import { TextFace, embedUnicodeFamily, loadUnicodeFontBytes } from '../../src/lib/signature/seal-text';

type Anchors = { applyAnchor: unknown; applyLookup: unknown };
type FaceKit = { layout: (text: string) => { glyphs: any[]; positions: any[] } };

let doc: PDFDocument;
let faces: ArabicFaces;
let kits: { regular: FaceKit; bold: FaceKit };
let prototype: any;
let unguarded: Anchors;
let guarded: Anchors;

beforeAll(async () => {
  // 1. Prototype et fonctions d'origine, relevés AVANT toute garde.
  const bytes = await loadUnicodeFontBytes('regular');
  const probe = fontkit.create(new Uint8Array(bytes)) as any;
  prototype = Object.getPrototypeOf(probe._layoutEngine.engine.GPOSProcessor);
  unguarded = { applyAnchor: prototype.applyAnchor, applyLookup: prototype.applyLookup };
  // 2. Les faces arabes installent la garde.
  doc = await PDFDocument.create();
  faces = await arabicFaces(doc);
  guarded = { applyAnchor: prototype.applyAnchor, applyLookup: prototype.applyLookup };
  expect(guarded.applyAnchor).not.toBe(unguarded.applyAnchor);
  expect(guarded.applyLookup).not.toBe(unguarded.applyLookup);
  const family = await embedUnicodeFamily(doc, 'arabic');
  kits = { regular: family.regular.kit as unknown as FaceKit, bold: family.bold.kit as unknown as FaceKit };
});

/** Exécute `fn` avec les fonctions d'origine de fontkit, puis remet la garde. */
async function withoutGuard<T>(fn: () => T | Promise<T>): Promise<T> {
  prototype.applyAnchor = unguarded.applyAnchor;
  prototype.applyLookup = unguarded.applyLookup;
  try {
    return await fn();
  } finally {
    prototype.applyAnchor = guarded.applyAnchor;
    prototype.applyLookup = guarded.applyLookup;
  }
}

const hex = (text: string): string =>
  [...text].map(char => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`).join(' ');

const range = (from: number, to: number): string[] =>
  Array.from({ length: to - from + 1 }, (_value, index) => String.fromCodePoint(from + index));

const LETTERS = range(0x0621, 0x064a);
const MARKS = range(0x064b, 0x0652);
const PAIRS = MARKS.flatMap(first => MARKS.map(second => first + second));
const BA = 'ب';
const FORMS: Record<string, (letter: string, marks: string) => string> = {
  isolée: (letter, marks) => letter + marks,
  initiale: (letter, marks) => letter + marks + BA,
  médiane: (letter, marks) => BA + letter + marks + BA,
  finale: (letter, marks) => BA + letter + marks
};
const WEIGHTS = ['regular', 'bold'] as const;
const GRID = WEIGHTS.flatMap(weight => Object.keys(FORMS).map(form => [weight, form] as const));

/** Messages d'échec : le texte fautif est nommé en points de code. */
function widthFailures(face: TextFace, texts: string[]): string[] {
  const failures: string[] = [];
  for (const text of texts) {
    try {
      const width = face.width(text, 9);
      if (!Number.isFinite(width)) failures.push(`${hex(text)} : largeur ${width}`);
    } catch (error) {
      failures.push(`${hex(text)} : ${(error as Error).message}`);
    }
  }
  return failures;
}

const drawOptions = { x: 40, y: 700, size: 9, color: rgb(0, 0, 0) };

/**
 * Toutes les voies de troncature pour un texte qui ne tient pas (largeur naturelle - 0,01) :
 * cœur de `fit` (statement-pdf-ar), `withPdfEllipsis`, `drawArabicText`, puis chaque
 * préfixe par points de code suivi de « … ». Lève à la première exception.
 */
function truncations(face: TextFace, page: PDFPage, text: string): void {
  const width = face.width(text, 9) - 0.01;
  truncateWithEllipsis(face, Array.from(text), 9, width);
  withPdfEllipsis(face, text, 9, width);
  drawArabicText(page, face, text, { x: 300, y: 400, size: 9, maxWidth: width });
  const chars = Array.from(text);
  for (let count = 1; count <= chars.length; count++) {
    const measured = face.width(`${chars.slice(0, count).join('')}…`, 9);
    if (!Number.isFinite(measured)) throw new Error(`préfixe de ${count} point(s) de code : largeur ${measured}`);
  }
}

describe('sémantique de la garde (fausse classe)', () => {
  type Table = { markRecord?: { markAnchor: unknown }; baseAnchor?: unknown; failure?: unknown; nested?: Table };

  function fake() {
    class Fausse {
      applyAnchor(_markRecord: { markAnchor: unknown }, _baseAnchor: unknown, _baseGlyphIndex: number): void {}
      applyLookup(lookupType: number, table: Table): boolean {
        if (lookupType === 9) return this.applyLookup(4, table.nested!);
        if (table.failure) throw table.failure;
        this.applyAnchor(table.markRecord ?? { markAnchor: {} }, table.baseAnchor, 0);
        return true;
      }
    }
    const original = jest.spyOn(Fausse.prototype, 'applyAnchor');
    const instance = new Fausse();
    const kit = { _layoutEngine: { engine: { GPOSProcessor: instance } } } as unknown as fontkit.Font;
    return { instance, kit, original, proto: Fausse.prototype };
  }

  it("ancre de base nulle : la sous-table ne s'applique pas", () => {
    const { instance, kit, original } = fake();
    guardMissingAnchors(kit);
    expect(instance.applyLookup(4, { baseAnchor: null })).toBe(false);
    expect(original).not.toHaveBeenCalled();
  });

  it("ancre de marque nulle : la sous-table ne s'applique pas", () => {
    const { instance, kit, original } = fake();
    guardMissingAnchors(kit);
    expect(instance.applyLookup(4, { markRecord: { markAnchor: null }, baseAnchor: {} })).toBe(false);
    expect(original).not.toHaveBeenCalled();
  });

  it("ancres présentes : l'origine est appelée et son résultat rendu", () => {
    const { instance, kit, original } = fake();
    guardMissingAnchors(kit);
    expect(instance.applyLookup(4, { baseAnchor: {} })).toBe(true);
    expect(original).toHaveBeenCalledTimes(1);
  });

  it("une autre erreur de l'applyLookup d'origine se propage telle quelle", () => {
    const { instance, kit } = fake();
    guardMissingAnchors(kit);
    const failure = new TypeError('autre panne');
    expect(() => instance.applyLookup(4, { failure })).toThrow(failure);
  });

  it('appel imbriqué (extension) : false aux deux niveaux', () => {
    const { instance, kit } = fake();
    guardMissingAnchors(kit);
    expect(instance.applyLookup(9, { nested: { baseAnchor: null } })).toBe(false);
    expect(instance.applyLookup(9, { nested: { baseAnchor: {} } })).toBe(true);
  });

  it('double installation : les fonctions du prototype ne changent pas', () => {
    const { kit, proto } = fake();
    guardMissingAnchors(kit);
    const installed = { applyAnchor: proto.applyAnchor, applyLookup: proto.applyLookup };
    guardMissingAnchors(kit);
    expect(proto.applyAnchor).toBe(installed.applyAnchor);
    expect(proto.applyLookup).toBe(installed.applyLookup);
  });

  it('GPOS présent mais moteur introuvable : un seul avertissement, sans texte utilisateur', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    try {
      const kit = { GPOS: {}, _layoutEngine: {} } as unknown as fontkit.Font;
      expect(() => {
        guardMissingAnchors(kit);
        guardMissingAnchors(kit);
      }).not.toThrow();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).not.toMatch(/\p{Script=Arabic}/u);
    } finally {
      warn.mockRestore();
    }
  });

  it('kit sans GPOSProcessor : ne lève pas', () => {
    expect(() => guardMissingAnchors({} as fontkit.Font)).not.toThrow();
    expect(() =>
      guardMissingAnchors({ _layoutEngine: { engine: { GPOSProcessor: null } } } as unknown as fontkit.Font)
    ).not.toThrow();
  });
});

describe('fontkit sans la garde (caractérisation)', () => {
  // Si ce test échoue après une montée de version de fontkit, la dépendance teste
  // désormais l'ancre elle-même : la garde peut être retirée.
  it.each(WEIGHTS)('fontkit lève sur « فِ » (%s)', async weight => {
    await expect(withoutGuard(() => kits[weight].layout('فِ'))).rejects.toThrow(/xCoordinate/);
  });
});

describe('reproduction et marque conservée', () => {
  it('« فِ » et « فٍ » se mesurent', () => {
    for (const width of [faces.regular.width('فِ', 9), faces.bold.width('فٍ', 9)]) {
      expect(Number.isFinite(width)).toBe(true);
      expect(width).toBeGreaterThan(0);
    }
  });

  it.each(WEIGHTS)('aucune marque perdue : la kasra est placée par la police (%s)', weight => {
    const { glyphs, positions } = kits[weight].layout('فِ');
    expect(glyphs).toHaveLength(3);
    const index = glyphs.findIndex(glyph => glyph.name === 'uni0650');
    expect(index).toBeGreaterThanOrEqual(0);
    expect(positions[index].xOffset !== 0 || positions[index].yOffset !== 0).toBe(true);
  });
});

describe('balayage des lettres arabes de base', () => {
  const singles = (form: string): string[] => LETTERS.flatMap(letter => MARKS.map(mark => FORMS[form](letter, mark)));

  it.each(GRID)('largeur finie, texte par texte, marques seules (%s, %s)', (weight, form) => {
    const texts = singles(form);
    expect(texts).toHaveLength(336);
    expect(widthFailures(faces[weight], texts)).toEqual([]);
  });

  it.each(GRID)('marques seules et par deux : fā’, bā’, qāf, largeur puis dessin (%s, %s)', (weight, form) => {
    const texts = ['ف', 'ب', 'ق'].flatMap(letter => [...MARKS, ...PAIRS].map(marks => FORMS[form](letter, marks)));
    expect(texts).toHaveLength(216);
    const text = texts.join(' ');
    expect(Number.isFinite(faces[weight].width(text, 9))).toBe(true);
    const page = doc.addPage();
    expect(() => faces[weight].draw(page, text, drawOptions)).not.toThrow();
  });

  it.each(GRID)('troncature du fā’ sous toutes ses formes et marques (%s, %s)', (weight, form) => {
    const page = doc.addPage();
    const failures: string[] = [];
    const texts = [...MARKS, ...PAIRS].map(marks => FORMS[form]('ف', marks));
    expect(texts).toHaveLength(72);
    for (const text of texts) {
      try {
        truncations(faces[weight], page, text);
      } catch (error) {
        failures.push(`${hex(text)} : ${(error as Error).message}`);
      }
    }
    expect(failures).toEqual([]);
  });

  const exhaustive = process.env.PDF_AR_FULL_SWEEP ? it : it.skip;
  exhaustive(
    'balayage exhaustif (PDF_AR_FULL_SWEEP)',
    () => {
      let count = 0;
      const errors: string[] = [];
      let page: PDFPage = doc.addPage();
      const check = (face: TextFace, text: string): void => {
        count++;
        try {
          if (!Number.isFinite(face.width(text, 9))) throw new Error('largeur non finie');
          if (count % 1500 === 0) page = doc.addPage();
          face.draw(page, text, drawOptions);
          truncations(face, page, text);
        } catch (error) {
          errors.push(`${hex(text)} : ${(error as Error).message}`);
        }
      };
      const forms = Object.values(FORMS);
      for (const weight of WEIGHTS) {
        const face = faces[weight];
        for (const letter of LETTERS)
          for (const form of forms) for (const marks of [...MARKS, ...PAIRS]) check(face, form(letter, marks));
        const extended = [
          ...range(0x0671, 0x06d3),
          ...range(0x06d5, 0x06d5),
          ...range(0x06ee, 0x06ef),
          ...range(0x06fa, 0x06ff),
          ...range(0x0750, 0x077f),
          ...range(0x08a0, 0x08c9)
        ];
        for (const letter of extended)
          for (const form of forms) for (const mark of MARKS) check(face, form(letter, mark));
        const otherMarks = [
          ...range(0x0610, 0x061a),
          ...range(0x0653, 0x065f),
          ...range(0x0670, 0x0670),
          ...range(0x06d6, 0x06dc),
          ...range(0x06df, 0x06e4),
          ...range(0x06e7, 0x06e8),
          ...range(0x06ea, 0x06ed),
          ...range(0x08d3, 0x08e1),
          ...range(0x08e3, 0x08ff)
        ];
        for (const letter of LETTERS)
          for (const form of forms) for (const mark of otherMarks) check(face, form(letter, mark));
      }
      // eslint-disable-next-line no-console
      console.log(`Balayage exhaustif : ${count} textes, ${errors.length} exceptions`);
      expect(errors.slice(0, 20)).toEqual([]);
    },
    300_000
  );
});

describe('périmètre élargi', () => {
  const KASRA = '\u0650';
  const FATHA = '\u064e';
  // Variantes du fā' (U+06A2, U+06A3, U+06A5, U+0760, U+0761, U+08A4, U+08BB).
  const FA_VARIANTS = ['\u06a2', '\u06a3', '\u06a5', '\u0760', '\u0761', '\u08a4', '\u08bb'];
  const texts = [
    'كتاب ٌ',
    ...MARKS.map(mark => `ب ${mark}`),
    ...MARKS.map(mark => `ب\u00a0${mark}`),
    // Ligature Allah (U+FDF2) suivie d'une voyelle brève.
    ...MARKS.map(mark => `\ufdf2${mark}`),
    // Vé (U+06A4) + kasra.
    '\u06a4' + KASRA,
    ...FA_VARIANTS.flatMap(letter => [letter + KASRA, letter + FATHA]),
    // Variantes du fā' en initiale (U+08A6, U+076A).
    `\u08a6${FATHA}ب`,
    `\u076a${FATHA}ب`,
    // Marques coraniques (U+06D6, U+0615) sur une lettre.
    'م\u06d6',
    'ء\u0615'
  ];

  it.each(WEIGHTS)('largeur et dessin sans exception (%s)', weight => {
    expect(widthFailures(faces[weight], texts)).toEqual([]);
    const page = doc.addPage();
    for (const text of texts) expect(() => faces[weight].draw(page, text, drawOptions)).not.toThrow();
  });
});

describe('troncature autour de « فِ »', () => {
  const LABELS = ['فِي البيت', 'إيجار الشقة فِي البيت الكبير - Résidence des Palmiers'];
  // Largeurs de 0 à la largeur naturelle + 2, par pas de `step`, réparties en tranches pour borner le coût de chaque test.
  const CASES = [
    { label: LABELS[0], step: 0.5, slices: 8 },
    { label: LABELS[1], step: 1, slices: 4 }
  ].flatMap(({ label, step, slices }) =>
    Array.from({ length: slices }, (_value, slice) => [label, slice, step, slices] as const)
  );

  it.each(CASES)(
    'ne lève pas pour les largeurs de la tranche : %s (%i, pas %f, %i tranches)',
    (label, slice, step, slices) => {
      const face = faces.regular;
      const page = doc.addPage();
      const last = Math.floor((face.width(label, 9) + 2) / step);
      for (let index = slice; index <= last; index += slices) {
        const maxWidth = index * step;
        withPdfEllipsis(face, label, 9, maxWidth);
        // L'alignement ne change pas la troncature : un seul appel par largeur.
        drawArabicText(page, face, label, { x: 300, y: 400, size: 9, maxWidth });
      }
      if (slice === 0) {
        drawArabicText(page, face, label, {
          x: 300,
          y: 400,
          size: 9,
          maxWidth: face.width(label, 9) / 2,
          align: 'start'
        });
      }
    }
  );

  it.each(LABELS)('mesure chaque préfixe suivi de « … » : %s', label => {
    const face = faces.regular;
    const measured: string[] = [];
    const chars = Array.from(label);
    for (let count = 1; count <= chars.length; count++) {
      const prefix = `${chars.slice(0, count).join('')}…`;
      measured.push(prefix);
      expect(Number.isFinite(face.width(prefix, 9))).toBe(true);
    }
    // Le premier libellé commence par « فِ » : c'est ce préfixe que mesurait la troncature.
    if (label.startsWith('فِ')) expect(measured).toContain('فِ…');
  });
});

describe('PDF inchangés pour les textes sains', () => {
  const RealDate = Date;
  const FROZEN = new RealDate('2026-12-06T10:00:00.000Z').getTime();
  const SAFE = [
    'إيجار الشقة رقم مائة وخمسة وعشرين في منطقة كوكودي أنغري',
    'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
    'إيجار الشقة رقم 12 - Résidence des Palmiers (A3) - منطقة كوكودي 2026/09',
    'Loyer de septembre - Résidence des Palmiers - Éléonore ✓'
  ];

  beforeAll(() => {
    class FrozenDate extends RealDate {
      constructor(...args: any[]) {
        if (args.length === 0) super(FROZEN);
        else super(...(args as [any]));
      }
      static now(): number {
        return FROZEN;
      }
    }
    (global as any).Date = FrozenDate;
  });
  afterAll(() => {
    (global as any).Date = RealDate;
  });

  async function build(): Promise<string> {
    const pdf = await PDFDocument.create();
    const local = await arabicFaces(pdf);
    const page = pdf.addPage([595, 842]);
    let y = 800;
    for (const text of SAFE) {
      for (const face of [local.regular, local.bold]) {
        for (const maxWidth of [60, 515]) {
          drawArabicText(page, face, text, { x: 555, y, size: 9, maxWidth });
          y -= 12;
        }
      }
    }
    return createHash('sha256')
      .update(await pdf.save())
      .digest('hex');
  }

  it('même empreinte avec et sans la garde, et d’une passe à l’autre', async () => {
    const first = await build();
    const second = await build();
    expect(second).toBe(first);
    expect(await withoutGuard(build)).toBe(first);
  });
});
