/**
 * Sommaire de l'export du dossier d'un bail — spec 053, contracts.md §7.
 *
 * Deux rendus du même modèle, tous deux PURS (aucune lecture de base ni de
 * disque, aucune écriture) :
 *   - `buildSummaryCsv`  : tableau `00-sommaire.csv` (BOM, `;`, CRLF, cellules
 *     neutralisées contre l'injection de formule par `csvLine`) ;
 *   - `buildSummaryPdf`  : `00-sommaire.pdf`, A4 paysage, tableau paginé, pied
 *     de page numéroté, SHA-256 en entier (64 caractères) en police réduite.
 *
 * Le sommaire ne dit rien de ce qui a été filtré en amont : il ne liste que
 * ce que l'archive contient (ou, pour un fichier absent du disque, ce qu'elle
 * aurait dû contenir, avec la mention « fichier introuvable » et sans empreinte).
 *
 * Polices standard (Helvetica, Courier) : tout caractère hors WinAnsi (arabe,
 * emoji…) est remplacé par `?` AVANT l'écriture (`toWinAnsi`), sinon pdf-lib lève.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { CSV_BOM, csvLine } from '../../../services/tenant-data-export/csv';
import { sanitizeForPdf } from '../../documents/pdf-text';

export interface SummaryEntry {
  /** Chemin DANS l'archive (jamais un chemin disque). */
  path: string;
  title: string;
  type: string;
  /** `AAAA-MM-JJ` ou null. */
  date: string | null;
  sizeBytes: number | null;
  /** SHA-256 hexadécimal (64 caractères) des octets écrits dans l'archive ; null si absent. */
  sha256: string | null;
  /** Ex. « fichier introuvable ». */
  remark?: string | null;
}

export interface DossierSummaryModel {
  lease: {
    leaseNumber: string;
    propertyTitle: string;
    propertyAddress: string | null;
    renterName: string;
  };
  /** Instant de l'export. */
  exportedAt: Date;
  entries: SummaryEntry[];
  /** Remarques générales (ex. « les photos des états des lieux ne sont pas incluses »). */
  notes: string[];
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------

/**
 * Texte encodable par une police standard : contrôles et espaces insécables en
 * espace, tout caractère hors WinAnsi en `?`. Un emoji (deux unités UTF-16)
 * donne un seul `?`.
 */
export function toWinAnsi(text: string): string {
  return sanitizeForPdf(text.replace(/[\u{10000}-\u{10FFFF}]/gu, '?'));
}

/**
 * Coupe `text` en lignes de largeur `maxWidth` au plus. Coupe aux espaces, puis
 * caractère par caractère pour un mot plus large que la colonne (chemin, empreinte).
 */
export function wrapText(text: string, measure: (value: string) => number, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = '';
  const push = (): void => {
    if (current) lines.push(current);
    current = '';
  };
  for (const word of text.split(' ')) {
    if (!word) continue;
    const candidate = current ? `${current} ${word}` : word;
    if (measure(candidate) <= maxWidth) {
      current = candidate;
      continue;
    }
    push();
    if (measure(word) <= maxWidth) {
      current = word;
      continue;
    }
    for (const char of Array.from(word)) {
      if (current && measure(current + char) > maxWidth) push();
      current += char;
    }
  }
  push();
  return lines.length > 0 ? lines : [''];
}

function formatSize(bytes: number | null): string {
  if (bytes === null) return '';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function formatInstant(date: Date): string {
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export const SUMMARY_CSV_HEADER = [
  'Chemin',
  'Titre',
  'Type',
  'Date',
  'Taille (octets)',
  'SHA-256',
  'Remarque'
] as const;

/** `00-sommaire.csv` : une ligne par entrée, puis une ligne par remarque générale. */
export function buildSummaryCsv(model: DossierSummaryModel): string {
  let out = CSV_BOM + csvLine([...SUMMARY_CSV_HEADER]);
  for (const entry of model.entries) {
    out += csvLine([
      entry.path,
      entry.title,
      entry.type,
      entry.date ?? '',
      entry.sizeBytes === null ? '' : entry.sizeBytes,
      entry.sha256 ?? '',
      entry.remark ?? ''
    ]);
  }
  for (const note of model.notes) out += csvLine(['', note, 'Remarque', '', '', '', '']);
  return out;
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const MARGIN = 32;
const FOOTER_Y = 18;
const BODY_SIZE = 7;
const HASH_SIZE = 5.4;
const LINE_HEIGHT = 8.6;
const HASH_LINE_HEIGHT = 7;
const CELL_GAP = 6;

interface Column {
  key: 'path' | 'title' | 'type' | 'date' | 'size' | 'sha';
  label: string;
  width: number;
}

const COLUMNS: Column[] = [
  { key: 'path', label: 'Chemin', width: 190 },
  { key: 'title', label: 'Titre', width: 130 },
  { key: 'type', label: 'Type', width: 80 },
  { key: 'date', label: 'Date', width: 42 },
  { key: 'size', label: 'Taille', width: 40 },
  { key: 'sha', label: 'SHA-256', width: 205 }
];

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
  mono: PDFFont;
}

interface Cursor {
  page: PDFPage;
  y: number;
}

function drawHeaderBlock(cursor: Cursor, fonts: Fonts, model: DossierSummaryModel): void {
  const { page } = cursor;
  const left = MARGIN;
  page.drawText(toWinAnsi('Dossier du bail - sommaire de l’export'), {
    x: left,
    y: cursor.y,
    size: 15,
    font: fonts.bold,
    color: rgb(0.1, 0.1, 0.1)
  });
  cursor.y -= 20;
  const lines = [
    `Bail : ${model.lease.leaseNumber}`,
    `Bien : ${model.lease.propertyTitle}${model.lease.propertyAddress ? ` - ${model.lease.propertyAddress}` : ''}`,
    `Locataire : ${model.lease.renterName}`,
    `Date d’export : ${model.exportedAt.toISOString().slice(0, 10)}`,
    `Généré le ${formatInstant(model.exportedAt)}`
  ];
  const width = PAGE_WIDTH - 2 * MARGIN;
  for (const line of lines) {
    for (const part of wrapText(toWinAnsi(line), v => fonts.regular.widthOfTextAtSize(v, 9), width)) {
      page.drawText(part, { x: left, y: cursor.y, size: 9, font: fonts.regular, color: rgb(0.2, 0.2, 0.2) });
      cursor.y -= 11.5;
    }
  }
  cursor.y -= 4;
}

function drawTableHeader(cursor: Cursor, fonts: Fonts): void {
  let x = MARGIN;
  for (const column of COLUMNS) {
    cursor.page.drawText(toWinAnsi(column.label), { x, y: cursor.y, size: 8, font: fonts.bold });
    x += column.width + CELL_GAP;
  }
  cursor.y -= 4;
  cursor.page.drawLine({
    start: { x: MARGIN, y: cursor.y },
    end: { x: PAGE_WIDTH - MARGIN, y: cursor.y },
    thickness: 0.6,
    color: rgb(0.4, 0.4, 0.4)
  });
  cursor.y -= 10;
}

function cellLines(entry: SummaryEntry, fonts: Fonts): Record<Column['key'], string[]> {
  const wrap = (text: string, font: PDFFont, size: number, width: number): string[] =>
    wrapText(toWinAnsi(text), v => font.widthOfTextAtSize(v, size), width);
  const [path, title, type, date, size, sha] = COLUMNS;
  const remark = entry.remark ? ` (${entry.remark})` : '';
  return {
    path: wrap(entry.path, fonts.mono, BODY_SIZE - 0.6, path.width),
    title: wrap(`${entry.title}${remark}`, fonts.regular, BODY_SIZE, title.width),
    type: wrap(entry.type, fonts.regular, BODY_SIZE, type.width),
    date: wrap(entry.date ?? '', fonts.regular, BODY_SIZE, date.width),
    size: wrap(formatSize(entry.sizeBytes), fonts.regular, BODY_SIZE, size.width),
    sha: wrap(entry.sha256 ?? '', fonts.mono, HASH_SIZE, sha.width)
  };
}

function rowHeight(cells: Record<Column['key'], string[]>): number {
  const text = Math.max(cells.path.length, cells.title.length, cells.type.length, cells.date.length, cells.size.length);
  return Math.max(text * LINE_HEIGHT, cells.sha.length * HASH_LINE_HEIGHT) + 4;
}

function drawRow(cursor: Cursor, fonts: Fonts, cells: Record<Column['key'], string[]>): void {
  let x = MARGIN;
  const top = cursor.y;
  for (const column of COLUMNS) {
    const isMono = column.key === 'path' || column.key === 'sha';
    const size = column.key === 'sha' ? HASH_SIZE : column.key === 'path' ? BODY_SIZE - 0.6 : BODY_SIZE;
    const step = column.key === 'sha' ? HASH_LINE_HEIGHT : LINE_HEIGHT;
    let y = top;
    for (const line of cells[column.key]) {
      if (line) cursor.page.drawText(line, { x, y, size, font: isMono ? fonts.mono : fonts.regular });
      y -= step;
    }
    x += column.width + CELL_GAP;
  }
  cursor.y = top - rowHeight(cells);
}

/** `00-sommaire.pdf`. Ne lit rien ailleurs que dans `model`. */
export async function buildSummaryPdf(model: DossierSummaryModel): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toWinAnsi(`Sommaire du dossier du bail ${model.lease.leaseNumber}`));
  doc.setCreationDate(model.exportedAt);
  doc.setModificationDate(model.exportedAt);
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
    mono: await doc.embedFont(StandardFonts.Courier)
  };

