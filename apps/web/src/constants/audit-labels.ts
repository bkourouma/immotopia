import { t } from '../i18n/t';
import { localizedRecord } from '../i18n/localized';
/**
 * Libellés en français pour la page Audit (actions et types de ressources).
 */

/** Libellé français détaillé pour chaque clé d'action d'audit (description explicite de l'action) */
export const AUDIT_ACTION_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  // Tenant
  TENANT_CREATED: t("Création d'un nouveau tenant (agence ou opérateur) sur la plateforme"),
  TENANT_UPDATED: t('Modification des paramètres ou informations du tenant'),
  TENANT_SUSPENDED: t('Suspension du tenant (accès désactivé temporairement)'),
  TENANT_ACTIVATED: t('Réactivation du tenant (accès rétabli)'),

  // Modules
  MODULE_ENABLED: t("Activation d'un module fonctionnel pour le tenant"),
  MODULE_DISABLED: t("Désactivation d'un module fonctionnel pour le tenant"),

  // Utilisateurs / collaborateurs
  USER_INVITED: t("Envoi d'une invitation à un nouveau collaborateur par e-mail"),
  USER_CREATED: t("Création d'un compte collaborateur"),
  USER_UPDATED: t('Modification des informations ou rôles du collaborateur'),
  USER_DISABLED: t('Désactivation du compte collaborateur (accès révoqué)'),
  USER_ENABLED: t('Réactivation du compte collaborateur'),
  ROLE_ASSIGNED: t('Attribution de rôles et permissions à un collaborateur'),
  ROLE_REMOVED: t("Retrait de rôles ou permissions d'un collaborateur"),
  PASSWORD_RESET: t('Demande de réinitialisation du mot de passe du collaborateur'),
  SESSIONS_REVOKED: t('Révocation de toutes les sessions du collaborateur (déconnexion forcée)'),

  // Abonnements
  SUBSCRIPTION_CREATED: t("Création d'un abonnement pour le tenant"),
  SUBSCRIPTION_UPDATED: t("Modification du plan ou des options d'abonnement"),
  SUBSCRIPTION_CANCELED: t("Annulation de l'abonnement du tenant"),

  // Factures
  INVOICE_CREATED: t("Émission d'une nouvelle facture"),
  INVOICE_MARKED_PAID: t("Marquage d'une facture comme payée"),
  INVOICE_CANCELED: t("Annulation d'une facture"),

  // CRM – Contacts
  CRM_CONTACT_CREATED: t("Création d'un nouveau contact (prospect ou client) dans le CRM"),
  CRM_CONTACT_UPDATED: t('Modification des informations du contact'),
  CRM_CONTACT_CONVERTED: t('Conversion du contact (changement de statut ou rôle)'),
  CRM_CONTACT_ROLE_DELETED: t("Suppression d'un rôle associé au contact"),
  CRM_CONTACT_ROLES_UPDATED: t('Mise à jour des rôles du contact'),

  // CRM – Affaires
  CRM_DEAL_CREATED: t("Création d'une nouvelle affaire (vente, location, etc.)"),
  CRM_DEAL_UPDATED: t("Modification des informations de l'affaire"),
  CRM_DEAL_STAGE_CHANGED: t("Changement d'étape de l'affaire dans le pipeline"),

  // CRM – Activités
  CRM_ACTIVITY_CREATED: t("Création d'une activité (appel, tâche, note)"),
  CRM_FOLLOWUP_RESCHEDULED: t('Reprogrammation de la date de suivi prévue'),
  CRM_FOLLOWUP_MARKED_DONE: t('Marquage du suivi comme effectué'),

  // Biens immobiliers
  PROPERTY_CREATED: t("Création d'un nouveau bien immobilier dans le catalogue"),
  PROPERTY_UPDATED: t('Modification des informations du bien (titre, adresse, prix, etc.)'),
  PROPERTY_DELETED: t('Suppression ou archivage du bien du catalogue'),
  PROPERTY_PUBLISHED: t('Publication du bien (mise en ligne pour les visiteurs)'),
  PROPERTY_UNPUBLISHED: t('Dépublication du bien (retrait de la vitrine)'),
  PROPERTY_STATUS_CHANGED: t('Changement du statut du bien (disponible, réservé, loué, etc.)'),
  PROPERTY_MEDIA_UPLOADED: t("Ajout d'une photo ou vidéo au bien"),
  PROPERTY_DOCUMENT_UPLOADED: t("Ajout d'un document au bien (titre de propriété, mandat, etc.)"),
  PROPERTY_MANDATE_CREATED: t("Création d'un mandat pour le bien"),
  PROPERTY_MANDATE_REVOKED: t('Révocation du mandat du bien'),
  PROPERTY_VISIT_SCHEDULED: t("Planification d'une visite pour le bien"),

  // Location – Baux
  RENTAL_LEASE_CREATED: t("Création d'un nouveau bail de location"),
  RENTAL_LEASE_UPDATED: t('Modification des termes ou informations du bail'),
  RENTAL_LEASE_STATUS_UPDATED: t('Changement du statut du bail'),
  RENTAL_LEASE_CO_RENTER_ADDED: t("Ajout d'un colocataire au bail"),
  RENTAL_LEASE_CO_RENTER_REMOVED: t("Retrait d'un colocataire du bail"),
  RENTAL_LEASE_DELETED: t('Suppression du bail'),

  // Location – Dépôts de garantie
  RENTAL_DEPOSIT_CREATED: t("Enregistrement d'un dépôt de garantie pour le bail"),
  RENTAL_DEPOSIT_MOVEMENT_CREATED: t("Enregistrement d'un mouvement sur le dépôt (entrée, sortie, etc.)"),
  RENTAL_DEPOSIT_MOVEMENT_DELETED: t("Annulation d'un mouvement du dépôt (paiement annulé)"),

  // Location – Pénalités
  RENTAL_PENALTY_CALCULATED: t("Calcul automatique d'une pénalité de retard"),
  RENTAL_PENALTY_UPDATED: t('Modification du montant ou de la justification de la pénalité'),
  RENTAL_PENALTY_DELETED: t("Suppression d'une pénalité"),
  RENTAL_PENALTY_JUSTIFICATION_UPLOADED: t("Ajout d'un justificatif pour la pénalité"),

  // Location – Documents
  RENTAL_DOCUMENT_GENERATED: t("Génération d'un document (quittance, avenant, etc.)"),
  RENTAL_DOCUMENT_STATUS_UPDATED: t('Changement du statut du document location'),

  // Maintenance
  MAINTENANCE_TICKET_CREATED: t("Création d'un ticket de demande de maintenance"),
  MAINTENANCE_VENDOR_CREATED: t("Ajout d'un prestataire de maintenance"),
  MAINTENANCE_VENDOR_UPDATED: t('Modification des informations du prestataire'),
  MAINTENANCE_VENDOR_DEACTIVATED: t('Désactivation du prestataire'),
  MAINTENANCE_VENDOR_DELETED: t('Suppression du prestataire'),

  // Modèles de documents
  DOCUMENT_TEMPLATE_UPLOADED: t("Téléversement d'un nouveau modèle de document"),
  DOCUMENT_TEMPLATE_ACTIVATED: t('Activation du modèle de document'),
  DOCUMENT_TEMPLATE_DEACTIVATED: t('Désactivation du modèle de document'),
  DOCUMENT_TEMPLATE_SET_DEFAULT: t('Définition du modèle comme modèle par défaut'),
  DOCUMENT_TEMPLATE_DELETED: t('Suppression du modèle de document'),

  // Génération de documents
  DOCUMENT_GENERATED: t("Génération d'un document à partir d'un modèle"),
  DOCUMENT_REGENERATED: t('Régénération du document avec les données à jour'),
  // Authentification
  AUTH_LOGIN_SUCCEEDED: t('Connexion réussie'),
  AUTH_LOGIN_FAILED: t('Tentative de connexion échouée'),
  AUTH_LOGOUT: t('Déconnexion'),
  AUTH_GOOGLE_LOGIN: t('Connexion avec un compte Google'),
  AUTH_TOKEN_REFRESHED: t('Renouvellement de la session de connexion'),
  AUTH_TOKEN_REUSE_DETECTED: t("Réutilisation suspecte d'une session détectée (sessions révoquées par précaution)"),
  AUTH_PASSWORD_RESET_REQUESTED: t('Demande de réinitialisation du mot de passe'),
  AUTH_PASSWORD_RESET_COMPLETED: t('Mot de passe réinitialisé'),
  AUTH_EMAIL_VERIFIED: t('Adresse e-mail vérifiée'),

  // Accès support du super-administrateur au compte d'un client (lecture seule)
  IMPERSONATION_STARTED: t("Ouverture d'un accès support en lecture seule au compte d'un utilisateur"),
  IMPERSONATION_ENDED: t("Fermeture d'un accès support"),
  IMPERSONATION_DENIED: t("Refus d'ouverture d'un accès support"),
  IMPERSONATION_REQUEST: t('Requête faite pendant un accès support'),

  // Tenant – provisionnement et export des données
  TENANT_PROVISIONED: t("Mise en place complète d'une nouvelle agence (compte, modules, abonnement)"),
  TENANT_DATA_EXPORT_REQUESTED: t("Demande d'export des données de l'agence"),
  TENANT_DATA_EXPORT_DOWNLOADED: t("Téléchargement d'un export des données de l'agence"),
  TENANT_DATA_EXPORT_DELETED: t("Suppression d'un export des données de l'agence"),

  // Profils d'utilisateurs personnalisés de l'agence
  TENANT_ROLE_CREATED: t("Création d'un profil d'utilisateurs personnalisé de l'agence"),
  TENANT_ROLE_UPDATED: t("Modification d'un profil d'utilisateurs personnalisé de l'agence"),
  TENANT_ROLE_DELETED: t("Suppression d'un profil d'utilisateurs personnalisé de l'agence"),

  // Abonnements – détail
  SUBSCRIPTION_ITEM_ADDED: t("Ajout d'un pack ou d'une extension à l'abonnement"),
  SUBSCRIPTION_ITEM_REMOVED: t("Retrait d'un pack ou d'une extension de l'abonnement"),
  SUBSCRIPTION_ITEM_UPDATED: t("Modification d'un pack ou d'une extension de l'abonnement"),
  SUBSCRIPTION_PACK_CHANGED: t("Changement de pack d'abonnement"),
  SUBSCRIPTION_PROVISIONED: t("Mise en place de l'abonnement de l'agence"),
  SUBSCRIPTION_MANUAL_READ_ONLY_SET: t("Passage manuel de l'agence en lecture seule"),
  SUBSCRIPTION_MANUAL_READ_ONLY_CLEARED: t("Levée de la lecture seule manuelle de l'agence"),
  SUBSCRIPTION_EXTENSION_REQUESTED: t("Demande d'extension de l'abonnement"),
  SUBSCRIPTION_EXTENSION_REQUEST_HANDLED: t("Traitement d'une demande d'extension de l'abonnement"),

  // Facturation de la plateforme
  PLATFORM_PAYMENT_STARTED: t("Démarrage d'un paiement de facture d'abonnement"),
  INVOICE_ISSUED: t("Émission d'une facture d'abonnement"),
  INVOICE_CREDIT_NOTE_ISSUED: t("Émission d'un avoir sur une facture"),

  // Documents – signatures
  DOCUMENT_SIGNATURE_UPLOADED: t("Ajout d'une signature pour les documents"),
  DOCUMENT_SIGNATURE_REMOVED: t("Retrait d'une signature des documents"),

  // Location – cycle de vie du bail
  RENTAL_LEASE_RENT_REVISED: t('Révision du loyer du bail'),
  RENTAL_LEASE_RENEWED: t('Renouvellement du bail'),
  RENTAL_LEASE_AMENDED: t('Avenant au bail'),
  RENTAL_LEASE_TERMINATED: t('Résiliation du bail'),
  // Fin de bail (spec 053) : sortie, congé, contentieux, échéancier amiable, intervenants juridiques
  LEASE_EXIT_OPENED: t("Ouverture d'une sortie de bail (fin de bail)"),
  LEASE_EXIT_UPDATED: t('Modification de la sortie de bail'),
  LEASE_EXIT_STEP_UPDATED: t("Mise à jour d'une étape de la sortie de bail"),
  LEASE_EXIT_KEYS_HANDOVER: t('Remise des clés enregistrée lors de la sortie de bail'),
  LEASE_EXIT_FINAL_STATEMENT_LOCKED: t('Décompte de sortie verrouillé'),
  LEASE_EXIT_DEPOSIT_REFUND: t('Restitution du dépôt de garantie à la sortie de bail'),
  LEASE_EXIT_COMPLETED: t('Clôture de la sortie de bail'),
  LEASE_EXIT_CANCELED: t('Annulation de la sortie de bail'),
  LEASE_OCCUPANCY_INDEMNITY_ENABLED: t("Activation de l'indemnité d'occupation"),
  LEASE_OCCUPANCY_INDEMNITY_STOPPED: t("Arrêt de l'indemnité d'occupation"),
  LEASE_OCCUPANCY_INDEMNITY_REACTIVATED: t("Reprise de l'indemnité d'occupation"),
  RENTAL_LEASE_ENDING_TERMS_UPDATED: t('Modification des conditions de fin de bail'),
  RENTAL_LEASE_ENDING_SETTINGS_UPDATED: t('Modification des réglages de fin de bail'),
  RENTAL_LEASE_CLOSED: t('Clôture du bail'),
  RENTAL_LEASE_REOPENED: t('Réouverture du bail'),
  RENTAL_LEASE_ARCHIVED: t('Archivage du bail'),
  RENTAL_LEASE_UNARCHIVED: t('Désarchivage du bail'),
  RENTAL_LEASE_DOSSIER_EXPORTED: t('Export du dossier du bail'),
  LEASE_NOTICE_SUBMITTED: t('Préavis déposé par le locataire au portail'),
  OWNER_INSTRUCTION_GIVEN: t('Instruction du propriétaire au portail'),
  LEASE_NOTICE_CREATED: t("Création d'un congé"),
  LEASE_NOTICE_UPDATED: t("Modification d'un congé"),
  LEASE_NOTICE_NOTIFIED: t("Notification d'un congé au locataire"),
  LEASE_NOTICE_CONTESTED: t("Contestation d'un congé"),
  LEASE_NOTICE_WITHDRAWN: t("Retrait d'un congé"),
  LEASE_NOTICE_EFFECT_APPLIED: t("Application du congé à sa date d'effet"),
  LEGAL_CASE_OPENED: t('Dossier de contentieux ouvert'),
  LEGAL_CASE_PHASE_CHANGED: t('Changement de phase du dossier de contentieux'),
  LEGAL_CASE_CLOSED: t('Clôture du dossier de contentieux'),
  LEGAL_CASE_OWNER_CONSENT_RECORDED: t('Accord du propriétaire enregistré pour le contentieux'),
  PAYMENT_PLAN_CREATED: t("Création d'un échéancier amiable"),
  PAYMENT_PLAN_DEFAULTED: t('Échéancier amiable en défaut de paiement'),
  PAYMENT_PLAN_COMPLETED: t('Échéancier amiable soldé'),
  LEGAL_PARTNER_CREATED: t("Ajout d'un intervenant de contentieux"),
  LEGAL_PARTNER_UPDATED: t("Modification d'un intervenant de contentieux"),
  LEGAL_PARTNER_DEACTIVATED: t("Désactivation d'un intervenant de contentieux"),
  RENTAL_INSTALLMENT_MARKED_OVERDUE: t("Marquage d'une échéance de loyer comme en retard"),
  RENTAL_RECEIVING_NUMBER_CREATED: t("Ajout d'un numéro de réception des loyers (mobile money)"),
  RENTAL_RECEIVING_NUMBER_UPDATED: t("Modification d'un numéro de réception des loyers"),
  RENTAL_RECEIVING_NUMBER_DEACTIVATED: t("Désactivation d'un numéro de réception des loyers"),
  RENTAL_DECLARED_PAYMENT_SETTINGS_UPDATED: t('Modification des réglages du paiement de loyer déclaré'),
  RENTAL_PAYMENT_DECLARATION_CREATED_FOR_THIRD_PARTY: t(
    "Déclaration d'un paiement de loyer saisie pour le compte d'un locataire"
  ),
  RENTAL_PAYMENT_DECLARATION_APPROVED_WITH_CORRECTION: t(
    "Validation d'un paiement de loyer déclaré avec correction du montant"
  ),
  RENTAL_PAYMENT_DECLARATION_REJECTED: t("Rejet d'un paiement de loyer déclaré"),
  RENTAL_PAYMENT_DECLARATION_CANCELED: t("Annulation d'un paiement de loyer déclaré"),
  RENTAL_PAYMENT_DECLARATION_PROOF_VIEWED: t("Consultation de la capture d'un paiement de loyer déclaré"),
  RENTAL_ONLINE_PAYMENT_REVIEW: t('Paiement de loyer en ligne mis en vérification'),
  RENTAL_ONLINE_PAYMENT_RESOLVED: t('Paiement de loyer en ligne résolu après vérification'),
  RENTAL_COLLECTION_PAYOUT_RECORDED: t("Enregistrement d'un reversement des loyers encaissés en ligne"),
  RENTAL_PAYMENT_REMINDER_SENT: t("Envoi d'un rappel de paiement de loyer au locataire"),

  // Patrimoine
  PATRIMOINE_WORK_PROGRAM_COST_OVERRIDDEN: t("Modification manuelle du coût d'un programme de travaux"),

  // Syndic
  SYNDIC_COOWNER_PORTAL_INVITED: t("Invitation d'un copropriétaire à son espace en ligne"),
  SYNDIC_COOWNER_PORTAL_REVOKED: t("Retrait de l'accès d'un copropriétaire à son espace en ligne"),
  SYNDIC_CHARGE_RECEIPT_EMAIL_RESENT: t("Nouvel envoi par e-mail d'une quittance de charges"),
  SYNDICATE_FUND_CREATED: t("Création d'un fonds de la copropriété"),
  SYNDICATE_FUND_RENAMED: t("Renommage d'un fonds de la copropriété"),
  SYNDICATE_FUND_BALANCE_ADJUSTED: t("Ajustement du solde d'un fonds de la copropriété"),
  SYNDICATE_FUND_ASSIGNMENT_CHANGED: t("Changement d'affectation d'un fonds de la copropriété"),
  SYNDIC_PROVIDER_INVOICE_FILE_ATTACHED: t("Ajout du fichier d'une facture de prestataire"),
  SYNDIC_PROVIDER_INVOICE_FILE_REPLACED: t("Remplacement du fichier d'une facture de prestataire"),
  SYNDIC_PROVIDER_INVOICE_FILE_REMOVED: t("Retrait du fichier d'une facture de prestataire"),

  // Prélèvement bancaire (spec 042, lot P1)
  DIRECT_DEBIT_CREDITOR_CREATED: t("Création d'un créancier de prélèvement bancaire"),
  DIRECT_DEBIT_CREDITOR_UPDATED: t("Modification d'un créancier de prélèvement bancaire"),
  DIRECT_DEBIT_MANDATE_CREATED: t("Création d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_UPDATED: t("Modification d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_ACTIVATED: t("Activation d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_SUSPENDED: t("Suspension d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_REACTIVATED: t("Réactivation d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_REVOKED: t("Révocation d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_SCAN_UPLOADED: t("Dépôt du scan signé d'un mandat de prélèvement"),
  DIRECT_DEBIT_MANDATE_AUTHORIZATION_DOWNLOADED: t("Téléchargement de l'autorisation de prélèvement"),
  DIRECT_DEBIT_MANDATE_SIGNED_ELECTRONICALLY: t("Signature électronique d'une autorisation de prélèvement"),
  // Remises (lot P2)
  DIRECT_DEBIT_REMITTANCE_CREATED: t("Préparation d'une remise de prélèvement"),
  DIRECT_DEBIT_REMITTANCE_REFRESHED: t("Actualisation d'une remise de prélèvement"),
  DIRECT_DEBIT_REMITTANCE_LINE_CANCELED: t("Retrait d'une ligne d'une remise de prélèvement"),
  DIRECT_DEBIT_REMITTANCE_VALIDATED: t("Validation d'une remise de prélèvement"),
  DIRECT_DEBIT_REMITTANCE_PRENOTIFIED: t('Envoi des prénotifications de prélèvement'),
  DIRECT_DEBIT_REMITTANCE_EXPORTED: t('Production du fichier de remise de prélèvement'),
  DIRECT_DEBIT_REMITTANCE_SUBMITTED: t('Remise de prélèvement déposée à la banque'),
  DIRECT_DEBIT_REMITTANCE_CANCELED: t("Annulation d'une remise de prélèvement"),
  DIRECT_DEBIT_LINE_SETTLED: t("Règlement constaté d'un prélèvement"),
  DIRECT_DEBIT_LINE_REJECTED: t("Rejet constaté d'un prélèvement"),
  DIRECT_DEBIT_RETURN_IMPORTED: t("Import d'un retour de la banque"),
  DIRECT_DEBIT_MANDATE_AUTO_SUSPENDED: t("Suspension automatique d'un mandat de prélèvement"),

  // Stock de chantier (lot 040, spec B6-R1, ecrans §10.6)
  STOCK_RECEIPT_RECORDED: t("Enregistrement d'une réception de stock (bon de réception)"),
  STOCK_ISSUE_RECORDED: t("Enregistrement d'une sortie de stock (bon de sortie)"),
  STOCK_TRANSFER_RECORDED: t("Enregistrement d'un transfert de stock entre deux lieux"),
  STOCK_SUPPLIER_RETURN_RECORDED: t("Enregistrement d'un retour de marchandise au fournisseur"),
  STOCK_SCRAP_RECORDED: t("Enregistrement d'un rebut de stock"),
  STOCK_COUNT_OPENED: t("Ouverture d'un inventaire"),
  STOCK_COUNT_LINE_RECORDED: t("Saisie ou correction d'une ligne d'inventaire"),
  STOCK_COUNT_LINE_REMOVED: t("Retrait d'une ligne d'inventaire"),
  STOCK_COUNT_CLOSED: t("Clôture du comptage d'un inventaire"),
  STOCK_COUNT_LINE_JUSTIFIED: t("Justification de l'écart d'une ligne d'inventaire"),
  STOCK_COUNT_LINE_SET_ASIDE: t("Mise à l'écart d'une ligne d'inventaire"),
  STOCK_COUNT_VALIDATED: t("Validation d'un inventaire"),
  STOCK_COUNT_SELF_VALIDATED: t("Validation d'un inventaire par une personne qui l'a aussi compté"),
  STOCK_COUNT_CANCELLED: t("Abandon d'un inventaire"),
  STOCK_BLIND_INSUFFICIENT_REFUSED: t('Sortie ou transfert refusé faute de stock sur un lieu en cours de comptage'),
  STOCK_TAKER_CREATED: t("Ajout d'un preneur au carnet"),
  STOCK_TAKER_UPDATED: t("Correction d'un preneur du carnet"),
  STOCK_ATTACHMENT_ADDED: t("Ajout d'une pièce jointe au stock (photo ou document)"),
  STOCK_ATTACHMENT_REMOVED: t("Retrait d'une pièce jointe du stock (fichier effacé, empreinte conservée)"),
  STOCK_ALERT_ACKNOWLEDGED: t("Traitement d'une alerte de stock"),
  STOCK_CONTROLS_UPDATED: t('Modification des réglages de contrôle du stock'),
  STOCK_SITE_ENABLED: t("Mise en service du stock d'un chantier"),
  STOCK_ITEM_CREATED: t("Création d'un article de stock"),
  STOCK_ITEM_UPDATED: t("Modification d'un article de stock"),
  STOCK_LOCATION_CREATED: t("Création d'un lieu de stockage"),
  STOCK_LOCATION_UPDATED: t("Modification d'un lieu de stockage"),
  // Stock — inventaire de chantier par WhatsApp (lot 041)
  STOCK_WHATSAPP_REGISTRATION_CREATED: t("Inscription d'un chef de chantier à l'inventaire par WhatsApp"),
  STOCK_WHATSAPP_REGISTRATION_UPDATED: t("Modification des chantiers d'un chef de chantier inscrit"),
  STOCK_WHATSAPP_ACTIVATION_CODE_REGENERATED: t("Nouveau code d'activation pour un chef de chantier"),
  STOCK_WHATSAPP_REGISTRATION_ACTIVATED: t('Activation par WhatsApp du numéro d’un chef de chantier'),
  STOCK_WHATSAPP_ACTIVATION_LOCKED: t("Code d'activation bloqué après trop d'essais"),
  STOCK_WHATSAPP_REGISTRATION_REVOKED: t("Révocation de l'accès WhatsApp d'un chef de chantier"),
  STOCK_WHATSAPP_COUNT_RECORDED: t('Comptage du stock enregistré par photo WhatsApp'),
  STOCK_WHATSAPP_COUNT_CLOSED: t('Inventaire de chantier clos par WhatsApp'),
  STOCK_WHATSAPP_QUOTA_REACHED: t('Quota mensuel de photos analysées atteint'),
  STOCK_WHATSAPP_PHOTO_REMOVED: t("Retrait de la photo d'un comptage par WhatsApp"),

  // Assistant IA
  AI_CHAT_TURN: t("Échange avec l'assistant IA"),
  AI_TOOL_CALLED: t("Outil utilisé par l'assistant IA"),
  AI_TOOL_DENIED: t("Outil refusé à l'assistant IA (droits insuffisants)"),
  AI_PROPOSAL_ISSUED: t("Proposition d'action émise par l'assistant IA"),
  AI_PROPOSAL_REDEEMED: t("Proposition de l'assistant IA acceptée"),
  AI_PROPOSAL_REJECTED: t("Proposition de l'assistant IA refusée"),
  AI_ACTION_EXECUTED: t("Action de l'assistant IA exécutée"),
  AI_ACTION_REJECTED: t("Action de l'assistant IA rejetée"),

  // Comptes de réception (spec 048, lot Q)
  RECEIVING_ACCOUNT_CREATED: t("Ajout d'un compte de réception (QR ou alias de paiement)"),
  RECEIVING_ACCOUNT_UPDATED: t("Modification d'un compte de réception (QR ou alias de paiement)"),
  RECEIVING_ACCOUNT_DELETED: t("Suppression d'un compte de réception (QR ou alias de paiement)"),

  // Journal d'audit
  AUDIT_VIEWED: t("Consultation du journal d'audit"),
  AUDIT_EXPORTED: t("Export du journal d'audit"),
  AUDIT_SEALED: t('Scellement quotidien du journal'),
  AUDIT_PURGED: t('Purge de rétention du journal'),
  AUDIT_INTEGRITY_FAILED: t('Intégrité du journal compromise'),

  // Accès (posés à partir de la réponse du serveur)
  ACCESS_DENIED: t('Accès refusé : droit manquant pour cette action'),
  TENANT_ACCESS_DENIED: t("Tentative d'accès à une agence dont l'utilisateur n'est pas membre"),
  DOCUMENT_DOWNLOADED: t("Téléchargement ou ouverture d'un document"),
  DATA_EXPORTED: t('Export de données (tableur ou archive)')
}));

