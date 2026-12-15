/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Pièces déposées d'un bail — spec 053, contracts.md §5.1, critère 10.
 *
 * Pile HTTP réelle (routeur, multer `uploadDocument`, contrôleur, service,
 * `assertUploadMatchesDeclaredType`, `private-files`, gestionnaire d'erreurs),
 * fichiers réels dans un dossier temporaire (`UPLOADS_DIR`). Sont remplacés :
 * la session (`x-test-user`), le contexte d'agence et le droit de route
 * (table de droits ci-dessous), `hasPermission`, `assertLeaseWritable` et la
 * base, une petite base en mémoire qui applique réellement les filtres `where`
 * (agence, bail, statut, contentieux) : une ligne d'une autre agence n'est pas
 * « simulée absente », elle est filtrée.
 *
 * Agence A : bail LEASE_A (congé, sortie et son étape, dossier contentieux et
 *            son étape, échéanciers), bail LEASE_A2, bail clos LEASE_CLOSED ;
 *            documents générés GEN_A et GEN_LEGAL (contentieux), pièce déposée
 *            UP_LEGAL (contentieux), pièce annulée UP_VOID.
 * Agence B : bail LEASE_B, congé NOTICE_B, dossier LEGAL_B, document DOC_B.
 */
import * as os from 'os';
import * as path from 'path';
import { promises as fs, readFileSync } from 'fs';
import { createHash, randomUUID } from 'crypto';

const UPLOADS_ROOT = path.join(os.tmpdir(), `lease-attachments-test-${process.pid}`);
process.env.UPLOADS_DIR = UPLOADS_ROOT;

// ---------------------------------------------------------------------------
// Base en mémoire
// ---------------------------------------------------------------------------

type Row = Record<string, any>;

function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, cond] of Object.entries(where ?? {})) {
    if (key === 'AND') {
      if (!(cond as Row[]).every(sub => matches(row, sub))) return false;
      continue;
    }
    if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('notIn' in cond && (cond.notIn as unknown[]).includes(row[key])) return false;
      if ('in' in cond && !(cond.in as unknown[]).includes(row[key])) return false;
      continue;
    }
    if ((row[key] ?? null) !== cond) return false;
  }
  return true;
}

const mockDb: Record<string, Row[]> = {};

function project(row: Row, select: Row | undefined): Row {
  if (!select) return { ...row };
  const out: Row = {};
  for (const [key, wanted] of Object.entries(select)) {
    if (!wanted) continue;
    if (key === 'createdBy') {
      const user = mockDb.users.find(u => u.id === row.created_by_user_id);
      out.createdBy = user ? project(user, (wanted as Row).select) : null;
    } else {
      out[key] = row[key];
    }
  }
  return out;
}

function delegate(table: string) {
  const rows = () => mockDb[table];
  return {
    findFirst: jest.fn(async (args: Row = {}) => {
      const row = rows().find(r => matches(r, args.where));
      return row ? project(row, args.select) : null;
    }),
    findMany: jest.fn(async (args: Row = {}) => {
      const found = rows()
        .filter(r => matches(r, args.where))
        .sort((a, b) => b.created_at.getTime() - a.created_at.getTime() || (a.id < b.id ? 1 : -1));
      const start = args.skip ?? 0;
      return found.slice(start, start + (args.take ?? found.length)).map(r => project(r, args.select));
    }),
    count: jest.fn(async (args: Row = {}) => rows().filter(r => matches(r, args.where)).length),
    create: jest.fn(async (args: Row) => {
      const row = {
        id: randomUUID(),
        created_at: new Date(),
        issued_at: null,
        generated_doc_type: null,
        file_path: null,
        legal_case_id: null,
        notice_id: null,
        exit_id: null,
        ...args.data
      };
      rows().push(row);
      return project(row, args.select);
    }),
    update: jest.fn(async (args: Row) => {
      const row = rows().find(r => matches(r, args.where));
      if (!row) throw Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
      Object.assign(row, args.data);
      return project(row, args.select);
    })
  };
}

const mockPrisma: any = {
  rentalLease: delegate('leases'),
  leaseNotice: delegate('notices'),
  leaseExit: delegate('exits'),
  leaseExitStep: delegate('exitSteps'),
  legalCase: delegate('legalCases'),
  legalCaseStep: delegate('legalCaseSteps'),
  rentalPaymentPlan: delegate('paymentPlans'),
  rentalDocument: delegate('documents'),
  $transaction: jest.fn(async (work: (tx: any) => Promise<unknown>) => work(mockPrisma))
};

// ---------------------------------------------------------------------------
// Session, agence, droits
// ---------------------------------------------------------------------------

