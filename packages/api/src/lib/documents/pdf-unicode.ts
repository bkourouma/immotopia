import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { readFile } from 'fs/promises';
import * as fontkit from '@pdf-lib/fontkit';
import {
  CustomFontEmbedder,
  PDFDocument,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFRef,
  PDFString,
  StandardFonts,
  type PDFContext
} from 'pdf-lib';
import { currentLanguage, t, type Language } from '../../i18n';
import { AppError } from '../../middleware/error-middleware';
import { logger } from '../../utils/logger';

/**
 * Polices des PDF dessinés avec pdf-lib, selon la langue de la requête.
 *
 * Les polices standard (`Helvetica`…) encodent en WinAnsi : ni chinois, ni
 * « ŋ » wolof. En `zh` et `wo`, `embedPdfFont` rend à leur place un `PDFFont`
 * ordinaire adossé à une police Unicode ; dans les autres langues, il appelle
 * simplement `pdfDoc.embedFont` et la sortie ne change pas.
 *
 * - `zh` : Noto Sans SC (`@expo-google-fonts/noto-sans-sc`), sans italique.
 * - `wo` : Liberation Sans, livrée par `pdfjs-dist` (dépendance de production).
 *   Elle a les MÊMES chasses que Helvetica, donc la même mise en page qu'en
 *   français, et couvre tout WinAnsi. Noto Sans Arabic a bien « ŋ » mais pas
 *   « ² » : une surface « 45 m² » serait sortie « 45 m? ».
 *
 * Sous-ensemble différé : le document ne connaît ses caractères qu'une fois
 * dessiné. `encodeText` donne à chaque caractère nouveau le numéro suivant
 * (CID) ; à l'enregistrement, HarfBuzz découpe la police sur ces seuls
 * caractères et `CIDToGIDMap` relie les numéros déjà écrits aux glyphes du
 * sous-ensemble. `ToUnicode` garde le texte copiable et cherchable.
 *
 * Un caractère = un glyphe, sans mise en forme : suffisant pour le latin et le
 * chinois, faux pour l'arabe ou l'hébreu, qui sont donc déclarés non couverts
 * (`TextFace` et `pdf-arabic.ts` les prennent en charge).
 */

/** Caractères propres à WinAnsi (Windows-1252) au-delà de Latin-1. */
export const WINANSI_EXTRA_CHARS = 'ŒœŠšŸŽžƒˆ˜' + '–—‘’‚“”„†‡•…‰‹›€™';

export type PdfFontFamily = 'standard' | 'chinese' | 'latin';
type UnicodeFamily = Exclude<PdfFontFamily, 'standard'>;
type FontStyle = 'regular' | 'bold' | 'italic' | 'boldItalic';

const CHINESE = '@expo-google-fonts/noto-sans-sc';
const LATIN = 'pdfjs-dist/standard_fonts/LiberationSans';

/** Chemins résolus par Node, quel que soit l'emplacement réel de `node_modules`. */
const FONT_FILES: Record<UnicodeFamily, Record<FontStyle, string>> = {
  chinese: {
    regular: `${CHINESE}/400Regular/NotoSansSC_400Regular.ttf`,
    bold: `${CHINESE}/700Bold/NotoSansSC_700Bold.ttf`,
    italic: `${CHINESE}/400Regular/NotoSansSC_400Regular.ttf`,
    boldItalic: `${CHINESE}/700Bold/NotoSansSC_700Bold.ttf`
  },
  latin: {
    regular: `${LATIN}-Regular.ttf`,
    bold: `${LATIN}-Bold.ttf`,
    italic: `${LATIN}-Italic.ttf`,
    boldItalic: `${LATIN}-BoldItalic.ttf`
  }
};

/** Famille de polices qui écrit une langue ; `standard` = polices pdf-lib d'origine. */
export function pdfFontFamily(language: Language = currentLanguage()): PdfFontFamily {
  if (language === 'zh') return 'chinese';
  return language === 'wo' ? 'latin' : 'standard';
}