/** Libellé français pour chaque type d'entité (ressource) */
export const AUDIT_ENTITY_TYPE_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  PROPERTY: t('Bien immobilier'),
  PROPERTY_MEDIA: t('Média (bien)'),
  PROPERTY_DOCUMENT: t('Document (bien)'),
  PROPERTY_MANDATE: 'Mandat',
  PROPERTY_VISIT: 'Visite',
  CONTACT: 'Contact',
  DEAL: 'Affaire',
  ACTIVITY: t('Activité'),
  RECEIVING_ACCOUNT: t('Compte de réception'),
  TENANT: 'Tenant',
  Tenant: 'Tenant',
  USER: 'Utilisateur',
  User: 'Utilisateur',
  SUBSCRIPTION: 'Abonnement',
  Subscription: 'Abonnement',
  INVOICE: 'Facture',
  Invoice: 'Facture',
  LEASE: 'Bail',
  RENTAL_LEASE: 'Bail',
  RENTAL_SECURITY_DEPOSIT: t('Dépôt de garantie'),
  RENTAL_DEPOSIT_MOVEMENT: t('Mouvement de dépôt'),
  RENTAL_PENALTY: t('Pénalité'),
  RENTAL_DOCUMENT: t('Document location'),
  // Fin de bail (spec 053)
  LEASE_EXIT: t('Sortie de bail'),
  LEASE_NOTICE: t('Congé'),
  LEGAL_CASE: t('Dossier de contentieux'),
  RENTAL_PAYMENT_PLAN: t('Échéancier amiable'),
  LEGAL_PARTNER: t('Intervenant de contentieux'),
  RENTAL_LEASE_ENDING_TERMS_BULK: t('Conditions de fin de bail (lot)'),
  RENTAL_LEASE_ENDING_SETTINGS: t('Réglages de fin de bail'),
  MAINTENANCE_TICKET: t('Ticket de maintenance'),
  MaintenanceTicket: t('Ticket de maintenance'),
  MAINTENANCE_VENDOR: 'Prestataire',
  MaintenanceVendor: 'Prestataire',
  VENDOR: 'Prestataire',
  DOCUMENT_TEMPLATE: t('Modèle de document'),
  TenantModule: t('Module tenant'),
  Membership: t('Adhésion'),
  Invitation: 'Invitation',
  UserRole: t('Rôle utilisateur'),
  File: t('Fichier'),
  Route: t("Fonction de l'application"),
  SubscriptionItem: t("Élément d'abonnement"),
  SubscriptionExtensionRequest: t("Demande d'extension"),
  RENTAL_INSTALLMENT: t('Échéance de loyer'),
  SYNDICATE_FUND: t('Fonds de copropriété'),
  SYNDIC_PROVIDER_INVOICE: t('Facture de prestataire'),
  SYNDIC_CHARGE_RECEIPT: t('Quittance de charges'),
  WorkProgram: t('Programme de travaux'),
  AI_PROPOSAL: t("Proposition de l'assistant IA"),
  AI_TOOL: t("Outil de l'assistant IA"),
  AI_CONVERSATION: t("Conversation avec l'assistant IA"),
  // Stock de chantier (lot 040, ecrans §10.6)
  StockSlip: t('Bon de stock'),
  StockCount: t('Inventaire'),
  StockMovement: t('Mouvement de stock'),
  StockTaker: t('Preneur'),
  StockAttachment: t('Pièce jointe de stock'),
  StockAlert: t('Alerte de stock'),
  StockSettings: t('Réglages du stock'),
  StockItem: t('Article de stock'),
  StockLocation: t('Lieu de stockage'),
  ConstructionSite: t('Chantier'),
  // Lot 041
  StockWhatsappRegistration: t('Inscription WhatsApp d’un chef de chantier'),
  StockFieldCapture: t('Comptage par photo WhatsApp'),
  StockWhatsappUsage: t('Quota de photos du mois')
}));

