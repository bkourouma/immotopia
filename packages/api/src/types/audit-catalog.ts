import { AuditActionKey, AuditCategoryValue, AuditVisibilityValue } from './audit-types';

/**
 * Catalogue des actions auditées (ADR-006, specs/023-audit-deux-niveaux §4).
 *
 * Chaque `AuditActionKey` déclare ici de quel niveau elle relève :
 *   - `visibility` : `TENANT` = l'agence concernée peut la lire ;
 *     `PLATFORM_ONLY` = réservée à la plateforme (réglages internes, marqueurs
 *     techniques) ;
 *   - `category` : famille d'action, pour filtrer ;
 *   - `critical` : la trace doit être écrite DANS la transaction métier
 *     (`recordAuditEvent(tx, …)`), pas dans la file asynchrone ;
 *   - `redact` : clés supplémentaires à masquer dans `payload` / `changes`, en
 *     plus des clés sensibles masquées partout (`audit-entry-builder.ts`).
 *
 * `Record<AuditActionKey, …>` : le compilateur refuse une clé sans entrée, et
 * `__tests__/unit/audit-catalog.test.ts` le vérifie aussi à l'exécution.
 */
export interface AuditCatalogEntry {
  category: AuditCategoryValue;
  visibility: AuditVisibilityValue;
  critical?: boolean;
  redact?: string[];
}

type Extra = Pick<AuditCatalogEntry, 'critical' | 'redact'>;

/** Lot 041 : le numero du chef de chantier n'apparait jamais en clair dans l'audit. */
const STOCK_WHATSAPP_REDACT = ['phone', 'phoneE164'];

/** Spec 047 : numeros de telephone (reception, payeur) jamais en clair dans l'audit. */
const DECLARED_PAYMENT_REDACT = [
  'phone',
  'phoneE164',
  'payerPhone',
  'receivingPhone',
  'phoneNumber',
  'transactionReference',
  'transactionRef'
];

/** Spec 044 : contact (e-mail, numero), IP et signature ne figurent jamais en clair dans l'audit. */
const SIGNATURE_REDACT = ['contact', 'email', 'phone', 'phoneE164', 'ip', 'ipAddress', 'signature'];

/** Visible de l'agence concernée. */
const tenant = (category: AuditCategoryValue, extra: Extra = {}): AuditCatalogEntry => ({
  category,
  visibility: 'TENANT',
  ...extra
});

/** Réservée à la plateforme : jamais montrée à l'agence. */
const internal = (category: AuditCategoryValue, extra: Extra = {}): AuditCatalogEntry => ({
  category,
  visibility: 'PLATFORM_ONLY',
  ...extra
});