// ------------------------------------------------------- fichiers de police

/** Fichier de police absent ou illisible sur le serveur : le PDF ne sort pas, plutôt qu'en « ? ». */
export class PdfFontUnavailableError extends AppError {
  constructor(
    readonly fontFile: string,
    readonly reason: unknown
  ) {
    super(t('Police du document introuvable sur le serveur. Prévenez votre administrateur.'), 500);
  }
}

function fontUnavailable(file: string, error: unknown): PdfFontUnavailableError {
  logger.error(`Police PDF introuvable ou illisible : ${file}. Vérifiez l'installation des dépendances de l'API.`, {
    fontFile: file,
    error: error instanceof Error ? error.message : String(error)
  });
  return new PdfFontUnavailableError(file, error);
}

// ------------------------------------------------------------- métriques

const NO_GLYPH = 0xffff;
const QUESTION_MARK = 0x3f;
const SPACE = 0x20;

/** Écritures de droite à gauche : un glyphe par caractère les rendrait fausses. */
const isRightToLeft = (code: number): boolean =>
  (code >= 0x0590 && code <= 0x08ff) ||
  (code >= 0xfb1d && code <= 0xfdff) ||
  (code >= 0xfe70 && code <= 0xfeff) ||
  (code >= 0x10800 && code <= 0x10fff);

const isControl = (code: number): boolean => code < 0x20 || (code >= 0x7f && code <= 0x9f);

/** Ce qu'il faut garder d'une police pour mesurer : environ 400 Kio, contre 10 Mio pour le fichier chinois. */
class FontMetrics {
  private constructor(
    readonly postscriptName: string,
    readonly unitsPerEm: number,
    readonly ascent: number,
    readonly descent: number,
    readonly capHeight: number,
    readonly xHeight: number,
    readonly italicAngle: number,
    readonly bbox: { minX: number; minY: number; maxX: number; maxY: number },
    /** Chasse par point de code, `NO_GLYPH` si la police ne l'écrit pas. */
    private readonly advances: Uint16Array
  ) {}

  /** Lecture synchrone : `sanitizeForPdf` l'est, et la table ne se construit qu'une fois par processus. */
  static load(file: string): FontMetrics {
    let bytes: Buffer;
    try {
      bytes = readFileSync(require.resolve(file));
    } catch (error) {
      throw fontUnavailable(file, error);
    }
    const kit = fontkit.create(bytes) as fontkit.Font & {
      directory: { tables: Record<string, { offset: number }> };
      hhea: { numberOfMetrics: number };
    };
    const codes = kit.characterSet;
    const advances = new Uint16Array(codes.reduce((max, code) => Math.max(max, code), 0) + 1).fill(NO_GLYPH);
    const { offset } = kit.directory.tables.hmtx;
    const lastMetric = kit.hhea.numberOfMetrics - 1;
    for (const code of codes) {
      if (isControl(code) || isRightToLeft(code)) continue;
      const glyph = kit.glyphForCodePoint(code).id;
      if (glyph > 0) advances[code] = bytes.readUInt16BE(offset + 4 * Math.min(glyph, lastMetric));
    }
    const { minX, minY, maxX, maxY } = kit.bbox;
    return new FontMetrics(
      kit.postscriptName ?? 'Font',
      kit.unitsPerEm,
      kit.ascent,
      kit.descent,
      kit.capHeight || kit.ascent,
      kit.xHeight || 0,
      kit.italicAngle,
      { minX, minY, maxX, maxY },
      advances
    );
  }

  covers(code: number): boolean {
    return code < this.advances.length && this.advances[code] !== NO_GLYPH;
  }

  advance(code: number): number {
    return this.advances[code];
  }

