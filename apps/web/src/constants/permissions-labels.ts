import { t } from '../i18n/t';
import { localizedRecord } from '../i18n/localized';
/**
 * Libellés et descriptions en français des permissions et rôles RBAC.
 * Utilisé sur la page Admin > Rôles et permissions pour clarifier les fonctionnalités.
 */

export interface PermissionLabelFr {
  label: string;
  description: string;
}

/** Libellé court + description en français par clé de permission */
export const PERMISSION_LABELS_FR: Record<string, PermissionLabelFr> = localizedRecord(() => ({
  // --- Plateforme (administration centrale) ---
  PLATFORM_TENANTS_VIEW: {
    label: t('Voir les tenants'),
    description: t('Consulter la liste de toutes les agences / opérateurs de la plateforme.')
  },
  PLATFORM_TENANTS_CREATE: {
    label: t('Créer des tenants'),
    description: t('Créer de nouveaux tenants (nouvelles agences ou opérateurs).')
  },
  PLATFORM_TENANTS_EDIT: {
    label: t('Modifier les tenants'),
    description: t('Modifier les informations et paramètres des tenants existants.')
  },
  PLATFORM_MODULES_VIEW: {
    label: t('Voir les modules'),
    description: t('Consulter les modules activés par tenant (Agence, Syndic, Promoteur, etc.).')
  },
  PLATFORM_MODULES_EDIT: {
    label: t('Modifier les modules'),
    description: t('Activer ou désactiver les modules pour chaque tenant.')
  },
  PLATFORM_SUBSCRIPTIONS_VIEW: {
    label: t('Voir les abonnements'),
    description: t('Consulter les abonnements et plans des tenants.')
  },
  PLATFORM_SUBSCRIPTIONS_EDIT: {
    label: t('Modifier les abonnements'),
    description: t('Gérer les abonnements (plan, cycle, statut) des tenants.')
  },
  PLATFORM_INVOICES_VIEW: {
    label: t('Voir les factures'),
    description: t('Consulter les factures des tenants.')
  },
  PLATFORM_INVOICES_CREATE: {
    label: t('Créer des factures'),
    description: t('Créer de nouvelles factures pour les tenants.')
  },
  PLATFORM_INVOICES_EDIT: {
    label: t('Modifier les factures'),
    description: t('Modifier les factures et les marquer comme payées ou annulées.')
  },
  PLATFORM_AUDIT_VIEW: {
    label: t("Voir le journal d'audit de la plateforme"),
    description: t('Consulter toutes les actions de toutes les agences et de la plateforme.')
  },
  PLATFORM_AUDIT_EXPORT: {
    label: t("Exporter le journal d'audit"),
    description: t("Exporter le journal d'audit de la plateforme en CSV.")
  },

  // --- Paramètres du tenant ---
  TENANT_SETTINGS_VIEW: {
    label: t('Voir les paramètres du tenant'),
    description: t("Consulter les paramètres de l'agence / opérateur (nom, contact, etc.).")
  },
  TENANT_SETTINGS_EDIT: {
    label: t('Modifier les paramètres du tenant'),
    description: t("Modifier les paramètres de l'agence / opérateur.")
  },
  TENANT_AUDIT_VIEW: {
    label: t("Voir le journal d'activité"),
    description: t("Consulter le journal d'activité de l'agence (qui a fait quoi, quand).")
  },

  TENANT_NOTIFICATIONS_ADMIN: {
    label: t('Voir le journal des notifications'),
    description: t("Consulter le journal des notifications de l'agence et renvoyer les envois en échec.")
  },

  TENANT_ROLES_MANAGE: {
    label: t("Gérer les profils d'utilisateurs"),
    description: t(
      "Créer, modifier et supprimer les profils d'utilisateurs de l'agence, et les attribuer à ses collaborateurs."
    )
  },

  // --- Utilisateurs / collaborateurs ---
  USERS_VIEW: {
    label: t('Voir les collaborateurs'),
    description: t('Consulter la liste des collaborateurs du tenant.')
  },
  USERS_CREATE: {
    label: t('Créer des collaborateurs'),
    description: t('Inviter ou créer de nouveaux collaborateurs.')
  },
  USERS_EDIT: {
    label: t('Modifier les collaborateurs'),
    description: t('Modifier les rôles et informations des collaborateurs.')
  },
  USERS_DISABLE: {
    label: t('Désactiver des collaborateurs'),
    description: t("Désactiver le compte d'un collaborateur (révoquer l'accès).")
  },

  // --- Facturation (côté tenant) ---
  BILLING_VIEW: {
    label: t('Voir la facturation'),
    description: t('Consulter les informations de facturation et abonnement du tenant.')
  },

  // --- CRM (contacts, affaires, activités) ---
  CRM_CONTACTS_VIEW: {
    label: t('Voir les contacts'),
    description: t('Consulter la liste des contacts (prospects, clients).')
  },
  CRM_CONTACTS_CREATE: {
    label: t('Créer des contacts'),
    description: t('Créer de nouveaux contacts.')
  },
  CRM_CONTACTS_EDIT: {
    label: t('Modifier les contacts'),
    description: t('Modifier les informations des contacts.')
  },
  CRM_CONTACTS_ARCHIVE: {
    label: t('Archiver des contacts'),
    description: t('Archiver ou désarchiver des contacts.')
  },
  CRM_DEALS_VIEW: {
    label: t('Voir les affaires'),
    description: t('Consulter les affaires / transactions (ventes, locations).')
  },
  CRM_DEALS_CREATE: {
    label: t('Créer des affaires'),
    description: t('Créer de nouvelles affaires.')
  },
  CRM_DEALS_EDIT: {
    label: t('Modifier les affaires'),
    description: t('Modifier les affaires existantes.')
  },
  CRM_DEALS_STAGE_CHANGE: {
    label: t("Changer l'étape des affaires"),
    description: t('Faire évoluer une affaire dans le pipeline (étape, statut).')
  },
  CRM_ACTIVITIES_VIEW: {
    label: t('Voir les activités'),
    description: t('Consulter les activités CRM (appels, tâches, notes).')
  },
  CRM_ACTIVITIES_CREATE: {
    label: t('Créer des activités'),
    description: t('Créer des activités (appels, tâches, notes).')
  },
  CRM_APPOINTMENTS_VIEW: {
    label: t('Voir les rendez-vous'),
    description: t('Consulter le calendrier et les rendez-vous.')
  },
  CRM_APPOINTMENTS_CREATE: {
    label: t('Créer des rendez-vous'),
    description: t('Créer de nouveaux rendez-vous.')
  },
  CRM_APPOINTMENTS_EDIT: {
    label: t('Modifier les rendez-vous'),
    description: t('Modifier ou annuler des rendez-vous.')
  },
  CRM_MATCHING_RUN: {
    label: t("Lancer l'appariement biens / affaires"),
    description: t("Exécuter l'appariement entre biens et affaires CRM.")
  },
  CRM_MATCHING_VIEW: {
    label: t('Voir les appariements'),
    description: t("Consulter les résultats d'appariement biens / affaires.")
  },

  // --- Biens immobiliers ---
  PROPERTIES_VIEW: {
    label: t('Voir les biens'),
    description: t('Consulter la liste et le détail des biens immobiliers.')
  },
  PROPERTIES_CREATE: {
    label: t('Créer des biens'),
    description: t('Créer de nouvelles annonces / biens.')
  },
  PROPERTIES_EDIT: {
    label: t('Modifier les biens'),
    description: t('Modifier les biens existants.')
  },
  PROPERTIES_DELETE: {
    label: t('Supprimer / archiver des biens'),
    description: t('Supprimer ou archiver des biens.')
  },
  PROPERTIES_PUBLISH: {
    label: t('Publier / dépublier des biens'),
    description: t('Mettre en ligne ou retirer des biens de la publication.')
  },
  PROPERTIES_MATCH: {
    label: t('Appariement biens pour les affaires'),
    description: t("Lancer l'appariement des biens avec les affaires CRM.")
  },
  PROPERTIES_VISITS_SCHEDULE: {
    label: t('Planifier des visites'),
    description: t('Planifier et gérer les visites des biens.')
  },

  // --- Patrimoine personnel (espace particulier) ---
  PATRIMOINE_PERSONAL_VIEW: {
    label: t('Voir le patrimoine personnel'),
    description: t('Consulter les actifs non immobiliers, dettes, entités détentrices et projections.')
  },
  PATRIMOINE_PERSONAL_EDIT: {
    label: t('Modifier le patrimoine personnel'),
    description: t('Créer et modifier les actifs non immobiliers, dettes, entités détentrices et scénarios.')
  },

  // --- Location (baux, échéances, paiements, etc.) ---
  RENTAL_LEASES_VIEW: {
    label: t('Voir les baux'),
    description: t('Consulter les baux de location.')
  },
  RENTAL_LEASES_CREATE: {
    label: t('Créer des baux'),
    description: t('Créer de nouveaux baux.')
  },
  RENTAL_LEASES_EDIT: {
    label: t('Modifier les baux'),
    description: t('Modifier les baux existants.')
  },
  RENTAL_LEASES_ARCHIVE: {
    label: t('Clore, archiver et rouvrir les baux'),
    description: t('Clore un bail, l’archiver, le rouvrir et gérer la conservation des baux et de leurs documents.')
  },
  RENTAL_LITIGATION_VIEW: {
    label: t('Consulter les contentieux locatifs'),
    description: t('Consulter les dossiers de contentieux et d’expulsion, leurs étapes et les intervenants juridiques.')
  },
  RENTAL_LITIGATION_MANAGE: {
    label: t('Gérer les contentieux locatifs'),
    description: t(
      'Ouvrir et suivre les dossiers de contentieux et d’expulsion, saisir les actes, les audiences et les frais.'
    )
  },
  RENTAL_INSTALLMENTS_VIEW: {
    label: t('Voir les échéances'),
    description: t('Consulter les échéances de loyer.')
  },
  RENTAL_INSTALLMENTS_GENERATE: {
    label: t('Générer les échéances'),
    description: t('Générer les échéances de loyer (plan d’échéances).')
  },
  RENTAL_PAYMENTS_VIEW: {
    label: t('Voir les paiements'),
    description: t('Consulter les paiements de loyer.')
  },
  RENTAL_PAYMENTS_CREATE: {
    label: t('Créer des paiements'),
    description: t('Saisir ou enregistrer des paiements.')
  },
  RENTAL_PAYMENTS_ALLOCATE: {
    label: t('Allouer les paiements'),
    description: t('Allouer les paiements aux échéances (rattacher un paiement à une échéance).')
  },
  RENTAL_DIRECT_DEBIT_VIEW: {
    label: t('Voir les prélèvements bancaires'),
    description: t('Consulter les créanciers et les mandats de prélèvement bancaire.')
  },
  RENTAL_DIRECT_DEBIT_MANAGE: {
    label: t('Gérer les prélèvements bancaires'),
    description: t('Créer et modifier les créanciers et les mandats de prélèvement, déposer les scans signés.')
  },
  SYNDIC_DIRECT_DEBIT_VIEW: {
    label: t('Prélèvements de copropriété : consulter'),
    description: t('Consulter le compte de prélèvement du syndicat, les mandats et les remises (IBAN masqué).')
  },
  SYNDIC_DIRECT_DEBIT_MANAGE: {
    label: t('Prélèvements de copropriété : gérer, IBAN complet'),
    description: t(
      'Créer et modifier le compte, les mandats et les remises de copropriété, déposer les scans signés et produire le fichier à IBAN complet.'
    )
  },
  RENTAL_PENALTIES_VIEW: {
    label: t('Voir les pénalités'),
    description: t('Consulter les pénalités de retard.')
  },
  RENTAL_PENALTIES_CALCULATE: {
    label: t('Calculer les pénalités'),
    description: t('Lancer ou recalculer les pénalités de retard.')
  },
  RENTAL_PENALTIES_EDIT: {
    label: t('Modifier les pénalités'),
    description: t('Modifier ou annuler des pénalités.')
  },
  RENTAL_DEPOSITS_VIEW: {
    label: t('Voir les dépôts de garantie'),
    description: t('Consulter les dépôts de garantie.')
  },
  RENTAL_DEPOSITS_CREATE: {
    label: t('Créer des dépôts de garantie'),
    description: t('Enregistrer des dépôts de garantie.')
  },
  RENTAL_DEPOSITS_EDIT: {
    label: t('Modifier les dépôts de garantie'),
    description: t('Modifier les dépôts (mouvements, remboursements).')
  },
  RENTAL_DOCUMENTS_VIEW: {
    label: t('Voir les documents location'),
    description: t('Consulter les documents liés à la location (contrats, quittances).')
  },
  RENTAL_DOCUMENTS_GENERATE: {
    label: t('Générer des documents location'),
    description: t('Générer des documents (quittances, avenants, etc.).')
  },
  RENTAL_DOCUMENTS_EDIT: {
    label: t('Modifier les documents location'),
    description: t('Modifier ou supprimer des documents de location.')
  },

  // --- Maintenance ---
  MAINTENANCE_TENANT: {
    label: t('Créer et voir ses tickets de maintenance'),
    description: t('Créer des demandes de maintenance et voir ses propres tickets (usage collaborateur).')
  },
  MAINTENANCE_ADMIN: {
    label: t('Gérer tous les tickets et prestataires'),
    description: t('Voir et gérer tous les tickets de maintenance et les prestataires (fournisseurs).')
  },

  // --- Communication ---
  COMMUNICATION_VIEW: {
    label: t('Accès au module Communication'),
    description: t('Voir et gérer la communication : modèles, règles, historique, préférences, analytiques.')
  },

  // --- Finance (module financier opérationnel, lots 2 à 4) ---
  //
  // Descriptions reprises du seed (packages/api/prisma/seeds/finance-permissions-seed.ts),
  // sans accents côté API — hors territoire de cet agent, non modifié. Les
  // entrées ci-dessous priment sur la description API dans getPermissionLabelFr
  // et corrigent l'affichage (BUG-2026-09-28-003) sans toucher au seed.
  FINANCE_ACCOUNTS_READ: {
    label: t('Voir les comptes de tiers'),
    description: t('Lire les comptes de tiers et leurs relevés.')
  },
  FINANCE_REPORTS_READ: {
    label: t('Voir les rapports financiers'),
    description: t('Lire les balances et les comptes rendus de campagne.')
  },
  FINANCE_DOCUMENTS_CREATE: {
    label: t('Créer des pièces financières'),
    description: t('Créer une pièce financière (campagne de facturation).')
  },
  FINANCE_DOCUMENTS_VALIDATE: {
    label: t('Valider des pièces financières'),
    description: t('Valider une pièce financière.')
  },
  FINANCE_SITES_MANAGE: {
    label: t('Gérer les chantiers'),
    description: t('Gérer les chantiers (module financier).')
  },
  FINANCE_SITE_PROGRESS_RECORD: {
    label: t("Saisir l'avancement des chantiers"),
    description: t("Saisir l'avancement physique d'un chantier, sans voir aucun montant.")
  },
  FINANCE_SETTINGS_MANAGE: {
    label: t('Paramétrer le module financier'),
    description: t('Paramétrer le module financier : plan de comptes, postes de dépense.')
  },

  // --- Stock de chantier (lot 040, ecrans §10.5) ---
  STOCK_VIEW: {
    label: t('Consulter le stock'),
    description: t('Articles, lieux, quantités, mouvements, inventaires, preneurs et bons. Sans les valeurs.')
  },
  STOCK_VALUES_VIEW: {
    label: t('Voir les valeurs du stock'),
    description: t('Coûts, valeurs, écarts valorisés, indicateurs et filtres du journal par personne.')
  },
  STOCK_RECEIVE: {
    label: t('Recevoir'),
    description: t('Enregistrer une réception sur une facture validée.')
  },
  STOCK_ISSUE: {
    label: t('Sortir'),
    description: t('Enregistrer une sortie vers un chantier.')
  },
  STOCK_TRANSFER: {
    label: t('Transférer'),
    description: t('Déplacer du stock d’un lieu à un autre.')
  },
  STOCK_COUNT: {
    label: t('Compter'),
    description: t('Ouvrir, compter, clore et justifier un inventaire.')
  },
  STOCK_TAKERS_MANAGE: {
    label: t('Tenir le carnet des preneurs'),
    description: t('Ajouter, corriger et désactiver des preneurs.')
  },
  STOCK_COUNT_VALIDATE: {
    label: t('Valider les inventaires'),
    description: t('Valider ou abandonner un inventaire, écarter une ligne ; voir les quantités pendant un comptage.')
  },
  STOCK_DISPOSE: {
    label: t('Rebuts et retours'),
    description: t('Enregistrer un rebut ou un retour au fournisseur, retirer une pièce jointe.')
  },
  STOCK_ALERTS_VIEW: {
    label: t('Alertes de stock'),
    description: t('Consulter et traiter les alertes, et les recevoir par e-mail.')
  },

  // --- Syndic et relevés de gérance (migration 20261006130000) ---
  // Descriptions du seed sans accents côté API : ces entrées priment.
  SYNDIC_VIEW: {
    label: t('Voir le module Syndic'),
    description: t('Consulter les copropriétés, lots, appels de charges, finances et assemblées générales.')
  },
  SYNDIC_CREATE: {
    label: t('Créer des copropriétés'),
    description: t('Créer une copropriété, des lots ou des appels de charges.')
  },
  SYNDIC_EDIT: {
    label: t('Modifier le module Syndic'),
    description: t(
      'Gérer les encaissements, relances, fonds, prestataires, factures et assemblées générales de la copropriété.'
    )
  },
  OWNER_STATEMENTS_VIEW: {
    label: t('Voir les relevés de gérance'),
    description: t('Consulter les relevés de gérance des propriétaires.')
  },
  OWNER_STATEMENTS_EDIT: {
    label: t('Gérer les relevés de gérance'),
    description: t('Créer, recalculer et envoyer les relevés de gérance des propriétaires.')
  }
}));

