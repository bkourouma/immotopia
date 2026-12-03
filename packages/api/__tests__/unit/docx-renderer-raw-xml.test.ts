/** Audit A4-V2 : une valeur de variable ou une balise `{{@VAR}}` ne doit jamais injecter de XML brut. */
import PizZip from 'pizzip';
import { BadRequestError } from '../../src/middleware/error-middleware';
import { renderDocxBuffer } from '../../src/services/docx-renderer';

const XML = '</w:t></w:r><w:r><w:t>INJECTE</w:t></w:r><w:r><w:t>';

/** Un paragraphe par entrée : requis pour une boucle (`paragraphLoop`) et une balise brute valides. */
function buildDocx(bodyText: string | string[]): Buffer {
  const paragraphs = (Array.isArray(bodyText) ? bodyText : [bodyText])
    .map(text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`)
    .join('');
  const zip = new PizZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs}</w:body></w:document>`
  );
  return zip.generate({ type: 'nodebuffer' });
}

function documentXml(buf: Buffer): string {
  return new PizZip(buf).file('word/document.xml')!.asText();
}

describe('rendu DOCX : XML brut', () => {
  it('{{VAR}} : une valeur contenant du XML est échappée', () => {
    const xml = documentXml(renderDocxBuffer(buildDocx('{{VAR}}'), { VAR: XML }));
    expect(xml).not.toContain('<w:t>INJECTE</w:t>');
    expect(xml).toContain('&lt;/w:t&gt;');
  });

  it('{{@VAR}} : modèle refusé (BadRequestError), rien n’est injecté', () => {
    expect(() => renderDocxBuffer(buildDocx('{{@VAR}}'), { VAR: XML })).toThrow(BadRequestError);
  });

  it('{{@VAR}} dans une boucle (modèle valide pour docxtemplater) : refusé aussi', () => {
    const template = buildDocx(['{{#L}}', '{{@VAR}}', '{{/L}}']);
    expect(() => renderDocxBuffer(template, { L: [{ VAR: XML }] })).toThrow(BadRequestError);
  });
});
