/**
 * Troncature des textes arabes des PDF : la dichotomie doit rendre exactement ce
 * que rendait l'ancien balayage descendant (un caractère retiré à la fois), et la
 * mise en forme fontkit n'est calculée qu'une fois par segment.
 */
import { PDFDocument, StandardFonts, type PDFPage } from 'pdf-lib';
import {
  drawArabicText,
  longestFittingPrefix,
  truncateWithEllipsis,
  withPdfEllipsis
} from '../../src/lib/documents/pdf-arabic';
import { TextFace, embedUnicodeFamily, graphemes, visualRuns } from '../../src/lib/signature/seal-text';

/** Ancien algorithme de `fit` (statement-pdf-ar) et de `drawArabicText` : points de code, plafond de 300. */
function referenceCodePoints(face: TextFace, value: string, size: number, maxWidth: number): string {
  const chars = Array.from(value.replace(/[\r\n\t]+/g, ' ')).slice(0, 300);
  let shown = chars.join('');
  if (face.width(shown, size) > maxWidth) {
    while (chars.length && face.width(`${chars.join('')}…`, size) > maxWidth) chars.pop();
    shown = `${chars.join('')}…`;
  }
  return shown;
}

/** Ancien algorithme de `withPdfEllipsis` : grappes de graphèmes. */
function referenceGraphemes(face: TextFace, line: string, size: number, maxWidth: number): string {
  const clusters = [...graphemes(line)];
  while (clusters.length && face.width(clusters.join('') + '…', size) > maxWidth) clusters.pop();
  return face.width('…', size) <= maxWidth ? clusters.join('') + '…' : '';
}

/** Nouvelle sémantique de `fit` : mêmes étapes que dans statement-pdf-ar.ts. */
function fitLike(face: TextFace, value: string, size: number, maxWidth: number): string {
  const chars = Array.from(value.replace(/[\r\n\t]+/g, ' ')).slice(0, 300);
  const full = chars.join('');
  return face.width(full, size) <= maxWidth ? full : truncateWithEllipsis(face, chars, size, maxWidth);
}

const CORPUS: Record<string, string> = {
  'arabe pur': 'إيجار الشقة رقم مائة وخمسة وعشرين في منطقة كوكودي أنغري',
  'arabe avec tashkîl': 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ',
  mélange: 'إيجار الشقة رقم 12 - Résidence des Palmiers (A3) - منطقة كوكودي 2026/09',
  'latin pur': 'Loyer de septembre - Résidence des Palmiers - Éléonore ✓',
  vide: '',
  'tient déjà': 'شقة 4',
  'retours à la ligne': 'إيجار\nالشقة\r\nرقم\t12',
  'plus de 300 caractères': 'إيجار الشقة رقم 12 '.repeat(20),
  'formes finales larges': 'ياسيصبيا سيا صيا بيا ياييا سياسيا صيابيا ' + 'ي ا س ا ص ا ب ا '.repeat(2),
  'virgule arabe et final': 'ي،ا ي،ا س،ا ص،ا ب،ا ' + 'يا'.repeat(8)
};
const SIZES = [8, 9, 12];
const WIDTH_RATIOS = [0, 0.02, 0.05, 0.1, 0.2, 0.33, 0.5, 0.67, 0.8, 0.95, 1, 1.5];
// L'ancienne boucle coûte cher sur les textes longs : grille réduite (une taille ;
// rien ne tient, coupe au tiers, coupe vers la fin, tout tient).
const LONG_CASES = new Set(['plus de 300 caractères', 'formes finales larges', 'virgule arabe et final']);
const LONG_SIZES = [9];
const LONG_RATIOS = [0, 0.33, 0.9, 1];

let face: TextFace;
let kit: { layout: (text: string) => { positions: { xAdvance: number }[] }; unitsPerEm: number };

