/**
 * Exports de l'assistant en espagnol, chinois et wolof : aucun caractère perdu,
 * formats de la bonne locale. Les traductions elles-mêmes ne sont pas affirmées.
 */
import { Workbook } from 'exceljs';
import JSZip from 'jszip';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { runWithAssistantLanguage } from '../../src/i18n';
import { buildArtifactPdf } from '../../src/lib/ai/artifact-pdf';
import { buildArtifactCsv, buildArtifactXlsx } from '../../src/lib/ai/artifact-spreadsheet';
import { exportLocale } from '../../src/lib/ai/artifact-chart-pdf';
import { readAssistantPdf } from '../../src/lib/ai/assistant-pdf';
import type { CopilotArtifact } from '../../src/lib/ai/contracts';

const samples = {
  es: { title: 'Alquileres de año', cell: '¿Quién señaló el pago?' },
  zh: { title: '租金汇总', cell: '本月租金已经全部收齐，请查看明细。'.repeat(4) },
  wo: { title: 'Ŋàmb ci luye', cell: 'Fey ŋga, Ñaari weer yu jot' }
} as const;

const artifact = (title: string, cell: string): CopilotArtifact => ({
  kind: 'table',
  id: 'a1',
  title,
  columns: [
    { key: 'label', label: title },
    { key: 'amount', label: title, type: 'currency' }
  ],
  rows: [{ label: cell, amount: 1234567.5 }]
});
const context = { exportedAt: new Date('2027-01-02T10:00:00Z') };
const compact = (text: string) => text.replace(/\s+/g, '');

// PptxGenJS importe ses dépendances dynamiquement : il s'exécute dans un vrai Node.
function buildPowerPoint(artifact: CopilotArtifact, language: string): Buffer {
  const runner = `
    require('ts-node/register/transpile-only');
    const { runWithAssistantLanguage } = require('./src/i18n');
    const { buildArtifactPowerPoint } = require('./src/lib/ai/artifact-pptx');
    const { artifact, language } = JSON.parse(require('fs').readFileSync(0, 'utf8'));
    runWithAssistantLanguage(language, () => buildArtifactPowerPoint(artifact))
      .then(buffer => process.stdout.write(buffer));
  `;
  const child = spawnSync(process.execPath, ['-e', runner], {
    cwd: resolve(__dirname, '../..'),
    input: JSON.stringify({ artifact, language }),
    maxBuffer: 16 * 1024 * 1024
  });
  if (child.status !== 0) throw new Error(child.stderr.toString());
  return child.stdout;
}

async function slidesOf(buffer: Buffer): Promise<string> {
  const archive = await JSZip.loadAsync(buffer);
  const slides = archive.file(/^ppt\/slides\/slide\d+\.xml$/);
  return (await Promise.all(slides.map(slide => slide.async('string')))).join('');
}

describe.each(Object.entries(samples))('exports en %s', (language, { title, cell }) => {
  const run = <T>(callback: () => T) => runWithAssistantLanguage(language as 'es' | 'zh' | 'wo', callback);

  it('écrit le PDF sans caractère remplacé', async () => {
    const pdf = await run(() => buildArtifactPdf(artifact(title, cell), context));
    const text = compact(await readAssistantPdf(pdf, 20_000));
    expect(text).toContain(compact(title));
    // « ¿Quién…? » porte un point d'interrogation légitime.
    expect(text.replace(compact(cell), '')).not.toContain('?');
    expect(text).toContain(compact(cell));
  }, 60_000);

  it('déclare la langue dans le PowerPoint', async () => {
    const xml = await slidesOf(buildPowerPoint(artifact(title, cell), language));
    const lang = { es: 'es-ES', zh: 'zh-CN', wo: 'wo-SN' }[language as 'es' | 'zh' | 'wo'];
    expect(xml).toContain(`lang="${lang}"`);
    expect(xml).not.toContain('lang="en-US" sz');
    expect(xml).toContain(title);
    expect(xml).toContain(language === 'zh' ? 'typeface="Microsoft YaHei"' : 'typeface="Arial"');
  }, 60_000);

  it('garde les caractères dans le classeur et le CSV', async () => {
    const workbook = new Workbook();
    await workbook.xlsx.load(new Uint8Array(await run(() => buildArtifactXlsx(artifact(title, cell), context))).buffer);
    const sheet = workbook.worksheets[0];
    expect(sheet.getCell('A3').value).toBe(cell);
    expect(sheet.getCell('B3').value).toBe(1234567.5);

    const csv = run(() => buildArtifactCsv(artifact(title, cell), context)).toString('utf8');
    expect(csv).toContain(cell);
    expect(csv).toContain(language === 'zh' ? '",1234567.5' : '";1234567,5');
  });
});

it('rattache chaque langue à sa locale, sans changer fr, en et ar', () => {
  const locales = (['fr', 'en', 'ar', 'es', 'zh', 'wo'] as const).map(language =>
    runWithAssistantLanguage(language, exportLocale)
  );
  expect(locales).toEqual(['fr', 'en', 'ar', 'es-ES', 'zh-CN', 'fr-SN']);
});
