/**
 * Rendu DOCX d'un document résolu, fabriqué à la main avec PizZip (déjà une
 * dépendance du dépôt) : [Content_Types].xml, _rels/.rels, word/document.xml,
 * word/styles.xml, word/footer1.xml (pagination) et leurs relations.
 *
 * En-tête d'agence en texte (nom + coordonnées) ; le logo n'est pas inséré.
 * Tout texte est échappé et débarrassé des caractères de contrôle interdits en XML.
 */

import PizZip from 'pizzip';
import { runInFrench } from '../../../i18n';
import {
  issuerIdentityLines,
  resolveDocumentBranding,
  type DocumentIssuer
} from '../../../lib/documents/document-branding';
import { formatClauseDate } from '../../../lib/documents/clause-document-pdf';
import type { EngineRenderOptions } from './pdf-renderer';
import type { ResolvedBlock, ResolvedDocument } from './resolve-template';

export const DOCX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const TEXT_WIDTH = 9638; // A4 (11906) - marges 2 x 1134

/** Échappe le XML et retire les caractères de contrôle interdits (hors tabulation et saut de ligne). */
export function escapeXml(value: string): string {
  return (
    String(value ?? '')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;')
  );
}

interface RunOptions {
  bold?: boolean;
  size?: number; // demi-points
  color?: string;
}

/** Écritures de droite à gauche (arabe, hébreu) : segments marqués `w:rtl` pour que Word les lie et les ordonne. */
const RTL_CHAR = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const LTR_CHAR = /[A-Za-zÀ-ɏ]/;
/** Segment arabe : lettres RTL et ce qui les sépare (espaces, ponctuation, chiffres) tant qu'une autre lettre RTL suit. */
const RTL_SEGMENT = new RegExp(
  '[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF](?:(?:[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF\\s\\d.,;:!()\\-«»"\'’“”])|\\u200C|\\u200D)*(?<=[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF])|[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF]',
  'g'
);

/** Vrai si le premier caractère « fort » du texte est de droite à gauche. */
export function startsRightToLeft(text: string): boolean {
  for (const char of String(text ?? '')) {
    if (RTL_CHAR.test(char)) return true;
    if (LTR_CHAR.test(char)) return false;
  }
  return false;
}

function runOf(line: string, opts: RunOptions, rtl: boolean): string {
  const props =
    (rtl ? '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>' : '') +
    (opts.bold ? (rtl ? '<w:b/><w:bCs/>' : '<w:b/>') : '') +
    (opts.color ? `<w:color w:val="${opts.color}"/>` : '') +
    (opts.size ? `<w:sz w:val="${opts.size}"/>${rtl ? `<w:szCs w:val="${opts.size}"/>` : ''}` : '') +
    (rtl ? '<w:rtl/>' : '');
  const rPr = props ? `<w:rPr>${props}</w:rPr>` : '';
  return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r>`;
}

/** Une ligne découpée en segments : arabe (`w:rtl`) et autres. */
function lineRuns(line: string, opts: RunOptions): string {
  if (!RTL_CHAR.test(line)) return runOf(line, opts, false);
  let out = '';
  let last = 0;
  for (const match of line.matchAll(RTL_SEGMENT)) {
    const start = match.index ?? 0;
    if (start > last) out += runOf(line.slice(last, start), opts, false);
    out += runOf(match[0], opts, true);
    last = start + match[0].length;
  }
  if (last < line.length) out += runOf(line.slice(last), opts, false);
  return out;
}

function runs(text: string, opts: RunOptions = {}): string {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line, index) => `${index > 0 ? '<w:r><w:br/></w:r>' : ''}${lineRuns(line, opts)}`)
    .join('');
}

interface ParagraphOptions extends RunOptions {
  align?: 'left' | 'center' | 'right' | 'justify';
  before?: number;
  after?: number;
  indent?: number; // twips
  hanging?: number;
  border?: boolean;
  keepNext?: boolean;
}

function paragraph(text: string, opts: ParagraphOptions = {}): string {
  // Paragraphe arabe : sens droite-gauche (`w:bidi`). Dans un tel paragraphe Word lit `left` comme « début » :
  // l'alignement par défaut s'obtient sans `jc`, et un alignement à droite demandé s'écrit `left`.
  const rtl = startsRightToLeft(text);
  let jc = opts.align ? (opts.align === 'justify' ? 'both' : opts.align) : '';
  if (rtl && jc === 'left') jc = '';
  else if (rtl && jc === 'right') jc = 'left';
  const pPr =
    (opts.keepNext ? '<w:keepNext/>' : '') +
    (opts.border ? '<w:pBdr><w:bottom w:val="single" w:sz="4" w:space="1" w:color="BBBBBB"/></w:pBdr>' : '') +
    (rtl ? '<w:bidi/>' : '') +
    `<w:spacing w:before="${opts.before ?? 0}" w:after="${opts.after ?? 100}"/>` +
    (opts.indent ? `<w:ind w:left="${opts.indent}"${opts.hanging ? ` w:hanging="${opts.hanging}"` : ''}/>` : '') +
    (jc ? `<w:jc w:val="${jc}"/>` : '');
  return `<w:p><w:pPr>${pPr}</w:pPr>${runs(text, opts)}</w:p>`;
}

function cell(content: string, width: number, shaded = false): string {
  const shading = shaded ? '<w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/>' : '';
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${shading}</w:tcPr>${content || paragraph('')}</w:tc>`;
}

