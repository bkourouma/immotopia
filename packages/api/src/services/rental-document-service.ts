import { prisma } from '../utils/database';
import { cancelOpenRequestsForTarget } from '../lib/signature/cancel';
import { logger } from '../utils/logger';
import { logAuditEvent } from './audit-service';
import { RentalDocumentType, RentalDocumentStatus } from '@prisma/client';
import { t } from '../i18n';
import { NotFoundError } from '../middleware/error-middleware';
import { applyDocumentListExtras } from '../lib/rental/document-list-filters';
import { assertLeaseWritable } from '../lib/lease-endings/lease-guards';

/**
 * Reçus et relevés : restent permis sur un bail clos (solde final, indemnité d'occupation,
 * contracts.md §11). Tout autre type rattaché à un bail est refusé en 409 `LEASE_CLOSED`.
 */
const CLOSED_LEASE_ALLOWED_TYPES: ReadonlySet<RentalDocumentType> = new Set([
  RentalDocumentType.RENT_RECEIPT,
  RentalDocumentType.RENT_QUITTANCE,
  RentalDocumentType.DEPOSIT_RECEIPT,
  RentalDocumentType.STATEMENT
]);

/** Champs de stockage internes d'un document : jamais renvoyes a un client. */
const STORAGE_FIELDS = ['file_url', 'file_key', 'file_path', 'file_hash', 'content_hash', 'template_hash'] as const;

/**
 * DTO public d'un document locatif genere : sans chemin disque ni cle de
 * stockage (voir .claude/rules/security.md). Le fichier se telecharge par
 * `GET /api/tenants/:tenantId/documents/:id/download`, authentifie.
 */
export function toRentalDocumentDto<T extends Record<string, any>>(document: T) {
  const dto: Record<string, any> = { ...document };
  const downloadable = Boolean(document.file_path) && document.status !== 'VOID';
  for (const field of STORAGE_FIELDS) delete dto[field];
  dto.downloadable = downloadable;
  dto.download_url = downloadable ? `/api/tenants/${document.tenant_id}/documents/${document.id}/download` : null;
  return dto as Omit<T, (typeof STORAGE_FIELDS)[number]> & { downloadable: boolean; download_url: string | null };
}

/**
 * Pièces de contentieux (053) : réservées à RENTAL_LITIGATION_VIEW. Sans ce droit
 * elles sont exclues dans le `where` lui-même (jamais filtrées après coup), de
 * sorte qu'une lecture par identifiant répond 404 comme pour un objet inconnu.
 */
function withLitigationScope<W extends Record<string, any>>(where: W, canViewLitigation: boolean): W {
  return canViewLitigation ? where : { ...where, legal_case_id: null };
}

/**
 * Generate document number in format YYYY-NNN (sequential per tenant per year)
 * @param tenantId - Tenant ID
 * @param year - Year (defaults to current year)
 * @returns Document number
 */
export async function generateDocumentNumber(tenantId: string, year?: number): Promise<string> {
  const currentYear = year || new Date().getFullYear();

  // Count existing documents for this tenant in this year
  const count = await prisma.rentalDocument.count({
    where: {
      tenant_id: tenantId,
      created_at: {
        gte: new Date(`${currentYear}-01-01`),
        lt: new Date(`${currentYear + 1}-01-01`)
      }
    }
  });

  // Generate sequential number (1-indexed, zero-padded to 3 digits)
  const sequenceNumber = (count + 1).toString().padStart(3, '0');

  return `${currentYear}-${sequenceNumber}`;
}

/**
 * Generate a rental document
 * @param tenantId - Tenant ID
 * @param type - Document type
 * @param leaseId - Optional lease ID
 * @param installmentId - Optional installment ID
 * @param paymentId - Optional payment ID
 * @param title - Optional title
 * @param description - Optional description
 * @param actorUserId - User generating the document
 * @returns Generated document
 */
export async function generateDocument(
  tenantId: string,
  type: RentalDocumentType,
  leaseId: string | undefined,
  installmentId: string | undefined,
  paymentId: string | undefined,
  title: string | undefined,
  description: string | undefined,
  actorUserId: string
) {
  // Validate relationships
  if (leaseId) {
    const lease = await prisma.rentalLease.findFirst({
      where: {
        id: leaseId,
        tenant_id: tenantId
      }
    });
    if (!lease) {
      throw new NotFoundError(t('Bail introuvable'));
    }
  }

  let installmentLeaseId: string | undefined;
  let paymentLeaseId: string | undefined;

  if (installmentId) {
    const installment = await prisma.rentalInstallment.findFirst({
      where: {
        id: installmentId,
        tenant_id: tenantId
      }
    });
    // Une échéance d'un autre bail de l'agence ne se rattache pas à ce bail : même réponse qu'inconnue.
    if (!installment || (leaseId && installment.lease_id !== leaseId)) {
      throw new NotFoundError(t('Échéance introuvable'));
    }
    installmentLeaseId = installment.lease_id ?? undefined;
  }

  if (paymentId) {
    const payment = await prisma.rentalPayment.findFirst({
      where: {
        id: paymentId,
        tenant_id: tenantId
      }
    });
    if (!payment || (leaseId && payment.lease_id && payment.lease_id !== leaseId)) {
      throw new NotFoundError(t('Paiement introuvable'));
    }
    paymentLeaseId = payment.lease_id ?? undefined;
  }

  // Bail clos : lecture seule (spec 053), sauf reçus et relevés. Le bail peut venir de l'échéance ou du paiement.
  if (!CLOSED_LEASE_ALLOWED_TYPES.has(type)) {
    const targetLeaseId = leaseId ?? installmentLeaseId ?? paymentLeaseId;
    if (targetLeaseId) {
      await assertLeaseWritable(prisma, tenantId, targetLeaseId);
    }
  }

  // Generate document number
  const documentNumber = await generateDocumentNumber(tenantId);

  // Create document (file storage integration would happen here)
  // For now, we create the document record without file storage
  const document = await prisma.rentalDocument.create({
    data: {
      tenant_id: tenantId,
      type: type,
      status: RentalDocumentStatus.DRAFT,
      lease_id: leaseId || null,
      installment_id: installmentId || null,
      payment_id: paymentId || null,
      document_number: documentNumber,
      title: title || null,
      description: description || null,
      issued_at: new Date(),
      created_by_user_id: actorUserId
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
      createdBy: {
        select: {
          id: true,
          email: true,
          fullName: true
        }
      }
    }
  });

  logger.info('Document generated', {
    documentId: document.id,
    tenantId,
    type,
    documentNumber
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'RENTAL_DOCUMENT_GENERATED',
    entityType: 'RENTAL_DOCUMENT',
    entityId: document.id,
    payload: {
      type,
      documentNumber,
      leaseId
    }
  });

  return document;
}