  /** Lu par `PDFFont.getCharacterSet()`. */
  get characterSet(): number[] {
    return Array.from(this.advances.keys()).filter(code => this.covers(code));
  }
}

const metricsByFile = new Map<string, FontMetrics>();

function metricsOf(file: string): FontMetrics {
  let metrics = metricsByFile.get(file);
  if (!metrics) {
    metrics = FontMetrics.load(file);
    metricsByFile.set(file, metrics);
  }
  return metrics;
}

// ----------------------------------------------------------------- texte

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
/** Insécables, fines et autres espaces typographiques (l'espace chinoise U+3000 reste telle quelle). */
const SPACES = /[\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F]/g;
/** Marques de sens, liants et sélecteurs de variante : sans rendu, ils disparaissent au lieu de donner « ? ». */
const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]|\p{Variation_Selector}|\p{Surrogate}/gu;

/**
 * Texte que la police Unicode de `family` sait écrire en entier : contrôles et
 * espaces fines ramenés à une espace, accents composés, le reste en « ? ».
 */
export function unicodeSafeText(text: string, family: UnicodeFamily): string {
  const metrics = metricsOf(FONT_FILES[family].regular);
  const flat = text.normalize('NFC').replace(CONTROL_CHARS, ' ').replace(SPACES, ' ').replace(INVISIBLE, '');
  let out = '';
  for (const char of flat) {
    if (metrics.covers(char.codePointAt(0)!)) out += char;
    else out += char === '\u3000' ? ' ' : '?';
  }
  return out;
}

// ------------------------------------------------- police à sous-ensemble différé

/** Tables OpenType sans usage dans un PDF (les glyphes y sont désignés par leur numéro). */
const UNUSED_TABLES = ['GSUB', 'GPOS', 'GDEF', 'BASE', 'STAT', 'vhea', 'vmtx', 'VORG', 'DSIG', 'gasp', 'name'];

type SubsetFont = (
  font: Buffer,
  text: string,
  options: { targetFormat: 'sfnt'; noHinting: boolean; noLayoutClosure: boolean; dropTables: string[] }
) => Promise<Buffer>;

/** Programme de police réduit à `text`, et numéro de glyphe de chacun de ses caractères. */
async function subsetProgram(file: string, text: string): Promise<{ bytes: Buffer; glyphs: number[] }> {
  const { default: subsetFont } = await import('subset-font');
  let program: Buffer;
  try {
    program = await readFile(require.resolve(file));
  } catch (error) {
    throw fontUnavailable(file, error);
  }
  const bytes = await (subsetFont as SubsetFont)(program, text, {
    targetFormat: 'sfnt',
    noHinting: true,
    noLayoutClosure: true,
    dropTables: UNUSED_TABLES
  });
  const kit = fontkit.create(bytes);
  const glyphs = Array.from(text, char => kit.glyphForCodePoint(char.codePointAt(0)!).id);
  if (glyphs.includes(0)) throw new Error(`Glyphe absent du sous-ensemble de ${file}`);
  return { bytes, glyphs };
}

const hex4 = (value: number): string => value.toString(16).padStart(4, '0');

/** Unités UTF-16 d'un caractère, en hexadécimal (paire de substitution comprise). */
const utf16Hex = (char: string): string =>
  Array.from({ length: char.length }, (_, i) => hex4(char.charCodeAt(i))).join('');

/** Table CID → texte, par blocs de 100 (limite de la norme). */
function toUnicodeCMap(chars: readonly string[]): string {
  const blocks: string[] = [];
  for (let start = 0; start < chars.length; start += 100) {
    const lines = chars.slice(start, start + 100).map((char, i) => `<${hex4(start + i + 1)}> <${utf16Hex(char)}>`);
    blocks.push(`${lines.length} beginbfchar\n${lines.join('\n')}\nendbfchar`);
  }
  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange\n<0000> <ffff>\nendcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end'
  ].join('\n');
}