function table(rows: string[], widths: number[], bordered: boolean): string {
  const border = bordered
    ? ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
        .map(side => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="AAAAAA"/>`)
        .join('')
    : ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side => `<w:${side} w:val="nil"/>`).join('');
  const grid = widths.map(width => `<w:gridCol w:w="${width}"/>`).join('');
  return (
    `<w:tbl><w:tblPr><w:tblW w:w="${TEXT_WIDTH}" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders>` +
    `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${grid}</w:tblGrid>${rows.join('')}</w:tbl>` +
    paragraph('', { after: 60 })
  );
}

function blockXml(block: ResolvedBlock): string {
  switch (block.type) {
    case 'paragraph':
      return paragraph(block.text, { bold: block.bold, align: block.align ?? 'left' });
    case 'list':
      return block.items
        .map((item, index) =>
          paragraph(`${block.ordered ? `${index + 1}.` : '•'}\t${item}`, {
            indent: 500,
            hanging: 360,
            after: 60
          })
        )
        .join('');
    case 'keyValue': {
      const labelWidth = Math.round(TEXT_WIDTH * 0.32);
      const rows = block.rows.map(
        row =>
          `<w:tr>${cell(paragraph(row.label, { bold: true, color: '555555', after: 40 }), labelWidth)}` +
          `${cell(paragraph(row.value, { after: 40 }), TEXT_WIDTH - labelWidth)}</w:tr>`
      );
      return table(rows, [labelWidth, TEXT_WIDTH - labelWidth], false);
    }
    case 'table': {
      const count = Math.max(block.columns.length, ...block.rows.map(row => row.length), 1);
      const width = Math.floor(TEXT_WIDTH / count);
      const widths = Array.from({ length: count }, () => width);
      const line = (cells: string[], header: boolean) =>
        `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}` +
        widths
          .map((w, index) => cell(paragraph(cells[index] ?? '', { bold: header, size: 18, after: 40 }), w, header))
          .join('') +
        '</w:tr>';
      const rows = [
        ...(block.columns.length > 0 ? [line(block.columns, true)] : []),
        ...block.rows.map(row => line(row, false))
      ];
      return table(rows, widths, true);
    }
    default:
      return '';
  }
}

function headerXml(issuer: DocumentIssuer, doc: ResolvedDocument, opts: EngineRenderOptions): string {
  const identity = issuerIdentityLines(issuer);
  let xml = paragraph(issuer.name, { bold: true, size: 26, after: 20 });
  for (const line of identity) xml += paragraph(line, { size: 18, color: '555555', after: 0 });
  xml += paragraph('', { border: true, after: 120 });
  xml += paragraph(doc.title, { bold: true, size: 32, align: 'center', before: 120, after: 60 });
  xml += paragraph(`N° ${opts.number} - ${formatClauseDate(opts.date)}`, {
    align: 'center',
    size: 18,
    color: '555555',
    after: 60
  });
  if (doc.subtitle) xml += paragraph(doc.subtitle, { align: 'center', after: 160 });
  return xml;
}

function signaturesXml(doc: ResolvedDocument): string {
  if (doc.signatures.length === 0) return '';
  const perRow = Math.min(3, doc.signatures.length);
  const width = Math.floor(TEXT_WIDTH / perRow);
  const widths = Array.from({ length: perRow }, () => width);
  const rows: string[] = [];
  for (let index = 0; index < doc.signatures.length; index += perRow) {
    const slice = doc.signatures.slice(index, index + perRow);
    const cells = widths.map((w, column) => {
      const signature = slice[column];
      if (!signature) return cell('', w);
      return cell(
        paragraph(signature.role, { bold: true, after: 0 }) +
          paragraph('', { after: 900 }) +
          paragraph(signature.name, { size: 18, color: '555555', after: 0 }),
        w
      );
    });
    rows.push(`<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells.join('')}</w:tr>`);
  }
  return (
    paragraph('Signatures', { bold: true, size: 22, before: 240, after: 80, keepNext: true }) +
    table(rows, widths, false)
  );
}

export function buildDocumentXml(doc: ResolvedDocument, issuer: DocumentIssuer, opts: EngineRenderOptions): string {
  let body = headerXml(issuer, doc, opts);
  for (const section of doc.sections) {
    if (section.heading) {
      body += paragraph(section.heading, {
        bold: true,
        size: 22,
        before: 200,
        after: 80,
        border: true,
        keepNext: true
      });
    }
    body += section.blocks.map(blockXml).join('');
  }
  body += signaturesXml(doc);
  if (doc.closing) body += paragraph(doc.closing, { size: 16, before: 120 });
  const sectPr =
    '<w:sectPr><w:footerReference w:type="default" r:id="rId3"/>' +
    '<w:pgSz w:w="11906" w:h="16838"/>' +
    '<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${W_NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>${body}${sectPr}</w:body></w:document>`
  );
}

