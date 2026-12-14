import { t } from '../../../i18n';
import { AppError } from '../../../middleware/error-middleware';
import { registerSignatureSource } from './registry';
import type { SignatureDocumentSource } from './types';

/**
 * Source « document locatif » (`RENTAL_DOCUMENT`, spec 053) : un document du dossier
 * d'un bail (congé, lettre, attestation…) envoyé en signature électronique. Squelette
 * du lot 0 : le type est connu du noyau (enum Prisma, `SIGNATURE_DOCUMENT_KINDS`) mais
 * `loadSource` refuse tant que le lot 5 n'a pas écrit la lecture et le scellement.
 * Les autres membres sont des valeurs sûres : aucun type ne peut être envoyé en
 * signature avant le lot 5, et rien n'est posé sur la cible.
 */
export const rentalDocumentSource: SignatureDocumentSource = {
  kind: 'RENTAL_DOCUMENT',
  targetType: 'RentalDocument',
  viewPermission: 'RENTAL_DOCUMENTS_VIEW',
  editPermission: 'RENTAL_DOCUMENTS_EDIT',
  feature: 'RENTAL',

  async assertTarget() {
    throw new AppError(t('Fonction non disponible.'), 501, 'NOT_IMPLEMENTED');
  },

  async loadSource() {
    throw new AppError(t('Fonction non disponible.'), 501, 'NOT_IMPLEMENTED');
  },

  /** Jamais intact : aucune demande ne peut exister avant le lot 5. */
  async isSourceIntact() {
    return false;
  },

  async onSealed() {
    // Rien à marquer avant le lot 5.
  }
};

registerSignatureSource(rentalDocumentSource);