const USERS: Record<string, { tenantId: string; fullName: string; permissions: string[] }> = {
  // Gestionnaire complet de l'agence A.
  'user-mariam': {
    tenantId: 'tenant-a',
    fullName: 'Mariam Koné',
    permissions: [
      'RENTAL_DOCUMENTS_VIEW',
      'RENTAL_DOCUMENTS_EDIT',
      'RENTAL_LEASES_EDIT',
      'RENTAL_LITIGATION_VIEW',
      'RENTAL_LITIGATION_MANAGE'
    ]
  },
  // Documents seulement : ni baux, ni contentieux.
  'user-ibrahim': {
    tenantId: 'tenant-a',
    fullName: 'Ibrahim Traoré',
    permissions: ['RENTAL_DOCUMENTS_VIEW', 'RENTAL_DOCUMENTS_EDIT']
  },
  // Contentieux en lecture seulement.
  'user-awa': {
    tenantId: 'tenant-a',
    fullName: 'Awa Diallo',
    permissions: ['RENTAL_DOCUMENTS_VIEW', 'RENTAL_DOCUMENTS_EDIT', 'RENTAL_LEASES_EDIT', 'RENTAL_LITIGATION_VIEW']
  },
  'user-fanta': {
    tenantId: 'tenant-b',
    fullName: 'Fanta Camara',
    permissions: ['RENTAL_DOCUMENTS_VIEW', 'RENTAL_DOCUMENTS_EDIT', 'RENTAL_LITIGATION_VIEW']
  }
};

jest.mock('../../src/utils/database', () => ({ prisma: mockPrisma }));

jest.mock('../../src/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() }
}));

jest.mock('../../src/middleware/auth-middleware', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const userId = req.headers['x-test-user'];
    if (!userId) {
      res.status(401).json({ success: false, message: 'Authentification requise.' });
      return;
    }
    req.user = { userId, globalRole: 'USER' };
    next();
  }
}));

jest.mock('../../src/middleware/tenant-middleware', () => ({
  requireTenantAccess: (req: any, res: any, next: any) => {
    const user = mockUsers()[req.user?.userId];
    if (!user || user.tenantId !== req.params.tenantId) {
      res.status(403).json({ success: false, message: 'Accès refusé à cette agence.' });
      return;
    }
    req.tenantContext = { tenantId: req.params.tenantId };
    next();
  }
}));

const mockRoutePermissionsSeen: string[] = [];
jest.mock('../../src/middleware/rbac-middleware', () => ({
  requirePermission: (key: string) => {
    mockRoutePermissionsSeen.push(key);
    return (req: any, res: any, next: any) => {
      if (!mockUsers()[req.user?.userId]?.permissions.includes(key)) {
        res.status(403).json({ success: false, message: 'Permission refusée.' });
        return;
      }
      next();
    };
  }
}));

jest.mock('../../src/services/permission-service', () => ({
  hasPermission: jest.fn(async (userId: string, key: string, tenantId?: string) => {
    const user = mockUsers()[userId];
    return Boolean(user && user.tenantId === tenantId && user.permissions.includes(key));
  })
}));

jest.mock(
  '../../src/lib/lease-endings/lease-guards',
  () => ({
    assertLeaseWritable: jest.fn(async (_client: unknown, tenantId: string, leaseId: string) => {
      const { AppError } = jest.requireActual('../../src/middleware/error-middleware');
      const lease = mockDb.leases.find(l => l.id === leaseId && l.tenant_id === tenantId);
      if (lease?.closed_at) throw new AppError('Ce bail est clos : il est en lecture seule.', 409, 'LEASE_CLOSED');
    })
  }),
  { virtual: true }
);

function mockUsers() {
  return USERS;
}

import express from 'express';
import request from 'supertest';
import leaseAttachmentsRoutes from '../../src/routes/lease-attachments-routes';
import { errorHandler } from '../../src/middleware/error-middleware';
import { uploadsAccessGuard } from '../../src/middleware/uploads-access-middleware';
import { sanitizeOriginalFilename } from '../../src/lib/lease-endings/attachments';
import * as attachmentsModule from '../../src/lib/lease-endings/attachments';
import { listLeaseAttachmentsHandler } from '../../src/controllers/lease-attachments-controller';

// Module d'un autre lot (interface figée) : relu par son mock, sans import statique.
const { assertLeaseWritable } = jest.requireMock('../../src/lib/lease-endings/lease-guards') as {
  assertLeaseWritable: jest.Mock;
};

const app = express();
app.use(express.json());
app.use('/uploads', uploadsAccessGuard, express.static(UPLOADS_ROOT));
app.use('/api', leaseAttachmentsRoutes);
app.use(errorHandler);

// ---------------------------------------------------------------------------
// Jeu de données
// ---------------------------------------------------------------------------

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const LEASE_A = id(1);
const LEASE_A2 = id(2);
const LEASE_CLOSED = id(3);
const LEASE_B = id(4);
const NOTICE_A = id(11);
const NOTICE_A2 = id(12);
const NOTICE_B = id(13);
const EXIT_A = id(21);
const EXIT_STEP_KEYS = id(22);
const LEGAL_A = id(31);
const LEGAL_STEP_A = id(32);
const LEGAL_B = id(33);
const PLAN_A = id(41);
const PLAN_LEGAL = id(42);
const GEN_A = id(51);
const GEN_LEGAL = id(52);
const UP_LEGAL = id(53);
const UP_VOID = id(54);
const DOC_B = id(55);
const GEN_MISSING = id(56);

