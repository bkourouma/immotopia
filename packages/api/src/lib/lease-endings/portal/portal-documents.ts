/**
 * Téléchargement des documents de fin de bail par les portails (spec 053, lot 7, contracts.md §10).
 *
 * Un document n'est servi que s'il est de l'agence, du périmètre du portail, GÉNÉRÉ, FINAL et
 * visible pour ce portail. Une pièce déposée (`UPLOADED`) n'est jamais servie. Identifiant mal
 * formé, hors périmètre ou non visible : la même 404. Lecture seule : aucune garde d'écriture.
 */
import { z } from 'zod';
import { NotFoundError } from '../../../middleware/error-middleware';
import { t } from '../../../i18n';
import { getDocumentFile } from '../../../services/document-generation-service';
import { prisma } from '../../../utils/database';
import type { OwnerPortalCtx, TenantPortalCtx } from './portal-shared';
import { loadTenantScopedLease } from './tenant-lease-ending';

export interface PortalDocumentFile {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}

const NOT_FOUND = 'Document introuvable.';
const guid = z.string().guid();

const DOC_SELECT = { id: true, file_path: true, document_number: true, mime_type: true } as const;

function knownId(value: string): string {
  const parsed = guid.safeParse(value);
  if (!parsed.success) throw new NotFoundError(t(NOT_FOUND));
  return parsed.data;
}

async function readFile(
  tenantId: string,
  document: { id: string; file_path: string | null; document_number: string | null; mime_type: string | null }
): Promise<PortalDocumentFile> {
  const buffer = await getDocumentFile(tenantId, document.id, { ignoreLitigationScope: true });
  const extension = document.file_path ? (document.file_path.split('.').pop() ?? 'pdf') : 'pdf';
  const fileName = document.document_number
    ? `${document.document_number}.${extension}`
    : `document-${document.id}.${extension}`;
  return { buffer, fileName, mimeType: document.mime_type || 'application/pdf' };
}

export async function getTenantPortalDocumentFile(
  ctx: TenantPortalCtx,
  documentIdParam: string
): Promise<PortalDocumentFile> {
  const documentId = knownId(documentIdParam);
  await loadTenantScopedLease(ctx);
  const document = await prisma.rentalDocument.findFirst({
    where: {
      id: documentId,
      tenant_id: ctx.tenantId,
      lease_id: ctx.leaseId,
      origin: 'GENERATED',
      status: 'FINAL',
      visible_to_tenant: true
    },
    select: DOC_SELECT
  });
  if (!document) throw new NotFoundError(t(NOT_FOUND));
  return readFile(ctx.tenantId, document);
}

export async function getOwnerPortalDocumentFile(
  ctx: OwnerPortalCtx,
  documentIdParam: string
): Promise<PortalDocumentFile> {
  const documentId = knownId(documentIdParam);
  if (ctx.propertyIds.length === 0) throw new NotFoundError(t(NOT_FOUND));
  const document = await prisma.rentalDocument.findFirst({
    where: {
      id: documentId,
      tenant_id: ctx.tenantId,
      lease: { tenant_id: ctx.tenantId, property_id: { in: ctx.propertyIds } },
      origin: 'GENERATED',
      status: 'FINAL',
      visible_to_owner: true
    },
    select: DOC_SELECT
  });
  if (!document) throw new NotFoundError(t(NOT_FOUND));
  return readFile(ctx.tenantId, document);
}
