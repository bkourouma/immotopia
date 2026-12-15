/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Export du dossier d'un bail (spec 053, lot 6) : classification, noms d'entrées,
 * étanchéité agence, contentieux, limites, empreintes, aucune écriture disque.
 * Base simulée EN MÉMOIRE qui applique réellement les `where` (agence, bail,
 * contentieux) ; `getLeaseAttachmentFile` est simulé et compte ses lectures.
 */
import { createHash } from 'crypto';
import { promises as fsPromises, readFileSync } from 'fs';
import * as path from 'path';
import { Writable } from 'stream';
import PizZip from 'pizzip';
import { getGeneratedDocumentsDir } from '../../src/utils/assets-paths';
import { PDFDocument } from 'pdf-lib';

type Row = Record<string, any>;

function matches(row: Row, where: Row | undefined): boolean {
  for (const [key, cond] of Object.entries(where ?? {})) {
    if (key === 'AND') {
      if (!(cond as Row[]).every(sub => matches(row, sub))) return false;
    } else if (key === 'OR') {
      if (!(cond as Row[]).some(sub => matches(row, sub))) return false;
    } else if (key === 'NOT') {
      const subs = Array.isArray(cond) ? cond : [cond];
      if (subs.some(sub => matches(row, sub))) return false;
    } else if (!matchField(row[key], cond)) return false;
  }
  return true;
}

function matchField(value: any, cond: any): boolean {
  if (cond === null) return value === null || value === undefined;
  if (cond instanceof Date || typeof cond !== 'object') return value === cond;
  if ('is' in cond) {
    if (cond.is === null) return value === null || value === undefined;
    return value !== null && value !== undefined && matches(value, cond.is);
  }
  if ('in' in cond) return cond.in.includes(value);
  if ('notIn' in cond) return !cond.notIn.includes(value);
  if ('not' in cond) return cond.not === null ? value !== null && value !== undefined : value !== cond.not;
  if ('contains' in cond)
    return String(value ?? '')
      .toLowerCase()
      .includes(String(cond.contains).toLowerCase());
  return matches(value ?? {}, cond);
}

const db: Record<string, Row[]> = {};
const calls: Array<{ model: string; where: any }> = [];

function delegate(model: string) {
  const find = async (args: any = {}) => {
    calls.push({ model, where: args.where });
    let rows = (db[model] ?? []).filter(row => matches(row, args.where));
    // Tri simulé (une clé ou une liste de clés), appliqué avant `take` comme le ferait la base.
    const orders = ([] as Row[]).concat(args.orderBy ?? []);
    for (const order of [...orders].reverse()) {
      const [key, dir] = Object.entries(order)[0] as [string, 'asc' | 'desc'];
      rows = [...rows].sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    if (args.take) rows = rows.slice(0, args.take);
    return rows;
  };
  return { findMany: find, findFirst: async (a: any) => (await find(a))[0] ?? null };
}

jest.mock('../../src/utils/database', () => ({
  prisma: new Proxy({}, { get: (_t, model: string) => delegate(model) })
}));
jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));
const hasPermission = jest.fn();
jest.mock('../../src/services/permission-service', () => ({ hasPermission: (...a: any[]) => hasPermission(...a) }));
const logAuditEvent = jest.fn();
jest.mock('../../src/services/audit-service', () => ({ logAuditEvent: (...a: any[]) => logAuditEvent(...a) }));

const disk = new Map<string, Buffer>(); // documentId -> octets
const fileReads: string[] = [];
const fileExt = new Map<string, string>();
jest.mock('../../src/lib/lease-endings/attachments', () => {
  const { NotFoundError } = jest.requireActual('../../src/middleware/error-middleware');
  return {
    ATTACHMENTS_FOLDER: ['rental', 'lease-attachments'],
    getLeaseAttachmentFile: async (_tenant: string, _lease: string, documentId: string) => {
      fileReads.push(documentId);
      const buffer = disk.get(documentId);
      if (!buffer) throw new NotFoundError('Fichier du document introuvable.');
      return { buffer, fileName: `x${fileExt.get(documentId) ?? '.pdf'}`, mimeType: 'application/pdf' };
    }
  };
});

import { AppError, NotFoundError } from '../../src/middleware/error-middleware';
import {
  classifyDossierDocument,
  DOSSIER_MAX_FILES,
  DOSSIER_MAX_FILE_BYTES,
  DOSSIER_MAX_JOURNAL_ROWS,
  DOSSIER_MAX_TOTAL_BYTES,
  isLitigationDocument,
  pickExtension,
  prepareLeaseDossierExport,
  safeEntryName
} from '../../src/lib/lease-endings/archive/dossier-export';

