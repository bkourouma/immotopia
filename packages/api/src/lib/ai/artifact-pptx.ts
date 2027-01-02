import PptxGenJS from 'pptxgenjs';
import { currentAssistantLanguage, t } from '../../i18n';
import { AppError } from '../../middleware/error-middleware';
import type { CopilotArtifact } from './contracts';
import { chartColors, chartExportData } from './artifact-chart-data';
import { exportLocale } from './artifact-chart-pdf';
import {
  artifactColumnGroups,
  artifactExportContextLines,
  artifactExportSections,
  artifactProvenanceLines,
  exportLimitedMessage,
  type ArtifactExportContext
} from './artifact-pdf';

export async function buildArtifactPowerPoint(
  artifact: CopilotArtifact,
  context: ArtifactExportContext = { exportedAt: new Date() }
): Promise<Buffer> {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.title = artifact.title;
  pptx.author = 'ImmoTopia';
  const rtl = currentAssistantLanguage() === 'ar';
  pptx.rtlMode = rtl;
  const align = rtl ? 'right' : 'left';
  // Espagnol, chinois et wolof : langue de relecture déclarée ; le chinois change aussi de police.
  const language = currentAssistantLanguage();
  const lang = { es: 'es-ES', zh: 'zh-CN', wo: 'wo-SN' }[language as 'es' | 'zh' | 'wo'];
  const fontFace = language === 'zh' ? 'Microsoft YaHei' : 'Arial';
  const proofing = lang ? { lang } : {};
  const typography = lang ? { lang, fontFace } : {};
  // Un caractère chinois occupe environ deux caractères latins.
  const isWide = (value: string) => /\p{Script=Han}/u.test(value);

  let slideCount = 0;
  const maxSlides = 150;
  function slide(title: string) {
    if (++slideCount > maxSlides)
      throw new AppError(t('Ce résultat est trop volumineux pour un export PowerPoint.'), 413);
    const page = pptx.addSlide();
    page.addText(title, {
      x: 0.5,
      y: 0.32,
      w: 12.3,
      h: 0.7,
      fontFace,
      ...proofing,
      fontSize: 23,
      bold: true,
      color: '19334F',
      align,
      rtlMode: rtl,
      fit: 'shrink'
    });
    return page;
  }

  function narrative(title: string, text: string) {
    // Keep the original text in editable text boxes and give long sections additional slides.
    const parts = text.match(isWide(text) ? /[\s\S]{1,700}/gu : /[\s\S]{1,1250}/gu) ?? [''];
    for (const part of parts) {
      slide(title).addText(part, {
        x: 0.55,
        y: 1.2,
        w: 12.2,
        h: 5.8,
        fontFace,
        ...proofing,
        fontSize: 17,
        color: '182434',
        align,
        rtlMode: rtl,
        valign: 'top',
        fit: 'shrink',
        breakLine: false
      });
    }
  }

  const cover = slide(artifact.title);
  cover.addText(artifactExportContextLines(context).join('\n'), {
    x: 0.55,
    y: 1.25,
    w: 12.2,
    h: 1.2,
    align,
    rtlMode: rtl,
    fontSize: 12,
    ...typography,
    fit: 'shrink'
  });
  if (artifact.kind === 'chart') {
    const chart = chartExportData(artifact);
    if (artifact.scene) {
      const page = slide(artifact.title);
      const { width, height, marks } = artifact.scene;
      const sx = 12.2 / width;
      const sy = Math.min(5.67 / height, sx);
      for (const mark of marks) {
        const box = {
          x: 0.55 + (rtl ? width - mark.x - mark.w : mark.x) * sx,
          y: 1.14 + mark.y * sy,
          w: mark.w * sx,
          h: mark.h * sy
        };
        if (mark.kind === 'rect') {
          page.addShape(pptx.ShapeType.rect, { ...box, fill: { color: mark.color }, line: { transparency: 100 } });
        } else {
          page.addText(mark.text, {
            ...box,
            margin: 0,
            valign: 'middle',
            color: mark.color,
            fontFace,
            ...proofing,
            fontSize: Math.min(22, 52 * box.h),
            fit: 'shrink',
            rtlMode: rtl,
            align:
              mark.align === 'center' || !mark.align ? 'center' : (mark.align === 'start') === rtl ? 'right' : 'left'
          });
        }
      }
    } else if (chart.values.length) {
      const page = slide(artifact.title);
      const horizontal = chart.type === 'horizontal_bar';
      const parts = chart.type === 'pie' || chart.type === 'donut';
      const stacked = chart.type === 'stacked_bar' || chart.type === 'stacked_area';
      const secondary = chart.series.some(series => series.axis === 'secondary');
      const nativeType =
        chart.type === 'donut'
          ? 'doughnut'
          : chart.type === 'area' || chart.type === 'stacked_area'
            ? 'area'
            : chart.type === 'line' || chart.type === 'pie'
              ? chart.type
              : 'bar';
      // PptxGenJS ignores falsy workbook values. "0" emits a numeric zero in the embedded XML.
      const encodeValues = (values: (number | null)[]) => values.map(value => (value === 0 ? '0' : value));
      const datasets = chart.series.map(series => ({
        name: series.name,
        labels: chart.labels,
        values: encodeValues(series.values)
      }));
      const options: PptxGenJS.IChartOpts = {
        x: 0.55,
        y: 1.15,
        w: 12.2,
        h: 5.6,
        barDir: horizontal ? 'bar' : 'col',
        barGrouping: stacked ? 'stacked' : 'clustered',
        holeSize: 60,
        displayBlanksAs: 'gap',
        catAxisLabelFontSize: 10,
        catAxisLabelFrequency: String(Math.max(1, Math.ceil(chart.labels.length / 14))),
        catAxisLabelPos: 'low',
        valAxisLabelFontSize: 10,
        // The generator writes this OOXML orientation even though its types only list minMax.
        catAxisOrientation: rtl || horizontal ? ('maxMin' as 'minMax') : 'minMax',
        valAxisOrientation: rtl && horizontal ? ('maxMin' as 'minMax') : 'minMax',
        legendPos: 'b',
        showLegend: true,
        ...(lang
          ? ({
              lang,
              catAxisLabelFontFace: fontFace,
              valAxisLabelFontFace: fontFace,
              legendFontFace: fontFace,
              dataLabelFontFace: fontFace
            } as PptxGenJS.IChartOpts)
          : {}),
        chartColors: parts ? chartColors : chart.series.map((_, index) => chartColors[index % chartColors.length])
      };
      if (chart.type === 'scatter') {
        const points = chart.xValues.flatMap((x, index) => {
          const y = chart.series[0].values[index];
          return x === null || y === null ? [] : [{ x, y }];
        });
        page.addChart(
          pptx.ChartType.scatter,
          [
            { name: chart.xLabel, values: encodeValues(points.map(point => point.x)) },
            { name: chart.series[0].name, values: encodeValues(points.map(point => point.y)) }
          ],
          {
            ...options,
            lineSize: 0,
            lineDataSymbol: 'circle',
            showLegend: false,
            showCatAxisTitle: true,
            catAxisTitle: chart.xLabel,
            showValAxisTitle: true,
            valAxisTitle: chart.series[0].name
          }
        );
      } else if (chart.type === 'combo') {
        const layers: PptxGenJS.IChartMulti[] = chart.series.map((series, index) => ({
          type: series.form === 'line' ? pptx.ChartType.line : pptx.ChartType.bar,
          data: [{ ...datasets[index], values: datasets[index].values as number[] }],
          options: {
            chartColors: [chartColors[index % chartColors.length]],
            secondaryValAxis: series.axis === 'secondary',
            secondaryCatAxis: series.axis === 'secondary'
          }
        }));
        const comboOptions: PptxGenJS.IChartOpts = {
          ...options,
          ...(secondary ? { valAxes: [{}, {}], catAxes: [{}, { catAxisHidden: true }] } : {})
        };
        // Multi-type charts take their options as the second argument at runtime.
        page.addChart(layers, comboOptions as unknown as PptxGenJS.OptsChartData[]);
      } else {
        page.addChart(pptx.ChartType[nativeType], datasets, options);
      }
      if (chart.type === 'donut') {
        const total = chart.values.reduce((sum, value) => sum + value, 0);
        if (Number.isFinite(total)) {
          page.addText(new Intl.NumberFormat(exportLocale(), { maximumFractionDigits: 2 }).format(total), {
            x: 4.65,
            y: 3.65,
            w: 4.03,
            h: 0.45,
            align: 'center',
            fontSize: 20,
            bold: true,
            color: '19334F',
            ...typography
          });
        }
      }
      if (chart.fallback)
        page.addText(t('Les données sont présentées en barres pour faciliter leur lecture.'), {
          x: 0.55,
          y: 6.87,
          w: 12.2,
          h: 0.25,
          align,
          rtlMode: rtl,
          fontSize: 10,
          ...typography
        });
    } else narrative(artifact.title, t('Aucune valeur numérique à tracer.'));
  }
  const sections = artifactExportSections(artifact);
  let remainingGrids = sections.filter(section => section.kind === 'grid').length;
  for (const section of sections) {
    if (section.kind === 'text') {
      narrative(artifact.title, section.text);
      continue;
    }
    const title = section.title ?? artifact.title;
    const notes = [
      ...(section.notes ?? []),
      ...(section.provenance ? artifactProvenanceLines(section.provenance) : [])
    ];
    if (section.truncated) notes.unshift(t('Résultat tronqué : seules les premières lignes sont affichées.'));
    const groups = artifactColumnGroups(section.headers.length, section.dimensionColumns);
    // Au-delà du plafond de diapositives, seules les premières lignes sont
    // gardées (la ligne des totaux reste) et la mention le dit.
    const total = section.hasTotals && section.rows.length ? section.rows.length - 1 : section.rows.length;
    const joinedNotes = notes.join('\n');
    const notesSlides = Math.ceil(joinedNotes.length / (isWide(joinedNotes) ? 700 : 1250)) + 2;
    const share = Math.floor((maxSlides - slideCount - notesSlides) / remainingGrids--);
    const linesPerGroup = Math.max(1, Math.floor(share / Math.max(1, groups.length))) * 18;
    const cellParts = (value: unknown, maxChars: number) => {
      const chars = Array.from(
        String(value ?? '—')
          .replace(/\s+/g, ' ')
          .trim()
      );
      const parts: string[] = [];
      const step = isWide(chars.join('')) ? Math.max(1, Math.floor(maxChars / 2)) : maxChars;
      for (let start = 0; start < chars.length; start += step) {
        parts.push(chars.slice(start, start + step).join(''));
      }
      return parts;
    };
    const shown = groups.reduce((kept, columns) => {
      const maxChars = Math.floor(96 / columns.length);
      const height = (index: number) =>
        Math.max(1, ...columns.map(column => cellParts(section.rows[index][column], maxChars).length));
      let used = total < section.rows.length ? height(total) : 0;
      let count = 0;
      while (count < kept && used + height(count) <= linesPerGroup) used += height(count++);
      return count;
    }, total);
    const keptRows = [...section.rows.slice(0, shown), ...section.rows.slice(total)];
    if (shown < total) notes.unshift(t(exportLimitedMessage, { shown, total }));
    for (const columns of groups) {
      const order = rtl ? [...columns].reverse() : columns;
      const headers = order.map(index => ({
        text: section.headers[index],
        options: { bold: true, fill: { color: 'E9EFF5' }, color: '19334F', ...proofing }
      }));
      const maxChars = Math.floor(96 / columns.length);
      const rows = keptRows.flatMap((row, index) => {
        const isTotal = !!section.hasTotals && index === keptRows.length - 1;
        const chunks = order.map(index => cellParts(row[index], maxChars));
        return Array.from({ length: Math.max(1, ...chunks.map(parts => parts.length)) }, (_, line) =>
          chunks.map(parts => ({
            text: parts[line] ?? '',
            ...(isTotal || lang ? { options: { ...(isTotal ? { bold: true } : {}), ...proofing } } : {})
          }))
        );
      });
      for (let start = 0; start < Math.max(1, rows.length); start += 18) {
        slide(title).addTable([headers, ...rows.slice(start, start + 18)], {
          x: 0.5,
          y: 1.16,
          w: 12.3,
          fontFace,
          fontSize: 11,
          align,
          margin: 4,
          rowH: 0.29,
          border: { type: 'solid', pt: 0.5, color: 'D9E1E9' },
          autoPage: false
        });
      }
    }
    if (notes.length) narrative(t('Source des données'), notes.join('\n'));
  }

  const bytes = await pptx.write({ outputType: 'nodebuffer' });
  if (!Buffer.isBuffer(bytes)) throw new Error('Invalid PowerPoint output');
  return bytes;
}
