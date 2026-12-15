/**
 * Sommaire de l'export du dossier d'un bail (spec 053, lot 6) : CSV, PDF, texte WinAnsi.
 * Purs : aucune base, aucun disque.
 */
import { inflateSync } from 'zlib';
import { PDFDocument } from 'pdf-lib';
import {
  buildSummaryCsv,
  buildSummaryPdf,
  toWinAnsi,
  wrapText,
  type DossierSummaryModel,
  type SummaryEntry
} from '../../src/lib/lease-endings/archive/dossier-summary-pdf';

const HASH = 'a'.repeat(32) + 'b'.repeat(32);

function entry(i: number, extra: Partial<SummaryEntry> = {}): SummaryEntry {
  return {
    path: `09-pieces/${String(i).padStart(3, '0')}-PIECE-OTHER-2026-01-02.pdf`,
    title: `Pièce numéro ${i}`,
    type: 'Pièce déposée (OTHER)',
    date: '2026-01-02',
    sizeBytes: 1234 + i,
    sha256: HASH,
    ...extra
  };
}

function model(entries: SummaryEntry[], notes: string[] = ['Les photos ne sont pas incluses.']): DossierSummaryModel {
  return {
    lease: {
      leaseNumber: 'BAIL-2026-0012',
      propertyTitle: 'Villa Cocody',
      propertyAddress: 'Rue 12, Abidjan',
      renterName: 'Awa Traoré'
    },
    exportedAt: new Date('2026-12-15T10:30:00.000Z'),
    entries,
    notes
  };
}

/** Texte posé par `drawText` (chaînes hexadécimales des polices standard), toutes pages. */
function pdfText(bytes: Uint8Array): string {
  const buffer = Buffer.from(bytes);
  const raw = buffer.toString('latin1');
  let out = '';
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const tj of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) {
      out += Buffer.from(tj[1], 'hex').toString('latin1');
    }
  }
  return out;
}

describe('toWinAnsi', () => {
  it('garde le latin et les accents, remplace arabe et emoji par ?', () => {
    expect(toWinAnsi('Équipe d’été €')).toBe('Équipe d’été €');
    expect(toWinAnsi('عقد')).toBe('???');
    expect(toWinAnsi('Bail 🏠 ok')).toBe('Bail ? ok');
  });
  it('remplace contrôles et espaces insécables par une espace', () => {
    expect(toWinAnsi('a\nb\tc\u202Fd\u00A0e')).toBe('a b c d e');
  });
});

describe('wrapText', () => {
  const measure = (v: string): number => v.length;
  it('coupe aux espaces', () => {
    expect(wrapText('aaa bbb ccc', measure, 7)).toEqual(['aaa bbb', 'ccc']);
  });
  it('coupe un mot trop long caractère par caractère', () => {
    const lines = wrapText('x'.repeat(25), measure, 10);
    expect(lines).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  });
  it('renvoie une ligne vide pour un texte vide', () => {
    expect(wrapText('', measure, 10)).toEqual(['']);
  });
});

describe('buildSummaryCsv', () => {
  it('porte BOM, en-tête, une ligne par entrée et l’empreinte entière', () => {
    const csv = buildSummaryCsv(
      model([entry(1), entry(2, { sha256: null, sizeBytes: null, remark: 'fichier introuvable' })])
    );
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0]).toBe('Chemin;Titre;Type;Date;Taille (octets);SHA-256;Remarque');
    expect(lines[1]).toContain(HASH);
    expect(lines[2]).toContain(';;fichier introuvable');
    expect(lines[2]).not.toMatch(/[0-9a-f]{64}/);
    expect(lines[3]).toContain('Les photos ne sont pas incluses.');
  });
  it('neutralise une cellule qui commence par = + - @', () => {
    const csv = buildSummaryCsv(
      model(
        [
          entry(1, { title: '=HYPERLINK("x")' }),
          entry(2, { title: '+1' }),
          entry(3, { title: '-2+3' }),
          entry(4, { title: '@SUM(A1)' })
        ],
        []
      )
    );
    const rows = csv.slice(1).split('\r\n');
    expect(rows[1]).toContain(`'=HYPERLINK`);
    expect(rows[2]).toContain(";'+1;");
    expect(rows[3]).toContain(";'-2+3;");
    expect(rows[4]).toContain(";'@SUM(A1);");
  });
});

describe('buildSummaryPdf', () => {
  it('produit un PDF rechargeable qui contient chaque chemin et chaque empreinte entière', async () => {
    const entries = [1, 2, 3].map(i => entry(i));
    const bytes = await buildSummaryPdf(model(entries));
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const text = pdfText(bytes);
    for (const e of entries) expect(text).toContain(e.path);
    expect(text).toContain(HASH);
    expect(text).toContain('BAIL-2026-0012');
    expect(text).toContain('Page 1 / 1');
  });

  it('pagine : nouvelle page et pied de page numéroté', async () => {
    const entries = Array.from({ length: 90 }, (_v, i) => entry(i + 1));
    const bytes = await buildSummaryPdf(model(entries));
    const doc = await PDFDocument.load(bytes);
    const pages = doc.getPageCount();
    expect(pages).toBeGreaterThan(1);
    const text = pdfText(bytes);
    expect(text).toContain(`Page ${pages} / ${pages}`);
    expect(text).toContain(entries[89].path);
  });

  it('ne lève pas avec de l’arabe, des emoji et des champs très longs', async () => {
    const bytes = await buildSummaryPdf(
      model([
        entry(1, { title: 'عقد الإيجار 🏠 ' + 'très long '.repeat(80), type: 'نوع', remark: 'fichier introuvable' })
      ])
    );
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    expect(pdfText(bytes)).toContain('?');
  });
});
