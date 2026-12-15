/**
 * Pièces déposées d'un bail — spec 053, contracts.md §5.1 (lot 0, complet).
 *
 * Une pièce reçue (acte signifié, décision, accusé de réception, photo…) est un
 * `RentalDocument` d'origine `UPLOADED` (data-model.md §4.2) : une seule liste
 * des documents du bail, un seul téléchargement contrôlé. La liste et le
 * téléchargement couvrent aussi les documents GÉNÉRÉS du bail.
 *
 * Stockage : `uploads/rental/lease-attachments/<agence>/<bail>/<uuid>.<ext>`,
 * l'extension étant celle du type RÉEL détecté dans les octets
 * (`assertUploadMatchesDeclaredType`), jamais celle du nom fourni. La base garde
 * l'identifiant de stockage `/uploads/...` dans `file_url` (convention de
 * `lib/files/private-files.ts`, qui le relit) ; `file_path` reste réservé au
 * chemin disque des documents générés. Le dossier `/uploads/rental/...` n'est
 * jamais servi en statique (`middleware/uploads-access-middleware.ts`, liste
 * blanche) : le fichier sort seulement par la route de téléchargement.
 *
 * Droits, en plus de celui de la route (`RENTAL_DOCUMENTS_VIEW` / `_EDIT`) :
 *   - pièce portant un dossier contentieux (`legal_case_id`) : lecture avec
 *     `RENTAL_LITIGATION_VIEW`, dépôt et modification avec
 *     `RENTAL_LITIGATION_MANAGE` ; absent = 404, comme un objet inexistant ;
 *   - dépôt (ou modification) d'une pièce d'un congé ou d'une sortie :
 *     `RENTAL_LEASES_EDIT` ; absent = 403 (le bail est déjà vérifié).
 *
 * Tout identifiant (chemin ou corps) est relu dans l'agence ET dans le bail :
 * sinon 404. Un identifiant de chemin mal formé répond aussi 404.
 */
import { createHash, randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import { z } from 'zod';
import {
  LeaseExitStepCode,
  Prisma,
  RentalAttachmentCategory,
  RentalDocumentOrigin,
  RentalDocumentStatus,
  RentalDocumentType
} from '@prisma/client';
import { env } from '../../config/env';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../middleware/error-middleware';
import { hasPermission } from '../../services/permission-service';
import { getGeneratedDocumentsDir, getLegacyGeneratedDocumentsDir, isInsideDir } from '../../utils/assets-paths';
import { prisma } from '../../utils/database';
import { assertUploadMatchesDeclaredType, type UploadKind } from '../../utils/file-signature';
import { logger } from '../../utils/logger';
import { parsePagination } from '../../utils/pagination-helper';
import { getUploadsRoot } from '../../utils/project-root';
import { privateUploadPath, readPrivateUpload, type PrivateFile } from '../files/private-files';
import { assertLeaseWritable } from './lease-guards';

// ---------------------------------------------------------------------------
// Constantes et schémas
// ---------------------------------------------------------------------------

export const ATTACHMENTS_FOLDER = ['rental', 'lease-attachments'] as const;

/** Types réels acceptés : ceux du filtre `uploadDocument` (PDF, DOC, DOCX, JPEG, PNG, TIFF). */
export const ATTACHMENT_ALLOWED_KINDS: readonly UploadKind[] = ['pdf', 'doc', 'docx', 'jpg', 'png', 'tiff'];

const MIME_BY_KIND: Partial<Record<UploadKind, string>> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg',
  png: 'image/png',
  tiff: 'image/tiff'
};

const GENERATED_MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword'
};

const PERM = {
  litigationView: 'RENTAL_LITIGATION_VIEW',
  litigationManage: 'RENTAL_LITIGATION_MANAGE',
  leasesEdit: 'RENTAL_LEASES_EDIT'
} as const;

