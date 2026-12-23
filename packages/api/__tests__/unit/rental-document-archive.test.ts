/** Archive ZIP de documents locatifs + gardes du routeur (ordre, permissions, limiteurs). */
import express from 'express';
import request from 'supertest';
import yauzl from 'yauzl';

const findMany = jest.fn();
jest.mock('../../src/utils/database', () => ({
  prisma: { rentalDocument: { findMany: (...a: any[]) => findMany(...a) } }
}));
const getDocumentFile = jest.fn();
jest.mock('../../src/services/document-generation-service', () => ({
  getDocumentFile: (...a: any[]) => getDocumentFile(...a)
}));

import { downloadDocumentsArchiveHandler } from '../../src/controllers/rental-document-archive-controller';
import { NotFoundError, errorHandler } from '../../src/middleware/error-middleware';
import {
  archiveExtension,
  sanitizeArchiveName,
  uniqueArchiveNames
} from '../../src/services/rental-document-archive-service';

const TENANT = 'ctx-tenant';
const D1 = '11111111-1111-4111-8111-111111111111';
const D2 = '22222222-2222-4222-8222-222222222222';
const D3 = '33333333-3333-4333-8333-333333333333';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).tenantContext = { tenantId: TENANT };
    next();
  });
  app.post('/tenants/:tenantId/rental/documents/archive', downloadDocumentsArchiveHandler);
  app.use(errorHandler);
  return app;
}

const binary = (res: any, cb: (e: Error | null, b?: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

function unzip(buffer: Buffer): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(err);
      const files: Record<string, string> = {};
      zip.on('entry', entry =>
        zip.openReadStream(entry, (e, stream) => {
          if (e || !stream) return reject(e);
          const chunks: Buffer[] = [];
          stream.on('data', c => chunks.push(c));
          stream.on('end', () => {
            files[entry.fileName] = Buffer.concat(chunks).toString();
            zip.readEntry();
          });
        })
      );
      zip.on('end', () => resolve(files));
      zip.readEntry();
    });
  });
}

const post = (body: any) =>
  request(buildApp()).post('/tenants/URL/rental/documents/archive').buffer(true).parse(binary).send(body);

beforeEach(() => jest.resetAllMocks());