/** Préfixe de sous-ensemble (six majuscules) exigé par la norme, stable pour un même contenu. */
function subsetTag(file: string, text: string): string {
  const digest = createHash('sha256').update(file).update(text).digest();
  return Array.from(digest.subarray(0, 6), byte => String.fromCharCode(65 + (byte % 26))).join('');
}

type FontRefs = Record<'program' | 'descriptor' | 'descendant' | 'glyphMap' | 'toUnicode', PDFRef>;

/**
 * `PDFFont` n'accepte qu'un `CustomFontEmbedder` ou un `StandardFontEmbedder` :
 * on dérive du premier, dont seules les mesures de hauteur restent utilisées.
 */
class DeferredSubsetEmbedder extends CustomFontEmbedder {
  /** Caractères dessinés, dans l'ordre : le n-ième a le CID n + 1 (le CID 0 est `.notdef`). */
  private readonly chars: string[] = [];
  private readonly cids = new Map<number, number>();
  private embeddedCount = -1;
  private refs?: FontRefs;

  constructor(
    private readonly file: string,
    private readonly metrics: FontMetrics
  ) {
    super(metrics as unknown as CustomFontEmbedder['font'], new Uint8Array(0));
  }

  /**
   * Point de code à dessiner. Comme une police standard, lève sur ce qu'elle ne
   * sait pas écrire : `TextFace` s'en sert pour passer à une autre police, et
   * les générateurs appellent `sanitizeForPdf` avant. Seule exception : ce que
   * Helvetica aurait écrit (« Š » en chinois) donne « ? », pour qu'un dessin
   * qui passe en français ne lève jamais en `zh` ou `wo`.
   */
  private drawable(char: string): number {
    const code = char.codePointAt(0)!;
    if (this.metrics.covers(code)) return code;
    if (char.search(SPACES) === 0) return SPACE;
    if ((code >= 0xa0 && code <= 0xff) || WINANSI_EXTRA_CHARS.includes(char)) return QUESTION_MARK;
    throw new Error(`${this.fontName} cannot encode "${char}" (0x${code.toString(16)})`);
  }

  override encodeText(text: string): PDFHexString {
    let hex = '';
    for (const char of text.normalize('NFC')) {
      const code = this.drawable(char);
      let cid = this.cids.get(code);
      if (cid === undefined) {
        cid = this.chars.push(String.fromCodePoint(code));
        this.cids.set(code, cid);
      }
      hex += hex4(cid);
    }
    return PDFHexString.of(hex);
  }

  override widthOfTextAtSize(text: string, size: number): number {
    let units = 0;
    for (const char of text.normalize('NFC')) units += this.metrics.advance(this.drawable(char));
    return (units * size) / this.metrics.unitsPerEm;
  }