const MSG = {
  lease: 'Bail introuvable.',
  document: 'Document introuvable.',
  file: 'Fichier du document introuvable.',
  notice: 'Congé introuvable.',
  exit: 'Dossier de sortie introuvable.',
  exitStep: 'Étape de sortie introuvable.',
  legalCase: 'Dossier contentieux introuvable.',
  legalCaseStep: 'Étape du dossier contentieux introuvable.',
  paymentPlan: 'Échéancier introuvable.'
} as const;

const uuid = z.string().guid();

/** `AAAA-MM-JJ` d'un jour qui existe (le 2026-02-30 est refusé). */
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date attendue au format AAAA-MM-JJ.')
  .refine(value => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, 'Date invalide.');

const title = z
  .string()
  .max(200, 'Le titre ne dépasse pas 200 caractères.')
  .refine(value => value.trim().length > 0, 'Le titre est obligatoire.');

const description = z.string().max(2000, 'La description ne dépasse pas 2000 caractères.');

/** Champ `payload` (JSON) du dépôt, contracts.md §5.1. */
export const uploadLeaseAttachmentPayloadSchema = z
  .object({
    category: z.nativeEnum(RentalAttachmentCategory),
    title,
    documentDate: day.nullable().optional(),
    description: description.nullable().optional(),
    noticeId: uuid.nullable().optional(),
    exitId: uuid.nullable().optional(),
    exitStepCode: z.nativeEnum(LeaseExitStepCode).nullable().optional(),
    legalCaseId: uuid.nullable().optional(),
    legalCaseStepCode: z.string().min(1).max(60).nullable().optional(),
    paymentPlanId: uuid.nullable().optional(),
    visibleToTenant: z.boolean().optional(),
    visibleToOwner: z.boolean().optional()
  })
  .strict()
  .superRefine((value, ctx) => {
    // Présence seulement : sans risque sur une valeur brute (zod 4, voir lib/zod-compat.ts).
    if (value.exitStepCode != null && value.exitId == null) {
      ctx.addIssue({
        code: 'custom',
        path: ['exitStepCode'],
        message: 'Une étape de sortie exige le dossier de sortie.'
      });
    }
    if (value.legalCaseStepCode != null && value.legalCaseId == null) {
      ctx.addIssue({
        code: 'custom',
        path: ['legalCaseStepCode'],
        message: 'Une étape de contentieux exige le dossier contentieux.'
      });
    }
  });
export type UploadLeaseAttachmentPayload = z.infer<typeof uploadLeaseAttachmentPayloadSchema>;

/** Corps du PATCH, contracts.md §5.1. */
export const updateLeaseAttachmentSchema = z
  .object({
    title: title.optional(),
    category: z.nativeEnum(RentalAttachmentCategory).optional(),
    documentDate: day.nullable().optional(),
    description: description.nullable().optional(),
    visibleToTenant: z.boolean().optional(),
    visibleToOwner: z.boolean().optional()
  })
  .strict();
export type UpdateLeaseAttachmentInput = z.infer<typeof updateLeaseAttachmentSchema>;

/** Paramètres de la liste ; `page` et `limit` sont lus par `parsePagination`. */
export const listLeaseAttachmentsQuerySchema = z
  .object({
    origin: z.enum(['GENERATED', 'UPLOADED', 'ALL']).optional(),
    noticeId: uuid.optional(),
    exitId: uuid.optional(),
    legalCaseId: uuid.optional(),
    category: z.nativeEnum(RentalAttachmentCategory).optional(),
    page: z.string().optional(),
    limit: z.string().optional()
  })
  .strict();
export type ListLeaseAttachmentsQuery = z.infer<typeof listLeaseAttachmentsQuerySchema>;

/** Le champ `payload` arrive en texte dans le multipart : JSON puis schéma strict. */
export function parseUploadPayload(raw: unknown): UploadLeaseAttachmentPayload {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new BadRequestError('Le champ « payload » est obligatoire.', [
      { field: 'payload', message: 'Champ obligatoire.' }
    ]);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestError('Le champ « payload » doit être un JSON valide.', [
      { field: 'payload', message: 'JSON invalide.' }
    ]);
  }
  return uploadLeaseAttachmentPayloadSchema.parse(parsed);
}

