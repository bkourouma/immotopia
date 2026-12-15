import { Request, Response } from 'express';
import { z } from 'zod';
import {
  generateDocument,
  regenerateDocument,
  getDocumentFile,
  resolveLeaseDocumentType
} from '../services/document-generation-service';
import { toRentalDocumentDto } from '../services/rental-document-service';
import { DocumentType } from '@prisma/client';
import { AppError, BadRequestError, asyncHandler, UnauthorizedError } from '../middleware/error-middleware';
import { t } from '../i18n';
import { hasPermission } from '../services/permission-service';
import { visibleIssues } from '../lib/zod-compat';
import { LEASE_ENDING_DOC_TYPES, isLeaseEndingDocType } from '../lib/lease-endings/documents/generate';

const UNSUPPORTED_DOC_TYPES = ['LEASE_ADDENDUM', 'RENT_QUITTANCE', 'DEPOSIT_RECEIPT', 'OTHER'] as const;

const generateDocumentSchema = z.object({
  // `LEASE_CONTRACT` : contrat de bail dont le modele (habitation ou commercial) suit le type du bien.
  docType: z.enum([
    'LEASE_CONTRACT',
    'LEASE_HABITATION',
    'LEASE_COMMERCIAL',
    'RENT_RECEIPT',
    'RENT_STATEMENT',
    // Types connus mais sans générateur : refusés par une 400 explicite (BUG-2026-11-04-028/029).
    ...UNSUPPORTED_DOC_TYPES,
    // Spec 053 : acceptés par le schéma, refusés par le handler (une seule entrée : la génération de fin de bail).
    ...LEASE_ENDING_DOC_TYPES
  ]),
  sourceKey: z.string().guid(), // leaseId or paymentId
  templateId: z.string().guid().optional(),
  installmentId: z.string().guid().optional(),
  startDate: z.string().optional(), // For RENT_STATEMENT
  endDate: z.string().optional(), // For RENT_STATEMENT
  title: z.string().trim().max(200).optional(),
  description: z.string().trim().max(2000).optional()
});

/** Pièces de contentieux (053) : lisibles seulement avec RENTAL_LITIGATION_VIEW. */
async function canViewLitigation(userId: string | undefined, tenantId: string): Promise<boolean> {
  if (!userId) return false;
  return hasPermission(userId, 'RENTAL_LITIGATION_VIEW', tenantId);
}

/** Corps de la régénération : `templateId` UUID ou absent (jamais un objet de filtre Prisma). */
const regenerateDocumentSchema = z.object({ templateId: z.string().guid().nullish() }).strict();

/** Période d'un relevé : deux dates valides, fin >= début. */
function parseStatementPeriod(startDate?: string, endDate?: string): { startDate: Date; endDate: Date } {
  if (!startDate || !endDate) {
    throw new BadRequestError(t('Les dates de début et de fin sont requises pour le relevé de loyer'));
  }
  const start = new Date(startDate);
  const end = new Date(endDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new BadRequestError(t('Les dates de début et de fin du relevé sont invalides'));
  }
  if (end < start) {
    throw new BadRequestError(t('La date de fin du relevé doit être postérieure ou égale à la date de début'));
  }
  return { startDate: start, endDate: end };
}

/**
 * Generate a document
 * POST /api/v1/documents/generate
 */
export async function generateDocumentHandler(req: Request, res: Response): Promise<void> {
  try {
    const tenantId = req.tenantContext?.tenantId;
    const actorUserId = req.user?.userId;

    if (!actorUserId || !tenantId) {
      res.status(401).json({
        success: false,
        message: 'Non authentifié'
      });
      return;
    }

    // Validate request body
    const validatedData = generateDocumentSchema.parse(req.body);

    // Prepare additional params
    const additionalParams: any = {};
    if (validatedData.installmentId) {
      additionalParams.installmentId = validatedData.installmentId;
    }
    if (isLeaseEndingDocType(validatedData.docType)) {
      throw new BadRequestError(t('Utilisez la génération de fin de bail.'));
    }
    if ((UNSUPPORTED_DOC_TYPES as readonly string[]).includes(validatedData.docType)) {
      throw new BadRequestError(
        t(
          "Ce type de document ne peut pas être généré : aucun modèle n'existe pour lui. Types disponibles : contrat de bail, reçu de loyer, relevé."
        )
      );
    }
    if (validatedData.docType === 'RENT_STATEMENT') {
      Object.assign(additionalParams, parseStatementPeriod(validatedData.startDate, validatedData.endDate));
    } else if (validatedData.startDate && validatedData.endDate) {
      additionalParams.startDate = new Date(validatedData.startDate);
      additionalParams.endDate = new Date(validatedData.endDate);
    }

    const docType =
      validatedData.docType === 'LEASE_CONTRACT'
        ? await resolveLeaseDocumentType(tenantId, validatedData.sourceKey)
        : (validatedData.docType as DocumentType);

    const document = await generateDocument(
      tenantId,
      docType,
      validatedData.sourceKey,
      validatedData.templateId,
      Object.keys(additionalParams).length > 0 ? additionalParams : undefined,
      actorUserId,
      { title: validatedData.title, description: validatedData.description }
    );

    res.status(201).json({
      success: true,
      data: toRentalDocumentDto(document),
      message: `Document ${document.document_number} généré avec succès`
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      res.status(400).json({
        success: false,
        message: 'Données invalides',
        errors: visibleIssues(error.issues)
      });
      return;
    }

    if (error instanceof AppError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
        // Code propre à l'erreur (ex. `LEASE_CLOSED`) : le client s'y fie pour réagir.
        ...(error.code ? { code: error.code } : {}),
        // 409 : identifiant du contrat existant, a regenerer.
        ...(error.statusCode === 409 && error.data ? { data: error.data } : {})
      });
      return;
    }

    // Erreur non typée : son message peut citer un chemin disque ou du SQL.
    res.status(error instanceof Error ? 400 : 500).json({
      success: false,
      message: t('Erreur lors de la génération du document')
    });
  }
}

