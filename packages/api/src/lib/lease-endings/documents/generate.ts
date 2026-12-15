import { promises as fs } from 'fs';
import {
  DocumentType,
  RentalDocumentOrigin,
  RentalDocumentStatus,
  type Prisma,
  type RentalDocumentType
} from '@prisma/client';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../../middleware/error-middleware';
import { hasPermission } from '../../../services/permission-service';
import { getGeneratedDocumentsDir, isInsideDir } from '../../../utils/assets-paths';
import { prisma } from '../../../utils/database';
import { logger } from '../../../utils/logger';
import { LEASE_ENDING_TEMPLATE_META } from '../../documents/lease-ending-content/meta';
import { assertLeaseWritable } from '../lease-guards';
import { buildLeaseEndingContextDetailed } from './context';
import { getLeaseEndingDocTypeInfo, SIGNABLE_DOC_TYPES, type LeaseEndingDocTypeInfo } from './doc-type-registry';
import type { LeaseEndingLinks } from './types';

/**
 * Spec 053, partie G : les 20 modèles de fin de bail. Le générateur (lot 5) choisit le
 * modèle, construit le contexte (`context.ts`), attribue le numéro, rend le DOCX, le
 * range hors du dossier public et crée le `RentalDocument` rattaché au bail et à sa
 * source, visible dans les portails selon data-model.md §6.
 */
export const LEASE_ENDING_DOC_TYPES = [
  DocumentType.LEASE_END_NOTICE,
  DocumentType.OWNER_END_INSTRUCTION_REQUEST,
  DocumentType.RENEWAL_PROPOSAL,
  DocumentType.RENEWAL_ADDENDUM,
  DocumentType.LANDLORD_REPOSSESSION_NOTICE,
  DocumentType.NON_RENEWAL_NOTICE,
  DocumentType.TENANT_NOTICE_ACKNOWLEDGMENT,
  DocumentType.RENEWAL_REQUEST_RESPONSE,
  DocumentType.EXIT_INSPECTION_CONVOCATION,
  DocumentType.KEYS_HANDOVER_REPORT,
  DocumentType.EXIT_FINAL_STATEMENT,
  DocumentType.DEPOSIT_REFUND_LETTER,
  DocumentType.LEASE_END_CERTIFICATE,
  DocumentType.PAYMENT_FORMAL_NOTICE,
  DocumentType.TERMINATION_REQUEST_LETTER,
  DocumentType.PAYMENT_PLAN_AGREEMENT,
  DocumentType.VACATE_COMMITMENT,
  DocumentType.LEGAL_TRANSMITTAL_SLIP,
  DocumentType.LEGAL_CASE_FOLLOWUP_SHEET,
  DocumentType.LEASE_AMENDMENT
] as const satisfies readonly DocumentType[];

export type LeaseEndingDocType = (typeof LEASE_ENDING_DOC_TYPES)[number];

const LEASE_ENDING_DOC_TYPE_SET: ReadonlySet<DocumentType> = new Set<DocumentType>(LEASE_ENDING_DOC_TYPES);

/** Vrai pour l'un des 20 types de la spec 053. */
export function isLeaseEndingDocType(docType: DocumentType | string | null | undefined): docType is LeaseEndingDocType {
  return !!docType && LEASE_ENDING_DOC_TYPE_SET.has(docType as DocumentType);
}

/** Champs saisis à la génération (contracts.md §5.2). */
export interface LeaseEndingDocumentExtra {
  meetingAt?: string | Date;
  meetingPlace?: string;
  documentsToBring?: string;
  paymentDeadlineDays?: number;
  attachmentIds?: string[];
  recipientPartnerId?: string;
  proposedRent?: number | string;
  proposedTermMonths?: number;
  vacateBy?: string;
}

/** Source d'un document de fin de bail : le bail, plus au plus une source propre au type. */
export interface LeaseEndingDocumentSource {
  leaseId: string;
  noticeId?: string | null;
  exitId?: string | null;
  legalCaseId?: string | null;
  paymentPlanId?: string | null;
  leaseEventId?: string | null;
  /** Étape de procédure que le document accompagne (colonne `legal_case_step_id`) : du dossier du bail, dans l'agence. */
  legalCaseStepId?: string | null;
  extra?: LeaseEndingDocumentExtra;
}