const GENERATED_DIR = path.join(UPLOADS_ROOT, 'generated_documents', 'tenant-a', 'LEASE_END_NOTICE', '2026', '12');
const GEN_A_PATH = path.join(GENERATED_DIR, 'AVIS-2026-0001.docx');
const UP_LEGAL_URL = `/uploads/rental/lease-attachments/tenant-a/${LEASE_A}/${id(901)}.pdf`;
const GEN_CONTENT = Buffer.from('contenu-du-document-genere');
const UP_LEGAL_CONTENT = Buffer.from('%PDF-1.4\npiece contentieuse\n%%EOF');

const PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const FAKE_PDF = Buffer.from('<html><script>alert(1)</script></html>');

function doc(fields: Row): Row {
  return {
    tenant_id: 'tenant-a',
    lease_id: LEASE_A,
    type: 'OTHER',
    status: 'FINAL',
    origin: 'GENERATED',
    generated_doc_type: null,
    category: null,
    title: null,
    description: null,
    document_number: null,
    document_date: null,
    issued_at: null,
    mime_type: null,
    size_bytes: null,
    original_filename: null,
    file_hash: null,
    file_path: null,
    file_url: null,
    visible_to_tenant: true,
    visible_to_owner: true,
    notice_id: null,
    exit_id: null,
    exit_step_id: null,
    legal_case_id: null,
    legal_case_step_id: null,
    payment_plan_id: null,
    created_by_user_id: 'user-mariam',
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    ...fields
  };
}