/**
 * Regenerate a document
 * POST /api/v1/documents/:id/regenerate
 */
export const regenerateDocumentHandler = asyncHandler(async (req: Request, res: Response) => {
  const tenantId = req.tenantContext?.tenantId;
  const { id } = req.params;
  const actorUserId = req.user?.userId;

  if (!actorUserId || !tenantId) {
    throw new UnauthorizedError('Non authentifié');
  }

  const { templateId } = regenerateDocumentSchema.parse(req.body ?? {});

  // Une erreur non typee (ENOENT/EACCES citant un chemin absolu) part vers
  // `errorHandler`, qui renvoie un message generique et journalise le detail.
  const document = await regenerateDocument(tenantId, id, templateId ?? undefined, actorUserId, {
    canViewLitigation: await canViewLitigation(actorUserId, tenantId)
  });

  res.json({
    success: true,
    data: toRentalDocumentDto(document),
    message: t('Document régénéré avec succès (révision {{revision}})', { revision: document.revision })
  });
});

/**
 * Download document file
 * GET /api/tenants/:tenantId/documents/:id/download
 */
export async function downloadDocumentHandler(req: Request, res: Response): Promise<void> {
  const logger = (await import('../utils/logger')).logger;

  try {
    const tenantId = req.tenantContext?.tenantId;
    const { id } = req.params;

    logger.info('downloadDocumentHandler: Starting download', {
      tenantId,
      documentId: id,
      userAgent: req.get('user-agent'),
      referer: req.get('referer')
    });

    if (!tenantId) {
      logger.warn('downloadDocumentHandler: No tenant ID', { documentId: id });
      res.status(400).json({
        success: false,
        message: 'Tenant ID is required'
      });
      return;
    }

    // Get document info first to verify it exists and get filename
    const { prisma } = await import('../utils/database');
    logger.info('downloadDocumentHandler: Fetching document from database', {
      tenantId,
      documentId: id
    });

    // Dossier de contentieux sans droit : le filtre rend la même 404 qu'un document inexistant.
    const litigationAllowed = await canViewLitigation(req.user?.userId, tenantId);
    const document = await prisma.rentalDocument.findFirst({
      where: {
        id,
        tenant_id: tenantId,
        ...(litigationAllowed ? {} : { legal_case_id: null })
      },
      select: {
        id: true,
        document_number: true,
        file_path: true,
        tenant_id: true
      }
    });

    if (!document) {
      logger.warn('downloadDocumentHandler: Document not found', {
        tenantId,
        documentId: id
      });
      res.status(404).json({
        success: false,
        message: 'Document not found'
      });
      return;
    }

    logger.info('downloadDocumentHandler: Document found', {
      documentId: document.id,
      documentNumber: document.document_number,
      hasFilePath: !!document.file_path
    });

    if (!document.file_path) {
      logger.warn('downloadDocumentHandler: Document file path is missing', {
        documentId: document.id,
        documentNumber: document.document_number
      });
      res.status(404).json({
        success: false,
        message: 'Document file not found'
      });
      return;
    }

    // Get file buffer
    logger.info('downloadDocumentHandler: Getting file buffer', {
      tenantId,
      documentId: id
    });

    const buffer = await getDocumentFile(tenantId, id, { canViewLitigation: litigationAllowed });

    logger.info('downloadDocumentHandler: File buffer retrieved', {
      documentId: id,
      bufferSize: buffer.length
    });

    const filename = document.document_number ? `${document.document_number}.docx` : `document_${id}.docx`;

    logger.info('downloadDocumentHandler: Sending file', {
      documentId: id,
      filename,
      bufferSize: buffer.length
    });

    // Set headers for file download
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`);
    res.setHeader('Content-Length', buffer.length.toString());

    // Send file
    res.send(buffer);

    logger.info('downloadDocumentHandler: File sent successfully', {
      documentId: id,
      filename
    });
  } catch (error) {
    const logger = (await import('../utils/logger')).logger;
    logger.error('Error downloading document', {
      error: error instanceof Error ? error.message : error,
      stack: error instanceof Error ? error.stack : undefined,
      documentId: req.params.id,
      tenantId: req.tenantContext?.tenantId
    });

    if (error instanceof AppError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message
      });
      return;
    }

    res.status(error instanceof Error ? 400 : 500).json({
      success: false,
      message: t('Erreur lors du téléchargement du document')
    });
  }
}