  const newPage = (): Cursor => ({ page: doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]), y: PAGE_HEIGHT - MARGIN });
  const bottom = MARGIN + 14;

  const cursor = newPage();
  drawHeaderBlock(cursor, fonts, model);
  drawTableHeader(cursor, fonts);

  for (const entry of model.entries) {
    const cells = cellLines(entry, fonts);
    const height = rowHeight(cells);
    if (cursor.y - height < bottom) {
      const next = newPage();
      cursor.page = next.page;
      cursor.y = next.y;
      drawTableHeader(cursor, fonts);
    }
    drawRow(cursor, fonts, cells);
  }

  const noteWidth = PAGE_WIDTH - 2 * MARGIN;
  for (const note of model.notes) {
    const lines = wrapText(toWinAnsi(`Remarque : ${note}`), v => fonts.regular.widthOfTextAtSize(v, 8), noteWidth);
    if (cursor.y - lines.length * 10 - 6 < bottom) {
      const next = newPage();
      cursor.page = next.page;
      cursor.y = next.y;
    }
    cursor.y -= 6;
    for (const line of lines) {
      cursor.page.drawText(line, { x: MARGIN, y: cursor.y, size: 8, font: fonts.regular });
      cursor.y -= 10;
    }
  }

  const pages = doc.getPages();
  pages.forEach((page, index) => {
    const label = toWinAnsi(`Bail ${model.lease.leaseNumber} - Page ${index + 1} / ${pages.length}`);
    const width = fonts.regular.widthOfTextAtSize(label, 8);
    page.drawText(label, {
      x: (PAGE_WIDTH - width) / 2,
      y: FOOTER_Y,
      size: 8,
      font: fonts.regular,
      color: rgb(0.35, 0.35, 0.35)
    });
  });

  return doc.save();
}
