import type { DocumentType } from '@prisma/client';
import { AppError } from '../../../middleware/error-middleware';
import { t } from '../../../i18n';
import type { LeaseEndingDocumentSource } from './generate';

export type { LeaseEndingDocumentSource } from './generate';

/**
 * Contexte de rendu d'un document de fin de bail (spec 053, partie G).
 * Écrit au lot 5 ; le squelette du lot 0 répond 501.
 */
export async function buildLeaseEndingContext(
  _tenantId: string,
  _docType: DocumentType,
  _source: LeaseEndingDocumentSource
): Promise<Record<string, any>> {
  throw new AppError(t('Fonction non disponible.'), 501, 'NOT_IMPLEMENTED');
}