const T_A = 'tenant-a';
const T_B = 'tenant-b';
const LEASE = '11111111-1111-4111-8111-111111111111';
const LEASE_B = '22222222-2222-4222-8222-222222222222';
const USER = 'user-1';
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
let seq = 0;
const uid = (): string => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

function baseDoc(over: Row = {}): Row {
  const id = over.id ?? uid();
  return {
    id,
    tenant_id: T_A,
    lease_id: LEASE,
    type: 'OTHER',
    status: 'FINAL',
    origin: 'UPLOADED',
    generated_doc_type: null,
    category: 'OTHER',
    document_number: null,
    title: 'Titre libre',
    original_filename: 'scan.pdf',
    mime_type: 'application/pdf',
    size_bytes: 100,
    document_date: new Date('2026-03-01T00:00:00Z'),
    issued_at: null,
    created_at: new Date(`2026-03-0${(seq % 9) + 1}T00:00:00Z`),
    notice_id: null,
    legal_case_id: null,
    legal_case_step_id: null,
    payment_plan_id: null,
    paymentPlan: null,
    ...over
  };
}

function addDoc(over: Row = {}, content: Buffer | null = Buffer.from(`contenu-${seq}`)): Row {
  const row = baseDoc(over);
  db.rentalDocument.push(row);
  if (content) disk.set(row.id, content);
  return row;
}

function resetDb(): void {
  for (const m of [
    'rentalLease',
    'rentalDocument',
    'leaseEvent',
    'leaseInspection',
    'leaseExit',
    'leaseNotice',
    'legalCase',
    'legalCaseStep',
    'legalCaseHearing',
    'legalCaseCost',
    'rentalPaymentPlan',
    'auditLog'
  ])
    db[m] = [];
  disk.clear();
  fileReads.length = 0;
  calls.length = 0;
  fileExt.clear();
  db.rentalLease.push(
    {
      id: LEASE,
      tenant_id: T_A,
      lease_number: 'BAIL/2026 0012',
      status: 'ENDED',
      currency: 'FCFA',
      relisting_available_from: null,
      primary_renter_client_id: 'client-1',
      property: { id: 'p1', title: 'Villa', internalReference: null, address: 'Rue 1' },
      primaryRenter: { user: { fullName: 'Awa Traoré', email: 'a@x.test' } }
    },
    {
      id: LEASE_B,
      tenant_id: T_B,
      lease_number: 'B-1',
      status: 'ENDED',
      currency: 'FCFA',
      relisting_available_from: null,
      primary_renter_client_id: 'client-9',
      property: { id: 'p9', title: 'Autre', internalReference: null, address: null },
      primaryRenter: { user: { fullName: 'Zed', email: 'z@x.test' } }
    }
  );
}

