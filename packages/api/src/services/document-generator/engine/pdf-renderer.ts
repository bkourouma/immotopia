/**
 * Rendu PDF (pdf-lib) d'un document résolu : en-tête d'agence, titre, numéro et
 * date, sections, paragraphes (alignés ou justifiés), listes, tableaux, couples
 * libellé / valeur, signatures, clôture, pied de page numéroté.
 *
 * Les gabarits du générateur sont en français : le rendu s'exécute sous
 * `runInFrench` (libellés fixes, en-tête et pied de page en français).
 *
 * Tout texte est écrit par une `TextFace` (lib/signature/seal-text) : police
 * Helvetica/WinAnsi tant que le texte s'y encode, et, quand le document contient
 * un caractère hors WinAnsi (arabe saisi dans un champ, nom d'agence arabe), police
 * Noto Sans Arabic embarquée avec mise en forme (lettres liées) et ordre
 * bidirectionnel. La mise en page reste de gauche à droite ; une ligne dont le premier
 * caractère fort est arabe est alignée à droite. Un caractère qu'aucune police ne sait
 * écrire (emoji) sort remplacé par « ? » sans jamais faire échouer pdf-lib.
 */

import { PDFDocument, rgb, type PDFPage } from 'pdf-lib';
import { runInFrench } from '../../../i18n';
import {
  drawDocumentHeader,
  embedImage,
  fontsOf,
  issuerIdentityLines,
  resolveDocumentBranding,
  fitInBox,
  type DocumentBranding
} from '../../../lib/documents/document-branding';
import { formatClauseDate } from '../../../lib/documents/clause-document-pdf';
import { drawDocumentFooters, footerRightText, FOOTER_RESERVED } from '../../../lib/documents/document-layout';
import { hasNonWinAnsi, sanitizeForPdf } from '../../../lib/documents/pdf-text';
import { embedUnicodeFonts, graphemes, TextFace } from '../../../lib/signature/seal-text';
import type { ResolvedBlock, ResolvedDocument } from './resolve-template';

export interface EngineRenderOptions {
  tenantId: string;
  number: string;
  date: Date;
}

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const CONTENT_WIDTH = PAGE.width - 2 * MARGIN;
const TOP = PAGE.height - MARGIN - 10;
const BODY_SIZE = 10;
const LINE = 13.5;
const LABEL_WIDTH = 150;
const GREY = rgb(0.35, 0.35, 0.35);
const RULE = rgb(0.8, 0.8, 0.8);
const TABLE_BORDER = rgb(0.7, 0.7, 0.7);

const BLACK = rgb(0, 0, 0);

interface Cursor {
  pdfDoc: PDFDocument;
  page: PDFPage;
  y: number;
  regular: TextFace;
  bold: TextFace;
}

/** Écrit un texte avec une face (police standard ou Unicode selon le texte). */
function drawText(
  page: PDFPage,
  text: string,
  opts: { x: number; y: number; size: number; font: TextFace; color?: ReturnType<typeof rgb> }
): void {
  opts.font.draw(page, text, { x: opts.x, y: opts.y, size: opts.size, color: opts.color ?? BLACK });
}

/** Retire les caractères de contrôle et les espaces insécables, que ni WinAnsi ni la mise en forme n'acceptent. */
function tidy(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
      .replace(/[\u00A0\u202F]/g, ' ')
      // Cases \u00E0 cocher : aucune police embarqu\u00E9e ne les a, elles s'impriment \u00AB [ ] \u00BB / \u00AB [x] \u00BB.
      .replace(/\u2610/g, '[ ]')
      .replace(/[\u2611\u2612]/g, '[x]')
  );
}

const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-zÀ-ɏ]/;

/** Vrai si le premier caractère « fort » du texte est de droite à gauche (arabe, hébreu). */
export function startsRightToLeft(text: string): boolean {
  for (const char of text) {
    if (RTL_CHAR.test(char)) return true;
    if (LTR_CHAR.test(char)) return false;
  }
  return false;
}

function newPage(cursor: Cursor): void {
  cursor.page = cursor.pdfDoc.addPage([PAGE.width, PAGE.height]);
  cursor.y = TOP;
}

function ensureSpace(cursor: Cursor, needed: number): void {
  if (cursor.y - needed < FOOTER_RESERVED) newPage(cursor);
}

