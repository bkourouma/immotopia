import * as path from 'path';

const access = jest.fn();
jest.mock('fs/promises', () => ({ access: (...a: unknown[]) => access(...a) }));
jest.mock('../../src/utils/assets-paths', () => ({
  getTemplatesWriteDir: () => '/write',
  getShippedTemplatesDir: () => '/shipped'
}));

import { findReadableTemplatePath, getTemplateFileCandidates } from '../../src/utils/template-file-paths';

const globalTemplate = { tenant_id: null, stored_filename: 'a.docx', storage_path: 'D:\\ImmoTopia-main\\a.docx' };

describe('template-file-paths', () => {
  it('liste le chemin enregistré, puis le volume, puis les modèles livrés', () => {
    expect(getTemplateFileCandidates(globalTemplate)).toEqual([
      'D:\\ImmoTopia-main\\a.docx',
      path.join('/write', 'default', 'a.docx'),
      path.join('/shipped', 'default', 'a.docx')
    ]);
  });

  it("un modèle d'agence se cherche sous tenants/<id>", () => {
    const [write] = getTemplateFileCandidates({ ...globalTemplate, tenant_id: 't1', storage_path: '' });
    expect(write).toBe(path.join('/write', 'tenants', 't1', 'a.docx'));
  });

  it('retourne le premier emplacement lisible', async () => {
    access.mockReset();
    access.mockRejectedValueOnce(new Error('ENOENT')).mockResolvedValueOnce(undefined);
    expect(await findReadableTemplatePath(globalTemplate)).toBe(path.join('/write', 'default', 'a.docx'));
  });

  it('retourne null si aucun emplacement ne répond', async () => {
    access.mockReset();
    access.mockRejectedValue(new Error('ENOENT'));
    expect(await findReadableTemplatePath(globalTemplate)).toBeNull();
  });

  it('un nom de fichier portant un dossier ne produit aucun chemin reconstruit', () => {
    const candidates = getTemplateFileCandidates({
      tenant_id: null,
      stored_filename: '../../etc/passwd',
      storage_path: null
    });
    expect(candidates).toEqual([]);
  });
});
