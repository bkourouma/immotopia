/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Générateur de documents : moteur de rendu (interpolation, conditions,
 * résolution, PDF, DOCX). Aucune base : l'identité de l'agence est simulée.
 */
import { PDFDocument } from 'pdf-lib';
import PizZip from 'pizzip';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));
jest.mock('../../src/lib/documents/document-branding', () => {
  const actual = jest.requireActual('../../src/lib/documents/document-branding');
  return {
    ...actual,
    resolveDocumentBranding: jest.fn(async () => ({
      issuer: {
        kind: 'AGENCY',
        name: 'Agence Étoile',
        legalName: null,
        address: '12 rue de l’Indépendance, Abidjan',
        phone: '+225 01 02 03',
        email: 'contact@etoile.ci',
        rccm: null,
        taxId: null
      },
      issuerLogo: null,
      signature: null,
      stamp: null,
      syndicate: null
    }))
  };
});

import { evaluateCondition, getPath, interpolate } from '../../src/services/document-generator/engine/interpolate';
import { resolveEngineTemplate } from '../../src/services/document-generator/engine/resolve-template';
import { renderEngineDocument } from '../../src/services/document-generator/engine';
import type { EngineTemplate } from '../../src/services/document-generator/types';

const scope = {
  values: { noticeDate: '2026-03-05', reasons: ['loyer', 'charges', 'dépôt'], mode: 'new', empty: '', flag: true },
  lease: { rentAmount: 1250000, currency: 'FCFA' },
  agency: { name: 'Agence Étoile' },
  list: [{ name: 'a' }, { name: 'b' }]
};

describe('interpolation', () => {
  it('getPath : chemins pointés, tableaux, valeurs absentes', () => {
    expect(getPath(scope, 'lease.rentAmount')).toBe(1250000);
    expect(getPath(scope, 'list.1.name')).toBe('b');
    expect(getPath(scope, 'nope.deep.path')).toBeUndefined();
    expect(getPath(null, 'a')).toBeUndefined();
    expect(getPath(scope, 'lease.constructor')).toBeUndefined();
  });

  it('variables simples, espaces tolérés, variable absente = « — »', () => {
    expect(interpolate('{{ agency.name }} / {{agency.name}}', scope)).toBe('Agence Étoile / Agence Étoile');
    expect(interpolate('Bonjour {{contact.name}}', scope)).toBe('Bonjour —');
    expect(interpolate('x {{values.empty}}', scope)).toBe('x —');
  });

  it('filtres date, money, upper, list, default', () => {
    expect(interpolate('{{values.noticeDate | date}}', scope)).toBe('05/03/2026');
    expect(interpolate('{{ d | date }}', { d: new Date(Date.UTC(2026, 0, 9)) })).toBe('09/01/2026');
    expect(interpolate('{{lease.rentAmount | money}}', scope)).toBe('1 250 000 FCFA');
    expect(interpolate('{{n | money}}', { n: 1500.5 })).toBe('1 500,50');
    expect(interpolate('{{agency.name | upper}}', scope)).toBe('AGENCE ÉTOILE');
    expect(interpolate('{{values.reasons | list}}', scope)).toBe('loyer, charges et dépôt');
    expect(interpolate('{{x | default:non précisé}}', scope)).toBe('non précisé');
    expect(interpolate('{{agency.name | default:zz}}', scope)).toBe('Agence Étoile');
    expect(interpolate('{{x | date}}', scope)).toBe('—');
  });

  it("n'exécute aucun code", () => {
    expect(interpolate('{{ process.exit(1) }} {{ constructor }}', scope)).toBe('— —');
  });
});

describe('conditions', () => {
  it('equals, notEquals, filled, includes', () => {
    expect(evaluateCondition(undefined, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.mode', equals: 'new' }, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.mode', equals: 'old' }, scope)).toBe(false);
    expect(evaluateCondition({ path: 'values.mode', notEquals: 'old' }, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.flag', equals: true }, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.empty', filled: true }, scope)).toBe(false);
    expect(evaluateCondition({ path: 'values.empty', filled: false }, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.reasons', filled: true }, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.reasons', includes: 'charges' }, scope)).toBe(true);
    expect(evaluateCondition({ path: 'values.reasons', includes: 'autre' }, scope)).toBe(false);
  });

  it('all, any, not', () => {
    const yes = { path: 'values.mode', equals: 'new' } as const;
    const no = { path: 'values.mode', equals: 'old' } as const;
    expect(evaluateCondition({ all: [yes, yes] }, scope)).toBe(true);
    expect(evaluateCondition({ all: [yes, no] }, scope)).toBe(false);
    expect(evaluateCondition({ any: [no, yes] }, scope)).toBe(true);
    expect(evaluateCondition({ any: [no, no] }, scope)).toBe(false);
    expect(evaluateCondition({ not: no }, scope)).toBe(true);
  });
});