/**
 * Update document status
 * @param tenantId - Tenant ID
 * @param documentId - Document ID
 * @param status - New status
 * @param actorUserId - User updating the status
 * @returns Updated document
 */
export async function updateDocumentStatus(
  tenantId: string,
  documentId: string,
  status: RentalDocumentStatus,
  actorUserId: string,
  canViewLitigation: boolean = false
) {
  const document = await prisma.rentalDocument.findFirst({
    where: withLitigationScope({ id: documentId, tenant_id: tenantId }, canViewLitigation)
  });

  if (!document) {
    throw new NotFoundError(t('Document introuvable'));
  }

  // Bail clos : lecture seule (spec 053), sauf reçus et relevés ; avant toute écriture.
  if (document.lease_id && !CLOSED_LEASE_ALLOWED_TYPES.has(document.type)) {
    await assertLeaseWritable(prisma, tenantId, document.lease_id);
  }

  const updatedDocument = await prisma.rentalDocument.update({
    where: withLitigationScope({ id: documentId, tenant_id: tenantId }, canViewLitigation),
    data: {
      status: status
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
      }
    }
  });

  // SG-R2 : un contrat qui n'est plus en vigueur annule la demande de signature en cours.
  if (status !== RentalDocumentStatus.FINAL && document.type === 'LEASE_CONTRACT' && document.lease_id) {
    try {
      await cancelOpenRequestsForTarget({ tenantId, userId: actorUserId }, 'RentalLease', document.lease_id);
    } catch (error) {
      logger.error('Signature : annulation des demandes du bail en échec', {
        tenantId,
        error: error instanceof Error ? error.name : 'inconnue'
      });
    }
  }

  logger.info('Document status updated', {
    documentId,
    tenantId,
    oldStatus: document.status,
    newStatus: status
  });

  // Audit log
  logAuditEvent({
    actorUserId,
    tenantId,
    actionKey: 'RENTAL_DOCUMENT_STATUS_UPDATED',
    entityType: 'RENTAL_DOCUMENT',
    entityId: documentId,
    payload: {
      oldStatus: document.status,
      newStatus: status
    }
  });

  return updatedDocument;
}

/**
 * Get document by ID
 * @param tenantId - Tenant ID
 * @param documentId - Document ID
 * @returns Document or null
 */
export async function getDocumentById(tenantId: string, documentId: string, canViewLitigation: boolean = false) {
  const document = await prisma.rentalDocument.findFirst({
    where: withLitigationScope({ id: documentId, tenant_id: tenantId }, canViewLitigation),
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
}

/**
 * List documents with filters
 * @param tenantId - Tenant ID
 * @param filters - Optional filters
 * @param pagination - Optional pagination (page, limit)
 * @returns List of documents with pagination metadata
 */
export async function listDocuments(
  tenantId: string,
  filters?: {
    type?: RentalDocumentType;
    status?: RentalDocumentStatus;
    leaseId?: string;
    installmentId?: string;
    paymentId?: string;
    search?: string;
    from?: string;
    to?: string;
  },
  pagination?: {
    page?: number;
    limit?: number;
  },
  canViewLitigation: boolean = false
) {
  const where: any = withLitigationScope({ tenant_id: tenantId }, canViewLitigation);

  if (filters?.type) {
    where.type = filters.type;
  }

  if (filters?.status) {
    where.status = filters.status;
  }

  if (filters?.leaseId) {
    where.lease_id = filters.leaseId;
  }

  if (filters?.installmentId) {
    where.installment_id = filters.installmentId;
  }

  if (filters?.paymentId) {
    where.payment_id = filters.paymentId;
  }

  applyDocumentListExtras(where, filters); // search, from, to

  const page = pagination?.page || 1;
  const limit = pagination?.limit || 50;
  const skip = (page - 1) * limit;

  const [documents, total] = await Promise.all([
    prisma.rentalDocument.findMany({
      where,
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
      },
      orderBy: {
        issued_at: 'desc'
      },
      skip,
      take: limit
    }),
    prisma.rentalDocument.count({ where })
  ]);

  return {
    data: documents,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit)
    }
  };
}
