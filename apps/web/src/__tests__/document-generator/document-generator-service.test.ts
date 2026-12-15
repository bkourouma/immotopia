import { describe, it, expect, vi, beforeEach } from 'vitest';
import apiClient from '../../utils/api-client';
import {
  downloadGeneratedDocument,
  generateDocument,
  getCatalog,
  listHistory,
  prefill,
  searchEntities,
  voidGeneratedDocument
} from '../../services/document-generator-service';

/**
 * Contrat du service : chemins `/tenants/:tenantId/document-generator/...`, verbes,
 * lecture tolérante de l'enveloppe `{ success, data }` et de la liste paginée.
 * Seul `apiClient` est simulé.
 */
vi.mock('../../utils/api-client', () => ({
  __esModule: true,
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() }
}));

const api = apiClient as unknown as {
  get: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
};

beforeEach(() => vi.clearAllMocks());

describe('document-generator-service', () => {
  it('getCatalog lit le catalogue, avec ou sans enveloppe', async () => {
    const catalog = { categories: [{ key: 'locatif', label: 'Locatif', count: 1 }], types: [] };
    api.get.mockResolvedValueOnce({ data: catalog });
    expect(await getCatalog('t1')).toEqual(catalog);
    expect(api.get).toHaveBeenCalledWith('/tenants/t1/document-generator/catalog');

    api.get.mockResolvedValueOnce({ data: { success: true, data: catalog } });
    expect(await getCatalog('t1')).toEqual(catalog);
  });

  it('searchEntities transmet la recherche et les filtres, sans valeur vide', async () => {
    api.get.mockResolvedValue({ data: { items: [{ id: 'l1', label: 'BAIL-1' }] } });
    const items = await searchEntities('t1', 'lease', { search: '', propertyId: 'p1', limit: 20 });
    expect(items).toEqual([{ id: 'l1', label: 'BAIL-1' }]);
    expect(api.get).toHaveBeenCalledWith(
      '/tenants/t1/document-generator/entities/lease',
      expect.objectContaining({ params: { propertyId: 'p1', limit: 20 } })
    );
  });

  it('prefill poste le type et les entités choisies', async () => {
    api.post.mockResolvedValue({ data: { values: { rent: 250000 }, summary: [{ label: 'Bien', value: 'Villa' }] } });
    const result = await prefill('t1', 'lease-habitation', { property: 'p1' });
    expect(api.post).toHaveBeenCalledWith('/tenants/t1/document-generator/prefill', {
      typeKey: 'lease-habitation',
      entities: { property: 'p1' }
    });
    expect(result.values).toEqual({ rent: 250000 });
  });

  it('generateDocument retire un titre vide', async () => {
    api.post.mockResolvedValue({
      data: { id: 'g1', number: 'DOC-1', title: 'Bail', format: 'pdf', downloadUrl: '/x' }
    });
    await generateDocument('t1', { typeKey: 'k', entities: {}, values: {}, format: 'pdf', title: '  ' });
    expect(api.post.mock.calls[0][1]).not.toHaveProperty('title');
  });

  it("listHistory normalise la liste (auteur, bien, statut) et lit la pagination de l'API", async () => {
    api.get.mockResolvedValue({
      data: {
        success: true,
        data: [
          {
            id: 'g1',
            number: 'DOC-1',
            typeKey: 'k',
            title: 'Bail',
            format: 'docx',
            status: 'VOID',
            property: { title: 'Villa' },
            createdAt: '2026-12-01T10:00:00Z',
            createdBy: { id: 'u1', fullName: 'Awa Koné' }
          }
        ],
        pagination: { total: 31, page: 2, limit: 10 }
      }
    });
    const page = await listHistory('t1', { page: 2, pageSize: 10 });
    expect(page).toMatchObject({ total: 31, page: 2, pageSize: 10 });
    expect(page.items[0]).toMatchObject({
      status: 'VOID',
      format: 'docx',
      propertyLabel: 'Villa',
      createdByName: 'Awa Koné'
    });
  });

  it('listHistory : canVoid vrai seulement si strictement true, propertyLabel vide -> null', async () => {
    const base = { typeKey: 'k', createdAt: '2026-12-01T10:00:00Z' };
    api.get.mockResolvedValue({
      data: [
        { ...base, id: 'a', canVoid: true, propertyLabel: 'Villa Cocody' },
        { ...base, id: 'b', canVoid: false, propertyLabel: '' },
        { ...base, id: 'c', propertyLabel: '   ' },
        { ...base, id: 'd', canVoid: 'true', propertyLabel: null },
        { ...base, id: 'e', canVoid: 1 }
      ]
    });
    const { items } = await listHistory('t1');
    expect(items.map(i => i.canVoid)).toEqual([true, false, false, false, false]);
    expect(items.map(i => i.propertyLabel)).toEqual(['Villa Cocody', null, null, null, null]);
  });

  it('downloadGeneratedDocument lit le fichier en blob et son nom', async () => {
    const blob = new Blob(['x']);
    api.get.mockResolvedValue({ data: blob, headers: { 'content-disposition': 'attachment; filename="bail.pdf"' } });
    const file = await downloadGeneratedDocument('t1', 'g1', 'repli.pdf');
    expect(api.get).toHaveBeenCalledWith('/tenants/t1/document-generator/history/g1/download', {
      responseType: 'blob'
    });
    expect(file).toEqual({ blob, filename: 'bail.pdf' });
  });

  it("voidGeneratedDocument appelle DELETE sur l'historique", async () => {
    api.delete.mockResolvedValue({});
    await voidGeneratedDocument('t1', 'g1');
    expect(api.delete).toHaveBeenCalledWith('/tenants/t1/document-generator/history/g1');
  });
});
