/**
 * `DOCUMENT_REF_SELECT` : source unique de la forme publique d'une pièce
 * (`DocumentRef`, contracts.md §0). Trois consommateurs la réutilisent par
 * spread au lieu d'une copie locale ; ce test échoue si une copie réapparaît.
 */
import * as path from 'path';
import { readFileSync } from 'fs';

jest.mock('../../src/utils/database', () => ({ prisma: {} }));

jest.mock('../../src/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

import { DOCUMENT_REF_SELECT } from '../../src/lib/lease-endings/attachments';

const SRC = path.resolve(__dirname, '../../src');
const read = (relative: string) => readFileSync(path.resolve(SRC, relative), 'utf8');

const DOCUMENT_REF_KEYS = [
  'id',
  'origin',
  'generated_doc_type',
  'category',
  'title',
  'document_number',
  'document_date',
  'issued_at',
  'mime_type',
  'size_bytes',
  'original_filename',
  'file_hash',
  'visible_to_tenant',
  'visible_to_owner',
  'created_at',
  'createdBy'
];

const CONSUMERS = [
  'services/legal-cases-service.ts',
  'lib/lease-endings/exit/exit-dto.ts',
  'services/lease-notices-service.ts'
];

describe('DOCUMENT_REF_SELECT', () => {
  it('est exporté et contient les clés de DocumentRef', () => {
    expect(Object.keys(DOCUMENT_REF_SELECT).sort()).toEqual([...DOCUMENT_REF_KEYS].sort());
    expect(DOCUMENT_REF_SELECT.createdBy).toEqual({ select: { id: true, fullName: true } });
  });

  it('ne contient aucun champ de chemin disque', () => {
    const keys = Object.keys(DOCUMENT_REF_SELECT);
    expect(keys).not.toContain('file_path');
    expect(keys).not.toContain('file_url');
  });
});

describe('consommateurs de DOCUMENT_REF_SELECT', () => {
  it.each(CONSUMERS)('%s importe DOCUMENT_REF_SELECT et le déploie par spread', file => {
    const source = read(file);
    expect(source).toMatch(/import\s*\{[^}]*\bDOCUMENT_REF_SELECT\b[^}]*\}\s*from\s*'[^']*attachments'/);
    expect(source).toMatch(/\.\.\.DOCUMENT_REF_SELECT/);
  });

  it.each(CONSUMERS)('%s ne recopie plus la liste en dur (original_filename: true)', file => {
    expect(read(file)).not.toMatch(/original_filename:\s*true/);
  });
});