/** Libellé français de chaque catégorie du journal d'audit. */
export const AUDIT_CATEGORY_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  AUTH: t('Authentification'),
  DATA: t('Données'),
  ADMIN: t('Administration'),
  SECURITY: t('Sécurité'),
  BILLING: t('Facturation'),
  EXPORT: t('Export'),
  AI: t('Assistant IA'),
  SYSTEM: t('Système')
}));

/** Libellé français du résultat d'une action auditée. */
export const AUDIT_OUTCOME_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  SUCCESS: t('Réussie'),
  FAILURE: t('Échouée'),
  DENIED: t('Refusée')
}));

/** Libellé français du type d'acteur d'une ligne du journal. */
export const AUDIT_ACTOR_TYPE_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  USER: t('Utilisateur'),
  SUPER_ADMIN: t('Support ImmoTopia'),
  PORTAL: t('Portail'),
  SYSTEM: t('Système'),
  AI: t('Assistant IA')
}));

/** Libellé français de la visibilité d'une ligne (qui peut la lire). */
export const AUDIT_VISIBILITY_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  TENANT: t("Visible de l'agence"),
  PLATFORM_ONLY: t('Réservée à la plateforme')
}));

export function getAuditActionLabelFr(actionKey: string): string {
  return AUDIT_ACTION_LABELS_FR[actionKey] ?? actionKey;
}