/** Coupe un texte (retours à la ligne explicites respectés) en lignes de largeur `maxWidth`. */
function wrap(text: string, font: TextFace, size: number, maxWidth: number): string[] {
  const result: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const words = tidy(rawLine).split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || font.width(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      result.push(current);
      current = word;
    }
    result.push(current);
  }
  // Un mot plus large que la zone est coupé caractère par caractère.
  return result.flatMap(line => splitLongLine(line, font, size, maxWidth));
}

function splitLongLine(line: string, font: TextFace, size: number, maxWidth: number): string[] {
  if (font.width(line, size) <= maxWidth) return [line];
  const parts: string[] = [];
  let current = '';
  // Par graphèmes : une lettre arabe et ses signes ne sont jamais séparés.
  for (const char of graphemes(line)) {
    if (current && font.width(current + char, size) > maxWidth) {
      parts.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  if (current) parts.push(current);
  return parts;
}

function drawAligned(
  cursor: Cursor,
  line: string,
  opts: { x: number; width: number; font: TextFace; size: number; align: string; justify: boolean }
): void {
  const { x, width, size } = opts;
  if (!line) return;
  // Ligne arabe : sens de droite à gauche et alignement à droite (sauf centrage demandé).
  const rtl = startsRightToLeft(line);
  const font = rtl ? opts.font.withDirection('rtl') : opts.font;
  const align = rtl && opts.align !== 'center' ? 'right' : opts.align;
  const lineWidth = font.width(line, size);
  // Pas de justification mot à mot d'une ligne qui contient de l'arabe : l'ordre visuel des mots serait faux.
  if (opts.justify && align === 'justify' && !RTL_CHAR.test(line)) {
    const words = line.split(' ');
    if (words.length > 1) {
      const wordsWidth = words.reduce((sum, word) => sum + font.width(word, size), 0);
      const gap = (width - wordsWidth) / (words.length - 1);
      if (gap > 0 && gap < size * 2) {
        let cx = x;
        for (const word of words) {
          drawText(cursor.page, word, { x: cx, y: cursor.y, size, font });
          cx += font.width(word, size) + gap;
        }
        return;
      }
    }
  }
  let dx = x;
  if (align === 'center') dx = x + (width - lineWidth) / 2;
  else if (align === 'right') dx = x + width - lineWidth;
  drawText(cursor.page, line, { x: dx, y: cursor.y, size, font });
}

function drawParagraph(cursor: Cursor, block: Extract<ResolvedBlock, { type: 'paragraph' }>): void {
  const font = block.bold ? cursor.bold : cursor.regular;
  const lines = wrap(block.text, font, BODY_SIZE, CONTENT_WIDTH);
  const align = block.align ?? 'left';
  lines.forEach((line, index) => {
    ensureSpace(cursor, LINE);
    const next = lines[index + 1];
    const last = index === lines.length - 1 || next === '' || line === '';
    drawAligned(cursor, line, {
      x: MARGIN,
      width: CONTENT_WIDTH,
      font,
      size: BODY_SIZE,
      align,
      justify: !last
    });
    cursor.y -= LINE;
  });
  cursor.y -= 4;
}

function drawList(cursor: Cursor, block: Extract<ResolvedBlock, { type: 'list' }>): void {
  const indent = 18;
  block.items.forEach((item, index) => {
    const marker = block.ordered ? `${index + 1}.` : '•';
    const lines = wrap(item, cursor.regular, BODY_SIZE, CONTENT_WIDTH - indent);
    lines.forEach((line, lineIndex) => {
      ensureSpace(cursor, LINE);
      if (lineIndex === 0) {
        drawText(cursor.page, marker, { x: MARGIN + 4, y: cursor.y, size: BODY_SIZE, font: cursor.regular });
      }
      if (line) {
        const rtl = startsRightToLeft(line);
        const face = rtl ? cursor.regular.withDirection('rtl') : cursor.regular;
        const x = rtl ? MARGIN + CONTENT_WIDTH - face.width(line, BODY_SIZE) : MARGIN + indent;
        drawText(cursor.page, line, { x, y: cursor.y, size: BODY_SIZE, font: face });
      }
      cursor.y -= LINE;
    });
  });
  cursor.y -= 4;
}

function drawKeyValue(cursor: Cursor, block: Extract<ResolvedBlock, { type: 'keyValue' }>): void {
  for (const row of block.rows) {
    const labelLines = wrap(row.label, cursor.bold, 9, LABEL_WIDTH - 8);
    const valueLines = wrap(row.value || '-', cursor.regular, BODY_SIZE, CONTENT_WIDTH - LABEL_WIDTH);
    const count = Math.max(labelLines.length, valueLines.length);
    for (let index = 0; index < count; index += 1) {
      ensureSpace(cursor, LINE);
      const label = labelLines[index];
      const value = valueLines[index];
      if (label) drawText(cursor.page, label, { x: MARGIN, y: cursor.y, size: 9, font: cursor.bold, color: GREY });
      if (value) {
        // Valeur arabe : sens de droite à gauche, calée contre le bord droit de la colonne.
        const rtl = startsRightToLeft(value);
        const face = rtl ? cursor.regular.withDirection('rtl') : cursor.regular;
        const x = rtl ? MARGIN + CONTENT_WIDTH - face.width(value, BODY_SIZE) : MARGIN + LABEL_WIDTH;
        drawText(cursor.page, value, { x, y: cursor.y, size: BODY_SIZE, font: face });
      }
      cursor.y -= LINE;
    }
  }
  cursor.y -= 4;
}

function drawTable(cursor: Cursor, block: Extract<ResolvedBlock, { type: 'table' }>): void {
  const columnCount = Math.max(block.columns.length, ...block.rows.map(row => row.length), 1);
  const colWidth = CONTENT_WIDTH / columnCount;
  const pad = 4;
  const size = 9;
  const lineHeight = 11;

  const drawRow = (cells: string[], font: TextFace, header: boolean): void => {
    const wrapped = Array.from({ length: columnCount }, (_, index) =>
      wrap(cells[index] ?? '', font, size, colWidth - 2 * pad)
    );
    const height = Math.max(...wrapped.map(lines => lines.length), 1) * lineHeight + 2 * pad - 2;
    if (cursor.y - height < FOOTER_RESERVED) {
      newPage(cursor);
      if (!header) drawRow(block.columns, cursor.bold, true);
    }
    const top = cursor.y;
    wrapped.forEach((lines, index) => {
      const x = MARGIN + index * colWidth;
      cursor.page.drawRectangle({
        x,
        y: top - height,
        width: colWidth,
        height,
        borderColor: TABLE_BORDER,
        borderWidth: 0.5,
        ...(header ? { color: rgb(0.93, 0.93, 0.93) } : {})
      });
      lines.forEach((line, lineIndex) => {
        if (!line) return;
        drawText(cursor.page, line, {
          x: x + pad,
          y: top - pad - size - lineIndex * lineHeight + 2,
          size,
          font
        });
      });
    });
    cursor.y = top - height;
  };

  if (block.columns.length > 0) drawRow(block.columns, cursor.bold, true);
  for (const row of block.rows) drawRow(row, cursor.regular, false);
  cursor.y -= 8;
}

function drawSection(cursor: Cursor, section: ResolvedDocument['sections'][number]): void {
  if (section.heading) {
    ensureSpace(cursor, 60);
    cursor.y -= 6;
    const [first] = wrap(section.heading, cursor.bold, 11, CONTENT_WIDTH);
    drawText(cursor.page, first ?? '', { x: MARGIN, y: cursor.y, size: 11, font: cursor.bold });
    cursor.y -= 5;
    cursor.page.drawLine({
      start: { x: MARGIN, y: cursor.y },
      end: { x: PAGE.width - MARGIN, y: cursor.y },
      thickness: 0.4,
      color: RULE
    });
    cursor.y -= 14;
  }
  for (const block of section.blocks) {
    if (block.type === 'paragraph') drawParagraph(cursor, block);
    else if (block.type === 'list') drawList(cursor, block);
    else if (block.type === 'keyValue') drawKeyValue(cursor, block);
    else drawTable(cursor, block);
  }
}

function drawSignatures(cursor: Cursor, doc: ResolvedDocument): void {
  if (doc.signatures.length === 0) return;
  ensureSpace(cursor, 130);
  cursor.y -= 10;
  drawText(cursor.page, 'Signatures', { x: MARGIN, y: cursor.y, size: 11, font: cursor.bold });
  cursor.y -= 16;
  const perRow = Math.min(3, doc.signatures.length);
  const gap = 14;
  const boxWidth = (CONTENT_WIDTH - gap * (perRow - 1)) / perRow;
  for (let index = 0; index < doc.signatures.length; index += perRow) {
    ensureSpace(cursor, 90);
    const rowTop = cursor.y;
    doc.signatures.slice(index, index + perRow).forEach((signature, column) => {
      const x = MARGIN + column * (boxWidth + gap);
      cursor.page.drawRectangle({
        x,
        y: rowTop - 70,
        width: boxWidth,
        height: 76,
        borderColor: TABLE_BORDER,
        borderWidth: 0.6
      });
      const [role] = wrap(signature.role, cursor.bold, 9, boxWidth - 12);
      drawText(cursor.page, role ?? '', { x: x + 6, y: rowTop - 8, size: 9, font: cursor.bold });
      const [name] = wrap(signature.name || ' ', cursor.regular, 9, boxWidth - 12);
      drawText(cursor.page, name ?? '', {
        x: x + 6,
        y: rowTop - 66,
        size: 9,
        font: cursor.regular,
        color: GREY
      });
    });
    cursor.y = rowTop - 86;
  }
  if (doc.closing) {
    for (const line of wrap(doc.closing, cursor.regular, 8, CONTENT_WIDTH)) {
      ensureSpace(cursor, LINE);
      if (line) drawText(cursor.page, line, { x: MARGIN, y: cursor.y, size: 8, font: cursor.regular });
      cursor.y -= LINE;
    }
  }
}

function drawClosingOnly(cursor: Cursor, doc: ResolvedDocument): void {
  if (doc.signatures.length > 0 || !doc.closing) return;
  cursor.y -= 6;
  for (const line of wrap(doc.closing, cursor.regular, 8, CONTENT_WIDTH)) {
    ensureSpace(cursor, LINE);
    if (line) drawText(cursor.page, line, { x: MARGIN, y: cursor.y, size: 8, font: cursor.regular });
    cursor.y -= LINE;
  }
}

/** Tous les textes qui seront imprimés : sert à décider si une police Unicode est nécessaire. */
function printedTexts(doc: ResolvedDocument, branding: DocumentBranding, subtitle: string): string[] {
  const texts: string[] = [
    doc.title,
    subtitle,
    doc.closing ?? '',
    branding.issuer.name,
    ...issuerIdentityLines(branding.issuer)
  ];
  for (const section of doc.sections) {
    texts.push(section.heading ?? '');
    for (const block of section.blocks) {
      if (block.type === 'paragraph') texts.push(block.text);
      else if (block.type === 'list') texts.push(...block.items);
      else if (block.type === 'keyValue') for (const row of block.rows) texts.push(row.label, row.value);
      else texts.push(...block.columns, ...block.rows.flat());
    }
  }
  for (const signature of doc.signatures) texts.push(signature.role, signature.name);
  return texts;
}

/**
 * En-tête (logo, identité de l'agence, filet, titre, numéro, sous-titre) d'un document qui contient
 * du texte hors WinAnsi : même mise en page que l'en-tête commun, écrite avec les faces Unicode.
 */
async function drawUnicodeHeader(
  pdfDoc: PDFDocument,
  page: PDFPage,
  branding: DocumentBranding,
  faces: { regular: TextFace; bold: TextFace },
  head: { title: string; subtitle: string; right: string }
): Promise<number> {
  const width = PAGE.width - 2 * MARGIN;
  let textX = MARGIN;
  let bandBottom = PAGE.height - MARGIN;
  const logo = await embedImage(pdfDoc, branding.issuerLogo);
  if (logo) {
    const size = fitInBox(logo.width, logo.height, 90, 60);
    page.drawImage(logo, { x: MARGIN, y: PAGE.height - MARGIN - size.height, ...size });
    textX = MARGIN + 90 + 12;
    bandBottom = PAGE.height - MARGIN - size.height;
  }
  const fit = (text: string, face: TextFace, size: number, max: number): string => {
    const units = [...graphemes(tidy(text))];
    if (face.width(units.join(''), size) <= max) return units.join('');
    while (units.length > 1 && face.width(`${units.join('')}...`, size) > max) units.pop();
    return `${units.join('')}...`;
  };
  const textWidth = PAGE.width - MARGIN - textX;
  let y = PAGE.height - MARGIN - 12;
  const nameFace = startsRightToLeft(branding.issuer.name) ? faces.bold.withDirection('rtl') : faces.bold;
  drawText(page, fit(branding.issuer.name || ' ', nameFace, 12, textWidth), {
    x: textX,
    y,
    size: 12,
    font: nameFace
  });
  for (const line of issuerIdentityLines(branding.issuer).slice(0, 4)) {
    y -= 8 * 1.4;
    const face = startsRightToLeft(line) ? faces.regular.withDirection('rtl') : faces.regular;
    drawText(page, fit(line, face, 8, textWidth), { x: textX, y, size: 8, font: face, color: GREY });
  }
  const ruleY = Math.min(bandBottom, y - 4) - 10;
  page.drawLine({
    start: { x: MARGIN, y: ruleY },
    end: { x: MARGIN + width, y: ruleY },
    thickness: 0.5,
    color: RULE
  });
  y = ruleY - 8 - 16;
  const rightWidth = faces.bold.width(head.right, 10);
  drawText(page, head.right, { x: MARGIN + width - rightWidth, y, size: 10, font: faces.bold });
  const titleFace = startsRightToLeft(head.title) ? faces.bold.withDirection('rtl') : faces.bold;
  drawText(page, fit(head.title, titleFace, 16, width - rightWidth - 6), { x: MARGIN, y, size: 16, font: titleFace });
  if (head.subtitle) {
    y -= 10 * 1.5;
    const face = startsRightToLeft(head.subtitle) ? faces.regular.withDirection('rtl') : faces.regular;
    drawText(page, fit(head.subtitle, face, 10, width), { x: MARGIN, y, size: 10, font: face });
  }
  return y - 20;
}

/** Pied de page de toutes les pages avec les faces Unicode : filet, émetteur à gauche, référence et pagination à droite. */
function drawUnicodeFooters(pdfDoc: PDFDocument, face: TextFace, issuerName: string, reference: string): void {
  const pages = pdfDoc.getPages();
  pages.forEach((page, index) => {
    const { width } = page.getSize();
    const right = footerRightText(reference, index + 1, pages.length);
    const rightWidth = face.width(right, 7);
    page.drawLine({
      start: { x: MARGIN, y: 38 },
      end: { x: width - MARGIN, y: 38 },
      thickness: 0.5,
      color: RULE
    });
    drawText(page, right, { x: width - MARGIN - rightWidth, y: 26, size: 7, font: face, color: GREY });
    const maxWidth = width - 2 * MARGIN - rightWidth - 12;
    const units = [...graphemes(tidy(issuerName || ' '))];
    while (units.length > 1 && face.width(units.join(''), 7) > maxWidth) units.pop();
    const name = units.join('');
    const nameFace = startsRightToLeft(name) ? face.withDirection('rtl') : face;
    drawText(page, name, { x: MARGIN, y: 26, size: 7, font: nameFace, color: GREY });
  });
}

async function render(doc: ResolvedDocument, opts: EngineRenderOptions): Promise<Buffer> {
  const branding = await resolveDocumentBranding(opts.tenantId, null);
  const pdfDoc = await PDFDocument.create();
  const standard = await fontsOf(pdfDoc);
  const subtitle = [doc.subtitle, `Date : ${formatClauseDate(opts.date)}`].filter(Boolean).join(' - ');
  // Police Unicode embarquée seulement si un texte l'exige (saisie arabe, agence arabe).
  const unicode = printedTexts(doc, branding, subtitle).some(text => hasNonWinAnsi(tidy(text)))
    ? await embedUnicodeFonts(pdfDoc)
    : null;
  // `preserveText` : le texte logique (ActualText) reste extrait et copiable malgré l'ordre visuel des glyphes.
  const regular = new TextFace(standard.regular, unicode?.regular ?? null, 'ltr', true);
  const bold = new TextFace(standard.bold, unicode?.bold ?? null, 'ltr', true);
  const page = pdfDoc.addPage([PAGE.width, PAGE.height]);
  const right = `N° ${opts.number}`;
  const y = unicode
    ? await drawUnicodeHeader(pdfDoc, page, branding, { regular, bold }, { title: tidy(doc.title), subtitle, right })
    : await drawDocumentHeader(pdfDoc, page, branding, {
        title: sanitizeForPdf(doc.title),
        subtitle: sanitizeForPdf(subtitle),
        titleRight: sanitizeForPdf(right)
      });
  const cursor: Cursor = { pdfDoc, page, y, regular, bold };
  for (const section of doc.sections) drawSection(cursor, section);
  drawSignatures(cursor, doc);
  drawClosingOnly(cursor, doc);
  if (unicode) {
    pdfDoc.setTitle(tidy(doc.title));
    pdfDoc.setAuthor(tidy(branding.issuer.name));
    drawUnicodeFooters(pdfDoc, regular, branding.issuer.name, opts.number);
  } else {
    pdfDoc.setTitle(sanitizeForPdf(doc.title));
    await drawDocumentFooters(pdfDoc, { issuerName: branding.issuer.name, reference: opts.number });
  }
  return Buffer.from(await pdfDoc.save());
}

export function renderEnginePdf(doc: ResolvedDocument, opts: EngineRenderOptions): Promise<Buffer> {
  return runInFrench(() => render(doc, opts));
}
