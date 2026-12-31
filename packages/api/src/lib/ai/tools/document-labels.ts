/**
 * Libellés des types et statuts de documents affichés dans les tableaux de
 * l'assistant. Mêmes mots que côté web. Des fonctions, et non des constantes de
 * module : `t()` se lit à l'appel, dans la langue de la requête. Les `Record`
 * typés sur les enums font échouer le typage si une valeur manque.
 */
import type { PropertyDocumentType, RentalDocumentStatus, RentalDocumentType } from '@prisma/client';
import { t } from '../../../i18n';

export const rentalDocumentTypeLabels = (): Record<RentalDocumentType, string> => ({
  LEASE_CONTRACT: t('Contrat de bail'),
  LEASE_ADDENDUM: t('Avenant'),
  RENT_RECEIPT: t('Quittance de loyer'),
  RENT_QUITTANCE: t('Quittance'),
  DEPOSIT_RECEIPT: t('Reçu de dépôt'),
  STATEMENT: t('Relevé'),
  OTHER: t('Autre')
});

export const rentalDocumentStatusLabels = (): Record<RentalDocumentStatus, string> => ({
  DRAFT: t('Brouillon'),
  FINAL: t('Final'),
  VOID: t('Annulé'),
  SUPERSEDED: t('Remplacé')
});

export const propertyDocumentTypeLabels = (): Record<PropertyDocumentType, string> => ({
  TITLE_DEED: t('Titre de propriété'),
  MANDATE: t('Mandat'),
  PLAN: t('Plan'),
  TAX_DOCUMENT: t('Document fiscal'),
  SYNDICATE_PV: t("Procès-verbal d'assemblée"),
  SYNDICATE_BUDGET: t('Budget du syndicat'),
  SYNDICATE_CONTRAT: t('Contrat du syndicat'),
  SYNDICATE_REGL_COPRO: t('Règlement de copropriété'),
  NOTARIAL_DEED: t('Acte notarié'),
  INSURANCE: t('Assurance'),
  TECHNICAL_DIAGNOSIS: t('Diagnostic technique'),
  BUILDING_PERMIT: t('Permis de construire'),
  LAND_CONCESSION: t('Arrêté de concession définitive (ACD)'),
  OTHER: t('Autre')
});

export const propertyDocumentStatusLabels = (): Record<'VALID' | 'EXPIRED', string> => ({
  VALID: t('Valide'),
  EXPIRED: t('Expiré')
});
