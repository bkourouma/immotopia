const mockPrisma = {
  documentTemplate: { findFirst: jest.fn(), count: jest.fn() }
};
jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));
const mockEnsure = jest.fn();
jest.mock('../../src/services/default-document-templates-seeding', () => ({
  ensureTenantDefaultDocumentTemplates: (...a: unknown[]) => mockEnsure(...a)
}));

// Le fichier .docx est reputé present : ce test porte sur le filet, pas sur le disque.
jest.mock('../../src/utils/template-file-paths', () => ({
  findReadableTemplatePath: jest.fn().mockResolvedValue('/modeles/x.docx')
}));

import { resolveTemplate } from '../../src/services/document-template-service';

describe('resolveTemplate : filet de securite', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.documentTemplate.findFirst.mockResolvedValue(null);
  });

  it("provisionne puis relance une fois quand l'agence n'a jamais eu de modele de ce type", async () => {
    mockPrisma.documentTemplate.count.mockResolvedValue(0);
    mockEnsure.mockImplementation(async () => {
      mockPrisma.documentTemplate.findFirst.mockResolvedValue({ id: 'new', tenant_id: 't1' });
    });

    const tpl = await resolveTemplate('t1', 'RENT_RECEIPT' as never);

    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(mockEnsure).toHaveBeenCalledWith('t1');
    expect(tpl).toEqual({ id: 'new', tenant_id: 't1' });
  });

  it('ne boucle pas : si l ensure ne produit rien, erreur apres un seul appel', async () => {
    mockPrisma.documentTemplate.count.mockResolvedValue(0);
    mockEnsure.mockResolvedValue({ created: [], skipped: [], errors: ['RENT_RECEIPT'] });

    await expect(resolveTemplate('t1', 'RENT_RECEIPT' as never)).rejects.toThrow(/Aucun modèle utilisable/);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
  });

  it("ne declenche rien quand l'agence a (ou a eu) des lignes de ce type", async () => {
    mockPrisma.documentTemplate.count.mockResolvedValue(2);

    await expect(resolveTemplate('t1', 'RENT_RECEIPT' as never)).rejects.toThrow(/Aucun modèle utilisable/);
    expect(mockEnsure).not.toHaveBeenCalled();
  });

  it('ne declenche rien sans tenantId', async () => {
    await expect(resolveTemplate(null, 'RENT_RECEIPT' as never)).rejects.toThrow(/Aucun modèle utilisable/);
    expect(mockEnsure).not.toHaveBeenCalled();
  });
});
