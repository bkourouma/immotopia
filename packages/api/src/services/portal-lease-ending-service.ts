/**
 * Portails locataire et propriétaire, fin de bail — façade du service (spec 053, lot 7,
 * contracts.md §10).
 *
 * Les règles vivent dans `lib/lease-endings/portal/` :
 *  - locataire : `tenant-lease-ending.ts` (suivi du terme, préavis en ligne) ;
 *  - propriétaire : `owner-lease-endings.ts` (fins de bail, instruction) et
 *    `owner-legal-cases.ts` (dossiers de contentieux, accord pour agir) ;
 *  - documents : `portal-documents.ts` (téléchargement par route authentifiée).
 *
 * Chaque fonction reçoit le contexte du portail (agence, bail ou biens du périmètre, compte
 * connecté) posé par les middlewares d'accès : jamais un identifiant d'agence reçu du client.
 * Une réponse est toujours construite par un DTO explicite : aucune ligne Prisma n'est étalée,
 * aucune coordonnée d'intervenant, note interne, journal ni chemin de fichier n'en sort.
 */
export {
  getTenantLeaseEnding,
  submitTenantNotice,
  parseTenantNoticePayload,
  submitTenantNoticePayloadSchema
} from '../lib/lease-endings/portal/tenant-lease-ending';
export type {
  TenantLeaseEndingDto,
  TenantLeaseEndingNoticeDto,
  TenantLeaseEndingExitDto
} from '../lib/lease-endings/portal/tenant-lease-ending';

export {
  listOwnerLeaseEndings,
  submitOwnerInstruction,
  ownerInstructionSchema
} from '../lib/lease-endings/portal/owner-lease-endings';
export type { OwnerLeaseEnding } from '../lib/lease-endings/portal/owner-lease-endings';

export {
  listOwnerLegalCases,
  getOwnerLegalCase,
  submitOwnerConsent,
  ownerConsentSchema
} from '../lib/lease-endings/portal/owner-legal-cases';
export type { OwnerLegalCase, OwnerLegalCaseDetail } from '../lib/lease-endings/portal/owner-legal-cases';

export { getTenantPortalDocumentFile, getOwnerPortalDocumentFile } from '../lib/lease-endings/portal/portal-documents';
export type { PortalDocumentFile } from '../lib/lease-endings/portal/portal-documents';
export type { TenantPortalCtx, OwnerPortalCtx } from '../lib/lease-endings/portal/portal-shared';
