import ExcelJS from 'exceljs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lireFichier, parserCsv } from '../../lib/importation/fichier';
import { estUneFormuleRefusee, neutraliserFormule } from '../../lib/importation/formules';
import { construireRapportCsv } from '../../lib/importation/rapport';
import { exportToCSV, exportToExcel } from '../../utils/export-utils';
import { neutralizeCommaCsvText, neutralizeFormula } from '../../utils/formula-guard';
import { toCsvString } from '../../utils/table-export/csv';
import { buildXlsxBlob } from '../../utils/table-export/excel';
import type { ExportCell, ExportTable } from '../../utils/table-export/types';
import { FORMULA_TEXTS, SAFE_TEXTS } from './formula-guard-cases';

/** Chaque point d'écriture CSV / Excel applique la règle de `formula-guard`. */

const TEXTS = [...FORMULA_TEXTS, ...SAFE_TEXTS];
const DATE = new Date('2026-12-28T00:00:00.000Z');

const sansBom = (s: string) => s.replace(/^\uFEFF/, '');

function lire(blob: Blob, mode: 'text' | 'buffer'): Promise<any> {
  return new Promise((resolve, reject) => {
    const lecteur = new FileReader();
    lecteur.onload = () => resolve(lecteur.result);
    lecteur.onerror = () => reject(lecteur.error);
    if (mode === 'text') lecteur.readAsText(blob);
    else lecteur.readAsArrayBuffer(blob);
  });
}

async function feuille(blob: Blob) {
  const classeur = new ExcelJS.Workbook();
  await classeur.xlsx.load(await lire(blob, 'buffer'));
  return classeur.worksheets[0];
}

/** Intercepte le fichier téléchargé par `exportToCSV` / `exportToExcel`. */
async function capturer(exporter: () => void | Promise<void>): Promise<Blob> {
  let blob: Blob | undefined;
  URL.createObjectURL = vi.fn((b: Blob) => {
    blob = b;
    return 'blob:test';
  });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await exporter();
  return blob!;
}

afterEach(() => vi.restoreAllMocks());

/** Le XML d'un xlsx normalise les retours chariot : on compare à part ces caractères. */
const xml = (s: unknown) => String(s).replace(/\r\n?/g, '\n');

function verifierColonne(valeurs: unknown[]) {
  TEXTS.forEach((texte, i) => {
    // Les caractères de contrôle interdits en XML ne survivent pas au classeur.
    if (texte.includes('\u0000')) expect(String(valeurs[i]).startsWith("'")).toBe(true);
    else expect(xml(valeurs[i] ?? '')).toBe(xml(neutralizeFormula(texte)));
  });
}

describe('utils/export-utils', () => {
  const lignes = TEXTS.map(texte => ({ texte, montant: -350000 }));

  it('CSV : textes neutralisés, nombres négatifs intacts', async () => {
    const csv = sansBom(await lire(await capturer(() => exportToCSV(lignes, 'x')), 'text'));
    expect(parserCsv(csv, ',')).toEqual([
      ['texte', 'montant'],
      ...TEXTS.map(texte => [neutralizeCommaCsvText(texte), '-350000'])
    ]);
  });

  it('CSV : en-têtes neutralisés et échappés ; morceaux après « ; » et saut de ligne', async () => {
    const data = [{ '=1+1': 'x;=2+2', 'a,"b"': 'a\r=1' }];
    const csv = sansBom(await lire(await capturer(() => exportToCSV(data, 'x')), 'text'));
    expect(csv).toBe('\'=1+1,"a,""b"""\nx;\'=2+2,"a\r\'=1"');
  });

  it('CSV : un export ordinaire ne change pas', async () => {
    const data = [{ nom: 'Koné, A.', n: -5, ok: true, vide: null, d: DATE, o: { a: 1 } }];
    const csv = sansBom(await lire(await capturer(() => exportToCSV(data, 'x')), 'text'));
    expect(csv).toBe('nom,n,ok,vide,d,o\n"Koné, A.",-5,true,,"""2026-12-28T00:00:00.000Z""","{""a"":1}"');
  });

  it('Excel : textes et en-têtes neutralisés, nombres et dates typés', async () => {
    const data = TEXTS.map(texte => ({ texte, '=1+1': -350000, d: DATE }));
    const f = await feuille(await capturer(() => exportToExcel(data, 'x')));
    expect(f.getCell('B1').value).toBe("'=1+1");
    verifierColonne(TEXTS.map((_, i) => f.getCell(i + 2, 1).value));
    expect(f.getCell('B2').value).toBe(-350000);
    expect(f.getCell('C2').value).toBeInstanceOf(Date);
  });
});

