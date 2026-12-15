import { t } from '../../../i18n';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../../middleware/error-middleware';
import { hasPermission } from '../../../services/permission-service';
import { prisma } from '../../../utils/database';
import { assertBelongsToTenant } from '../../../utils/tenant-ownership';
import { SIGNABLE_DOC_TYPES } from '../../lease-endings/documents/doc-type-registry';
import { isUuid } from './guards';
import { registerSignatureSource } from './registry';
import type { DefaultSigner, SignatureDocumentSource } from './types';

/**
 * Source « document locatif » (`RENTAL_DOCUMENT`, spec 053, plan.md §16 T4) : un document
 * GÉNÉRÉ du dossier d'un bail, déjà rendu en DOCX (avenant de renouvellement, protocole
 * d'accord, procès-verbal de remise des clés), converti en PDF puis envoyé en signature
 * électronique. Le noyau (spec 044) ne dépend que de `loadSource` : le PDF vient du fichier
 * du `RentalDocument`, figé à l'envoi, comme pour le contrat de bail.
 *
 * Seuls les types listés dans `SIGNABLE_DOC_TYPES` partent en signature. Le protocole d'accord
 * (`PAYMENT_PLAN_AGREEMENT`) porte le dossier contentieux de son échéancier : l'envoyer en
 * signature, lire ses signataires ou son PDF exige `RENTAL_LITIGATION_MANAGE` (sinon la même 404
 * qu'un document inexistant). Une fois la demande
 * scellée, `onSealed` pose `metadata.signature = { requestId, signedAt }` sur le document :
 * il n'est alors plus remplaçable (`supersedePrevious` du générateur) ni signable une seconde fois.
 *
 * `document-generation-service` et `lib/pdf-convert` sont importés à l'usage : le premier
 * importe lui-même l'annulation des demandes (cycle d'imports sinon).
 */

const NOT_FOUND = () => t('Document introuvable.');

const SELECT = {
  id: true,
  lease_id: true,
  legal_case_id: true,
  payment_plan_id: true,
  status: true,
  origin: true,
  generated_doc_type: true,
  document_number: true,
  title: true,
  mime_type: true,
  file_hash: true,
  metadata: true
} as const;

function signatureOf(metadata: unknown): { requestId?: string; signedAt?: string } | null {
  const signature = (metadata as { signature?: unknown } | null)?.signature;
  return signature && typeof signature === 'object' ? (signature as { requestId?: string; signedAt?: string }) : null;
}

async function findDocument(tenantId: string, targetId: string) {
  if (!isUuid(targetId)) return null;
  return prisma.rentalDocument.findFirst({ where: { id: targetId, tenant_id: tenantId }, select: SELECT });
}

const LITIGATION_MANAGE = 'RENTAL_LITIGATION_MANAGE';

/** Document de dossier ou d'échéancier : le droit du contentieux est exigé en plus de celui du document. */
async function assertLitigationAccess(
  ctx: { tenantId: string; userId: string },
  document: { legal_case_id: string | null; payment_plan_id: string | null }
): Promise<void> {
  if (!document.legal_case_id && !document.payment_plan_id) return;
  if (!(await hasPermission(ctx.userId, LITIGATION_MANAGE, ctx.tenantId))) throw new NotFoundError(NOT_FOUND());
}

type ClientUser = { fullName: string | null; email: string | null } | null | undefined;

function toSigner(role: string, user: ClientUser): DefaultSigner[] {
  return user ? [{ role, fullName: user.fullName ?? '', email: user.email, phone: null, contactId: null }] : [];
}

