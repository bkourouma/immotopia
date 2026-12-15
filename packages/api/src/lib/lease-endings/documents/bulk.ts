import { AppError } from '../../../middleware/error-middleware';
import { logger } from '../../../utils/logger';
import type { BulkDocType } from './doc-type-registry';
import { generateLeaseEndingDocument } from './generate';

/**
 * Génération en lot (contracts.md §5.2) : un avis d'échéance ou une demande
 * d'instruction par bail, traités UN PAR UN (le compteur de numéros reste ordonné et
 * une panne ne gâche pas le reste). Un bail refusé (clos, hors agence, sans modèle…)
 * va dans `failed` avec son message ; les autres sont générés.
 */

export interface BulkGenerateInput {
  tenantId: string;
  actorUserId: string;
  docType: BulkDocType;
  leaseIds: string[];
}

export interface BulkGenerateResult {
  generated: Array<{ leaseId: string; documentId: string }>;
  failed: Array<{ leaseId: string; message: string }>;
}

/** Message montrable : celui d'une erreur typée, jamais le détail d'une panne inattendue. */
function failureMessage(error: unknown): string {
  return error instanceof AppError ? error.message : 'La génération a échoué.';
}

export async function generateLeaseEndingDocumentsBulk(input: BulkGenerateInput): Promise<BulkGenerateResult> {
  const result: BulkGenerateResult = { generated: [], failed: [] };
  for (const leaseId of new Set(input.leaseIds)) {
    try {
      const { document } = await generateLeaseEndingDocument({
        tenantId: input.tenantId,
        actorUserId: input.actorUserId,
        docType: input.docType,
        leaseId
      });
      result.generated.push({ leaseId, documentId: document.id });
    } catch (error) {
      if (!(error instanceof AppError)) {
        logger.error('Génération en lot : erreur inattendue', {
          tenantId: input.tenantId,
          leaseId,
          error: error instanceof Error ? error.name : 'inconnue'
        });
      }
      result.failed.push({ leaseId, message: failureMessage(error) });
    }
  }
  return result;
}