describe('utils/table-export', () => {
  const texte = (s: string, indent?: number): ExportCell => ({ kind: 'text', text: s, value: s, indent });
  const table: ExportTable = {
    columns: [
      { header: '=1+1', numeric: false, integer: false },
      { header: 'montant', numeric: true, integer: true },
      { header: 'date', numeric: false, integer: false }
    ],
    rows: TEXTS.map(s => [
      texte(s),
      { kind: 'number', text: '-350 000', value: -350000 },
      { kind: 'date', text: '28/12/2026', value: DATE }
    ])
  };

  it('CSV', () => {
    expect(parserCsv(sansBom(toCsvString(table, 'fr')), ';')).toEqual([
      ["'=1+1", 'montant', 'date'],
      ...TEXTS.map(s => [neutralizeFormula(s), '-350000', '28/12/2026'])
    ]);
  });

  it('CSV : cellule texte avec retrait', () => {
    const enfants: ExportTable = { columns: [table.columns[0]], rows: FORMULA_TEXTS.map(s => [texte(s, 1)]) };
    const lues = parserCsv(sansBom(toCsvString(enfants, 'fr')), ';').slice(1);
    // La règle juge le texte écrit, retrait compris (« \tx » en retrait n'exécute rien).
    expect(lues.map(([valeur]) => valeur)).toEqual(FORMULA_TEXTS.map(s => neutralizeFormula(`  ${s}`)));
    expect(lues[0][0]).toBe("'  =1+1");
  });

  it('Excel', async () => {
    const f = await feuille(await buildXlsxBlob(table, { title: 't', language: 'fr' }));
    expect(f.getCell('A1').value).toBe("'=1+1");
    verifierColonne(TEXTS.map((_, i) => f.getCell(i + 2, 1).value));
    expect(f.getCell('B2').value).toBe(-350000);
    expect(f.getCell('C2').value).toBeInstanceOf(Date);
  });
});

describe('lib/importation', () => {
  it.each(TEXTS)('neutraliserFormule : %j', s => {
    expect(neutraliserFormule(s)).toBe(neutralizeFormula(s));
  });

  it('construireRapportCsv', () => {
    const lignes = TEXTS.map((s, i) => ({
      numero: i + 2,
      statut: 'importee' as const,
      motif: s,
      detail: null,
      textes: {}
    }));
    const lues = parserCsv(sansBom(construireRapportCsv(lignes, [])), ';').slice(1);
    expect(lues.map(l => l[2])).toEqual(TEXTS.map(s => neutralizeFormula(s)));
  });

  it('aller-retour rapport → import : la valeur d’origine revient, une formule reste refusée', async () => {
    const textes = { titre: '- Villa', ville: '=1+1' };
    const csv = construireRapportCsv(
      [{ numero: 2, statut: 'en_erreur', motif: '', detail: null, textes }],
      [
        { cle: 'titre', libelle: 'Titre' },
        { cle: 'ville', libelle: 'Commune' }
      ]
    );
    const lu = await lireFichier(new File([csv], 'rapport.csv'));
    const cellules = lu.lignes[0].cellules;
    expect(cellules.slice(-2)).toEqual(['- Villa', '=1+1']);
    expect(estUneFormuleRefusee(cellules[cellules.length - 1])).toBe(true);
  });
});