function footerXml(issuerName: string, number: string): string {
  const field = (instr: string) =>
    `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> ${instr} </w:instrText></w:r>` +
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:ftr xmlns:w="${W_NS}"><w:p><w:pPr><w:jc w:val="center"/></w:pPr>` +
    `${runs(`${issuerName} - ${number} - Page `, { size: 16 })}` +
    `${field('PAGE')}<w:r><w:t xml:space="preserve"> / </w:t></w:r>${field('NUMPAGES')}</w:p></w:ftr>`
  );
}

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  `<w:styles xmlns:w="${W_NS}"><w:docDefaults><w:rPrDefault><w:rPr>` +
  '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="fr-FR" w:bidi="ar-SA"/>' +
  '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>';

const CONTENT_TYPES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>' +
  '</Types>';

const ROOT_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  `<Relationships xmlns="${REL_NS}">` +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  '</Relationships>';

const DOCUMENT_RELS_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  `<Relationships xmlns="${REL_NS}">` +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>' +
  '</Relationships>';

export async function renderEngineDocx(doc: ResolvedDocument, opts: EngineRenderOptions): Promise<Buffer> {
  const branding = await runInFrench(() => resolveDocumentBranding(opts.tenantId, null));
  const zip = new PizZip();
  zip.file('[Content_Types].xml', CONTENT_TYPES_XML);
  zip.file('_rels/.rels', ROOT_RELS_XML);
  zip.file('word/document.xml', buildDocumentXml(doc, branding.issuer, opts));
  zip.file('word/_rels/document.xml.rels', DOCUMENT_RELS_XML);
  zip.file('word/styles.xml', STYLES_XML);
  zip.file('word/footer1.xml', footerXml(branding.issuer.name, opts.number));
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' }) as Buffer;
}
