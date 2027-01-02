import * as fontkit from '@pdf-lib/fontkit';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFStream,
  decodePDFRawStream,
  type PDFPage
} from 'pdf-lib';

/**
 * Relit le texte d'un PDF produit par pdf-lib, comme le ferait un lecteur :
 * texte par `ToUnicode` (ou WinAnsi pour les polices standard), et dessin
 * vérifié dans le programme de police embarqué. Un « ? » écrit à la place d'un
 * caractère ressort donc en « ? », et un carré vide dans `missingGlyphs`.
 *
 *   const pdf = await readPdfText(bytes);
 *   expect(pdf.text).toContain('租金');
 *   expect(pdf.text).not.toContain('?');
 *   expect(pdf.missingGlyphs).toEqual([]);
 */
export interface PdfTextReport {
  /** Un élément par page ; une ligne par opérateur d'écriture, dans l'ordre du dessin. */
  pages: string[][];
  /** Tout le texte, une ligne par opérateur d'écriture. */
  text: string;
  /** Noms (`BaseFont`) des polices réellement utilisées pour écrire. */
  fonts: string[];
  /** Caractères sans glyphe (`.notdef`), sans contour ou sans correspondance Unicode. */
  missingGlyphs: string[];
}

/** Partie de fontkit absente de ses types. */
interface GlyphProgram {
  getGlyph(id: number): { path: { commands: unknown[] } };
}

interface FontReader {
  name: string;
  read(hex: string): { text: string; missing: string[] };
}

const streamBytes = (stream: PDFStream): Buffer => Buffer.from(decodePDFRawStream(stream as PDFRawStream).decode());

function utf16(hex: string): string {
  return String.fromCharCode(...(hex.match(/.{4}/g) ?? []).map(unit => parseInt(unit, 16)));
}

function composite(name: string, font: PDFDict): FontReader {
  const unicode = new Map<string, string>();
  const cmap = streamBytes(font.lookup(PDFName.of('ToUnicode'), PDFStream)).toString('latin1');
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, cid, value] of block[1].matchAll(/<([0-9a-f]{4})>\s*<([0-9a-f]*)>/gi)) {
      unicode.set(cid.toLowerCase(), utf16(value));
    }
  }
  const descendant = font.lookup(PDFName.of('DescendantFonts'), PDFArray).lookup(0, PDFDict);
  const program = descendant.lookup(PDFName.of('FontDescriptor'), PDFDict).lookup(PDFName.of('FontFile2'), PDFStream);
  const kit = fontkit.create(new Uint8Array(streamBytes(program))) as unknown as GlyphProgram;
  const map = descendant.lookup(PDFName.of('CIDToGIDMap'));
  const glyphMap = map instanceof PDFStream ? streamBytes(map) : null;
  return {
    name,
    read(hex) {
      let text = '';
      const missing: string[] = [];
      for (const cid of hex.toLowerCase().match(/.{4}/g) ?? []) {
        const char = unicode.get(cid);
        const code = parseInt(cid, 16);
        const glyph = glyphMap ? glyphMap.readUInt16BE(2 * code) : code;
        const blank = char !== undefined && /^\s*$/.test(char);
        if (char === undefined || glyph === 0 || (!blank && kit.getGlyph(glyph).path.commands.length === 0)) {
          missing.push(char ?? `<${cid}>`);
        }
        text += char ?? '\uFFFD';
      }
      return { text, missing };
    }
  };
}

function readerOf(font: PDFDict): FontReader {
  const name = font.lookup(PDFName.of('BaseFont'), PDFName).decodeText();
  if (font.lookup(PDFName.of('Subtype')) === PDFName.of('Type0')) return composite(name, font);
  return {
    name,
    read: hex => ({ text: new TextDecoder('windows-1252').decode(Buffer.from(hex, 'hex')), missing: [] })
  };
}

function contentOf(page: PDFPage): string {
  const contents = page.node.Contents();
  if (!contents) return '';
  const streams =
    contents instanceof PDFArray ? contents.asArray().map((_, i) => contents.lookup(i, PDFStream)) : [contents];
  return streams.map(stream => streamBytes(stream).toString('latin1')).join('\n');
}

export async function readPdfText(pdf: Uint8Array): Promise<PdfTextReport> {
  const doc = await PDFDocument.load(pdf);
  const readers = new Map<PDFDict, FontReader>();
  const used = new Set<string>();
  const missingGlyphs: string[] = [];
  const pages = doc.getPages().map(page => {
    const fonts = page.node.Resources()?.lookupMaybe(PDFName.of('Font'), PDFDict);
    const lines: string[] = [];
    let current: FontReader | undefined;
    for (const [, key, hex] of contentOf(page).matchAll(/\/(\S+)\s+[\d.]+\s+Tf|<([0-9a-f]*)>\s*Tj/gi)) {
      if (key) {
        const font = fonts!.lookup(PDFName.of(key), PDFDict);
        current = readers.get(font) ?? readerOf(font);
        readers.set(font, current);
        continue;
      }
      const { text, missing } = current!.read(hex);
      used.add(current!.name);
      missingGlyphs.push(...missing);
      lines.push(text);
    }
    return lines;
  });
  return { pages, text: pages.flat().join('\n'), fonts: [...used], missingGlyphs };
}