const tableRows = Array.from({ length: 70 }, (_, index) => [
  `Ligne ${index + 1}`,
  'Désignation d’un poste « long » — avec accents éèà et un texte assez long pour passer à la ligne dans la cellule',
  '{{lease.rentAmount | money}}'
]);

const template: EngineTemplate = {
  title: 'Avis de {{values.mode | upper}} n° {{number}}',
  subtitle: 'Bail de {{agency.name}}',
  sections: [
    {
      heading: 'Parties',
      blocks: [
        {
          type: 'keyValue',
          rows: [
            { label: 'Bailleur', value: '{{agency.name}}' },
            { label: 'Locataire', value: '{{contact.name}}', showIf: { path: 'contact.name', filled: true } },
            { label: 'Date', value: '{{values.noticeDate | date}}' }
          ]
        }
      ]
    },
    {
      heading: 'Objet',
      blocks: [
        {
          type: 'paragraph',
          align: 'justify',
          text: 'Madame, Monsieur, l’agence vous informe — conformément à l’article 12 — que le loyer de {{lease.rentAmount | money}} reste dû. Les motifs sont : {{values.reasons | list}}. '.repeat(
            4
          )
        },
        { type: 'paragraph', text: 'Mention masquée', showIf: { path: 'values.mode', equals: 'old' } },
        { type: 'list', items: ['Premier point', 'Deuxième « point » — éé'] },
        { type: 'list', ordered: true, items: ['Un', 'Deux'] }
      ]
    },
    {
      heading: 'Section masquée',
      showIf: { path: 'values.mode', equals: 'old' },
      blocks: [{ type: 'paragraph', text: 'x' }]
    },
    { heading: 'Section vide', blocks: [{ type: 'paragraph', text: '   ' }] },
    { heading: 'Détail', blocks: [{ type: 'table', columns: ['N°', 'Désignation', 'Montant'], rows: tableRows }] }
  ],
  signatures: [
    { role: 'Le bailleur', name: '{{agency.name}}' },
    { role: 'Le locataire', name: '{{contact.name}}', showIf: { path: 'contact.name', filled: true } },
    { role: 'Témoin' }
  ],
  closing: 'Fait en deux exemplaires à Abidjan, le {{today | date}}.'
};

const fullScope = { ...scope, today: '2026-03-06' };

describe('résolution', () => {
  it('masque sections, blocs, lignes et signatures ; interpole tout', () => {
    const doc = resolveEngineTemplate(template, { ...fullScope, number: 'DOC-1' });
    expect(doc.title).toBe('Avis de NEW n° DOC-1');
    expect(doc.sections.map(section => section.heading)).toEqual(['Parties', 'Objet', 'Détail']);
    const parties = doc.sections[0].blocks[0] as any;
    expect(parties.rows.map((row: any) => row.label)).toEqual(['Bailleur', 'Date']);
    expect(doc.sections[1].blocks).toHaveLength(3);
    expect(doc.signatures.map(signature => signature.role)).toEqual(['Le bailleur', 'Témoin']);
    expect(doc.closing).toBe('Fait en deux exemplaires à Abidjan, le 06/03/2026.');
  });
});

const args = {
  template,
  scope: fullScope,
  tenantId: 't1',
  number: 'DOC-2026-0001',
  date: new Date(Date.UTC(2026, 2, 6))
};