describe('POST /documents/archive', () => {
  it('zip lisible, noms uniques et nettoyés, entêtes', async () => {
    findMany.mockResolvedValue([
      { id: D1, document_number: 'Q-2026-001' },
      { id: D2, document_number: 'Q-2026-001' },
      { id: D3, document_number: null }
    ]);
    getDocumentFile.mockImplementation(async (_t: string, id: string) => Buffer.from(`contenu-${id}`));

    const res = await post({ documentIds: [D1, D2, D3] });

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/zip/);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename="quittances-\d{4}-\d{2}-\d{2}\.zip"$/);
    const files = await unzip(res.body as Buffer);
    expect(files).toEqual({
      'Q-2026-001.docx': `contenu-${D1}`,
      'Q-2026-001-2.docx': `contenu-${D2}`,
      [`document_${D3}.docx`]: `contenu-${D3}`
    });
    expect(getDocumentFile).toHaveBeenCalledWith(TENANT, D1);
  });

  it('filtre tenant_id et ids distincts dans la requête', async () => {
    findMany.mockResolvedValue([{ id: D1, document_number: 'A' }]);
    getDocumentFile.mockResolvedValue(Buffer.from('x'));
    await post({ documentIds: [D1] });
    expect(findMany).toHaveBeenCalledWith({
      where: { id: { in: [D1] }, tenant_id: TENANT, status: { not: 'VOID' } },
      select: { id: true, document_number: true, file_path: true, mime_type: true }
    });
  });

  it('un document VOID parmi d’autres : 404 global, aucun octet, aucun fichier lu', async () => {
    // La base exclut D2 (VOID) : seuls D1 et D3 reviennent.
    findMany.mockResolvedValue([
      { id: D1, document_number: 'A' },
      { id: D3, document_number: 'C' }
    ]);
    const res = await post({ documentIds: [D1, D2, D3] });
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).not.toMatch(/zip/);
    expect((res.body as Buffer).toString()).toContain('Document introuvable.');
    expect(findMany.mock.calls[0][0].where).toEqual({
      id: { in: [D1, D2, D3] },
      tenant_id: TENANT,
      status: { not: 'VOID' }
    });
    expect(getDocumentFile).not.toHaveBeenCalled();
  });

  it('404 global si un identifiant est inconnu ou étranger : aucun octet, aucun fichier lu', async () => {
    findMany.mockResolvedValue([{ id: D1, document_number: 'A' }]);
    const res = await post({ documentIds: [D1, D2] });
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).not.toMatch(/zip/);
    expect(getDocumentFile).not.toHaveBeenCalled();
  });

  it('une erreur de lecture donne une erreur typée, sans archive partielle', async () => {
    findMany.mockResolvedValue([
      { id: D1, document_number: 'A' },
      { id: D2, document_number: 'B' }
    ]);
    getDocumentFile
      .mockResolvedValueOnce(Buffer.from('ok'))
      .mockRejectedValueOnce(new NotFoundError('Fichier du document introuvable.'));
    const res = await post({ documentIds: [D1, D2] });
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).not.toMatch(/zip/);
  });

  const many = Array.from({ length: 51 }, (_v, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
  it.each([
    ['vide', { documentIds: [] }],
    ['plus de 50', { documentIds: many }],
    ['doublon', { documentIds: [D1, D1] }],
    ['non guid', { documentIds: ['x'] }],
    ['clé inconnue', { documentIds: [D1], a: 1 }],
    ['corps vide', {}]
  ])('400 : %s', async (_n, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe('extension des fichiers', () => {
  it('docx et pdf selon file_path, sans exposer le chemin', async () => {
    findMany.mockResolvedValue([
      { id: D1, document_number: 'Q1', file_path: '/secret/dir/tenant/q1.DOCX', mime_type: null },
      { id: D2, document_number: 'Bail', file_path: 'C:\\private\\bail.pdf', mime_type: 'application/pdf' }
    ]);
    getDocumentFile.mockImplementation(async (_t: string, id: string) => Buffer.from(`c-${id}`));
    const res = await post({ documentIds: [D1, D2] });
    const files = await unzip(res.body as Buffer);
    expect(Object.keys(files).sort()).toEqual(['Bail.pdf', 'Q1.docx']);
    expect(Object.keys(files).join('|')).not.toMatch(/secret|private|tenant|[\\/]/);
  });

  it('repli sur mime_type quand file_path est inexploitable', () => {
    expect(archiveExtension({ file_path: '/x/y/fichier', mime_type: 'application/pdf' })).toBe('pdf');
    expect(archiveExtension({ file_path: '/x.y/fichier', mime_type: 'image/jpeg' })).toBe('jpg');
    expect(archiveExtension({ file_path: 'a.tropdelongue1', mime_type: 'image/png' })).toBe('png');
    expect(archiveExtension({ file_path: 'a.b c', mime_type: 'application/pdf; charset=x' })).toBe('pdf');
    expect(archiveExtension({ file_path: null, mime_type: null })).toBe('docx');
    expect(archiveExtension({ file_path: null, mime_type: 'inconnu/type' })).toBe('docx');
  });

  it('collision même base et même extension : -2 ; extensions différentes : pas de suffixe', () => {
    expect(uniqueArchiveNames(['A', 'a', 'A'], ['docx', 'docx', 'pdf'])).toEqual(['A.docx', 'a-2.docx', 'A.pdf']);
  });
});

describe('noms de fichiers', () => {
  it('nettoie séparateurs et ..', () => {
    expect(sanitizeArchiveName('../../etc/passwd')).not.toMatch(/[\\/]|\.\./);
    expect(sanitizeArchiveName('a\\b:c')).toBe('a_b_c');
    expect(sanitizeArchiveName('..')).toBe('_');
  });
  it('suffixe -2, -3', () => {
    expect(uniqueArchiveNames(['a', 'a', 'a', 'b'])).toEqual(['a.docx', 'a-2.docx', 'a-3.docx', 'b.docx']);
  });
});

describe('routes/rental-routes.ts : gardes', () => {
  it('permissions, limiteurs et ordre des routes de quittance', () => {
    jest.isolateModules(() => {
      const named = (name: string) => Object.defineProperty(function guard() {}, 'name', { value: name });
      jest.doMock(
        '../../src/middleware/rental-rbac-middleware',
        () => new Proxy({}, { get: (_t, key: string) => named(`perm:${key}`) })
      );
      jest.doMock('../../src/middleware/rate-limit-middleware', () => ({
        documentGenerateRateLimiter: named('limiter:generate'),
        receiptBatchTenantRateLimiter: named('limiter:batch-tenant'),
        receiptBatchRateLimiter: named('limiter:batch'),
        receiptArchiveRateLimiter: named('limiter:archive')
      }));
      jest.doMock('../../src/middleware/auth-middleware', () => ({ authenticate: function authenticate() {} }));
      jest.doMock('../../src/middleware/tenant-middleware', () => ({
        requireTenantAccess: function requireTenantAccess() {}
      }));
      jest.doMock('../../src/middleware/tenant-isolation-middleware', () => ({
        enforceTenantIsolation: function enforceTenantIsolation() {}
      }));
      const router = require('../../src/routes/rental-routes').default;
      const guards = (method: string, path: string): string[] => {
        const layer = router.stack.find((l: any) => l.route && l.route.path === path && l.route.methods[method]);
        expect(layer).toBeDefined();
        return layer.route.stack.map((s: any) => s.handle.name).slice(0, -1);
      };
      const P = '/:tenantId/rental/payments';
      expect(guards('post', `${P}/:paymentId/receipt`)).toEqual(['perm:requireDocumentsGenerate', 'limiter:generate']);
      expect(guards('post', `${P}/receipts/batch`)).toEqual([
        'perm:requireDocumentsGenerate',
        'limiter:batch',
        'limiter:batch-tenant'
      ]);
      expect(guards('post', '/:tenantId/rental/documents/archive')).toEqual([
        'perm:requireDocumentsView',
        'limiter:archive'
      ]);
      const paths = router.stack.filter((l: any) => l.route).map((l: any) => l.route.path);
      expect(paths.indexOf(`${P}/receipts/batch`)).toBeLessThan(paths.indexOf(`${P}/:paymentId`));
    });
  }, 120000);
});

describe('streamZip : client coupé et erreur d’archiver', () => {
  function load() {
    const { EventEmitter } = require('events');
    const zip: any = new EventEmitter();
    zip.pipe = jest.fn();
    zip.append = jest.fn();
    zip.finalize = jest.fn();
    zip.abort = jest.fn();
    zip.unpipe = jest.fn();
    let streamZip: any;
    jest.isolateModules(() => {
      jest.doMock('archiver', () => () => zip);
      streamZip = require('../../src/services/rental-document-archive-service').streamZip;
    });
    const res: any = new EventEmitter();
    res.status = jest.fn();
    res.setHeader = jest.fn();
    res.removeHeader = jest.fn();
    res.destroy = jest.fn();
    res.headersSent = false;
    return { zip, res, streamZip };
  }

  it('close avant finish : zip.abort() et la promesse se résout', async () => {
    const { zip, res, streamZip } = load();
    const p = streamZip(res, [{ name: 'a.docx', buffer: Buffer.from('x') }], 'q.zip');
    res.emit('close');
    await expect(p).resolves.toBeUndefined();
    expect(zip.abort).toHaveBeenCalledTimes(1);
  });

  it('finish puis close : pas d’abort', async () => {
    const { zip, res, streamZip } = load();
    const p = streamZip(res, [], 'q.zip');
    res.emit('finish');
    res.emit('close');
    await expect(p).resolves.toBeUndefined();
    expect(zip.abort).not.toHaveBeenCalled();
  });

  it('erreur après envoi des en-têtes : res.destroy(err), pas de rejet', async () => {
    const { zip, res, streamZip } = load();
    const p = streamZip(res, [], 'q.zip');
    const err = new Error('boom');
    res.headersSent = true;
    zip.emit('error', err);
    zip.emit('error', new Error('encore'));
    await expect(p).resolves.toBeUndefined();
    expect(res.destroy).toHaveBeenCalledTimes(1);
    expect(res.destroy).toHaveBeenCalledWith(err);
    expect(zip.abort).toHaveBeenCalled();
  });

  it('erreur avant les en-têtes : rejet, une seule fois', async () => {
    const { zip, res, streamZip } = load();
    const p = streamZip(res, [], 'q.zip');
    const err = new Error('boom');
    zip.emit('error', err);
    res.emit('close');
    await expect(p).rejects.toBe(err);
    expect(res.destroy).not.toHaveBeenCalled();
    expect(zip.unpipe).toHaveBeenCalledWith(res);
    expect(zip.abort).toHaveBeenCalled();
  });
});
