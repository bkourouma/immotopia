import type { DocumentType } from '@prisma/client';
import { NotFoundError } from '../../../middleware/error-middleware';
import { prisma } from '../../../utils/database';
import { getLeaseEndingSettings } from '../settings';
import { fillBlanks, monthsLabel } from './context-helpers';
import { buildExitContext } from './contexts/exit';
import { buildLitigationContext } from './contexts/litigation';
import { buildNoticesContext } from './contexts/notices';
import { buildRenewalContext } from './contexts/renewal';
import type { LeaseEndingDocType, LeaseEndingDocumentSource } from './generate';
import type { FamilyContextBuilder, FamilyContextResult, LeaseBaseRow, LeaseEndingBase } from './types';

export type { LeaseEndingDocumentSource } from './generate';

/**
 * Contexte de rendu d'un document de fin de bail (spec 053, partie G).
 *
 * 1. `loadLeaseEndingBase` : le bail (dans l'agence, sinon 404), le contexte commun (agence,
 *    locataire, bailleur, bien, conditions, identité de l'émetteur : `buildLease…Context` du
 *    générateur existant) et les préavis.
 * 2. Le constructeur de la famille du type ajoute les variables propres au document, après
 *    contrôle de ses sources (absente ou d'un autre bail : 400 ; hors agence : 404).
 * 3. Toute valeur vide devient « — » : un modèle ne montre jamais `{{NOM}}`.
 *
 * Les quatre variables que `validateContext` exige (AGENCE_NOM, LOCATAIRE_NOM, BAIL_NUMERO,
 * BAIL_LOYER_MENSUEL) viennent du contexte commun : elles sont présentes pour TOUS les types.
 */

const BUILDERS: Record<LeaseEndingDocType, FamilyContextBuilder> = {
  LEASE_END_NOTICE: buildRenewalContext,
  OWNER_END_INSTRUCTION_REQUEST: buildRenewalContext,
  RENEWAL_PROPOSAL: buildRenewalContext,
  RENEWAL_ADDENDUM: buildRenewalContext,
  LEASE_AMENDMENT: buildRenewalContext,
  LANDLORD_REPOSSESSION_NOTICE: buildNoticesContext,
  NON_RENEWAL_NOTICE: buildNoticesContext,
  TENANT_NOTICE_ACKNOWLEDGMENT: buildNoticesContext,
  RENEWAL_REQUEST_RESPONSE: buildNoticesContext,
  TERMINATION_REQUEST_LETTER: buildNoticesContext,
  EXIT_INSPECTION_CONVOCATION: buildExitContext,
  KEYS_HANDOVER_REPORT: buildExitContext,
  EXIT_FINAL_STATEMENT: buildExitContext,
  DEPOSIT_REFUND_LETTER: buildExitContext,
  LEASE_END_CERTIFICATE: buildExitContext,
  PAYMENT_FORMAL_NOTICE: buildLitigationContext,
  PAYMENT_PLAN_AGREEMENT: buildLitigationContext,
  VACATE_COMMITMENT: buildLitigationContext,
  LEGAL_TRANSMITTAL_SLIP: buildLitigationContext,
  LEGAL_CASE_FOLLOWUP_SHEET: buildLitigationContext
};

const LEASE_SELECT = {
  id: true,
  lease_number: true,
  status: true,
  lease_type: true,
  start_date: true,
  end_date: true,
  duration_months: true,
  renewal_mode: true,
  renewal_term_months: true,
  landlord_notice_months: true,
  tenant_notice_months: true,
  currency: true,
  rent_amount: true,
  service_charge_amount: true,
  security_deposit_amount: true,
  termination_clause: true,
  owner_client_id: true,
  primary_renter_client_id: true
} as const;

const LEASE_TYPE_LABEL: Record<LeaseBaseRow['lease_type'], string> = {
  HABITATION: 'bail à usage d’habitation',
  PROFESSIONAL: 'bail à usage professionnel',
  OTHER: 'bail'
};

/** Charge le bail et le contexte commun ; 404 si le bail n'est pas de l'agence. */
export async function loadLeaseEndingBase(tenantId: string, leaseId: string): Promise<LeaseEndingBase> {
  const lease = (await prisma.rentalLease.findFirst({
    where: { id: leaseId, tenant_id: tenantId },
    select: LEASE_SELECT
  })) as LeaseBaseRow | null;
  if (!lease) throw new NotFoundError('Bail introuvable.');

  // Import à l'usage : ce service importe lui-même le générateur 053 (cycle d'imports sinon).
  const builder = await import('../../../services/document-context-builder');
  const isProfessional = lease.lease_type === 'PROFESSIONAL';
  const common = isProfessional
    ? await builder.buildLeaseCommercialContext(tenantId, leaseId)
    : await builder.buildLeaseHabitationContext(tenantId, leaseId);

  const { settings } = await getLeaseEndingSettings(tenantId);
  const defaults = settings.noticeMonths[lease.lease_type];
  const noticeMonths = {
    landlord: lease.landlord_notice_months ?? defaults.landlord,
    tenant: lease.tenant_notice_months ?? defaults.tenant
  };

  return {
    tenantId,
    leaseId,
    lease,
    isProfessional,
    currency: String(common.DEVISE ?? 'FCFA'),
    noticeMonths,
    formalNoticeDays: settings.formalNoticeDays,
    common: {
      ...common,
      // Le générateur remplace la référence par le numéro attribué au document.
      DATE_EMISSION_DOCUMENT: common.DATE_EMISSION_DOCUMENT || new Date().toLocaleDateString('fr-FR'),
      REFERENCE_DOCUMENT: common.REFERENCE_DOCUMENT || common.BAIL_NUMERO,
      BAIL_TYPE_LIBELLE: LEASE_TYPE_LABEL[lease.lease_type],
      BAIL_PREAVIS_BAILLEUR: monthsLabel(noticeMonths.landlord),
      BAIL_PREAVIS_LOCATAIRE: monthsLabel(noticeMonths.tenant)
    }
  };
}

/** Contexte et rattachements d'un document : voir `buildLeaseEndingContext` pour le seul contexte. */
export async function buildLeaseEndingContextDetailed(
  tenantId: string,
  docType: DocumentType,
  source: LeaseEndingDocumentSource
): Promise<FamilyContextResult & { context: Record<string, any> }> {
  const builder = BUILDERS[docType as LeaseEndingDocType];
  if (!builder) throw new NotFoundError('Type de document inconnu.');
  const base = await loadLeaseEndingBase(tenantId, source.leaseId);
  const result = await builder({ docType: docType as LeaseEndingDocType, base, source });
  return { ...result, context: fillBlanks({ ...base.common, ...result.values }) };
}

/** Contexte de rendu d'un document de fin de bail (toutes les variables du modèle, aucune vide). */
export async function buildLeaseEndingContext(
  tenantId: string,
  docType: DocumentType,
  source: LeaseEndingDocumentSource
): Promise<Record<string, any>> {
  return (await buildLeaseEndingContextDetailed(tenantId, docType, source)).context;
}
