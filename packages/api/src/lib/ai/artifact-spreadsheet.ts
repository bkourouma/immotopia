import { Workbook, type Row, type Worksheet } from 'exceljs';
import { currentAssistantLanguage, t } from '../../i18n';
import { AppError } from '../../middleware/error-middleware';
import {
  artifactExportContextLines,
  artifactExportSections,
  artifactProvenanceLines,
  type ArtifactExportContext
} from './artifact-pdf';
import { neutralizeCommaCsvText, neutralizeFormula } from '../formula-guard';
import type { ArtifactCell, CopilotArtifact } from './contracts';

/** Une cellule CSV tient sur une ligne. À appliquer APRÈS la règle anti-formule, qui lit le texte d'origine. */
function singleLineCell(text: string): string {
  return text.replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, ' ');
}

function csvValue(value: ArtifactCell, separator: string): string {
  if (typeof value === 'number') return separator === ';' ? String(value).replace('.', ',') : String(value);
  const text = String(value ?? '');
  const guarded = separator === ',' ? neutralizeCommaCsvText(text) : neutralizeFormula(text);
  return '"' + singleLineCell(guarded).replace(/"/g, '""') + '"';
}

export function buildArtifactCsv(
  artifact: CopilotArtifact,
  context: ArtifactExportContext = { exportedAt: new Date() }
): Buffer {
  const sections = artifactExportSections(artifact);
  const grid = sections[0];
  if (sections.length !== 1 || grid?.kind !== 'grid') {
    throw new AppError(t('Ce résultat ne peut pas être exporté en CSV.'), 422);
  }
  const language = currentAssistantLanguage();
  const sep = language === 'fr' || language === 'ar' || language === 'es' ? ';' : ',';
  const rows: ArtifactCell[][] = [grid.headers, ...grid.rows];
  rows.push([]);
  if (grid.truncated) rows.push([t('Résultat tronqué : seules les premières lignes sont affichées.')]);
  for (const note of grid.notes ?? []) rows.push([note]);
  if (grid.provenance) rows.push(...artifactProvenanceLines(grid.provenance).map(line => [line]));
  rows.push(...artifactExportContextLines(context).map(line => [line]));
  return Buffer.from('\uFEFF' + rows.map(row => row.map(value => csvValue(value, sep)).join(sep)).join('\r\n'), 'utf8');
}

// Interdits en XML (le classeur serait illisible). Avec le drapeau `u`, une paire
// de demi-caractères (émoji) compte pour un seul caractère et reste intacte.
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu;
/** Retrait AVANT la règle anti-formule : un caractère retiré ne doit pas découvrir une formule. */
const xmlSafe = (value: ArtifactCell): ArtifactCell =>
  typeof value === 'string' ? value.replace(INVALID_XML, '') : value;

/** Toute ligne de texte d'un classeur passe par la règle anti-formule ; les nombres restent des nombres. */
function addSafeRow(sheet: Worksheet, values: ArtifactCell[]): Row {
  return sheet.addRow(values.map(value => neutralizeFormula(xmlSafe(value))));
}

export async function buildArtifactXlsx(
  artifact: CopilotArtifact,
  context: ArtifactExportContext = { exportedAt: new Date() }
): Promise<Buffer> {
  const workbook = new Workbook();
  workbook.creator = 'ImmoTopia';
  workbook.created = context.exportedAt;
  const rtl = currentAssistantLanguage() === 'ar';
  const sections = artifactExportSections(artifact);
  for (const [index, section] of sections.entries()) {
    const sheet = workbook.addWorksheet(String(index + 1), { views: [{ rightToLeft: rtl }] });
    addSafeRow(sheet, [section.kind === 'grid' ? (section.title ?? artifact.title) : artifact.title]).font = {
      bold: true
    };
    if (section.kind === 'text') {
      for (const line of section.text.split(/\r?\n/)) addSafeRow(sheet, [line]);
      sheet.getColumn(1).width = 85;
      continue;
    }
    addSafeRow(sheet, section.headers).font = { bold: true };
    for (const [index, row] of section.rows.entries()) {
      const entry = addSafeRow(sheet, row);
      if (section.hasTotals && index === section.rows.length - 1) entry.font = { bold: true };
    }
    section.headers.forEach((header, col) => {
      sheet.getColumn(col + 1).width = Math.min(54, Math.max(18, header.length + 4));
    });
    if (section.truncated) addSafeRow(sheet, [t('Résultat tronqué : seules les premières lignes sont affichées.')]);
    for (const note of section.notes ?? []) addSafeRow(sheet, [note]);
    if (section.provenance) {
      sheet.addRow([]);
      for (const line of artifactProvenanceLines(section.provenance)) addSafeRow(sheet, [line]);
    }
  }
  const provenance = workbook.addWorksheet(t('Provenance'), { views: [{ rightToLeft: rtl }] });
  provenance.getColumn(1).width = 85;
  for (const line of artifactExportContextLines(context)) addSafeRow(provenance, [line]);
  const references = new Set(
    sections.flatMap(section =>
      section.kind === 'grid' && section.provenance ? artifactProvenanceLines(section.provenance) : []
    )
  );
  if (references.size) provenance.addRow([]);
  for (const line of references) addSafeRow(provenance, [line]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