export const rentalDocumentSource: SignatureDocumentSource = {
  kind: 'RENTAL_DOCUMENT',
  targetType: 'RentalDocument',
  viewPermission: 'RENTAL_DOCUMENTS_VIEW',
  editPermission: 'RENTAL_DOCUMENTS_EDIT',
  feature: 'RENTAL',

  async assertTarget(ctx, targetId) {
    if (!isUuid(targetId)) throw new NotFoundError(NOT_FOUND());
    await assertBelongsToTenant(prisma, 'rentalDocument', targetId, ctx.tenantId, {
      tenantField: 'tenant_id',
      message: NOT_FOUND()
    });
    const document = await findDocument(ctx.tenantId, targetId);
    if (!document) throw new NotFoundError(NOT_FOUND());
    await assertLitigationAccess(ctx, document);
    if (!document.generated_doc_type || !SIGNABLE_DOC_TYPES.has(document.generated_doc_type)) {
      throw new BadRequestError(t('Ce document ne peut pas être envoyé en signature électronique.'));
    }
    if (document.status !== 'FINAL' || !document.lease_id) {
      throw new BadRequestError(t('Seul le document en vigueur peut être envoyé en signature.'));
    }
    // Pas de seconde signature : `onSealed` réécrirait la preuve du document déjà signé.
    if (signatureOf(document.metadata)) {
      throw new ConflictError(
        t('Ce document est déjà signé : il ne peut pas être envoyé une seconde fois en signature.')
      );
    }
  },

  async loadSource(ctx, targetId) {
    const document = await findDocument(ctx.tenantId, targetId);
    if (!document) throw new NotFoundError(NOT_FOUND());
    await assertLitigationAccess(ctx, document);
    const { getDocumentFile } = await import('../../../services/document-generation-service');
    const { convertDocxToPdf } = await import('../../pdf-convert');
    const file = await getDocumentFile(ctx.tenantId, document.id, { ignoreLitigationScope: true });
    const pdf = document.mime_type === 'application/pdf' ? file : await convertDocxToPdf(file);
    if (pdf.subarray(0, 4).toString('latin1') !== '%PDF') {
      throw new AppError(t('La conversion du document en PDF a échoué.'), 502, 'SERVICE_UNAVAILABLE');
    }
    return {
      documentId: document.id,
      documentHash: document.file_hash ?? null,
      pdf,
      title: document.title
        ? `${document.title}${document.document_number ? ` ${document.document_number}` : ''}`
        : t('Document {{number}}', { number: document.document_number ?? '' })
    };
  },

  /** Locataire, co-locataires et bailleur du bail du document (e-mail de leur compte). */
  async defaultSigners(ctx, targetId) {
    const document = await findDocument(ctx.tenantId, targetId);
    if (!document?.lease_id) throw new NotFoundError(NOT_FOUND());
    await assertLitigationAccess(ctx, document);
    const lease = await prisma.rentalLease.findFirst({
      where: { id: document.lease_id, tenant_id: ctx.tenantId },
      select: {
        primaryRenter: { select: { user: { select: { fullName: true, email: true } } } },
        ownerClient: { select: { user: { select: { fullName: true, email: true } } } },
        coRenters: { select: { renterClient: { select: { user: { select: { fullName: true, email: true } } } } } }
      }
    });
    if (!lease) throw new NotFoundError(t('Bail introuvable.'));
    return [
      ...toSigner('LOCATAIRE', lease.primaryRenter?.user),
      ...lease.coRenters.flatMap(co => toSigner('CO_LOCATAIRE', co.renterClient?.user)),
      ...toSigner('BAILLEUR', lease.ownerClient?.user)
    ];
  },

  /** SG-R2 : document toujours FINAL et fichier inchangé depuis l'envoi. */
  async isSourceIntact(request) {
    if (!request.sourceDocumentId) return true;
    const document = await prisma.rentalDocument.findFirst({
      where: { id: request.sourceDocumentId, tenant_id: request.tenantId },
      select: { status: true, file_hash: true }
    });
    if (!document || document.status !== 'FINAL') return false;
    return !(request.sourceDocHash && document.file_hash !== request.sourceDocHash);
  },

  /** Idempotent : relit la ligne (agence + id), ne pose la preuve qu'une fois, sans écraser le reste de `metadata`. */
  async onSealed(tx, request, now) {
    const document = await tx.rentalDocument.findFirst({
      where: { id: request.targetId, tenant_id: request.tenantId },
      select: { metadata: true }
    });
    if (!document || signatureOf(document.metadata)) return;
    const metadata = { ...((document.metadata as Record<string, unknown> | null) ?? {}) };
    metadata.signature = { requestId: request.id, signedAt: now.toISOString() };
    await tx.rentalDocument.updateMany({
      where: { id: request.targetId, tenant_id: request.tenantId },
      data: { metadata: metadata as never }
    });
  }
};

registerSignatureSource(rentalDocumentSource);