describe('rendu PDF', () => {
  it('produit un PDF multi-pages lisible', async () => {
    const result = await renderEngineDocument({ ...args, format: 'pdf' });
    expect(result.mimeType).toBe('application/pdf');
    expect(result.extension).toBe('pdf');
    expect(result.title).toBe('Avis de NEW n° DOC-2026-0001');
    expect(result.buffer.subarray(0, 4).toString()).toBe('%PDF');
    const pdf = await PDFDocument.load(result.buffer);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('un petit document tient sur une page ; titre forcé ; texte arabe sans plantage', async () => {
    const small: EngineTemplate = {
      title: 'Court',
      sections: [{ blocks: [{ type: 'paragraph', text: 'Texte عربي et émojis 😀 — ok' }] }]
    };
    const result = await renderEngineDocument({
      ...args,
      template: small,
      format: 'pdf',
      titleOverride: 'Titre forcé'
    });
    expect(result.title).toBe('Titre forcé');
    expect((await PDFDocument.load(result.buffer)).getPageCount()).toBe(1);
  });

  it('GEN-04 : un texte arabe embarque la police Unicode, un texte français seul ne l’embarque pas', async () => {
    const fontNames = async (buffer: Buffer): Promise<string> => {
      const pdf = await PDFDocument.load(buffer);
      return pdf.context
        .enumerateIndirectObjects()
        .map(([, object]) => String(object))
        .filter(text => text.includes('BaseFont'))
        .join(' ');
    };
    const french = await renderEngineDocument({
      ...args,
      template: { title: 'Court', sections: [{ blocks: [{ type: 'paragraph', text: 'Texte français é' }] }] },
      format: 'pdf'
    });
    expect(await fontNames(french.buffer)).not.toMatch(/NotoSansArabic/);
    const arabic = await renderEngineDocument({
      ...args,
      template: {
        title: 'Court',
        sections: [
          {
            blocks: [
              { type: 'paragraph', text: 'Fait à أبيدجان - مرحبا' },
              { type: 'keyValue', rows: [{ label: 'Ville', value: 'أبيدجان' }] }
            ]
          }
        ]
      },
      format: 'pdf'
    });
    expect(await fontNames(arabic.buffer)).toMatch(/NotoSansArabic/);
    expect((await PDFDocument.load(arabic.buffer)).getPageCount()).toBe(1);
  });
});

describe('rendu DOCX', () => {
  it('GEN-04 : le texte arabe est marqué droite-gauche (w:bidi, w:rtl), le français ne l’est pas', async () => {
    const mixed: EngineTemplate = {
      title: 'Court',
      sections: [
        {
          blocks: [
            { type: 'paragraph', text: 'أبيدجان - مرحبا' },
            { type: 'paragraph', text: 'Fait à أبيدجان le 5 mars' },
            { type: 'paragraph', text: 'Texte français seul' }
          ]
        }
      ]
    };
    const result = await renderEngineDocument({ ...args, template: mixed, format: 'docx' });
    const xml = new PizZip(result.buffer).file('word/document.xml')?.asText() ?? '';
    const paragraphs = xml.split('<w:p>').filter(p => p.includes('<w:t'));
    const arabicOnly = paragraphs.find(p => p.includes('مرحبا')) ?? '';
    expect(arabicOnly).toContain('<w:bidi/>');
    expect(arabicOnly).toContain('<w:rtl/>');
    const mixedPara = paragraphs.find(p => p.includes('Fait à')) ?? '';
    expect(mixedPara).not.toContain('<w:bidi/>');
    expect(mixedPara).toContain('<w:rtl/>');
    const french = paragraphs.find(p => p.includes('Texte français seul')) ?? '';
    expect(french).not.toContain('<w:bidi/>');
    expect(french).not.toContain('<w:rtl/>');
  });

  it('produit un DOCX valide contenant le titre', async () => {
    const result = await renderEngineDocument({ ...args, format: 'docx' });
    expect(result.extension).toBe('docx');
    expect(result.mimeType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const zip = new PizZip(result.buffer);
    for (const name of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/_rels/document.xml.rels']) {
      expect(zip.file(name)).not.toBeNull();
    }
    const xml = zip.file('word/document.xml')?.asText() ?? '';
    expect(xml).toContain('Avis de NEW n° DOC-2026-0001');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('Agence Étoile');
    expect(xml).toContain('Fait en deux exemplaires');
    expect(xml).not.toContain('Mention masquée');
  });

  it('échappe le XML et retire les caractères de contrôle', async () => {
    const hostile: EngineTemplate = {
      title: 'A & B <c> "d" \'e\'\u0001',
      sections: [{ blocks: [{ type: 'paragraph', text: 'x\u0000y <script>' }] }]
    };
    const result = await renderEngineDocument({ ...args, template: hostile, format: 'docx' });
    const xml = new PizZip(result.buffer).file('word/document.xml')?.asText() ?? '';
    expect(xml).toContain('A &amp; B &lt;c&gt; &quot;d&quot; &apos;e&apos;');
    expect(xml).toContain('xy &lt;script&gt;');
    // eslint-disable-next-line no-control-regex
    expect(xml).not.toMatch(/[\u0000-\u0008]/);
  });
});
