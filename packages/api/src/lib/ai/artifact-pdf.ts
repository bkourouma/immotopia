import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { t, currentAssistantLanguage } from '../../i18n';
import { AppError } from '../../middleware/error-middleware';
import { withPdfEllipsis, wrapArabicText } from '../documents/pdf-arabic';
import {
  embedChineseUnicodeFonts,
  embedUnicodeFamily,
  embedUnicodeFonts,
  graphemes,
  TextFace
} from '../signature/seal-text';
import { chartExportData } from './artifact-chart-data';
import { chartHeight, drawArtifactChart, drawChartScene, exportLocale } from './artifact-chart-pdf';
import type { ArtifactCell, ArtifactProvenance, CopilotArtifact } from './contracts';
import { calendarLabel } from './calendar-label';

const margin = 42;
const pageSize: [number, number] = [842, 595];
const width = pageSize[0] - 2 * margin;
const ink = rgb(0.1, 0.15, 0.22);
const blue = rgb(0.13, 0.25, 0.41);
const pale = rgb(0.94, 0.96, 0.98);
const lineHeight = 13;
const maxPages = 100;
// Pages gardées après un tableau pour les mentions, les notes et la provenance.
const trailingPages = 3;

function formatExportDate(date: Date): string {
  if (!Number.isFinite(date.getTime())) return '—';
  return (
    new Intl.DateTimeFormat(exportLocale(), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'UTC'
    }).format(date) + ' UTC'
  );
}

// Le chinois s'écrit sans espaces : chaque caractère est un point de coupure.
const cjk = String.raw`\p{Script=Han}\u3000-\u303f\uff00-\uffef`;
const cjkCharacter = new RegExp(`[${cjk}]`, 'u');
const cjkTokens = new RegExp(`\\s+|[${cjk}]|[^\\s${cjk}]+`, 'gu');
/** Ponctuation qui ne doit pas commencer une ligne. */
const closingPunctuation = /^[、。，．：；！？）］｝〉》」』】〕％,.:;!?%)\]}]/u;

/** Coupure de ligne d'un export : celle des documents, sauf pour un texte chinois. */
function wrapExportText(face: TextFace, value: string, size: number, maxWidth: number): string[] {
  if (!cjkCharacter.test(value)) return wrapArabicText(face, value, size, maxWidth);
  const fits = (text: string) => face.width(text, size) <= maxWidth;
  const lines: string[] = [];
  let current = '';
  for (const [token] of value.replace(/\s+/g, ' ').trim().matchAll(cjkTokens)) {
    if (fits(current + token)) {
      current += token;
      continue;
    }
    let carried = '';
    if (closingPunctuation.test(token)) {
      // Le dernier caractère descend avec sa ponctuation.
      const units = [...graphemes(current)];
      if (units.length > 1) {
        carried = units.pop() ?? '';
        current = units.join('');
      }
    }
    if (current.trim()) lines.push(current.trimEnd());
    current = carried;
    const next = token.trim();
    if (fits(current + next)) {
      current += next;
      continue;
    }
    for (const unit of graphemes(next)) {
      if (current && !fits(current + unit)) {
        lines.push(current);
        current = '';
      }
      current += unit;
    }
  }
  if (current.trim()) lines.push(current.trimEnd());
  return lines.length ? lines : [''];
}

export interface ArtifactExportContext {
  exportedAt: Date;
  exportedBy?: string | null;
  exportedFor?: string | null;
}

export function artifactExportContextLines(context: ArtifactExportContext): string[] {
  const actor = context.exportedBy?.trim();
  const recipient = context.exportedFor?.trim();
  return [
    `${t('Date d’export')} — ${formatExportDate(context.exportedAt)}`,
    ...(actor ? [`${t('Exporté par')} — ${actor}`] : []),
    ...(recipient ? [`${t('Exporté pour')} — ${recipient}`] : [])
  ];
}

/** Annoncé quand un PDF ou un PowerPoint ne peut pas contenir toutes les lignes. */
export const exportLimitedMessage =
  'Export limité aux {{shown}} premières lignes sur {{total}}. L’export Excel contient toutes les lignes.';

type ExportSection =
  | { kind: 'text'; text: string }
  | {
      kind: 'grid';
      title?: string;
      headers: string[];
      rows: ArtifactCell[][];
      provenance?: ArtifactProvenance;
      notes?: string[];
      truncated?: boolean;
      dimensionColumns?: number;
      hasTotals?: boolean;
    };

