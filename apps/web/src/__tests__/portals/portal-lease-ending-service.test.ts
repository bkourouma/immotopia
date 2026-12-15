import { describe, it, expect, vi, beforeEach } from 'vitest';

/** Service des portails, fin de bail : nom de fichier lu de Content-Disposition (spec 053). */

const get = vi.hoisted(() => vi.fn());

vi.mock('../../utils/api-client', () => ({
  default: { get: (...a: unknown[]) => get(...a), post: vi.fn() },
  FILE_DOWNLOAD_TIMEOUT_MS: 1000
}));

import {
  downloadOwnerLeaseEndingDocument,
  downloadTenantLeaseEndingDocument
} from '../../services/portal-lease-ending-service';

beforeEach(() => get.mockReset());

describe('portal-lease-ending-service : téléchargement', () => {
  it('lit le nom de fichier de Content-Disposition (filename* d’abord)', async () => {
    const blob = new Blob(['x']);
    get.mockResolvedValue({
      data: blob,
      headers: { 'content-disposition': 'attachment; filename="a.pdf"; filename*=UTF-8\'\'accus%C3%A9.pdf' }
    });
    const result = await downloadTenantLeaseEndingDocument('d1');
    expect(result.filename).toBe('accusé.pdf');
    expect(result.blob).toBe(blob);
    expect(get).toHaveBeenCalledWith('/portal/tenant/lease-ending/documents/d1/download', expect.anything());
  });

  it('renvoie un nom nul sans en-tête, pour laisser le repli à l’appelant', async () => {
    get.mockResolvedValue({ data: new Blob(['x']), headers: {} });
    const result = await downloadOwnerLeaseEndingDocument('d2');
    expect(result.filename).toBeNull();
    expect(get).toHaveBeenCalledWith('/portal/owner/lease-ending/documents/d2/download', expect.anything());
  });
});

describe('portail propriétaire : plus de copie locale de saveBlob', () => {
  it('le fichier owner/saveBlob.ts n’existe plus', () => {
    const files = import.meta.glob('../../components/portals/lease-endings/owner/saveBlob.ts');
    expect(Object.keys(files)).toHaveLength(0);
  });
});