/** Libellés des groupes de permissions (préfixes) pour l’affichage en sections */
export const PERMISSION_GROUP_LABELS_FR: Record<string, string> = localizedRecord(() => ({
  PLATFORM: t('Plateforme (administration centrale)'),
  TENANT: t('Paramètres du tenant'),
  USERS: t('Collaborateurs'),
  BILLING: t('Facturation'),
  CRM: t('CRM (contacts, affaires, activités)'),
  PROPERTIES: t('Biens immobiliers'),
  RENTAL: t('Location (baux, loyers, documents)'),
  MAINTENANCE: t('Maintenance'),
  COMMUNICATION: t('Communication'),
  FINANCE: t('Finance'),
  STOCK: t('Stock de chantier'),
  SYNDIC: t('Syndic'),
  OWNER: t('Relevés de gérance'),
  PATRIMOINE: t('Patrimoine personnel')
}));

/** Noms et descriptions en français des rôles (clé technique → libellé) */
export const ROLE_LABELS_FR: Record<string, { name: string; description: string }> = localizedRecord(() => ({
  PLATFORM_SUPER_ADMIN: {
    name: 'Super administrateur plateforme',
    description: t('Accès complet à la plateforme : tous les tenants, modules, abonnements et factures.')
  },
  TENANT_ADMIN: {
    name: 'Administrateur tenant',
    description: t('Gestion complète du tenant : paramètres, collaborateurs, CRM, biens, location, facturation.')
  },
  TENANT_MANAGER: {
    name: 'Gestionnaire tenant',
    description: t(
      'Droits de gestion sans modification de la facturation : paramètres en lecture, collaborateurs, biens, location, CRM.'
    )
  },
  TENANT_AGENT: {
    name: 'Agent tenant',
    description: t(
      'Droits limités : consulter paramètres et collaborateurs, gérer biens et visites, contacts et affaires CRM.'
    )
  },
  TENANT_ACCOUNTANT: {
    name: 'Comptable tenant',
    description: t('Accès à la facturation et aux informations comptables du tenant.')
  },
  // Lot 040 (ecrans §10.5). Les écrans d'invitation et de fiche collaborateur
  // lisent les rôles de l'API et ces libellés : rien d'autre à câbler.
  TENANT_STOREKEEPER: {
    name: t('Magasinier'),
    description: t(
      'Reçoit, sort, transfère et compte le stock, et tient le carnet des preneurs. Ne voit ni les valeurs du stock ni la comptabilité.'
    )
  },
  // Lot 041 — rôle posé par `prisma/seeds/site-manager-role-seed.ts` (STOCK_COUNT seul).
  TENANT_SITE_MANAGER: {
    name: t('Chef de chantier'),
    description: t(
      'Compte le stock de ses chantiers, notamment par WhatsApp, et saisit leur avancement, sans valider l’inventaire ni voir les valeurs ni aucun montant.'
    )
  }
}));

/**
 * Retourne le libellé et la description en français pour une permission (clé).
 * Si aucune traduction n’existe, retourne la clé et la description API.
 */
export function getPermissionLabelFr(key: string, fallbackDescription?: string | null): PermissionLabelFr {
  const fr = PERMISSION_LABELS_FR[key];
  if (fr) return fr;
  return {
    label: key,
    description: fallbackDescription || t('Aucune description.')
  };
}

/**
 * Retourne le libellé du groupe (section) en français à partir du préfixe de la clé.
 */
export function getPermissionGroupLabelFr(prefix: string): string {
  return PERMISSION_GROUP_LABELS_FR[prefix] || prefix;
}

/**
 * Retourne le nom et la description en français pour un rôle (clé).
 */
export function getRoleLabelFr(key: string, fallbackName?: string, fallbackDescription?: string | null) {
  const fr = ROLE_LABELS_FR[key];
  if (fr) return { name: fr.name, description: fr.description };
  return {
    name: fallbackName || key,
    description: fallbackDescription || ''
  };
}