/** Répète les dimensions sur chaque groupe de colonnes du document. */
export function artifactColumnGroups(count: number, dimensionColumns = 1): number[][] {
  if (count === 0) return [];
  const leading = Array.from(
    { length: Math.min(count, Math.max(1, Math.min(dimensionColumns, 3))) },
    (_, index) => index
  );
  if (count <= leading.length) return [leading];
  const groups: number[][] = [];
  const step = 6 - leading.length;
  for (let start = leading.length; start < count; start += step) {
    groups.push([...leading, ...Array.from({ length: Math.min(step, count - start) }, (_, offset) => start + offset)]);
  }
  return groups;
}

export function artifactExportSections(artifact: CopilotArtifact): ExportSection[] {
  switch (artifact.kind) {
    case 'markdown':
      return [{ kind: 'text', text: artifact.content }];
    case 'document':
      return artifact.blocks.flatMap(block => {
        if (block.kind === 'text') return [{ kind: 'text' as const, text: block.content }];
        return artifactExportSections(block.table).map(section =>
          section.kind === 'grid' ? { ...section, title: block.table.title } : section
        );
      });
    case 'table':
      return [
        {
          kind: 'grid',
          headers: artifact.columns.map(column => column.label),
          truncated: artifact.truncated,
          ...(artifact.dimensionColumns ? { dimensionColumns: artifact.dimensionColumns } : {}),
          ...(artifact.totals ? { hasTotals: true } : {}),
          rows: (artifact.totals ? [...artifact.rows, artifact.totals] : artifact.rows).map(row =>
            artifact.columns.map(column => calendarLabel(row[column.key] ?? null, column.period))
          ),
          provenance: artifact.provenance
        }
      ];
    case 'chart':
      return [
        {
          kind: 'grid',
          headers: [
            artifact.xLabel ?? artifact.xKey,
            ...(artifact.groupKey ? [artifact.groupLabel ?? artifact.groupKey] : []),
            ...artifact.series.map(series => series.label)
          ],
          rows: artifact.data.map(row => [
            calendarLabel(row[artifact.xKey] ?? null, artifact.xPeriod),
            ...(artifact.groupKey ? [calendarLabel(row[artifact.groupKey] ?? null, artifact.groupPeriod)] : []),
            ...artifact.series.map(series => row[series.key] ?? null)
          ]),
          ...(artifact.notices?.length ? { notes: artifact.notices } : {}),
          provenance: artifact.provenance
        }
      ];
    case 'indicators':
      return [
        {
          kind: 'grid',
          headers: [
            t('Indicateur'),
            t('Valeur'),
            t('Devise'),
            t('Comparaison'),
            t('Valeur de référence'),
            t('Variation (%)')
          ],
          rows: artifact.cards.map(card => [
            card.label,
            card.value,
            card.currency ?? null,
            card.comparison?.label ?? null,
            card.comparison?.value ?? null,
            card.comparison?.change === undefined ? null : Number(card.comparison.change.toFixed(2))
          ]),
          provenance: artifact.provenance
        }
      ];
  }
}