beforeAll(async () => {
  const doc = await PDFDocument.create();
  const unicode = await embedUnicodeFamily(doc, 'arabic');
  face = new TextFace(await doc.embedFont(StandardFonts.Helvetica), unicode.regular, 'rtl');
  kit = unicode.regular.kit as unknown as typeof kit;
});
afterEach(() => jest.restoreAllMocks());

describe('troncature des textes arabes', () => {
  it.each(Object.entries(CORPUS))('rend la même chaîne que l’ancien balayage : %s', (name, value) => {
    const long = LONG_CASES.has(name);
    for (const size of long ? LONG_SIZES : SIZES) {
      const natural = face.width(value.replace(/[\r\n\t]+/g, ' ').slice(0, 300), size);
      for (const ratio of long ? LONG_RATIOS : WIDTH_RATIOS) {
        const maxWidth = natural * ratio;
        expect(fitLike(face, value, size, maxWidth)).toBe(referenceCodePoints(face, value, size, maxWidth));
        expect(withPdfEllipsis(face, value, size, maxWidth)).toBe(referenceGraphemes(face, value, size, maxWidth));
      }
    }
  });

  it('drawArabicText affiche la chaîne de l’ancien algorithme', () => {
    const shown: string[] = [];
    jest.spyOn(face, 'draw').mockImplementation((_page, text) => {
      shown.push(text);
    });
    const expected: string[] = [];
    for (const value of Object.values(CORPUS)) {
      for (const ratio of [0.1, 0.5, 1.5]) {
        const maxWidth = face.width(value.replace(/[\r\n\t]+/g, ' ').slice(0, 300), 9) * ratio;
        drawArabicText({} as PDFPage, face, value, { x: 100, y: 10, size: 9, maxWidth, align: 'start' });
        expected.push(referenceCodePoints(face, value, 9, maxWidth));
      }
    }
    expect(shown).toEqual(expected);
  });

  it('rien ne tient : « … » seul, ou chaîne vide pour withPdfEllipsis', () => {
    expect(fitLike(face, 'إيجار الشقة', 9, 0)).toBe('…');
    expect(withPdfEllipsis(face, 'إيجار الشقة', 9, 0)).toBe('');
    expect(withPdfEllipsis(face, '', 9, 100)).toBe('…');
  });

  it('retrouve un préfixe plus long qui tient malgré une largeur non monotone', () => {
    // Le préfixe de 4 unités ne tient pas, celui de 5 tient : le balayage descendant rend 5.
    const widths = [1, 2, 3, 9, 3, 9, 9, 9, 9];
    const units = widths.map((_w, index) => String(index + 1));
    const fits = (prefix: string): boolean => (widths[prefix.length - 1] ?? 0) <= 3;
    let reference = units.length;
    while (reference > 0 && !fits(units.slice(0, reference).join(''))) reference--;
    expect(reference).toBe(5);
    expect(longestFittingPrefix(units, fits)).toBe(reference);
  });
});

describe('mémorisation de la mise en forme', () => {
  it('rend une largeur strictement égale au calcul sans mémoire', () => {
    const text = 'إيجار الشقة رقم مائة';
    const size = 9.3;
    const scale = size / kit.unitsPerEm;
    const expected = visualRuns(text, 'rtl').reduce(
      (sum, run) => sum + kit.layout(run).positions.reduce((acc, position) => acc + position.xAdvance * scale, 0),
      0
    );
    expect(face.width(text, size)).toBe(expected);
    expect(face.width(text, size)).toBe(expected);
  });

  it('ne relance pas fontkit pour un texte déjà mis en forme', () => {
    const layout = jest.spyOn(kit as { layout: (text: string) => unknown }, 'layout');
    const text = 'مبلغ الإيجار الشهري المستحق';
    face.width(text, 9);
    const afterFirst = layout.mock.calls.length;
    expect(afterFirst).toBeGreaterThan(0);
    face.width(text, 9);
    face.width(text, 14);
    expect(layout.mock.calls.length).toBe(afterFirst);
  });
});