export function getAuditEntityTypeLabelFr(entityType: string): string {
  return AUDIT_ENTITY_TYPE_LABELS_FR[entityType] ?? entityType;
}

export function getAuditCategoryLabelFr(category: string): string {
  return AUDIT_CATEGORY_LABELS_FR[category] ?? category;
}

export function getAuditActorTypeLabelFr(actorType: string): string {
  return AUDIT_ACTOR_TYPE_LABELS_FR[actorType] ?? actorType;
}

export function getAuditVisibilityLabelFr(visibility: string): string {
  return AUDIT_VISIBILITY_LABELS_FR[visibility] ?? visibility;
}

export function getAuditOutcomeLabelFr(outcome: string): string {
  return AUDIT_OUTCOME_LABELS_FR[outcome] ?? outcome;
}

/**
 * Construit un libellé lisible pour la colonne Ressource à partir du type, de l'id et des détails (payload).
 * Affiche une référence ou un nom quand le payload le contient, sinon un identifiant court.
 */
export function getAuditResourceDisplayLabel(
  resourceType: string,
  resourceId: string | undefined,
  details: Record<string, any> | undefined
): { label: string; tooltip?: string } {
  const typeLabel = getAuditEntityTypeLabelFr(resourceType);
  const d = details || {};

  if (resourceType === 'PROPERTY' || resourceType === 'Property') {
    const ref = d.internalReference || d.reference;
    const title = d.title;
    if (ref) return { label: t('{{typeLabel}} – Réf. {{ref}}', { typeLabel: typeLabel, ref: ref }) };
    if (title) return { label: `${typeLabel} – ${title}` };
  }

  if (resourceType === 'RENTAL_LEASE') {
    const num = d.leaseNumber;
    if (num) return { label: t('{{typeLabel}} – n° {{num}}', { typeLabel: typeLabel, num: num }) };
  }

  if (resourceType === 'MaintenanceVendor' || resourceType === 'MAINTENANCE_VENDOR') {
    const name = d.name || d.vendorName;
    if (name) return { label: `${typeLabel} – ${name}` };
  }

  if (resourceType === 'Invoice') {
    const num = d.invoiceNumber;
    if (num) return { label: t('{{typeLabel}} – n° {{num}}', { typeLabel: typeLabel, num: num }) };
  }

  if (resourceType === 'CONTACT' || resourceType === 'Contact') {
    const full = [d.firstName, d.lastName].filter(Boolean).join(' ') || d.email;
    if (full) return { label: `${typeLabel} – ${full}` };
  }

  if (resourceType === 'DOCUMENT_TEMPLATE') {
    const name = d.name;
    if (name) return { label: `${typeLabel} – ${name}` };
  }

  if (resourceType === 'RENTAL_DOCUMENT') {
    const num = d.documentNumber;
    if (num) return { label: t('{{typeLabel}} – n° {{num}}', { typeLabel: typeLabel, num: num }) };
  }

  if (resourceType === 'Subscription') {
    const plan = d.planKey;
    if (plan) return { label: `${typeLabel} – ${plan}` };
  }

  if (resourceType === 'Invitation') {
    const email = d.email;
    if (email) return { label: `${typeLabel} – ${email}` };
  }

  // Profil d'utilisateurs : l'audit enregistre son nom sous `roleName` (tenant-role-service).
  // Le nom seul suffit : l'action de la ligne dit déjà qu'il s'agit d'un profil.
  if (resourceType === 'Role') {
    const name = typeof d.roleName === 'string' ? d.roleName.trim() : '';
    if (name)
      return {
        label: name,
        tooltip: resourceId ? t('Identifiant technique : {{resourceId}}', { resourceId: resourceId }) : undefined
      };
  }

  if (resourceType === 'Tenant') {
    const name = d.name;
    if (name) return { label: `${typeLabel} – ${name}` };
  }

  const shortId = resourceId ? resourceId.slice(0, 8) : '';
  return {
    label: shortId ? `${typeLabel} (${shortId}…)` : typeLabel,
    tooltip: resourceId ? t('Identifiant technique : {{resourceId}}', { resourceId: resourceId }) : undefined
  };
}