function formatPeriod(period: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return period;
  const date = new Date(`${period}-01T00:00:00Z`);
  return new Intl.DateTimeFormat(exportLocale(), {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(date);
}

export function artifactProvenanceLines(provenance: ArtifactProvenance): string[] {
  const scopes = {
    agency: t('Données accessibles dans l’agence'),
    shared: t('Droits communs de l’expéditeur et du destinataire'),
    attachment: t('Pièce jointe du fil')
  };
  return [
    `${t('Source des données')} — ${provenance.source}`,
    `${t('Période')} — ${formatPeriod(provenance.period)}`,
    `${t('Date de calcul')} — ${formatExportDate(new Date(provenance.calculatedAt))}`,
    ...(provenance.scope ? [`${t('Périmètre')} — ${scopes[provenance.scope]}`] : []),
    ...(provenance.filters ?? []).map(({ label, value }) => `${t('Filtre')} — ${label}${value ? ` · ${value}` : ''}`),
    ...provenance.rules
  ];
}

export async function buildArtifactPdf(
  artifact: CopilotArtifact,
  context: ArtifactExportContext = { exportedAt: new Date() }
): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const language = currentAssistantLanguage();
  const rtl = language === 'ar';
  const contextLines = artifactExportContextLines(context);
  const text = JSON.stringify(artifact) + contextLines.join('');
  const sections = artifactExportSections(artifact);
  const chineseCharacter = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u;
  const needsChinese = language === 'zh' || chineseCharacter.test(text);
  const needsDevanagari = language === 'hi' || /\p{Script=Devanagari}/u.test(text);
  const unicode = await embedUnicodeFonts(pdf);
  if (rtl && !unicode) throw new Error('Police arabe indisponible pour le PDF');
  const faces = unicode ? [unicode] : [];
  if (needsChinese) {
    const systemText = sections.flatMap(section =>
      section.kind === 'grid'
        ? [
            ...section.headers,
            // Les périodes des lignes sont mises en forme par le serveur (« 2026年10月 »).
            ...section.rows.flat().map(value => String(value ?? '')),
            ...(section.provenance ? artifactProvenanceLines(section.provenance) : [])
          ]
        : []
    );
    // Inclut les unités numériques compactes et les notes ajoutées lors du rendu.
    systemText.push(
      '万亿千兆',
      t('Les données sont présentées en barres pour faciliter leur lecture.'),
      t('Aucune valeur numérique à tracer.'),
      t('Résultat tronqué : seules les premières lignes sont affichées.'),
      t(exportLimitedMessage)
    );
    // Flèches et signes mathématiques : absents de la police latine de repli.
    const symbol = /[\u2030\u2190-\u22ff\u2713]/;
    const characters = [
      ...new Set([...text, ...systemText.join('')].filter(char => chineseCharacter.test(char) || symbol.test(char)))
    ].join('');
    faces.push(await embedChineseUnicodeFonts(pdf, characters));
  }
  if (needsDevanagari) faces.push(await embedUnicodeFamily(pdf, 'devanagari'));
  const direction = rtl ? 'rtl' : 'ltr';
  const regular = new TextFace(
    await pdf.embedFont(StandardFonts.Helvetica),
    faces.map(face => face.regular),
    direction,
    true
  );
  const bold = new TextFace(
    await pdf.embedFont(StandardFonts.HelveticaBold),
    faces.map(face => face.bold),
    direction,
    true
  );
  pdf.setTitle(artifact.title);
  pdf.setCreator('ImmoTopia');
  pdf.setCreationDate(context.exportedAt);
  let page = pdf.addPage(pageSize);
  let y = pageSize[1] - margin;

  function reserve(height: number) {
    if (y - height >= margin) return false;
    if (pdf.getPageCount() >= maxPages)
      throw new AppError(t('Ce résultat est trop volumineux pour un export PDF.'), 413);
    page = pdf.addPage(pageSize);
    y = pageSize[1] - margin;
    return true;
  }

  function textLine(text: string, face: TextFace, size: number, left = margin, right = margin + width, baseline = y) {
    face.draw(page, text, {
      x: rtl ? right - face.width(text, size) : left,
      y: baseline,
      size,
      color: ink
    });
  }

  function paragraph(text: string, face = regular, size = 10) {
    for (const line of wrapExportText(face, text, size, width)) {
      reserve(size + 4);
      textLine(line, face, size);
      y -= size + 4;
    }
  }

  /**
   * Dessine un tableau. S'il dépasse la part de pages disponible, seules les
   * premières lignes sont dessinées (la ligne des totaux reste) et leur nombre
   * est renvoyé, pour l'annoncer dans le document.
   */
  function grid(
    { headers, rows, dimensionColumns, hasTotals }: Extract<ExportSection, { kind: 'grid' }>,
    remainingGrids: number
  ): { shown: number; total: number } {
    const total = hasTotals && rows.length ? rows.length - 1 : rows.length;
    const groups = artifactColumnGroups(headers.length, dimensionColumns).map(columns => {
      const cellWidth = width / columns.length;
      const wrap = (values: ArtifactCell[], face: TextFace) =>
        columns.map(index => wrapExportText(face, String(values[index] ?? '—'), 9, cellWidth - 12));
      const header = wrap(headers, bold).map(lines =>
        lines.length > 4 ? [...lines.slice(0, 3), withPdfEllipsis(bold, lines[3], 9, cellWidth - 12)] : lines
      );
      const cache: string[][][] = [];
      const cells = (index: number) =>
        (cache[index] ??= wrap(rows[index], hasTotals && index === total ? bold : regular));
      return { cellWidth, header, cells };
    });
    const lineCount = (cells: string[][]) => Math.max(...cells.map(cell => cell.length));
    const height = (cells: string[][]) => lineCount(cells) * lineHeight + 8;

    /** Nombre de pages du document si le tableau s'arrêtait après `count` lignes. */
    function pagesFor(count: number, limit: number): number {
      let pages = pdf.getPageCount();
      let top = y;
      const fits = (needed: number) => {
        if (top - needed >= margin) return false;
        pages += 1;
        top = pageSize[1] - margin;
        return true;
      };
      for (const { header, cells } of groups) {
        const headerHeight = height(header);
        fits(headerHeight + lineHeight + 8);
        top -= headerHeight;
        for (let index = 0; index < count + (rows.length - total); index++) {
          let remaining = lineCount(cells(index < count ? index : total));
          while (remaining > 0) {
            if (fits(lineHeight + 8)) top -= headerHeight;
            const taken = Math.min(remaining, Math.max(1, Math.floor((top - margin - 8) / lineHeight)));
            top -= taken * lineHeight + 8;
            remaining -= taken;
          }
          if (pages > limit) return pages;
        }
        top -= 14;
      }
      return pages;
    }

    const used = pdf.getPageCount();
    const limit = used + Math.floor((maxPages - trailingPages - used) / remainingGrids);
    let shown = total;
    if (pagesFor(total, limit) > limit) {
      let low = 0;
      let high = total - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (pagesFor(middle, limit) > limit) high = middle - 1;
        else low = middle;
      }
      shown = low;
    }

    const indexes = Array.from({ length: shown }, (_, index) => index);
    if (rows.length > total) indexes.push(total);
    for (const { cellWidth, header, cells } of groups) {
      function draw(cells: string[][], face: TextFace, background: boolean) {
        const rowHeight = height(cells);
        if (background) page.drawRectangle({ x: margin, y: y - rowHeight, width, height: rowHeight, color: pale });
        cells.forEach((lines, index) => {
          const x = margin + (rtl ? cells.length - index - 1 : index) * cellWidth;
          lines.forEach((line, row) => textLine(line, face, 9, x + 6, x + cellWidth - 6, y - 12 - row * lineHeight));
        });
        y -= rowHeight;
        page.drawLine({ start: { x: margin, y }, end: { x: margin + width, y }, color: pale, thickness: 0.5 });
      }
      reserve(height(header) + lineHeight + 8);
      draw(header, bold, true);
      for (const index of indexes) {
        const isTotal = !!hasTotals && index === total;
        const face = isTotal ? bold : regular;
        let row = cells(index);
        // Conserver les cellules longues en continuant sur la page suivante.
        while (row.some(lines => lines.length)) {
          if (reserve(lineHeight + 8)) draw(header, bold, true);
          const available = Math.max(1, Math.floor((y - margin - 8) / lineHeight));
          draw(
            row.map(lines => lines.slice(0, available)),
            face,
            isTotal
          );
          row = row.map(lines => lines.slice(available));
        }
      }
      y -= 14;
    }
    return { shown, total };
  }

  paragraph(artifact.title, bold, 21);
  for (const line of contextLines) paragraph(line, regular, 9);
  y -= 12;
  if (artifact.kind === 'chart') {
    const chart = chartExportData(artifact);
    if (artifact.scene) {
      const size = (artifact.scene.height * width) / artifact.scene.width;
      reserve(size);
      drawChartScene(page, artifact.scene, regular, { left: margin, width, top: y, rtl });
      y -= size;
    } else if (chart.values.length) {
      if (chart.fallback)
        paragraph(t('Les données sont présentées en barres pour faciliter leur lecture.'), regular, 9);
      reserve(chartHeight);
      drawArtifactChart(page, chart, regular, { left: margin, width, top: y, rtl });
      y -= chartHeight;
    } else paragraph(t('Aucune valeur numérique à tracer.'), regular, 10);
  }
  let remainingGrids = sections.filter(section => section.kind === 'grid').length;
  for (const section of sections) {
    if (section.kind === 'text') {
      for (const line of section.text.split(/\r?\n/)) {
        const heading = /^#{1,6}\s+/.test(line);
        paragraph(
          line.replace(/^#{1,6}\s+/, '').replace(/\*\*([^*]+)\*\*/g, '$1'),
          heading ? bold : regular,
          heading ? 13 : 10
        );
      }
    } else {
      if (section.title) paragraph(section.title, bold, 13);
      const { shown, total } = grid(section, remainingGrids--);
      if (shown < total) paragraph(t(exportLimitedMessage, { shown, total }), bold, 9);
      if (section.truncated) paragraph(t('Résultat tronqué : seules les premières lignes sont affichées.'), bold, 9);
      for (const note of section.notes ?? []) paragraph(note, bold, 9);
      if (section.provenance)
        for (const line of artifactProvenanceLines(section.provenance)) paragraph(line, regular, 9);
    }
    y -= 10;
  }

  pdf.getPages().forEach((sheet, index, pages) => {
    sheet.drawLine({ start: { x: margin, y: 30 }, end: { x: margin + width, y: 30 }, thickness: 0.6, color: pale });
    regular
      .withDirection('ltr')
      .draw(sheet, `ImmoTopia  ·  ${index + 1} / ${pages.length}`, { x: margin, y: 17, size: 8, color: blue });
  });
  return Buffer.from(await pdf.save());
}
