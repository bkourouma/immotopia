import { prisma } from '../utils/database';
import { cancelOpenRequestsForTarget } from '../lib/signature/cancel';
import { logger } from '../utils/logger';
import { AppError, BadRequestError, NotFoundError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { logAuditEvent } from './audit-service';
import { DocumentType, RentalDocumentOrigin, RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import { resolveTemplate } from './document-template-service';
import { buildDocumentContext, validateContext } from './document-context-builder';
import { renderDocx, calculateHash, saveGeneratedDocument } from './docx-renderer';
import { withDocumentNumberLock } from './document-number-lock';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';
import {
  generateLeaseEndingDocument,
  isLeaseEndingDocType,
  type LeaseEndingDocumentExtra
} from '../lib/lease-endings/documents/generate';
import * as fs from 'fs/promises';
import * as path from 'path';
import { getGeneratedDocumentsDir, getLegacyGeneratedDocumentsDir, isInsideDir } from '../utils/assets-paths';

/**
 * Préfixes de numérotation des documents de fin de bail (spec 053, data-model.md §6) :
 * `<PRÉFIXE>-AAAA-NNNN`, compteur annuel par agence et par type.
 */
export const LEASE_ENDING_NUMBER_PREFIXES: Readonly<Partial<Record<DocumentType, string>>> = {
  [DocumentType.LEASE_END_NOTICE]: 'AEB',
  [DocumentType.OWNER_END_INSTRUCTION_REQUEST]: 'DIP',
  [DocumentType.RENEWAL_PROPOSAL]: 'PRN',
  [DocumentType.RENEWAL_ADDENDUM]: 'AVR',
  [DocumentType.LANDLORD_REPOSSESSION_NOTICE]: 'CGR',
  [DocumentType.NON_RENEWAL_NOTICE]: 'NRN',
  [DocumentType.TENANT_NOTICE_ACKNOWLEDGMENT]: 'ARP',
  [DocumentType.RENEWAL_REQUEST_RESPONSE]: 'RDR',
  [DocumentType.EXIT_INSPECTION_CONVOCATION]: 'CES',
  [DocumentType.KEYS_HANDOVER_REPORT]: 'PVC',
  [DocumentType.EXIT_FINAL_STATEMENT]: 'DSO',
  [DocumentType.DEPOSIT_REFUND_LETTER]: 'RDG',
  [DocumentType.LEASE_END_CERTIFICATE]: 'AFB',
  [DocumentType.PAYMENT_FORMAL_NOTICE]: 'MED',
  [DocumentType.TERMINATION_REQUEST_LETTER]: 'LDR',
  [DocumentType.PAYMENT_PLAN_AGREEMENT]: 'PAE',
  [DocumentType.VACATE_COMMITMENT]: 'ELL',
  [DocumentType.LEGAL_TRANSMITTAL_SLIP]: 'BTJ',
  [DocumentType.LEGAL_CASE_FOLLOWUP_SHEET]: 'FSD',
  [DocumentType.LEASE_AMENDMENT]: 'AVN'
};

/** Type de pièce du dossier du bail pour un document de fin de bail (avenants : LEASE_ADDENDUM, sinon OTHER). */
export function rentalDocumentTypeForLeaseEnding(docType: DocumentType): RentalDocumentType {
  return docType === DocumentType.RENEWAL_ADDENDUM || docType === DocumentType.LEASE_AMENDMENT
    ? RentalDocumentType.LEASE_ADDENDUM
    : RentalDocumentType.OTHER;
}

/**
 * Portée « contentieux » (spec 053) : un document rattaché à un dossier
 * (`legal_case_id` non nul) n'est lisible côté agence qu'avec
 * `RENTAL_LITIGATION_VIEW`. Par défaut le filtre s'applique (le plus prudent) ;
 * `ignoreLitigationScope` est réservé aux portails, qui ont leur propre règle
 * (`visible_to_tenant` / `visible_to_owner`), et aux sources déjà bornées par type.
 */
export interface DocumentAccessOptions {
  canViewLitigation?: boolean;
  ignoreLitigationScope?: boolean;
}

function litigationScope(options?: DocumentAccessOptions): { legal_case_id?: null } {
  return options?.ignoreLitigationScope || options?.canViewLitigation ? {} : { legal_case_id: null };
}

/**
 * Generate document number based on type and period
 */
export async function generateDocumentNumber(
  tenantId: string,
  docType: DocumentType,
  periodKey: string
): Promise<string> {
  // Incrément atomique (INSERT ... ON CONFLICT DO UPDATE) : deux générations
  // simultanées ne lisent plus le même « dernier numéro » (P2002 sur l'index unique).
  const counter = await prisma.documentCounter.upsert({
    where: {
      tenant_id_doc_type_period_key: {
        tenant_id: tenantId,
        doc_type: docType,
        period_key: periodKey
      }
    },
    create: {
      tenant_id: tenantId,
      doc_type: docType,
      period_key: periodKey,
      last_number: 1
    },
    update: { last_number: { increment: 1 } }
  });
  const newNumber = counter.last_number;

  // Format document number based on type
  let documentNumber: string;
  const paddedNumber = String(newNumber).padStart(4, '0');

  switch (docType) {
    case DocumentType.LEASE_HABITATION:
    case DocumentType.LEASE_COMMERCIAL: {
      // BAIL-YYYY-XXXX
      const year = new Date().getFullYear();
      documentNumber = `BAIL-${year}-${paddedNumber}`;
      break;
    }

    case DocumentType.RENT_RECEIPT: {
      // RCU-YYYYMM-XXXX
      const now = new Date();
      const receiptYear = now.getFullYear();
      const receiptMonth = String(now.getMonth() + 1).padStart(2, '0');
      documentNumber = `RCU-${receiptYear}${receiptMonth}-${paddedNumber}`;
      break;
    }

    case DocumentType.RENT_STATEMENT: {
      // RLV-YYYYMM-XXXX
      const stmtNow = new Date();
      const stmtYear = stmtNow.getFullYear();
      const stmtMonth = String(stmtNow.getMonth() + 1).padStart(2, '0');
      documentNumber = `RLV-${stmtYear}${stmtMonth}-${paddedNumber}`;
      break;
    }

    default: {
      const leaseEndingPrefix = LEASE_ENDING_NUMBER_PREFIXES[docType];
      // <PRÉFIXE>-AAAA-NNNN : compteur annuel (getPeriodKey renvoie l'année par défaut).
      documentNumber = leaseEndingPrefix
        ? `${leaseEndingPrefix}-${new Date().getFullYear()}-${paddedNumber}`
        : `DOC-${paddedNumber}`;
    }
  }

  return documentNumber;
}

/** Échappe un texte pour l'insérer tel quel dans une expression régulière. */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Numéro du prochain contrat d'un bail : le numéro du bail pour le premier
 * (« BAIL-2026-0012 »), puis « -A2 », « -A3 »… pour les suivants. À appeler
 * DANS `withDocumentNumberLock`, avec l'écriture du document : sans le verrou,
 * deux générations simultanées liraient le même dernier suffixe.
 */
/** SG-R2 : annule les demandes de signature ouvertes du bail. Une panne ici ne défait pas le document déjà écrit. */
async function cancelSignaturesOfLease(tenantId: string, actorUserId: string, leaseId: string): Promise<void> {
  try {
    await cancelOpenRequestsForTarget({ tenantId, userId: actorUserId }, 'RentalLease', leaseId);
  } catch (error) {
    logger.error('Signature : annulation des demandes du bail en échec', {
      tenantId,
      leaseId,
      error: error instanceof Error ? error.name : 'inconnue'
    });
  }
}

export async function nextLeaseContractNumber(tenantId: string, leaseNumber: string): Promise<string> {
  const existing = await prisma.rentalDocument.findMany({
    where: {
      tenant_id: tenantId,
      OR: [{ document_number: leaseNumber }, { document_number: { startsWith: `${leaseNumber}-A` } }]
    },
    select: { document_number: true }
  });
  const pattern = new RegExp(`^${escapeRegExp(leaseNumber)}(?:-A(\\d+))?$`);
  let highest = 0; // 0 : aucun contrat ; 1 : le contrat au numéro du bail ; n : « -An »
  for (const row of existing) {
    const match = row.document_number ? pattern.exec(row.document_number) : null;
    if (!match) continue;
    highest = Math.max(highest, match[1] ? Number(match[1]) : 1);
  }
  return highest === 0 ? leaseNumber : `${leaseNumber}-A${highest + 1}`;
}

/**
 * Get period key for document counter
 */
function getPeriodKey(docType: DocumentType, date?: Date): string {
  const d = date || new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');

  switch (docType) {
    case DocumentType.LEASE_HABITATION:
    case DocumentType.LEASE_COMMERCIAL:
      return String(year); // Annual
    case DocumentType.RENT_RECEIPT:
    case DocumentType.RENT_STATEMENT:
      return `${year}-${month}`; // Monthly
    default:
      return String(year);
  }
}

/** Types de bien dont la location releve du bail commercial. */
const COMMERCIAL_PROPERTY_TYPES = ['BUREAU', 'BOUTIQUE_COMMERCIAL', 'ENTREPOT_INDUSTRIEL'];

/**
 * Modele de contrat d'un bail : commercial pour un local professionnel
 * (bureau, boutique, entrepot), habitation sinon. Le bail est cherche dans
 * l'agence : un bail d'une autre agence est introuvable.
 */
export async function resolveLeaseDocumentType(tenantId: string, leaseId: string): Promise<DocumentType> {
  const lease = await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: { property: { select: { propertyType: true } } }
  });
  if (!lease) {
    throw new NotFoundError(t('Bail introuvable'));
  }
  return COMMERCIAL_PROPERTY_TYPES.includes(String(lease.property?.propertyType))
    ? DocumentType.LEASE_COMMERCIAL
    : DocumentType.LEASE_HABITATION;
}