export interface GenerateLeaseEndingDocumentInput extends LeaseEndingDocumentSource {
  tenantId: string;
  actorUserId: string;
  docType: LeaseEndingDocType;
  templateId?: string | null;
  sendForSignature?: boolean;
  /** Document que celui-ci remplace (régénération) : il passe SUPERSEDED, ses demandes de signature ouvertes sont annulées. */
  regeneratesDocumentId?: string | null;
}

export interface GenerateLeaseEndingDocumentResult {
  document: LeaseEndingGeneratedDocument;
  signatureRequestId: string | null;
  /** Raison pour laquelle l'envoi en signature demandé n'a pas eu lieu (le document, lui, est généré). */
  signatureError?: string;
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const PERMISSION = {
  litigationManage: 'RENTAL_LITIGATION_MANAGE',
  documentsEdit: 'RENTAL_DOCUMENTS_EDIT'
} as const;

const LITIGATION_RIGHT_MESSAGE =
  'Droit insuffisant : la génération d’un document de contentieux exige la gestion du contentieux.';

const DOCUMENT_INCLUDE = {
  lease: { select: { id: true, lease_number: true } },
  template: { select: { id: true, name: true, doc_type: true } },
  createdBy: { select: { id: true, email: true, fullName: true } }
} satisfies Prisma.RentalDocumentInclude;

/** Document rendu : la ligne `RentalDocument`, avec le bail, le modèle et l'auteur. */
export type LeaseEndingGeneratedDocument = Prisma.RentalDocumentGetPayload<{ include: typeof DOCUMENT_INCLUDE }>;

/** Un document de contentieux ou d'échéancier se génère avec `RENTAL_LITIGATION_MANAGE` (contracts.md §5.2). */
function needsLitigationRight(input: GenerateLeaseEndingDocumentInput, info: LeaseEndingDocTypeInfo): boolean {
  return info.litigationOnly || !!input.legalCaseId || !!input.paymentPlanId || !!input.legalCaseStepId;
}

/** Droits et demandes incohérentes, refusés AVANT toute lecture ou écriture. */
async function assertCanGenerate(input: GenerateLeaseEndingDocumentInput, info: LeaseEndingDocTypeInfo): Promise<void> {
  if (needsLitigationRight(input, info)) {
    const allowed = await hasPermission(input.actorUserId, PERMISSION.litigationManage, input.tenantId);
    if (!allowed) {
      throw new ForbiddenError(LITIGATION_RIGHT_MESSAGE);
    }
  }
  if (!input.sendForSignature) return;
  if (!SIGNABLE_DOC_TYPES.has(input.docType)) {
    throw new BadRequestError('Ce document ne peut pas être envoyé en signature électronique.');
  }
  if (!(await hasPermission(input.actorUserId, PERMISSION.documentsEdit, input.tenantId))) {
    throw new ForbiddenError('Droit insuffisant pour envoyer un document en signature.');
  }
}

/**
 * Champs saisis gardés dans `metadata.extra` : ceux que le type déclare ET qui ne sont pas des
 * identifiants. Un identifiant reçu (`leaseEventId`, `attachmentIds`, `recipientPartnerId`) n'est
 * jamais stocké tel quel : seul le constructeur de contexte, qui l'a relu dans l'agence, le
 * rend dans `metadata`.
 */
const STORED_EXTRA_FIELDS: ReadonlySet<string> = new Set([
  'meetingAt',
  'meetingPlace',
  'documentsToBring',
  'paymentDeadlineDays',
  'proposedRent',
  'proposedTermMonths',
  'vacateBy'
]);

/** Contenu de `RentalDocument.metadata` : métadonnées vérifiées du contexte, plus les champs saisis déclarés (JSON pur). */
function documentMetadata(
  input: GenerateLeaseEndingDocumentInput,
  info: LeaseEndingDocTypeInfo,
  fromContext: Record<string, unknown> | undefined
): Prisma.InputJsonValue | undefined {
  const metadata: Record<string, unknown> = { ...fromContext };
  const extra = Object.fromEntries(
    Object.entries(input.extra ?? {}).filter(
      ([key, value]) => value !== undefined && STORED_EXTRA_FIELDS.has(key) && info.extraFields.includes(key as never)
    )
  );
  if (Object.keys(extra).length > 0) metadata.extra = extra;
  if (Object.keys(metadata).length === 0) return undefined;
  return JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonValue;
}

interface RenderedDocument {
  number: string;
  buffer: Buffer;
  fileHash: string;
  templateId: string;
  templateHash: string | null;
}

/** Numéro, rendu DOCX et empreinte (services importés à l'usage : ils importent ce module). */
async function renderDocument(
  input: GenerateLeaseEndingDocumentInput,
  context: Record<string, unknown>
): Promise<RenderedDocument> {
  const { resolveTemplate } = await import('../../../services/document-template-service');
  const { validateContext } = await import('../../../services/document-context-builder');
  const { generateDocumentNumber } = await import('../../../services/document-generation-service');
  const { renderDocx, calculateHash } = await import('../../../services/docx-renderer');

  const template = await resolveTemplate(input.tenantId, input.docType, input.templateId ?? undefined);
  const validation = validateContext(context, (template.placeholders as string[]) ?? []);
  if (validation.missing.length > 0) {
    throw new BadRequestError(`Champs critiques manquants: ${validation.missing.join(', ')}`);
  }
  if (validation.warnings.length > 0) {
    logger.warn('Missing optional placeholders', { templateId: template.id, warnings: validation.warnings });
  }
  // Le numéro est attribué AVANT le rendu : « Référence » du modèle est celui du document enregistré.
  const number = await generateDocumentNumber(input.tenantId, input.docType, String(new Date().getFullYear()));
  const buffer = await renderDocx(template, { ...context, REFERENCE_DOCUMENT: number });
  return {
    number,
    buffer,
    fileHash: calculateHash(buffer),
    templateId: template.id,
    templateHash: template.file_hash_sha256 ?? null
  };
}

/** Supprime un fichier généré écrit pour rien (au mieux : jamais hors du dossier des documents générés). */
async function removeGeneratedFile(filePath: string): Promise<void> {
  try {
    if (isInsideDir(filePath, getGeneratedDocumentsDir())) await fs.unlink(filePath);
  } catch {
    // Fichier déjà absent ou inaccessible : rien à défaire de plus.
  }
}

/** Crée la ligne `RentalDocument` : bail, source, visibilité portail posée explicitement. */
async function persistDocument(
  input: GenerateLeaseEndingDocumentInput,
  info: LeaseEndingDocTypeInfo,
  rendered: RenderedDocument,
  links: LeaseEndingLinks,
  metadata: Record<string, unknown> | undefined
): Promise<LeaseEndingGeneratedDocument> {
  const { saveGeneratedDocument } = await import('../../../services/docx-renderer');
  const { rentalDocumentTypeForLeaseEnding } = await import('../../../services/document-generation-service');
  // Le fichier va dans le dossier privé des documents générés : jamais servi en statique.
  const filePath = await saveGeneratedDocument(
    input.tenantId,
    input.docType,
    rendered.number,
    input.leaseId,
    rendered.buffer
  );
  try {
    return await insertDocument(
      input,
      info,
      rendered,
      links,
      metadata,
      filePath,
      rentalDocumentTypeForLeaseEnding(input.docType)
    );
  } catch (error) {
    // Aucun fichier orphelin : suppression au mieux, l'erreur d'origine reste celle qui remonte.
    await removeGeneratedFile(filePath);
    throw error;
  }
}

async function insertDocument(
  input: GenerateLeaseEndingDocumentInput,
  info: LeaseEndingDocTypeInfo,
  rendered: RenderedDocument,
  links: LeaseEndingLinks,
  metadata: Record<string, unknown> | undefined,
  filePath: string,
  rentalType: RentalDocumentType
): Promise<LeaseEndingGeneratedDocument> {
  return prisma.rentalDocument.create({
    data: {
      tenant_id: input.tenantId,
      type: rentalType,
      status: RentalDocumentStatus.FINAL,
      origin: RentalDocumentOrigin.GENERATED,
      generated_doc_type: input.docType,
      lease_id: input.leaseId,
      notice_id: links.noticeId ?? null,
      exit_id: links.exitId ?? null,
      legal_case_id: links.legalCaseId ?? null,
      legal_case_step_id: input.legalCaseStepId ?? null,
      payment_plan_id: links.paymentPlanId ?? null,
      visible_to_tenant: info.visibleToTenant,
      visible_to_owner: info.visibleToOwner,
      document_number: rendered.number,
      title: LEASE_ENDING_TEMPLATE_META[input.docType].title,
      metadata: documentMetadata(input, info, metadata),
      file_path: filePath,
      file_hash: rendered.fileHash,
      size_bytes: rendered.buffer.length,
      mime_type: DOCX_MIME,
      template_id: rendered.templateId,
      template_hash: rendered.templateHash,
      revision: 1,
      issued_at: new Date(),
      created_by_user_id: input.actorUserId
    },
    include: DOCUMENT_INCLUDE
  });
}

/**
 * Étape de procédure désignée : elle doit appartenir à un dossier de contentieux de CE bail et de
 * l'agence, et au dossier désigné par `legalCaseId` quand il l'est. Sinon la même 404 qu'un
 * objet inexistant (aucun indice sur une étape d'une autre agence), avant toute écriture.
 */
async function assertStepBelongsToLeaseCase(input: GenerateLeaseEndingDocumentInput): Promise<void> {
  if (!input.legalCaseStepId) return;
  const notFound = () => new NotFoundError('Étape de procédure introuvable.');
  const step = await prisma.legalCaseStep.findFirst({
    where: { id: input.legalCaseStepId, tenantId: input.tenantId },
    select: { id: true, legalCaseId: true }
  });
  if (!step) throw notFound();
  if (input.legalCaseId && input.legalCaseId !== step.legalCaseId) throw notFound();
  const legalCase = await prisma.legalCase.findFirst({
    where: { id: step.legalCaseId, tenantId: input.tenantId, leaseId: input.leaseId },
    select: { id: true }
  });
  if (!legalCase) throw notFound();
}

interface PreviousDocument {
  id: string;
}

/**
 * Document remplacé par cette génération : même agence, même bail, même type, en vigueur et NON
 * signé. Un document de dossier ou d'échéancier ne se remplace qu'avec `RENTAL_LITIGATION_MANAGE`
 * (403 avant toute écriture). Un identifiant qui ne remplit pas ces conditions est ignoré : rien
 * n'est remplacé.
 */
async function findPreviousToReplace(input: GenerateLeaseEndingDocumentInput): Promise<PreviousDocument | null> {
  if (!input.regeneratesDocumentId) return null;
  const previous = await prisma.rentalDocument.findFirst({
    where: {
      id: input.regeneratesDocumentId,
      tenant_id: input.tenantId,
      lease_id: input.leaseId,
      generated_doc_type: input.docType,
      status: RentalDocumentStatus.FINAL
    },
    select: { id: true, metadata: true, legal_case_id: true, payment_plan_id: true }
  });
  if (!previous || (previous.metadata as { signature?: unknown } | null)?.signature) return null;
  if (previous.legal_case_id || previous.payment_plan_id) {
    const allowed = await hasPermission(input.actorUserId, PERMISSION.litigationManage, input.tenantId);
    if (!allowed) throw new ForbiddenError(LITIGATION_RIGHT_MESSAGE);
  }
  return { id: previous.id };
}

/** Régénération : l'ancien document passe SUPERSEDED et ses demandes de signature ouvertes sont annulées. */
async function supersedePrevious(
  input: GenerateLeaseEndingDocumentInput,
  previous: PreviousDocument | null,
  newDocumentId: string
): Promise<void> {
  if (!previous) return;
  const { cancelOpenRequestsForTarget } = await import('../../signature/cancel');
  try {
    await cancelOpenRequestsForTarget(
      { tenantId: input.tenantId, userId: input.actorUserId },
      'RentalDocument',
      previous.id
    );
  } catch (error) {
    logger.error('Signature : annulation des demandes du document remplacé en échec', {
      tenantId: input.tenantId,
      documentId: previous.id,
      error: error instanceof Error ? error.name : 'inconnue'
    });
  }
  await prisma.rentalDocument.updateMany({
    where: { id: previous.id, tenant_id: input.tenantId },
    data: { status: RentalDocumentStatus.SUPERSEDED, superseded_by_id: newDocumentId }
  });
}

/**
 * Envoi en signature du document venant d'être généré. Une impossibilité (fournisseur
 * inactif, aucun signataire joignable par e-mail…) ne défait PAS le document : elle est
 * renvoyée dans `signatureError`.
 */
async function requestSignature(
  input: GenerateLeaseEndingDocumentInput,
  documentId: string
): Promise<{ signatureRequestId: string | null; signatureError?: string }> {
  try {
    const { rentalDocumentSource } = await import('../../signature/sources/rental-document');
    const { createSignatureRequest } = await import('../../../services/signature-service');
    const ctx = { tenantId: input.tenantId, userId: input.actorUserId };
    const defaults = await rentalDocumentSource.defaultSigners?.(ctx, documentId);
    const signers = (defaults ?? [])
      .filter(signer => !!signer.email)
      .map(signer => ({
        role: signer.role,
        fullName: signer.fullName,
        channel: 'EMAIL' as const,
        contact: signer.email as string,
        ...(signer.contactId ? { contactId: signer.contactId } : {})
      }));
    if (signers.length === 0) {
      return { signatureRequestId: null, signatureError: 'Aucun signataire joignable par e-mail sur ce bail.' };
    }
    const request = await createSignatureRequest(ctx, { kind: 'RENTAL_DOCUMENT', targetId: documentId, signers });
    return { signatureRequestId: (request as { id?: string }).id ?? null };
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : 'Envoi en signature impossible.';
    logger.warn('Document de fin de bail : envoi en signature impossible', { tenantId: input.tenantId, documentId });
    return { signatureRequestId: null, signatureError: message };
  }
}

/**
 * Génère un document de fin de bail. Erreurs : 403 droit manquant, 404 bail ou source
 * hors agence, 400 source absente ou d'un autre bail (ou champ saisi manquant), 409 bail
 * clos ou condition de sortie non remplie (ex. attestation avec un solde non nul).
 */
export async function generateLeaseEndingDocument(
  input: GenerateLeaseEndingDocumentInput
): Promise<GenerateLeaseEndingDocumentResult> {
  const info = getLeaseEndingDocTypeInfo(input.docType);
  if (!info) throw new BadRequestError('Type de document inconnu.');
  await assertCanGenerate(input, info);
  await assertLeaseWritable(prisma, input.tenantId, input.leaseId);
  await assertStepBelongsToLeaseCase(input);
  const previous = await findPreviousToReplace(input);

  const built = await buildLeaseEndingContextDetailed(input.tenantId, input.docType, input);
  const rendered = await renderDocument(input, built.context);
  const document = await persistDocument(input, info, rendered, built.links ?? {}, built.metadata);
  await supersedePrevious(input, previous, document.id);

  const { logAuditEvent } = await import('../../../services/audit-service');
  logAuditEvent({
    actorUserId: input.actorUserId,
    tenantId: input.tenantId,
    actionKey: 'DOCUMENT_GENERATED',
    entityType: 'RENTAL_DOCUMENT',
    entityId: document.id,
    payload: {
      docType: input.docType,
      documentNumber: rendered.number,
      templateId: rendered.templateId,
      sourceKey: input.leaseId
    }
  });

  if (!input.sendForSignature) return { document, signatureRequestId: null };
  return { document, ...(await requestSignature(input, document.id)) };
}