class Sink extends Writable {
  chunks: Buffer[] = [];
  _write(chunk: Buffer, _enc: string, cb: () => void): void {
    this.chunks.push(Buffer.from(chunk));
    cb();
  }
  get bytes(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

async function run(over: Partial<{ tenantId: string; leaseId: string }> = {}) {
  const prepared = await prepareLeaseDossierExport({
    tenantId: T_A,
    leaseId: LEASE,
    actorUserId: USER,
    now: new Date('2026-12-15T10:00:00Z'),
    ...over
  });
  const sink = new Sink();
  await prepared.pipeTo(sink);
  const zip = new PizZip(sink.bytes);
  return { prepared, zip, names: Object.keys(zip.files), read: (n: string) => zip.file(n)!.asNodeBuffer() };
}

beforeEach(() => {
  seq = 0;
  resetDb();
  hasPermission.mockReset().mockResolvedValue(false);
  logAuditEvent.mockReset();
});

// ---------------------------------------------------------------------------

describe('safeEntryName', () => {
  const bad = [
    '../../etc/passwd',
    '..\\x',
    'a/b/c',
    'nul\u0000byte',
    'تقرير',
    'éàü😀',
    '.',
    '..',
    '',
    '   ',
    'x'.repeat(500)
  ];
  it.each(bad)('assainit %j', raw => {
    const name = safeEntryName(raw, { index: 3, extension: '.pdf' });
    expect(name).toMatch(/^003-[A-Za-z0-9._-]+\.pdf$/);
    expect(name).not.toMatch(/\.\./);
    expect(name).not.toMatch(/[/\\]/);
    expect(name.length).toBeLessThanOrEqual(120);
    const bare = safeEntryName(raw);
    expect(['.', '..', '']).not.toContain(bare);
    expect(bare).toMatch(/^[A-Za-z0-9_][A-Za-z0-9._-]*$/);
  });
  it('liste blanche d’extensions, sinon .bin', () => {
    expect(safeEntryName('a', { extension: '.EXE' })).toBe('a.bin');
    expect(safeEntryName('a', { extension: '.html' })).toBe('a.bin');
    expect(safeEntryName('a', { extension: '.JPG' })).toBe('a.jpg');
    expect(pickExtension('x.php', 'text/html')).toBe('.bin');
    expect(pickExtension('x.php', 'application/pdf')).toBe('.pdf');
    expect(pickExtension('../../x.PNG', null)).toBe('.png');
  });
  it('borne la longueur avec préfixe et extension compris', () => {
    expect(safeEntryName('y'.repeat(300), { index: 12, extension: '.docx' }).length).toBe(120);
  });
});

describe('classification', () => {
  const doc = (o: Row) =>
    ({
      origin: 'GENERATED',
      type: 'OTHER',
      generated_doc_type: null,
      notice_id: null,
      legal_case_id: null,
      legal_case_step_id: null,
      payment_plan_id: null,
      paymentPlan: null,
      ...o
    }) as any;
  it.each([
    [{ generated_doc_type: 'LEASE_HABITATION' }, '01-contrat'],
    [{ type: 'LEASE_CONTRACT' }, '01-contrat'],
    [{ generated_doc_type: 'RENEWAL_ADDENDUM' }, '02-avenants'],
    [{ type: 'LEASE_ADDENDUM' }, '02-avenants'],
    [{ generated_doc_type: 'KEYS_HANDOVER_REPORT' }, '04-etats-des-lieux'],
    [{ generated_doc_type: 'EXIT_FINAL_STATEMENT' }, '05-decomptes'],
    [{ type: 'STATEMENT' }, '05-decomptes'],
    [{ generated_doc_type: 'LEASE_END_NOTICE' }, '06-courriers'],
    [{ generated_doc_type: 'EXIT_FINAL_STATEMENT', notice_id: 'n1' }, '07-conges'],
    [{ origin: 'UPLOADED', notice_id: 'n1' }, '07-conges'],
    [{ origin: 'UPLOADED' }, '09-pieces'],
    [{ type: 'RENT_RECEIPT' }, '09-pieces'],
    [{ generated_doc_type: 'LEASE_END_NOTICE', legal_case_id: 'c1' }, '08-procedure'],
    [{ origin: 'UPLOADED', legal_case_step_id: 's1' }, '08-procedure'],
    [{ origin: 'UPLOADED', payment_plan_id: 'p1', paymentPlan: { legalCaseId: 'c1' } }, '08-procedure'],
    [{ generated_doc_type: 'LEGAL_TRANSMITTAL_SLIP' }, '08-procedure']
  ])('%j -> %s', (o, folder) => {
    expect(classifyDossierDocument(doc(o)).folder).toBe(folder);
  });
  it('un échéancier sans dossier n’est pas du contentieux', () => {
    const d = doc({
      generated_doc_type: 'PAYMENT_PLAN_AGREEMENT',
      payment_plan_id: 'p1',
      paymentPlan: { legalCaseId: null }
    });
    expect(isLitigationDocument(d)).toBe(false);
    expect(classifyDossierDocument(d).folder).toBe('06-courriers');
  });
});

describe('prepareLeaseDossierExport : agence et nom', () => {
  it('bail inexistant, d’une autre agence ou mal formé : la même NotFoundError', async () => {
    const failures: any[] = [];
    for (const input of [
      { leaseId: '33333333-3333-4333-8333-333333333333' },
      { leaseId: LEASE_B },
      { leaseId: 'pas-un-uuid' }
    ]) {
      failures.push(await prepareLeaseDossierExport({ tenantId: T_A, actorUserId: USER, ...input }).catch(e => e));
    }
    for (const f of failures) {
      expect(f).toBeInstanceOf(NotFoundError);
      expect(f.statusCode).toBe(404);
      expect(f.message).toBe('Bail introuvable.');
    }
    expect(fileReads).toHaveLength(0);
  });

  it('nom de fichier : dossier-bail-<numéro assaini>-AAAAMMJJ.zip', async () => {
    const prepared = await prepareLeaseDossierExport({
      tenantId: T_A,
      leaseId: LEASE,
      actorUserId: USER,
      now: new Date('2026-12-15T23:59:00Z')
    });
    expect(prepared.fileName).toBe('dossier-bail-BAIL-2026-0012-20261215.zip');
    expect(prepared.fileName).toMatch(/^dossier-bail-[A-Za-z0-9_-]+-\d{8}\.zip$/);
  });

  it('toute requête de documents porte l’agence ET le bail', async () => {
    await prepareLeaseDossierExport({ tenantId: T_A, leaseId: LEASE, actorUserId: USER });
    const scoped = calls.filter(c => c.model !== 'rentalLease');
    expect(scoped.length).toBeGreaterThan(0);
    for (const c of scoped) {
      const text = JSON.stringify(c.where);
      expect(text).toContain(T_A);
      if (c.model !== 'auditLog') expect(text).toContain(LEASE);
    }
  });

  it('413 si la somme des tailles dépasse 500 Mo, avant tout octet', async () => {
    // Chaque fichier reste sous le plafond par fichier ; seule la somme dépasse 500 Mo.
    for (let i = 0; i < DOSSIER_MAX_TOTAL_BYTES / DOSSIER_MAX_FILE_BYTES; i += 1) {
      addDoc({ size_bytes: DOSSIER_MAX_FILE_BYTES }, null);
    }
    addDoc({ size_bytes: 1 }, null);
    const error: any = await prepareLeaseDossierExport({ tenantId: T_A, leaseId: LEASE, actorUserId: USER }).catch(
      e => e
    );
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(413);
    expect(error.code).toBe('DOSSIER_TOO_LARGE');
    expect(error.message).toContain('500 Mo');
    expect(fileReads).toHaveLength(0);
  });

  it('413 si trop de fichiers', async () => {
    for (let i = 0; i <= DOSSIER_MAX_FILES; i += 1) db.rentalDocument.push(baseDoc({ size_bytes: 1 }));
    const error: any = await prepareLeaseDossierExport({ tenantId: T_A, leaseId: LEASE, actorUserId: USER }).catch(
      e => e
    );
    expect(error.statusCode).toBe(413);
    expect(error.code).toBe('DOSSIER_TOO_LARGE');
  });
});

describe('journal au-delà du plafond et fichiers trop gros', () => {
  const journalRow = (i: number): Row => ({
    id: uid(),
    tenantId: T_A,
    visibility: 'TENANT',
    entityId: LEASE,
    entityType: 'RENTAL_LEASE',
    actionKey: `ACTION_${String(i).padStart(5, '0')}`,
    outcome: 'SUCCESS',
    actorLabel: 'Moi',
    actorType: 'USER',
    createdAt: new Date(Date.UTC(2026, 0, 1) + i * 60_000)
  });

  it('au-delà de 5 000 lignes : les plus récentes sont gardées, en ordre chronologique, et le sommaire le dit', async () => {
    const total = DOSSIER_MAX_JOURNAL_ROWS + 3;
    // Insérées dans le désordre : seul le tri par date compte.
    const rows = Array.from({ length: total }, (_v, i) => journalRow(i));
    db.auditLog.push(...rows.reverse());
    const { read } = await run();
    const lines = read('10-journal.csv').toString('utf8').split('\r\n').filter(Boolean).slice(1);
    expect(lines).toHaveLength(DOSSIER_MAX_JOURNAL_ROWS);
    expect(lines[0]).toContain('ACTION_00003');
    expect(lines[lines.length - 1]).toContain(`ACTION_${String(total - 1).padStart(5, '0')}`);
    expect(read('10-journal.csv').toString('utf8')).not.toContain('ACTION_00002');
    const summary = read('00-sommaire.csv').toString('utf8');
    expect(summary).toContain('plus de 5000 lignes');
    expect(summary).toContain('plus récentes');
  });

  it('sous le plafond : aucune mention au sommaire', async () => {
    db.auditLog.push(journalRow(1), journalRow(2));
    const { read } = await run();
    expect(read('00-sommaire.csv').toString('utf8')).not.toContain('plus de 5000 lignes');
  });

  it('size_bytes au-dessus du plafond par fichier : jamais lu, listé « non inclus » avec la raison', async () => {
    addDoc({ origin: 'UPLOADED', size_bytes: DOSSIER_MAX_FILE_BYTES + 1, title: 'Gros scan' });
    const small = addDoc({ origin: 'UPLOADED', size_bytes: 10, title: 'Petit scan' });
    const { names, read } = await run();
    expect(fileReads).toEqual([small.id]);
    expect(names.filter(n => n.startsWith('09-pieces/'))).toHaveLength(1);
    const line = read('00-sommaire.csv')
      .toString('utf8')
      .split('\r\n')
      .find(l => l.includes('Gros scan'))!;
    expect(line).toContain('non inclus : fichier trop volumineux');
    expect(line).not.toMatch(/[0-9a-f]{64}/);
  });

  it('un fichier exclu ne compte pas dans le plafond de 500 Mo de l’archive', async () => {
    for (let i = 0; i < 6; i += 1) addDoc({ origin: 'UPLOADED', size_bytes: DOSSIER_MAX_FILE_BYTES + 1 }, null);
    await expect(run()).resolves.toBeDefined();
    expect(fileReads).toHaveLength(0);
  });

  it('taille réelle (stat) au-dessus du plafond alors que size_bytes est faux : jamais lu', async () => {
    const lying = addDoc(
      {
        origin: 'GENERATED',
        generated_doc_type: 'LEASE_HABITATION',
        document_number: 'BAIL-001',
        size_bytes: 10,
        file_path: path.join(getGeneratedDocumentsDir(), T_A, 'faux.docx')
      },
      Buffer.from('ne doit pas être lu')
    );
    const spy = jest.spyOn(fsPromises, 'stat').mockResolvedValue({ size: DOSSIER_MAX_FILE_BYTES + 5 } as any);
    try {
      const { names, read } = await run();
      expect(fileReads).not.toContain(lying.id);
      expect(names.some(n => n.startsWith('01-contrat/'))).toBe(false);
      const line = read('00-sommaire.csv')
        .toString('utf8')
        .split('\r\n')
        .find(l => l.includes('BAIL-001'))!;
      expect(line).toContain('non inclus : fichier trop volumineux');
    } finally {
      spy.mockRestore();
    }
  });

  it('stat sous le plafond ou fichier absent du disque : lecture normale', async () => {
    const ok = addDoc({
      origin: 'GENERATED',
      generated_doc_type: 'LEASE_HABITATION',
      document_number: 'BAIL-002',
      file_path: path.join(getGeneratedDocumentsDir(), T_A, 'ok.docx')
    });
    const spy = jest.spyOn(fsPromises, 'stat').mockResolvedValue({ size: 12 } as any);
    try {
      await run();
      expect(fileReads).toContain(ok.id);
    } finally {
      spy.mockRestore();
    }
  });

  it('un chemin hors des dossiers privés de l’agence n’est jamais mesuré', async () => {
    addDoc({
      origin: 'GENERATED',
      generated_doc_type: 'LEASE_HABITATION',
      file_path: path.join(path.sep, 'ailleurs', 'x.docx')
    });
    const spy = jest.spyOn(fsPromises, 'stat');
    try {
      await run();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('contenu de l’archive', () => {
  it('range les documents, ajoute les tableaux, écrit le sommaire en dernier', async () => {
    const contract = addDoc({
      origin: 'GENERATED',
      generated_doc_type: 'LEASE_HABITATION',
      document_number: 'BAIL-001',
      title: '=cmd|evil',
      original_filename: '../../etc/passwd'
    });
    addDoc({ origin: 'GENERATED', generated_doc_type: 'RENEWAL_ADDENDUM', document_number: 'AV-1' });
    addDoc({ notice_id: uid() });
    addDoc({ origin: 'UPLOADED', category: 'PHOTO' });
    addDoc({ status: 'VOID' });
    db.leaseEvent.push({
      id: uid(),
      tenantId: T_A,
      leaseId: LEASE,
      type: 'RENEWAL',
      effectiveDate: new Date('2026-01-01')
    });
    db.leaseInspection.push({
      id: uid(),
      tenantId: T_A,
      leaseId: LEASE,
      type: 'EXIT',
      status: 'FINALIZED',
      inspectionDate: new Date('2026-06-01'),
      keysCount: 2,
      generalComment: '@SUM(1)',
      deductions: [
        { label: 'Peinture', amount: '10.10' },
        { label: 'Vitre', amount: 5 }
      ],
      _count: { photos: 4 }
    });
    db.auditLog.push({
      id: uid(),
      tenantId: T_A,
      visibility: 'TENANT',
      entityId: LEASE,
      entityType: 'RENTAL_LEASE',
      actionKey: 'RENTAL_LEASE_UPDATED',
      outcome: 'SUCCESS',
      actorLabel: 'Moi',
      actorType: 'USER',
      createdAt: new Date('2026-02-01')
    });
    db.auditLog.push({
      id: uid(),
      tenantId: T_B,
      visibility: 'TENANT',
      entityId: LEASE,
      entityType: 'RENTAL_LEASE',
      actionKey: 'AUTRE_AGENCE',
      outcome: 'SUCCESS',
      actorLabel: 'Intrus',
      actorType: 'USER',
      createdAt: new Date('2026-02-02')
    });

    const { names, read, zip } = await run();
    expect(names).toEqual(
      expect.arrayContaining([
        '00-sommaire.pdf',
        '00-sommaire.csv',
        '03-evenements.csv',
        '10-journal.csv',
        '04-etats-des-lieux/etats-des-lieux.csv',
        '05-decomptes/decomptes-de-sortie.csv',
        '07-conges/conges.csv'
      ])
    );
    expect(names.some(n => n.startsWith('01-contrat/001-LEASE_HABITATION-BAIL-001'))).toBe(true);
    expect(names.some(n => n.startsWith('02-avenants/001-RENEWAL_ADDENDUM-AV-1'))).toBe(true);
    expect(names.filter(n => n.startsWith('09-pieces/'))).toHaveLength(1);
    expect(names.filter(n => n.startsWith('07-conges/') && n.endsWith('.pdf'))).toHaveLength(1);
    expect(fileReads).toHaveLength(4); // le document VOID n'est jamais lu
    // Sommaire en dernier dans le flux.
    expect(zip.file(/00-sommaire/).length).toBe(2);
    expect(names.slice(-2).sort()).toEqual(['00-sommaire.csv', '00-sommaire.pdf']);
    // Journal : seulement cette agence.
    const journal = read('10-journal.csv').toString('utf8');
    expect(journal).toContain('RENTAL_LEASE_UPDATED');
    expect(journal).not.toContain('AUTRE_AGENCE');
    // États des lieux : retenues, photos non incluses, formule neutralisée.
    const edl = read('04-etats-des-lieux/etats-des-lieux.csv').toString('utf8');
    expect(edl).toContain('Peinture: 10.10 | Vitre: 5');
    expect(edl).toContain('15.10');
    expect(edl).toContain(`'@SUM(1)`);
    expect(names.every(n => !/\.(jpg|png)$/.test(n))).toBe(true);
    // Titre saisi : jamais dans un nom d'entrée.
    expect(names.join('\n')).not.toMatch(/cmd|evil|passwd/);
    expect(contract.title).toBe('=cmd|evil');
    for (const n of names) {
      expect(n).toMatch(/^[A-Za-z0-9._/-]+$/);
      expect(n).not.toMatch(/\.\.|^\/|\/\//);
    }
  });

  it('empreintes du sommaire = SHA-256 des octets de l’archive ; PDF rechargeable avec chaque chemin', async () => {
    addDoc(
      { origin: 'GENERATED', generated_doc_type: 'LEASE_HABITATION', document_number: 'BAIL-001' },
      Buffer.from('%PDF contrat')
    );
    addDoc({ origin: 'UPLOADED' }, Buffer.from('autre contenu'));
    const { names, read } = await run();
    const csv = read('00-sommaire.csv').toString('utf8').slice(1).split('\r\n').filter(Boolean).slice(1);
    const listed = csv.map(line => line.split(';')).filter(r => r[0]);
    const content = names.filter(n => !n.startsWith('00-'));
    expect(listed.map(r => r[0]).sort()).toEqual([...content].sort());
    for (const cols of listed) {
      expect(cols[5]).toMatch(/^[0-9a-f]{64}$/);
      expect(cols[5]).toBe(sha(read(cols[0])));
      expect(Number(cols[4])).toBe(read(cols[0]).length);
    }
    // Le sommaire ne se liste pas lui-même.
    expect(names.filter(n => n.startsWith('00-')).every(n => !listed.some(r => r[0] === n))).toBe(true);

    const pdfBytes = read('00-sommaire.pdf');
    const pdf = await PDFDocument.load(pdfBytes);
    expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
    const text = pdfTextOf(pdfBytes);
    for (const n of content) expect(text).toContain(n);
  });

  it('un fichier introuvable ne coupe pas l’export : listé sans empreinte', async () => {
    addDoc({ origin: 'GENERATED', generated_doc_type: 'LEASE_HABITATION', document_number: 'BAIL-001' }, null);
    addDoc({ origin: 'UPLOADED' }, Buffer.from('ok'));
    const { names, read } = await run();
    const lines = read('00-sommaire.csv').toString('utf8').split('\r\n');
    const missing = lines.find(l => l.includes('fichier introuvable'))!;
    expect(missing.startsWith('01-contrat/001-LEASE_HABITATION-BAIL-001.pdf;')).toBe(true);
    expect(missing).not.toMatch(/[0-9a-f]{64}/);
    expect(names).not.toContain('01-contrat/001-LEASE_HABITATION-BAIL-001.pdf');
    expect(names.filter(n => n.startsWith('09-pieces/'))).toHaveLength(1);
  });

  it('journalise l’export (clé dédiée, sans kind), sans chemin, après succès', async () => {
    addDoc({}, Buffer.from('abc'));
    await run();
    expect(logAuditEvent).toHaveBeenCalledTimes(1);
    const entry = logAuditEvent.mock.calls[0][0];
    expect(entry).toMatchObject({
      actionKey: 'RENTAL_LEASE_DOSSIER_EXPORTED',
      entityType: 'RENTAL_LEASE',
      entityId: LEASE,
      tenantId: T_A,
      actorUserId: USER
    });
    expect(entry.payload).toEqual({ fileCount: 1, totalBytes: 3, litigationIncluded: false });
  });

  it('erreur en cours de flux : destroy du flux, rejet, pas d’audit', async () => {
    addDoc({}, Buffer.from('abc'));
    const prepared = await prepareLeaseDossierExport({ tenantId: T_A, leaseId: LEASE, actorUserId: USER });
    disk.set(db.rentalDocument[0].id, Buffer.alloc(0));
    const failing = new Error('disque en panne');
    const spy = jest.spyOn(Buffer, 'from');
    spy.mockImplementationOnce(() => {
      throw failing;
    });
    const sink = new Sink();
    await expect(prepared.pipeTo(sink)).rejects.toBe(failing);
    spy.mockRestore();
    expect(sink.destroyed).toBe(true);
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it('garde-fou : abandon si les octets réellement lus dépassent la limite', async () => {
    addDoc({ size_bytes: 1 }, Buffer.alloc(1));
    addDoc({ size_bytes: 1 }, Buffer.alloc(1));
    // Taille stockée fausse (1) : la lecture réelle dépasse 500 Mo.
    const big = Buffer.alloc(0);
    Object.defineProperty(big, 'length', { value: DOSSIER_MAX_TOTAL_BYTES + 1 });
    disk.set(db.rentalDocument[0].id, big);
    disk.set(db.rentalDocument[1].id, Buffer.alloc(1));
    const prepared = await prepareLeaseDossierExport({ tenantId: T_A, leaseId: LEASE, actorUserId: USER });
    const sink = new Sink();
    const error: any = await prepared.pipeTo(sink).catch(e => e);
    expect(error.statusCode).toBe(413);
    expect(sink.destroyed).toBe(true);
    expect(fileReads).toHaveLength(1);
  });
});

describe('contentieux', () => {
  const caseId = uid();
  function seedLitigation(): { secretIds: string[] } {
    const secretIds = [
      addDoc({ origin: 'UPLOADED', legal_case_id: caseId, document_number: 'SECRET-A' }).id,
      addDoc({
        origin: 'GENERATED',
        generated_doc_type: 'LEASE_END_NOTICE',
        legal_case_step_id: uid(),
        document_number: 'SECRET-B'
      }).id,
      addDoc({ origin: 'UPLOADED', payment_plan_id: 'plan-1', document_number: 'SECRET-C' }).id
    ];
    db.rentalPaymentPlan.push({ id: 'plan-1', tenantId: T_A, leaseId: LEASE, legalCaseId: caseId });
    // Le where utilise la relation `paymentPlan` : la ligne la porte, comme Prisma.
    db.rentalDocument.find(d => d.document_number === 'SECRET-C')!.paymentPlan = { legalCaseId: caseId };
    addDoc({ origin: 'UPLOADED', payment_plan_id: 'plan-2', document_number: 'VISIBLE-PLAN' }).paymentPlan = {
      legalCaseId: null
    };
    addDoc({ origin: 'UPLOADED', document_number: 'VISIBLE' });
    db.legalCase.push({
      id: caseId,
      tenantId: T_A,
      leaseId: LEASE,
      reference: 'CTX-2026-0001',
      reason: 'UNPAID_RENT',
      track: 'JUDICIAL',
      status: 'OPEN',
      phase: 'JUDICIAL',
      currentStepCode: null,
      nextDeadline: null,
      outcome: null,
      claimAtOpening: '1000.00',
      court: 'TPI',
      docketNumber: 'RG1',
      openedAt: new Date('2026-05-01'),
      closedAt: null
    });
    db.legalCaseHearing.push({
      id: uid(),
      tenantId: T_A,
      legalCaseId: caseId,
      scheduledAt: new Date('2026-07-01'),
      court: 'TPI',
      chamber: null,
      purpose: 'Audience',
      result: 'PENDING',
      resultNote: null
    });
    db.auditLog.push({
      id: uid(),
      tenantId: T_A,
      visibility: 'TENANT',
      entityId: LEASE,
      entityType: 'RENTAL_LEASE',
      actionKey: 'LEGAL_CASE_OPENED',
      outcome: 'SUCCESS',
      actorLabel: 'Moi',
      actorType: 'USER',
      createdAt: new Date('2026-05-01')
    });
    db.auditLog.push({
      id: uid(),
      tenantId: T_A,
      visibility: 'TENANT',
      entityId: caseId,
      entityType: 'LegalCase',
      actionKey: 'X',
      outcome: 'SUCCESS',
      actorLabel: 'Moi',
      actorType: 'USER',
      createdAt: new Date('2026-05-02')
    });
    return { secretIds };
  }

  it('sans RENTAL_LITIGATION_VIEW : omis de la requête, jamais lus, absents de l’archive et du sommaire', async () => {
    const { secretIds } = seedLitigation();
    const { names, read } = await run();
    for (const id of secretIds) expect(fileReads).not.toContain(id);
    expect(fileReads).toHaveLength(2);
    expect(names.some(n => n.startsWith('08-procedure'))).toBe(false);
    const csv = read('00-sommaire.csv').toString('utf8');
    const pdf = pdfTextOf(read('00-sommaire.pdf'));
    for (const text of [csv, pdf, names.join('\n')]) {
      expect(text).not.toMatch(/SECRET|procedure|contentieux|CTX-2026|litige|LEGAL/i);
    }
    expect(read('10-journal.csv').toString('utf8')).not.toMatch(/LEGAL/);
    const docQuery = calls.find(c => c.model === 'rentalDocument')!;
    expect(JSON.stringify(docQuery.where)).toContain('legal_case_id');
    expect(logAuditEvent.mock.calls[0][0].payload.litigationIncluded).toBe(false);
    expect(logAuditEvent.mock.calls[0][0].payload.fileCount).toBe(2);
    expect(calls.some(c => c.model === 'legalCase')).toBe(false);
  });

  it('avec le droit : 08-procedure/ présent (documents, dossiers, audiences) et au sommaire', async () => {
    hasPermission.mockImplementation(async (_u: string, key: string) => key === 'RENTAL_LITIGATION_VIEW');
    const { secretIds } = seedLitigation();
    const { names, read } = await run();
    for (const id of secretIds) expect(fileReads).toContain(id);
    expect(names.filter(n => n.startsWith('08-procedure/') && n.endsWith('.pdf'))).toHaveLength(3);
    expect(names).toEqual(
      expect.arrayContaining([
        '08-procedure/dossiers.csv',
        '08-procedure/etapes.csv',
        '08-procedure/audiences.csv',
        '08-procedure/frais.csv'
      ])
    );
    expect(read('08-procedure/dossiers.csv').toString('utf8')).toContain('CTX-2026-0001');
    const summary = read('00-sommaire.csv').toString('utf8');
    expect(summary).toContain('08-procedure/dossiers.csv');
    expect(summary).toContain('SECRET-A');
    expect(read('10-journal.csv').toString('utf8')).toContain('LEGAL_CASE_OPENED');
    expect(logAuditEvent.mock.calls[0][0].payload.litigationIncluded).toBe(true);
    expect(hasPermission).toHaveBeenCalledWith(USER, 'RENTAL_LITIGATION_VIEW', T_A);
  });
});

describe('aucune écriture disque', () => {
  it('les sources n’utilisent ni fichier temporaire ni écriture', () => {
    for (const file of ['dossier-export.ts', 'dossier-summary-pdf.ts']) {
      const source = readFileSync(path.join(__dirname, '../../src/lib/lease-endings/archive', file), 'utf8');
      const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(code).not.toMatch(
        /writeFile|createWriteStream|mkdtemp|tmpdir|appendFile|mkdir|require\('fs'\)|fs\/promises/
      );
      // Lecture de la taille (stat) seule admise : jamais d'autre appel au module fs.
      expect(code).not.toMatch(/fsp\.(?!stat\()/);
      expect(code.match(/from 'fs'/g) ?? []).toHaveLength(file === 'dossier-export.ts' ? 1 : 0);
    }
  });
});

// Texte posé par drawText (chaînes hexadécimales des polices standard).
function pdfTextOf(bytes: Buffer): string {
  const { inflateSync } = require('zlib') as typeof import('zlib');
  const raw = bytes.toString('latin1');
  let out = '';
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let content: string;
    try {
      content = inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
    } catch {
      continue;
    }
    for (const tj of content.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) out += Buffer.from(tj[1], 'hex').toString('latin1');
  }
  return out;
}