/**
 * Paiement a l'origine d'une quittance. `sourceKey` est un paiement ; quand
 * c'est un bail (bouton « Quittance » du bail), la quittance porte sur le
 * paiement affecte a `installmentId`, sinon sur le dernier paiement encaisse.
 */
export async function resolveReceiptPaymentId(
  tenantId: string,
  sourceKey: string,
  installmentId?: string
): Promise<string> {
  const payment = await prisma.rentalPayment.findFirst({
    where: { id: sourceKey, tenant_id: tenantId },
    select: { id: true }
  });
  if (payment) return payment.id;

  const lease = await prisma.rentalLease.findFirst({
    where: { id: sourceKey, tenant_id: tenantId },
    select: { id: true }
  });
  if (!lease) {
    throw new NotFoundError(t('Paiement introuvable'));
  }

  const paid = await prisma.rentalPayment.findFirst({
    where: {
      tenant_id: tenantId,
      lease_id: lease.id,
      status: 'SUCCESS',
      ...(installmentId ? { allocations: { some: { installment_id: installmentId, tenant_id: tenantId } } } : {})
    },
    orderBy: [{ succeeded_at: 'desc' }, { initiated_at: 'desc' }],
    select: { id: true }
  });
  if (!paid) {
    throw new BadRequestError(
      t('Aucun paiement encaissé pour ce bail : générez la quittance depuis un paiement ou une échéance payée.')
    );
  }
  return paid.id;
}

