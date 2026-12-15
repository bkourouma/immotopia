/**
 * Rendu PDF (pdf-lib) d'un document résolu : en-tête d'agence, titre, numéro et
 * date, sections, paragraphes (alignés ou justifiés), listes, tableaux, couples
 * libellé / valeur, signatures, clôture, pied de page numéroté.
 *
 * Les documents du générateur sont en français : le rendu s'exécute sous
 * `runInFrench` (polices Helvetica/WinAnsi, y compris en-tête et pied de page),
 * et tout texte passe par `sanitizeForPdf` pour ne jamais faire échouer pdf-lib.
 * Pas de rendu arabe : un caractère arabe saisi sort remplacé par « ? ».
 */

import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { runInFrench } from '../../../i18n';
import { drawDocumentHeader, fontsOf, resolveDocumentBranding } from '../../../lib/documents/document-branding';
import { formatClauseDate } from '../../../lib/documents/clause-document-pdf';
import { drawDocumentFooters, FOOTER_RESERVED } from '../../../lib/documents/document-layout';
import { sanitizeForPdf } from '../../../lib/documents/pdf-text';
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

interface Cursor {
  pdfDoc: PDFDocument;
  page: PDFPage;
  y: number;
  regular: PDFFont;
  bold: PDFFont;
}

function newPage(cursor: Cursor): void {
  cursor.page = cursor.pdfDoc.addPage([PAGE.width, PAGE.height]);
  cursor.y = TOP;
}

function ensureSpace(cursor: Cursor, needed: number): void {
  if (cursor.y - needed < FOOTER_RESERVED) newPage(cursor);
}

/** Coupe un texte (retours à la ligne explicites respectés) en lignes de largeur `maxWidth`. */
function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const result: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const words = sanitizeForPdf(rawLine).split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      result.push('');
      continue;
    }
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (!current || font.widthOfTextAtSize(candidate, size) <= maxWidth) {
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

function splitLongLine(line: string, font: PDFFont, size: number, maxWidth: number): string[] {
  if (font.widthOfTextAtSize(line, size) <= maxWidth) return [line];
  const parts: string[] = [];
  let current = '';
  for (const char of line) {
    if (current && font.widthOfTextAtSize(current + char, size) > maxWidth) {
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
  opts: { x: number; width: number; font: PDFFont; size: number; align: string; justify: boolean }
): void {
  const { x, width, font, size } = opts;
  if (!line) return;
  const lineWidth = font.widthOfTextAtSize(line, size);
  if (opts.justify && opts.align === 'justify') {
    const words = line.split(' ');
    if (words.length > 1) {
      const wordsWidth = words.reduce((sum, word) => sum + font.widthOfTextAtSize(word, size), 0);
      const gap = (width - wordsWidth) / (words.length - 1);
      if (gap > 0 && gap < size * 2) {
        let cx = x;
        for (const word of words) {
          cursor.page.drawText(word, { x: cx, y: cursor.y, size, font });
          cx += font.widthOfTextAtSize(word, size) + gap;
        }
        return;
      }
    }
  }
  let dx = x;
  if (opts.align === 'center') dx = x + (width - lineWidth) / 2;
  else if (opts.align === 'right') dx = x + width - lineWidth;
  cursor.page.drawText(line, { x: dx, y: cursor.y, size, font });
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
        cursor.page.drawText(marker, { x: MARGIN + 4, y: cursor.y, size: BODY_SIZE, font: cursor.regular });
      }
      if (line) cursor.page.drawText(line, { x: MARGIN + indent, y: cursor.y, size: BODY_SIZE, font: cursor.regular });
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
      if (label) cursor.page.drawText(label, { x: MARGIN, y: cursor.y, size: 9, font: cursor.bold, color: GREY });
      if (value) {
        cursor.page.drawText(value, { x: MARGIN + LABEL_WIDTH, y: cursor.y, size: BODY_SIZE, font: cursor.regular });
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

  const drawRow = (cells: string[], font: PDFFont, header: boolean): void => {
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
        cursor.page.drawText(line, {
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
    cursor.page.drawText(first ?? '', { x: MARGIN, y: cursor.y, size: 11, font: cursor.bold });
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
  cursor.page.drawText('Signatures', { x: MARGIN, y: cursor.y, size: 11, font: cursor.bold });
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
      cursor.page.drawText(role ?? '', { x: x + 6, y: rowTop - 8, size: 9, font: cursor.bold });
      const [name] = wrap(signature.name || ' ', cursor.regular, 9, boxWidth - 12);
      cursor.page.drawText(name ?? '', {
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
      if (line) cursor.page.drawText(line, { x: MARGIN, y: cursor.y, size: 8, font: cursor.regular });
      cursor.y -= LINE;
    }
  }
}

function drawClosingOnly(cursor: Cursor, doc: ResolvedDocument): void {
  if (doc.signatures.length > 0 || !doc.closing) return;
  cursor.y -= 6;
  for (const line of wrap(doc.closing, cursor.regular, 8, CONTENT_WIDTH)) {
    ensureSpace(cursor, LINE);
    if (line) cursor.page.drawText(line, { x: MARGIN, y: cursor.y, size: 8, font: cursor.regular });
    cursor.y -= LINE;
  }
}

async function render(doc: ResolvedDocument, opts: EngineRenderOptions): Promise<Buffer> {
  const branding = await resolveDocumentBranding(opts.tenantId, null);
  const pdfDoc = await PDFDocument.create();
  const { regular, bold } = await fontsOf(pdfDoc);
  const page = pdfDoc.addPage([PAGE.width, PAGE.height]);
  const subtitle = [doc.subtitle, `Date : ${formatClauseDate(opts.date)}`].filter(Boolean).join(' - ');
  const y = await drawDocumentHeader(pdfDoc, page, branding, {
    title: sanitizeForPdf(doc.title),
    subtitle: sanitizeForPdf(subtitle),
    titleRight: sanitizeForPdf(`N° ${opts.number}`)
  });
  const cursor: Cursor = { pdfDoc, page, y, regular, bold };
  for (const section of doc.sections) drawSection(cursor, section);
  drawSignatures(cursor, doc);
  drawClosingOnly(cursor, doc);
  pdfDoc.setTitle(sanitizeForPdf(doc.title));
  await drawDocumentFooters(pdfDoc, { issuerName: branding.issuer.name, reference: opts.number });
  return Buffer.from(await pdfDoc.save());
}

export function renderEnginePdf(doc: ResolvedDocument, opts: EngineRenderOptions): Promise<Buffer> {
  return runInFrench(() => render(doc, opts));
}
