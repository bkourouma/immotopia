/**
 * Inventaire LECTURE SEULE des modèles de documents portant une balise de XML
 * brut `{{@…}}` (refusée par le rendu). Seuls des identifiants et le nom du
 * modèle sortent ; le faux client n'expose aucune écriture.
 */
import PizZip from 'pizzip';

const prismaMock: any = { documentTemplate: { findMany: jest.fn() } };
jest.mock('../../src/utils/database', () => ({ prisma: prismaMock, disconnectDatabase: jest.fn() }));

import { docxHasRawXmlTag, formatReport, listRawXmlTemplates } from '../../src/scripts/list-rawxml-document-templates';

function buildDocx(bodyText: string): Buffer {
  const zip = new PizZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${bodyText}</w:t></w:r></w:p></w:body></w:document>`
  );
  return zip.generate({ type: 'nodebuffer' });
}

describe('docxHasRawXmlTag', () => {
  it('détecte {{@VAR}}', () => {
    // docxtemplater exige qu'une balise brute soit seule dans son paragraphe.
    expect(docxHasRawXmlTag(buildDocx('{{@VAR}}'))).toBe(true);
  });
  it('lève si la balise brute est mal placée (texte dans le même paragraphe)', () => {
    expect(() => docxHasRawXmlTag(buildDocx('Bonjour {{@VAR}}'))).toThrow();
  });
  it('ne signale pas {{VAR}}', () => {
    expect(docxHasRawXmlTag(buildDocx('Bonjour {{VAR}}'))).toBe(false);
  });
});

describe('listRawXmlTemplates', () => {
  it('liste par agence les seuls modèles à balise brute, sans contenu, sans écriture', async () => {
    prismaMock.documentTemplate.findMany.mockResolvedValue([
      { id: 't1', tenant_id: 'ag-1', name: 'Bail brut', stored_filename: 'a.docx', storage_path: 'p' },
      { id: 't2', tenant_id: 'ag-1', name: 'Bail sain', stored_filename: 'b.docx', storage_path: 'p' },
      { id: 't3', tenant_id: 'ag-2', name: 'Absent', stored_filename: 'c.docx', storage_path: 'p' }
    ]);
    const files: Record<string, Buffer | null> = {
      'a.docx': buildDocx('{{@X}}'),
      'b.docx': buildDocx('{{X}}'),
      'c.docx': null
    };
    const read = jest.fn(async (tpl: { stored_filename: string }) => files[tpl.stored_filename]);
    const inventory = await listRawXmlTemplates(prismaMock, read);

    expect(inventory.scanned).toBe(3);
    expect(inventory.found).toEqual([{ tenantId: 'ag-1', templateId: 't1', name: 'Bail brut' }]);
    expect(inventory.unreadable).toEqual([{ tenantId: 'ag-2', templateId: 't3' }]);
    const report = formatReport(inventory).join('\n');
    expect(report).toContain('ag-1');
    expect(report).toContain('t1');
    expect(report).toContain('Bail brut');
    expect(report).not.toContain('Bail sain');
    expect(Object.keys(prismaMock.documentTemplate)).toEqual(['findMany']);
  });

  it('un modèle dont la compilation échoue est rangé dans unreadable et le parcours continue', async () => {
    prismaMock.documentTemplate.findMany.mockResolvedValue([
      { id: 'm1', tenant_id: 'ag-1', name: 'Balise mal placée', stored_filename: 'x.docx', storage_path: 'p' },
      { id: 'm2', tenant_id: 'ag-1', name: 'Corrompu', stored_filename: 'y.docx', storage_path: 'p' },
      { id: 'm3', tenant_id: 'ag-2', name: 'Bail brut', stored_filename: 'z.docx', storage_path: 'p' }
    ]);
    const files: Record<string, Buffer> = {
      'x.docx': buildDocx('Bonjour {{@VAR}}'),
      'y.docx': Buffer.from('ceci n’est pas un zip'),
      'z.docx': buildDocx('{{@X}}')
    };
    const read = jest.fn(async (tpl: { stored_filename: string }) => files[tpl.stored_filename]);
    const inventory = await listRawXmlTemplates(prismaMock, read);

    expect(inventory.scanned).toBe(3);
    expect(inventory.unreadable).toEqual([
      { tenantId: 'ag-1', templateId: 'm1' },
      { tenantId: 'ag-1', templateId: 'm2' }
    ]);
    expect(inventory.found).toEqual([{ tenantId: 'ag-2', templateId: 'm3', name: 'Bail brut' }]);
    const report = formatReport(inventory).join('\n');
    expect(report).not.toContain('Bonjour');
    expect(report).not.toContain('Multi error');
  });
});
