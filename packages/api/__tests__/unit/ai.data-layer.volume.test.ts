import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Workbook } from 'exceljs';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { buildArtifactPdf } from '../../src/lib/ai/artifact-pdf';
import { buildArtifactCsv, buildArtifactXlsx } from '../../src/lib/ai/artifact-spreadsheet';
import type { AnalysisTable, CopilotArtifact } from '../../src/lib/ai/contracts';

const columns = Array.from({ length: 20 }, (_, index) => ({
  key: `c${index}`,
  label: `Colonne ${index}`,
  ...(index === 0 ? { linkKey: 'href' } : {})
}));

function table(count: number): AnalysisTable {
  return {
    id: 'volume',
    kind: 'table',
    title: 'Volume',
    columns,
    rows: Array.from({ length: count }, (_, row) => ({
      ...Object.fromEntries(
        columns.map((column, index) => [column.key, index === 1 ? row * 1000 : `Ligne ${row} col ${index}`])
      ),
      href: `/tenant/agence/properties/${row}`
    })),
    totals: { c0: 'TOTALGENERAL', c1: 499_500_000 }
  };
}

const artifact = table(1000);
const context = { exportedAt: new Date('2026-12-28T00:00:00Z') };

async function timed<T>(label: string, build: () => T | Promise<T>): Promise<T> {
  const started = Date.now();
  const result = await build();
  process.stdout.write(`[volume] ${label} : ${Date.now() - started} ms\n`);
  return result;
}

it('tient dans le JSON enregistré sans approcher les limites du corps de requête (10 Mo)', () => {
  const json = JSON.stringify([{ type: 'artifact', artifact }]);
  process.stdout.write(`[volume] JSON : ${Buffer.byteLength(json)} octets\n`);
  expect(Buffer.byteLength(json)).toBeLessThan(2 * 1024 * 1024);
  expect(JSON.parse(json)[0].artifact.rows).toHaveLength(1000);
});

it('CSV : toutes les lignes et les totaux', async () => {
  const csv = (await timed('CSV', () => buildArtifactCsv(artifact, context))).toString('utf8');
  const lines = csv.split('\r\n');
  expect(lines.filter(line => line.includes('Ligne '))).toHaveLength(1000);
  expect(lines[1000]).toContain('Ligne 999 col 19');
  expect(lines[1001]).toContain('TOTALGENERAL');
});

it('XLSX : toutes les lignes et les totaux', async () => {
  const bytes = await timed('XLSX', () => buildArtifactXlsx(artifact, context));
  const workbook = new Workbook();
  await workbook.xlsx.load(bytes as never);
  const sheet = workbook.worksheets[0];
  expect(sheet.getCell('T1002').value).toBe('Ligne 999 col 19');
  expect(sheet.getCell('A1003').value).toBe('TOTALGENERAL');
}, 60_000);

it('PDF : sort sans erreur, dans les 100 pages', async () => {
  const bytes = await timed('PDF 1 000 x 20', () => buildArtifactPdf(artifact, context));
  const pdf = await PDFDocument.load(bytes);
  process.stdout.write(`[volume] PDF : ${pdf.getPageCount()} pages, ${bytes.length} octets\n`);
  expect(pdf.getPageCount()).toBeGreaterThan(90);
  expect(pdf.getPageCount()).toBeLessThanOrEqual(100);
}, 120_000);

it('PDF : un document de deux grands tableaux sort aussi', async () => {
  const report: CopilotArtifact = {
    id: 'doc',
    kind: 'document',
    title: 'Rapport',
    blocks: [
      { kind: 'table', table: artifact },
      { kind: 'table', table: artifact }
    ]
  };
  const pdf = await PDFDocument.load(await timed('PDF 2 tableaux', () => buildArtifactPdf(report, context)));
  expect(pdf.getPageCount()).toBeLessThanOrEqual(100);
}, 120_000);

// PptxGenJS charge ses dépendances dynamiquement : on l'exécute dans Node, comme ai.chart-exports.
function slidesOf(input: CopilotArtifact): Buffer {
  const run = spawnSync(
    process.execPath,
    [
      '-r',
      'ts-node/register/transpile-only',
      '-e',
      `
    const fs = require('node:fs');
    const { buildArtifactPowerPoint } = require('./src/lib/ai/artifact-pptx');
    buildArtifactPowerPoint(JSON.parse(fs.readFileSync(0, 'utf8')))
      .then(bytes => process.stdout.write(bytes))
      .catch(error => { console.error(error); process.exitCode = 1; });
  `
    ],
    { cwd: resolve(__dirname, '../..'), input: JSON.stringify(input), timeout: 120_000, maxBuffer: 64 * 1024 * 1024 }
  );
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(run.stderr.toString('utf8'));
  return run.stdout;
}

async function slideText(bytes: Buffer) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files).filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name));
  const xml = await Promise.all(names.map(name => zip.files[name].async('string')));
  return { count: names.length, xml: xml.join('') };
}

it('PowerPoint : 150 diapositives au plus, totaux gardés et coupe annoncée', async () => {
  const { count, xml } = await slideText(await timed('PPTX', () => slidesOf(artifact)));
  expect(count).toBeLessThanOrEqual(150);
  expect(xml).toContain('TOTALGENERAL');
  expect(xml).toMatch(/Export limité aux \d+ premières lignes sur 1000\./);
}, 180_000);

it('PowerPoint : un petit tableau reste complet, sans mention', async () => {
  const { xml } = await slideText(slidesOf(table(30)));
  expect(xml).toContain('Ligne 29 col 19');
  expect(xml).not.toContain('Export limité');
}, 180_000);

it('PDF : la mention donne le nombre de lignes gardées', async () => {
  const i18n = jest.requireActual<typeof import('../../src/i18n')>('../../src/i18n');
  const spy = jest.spyOn(i18n, 't');
  await buildArtifactPdf(artifact, context);
  const call = spy.mock.calls.find(([text, values]) => text.startsWith('Export limité') && values);
  process.stdout.write(`[volume] PDF : ${String(call?.[1]?.shown)} lignes sur ${String(call?.[1]?.total)}\n`);
  expect(call?.[1]?.total).toBe(1000);
  expect(call?.[1]?.shown).toBeGreaterThan(300);
  spy.mockClear();
  await buildArtifactPdf(table(30), context);
  expect(spy.mock.calls.some(([text]) => text.startsWith('Export limité'))).toBe(false);
  spy.mockRestore();
}, 120_000);