// ---------------------------------------------------------------------------
// Forme publique : DocumentRef (contracts.md §0) — jamais de chemin disque
// ---------------------------------------------------------------------------

export const DOCUMENT_REF_SELECT = {
  id: true,
  origin: true,
  generated_doc_type: true,
  category: true,
  title: true,
  document_number: true,
  document_date: true,
  issued_at: true,
  mime_type: true,
  size_bytes: true,
  original_filename: true,
  file_hash: true,
  visible_to_tenant: true,
  visible_to_owner: true,
  created_at: true,
  createdBy: { select: { id: true, fullName: true } }
} satisfies Prisma.RentalDocumentSelect;

type StoredDocumentRef = Prisma.RentalDocumentGetPayload<{ select: typeof DOCUMENT_REF_SELECT }>;

export interface DocumentRef {
  id: string;
  origin: RentalDocumentOrigin;
  generatedDocType: string | null;
  category: RentalAttachmentCategory | null;
  title: string | null;
  documentNumber: string | null;
  documentDate: string | null;
  issuedAt: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  originalFilename: string | null;
  fileHash: string | null;
  visibleToTenant: boolean;
  visibleToOwner: boolean;
  createdBy: { id: string; fullName: string | null } | null;
  createdAt: string;
  downloadPath: string;
}

export function attachmentDownloadPath(tenantId: string, leaseId: string, documentId: string): string {
  return `/tenants/${tenantId}/rental/leases/${leaseId}/attachments/${documentId}/download`;
}

export function toDocumentRef(document: StoredDocumentRef, tenantId: string, leaseId: string): DocumentRef {
  return {
    id: document.id,
    origin: document.origin,
    generatedDocType: document.generated_doc_type,
    category: document.category,
    title: document.title,
    documentNumber: document.document_number,
    documentDate: document.document_date ? document.document_date.toISOString().slice(0, 10) : null,
    issuedAt: document.issued_at ? document.issued_at.toISOString() : null,
    mimeType: document.mime_type,
    sizeBytes: document.size_bytes,
    originalFilename: document.original_filename,
    fileHash: document.file_hash,
    visibleToTenant: document.visible_to_tenant,
    visibleToOwner: document.visible_to_owner,
    createdBy: document.createdBy ? { id: document.createdBy.id, fullName: document.createdBy.fullName } : null,
    createdAt: document.created_at.toISOString(),
    downloadPath: attachmentDownloadPath(tenantId, leaseId, document.id)
  };
}

// ---------------------------------------------------------------------------
// Aides : identifiants, droits, bail
// ---------------------------------------------------------------------------

export interface AttachmentActor {
  userId: string;
}

/** Identifiant de chemin mal formé = 404, comme un objet d'une autre agence. */
function assertPathId(value: string | undefined, message: string): string {
  if (!value || !uuid.safeParse(value).success) throw new NotFoundError(message);
  return value;
}

/** Droits complémentaires lus une fois par requête (`hasPermission`, logique existante). */
function permissionChecker(actor: AttachmentActor, tenantId: string) {
  const cache = new Map<string, Promise<boolean>>();
  return (key: string): Promise<boolean> => {
    let pending = cache.get(key);
    if (!pending) {
      pending = hasPermission(actor.userId, key, tenantId);
      cache.set(key, pending);
    }
    return pending;
  };
}

async function assertLeaseInTenant(tenantId: string, leaseId: string): Promise<void> {
  const lease = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { id: true }
  });
  if (!lease) throw new NotFoundError(MSG.lease);
}

/** Segment de dossier sûr (agence) : jamais de séparateur ni de `..`. */
function safeFolderSegment(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw new NotFoundError(MSG.lease);
  return value;
}