async function seed() {
  mockDb.users = Object.entries(USERS).map(([uid, u]) => ({
    id: uid,
    fullName: u.fullName,
    passwordHash: 'jamais-renvoye'
  }));
  mockDb.leases = [
    { id: LEASE_A, tenant_id: 'tenant-a', closed_at: null },
    { id: LEASE_A2, tenant_id: 'tenant-a', closed_at: null },
    { id: LEASE_CLOSED, tenant_id: 'tenant-a', closed_at: new Date('2026-11-30T00:00:00.000Z') },
    { id: LEASE_B, tenant_id: 'tenant-b', closed_at: null }
  ];
  mockDb.notices = [
    { id: NOTICE_A, tenantId: 'tenant-a', leaseId: LEASE_A },
    { id: NOTICE_A2, tenantId: 'tenant-a', leaseId: LEASE_A2 },
    { id: NOTICE_B, tenantId: 'tenant-b', leaseId: LEASE_B }
  ];
  mockDb.exits = [{ id: EXIT_A, tenantId: 'tenant-a', leaseId: LEASE_A }];
  mockDb.exitSteps = [{ id: EXIT_STEP_KEYS, tenantId: 'tenant-a', exitId: EXIT_A, code: 'KEYS_HANDOVER' }];
  mockDb.legalCases = [
    { id: LEGAL_A, tenantId: 'tenant-a', leaseId: LEASE_A },
    { id: LEGAL_B, tenantId: 'tenant-b', leaseId: LEASE_B }
  ];
  mockDb.legalCaseSteps = [{ id: LEGAL_STEP_A, tenantId: 'tenant-a', legalCaseId: LEGAL_A, code: 'COMMAND_TO_VACATE' }];
  mockDb.paymentPlans = [
    { id: PLAN_A, tenantId: 'tenant-a', leaseId: LEASE_A, legalCaseId: null },
    { id: PLAN_LEGAL, tenantId: 'tenant-a', leaseId: LEASE_A, legalCaseId: LEGAL_A }
  ];
  mockDb.documents = [
    doc({
      id: GEN_A,
      generated_doc_type: 'LEASE_END_NOTICE',
      document_number: 'AVIS-2026-0001',
      title: "Avis d'échéance",
      issued_at: new Date('2026-12-01T10:00:00.000Z'),
      mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      file_path: GEN_A_PATH,
      created_at: new Date('2026-12-01T10:00:00.000Z')
    }),
    doc({
      id: GEN_LEGAL,
      generated_doc_type: 'PAYMENT_FORMAL_NOTICE',
      document_number: 'MED-2026-0001',
      file_path: GEN_A_PATH,
      legal_case_id: LEGAL_A,
      created_at: new Date('2026-12-02T10:00:00.000Z')
    }),
    doc({
      id: UP_LEGAL,
      origin: 'UPLOADED',
      category: 'SERVED_ACT',
      title: 'Commandement signifié',
      file_url: UP_LEGAL_URL,
      original_filename: 'commandement.pdf',
      mime_type: 'application/pdf',
      legal_case_id: LEGAL_A,
      visible_to_tenant: false,
      visible_to_owner: false,
      created_at: new Date('2026-12-03T10:00:00.000Z')
    }),
    doc({ id: UP_VOID, origin: 'UPLOADED', status: 'VOID', title: 'Pièce erronée' }),
    doc({
      id: GEN_MISSING,
      generated_doc_type: 'LEASE_END_NOTICE',
      file_path: path.join(GENERATED_DIR, 'absent.docx'),
      created_at: new Date('2026-11-01T10:00:00.000Z')
    }),
    doc({
      id: DOC_B,
      tenant_id: 'tenant-b',
      lease_id: LEASE_B,
      origin: 'UPLOADED',
      file_url: `/uploads/rental/lease-attachments/tenant-b/${LEASE_B}/${id(902)}.pdf`
    })
  ];

  await fs.rm(UPLOADS_ROOT, { recursive: true, force: true });
  await fs.mkdir(GENERATED_DIR, { recursive: true });
  await fs.writeFile(GEN_A_PATH, GEN_CONTENT);
  const upLegal = path.join(UPLOADS_ROOT, UP_LEGAL_URL.replace(/^\/uploads\//, ''));
  await fs.mkdir(path.dirname(upLegal), { recursive: true });
  await fs.writeFile(upLegal, UP_LEGAL_CONTENT);
}

beforeEach(async () => {
  jest.clearAllMocks();
  await seed();
});

afterAll(async () => {
  await fs.rm(UPLOADS_ROOT, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Aides HTTP
// ---------------------------------------------------------------------------

const base = (tenantId: string, leaseId: string) => `/api/tenants/${tenantId}/rental/leases/${leaseId}/attachments`;

function upload(
  user: string,
  payload: unknown,
  file: { content: Buffer; filename?: string; contentType?: string } | null = {
    content: PDF,
    filename: 'acte.pdf',
    contentType: 'application/pdf'
  },
  options: { tenantId?: string; leaseId?: string } = {}
) {
  let req = request(app)
    .post(base(options.tenantId ?? 'tenant-a', options.leaseId ?? LEASE_A))
    .set('x-test-user', user);
  if (payload !== undefined)
    req = req.field('payload', typeof payload === 'string' ? payload : JSON.stringify(payload));
  if (file) {
    req = req.attach('file', file.content, {
      filename: file.filename ?? 'fichier.pdf',
      contentType: file.contentType ?? 'application/pdf'
    });
  }
  return req;
}

function download(user: string, documentId: string, leaseId = LEASE_A, tenantId = 'tenant-a') {
  return request(app)
    .get(`${base(tenantId, leaseId)}/${documentId}/download`)
    .set('x-test-user', user)
    .buffer(true)
    .parse((res: any, callback: any) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => callback(null, Buffer.concat(chunks)));
    });
}

const list = (user: string, query = '', leaseId = LEASE_A) =>
  request(app)
    .get(`${base('tenant-a', leaseId)}${query}`)
    .set('x-test-user', user);

const patch = (user: string, documentId: string, body: unknown, leaseId = LEASE_A, tenantId = 'tenant-a') =>
  request(app)
    .patch(`${base(tenantId, leaseId)}/${documentId}`)
    .set('x-test-user', user)
    .send(body as object);

const VALID = { category: 'SERVED_ACT', title: 'Acte signifié' };

async function filesUnder(...segments: string[]): Promise<string[]> {
  return fs.readdir(path.join(UPLOADS_ROOT, ...segments)).catch(() => []);
}

function expectNoStoragePath(body: unknown) {
  const text = JSON.stringify(body);
  expect(text).not.toMatch(/file_path|filePath|file_url|fileUrl|\/uploads\//);
  expect(text).not.toContain(UPLOADS_ROOT.replace(/\\/g, '\\\\'));
  expect(text).not.toContain('passwordHash');
}

// ---------------------------------------------------------------------------
// Fichier de routes
// ---------------------------------------------------------------------------

describe('routes des pièces déposées', () => {
  const source = readFileSync(path.resolve(__dirname, '../../src/routes/lease-attachments-routes.ts'), 'utf8');

  it('ne pose aucun router.use (routeur monté sur /api tout entier)', () => {
    expect(source).not.toMatch(/router\.use\s*\(/);
  });

  it('pose la garde complète avec le droit attendu sur les 4 routes', () => {
    expect(source).toContain(
      'const guard = (permission: string) => [authenticate, requireTenantAccess, requirePermission(permission)];'
    );
    const routes = [
      ...source.matchAll(/router\.(get|post|patch|put|delete)\(\s*([^,]+),\s*\.\.\.guard\('(\w+)'\)/g)
    ].map(m => `${m[1].toUpperCase()} ${m[2].trim()} ${m[3]}`);
    expect(routes).toEqual([
      'GET ATTACHMENTS RENTAL_DOCUMENTS_VIEW',
      'POST ATTACHMENTS RENTAL_DOCUMENTS_EDIT',
      'GET `${ATTACHMENTS}/:documentId/download` RENTAL_DOCUMENTS_VIEW',
      'PATCH `${ATTACHMENTS}/:documentId` RENTAL_DOCUMENTS_EDIT'
    ]);
    expect(source.match(/router\.(get|post|patch|put|delete)\(/g)).toHaveLength(4);
    expect(source).toContain("const ATTACHMENTS = '/tenants/:tenantId/rental/leases/:leaseId/attachments';");
  });

  it('refuse chaque route sans session (401), sans droit de route (403), hors de son agence (403)', async () => {
    const calls = [
      () => request(app).get(base('tenant-a', LEASE_A)),
      () => request(app).post(base('tenant-a', LEASE_A)),
      () => request(app).get(`${base('tenant-a', LEASE_A)}/${GEN_A}/download`),
      () => request(app).patch(`${base('tenant-a', LEASE_A)}/${GEN_A}`)
    ];
    for (const call of calls) expect((await call()).status).toBe(401);
    expect((await request(app).get(base('tenant-a', LEASE_A)).set('x-test-user', 'user-fanta')).status).toBe(403);
    expect(mockRoutePermissionsSeen).toEqual([
      'RENTAL_DOCUMENTS_VIEW',
      'RENTAL_DOCUMENTS_EDIT',
      'RENTAL_DOCUMENTS_VIEW',
      'RENTAL_DOCUMENTS_EDIT'
    ]);
  });
});

// ---------------------------------------------------------------------------
// Dépôt
// ---------------------------------------------------------------------------

describe('POST …/attachments — dépôt', () => {
  it('écrit le fichier sous uploads/rental/lease-attachments/<agence>/<bail>/<uuid>.pdf et crée la pièce', async () => {
    const res = await upload('user-mariam', {
      ...VALID,
      documentDate: '2026-12-10',
      description: '  Remis par huissier '
    });
    expect(res.status).toBe(201);
    const data = res.body.data;
    expect(data).toMatchObject({
      origin: 'UPLOADED',
      generatedDocType: null,
      category: 'SERVED_ACT',
      title: 'Acte signifié',
      documentNumber: null,
      documentDate: '2026-12-10',
      mimeType: 'application/pdf',
      sizeBytes: PDF.length,
      originalFilename: 'acte.pdf',
      fileHash: createHash('sha256').update(PDF).digest('hex'),
      visibleToTenant: false,
      visibleToOwner: false,
      createdBy: { id: 'user-mariam', fullName: 'Mariam Koné' },
      downloadPath: `/tenants/tenant-a/rental/leases/${LEASE_A}/attachments/${data.id}/download`
    });
    expectNoStoragePath(res.body);

    const row = mockDb.documents.find(d => d.id === data.id)!;
    expect(row).toMatchObject({
      tenant_id: 'tenant-a',
      lease_id: LEASE_A,
      type: 'OTHER',
      status: 'FINAL',
      origin: 'UPLOADED',
      document_number: null,
      description: 'Remis par huissier',
      created_by_user_id: 'user-mariam'
    });
    expect(row.document_date.toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(row.file_url).toMatch(
      new RegExp(`^/uploads/rental/lease-attachments/tenant-a/${LEASE_A}/[0-9a-f-]{36}\\.pdf$`)
    );
    const onDisk = path.join(UPLOADS_ROOT, row.file_url.replace(/^\/uploads\//, ''));
    expect(await fs.readFile(onDisk)).toEqual(PDF);
    expect(assertLeaseWritable).toHaveBeenCalledWith(mockPrisma, 'tenant-a', LEASE_A);
  });

  it("stocke l'extension du type DÉTECTÉ, jamais celle du nom fourni", async () => {
    const res = await upload('user-mariam', VALID, { content: PNG, filename: 'photo.jpeg', contentType: 'image/png' });
    expect(res.status).toBe(201);
    expect(res.body.data.mimeType).toBe('image/png');
    const row = mockDb.documents.find(d => d.id === res.body.data.id)!;
    expect(row.file_url).toMatch(/\.png$/);
  });

  it('respecte les visibilités demandées explicitement', async () => {
    const res = await upload('user-mariam', { ...VALID, visibleToTenant: true, visibleToOwner: true });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ visibleToTenant: true, visibleToOwner: true });
  });

  it('refuse un faux PDF (contenu HTML déclaré application/pdf) : 400, rien en base ni sur disque', async () => {
    const before = mockDb.documents.length;
    const res = await upload('user-mariam', VALID, {
      content: FAKE_PDF,
      filename: 'acte.pdf',
      contentType: 'application/pdf'
    });
    expect(res.status).toBe(400);
    expect(mockDb.documents).toHaveLength(before);
    expect(await filesUnder('rental', 'lease-attachments', 'tenant-a', LEASE_A)).toEqual([`${id(901)}.pdf`]);
  });

  it('refuse un PNG déclaré PDF (contenu différent du type déclaré) : 400', async () => {
    const res = await upload('user-mariam', VALID, {
      content: PNG,
      filename: 'acte.pdf',
      contentType: 'application/pdf'
    });
    expect(res.status).toBe(400);
  });

  it('refuse un dépôt sans fichier, sans payload, avec un JSON invalide ou un champ inconnu : 400', async () => {
    expect((await upload('user-mariam', VALID, null)).status).toBe(400);
    expect((await upload('user-mariam', undefined)).status).toBe(400);
    expect((await upload('user-mariam', '{pas du json')).status).toBe(400);
    expect((await upload('user-mariam', { ...VALID, leaseId: LEASE_B })).status).toBe(400);
    expect((await upload('user-mariam', { ...VALID, title: '   ' })).status).toBe(400);
    expect((await upload('user-mariam', { ...VALID, documentDate: '2026-02-30' })).status).toBe(400);
    expect(mockDb.documents.filter(d => d.origin === 'UPLOADED' && d.lease_id === LEASE_A)).toHaveLength(2);
  });

  it('exitStepCode exige exitId, legalCaseStepCode exige legalCaseId : 400', async () => {
    expect((await upload('user-mariam', { ...VALID, exitStepCode: 'KEYS_HANDOVER' })).status).toBe(400);
    expect((await upload('user-mariam', { ...VALID, legalCaseStepCode: 'COMMAND_TO_VACATE' })).status).toBe(400);
  });

  it("bail d'une autre agence, inconnu ou identifiant mal formé : 404", async () => {
    expect((await upload('user-mariam', VALID, undefined, { leaseId: LEASE_B })).status).toBe(404);
    expect((await upload('user-mariam', VALID, undefined, { leaseId: id(999) })).status).toBe(404);
    expect((await upload('user-mariam', VALID, undefined, { leaseId: 'pas-un-uuid' })).status).toBe(404);
    expect(await filesUnder('rental', 'lease-attachments', 'tenant-a', LEASE_B)).toEqual([]);
  });

  it('résout les rattachements du même bail (congé, sortie et étape, dossier et étape, échéancier)', async () => {
    const res = await upload('user-mariam', {
      ...VALID,
      noticeId: NOTICE_A,
      exitId: EXIT_A,
      exitStepCode: 'KEYS_HANDOVER',
      legalCaseId: LEGAL_A,
      legalCaseStepCode: 'COMMAND_TO_VACATE',
      paymentPlanId: PLAN_A
    });
    expect(res.status).toBe(201);
    expect(mockDb.documents.find(d => d.id === res.body.data.id)).toMatchObject({
      notice_id: NOTICE_A,
      exit_id: EXIT_A,
      exit_step_id: EXIT_STEP_KEYS,
      legal_case_id: LEGAL_A,
      legal_case_step_id: LEGAL_STEP_A,
      payment_plan_id: PLAN_A
    });
  });

  it("un rattachement d'un autre bail de l'agence, d'une autre agence ou inconnu : 404", async () => {
    for (const extra of [
      { noticeId: NOTICE_A2 },
      { noticeId: NOTICE_B },
      { legalCaseId: LEGAL_B },
      { exitId: id(998) },
      { exitId: EXIT_A, exitStepCode: 'CLOSING' },
      { legalCaseId: LEGAL_A, legalCaseStepCode: 'INCONNUE' },
      { paymentPlanId: id(997) }
    ]) {
      const res = await upload('user-mariam', { ...VALID, ...extra });
      expect({ extra, status: res.status }).toEqual({ extra, status: 404 });
    }
    expect(mockDb.documents.filter(d => d.origin === 'UPLOADED' && d.lease_id === LEASE_A)).toHaveLength(2);
  });

  it('sans RENTAL_LITIGATION_MANAGE, un dépôt sur un dossier contentieux répond 404 (même dossier existant)', async () => {
    expect((await upload('user-ibrahim', { ...VALID, legalCaseId: LEGAL_A })).status).toBe(404);
    expect((await upload('user-awa', { ...VALID, legalCaseId: LEGAL_A })).status).toBe(404);
    // Un échéancier de contentieux rend la pièce contentieuse : même règle.
    expect((await upload('user-ibrahim', { ...VALID, paymentPlanId: PLAN_LEGAL })).status).toBe(404);
  });

  it('un échéancier de contentieux propage le dossier sur la pièce (gestionnaire habilité)', async () => {
    const res = await upload('user-mariam', { ...VALID, paymentPlanId: PLAN_LEGAL });
    expect(res.status).toBe(201);
    expect(mockDb.documents.find(d => d.id === res.body.data.id)).toMatchObject({
      payment_plan_id: PLAN_LEGAL,
      legal_case_id: LEGAL_A
    });
  });

  it('sans RENTAL_LEASES_EDIT, un dépôt sur un congé ou une sortie répond 403', async () => {
    const notice = await upload('user-ibrahim', { ...VALID, noticeId: NOTICE_A });
    expect(notice.status).toBe(403);
    expect(notice.body.code).toBe('FORBIDDEN');
    expect((await upload('user-ibrahim', { ...VALID, exitId: EXIT_A })).status).toBe(403);
    // Sans rattachement, le droit de la route suffit.
    expect((await upload('user-ibrahim', VALID)).status).toBe(201);
  });

  it('bail clos : 409 LEASE_CLOSED, aucune pièce, aucun fichier orphelin', async () => {
    const res = await upload('user-mariam', VALID, undefined, { leaseId: LEASE_CLOSED });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('LEASE_CLOSED');
    expect(mockDb.documents.some(d => d.lease_id === LEASE_CLOSED)).toBe(false);
    expect(await filesUnder('rental', 'lease-attachments', 'tenant-a', LEASE_CLOSED)).toEqual([]);
  });

  it("le fichier déposé n'est jamais servi en statique (/uploads/rental/... = 404)", async () => {
    const res = await upload('user-mariam', VALID);
    const row = mockDb.documents.find(d => d.id === res.body.data.id)!;
    expect((await request(app).get(row.file_url)).status).toBe(404);
    expect((await request(app).get(UP_LEGAL_URL).set('x-test-user', 'user-mariam')).status).toBe(404);
  });
});

describe('sanitizeOriginalFilename', () => {
  it('retire dossiers et caractères réservés, limite à 255 caractères en gardant l’extension', () => {
    expect(sanitizeOriginalFilename('..\\..\\etc/passwd')).toBe('passwd');
    expect(sanitizeOriginalFilename('C:\\Users\\x\\acte "signé".pdf')).toBe('acte signé.pdf');
    expect(sanitizeOriginalFilename('a\u0000b\u001f<c>.pdf')).toBe('abc.pdf');
    expect(sanitizeOriginalFilename('   ')).toBeNull();
    expect(sanitizeOriginalFilename(undefined)).toBeNull();
    const long = sanitizeOriginalFilename(`${'x'.repeat(400)}.pdf`)!;
    expect(long).toHaveLength(255);
    expect(long.endsWith('.pdf')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

describe('GET …/attachments — liste', () => {
  it('rend documents générés et pièces déposées du bail, sans pièce annulée ni document d’un autre bail', async () => {
    const res = await list('user-mariam');
    expect(res.status).toBe(200);
    expect(res.body.data.map((d: any) => d.id)).toEqual([UP_LEGAL, GEN_LEGAL, GEN_A, GEN_MISSING]);
    expect(res.body.pagination).toEqual({ page: 1, limit: 50, total: 4, totalPages: 1 });
    const generated = res.body.data.find((d: any) => d.id === GEN_A);
    expect(generated).toEqual({
      id: GEN_A,
      origin: 'GENERATED',
      generatedDocType: 'LEASE_END_NOTICE',
      category: null,
      title: "Avis d'échéance",
      documentNumber: 'AVIS-2026-0001',
      documentDate: null,
      issuedAt: '2026-12-01T10:00:00.000Z',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: null,
      originalFilename: null,
      fileHash: null,
      visibleToTenant: true,
      visibleToOwner: true,
      createdBy: { id: 'user-mariam', fullName: 'Mariam Koné' },
      createdAt: '2026-12-01T10:00:00.000Z',
      downloadPath: `/tenants/tenant-a/rental/leases/${LEASE_A}/attachments/${GEN_A}/download`
    });
    expectNoStoragePath(res.body);
  });

  it('sans RENTAL_LITIGATION_VIEW, les pièces de contentieux sont filtrées dans la requête (total compris)', async () => {
    const res = await list('user-ibrahim');
    expect(res.status).toBe(200);
    expect(res.body.data.map((d: any) => d.id)).toEqual([GEN_A, GEN_MISSING]);
    expect(res.body.pagination.total).toBe(2);
    const where = mockPrisma.rentalDocument.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual([{ legal_case_id: null }]);
    expect(mockPrisma.rentalDocument.count.mock.calls[0][0].where).toEqual(where);
    // Filtrer sur le dossier ne contourne pas l'exclusion.
    const byCase = await list('user-ibrahim', `?legalCaseId=${LEGAL_A}`);
    expect(byCase.body.data).toEqual([]);
  });

  it('filtre par origine, dossier et catégorie ; pagination', async () => {
    const uploaded = await list('user-mariam', '?origin=UPLOADED');
    expect(uploaded.body.data.map((d: any) => d.id)).toEqual([UP_LEGAL]);
    const generated = await list('user-mariam', '?origin=GENERATED&limit=1&page=2');
    expect(generated.body.data.map((d: any) => d.id)).toEqual([GEN_A]);
    expect(generated.body.pagination).toEqual({ page: 2, limit: 1, total: 3, totalPages: 3 });
    const byCase = await list('user-mariam', `?legalCaseId=${LEGAL_A}&category=SERVED_ACT`);
    expect(byCase.body.data.map((d: any) => d.id)).toEqual([UP_LEGAL]);
  });

  it('paramètre inconnu ou invalide : 400 ; bail d’une autre agence ou mal formé : 404', async () => {
    expect((await list('user-mariam', '?origin=TOUT')).status).toBe(400);
    expect((await list('user-mariam', '?foo=1')).status).toBe(400);
    expect((await list('user-mariam', '?limit=0')).status).toBe(400);
    expect((await list('user-mariam', '', LEASE_B)).status).toBe(404);
    expect((await list('user-mariam', '', 'abc')).status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Téléchargement
// ---------------------------------------------------------------------------

describe('GET …/attachments/:documentId/download', () => {
  it('sert une pièce déposée en pièce jointe, nosniff, nom nettoyé', async () => {
    const created = await upload('user-mariam', VALID, {
      content: PDF,
      filename: 'acte final.pdf',
      contentType: 'application/pdf'
    });
    const res = await download('user-mariam', created.body.data.id);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(PDF);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.headers['content-disposition']).toBe(`attachment; filename*=UTF-8''acte%20final.pdf`);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sert un document GÉNÉRÉ du bail depuis le dossier des documents générés', async () => {
    const res = await download('user-mariam', GEN_A);
    expect(res.status).toBe(200);
    expect(res.body).toEqual(GEN_CONTENT);
    expect(res.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''AVIS-2026-0001\.docx$/);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sans RENTAL_LITIGATION_VIEW, une pièce ou un document de contentieux répond 404', async () => {
    expect((await download('user-ibrahim', UP_LEGAL)).status).toBe(404);
    expect((await download('user-ibrahim', GEN_LEGAL)).status).toBe(404);
    const allowed = await download('user-awa', UP_LEGAL);
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual(UP_LEGAL_CONTENT);
  });

  it("document d'une autre agence ou d'un autre bail, identifiant mal formé : 404", async () => {
    expect((await download('user-mariam', DOC_B)).status).toBe(404);
    expect((await download('user-mariam', DOC_B, LEASE_B)).status).toBe(404);
    expect((await download('user-mariam', GEN_A, LEASE_A2)).status).toBe(404);
    expect((await download('user-mariam', 'pas-un-uuid')).status).toBe(404);
  });

  it('fichier absent du disque ou chemin hors du dossier autorisé : 404 propre', async () => {
    expect((await download('user-mariam', GEN_MISSING)).status).toBe(404);
    mockDb.documents.find(d => d.id === GEN_A)!.file_path = path.join(os.tmpdir(), 'ailleurs.docx');
    expect((await download('user-mariam', GEN_A)).status).toBe(404);
    // Pièce déposée dont l'identifiant pointe hors du dossier de son bail.
    mockDb.documents.find(d => d.id === UP_LEGAL)!.file_url =
      `/uploads/rental/lease-attachments/tenant-b/${LEASE_B}/x.pdf`;
    const res = await download('user-mariam', UP_LEGAL);
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Modification
// ---------------------------------------------------------------------------

describe('contrôleur : agence du contexte uniquement (jamais params.tenantId)', () => {
  // Pile minimale : le handler réel, sans `requireTenantAccess` qui poserait le contexte.
  function bareApp(context?: { tenantId: string }) {
    const bare = express();
    bare.use(express.json());
    bare.use((req: any, _res: any, next: any) => {
      req.user = { userId: 'user-mariam' };
      if (context) req.tenantContext = context;
      next();
    });
    bare.get('/bare/:tenantId/rental/leases/:leaseId/attachments', listLeaseAttachmentsHandler);
    bare.use(errorHandler);
    return bare;
  }

  it('sans tenantContext, params.tenantId ne suffit pas : 403 et le service n est jamais appelé', async () => {
    const spy = jest.spyOn(attachmentsModule, 'listLeaseAttachments');
    try {
      const res = await request(bareApp()).get(`/bare/tenant-a/rental/leases/${LEASE_A}/attachments`);
      expect(res.status).toBe(403);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("avec tenantContext, l'agence transmise au service est celle du contexte, jamais celle de params", async () => {
    const spy = jest.spyOn(attachmentsModule, 'listLeaseAttachments');
    try {
      const res = await request(bareApp({ tenantId: 'tenant-a' })).get(
        `/bare/tenant-b/rental/leases/${LEASE_A}/attachments`
      );
      expect(res.status).toBe(200);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0]).toBe('tenant-a');
    } finally {
      spy.mockRestore();
    }
  });
});

describe('PATCH …/attachments/:documentId', () => {
  it('modifie une pièce déposée et rend un DocumentRef', async () => {
    const res = await patch('user-mariam', UP_LEGAL, {
      title: 'Commandement de quitter les lieux',
      category: 'COURT_DECISION',
      documentDate: '2026-12-05',
      description: 'Copie certifiée',
      visibleToOwner: true
    });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: UP_LEGAL,
      title: 'Commandement de quitter les lieux',
      category: 'COURT_DECISION',
      documentDate: '2026-12-05',
      visibleToTenant: false,
      visibleToOwner: true
    });
    expect(mockDb.documents.find(d => d.id === UP_LEGAL)!.description).toBe('Copie certifiée');
    expectNoStoragePath(res.body);
  });

  it('viser un document généré : 400 « Un document généré ne se modifie pas. »', async () => {
    const res = await patch('user-mariam', GEN_A, { title: 'Autre titre' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Un document généré ne se modifie pas.');
    expect(mockDb.documents.find(d => d.id === GEN_A)!.title).toBe("Avis d'échéance");
  });

  it('sans RENTAL_LITIGATION_MANAGE, une pièce de contentieux répond 404', async () => {
    expect((await patch('user-ibrahim', UP_LEGAL, { title: 'X' })).status).toBe(404);
    expect((await patch('user-awa', UP_LEGAL, { title: 'X' })).status).toBe(404);
    expect(mockDb.documents.find(d => d.id === UP_LEGAL)!.title).toBe('Commandement signifié');
  });

  it("document d'une autre agence ou d'un autre bail, mal formé : 404 ; champ inconnu ou corps vide : 400", async () => {
    expect((await patch('user-mariam', DOC_B, { title: 'X' })).status).toBe(404);
    expect((await patch('user-mariam', UP_LEGAL, { title: 'X' }, LEASE_A2)).status).toBe(404);
    expect((await patch('user-mariam', 'abc', { title: 'X' })).status).toBe(404);
    expect((await patch('user-mariam', UP_LEGAL, { status: 'VOID' })).status).toBe(400);
    expect((await patch('user-mariam', UP_LEGAL, {})).status).toBe(400);
  });

  it('bail clos : 409 LEASE_CLOSED', async () => {
    mockDb.documents.push(doc({ id: id(77), lease_id: LEASE_CLOSED, origin: 'UPLOADED', title: 'Avant clôture' }));
    const res = await patch('user-mariam', id(77), { title: 'Après clôture' }, LEASE_CLOSED);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('LEASE_CLOSED');
    expect(mockDb.documents.find(d => d.id === id(77))!.title).toBe('Avant clôture');
  });
});