  /** Appelé par pdf-lib à chaque `save()` ou `flush()` ; un second passage réécrit les mêmes objets. */
  override async embedIntoContext(context: PDFContext, ref: PDFRef = context.nextRef()): Promise<PDFRef> {
    if (this.chars.length === this.embeddedCount) return ref;
    if (this.chars.length === 0) {
      // Police demandée mais jamais dessinée : aucun texte ne la cite, pas de programme à embarquer.
      context.assign(ref, context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' }));
      return ref;
    }
    const count = this.chars.length;
    const chars = this.chars.slice();
    const text = chars.join('');
    const { bytes, glyphs } = await subsetProgram(this.file, text);

    const refs = (this.refs ??= {
      program: context.nextRef(),
      descriptor: context.nextRef(),
      descendant: context.nextRef(),
      glyphMap: context.nextRef(),
      toUnicode: context.nextRef()
    });
    const { metrics } = this;
    const scaled = (value: number): number => Math.round((value * 1000) / metrics.unitsPerEm);
    const baseFont = PDFName.of(`${subsetTag(this.file, text)}+${metrics.postscriptName}`);

    const glyphMap = Buffer.alloc(2 * (count + 1));
    glyphs.forEach((glyph, index) => glyphMap.writeUInt16BE(glyph, 2 * (index + 1)));

    context.assign(refs.program, context.flateStream(bytes, { Length1: bytes.length }));
    context.assign(refs.glyphMap, context.flateStream(glyphMap));
    context.assign(refs.toUnicode, context.flateStream(toUnicodeCMap(chars)));
    context.assign(
      refs.descriptor,
      context.obj({
        Type: 'FontDescriptor',
        FontName: baseFont,
        Flags: metrics.italicAngle === 0 ? 4 : 4 | 64,
        FontBBox: [metrics.bbox.minX, metrics.bbox.minY, metrics.bbox.maxX, metrics.bbox.maxY].map(scaled),
        ItalicAngle: metrics.italicAngle,
        Ascent: scaled(metrics.ascent),
        Descent: scaled(metrics.descent),
        CapHeight: scaled(metrics.capHeight),
        XHeight: scaled(metrics.xHeight),
        StemV: 80,
        FontFile2: refs.program
      })
    );
    context.assign(
      refs.descendant,
      context.obj({
        Type: 'Font',
        Subtype: 'CIDFontType2',
        BaseFont: baseFont,
        CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
        FontDescriptor: refs.descriptor,
        W: [1, chars.map(char => (metrics.advance(char.codePointAt(0)!) * 1000) / metrics.unitsPerEm)],
        CIDToGIDMap: refs.glyphMap
      })
    );
    context.assign(
      ref,
      context.obj({
        Type: 'Font',
        Subtype: 'Type0',
        BaseFont: baseFont,
        Encoding: 'Identity-H',
        DescendantFonts: [refs.descendant],
        ToUnicode: refs.toUnicode
      })
    );
    this.embeddedCount = count;
    return ref;
  }
}

/** pdf-lib n'expose pas d'inscription d'une police déjà construite : elle doit rejoindre la liste embarquée par `save()`. */
function registerFont(pdfDoc: PDFDocument, font: PDFFont): void {
  const { fonts } = pdfDoc as unknown as { fonts?: PDFFont[] };
  if (!Array.isArray(fonts)) throw new Error('pdf-lib : liste des polices du document introuvable');
  fonts.push(font);
}

const unicodeFonts = new WeakMap<PDFDocument, Map<string, PDFFont>>();

function unicodeFontOf(pdfDoc: PDFDocument, file: string): PDFFont {
  let fonts = unicodeFonts.get(pdfDoc);
  if (!fonts) {
    fonts = new Map();
    unicodeFonts.set(pdfDoc, fonts);
  }
  let font = fonts.get(file);
  if (!font) {
    font = PDFFont.of(pdfDoc.context.nextRef(), pdfDoc, new DeferredSubsetEmbedder(file, metricsOf(file)));
    registerFont(pdfDoc, font);
    fonts.set(file, font);
  }
  return font;
}

/**
 * Remplace `pdfDoc.embedFont(StandardFonts.X)` dans un générateur : même appel,
 * même `PDFFont`. En `zh` et `wo`, la police Unicode de même graisse (et de
 * même style si elle existe), partagée par tout le document ; sinon, exactement
 * la police standard demandée. Les polices de symboles ne sont jamais remplacées.
 */
export async function embedPdfFont(pdfDoc: PDFDocument, name: StandardFonts): Promise<PDFFont> {
  const family = pdfFontFamily();
  if (family === 'standard' || name === StandardFonts.Symbol || name === StandardFonts.ZapfDingbats) {
    return pdfDoc.embedFont(name);
  }
  const bold = name.includes('Bold');
  const italic = /Italic|Oblique/.test(name);
  const style: FontStyle = bold ? (italic ? 'boldItalic' : 'bold') : italic ? 'italic' : 'regular';
  return unicodeFontOf(pdfDoc, FONT_FILES[family][style]);
}