/**
 * Nom d'origine nettoyé : sans dossier (ni `/` ni `\`), sans caractère de
 * contrôle ni réservé, 255 caractères au plus ; `null` s'il ne reste rien.
 */
export function sanitizeOriginalFilename(name: string | null | undefined): string | null {
  if (!name) return null;
  const base = name.split(/[/\\]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  if (!cleaned || cleaned === '.' || cleaned === '..') return null;
  if (cleaned.length <= 255) return cleaned;
  const extension = path.extname(cleaned);
  return extension && extension.length < 20
    ? `${cleaned.slice(0, 255 - extension.length)}${extension}`
    : cleaned.slice(0, 255);
}

const toDay = (value: string | null | undefined): Date | null | undefined =>
  value === undefined ? undefined : value === null ? null : new Date(`${value}T00:00:00.000Z`);

// ---------------------------------------------------------------------------
// Rattachements du dépôt : même agence ET même bail
// ---------------------------------------------------------------------------

interface ResolvedLinks {
  notice_id: string | null;
  exit_id: string | null;
  exit_step_id: string | null;
  legal_case_id: string | null;
  legal_case_step_id: string | null;
  payment_plan_id: string | null;
}

async function resolveLinks(
  tenantId: string,
  leaseId: string,
  payload: UploadLeaseAttachmentPayload
): Promise<ResolvedLinks & { legalCaseFromPlan: boolean }> {
  const links: ResolvedLinks = {
    notice_id: null,
    exit_id: null,
    exit_step_id: null,
    legal_case_id: null,
    legal_case_step_id: null,
    payment_plan_id: null
  };

  if (payload.noticeId) {
    const notice = await prisma.leaseNotice.findFirst({
      where: { id: payload.noticeId, tenantId, leaseId },
      select: { id: true }
    });
    if (!notice) throw new NotFoundError(MSG.notice);
    links.notice_id = notice.id;
  }

  if (payload.exitId) {
    const exit = await prisma.leaseExit.findFirst({
      where: { id: payload.exitId, tenantId, leaseId },
      select: { id: true }
    });
    if (!exit) throw new NotFoundError(MSG.exit);
    links.exit_id = exit.id;
    if (payload.exitStepCode) {
      const step = await prisma.leaseExitStep.findFirst({
        where: { exitId: exit.id, tenantId, code: payload.exitStepCode },
        select: { id: true }
      });
      if (!step) throw new NotFoundError(MSG.exitStep);
      links.exit_step_id = step.id;
    }
  }

  if (payload.legalCaseId) {
    const legalCase = await prisma.legalCase.findFirst({
      where: { id: payload.legalCaseId, tenantId, leaseId },
      select: { id: true }
    });
    if (!legalCase) throw new NotFoundError(MSG.legalCase);
    links.legal_case_id = legalCase.id;
    if (payload.legalCaseStepCode) {
      const step = await prisma.legalCaseStep.findFirst({
        where: { legalCaseId: legalCase.id, tenantId, code: payload.legalCaseStepCode },
        select: { id: true }
      });
      if (!step) throw new NotFoundError(MSG.legalCaseStep);
      links.legal_case_step_id = step.id;
    }
  }

  let legalCaseFromPlan = false;
  if (payload.paymentPlanId) {
    const plan = await prisma.rentalPaymentPlan.findFirst({
      where: { id: payload.paymentPlanId, tenantId, leaseId },
      select: { id: true, legalCaseId: true }
    });
    if (!plan) throw new NotFoundError(MSG.paymentPlan);
    links.payment_plan_id = plan.id;
    if (plan.legalCaseId) {
      if (links.legal_case_id && links.legal_case_id !== plan.legalCaseId) {
        throw new BadRequestError("L'échéancier relève d'un autre dossier contentieux.", [
          { field: 'paymentPlanId', message: "L'échéancier relève d'un autre dossier contentieux." }
        ]);
      }
      // Un échéancier de contentieux rend la pièce contentieuse : elle en prend la protection.
      if (!links.legal_case_id) legalCaseFromPlan = true;
      links.legal_case_id = plan.legalCaseId;
    }
  }

  return { ...links, legalCaseFromPlan };
}

// ---------------------------------------------------------------------------
// Fichiers
// ---------------------------------------------------------------------------

async function writeAttachmentFile(
  tenantId: string,
  leaseId: string,
  extension: string,
  buffer: Buffer
): Promise<{ fileUrl: string; absolute: string }> {
  const segments = [...ATTACHMENTS_FOLDER, safeFolderSegment(tenantId), leaseId];
  const directory = path.join(getUploadsRoot(env.UPLOADS_DIR), ...segments);
  await fs.mkdir(directory, { recursive: true });
  const fileName = `${randomUUID()}${extension}`;
  const absolute = path.join(directory, fileName);
  await fs.writeFile(absolute, buffer, { flag: 'wx' });
  return { fileUrl: `/uploads/${segments.join('/')}/${fileName}`, absolute };
}

async function removeQuietly(absolute: string): Promise<void> {
  await fs.unlink(absolute).catch(error => {
    logger.warn('[lease-attachments] nettoyage du fichier en échec', {
      code: (error as NodeJS.ErrnoException)?.code
    });
  });
}

/** Nom de téléchargement sûr, avec l'extension du fichier stocké. */
function downloadName(requested: string | null | undefined, extension: string): string {
  const cleaned = (requested ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim();
  if (!cleaned) return `document${extension}`;
  return path.extname(cleaned).toLowerCase() === extension ? cleaned : `${cleaned}${extension}`;
}

/**
 * Fichier d'un document GÉNÉRÉ : chemin disque (`file_path`) écrit par
 * `saveGeneratedDocument`, relu seulement s'il est dans le dossier des
 * documents générés DE L'AGENCE (volume ou ancien emplacement). Absent,
 * hors dossier ou illisible : 404, sans dire pourquoi.
 */
async function readGeneratedFile(
  tenantId: string,
  document: { file_path: string | null; document_number: string | null; title: string | null; mime_type: string | null }
): Promise<PrivateFile> {
  if (!document.file_path) throw new NotFoundError(MSG.file);
  const resolved = path.resolve(document.file_path);
  const allowed = [getGeneratedDocumentsDir(), getLegacyGeneratedDocumentsDir()].some(base =>
    isInsideDir(resolved, path.join(base, tenantId))
  );
  if (!allowed) throw new NotFoundError(MSG.file);
  let buffer: Buffer;
  try {
    buffer = await fs.readFile(resolved);
  } catch {
    throw new NotFoundError(MSG.file);
  }
  const extension = path.extname(resolved).toLowerCase();
  return {
    buffer,
    fileName: downloadName(document.document_number ?? document.title, extension),
    mimeType: GENERATED_MIME_BY_EXTENSION[extension] ?? 'application/octet-stream'
  };
}

// ---------------------------------------------------------------------------
// Dépôt
// ---------------------------------------------------------------------------

export interface UploadedFileInput {
  buffer: Buffer;
  mimetype: string;
  originalname?: string;
}

export async function uploadLeaseAttachment(
  tenantId: string,
  leaseIdParam: string,
  payload: UploadLeaseAttachmentPayload,
  file: UploadedFileInput | undefined,
  actor: AttachmentActor
): Promise<DocumentRef> {
  const leaseId = assertPathId(leaseIdParam, MSG.lease);
  if (!file?.buffer || file.buffer.length === 0) {
    throw new BadRequestError('Le fichier est obligatoire.', [{ field: 'file', message: 'Fichier manquant.' }]);
  }
  // Type RÉEL (octets magiques), conforme au type déclaré et à la liste autorisée : sinon 400.
  const verified = assertUploadMatchesDeclaredType(file, { allowedKinds: ATTACHMENT_ALLOWED_KINDS });

  await assertLeaseInTenant(tenantId, leaseId);
  const can = permissionChecker(actor, tenantId);

  // Contentieux : sans le droit, le dossier « n'existe pas » (404, critère 10).
  if (payload.legalCaseId && !(await can(PERM.litigationManage))) throw new NotFoundError(MSG.legalCase);
  if ((payload.noticeId || payload.exitId) && !(await can(PERM.leasesEdit))) {
    throw new ForbiddenError('Déposer une pièce sur un congé ou une sortie exige le droit de modifier les baux.');
  }

  const { legalCaseFromPlan, ...links } = await resolveLinks(tenantId, leaseId, payload);
  if (legalCaseFromPlan && !(await can(PERM.litigationManage))) throw new NotFoundError(MSG.paymentPlan);

  const stored = await writeAttachmentFile(tenantId, leaseId, verified.extension, file.buffer);
  try {
    const document = await prisma.$transaction(async tx => {
      await assertLeaseWritable(tx, tenantId, leaseId);
      return tx.rentalDocument.create({
        data: {
          tenant_id: tenantId,
          lease_id: leaseId,
          origin: RentalDocumentOrigin.UPLOADED,
          type: RentalDocumentType.OTHER,
          status: RentalDocumentStatus.FINAL,
          document_number: null,
          category: payload.category,
          title: payload.title.trim(),
          description: payload.description?.trim() || null,
          document_date: toDay(payload.documentDate) ?? null,
          original_filename: sanitizeOriginalFilename(file.originalname),
          size_bytes: file.buffer.length,
          mime_type: MIME_BY_KIND[verified.kind] ?? 'application/octet-stream',
          file_hash: createHash('sha256').update(file.buffer).digest('hex'),
          file_url: stored.fileUrl,
          visible_to_tenant: payload.visibleToTenant ?? false,
          visible_to_owner: payload.visibleToOwner ?? false,
          ...links,
          created_by_user_id: actor.userId
        },
        select: DOCUMENT_REF_SELECT
      });
    });
    return toDocumentRef(document, tenantId, leaseId);
  } catch (error) {
    // Bail clos, contrainte, panne : aucun fichier orphelin.
    await removeQuietly(stored.absolute);
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Liste
// ---------------------------------------------------------------------------

export interface DocumentRefPage {
  items: DocumentRef[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export async function listLeaseAttachments(
  tenantId: string,
  leaseIdParam: string,
  query: ListLeaseAttachmentsQuery,
  actor: AttachmentActor
): Promise<DocumentRefPage> {
  const leaseId = assertPathId(leaseIdParam, MSG.lease);
  const { page, limit } = parsePagination(query, { defaultPage: 1, defaultLimit: 50 });
  await assertLeaseInTenant(tenantId, leaseId);
  const canViewLitigation = await permissionChecker(actor, tenantId)(PERM.litigationView);

  const and: Prisma.RentalDocumentWhereInput[] = [];
  if (query.legalCaseId) and.push({ legal_case_id: query.legalCaseId });
  // Pièces de contentieux exclues DANS la requête : le total ne les compte pas non plus.
  if (!canViewLitigation) and.push({ legal_case_id: null });

  const where: Prisma.RentalDocumentWhereInput = {
    tenant_id: tenantId,
    lease_id: leaseId,
    // Une pièce annulée ou remplacée ne s'affiche plus (DocumentRef ne porte pas de statut).
    status: { notIn: [RentalDocumentStatus.VOID, RentalDocumentStatus.SUPERSEDED] },
    ...(query.origin && query.origin !== 'ALL' ? { origin: query.origin } : {}),
    ...(query.noticeId ? { notice_id: query.noticeId } : {}),
    ...(query.exitId ? { exit_id: query.exitId } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(and.length ? { AND: and } : {})
  };

  const [total, documents] = await Promise.all([
    prisma.rentalDocument.count({ where }),
    prisma.rentalDocument.findMany({
      where,
      select: DOCUMENT_REF_SELECT,
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit
    })
  ]);

  return {
    items: documents.map(document => toDocumentRef(document, tenantId, leaseId)),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) }
  };
}

// ---------------------------------------------------------------------------
// Téléchargement
// ---------------------------------------------------------------------------

/**
 * Fichier d'un document du bail, déposé ou généré, après contrôle des droits.
 * Exporté pour l'export du dossier (lot 6) et les portails (lot 7), qui
 * ajoutent leurs propres contrôles de visibilité.
 */
export async function getLeaseAttachmentFile(
  tenantId: string,
  leaseIdParam: string,
  documentIdParam: string,
  actor: AttachmentActor
): Promise<PrivateFile> {
  const leaseId = assertPathId(leaseIdParam, MSG.document);
  const documentId = assertPathId(documentIdParam, MSG.document);

  const document = await prisma.rentalDocument.findFirst({
    where: { id: documentId, tenant_id: tenantId, lease_id: leaseId },
    select: {
      id: true,
      origin: true,
      legal_case_id: true,
      file_path: true,
      file_url: true,
      original_filename: true,
      document_number: true,
      title: true,
      mime_type: true
    }
  });
  if (!document) throw new NotFoundError(MSG.document);
  if (document.legal_case_id && !(await permissionChecker(actor, tenantId)(PERM.litigationView))) {
    throw new NotFoundError(MSG.document);
  }

  if (document.origin === RentalDocumentOrigin.UPLOADED) {
    // Relu seulement dans le dossier de CE bail de CETTE agence.
    const relative = privateUploadPath(document.file_url, [...ATTACHMENTS_FOLDER, tenantId, leaseId]);
    return readPrivateUpload(relative, document.original_filename ?? document.title, MSG.file);
  }
  return readGeneratedFile(tenantId, document);
}

// ---------------------------------------------------------------------------
// Modification
// ---------------------------------------------------------------------------

export async function updateLeaseAttachment(
  tenantId: string,
  leaseIdParam: string,
  documentIdParam: string,
  input: UpdateLeaseAttachmentInput,
  actor: AttachmentActor
): Promise<DocumentRef> {
  const leaseId = assertPathId(leaseIdParam, MSG.document);
  const documentId = assertPathId(documentIdParam, MSG.document);

  const document = await prisma.rentalDocument.findFirst({
    where: { id: documentId, tenant_id: tenantId, lease_id: leaseId },
    select: { id: true, origin: true, legal_case_id: true, notice_id: true, exit_id: true }
  });
  if (!document) throw new NotFoundError(MSG.document);
  const can = permissionChecker(actor, tenantId);
  if (document.legal_case_id && !(await can(PERM.litigationManage))) throw new NotFoundError(MSG.document);
  if (document.origin !== RentalDocumentOrigin.UPLOADED) {
    throw new BadRequestError('Un document généré ne se modifie pas.');
  }
  if ((document.notice_id || document.exit_id) && !(await can(PERM.leasesEdit))) {
    throw new ForbiddenError("Modifier une pièce d'un congé ou d'une sortie exige le droit de modifier les baux.");
  }

  const data: Prisma.RentalDocumentUpdateInput = {};
  if (input.title !== undefined) data.title = input.title.trim();
  if (input.category !== undefined) data.category = input.category;
  if (input.documentDate !== undefined) data.document_date = toDay(input.documentDate);
  if (input.description !== undefined) data.description = input.description?.trim() || null;
  if (input.visibleToTenant !== undefined) data.visible_to_tenant = input.visibleToTenant;
  if (input.visibleToOwner !== undefined) data.visible_to_owner = input.visibleToOwner;
  if (Object.keys(data).length === 0) throw new BadRequestError('Aucune modification demandée.');

  const updated = await prisma.$transaction(async tx => {
    await assertLeaseWritable(tx, tenantId, leaseId);
    return tx.rentalDocument.update({
      where: { id: document.id, tenant_id: tenantId },
      data,
      select: DOCUMENT_REF_SELECT
    });
  });
  return toDocumentRef(updated, tenantId, leaseId);
}