/**
 * Generate a document
 */
export async function generateDocument(
  tenantId: string,
  docType: DocumentType,
  sourceKey: string, // leaseId or paymentId
  templateId: string | undefined,
  additionalParams:
    | {
        installmentId?: string;
        startDate?: Date;
        endDate?: Date;
      }
    | undefined,
  actorUserId: string,
  details?: { title?: string | null; description?: string | null }
) {
  logger.info('generateDocument: Starting document generation', {
    tenantId,
    docType,
    sourceKey,
    templateId,
    actorUserId
  });

  // Spec 053 : un contrat sur un bail clos (résilié, terminé) est refusé en 409 LEASE_CLOSED.
  // Quittance et relevé restent possibles sur un bail clos (solde final, indemnité d'occupation).
  if (docType === DocumentType.LEASE_HABITATION || docType === DocumentType.LEASE_COMMERCIAL) {
    await assertLeaseWritable(prisma, tenantId, sourceKey);
  }

  // Une quittance porte sur un paiement : un bail designe son dernier paiement encaisse.
  if (docType === DocumentType.RENT_RECEIPT) {
    sourceKey = await resolveReceiptPaymentId(tenantId, sourceKey, additionalParams?.installmentId);
  }

  // 1. Resolve template
  const template = await resolveTemplate(tenantId, docType, templateId);
  logger.info('generateDocument: Template resolved', {
    templateId: template.id,
    templateName: template.name,
    placeholdersCount: (template.placeholders as string[])?.length || 0
  });

  // 2. Build context
  logger.info('generateDocument: Building document context', {
    tenantId,
    docType,
    sourceKey
  });
  const context = await buildDocumentContext(tenantId, docType, sourceKey, additionalParams);
  logger.info('generateDocument: Context built', {
    contextKeys: Object.keys(context),
    hasBAILLEUR_TELEPHONE: !!context.BAILLEUR_TELEPHONE,
    hasLOCATAIRE_TELEPHONE: !!context.LOCATAIRE_TELEPHONE,
    hasAGENCE_ADRESSE: !!context.AGENCE_ADRESSE,
    hasAGENCE_TELEPHONE: !!context.AGENCE_TELEPHONE
  });

  // 3. Validate context against template placeholders
  const validation = validateContext(context, template.placeholders as string[]);
  if (validation.missing.length > 0) {
    throw new BadRequestError(`Champs critiques manquants: ${validation.missing.join(', ')}`);
  }

  if (validation.warnings.length > 0) {
    logger.warn('Missing optional placeholders', {
      templateId: template.id,
      warnings: validation.warnings
    });
  }

  // 3b. Numéro définitif de la quittance (RCU-…) : attribué AVANT le rendu pour
  // que « N° Reçu » du modèle soit le numéro du document enregistré, et non la
  // référence du paiement (valeur provisoire du contexte).
  let receiptNumber: string | null = null;
  if (docType === DocumentType.RENT_RECEIPT) {
    receiptNumber = await generateDocumentNumber(tenantId, docType, getPeriodKey(docType));
    context.RECU_NUMERO = receiptNumber;
  }

  // 4. Render DOCX
  const docxBuffer = await renderDocx(template, context);

  // 5. Calculate hashes
  const fileHash = calculateHash(docxBuffer);
  const templateHash = template.file_hash_sha256;

  // 6. Determine related entity IDs (before generating document number)
  let leaseId: string | null = null;
  let installmentId: string | null = null;
  let paymentId: string | null = null;

  if (docType === DocumentType.LEASE_HABITATION || docType === DocumentType.LEASE_COMMERCIAL) {
    leaseId = sourceKey;
  } else if (docType === DocumentType.RENT_RECEIPT) {
    paymentId = sourceKey;
    const payment = await prisma.rentalPayment.findFirst({
      where: { id: sourceKey, tenant_id: tenantId },
      include: { allocations: true }
    });
    if (payment?.lease_id) {
      leaseId = payment.lease_id;
    }
    if (additionalParams?.installmentId) {
      // Échéance demandée : de cette agence et du bail du paiement, sinon même
      // réponse qu'une échéance inexistante (jamais celle d'une autre agence).
      const requested = await prisma.rentalInstallment.findFirst({
        where: { id: additionalParams.installmentId, tenant_id: tenantId, lease_id: leaseId ?? undefined },
        select: { id: true }
      });
      if (!requested || !leaseId) {
        throw new NotFoundError(t('Échéance introuvable'));
      }
      installmentId = requested.id;
    } else if (payment?.allocations && payment.allocations.length > 0) {
      installmentId = payment.allocations[0].installment_id;
    }
  } else if (docType === DocumentType.RENT_STATEMENT) {
    leaseId = sourceKey;
  }

  // 7. Document number
  const isLeaseContract = docType === DocumentType.LEASE_HABITATION || docType === DocumentType.LEASE_COMMERCIAL;
  // Un contrat de bail porte le numéro du bail (« BAIL-2026-0012 ») ; un bail peut
  // avoir plusieurs contrats : les suivants prennent « -A2 », « -A3 »…
  let leaseNumber: string | null = null;
  if (isLeaseContract && leaseId) {
    const lease = await prisma.rentalLease.findFirst({
      where: { id: leaseId, tenant_id: tenantId },
      select: { lease_number: true }
    });
    leaseNumber = lease?.lease_number || null;
  }
  // Hors contrat de bail (ou bail sans numéro) : compteur habituel.
  const counterNumber = async (): Promise<string> =>
    receiptNumber ?? (await generateDocumentNumber(tenantId, docType, getPeriodKey(docType)));

  // 9. Map DocumentType to RentalDocumentType
  let rentalDocType: RentalDocumentType;
  switch (docType) {
    case DocumentType.LEASE_HABITATION:
    case DocumentType.LEASE_COMMERCIAL:
      rentalDocType = RentalDocumentType.LEASE_CONTRACT;
      break;
    case DocumentType.RENT_RECEIPT:
      rentalDocType = RentalDocumentType.RENT_RECEIPT;
      break;
    case DocumentType.RENT_STATEMENT:
      rentalDocType = RentalDocumentType.STATEMENT;
      break;
    default:
      // Documents de fin de bail (spec 053) : LEASE_ADDENDUM pour les deux avenants, OTHER sinon.
      rentalDocType = rentalDocumentTypeForLeaseEnding(docType);
  }

  // 8 + 10. Save file and create the document record
  const persist = async (documentNumber: string) => {
    const filePath = await saveGeneratedDocument(tenantId, docType, documentNumber, sourceKey, docxBuffer);
    const document = await prisma.rentalDocument.create({
      data: {
        tenant_id: tenantId,
        type: rentalDocType,
        status: RentalDocumentStatus.FINAL,
        lease_id: leaseId,
        installment_id: installmentId,
        payment_id: paymentId,
        document_number: documentNumber,
        // BUG-2026-11-04-030 : titre et description saisis au formulaire.
        title: details?.title?.trim() || null,
        description: details?.description?.trim() || null,
        file_path: filePath,
        file_hash: fileHash,
        template_id: template.id,
        template_hash: templateHash,
        revision: 1,
        issued_at: new Date(),
        created_by_user_id: actorUserId,
        mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      },
      include: {
        lease: {
          select: {
            id: true,
            lease_number: true
          }
        },
        installment: {
          select: {
            id: true,
            period_year: true,
            period_month: true
          }
        },
        payment: {
          select: {
            id: true,
            amount: true,
            method: true
          }
        },
        template: {
          select: {
            id: true,
            name: true,
            doc_type: true
          }
        },
        createdBy: {
          select: {
            id: true,
            email: true,
            fullName: true
          }
        }
      }
    });
    return document;
  };

  // Choisir le suffixe puis écrire la ligne : une seule section critique par numéro de bail.
  const document = leaseNumber
    ? await withDocumentNumberLock(`lease-contract:${tenantId}:${leaseNumber}`, async () =>
        persist(await nextLeaseContractNumber(tenantId, leaseNumber as string))
      )
    : await persist(await counterNumber());

  // SG-R2 : un nouveau contrat rend caduque toute demande de signature en cours sur ce bail.
  if (rentalDocType === RentalDocumentType.LEASE_CONTRACT && leaseId) {
    await cancelSignaturesOfLease(tenantId, actorUserId, leaseId);
  }

  logger.info('Document generated', {
    documentId: document.id,
    tenantId,
    docType,
    documentNumber: document.document_number,
    templateId: template.id
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'DOCUMENT_GENERATED',
    entityType: 'RENTAL_DOCUMENT',
    entityId: document.id,
    payload: {
      docType,
      documentNumber: document.document_number,
      templateId: template.id,
      sourceKey
    }
  });

  return document;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

const EXTRA_TEXT_KEYS = ['meetingAt', 'meetingPlace', 'documentsToBring', 'vacateBy', 'recipientPartnerId'] as const;
const EXTRA_NUMBER_KEYS = ['paymentDeadlineDays', 'proposedTermMonths'] as const;

/**
 * Relit dans les métadonnées d'un document de fin de bail ce qui doit être rejoué à la
 * régénération : événement du bail (avenants) et champs saisis. Lecture défensive : toute valeur
 * d'un type inattendu est ignorée.
 */
function readLeaseEndingRegenerationInput(metadata: unknown): {
  leaseEventId: string | null;
  extra: LeaseEndingDocumentExtra | undefined;
} {
  const meta = asRecord(metadata);
  if (!meta) return { leaseEventId: null, extra: undefined };
  const stored = asRecord(meta.extra) ?? {};
  const extra: Record<string, unknown> = {};
  for (const key of EXTRA_TEXT_KEYS) {
    const value = stored[key] ?? meta[key];
    if (typeof value === 'string' && value) extra[key] = value;
  }
  for (const key of EXTRA_NUMBER_KEYS) {
    const value = stored[key];
    if (typeof value === 'number' && Number.isFinite(value)) extra[key] = value;
  }
  const rent = stored.proposedRent;
  if ((typeof rent === 'number' && Number.isFinite(rent)) || (typeof rent === 'string' && rent)) {
    extra.proposedRent = rent;
  }
  const attachments = stored.attachmentIds ?? meta.attachmentIds;
  if (Array.isArray(attachments) && attachments.every(id => typeof id === 'string')) {
    extra.attachmentIds = attachments;
  }
  return {
    leaseEventId: typeof meta.leaseEventId === 'string' && meta.leaseEventId ? meta.leaseEventId : null,
    extra: Object.keys(extra).length > 0 ? (extra as LeaseEndingDocumentExtra) : undefined
  };
}

/**
 * Regenerate a document (creates new revision)
 */
export async function regenerateDocument(
  tenantId: string,
  documentId: string,
  templateId: string | undefined,
  actorUserId: string,
  options?: DocumentAccessOptions
) {
  // Get existing document (même 404 qu'un document inexistant pour un dossier sans droit)
  const existingDoc = await prisma.rentalDocument.findFirst({
    where: {
      id: documentId,
      tenant_id: tenantId,
      ...litigationScope(options)
    },
    include: {
      template: true
    }
  });

  if (!existingDoc) {
    throw new NotFoundError(t('Document introuvable.'));
  }

  // Une pièce déposée n'a pas de modèle : rien à régénérer.
  if (existingDoc.origin === RentalDocumentOrigin.UPLOADED) {
    throw new AppError(t('Une pièce déposée ne peut pas être régénérée.'), 409, 'UPLOADED_NOT_REGENERABLE');
  }

  // Spec 053 : seul un contrat de bail est refusé sur un bail clos (reçus et relevés restent possibles).
  const existingDocType =
    existingDoc.generated_doc_type ?? existingDoc.template?.doc_type ?? DocumentType.LEASE_HABITATION;
  if (
    existingDoc.lease_id &&
    (existingDocType === DocumentType.LEASE_HABITATION || existingDocType === DocumentType.LEASE_COMMERCIAL)
  ) {
    await assertLeaseWritable(prisma, tenantId, existingDoc.lease_id);
  }

  // Documents de fin de bail (spec 053) : le générateur dédié connaît leurs sources.
  const leaseEndingDocType = existingDoc.generated_doc_type ?? existingDoc.template?.doc_type;
  if (isLeaseEndingDocType(leaseEndingDocType)) {
    const replay = readLeaseEndingRegenerationInput(existingDoc.metadata);
    const generated = await generateLeaseEndingDocument({
      tenantId,
      actorUserId,
      docType: leaseEndingDocType,
      leaseId: existingDoc.lease_id ?? '',
      noticeId: existingDoc.notice_id,
      exitId: existingDoc.exit_id,
      legalCaseId: existingDoc.legal_case_id,
      paymentPlanId: existingDoc.payment_plan_id,
      leaseEventId: replay.leaseEventId,
      extra: replay.extra,
      regeneratesDocumentId: existingDoc.id,
      templateId: templateId ?? existingDoc.template_id
    });
    return generated.document;
  }

  // Determine source key and docType
  const sourceKey = existingDoc.lease_id || existingDoc.payment_id || '';
  const docType = existingDoc.template?.doc_type || DocumentType.LEASE_HABITATION;
  const templateToUse = templateId || existingDoc.template_id;

  // Resolve template
  const template = await resolveTemplate(tenantId, docType as DocumentType, templateToUse || undefined);

  // Build context
  const context = await buildDocumentContext(tenantId, docType as DocumentType, sourceKey, {
    installmentId: existingDoc.installment_id || undefined
  });

  // Validate context
  const validation = validateContext(context, template.placeholders as string[]);
  if (validation.missing.length > 0) {
    throw new BadRequestError(`Champs critiques manquants: ${validation.missing.join(', ')}`);
  }

  // Quittance : « N° Reçu » reste le numéro du document enregistré.
  if (docType === DocumentType.RENT_RECEIPT && existingDoc.document_number) {
    context.RECU_NUMERO = existingDoc.document_number;
  }

  // Render DOCX
  const docxBuffer = await renderDocx(template, context);

  // Calculate hashes
  const fileHash = calculateHash(docxBuffer);
  const templateHash = template.file_hash_sha256;

  // Determine document number : « Régénérer » garde le numéro du document (pour un
  // contrat de bail : « BAIL-2026-0012 », ou « BAIL-2026-0012-A2 » pour un
  // deuxième contrat du même bail). Seul un document sans numéro en reçoit un.
  let documentNumber: string | null = existingDoc.document_number;
  if (!documentNumber && existingDoc.lease_id) {
    const lease = await prisma.rentalLease.findFirst({
      where: { id: existingDoc.lease_id, tenant_id: tenantId },
      select: { lease_number: true }
    });
    documentNumber = lease?.lease_number || null;
  }
  documentNumber = documentNumber || 'REGENERATED';

  // Save new file (overwrite old one or create new path)
  const filePath = await saveGeneratedDocument(
    tenantId,
    docType as DocumentType,
    documentNumber,
    sourceKey,
    docxBuffer
  );

  // Update existing document with new file and increment revision
  const updatedDocument = await prisma.rentalDocument.update({
    where: { id: documentId },
    data: {
      revision: existingDoc.revision + 1,
      document_number: documentNumber,
      file_path: filePath,
      file_hash: fileHash,
      template_id: template.id,
      template_hash: templateHash,
      status: RentalDocumentStatus.FINAL,
      issued_at: new Date()
    },
    include: {
      lease: {
        select: {
          id: true,
          lease_number: true
        }
      },
      installment: {
        select: {
          id: true,
          period_year: true,
          period_month: true
        }
      },
      payment: {
        select: {
          id: true,
          amount: true,
          method: true
        }
      },
      template: {
        select: {
          id: true,
          name: true,
          doc_type: true
        }
      },
      createdBy: {
        select: {
          id: true,
          email: true,
          fullName: true
        }
      }
    }
  });

  // SG-R2 : le contrat a change, la demande de signature en cours n'a plus de sens.
  if (updatedDocument.type === RentalDocumentType.LEASE_CONTRACT && updatedDocument.lease_id) {
    await cancelSignaturesOfLease(tenantId, actorUserId, updatedDocument.lease_id);
  }

  logger.info('Document regenerated', {
    documentId: updatedDocument.id,
    documentNumber: updatedDocument.document_number,
    revision: updatedDocument.revision
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'DOCUMENT_REGENERATED',
    entityType: 'RENTAL_DOCUMENT',
    entityId: updatedDocument.id,
    payload: {
      documentId: updatedDocument.id,
      revision: updatedDocument.revision,
      documentNumber: updatedDocument.document_number
    }
  });

  return updatedDocument;
}

/**
 * Get document file buffer
 */
export async function getDocumentFile(
  tenantId: string,
  documentId: string,
  options?: DocumentAccessOptions
): Promise<Buffer> {
  const document = await prisma.rentalDocument.findFirst({
    where: {
      id: documentId,
      tenant_id: tenantId,
      ...litigationScope(options)
    }
  });

  if (!document) {
    throw new NotFoundError(t('Document introuvable.'));
  }

  if (!document.file_path) {
    throw new NotFoundError(t('Fichier du document introuvable.'));
  }

  // Verify path is within allowed directory (security) : volume des fichiers
  // (UPLOADS_DIR) ou ancien emplacement `assets/generated_documents`, lu en repli
  // pour les documents generes avant le deplacement vers le volume.
  const resolvedPath = path.resolve(document.file_path);
  if (
    !isInsideDir(resolvedPath, getGeneratedDocumentsDir()) &&
    !isInsideDir(resolvedPath, getLegacyGeneratedDocumentsDir())
  ) {
    throw new BadRequestError(t('Fichier du document invalide.'));
  }

  // Read file
  const buffer = await fs.readFile(document.file_path);

  return buffer;
}