export const AUDIT_CATALOG: Record<AuditActionKey, AuditCatalogEntry> = {
  // Authentification
  [AuditActionKey.AUTH_LOGIN_SUCCEEDED]: tenant('AUTH'),
  [AuditActionKey.AUTH_LOGIN_FAILED]: tenant('AUTH'),
  [AuditActionKey.AUTH_LOGOUT]: tenant('AUTH'),
  [AuditActionKey.AUTH_GOOGLE_LOGIN]: tenant('AUTH'),
  [AuditActionKey.AUTH_TOKEN_REFRESHED]: tenant('AUTH'),
  [AuditActionKey.AUTH_TOKEN_REUSE_DETECTED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.AUTH_PASSWORD_RESET_REQUESTED]: tenant('AUTH'),
  [AuditActionKey.AUTH_PASSWORD_RESET_COMPLETED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.AUTH_EMAIL_VERIFIED]: tenant('AUTH'),

  // Agences
  [AuditActionKey.TENANT_CREATED]: tenant('ADMIN'),
  [AuditActionKey.TENANT_UPDATED]: tenant('ADMIN'),
  [AuditActionKey.TENANT_SUSPENDED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.TENANT_ACTIVATED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.TENANT_DATA_EXPORT_REQUESTED]: tenant('EXPORT', { critical: true }),
  // Lecture (un fichier servi), sans écriture en base à rendre atomique : asynchrone.
  [AuditActionKey.TENANT_DATA_EXPORT_DOWNLOADED]: tenant('EXPORT'),
  [AuditActionKey.TENANT_DATA_EXPORT_DELETED]: tenant('EXPORT'),

  // Modules
  [AuditActionKey.MODULE_ENABLED]: tenant('ADMIN'),
  [AuditActionKey.MODULE_DISABLED]: tenant('ADMIN'),

  // Utilisateurs et rôles
  [AuditActionKey.USER_INVITED]: tenant('ADMIN'),
  [AuditActionKey.USER_CREATED]: tenant('ADMIN'),
  [AuditActionKey.USER_UPDATED]: tenant('ADMIN'),
  [AuditActionKey.USER_DISABLED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.USER_ENABLED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.ROLE_ASSIGNED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.ROLE_REMOVED]: tenant('SECURITY', { critical: true }),
  // Profils d'utilisateurs de l'agence : les droits d'un profil changent, trace dans la transaction.
  [AuditActionKey.TENANT_ROLE_CREATED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.TENANT_ROLE_UPDATED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.TENANT_ROLE_DELETED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.PASSWORD_RESET]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.SESSIONS_REVOKED]: tenant('SECURITY', { critical: true }),

  // Abonnements
  [AuditActionKey.SUBSCRIPTION_CREATED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_UPDATED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_CANCELED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.SUBSCRIPTION_ITEM_ADDED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_ITEM_REMOVED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_PACK_CHANGED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_SETTINGS_UPDATED]: internal('BILLING'),
  [AuditActionKey.SUBSCRIPTION_MIGRATED_TO_PACKS]: internal('BILLING'),
  [AuditActionKey.CAPACITY_OVERRIDE_GRANTED]: internal('BILLING', { critical: true }),
  [AuditActionKey.CAPACITY_OVERRIDE_REVOKED]: internal('BILLING', { critical: true }),
  [AuditActionKey.SUBSCRIPTION_MANUAL_READ_ONLY_SET]: tenant('BILLING', { critical: true }),
  [AuditActionKey.SUBSCRIPTION_MANUAL_READ_ONLY_CLEARED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.CATALOG_ITEM_UPDATED]: internal('BILLING'),
  [AuditActionKey.MODULE_OVERRIDE_CLEARED]: internal('BILLING'),
  [AuditActionKey.SUBSCRIPTION_ITEM_UPDATED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_EXTENSION_REQUESTED]: tenant('BILLING'),
  [AuditActionKey.SUBSCRIPTION_EXTENSION_REQUEST_HANDLED]: tenant('BILLING'),
  [AuditActionKey.PLATFORM_PAYMENT_STARTED]: tenant('BILLING'),

  // Factures
  [AuditActionKey.INVOICE_CREATED]: tenant('BILLING'),
  [AuditActionKey.INVOICE_MARKED_PAID]: tenant('BILLING', { critical: true }),
  [AuditActionKey.INVOICE_CANCELED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.INVOICE_ISSUED]: tenant('BILLING'),
  [AuditActionKey.INVOICE_CREDIT_NOTE_ISSUED]: tenant('BILLING', { critical: true }),

  // CRM
  [AuditActionKey.CRM_FOLLOWUP_RESCHEDULED]: tenant('DATA'),
  [AuditActionKey.CRM_FOLLOWUP_MARKED_DONE]: tenant('DATA'),

  // Biens
  [AuditActionKey.PROPERTY_CREATED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_UPDATED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_DELETED]: tenant('DATA', { critical: true }),
  [AuditActionKey.PROPERTY_PUBLISHED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_UNPUBLISHED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_STATUS_CHANGED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_MEDIA_UPLOADED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_DOCUMENT_UPLOADED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_MANDATE_CREATED]: tenant('DATA'),
  [AuditActionKey.PROPERTY_MANDATE_REVOKED]: tenant('DATA', { critical: true }),
  [AuditActionKey.PROPERTY_VISIT_SCHEDULED]: tenant('DATA'),

  // Syndic
  [AuditActionKey.SYNDICATE_FUND_CREATED]: tenant('DATA'),
  [AuditActionKey.SYNDICATE_FUND_RENAMED]: tenant('DATA'),
  [AuditActionKey.SYNDICATE_FUND_BALANCE_ADJUSTED]: tenant('DATA', { critical: true }),
  [AuditActionKey.SYNDICATE_FUND_ASSIGNMENT_CHANGED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_PROVIDER_INVOICE_FILE_ATTACHED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_PROVIDER_INVOICE_FILE_REPLACED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_PROVIDER_INVOICE_FILE_REMOVED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_COOWNER_PORTAL_INVITED]: tenant('ADMIN'),
  [AuditActionKey.SYNDIC_COOWNER_PORTAL_REVOKED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.SYNDIC_MEETING_JOINED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_VOTE_CAST]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_ATTENDANCE_SET]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_VOTE_OPENED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_VOTE_CLOSED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_LINK_ISSUED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_MEETING_LINKS_REVOKED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_TOKEN_ISSUED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_SPEAK_GRANTED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_SPEAK_REVOKED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_PARTICIPANT_REMOVED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_PARTICIPANT_MUTED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_MEDIA_LOCKED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_MEETING_VISIO_MEDIA_UNLOCKED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_MEETING_RECORDING_STARTED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_RECORDING_STOPPED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_RECORDING_AVAILABLE]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_RECORDING_DELETED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.SYNDIC_MEETING_RECORDING_ACCESSED]: tenant('SECURITY'),
  // Moderation de la discussion ecrite de la visio (spec 046).
  [AuditActionKey.SYNDIC_MEETING_CHAT_MESSAGE_HIDDEN]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_CHAT_MESSAGE_RESTORED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_CHAT_PARTICIPANT_MUTED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_CHAT_PARTICIPANT_UNMUTED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_CHAT_OPENED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_MEETING_CHAT_CLOSED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_CHARGE_RECEIPT_EMAIL_RESENT]: tenant('DATA'),
  // Paiement mobile des copropriétaires (spec 042).
  [AuditActionKey.SYNDIC_GATEWAY_CONFIG_UPDATED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_ONLINE_PAYMENT_STARTED]: tenant('BILLING'),
  [AuditActionKey.SYNDIC_ONLINE_PAYMENT_CONFIRMED]: tenant('BILLING'),
  [AuditActionKey.SYNDIC_ONLINE_PAYMENT_REVIEW]: tenant('BILLING'),
  [AuditActionKey.SYNDIC_ONLINE_PAYMENT_RESOLVED]: tenant('BILLING'),
  [AuditActionKey.SYNDIC_GATEWAY_PAYOUT_RECORDED]: tenant('BILLING'),
  [AuditActionKey.SYNDIC_CHARGE_PAYMENT_LINK_SENT]: tenant('BILLING'),
  [AuditActionKey.SECURE_LINK_CHARGE_PAYMENT_STARTED]: tenant('BILLING'),

  // Spec 047 : paiement mobile money declare par le coproprietaire.
  [AuditActionKey.SYNDIC_RECEIVING_NUMBER_CREATED]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.SYNDIC_RECEIVING_NUMBER_UPDATED]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.SYNDIC_RECEIVING_NUMBER_DEACTIVATED]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),

  // Spec 048, lot Q : comptes de reception (alias, QR) de l'agence et des coproprietes.
  [AuditActionKey.RECEIVING_ACCOUNT_CREATED]: tenant('DATA'),
  [AuditActionKey.RECEIVING_ACCOUNT_UPDATED]: tenant('DATA'),
  [AuditActionKey.RECEIVING_ACCOUNT_DELETED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_DECLARED_PAYMENT_SETTINGS_UPDATED]: tenant('SECURITY'),
  [AuditActionKey.SYNDIC_PAYMENT_DECLARATION_CREATED]: tenant('BILLING', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.SYNDIC_PAYMENT_DECLARATION_CANCELED]: tenant('BILLING', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.SYNDIC_PAYMENT_DECLARATION_APPROVED]: tenant('BILLING', {
    critical: true,
    redact: DECLARED_PAYMENT_REDACT
  }),
  [AuditActionKey.SYNDIC_PAYMENT_DECLARATION_REJECTED]: tenant('BILLING', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.SYNDIC_PAYMENT_PROOF_VIEWED]: tenant('DATA'),
  [AuditActionKey.SYNDIC_PAYMENT_PROOF_READ]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),

  // Patrimoine : rapport propriétaire, sinistres, régularisation foncière.
  [AuditActionKey.PATRIMOINE_OWNER_MONTHLY_REPORT_SENT]: tenant('DATA'),
  [AuditActionKey.PATRIMOINE_INSURANCE_CLAIM_DECLARED]: tenant('DATA'),
  [AuditActionKey.PATRIMOINE_INSURANCE_CLAIM_STATUS_CHANGED]: tenant('DATA'),
  [AuditActionKey.LAND_REGULARIZATION_CREATED]: tenant('DATA'),
  [AuditActionKey.LAND_REGULARIZATION_STATUS_CHANGED]: tenant('DATA'),
  [AuditActionKey.LAND_STEP_STATUS_CHANGED]: tenant('DATA'),
  [AuditActionKey.LAND_STEP_UPDATED]: tenant('DATA'),

  // Liens sécurisés et accès de tiers de confiance : jamais le jeton ni son hash.
  [AuditActionKey.SECURE_LINK_CREATED]: tenant('SECURITY'),
  [AuditActionKey.SECURE_LINK_VIEWED]: tenant('SECURITY'),
  [AuditActionKey.SECURE_LINK_REVOKED]: tenant('SECURITY'),
  [AuditActionKey.SECURE_LINK_PAYMENT_STARTED]: tenant('BILLING'),
  [AuditActionKey.RENTAL_PAYMENT_LINK_SENT]: tenant('BILLING'),
  [AuditActionKey.RENTAL_PAYMENT_STATUS_CHANGED]: tenant('BILLING', { critical: true }),

  // Paiement locatif, parité Syndic (numéros de réception, déclarations, paiement en ligne).
  [AuditActionKey.RENTAL_RECEIVING_NUMBER_CREATED]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.RENTAL_RECEIVING_NUMBER_UPDATED]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.RENTAL_RECEIVING_NUMBER_DEACTIVATED]: tenant('DATA', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.RENTAL_DECLARED_PAYMENT_SETTINGS_UPDATED]: tenant('SECURITY'),
  [AuditActionKey.RENTAL_PAYMENT_DECLARATION_CREATED_FOR_THIRD_PARTY]: tenant('BILLING', {
    redact: DECLARED_PAYMENT_REDACT
  }),
  [AuditActionKey.RENTAL_PAYMENT_DECLARATION_APPROVED_WITH_CORRECTION]: tenant('BILLING', {
    critical: true,
    redact: DECLARED_PAYMENT_REDACT
  }),
  [AuditActionKey.RENTAL_PAYMENT_DECLARATION_REJECTED]: tenant('BILLING', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.RENTAL_PAYMENT_DECLARATION_CANCELED]: tenant('BILLING', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.RENTAL_PAYMENT_DECLARATION_PROOF_VIEWED]: tenant('BILLING', { redact: DECLARED_PAYMENT_REDACT }),
  [AuditActionKey.RENTAL_ONLINE_PAYMENT_REVIEW]: tenant('BILLING'),
  [AuditActionKey.RENTAL_ONLINE_PAYMENT_RESOLVED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.RENTAL_COLLECTION_PAYOUT_RECORDED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.RENTAL_PAYMENT_REMINDER_SENT]: tenant('BILLING'),
  [AuditActionKey.EXTERNAL_ACCESS_GRANT_CREATED]: tenant('SECURITY'),
  [AuditActionKey.EXTERNAL_ACCESS_GRANT_UPDATED]: tenant('SECURITY'),
  [AuditActionKey.EXTERNAL_ACCESS_GRANT_REVOKED]: tenant('SECURITY'),
  [AuditActionKey.EXTERNAL_ACCESS_GRANT_LINK_SENT]: tenant('SECURITY'),
  [AuditActionKey.EXTERNAL_ACCESS_GRANT_VIEWED]: tenant('SECURITY'),
  [AuditActionKey.EXTERNAL_ACCESS_GRANT_DOCUMENT_DOWNLOADED]: tenant('EXPORT'),

  // Identité des documents
  [AuditActionKey.DOCUMENT_SIGNATURE_UPLOADED]: tenant('DATA'),
  [AuditActionKey.DOCUMENT_SIGNATURE_REMOVED]: tenant('DATA'),

  // ImmoCopilot
  [AuditActionKey.AI_CHAT_TURN]: tenant('AI'),
  [AuditActionKey.AI_TOOL_CALLED]: tenant('AI'),
  [AuditActionKey.AI_TOOL_DENIED]: tenant('SECURITY'),
  [AuditActionKey.AI_PROPOSAL_ISSUED]: tenant('AI'),
  [AuditActionKey.AI_PROPOSAL_REDEEMED]: tenant('AI'),
  [AuditActionKey.AI_ACTION_EXECUTED]: tenant('AI', { critical: true }),
  [AuditActionKey.AI_ACTION_REJECTED]: tenant('AI'),
  [AuditActionKey.AI_PROPOSAL_REJECTED]: tenant('AI'),
  [AuditActionKey.AI_SETTINGS_UPDATED]: internal('AI', { critical: true }),

  // CRM (clés historiques, longtemps passées en chaîne libre)
  [AuditActionKey.CRM_ACTIVITY_CREATED]: tenant('DATA'),
  [AuditActionKey.CRM_CONTACT_CREATED]: tenant('DATA'),
  [AuditActionKey.CRM_CONTACT_UPDATED]: tenant('DATA'),
  [AuditActionKey.CRM_CONTACT_DELETED]: tenant('DATA', { critical: true }),
  [AuditActionKey.CRM_CONTACT_CONVERTED]: tenant('DATA'),
  [AuditActionKey.CRM_CONTACT_ROLES_UPDATED]: tenant('DATA'),
  [AuditActionKey.CRM_CONTACT_ROLE_DELETED]: tenant('DATA'),
  [AuditActionKey.CRM_DEAL_CREATED]: tenant('DATA'),
  [AuditActionKey.CRM_DEAL_UPDATED]: tenant('DATA'),
  [AuditActionKey.CRM_DEAL_STAGE_CHANGED]: tenant('DATA'),

  // Documents
  [AuditActionKey.DOCUMENT_GENERATED]: tenant('DATA'),
  [AuditActionKey.DOCUMENT_REGENERATED]: tenant('DATA'),
  [AuditActionKey.DOCUMENT_TEMPLATE_UPLOADED]: tenant('ADMIN'),
  [AuditActionKey.DOCUMENT_TEMPLATE_ACTIVATED]: tenant('ADMIN'),
  [AuditActionKey.DOCUMENT_TEMPLATE_DEACTIVATED]: tenant('ADMIN'),
  [AuditActionKey.DOCUMENT_TEMPLATE_SET_DEFAULT]: tenant('ADMIN'),
  [AuditActionKey.DOCUMENT_TEMPLATE_DELETED]: tenant('ADMIN', { critical: true }),

  // Maintenance
  [AuditActionKey.MAINTENANCE_TICKET_CREATED]: tenant('DATA'),
  [AuditActionKey.MAINTENANCE_VENDOR_CREATED]: tenant('DATA'),
  [AuditActionKey.MAINTENANCE_VENDOR_UPDATED]: tenant('DATA'),
  [AuditActionKey.MAINTENANCE_VENDOR_DEACTIVATED]: tenant('DATA'),
  [AuditActionKey.MAINTENANCE_VENDOR_DELETED]: tenant('DATA', { critical: true }),

  // Location
  [AuditActionKey.RENTAL_LEASE_CREATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_UPDATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_STATUS_UPDATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_DELETED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_LEASE_CO_RENTER_ADDED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_CO_RENTER_REMOVED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_RENT_REVISED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_RENEWED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_AMENDED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_TERMINATED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_DOCUMENT_GENERATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_DOCUMENT_STATUS_UPDATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_DEPOSIT_CREATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_DEPOSIT_MOVEMENT_CREATED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_DEPOSIT_MOVEMENT_DELETED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_INSTALLMENT_MARKED_OVERDUE]: tenant('SYSTEM'),
  [AuditActionKey.RENTAL_PENALTY_CALCULATED]: tenant('SYSTEM'),
  [AuditActionKey.RENTAL_PENALTY_UPDATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_PENALTY_DELETED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_PENALTY_JUSTIFICATION_UPLOADED]: tenant('DATA'),

  // Fin de bail, sortie et indemnité d'occupation (spec 053). Données financières du bail :
  // DATA. Critiques : la restitution du dépôt (sortie d'argent), le verrouillage du décompte
  // final (fige les montants dus) et la clôture de la sortie (met fin au bail dans les faits).
  [AuditActionKey.LEASE_EXIT_OPENED]: tenant('DATA'),
  [AuditActionKey.LEASE_EXIT_UPDATED]: tenant('DATA'),
  [AuditActionKey.LEASE_EXIT_STEP_UPDATED]: tenant('DATA'),
  [AuditActionKey.LEASE_EXIT_KEYS_HANDOVER]: tenant('DATA'),
  [AuditActionKey.LEASE_EXIT_FINAL_STATEMENT_LOCKED]: tenant('DATA', { critical: true }),
  [AuditActionKey.LEASE_EXIT_DEPOSIT_REFUND]: tenant('DATA', { critical: true }),
  [AuditActionKey.LEASE_EXIT_COMPLETED]: tenant('DATA', { critical: true }),
  [AuditActionKey.LEASE_EXIT_CANCELED]: tenant('DATA'),
  [AuditActionKey.LEASE_OCCUPANCY_INDEMNITY_ENABLED]: tenant('DATA'),
  [AuditActionKey.LEASE_OCCUPANCY_INDEMNITY_STOPPED]: tenant('DATA'),
  [AuditActionKey.LEASE_OCCUPANCY_INDEMNITY_REACTIVATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_ENDING_TERMS_UPDATED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_ENDING_SETTINGS_UPDATED]: tenant('SECURITY'),
  // Raccords du lot R2 (spec 053) : clôture et réouverture du bail critiques, le reste est DATA.
  [AuditActionKey.RENTAL_LEASE_CLOSED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_LEASE_REOPENED]: tenant('DATA', { critical: true }),
  [AuditActionKey.RENTAL_LEASE_ARCHIVED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_UNARCHIVED]: tenant('DATA'),
  [AuditActionKey.RENTAL_LEASE_DOSSIER_EXPORTED]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_SUBMITTED]: tenant('DATA'),
  [AuditActionKey.OWNER_INSTRUCTION_GIVEN]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_CREATED]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_UPDATED]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_NOTIFIED]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_CONTESTED]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_WITHDRAWN]: tenant('DATA'),
  [AuditActionKey.LEASE_NOTICE_EFFECT_APPLIED]: tenant('DATA'),
  [AuditActionKey.LEGAL_CASE_OPENED]: tenant('DATA'),
  [AuditActionKey.LEGAL_CASE_PHASE_CHANGED]: tenant('DATA'),
  [AuditActionKey.LEGAL_CASE_CLOSED]: tenant('DATA'),
  [AuditActionKey.LEGAL_CASE_OWNER_CONSENT_RECORDED]: tenant('DATA'),
  [AuditActionKey.PAYMENT_PLAN_CREATED]: tenant('DATA'),
  [AuditActionKey.PAYMENT_PLAN_DEFAULTED]: tenant('DATA'),
  [AuditActionKey.PAYMENT_PLAN_COMPLETED]: tenant('DATA'),
  [AuditActionKey.LEGAL_PARTNER_CREATED]: tenant('DATA'),
  [AuditActionKey.LEGAL_PARTNER_UPDATED]: tenant('DATA'),
  [AuditActionKey.LEGAL_PARTNER_DEACTIVATED]: tenant('DATA'),

  // Prélèvement bancaire (spec 042, data-model §5) : visible de l'agence ; les transitions sont critiques.
  [AuditActionKey.DIRECT_DEBIT_CREDITOR_CREATED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_CREDITOR_UPDATED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_CREATED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_UPDATED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_ACTIVATED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_SUSPENDED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_REACTIVATED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_REVOKED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_SCAN_UPLOADED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_AUTHORIZATION_DOWNLOADED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_SIGNED_ELECTRONICALLY]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_CREATED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_REFRESHED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_LINE_CANCELED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_VALIDATED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_PRENOTIFIED]: tenant('BILLING'),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_EXPORTED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_SUBMITTED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_REMITTANCE_CANCELED]: tenant('BILLING', { critical: true }),

  [AuditActionKey.DIRECT_DEBIT_LINE_SETTLED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_LINE_REJECTED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_RETURN_IMPORTED]: tenant('BILLING', { critical: true }),
  [AuditActionKey.DIRECT_DEBIT_MANDATE_AUTO_SUSPENDED]: tenant('BILLING', { critical: true }),

  // Contrôle du stock de chantier (spec 040, B6-R1) : visibles de l'agence.
  [AuditActionKey.STOCK_RECEIPT_RECORDED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_ISSUE_RECORDED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_TRANSFER_RECORDED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_SUPPLIER_RETURN_RECORDED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_SCRAP_RECORDED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_COUNT_OPENED]: tenant('DATA'),
  [AuditActionKey.STOCK_COUNT_LINE_RECORDED]: tenant('DATA'),
  [AuditActionKey.STOCK_COUNT_LINE_REMOVED]: tenant('DATA'),
  [AuditActionKey.STOCK_COUNT_CLOSED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_COUNT_LINE_JUSTIFIED]: tenant('DATA'),
  [AuditActionKey.STOCK_COUNT_LINE_SET_ASIDE]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_COUNT_VALIDATED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_COUNT_SELF_VALIDATED]: tenant('SECURITY', { critical: true }),
  [AuditActionKey.STOCK_COUNT_CANCELLED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_BLIND_INSUFFICIENT_REFUSED]: tenant('DATA'),
  [AuditActionKey.STOCK_TAKER_CREATED]: tenant('DATA', { redact: ['phone'] }),
  [AuditActionKey.STOCK_TAKER_UPDATED]: tenant('DATA', { redact: ['phone'] }),
  [AuditActionKey.STOCK_ATTACHMENT_ADDED]: tenant('DATA'),
  [AuditActionKey.STOCK_ATTACHMENT_REMOVED]: tenant('DATA', { critical: true }),
  [AuditActionKey.STOCK_ALERT_ACKNOWLEDGED]: tenant('DATA'),
  [AuditActionKey.STOCK_CONTROLS_UPDATED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.STOCK_SITE_ENABLED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.STOCK_ITEM_CREATED]: tenant('ADMIN'),
  [AuditActionKey.STOCK_ITEM_UPDATED]: tenant('ADMIN'),
  [AuditActionKey.STOCK_LOCATION_CREATED]: tenant('ADMIN'),
  [AuditActionKey.STOCK_LOCATION_UPDATED]: tenant('ADMIN'),

  // Inventaire de chantier par WhatsApp (spec 041). Toutes masquent le numero.
  // Critiques : ecrites par recordAuditEvent DANS la transaction. Hors requete
  // (moteur, tache), l'acteur et l'agence sont passes explicitement.
  [AuditActionKey.STOCK_WHATSAPP_REGISTRATION_CREATED]: tenant('ADMIN', {
    critical: true,
    redact: STOCK_WHATSAPP_REDACT
  }),
  [AuditActionKey.STOCK_WHATSAPP_REGISTRATION_UPDATED]: tenant('ADMIN', { redact: STOCK_WHATSAPP_REDACT }),
  [AuditActionKey.STOCK_WHATSAPP_ACTIVATION_CODE_REGENERATED]: tenant('SECURITY', { redact: STOCK_WHATSAPP_REDACT }),
  [AuditActionKey.STOCK_WHATSAPP_REGISTRATION_ACTIVATED]: tenant('SECURITY', {
    critical: true,
    redact: STOCK_WHATSAPP_REDACT
  }),
  [AuditActionKey.STOCK_WHATSAPP_ACTIVATION_LOCKED]: tenant('SECURITY', { redact: STOCK_WHATSAPP_REDACT }),
  [AuditActionKey.STOCK_WHATSAPP_REGISTRATION_REVOKED]: tenant('SECURITY', {
    critical: true,
    redact: STOCK_WHATSAPP_REDACT
  }),
  [AuditActionKey.STOCK_WHATSAPP_COUNT_RECORDED]: tenant('DATA', { redact: STOCK_WHATSAPP_REDACT }),
  [AuditActionKey.STOCK_WHATSAPP_COUNT_CLOSED]: tenant('DATA', { critical: true, redact: STOCK_WHATSAPP_REDACT }),
  [AuditActionKey.STOCK_WHATSAPP_QUOTA_REACHED]: tenant('DATA', { redact: STOCK_WHATSAPP_REDACT }),
  [AuditActionKey.STOCK_WHATSAPP_PHOTO_REMOVED]: tenant('DATA', { critical: true, redact: STOCK_WHATSAPP_REDACT }),

  // Signature electronique (spec 044). Critiques : ecrites DANS la transaction metier.
  [AuditActionKey.SIGNATURE_REQUEST_SENT]: tenant('DATA', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_SIGNED]: tenant('DATA', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_DECLINED]: tenant('DATA', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_SEALED]: tenant('DATA', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_OTP_LOCKED]: tenant('SECURITY', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_CANCELED]: tenant('DATA', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_EXPIRED]: tenant('DATA', { redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_REMINDER_AUTO]: tenant('DATA', { redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_QUOTA_REFUSED]: tenant('BILLING', { redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_IN_PERSON_TOKEN_ISSUED]: tenant('SECURITY', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_CHAIN_BROKEN]: tenant('SECURITY', { critical: true, redact: SIGNATURE_REDACT }),
  [AuditActionKey.SIGNATURE_PROPERTY_STATUS_TO_REVIEW]: tenant('DATA', { critical: true, redact: SIGNATURE_REDACT }),

  // Divers
  [AuditActionKey.LOT_REGISTRY_RECONCILED]: internal('SYSTEM'),
  [AuditActionKey.PATRIMOINE_WORK_PROGRAM_COST_OVERRIDDEN]: tenant('DATA'),
  [AuditActionKey.SUBSCRIPTION_PROVISIONED]: tenant('BILLING'),
  [AuditActionKey.TENANT_PROVISIONED]: tenant('ADMIN'),

  // Audit de l'audit : consulter le journal est tracé, mais n'est pas montré à l'agence.
  [AuditActionKey.AUDIT_VIEWED]: internal('SECURITY'),
  // L'export sort des données en bloc : sa trace est écrite AVANT l'envoi du fichier.
  [AuditActionKey.AUDIT_EXPORTED]: internal('SECURITY', { critical: true }),

  // Maintenance du journal : événements de système, réservés à la plateforme.
  [AuditActionKey.AUDIT_SEALED]: internal('SYSTEM'),
  [AuditActionKey.AUDIT_PURGED]: internal('SYSTEM', { critical: true }),
  [AuditActionKey.AUDIT_INTEGRITY_FAILED]: internal('SECURITY', { critical: true }),

  // Accès. Un refus de droit d'un membre est montré à son agence ; la tentative
  // d'un étranger sur l'URL d'une agence reste réservée à la plateforme (elle
  // révélerait à l'agence l'identité de quelqu'un qui n'en fait pas partie).
  [AuditActionKey.ACCESS_DENIED]: tenant('SECURITY'),
  [AuditActionKey.TENANT_ACCESS_DENIED]: internal('SECURITY'),
  [AuditActionKey.DOCUMENT_DOWNLOADED]: tenant('EXPORT'),
  [AuditActionKey.DATA_EXPORTED]: tenant('EXPORT'),

  // Relance manuelle d'un envoi de notification en echec (admin d'agence ou plateforme).
  [AuditActionKey.NOTIFICATION_RESENT]: tenant('ADMIN'),

  // Formulaires parametrables
  [AuditActionKey.TENANT_FORM_FIELD_SETTINGS_UPDATED]: tenant('ADMIN', { critical: true }),
  [AuditActionKey.PLATFORM_FORM_FIELD_UNLOCK_CHANGED]: internal('ADMIN', { critical: true }),

  // Accès support (spec 050) : l'agence n'en voit jamais rien.
  [AuditActionKey.IMPERSONATION_STARTED]: internal('SECURITY', { critical: true }),
  [AuditActionKey.IMPERSONATION_ENDED]: internal('SECURITY'),
  [AuditActionKey.IMPERSONATION_DENIED]: internal('SECURITY'),
  [AuditActionKey.IMPERSONATION_REQUEST]: internal('SECURITY')
};

/** Entrée du catalogue pour une clé, ou `undefined` si la clé est libre (hors enum). */
export function getAuditCatalogEntry(actionKey: string): AuditCatalogEntry | undefined {
  return (AUDIT_CATALOG as Record<string, AuditCatalogEntry | undefined>)[actionKey];
}
