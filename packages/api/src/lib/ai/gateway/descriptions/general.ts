/**
 * Descriptions des routes de lecture : gestion locative, CRM, ventes et
 * administration de l'agence. Voir `types.ts`.
 */
import {
  CrmActivityDirection,
  CrmActivityType,
  CrmContactRoleType,
  CrmContactStatus,
  CrmContactType,
  CrmDealStage,
  CrmDealType,
  InvoiceStatus,
  LeadSource,
  MaturityLevel,
  MembershipStatus,
  PaymentDeclarationStatus,
  PlatformInvoiceNature,
  RentalDocumentStatus,
  RentalDocumentType,
  RentalInstallmentStatus,
  RentalLeaseStatus,
  RentalOnlineReviewKind,
  RentalPaymentMethod,
  RentalPaymentStatus,
  SaleAgreementStatus,
  SaleCommissionStatus,
  SaleMandateStatus
} from '@prisma/client';
import { tenantAuditQuerySchema } from '../../../audit/tenant-audit-schemas';
import { listHelpFeedbackQuerySchema } from '../../../help/help-feedback-schemas';
import { adminNotificationsQuerySchema, recipientsQuerySchema } from '../../../notifications/schemas';
import { listOwnerStatementsQuerySchema } from '../../../patrimoine/schemas';
import { bool, date, fromZod, num, oneOf, str, type RouteDescriptions } from './types';

const PAGINATION = [num('page'), num('limit')];
const PAGINATION_HELPER = 'utils/pagination-helper.ts';

const INSTALLMENT_QUERY = [
  str('renterClientId'),
  oneOf('status', RentalInstallmentStatus),
  num('year'),
  num('month'),
  bool('overdue'),
  str('search'),
  date('dueFrom'),
  date('dueTo'),
  ...PAGINATION
];
const INSTALLMENT_SOURCE = [
  'controllers/rental-installment-controller.ts',
  'lib/rental/lease-list-filters.ts',
  PAGINATION_HELPER
];

export const GENERAL_DESCRIPTIONS: RouteDescriptions = {
  // Agence, administration
  'GET /api/tenants/:tenantId': {
    summary:
      "Fiche complète de l'agence : identité, modules, abonnement avec ses 10 dernières factures au plus, clients et collaborateurs (tous statuts).",
    query: []
  },
  'GET /api/tenants/:tenantId/admin/notifications': {
    summary:
      "Liste paginée des notifications envoyées dans l'agence (destinataire, canal, statut d'envoi), filtrable par période et texte.",
    query: fromZod(adminNotificationsQuerySchema)
  },
  'GET /api/tenants/:tenantId/admin/notifications/:id': {
    summary:
      "Détail d'une notification envoyée par l'agence : contenu, destinataire, canal et statut ({id} : notification).",
    query: []
  },
  'GET /api/tenants/:tenantId/admin/notifications/recipients': {
    summary: "Liste (50 au plus) des destinataires ayant déjà reçu une notification de l'agence, recherchable par nom.",
    query: fromZod(recipientsQuerySchema)
  },
  'GET /api/tenants/:tenantId/audit': {
    summary:
      "Journal d'audit de l'agence : qui a fait quoi et quand (connexions, données, administration, exports), paginé par curseur.",
    query: fromZod(tenantAuditQuerySchema)
  },
  'GET /api/tenants/:tenantId/clients': {
    summary:
      "Tous les clients de l'agence (propriétaires, locataires, acheteurs, copropriétaires) avec nom et courriel, sans filtre ni pagination.",
    query: []
  },

  // CRM
  'GET /api/tenants/:tenantId/crm/activities': {
    summary: 'Liste paginée des activités CRM (appels, messages, rendez-vous, notes) avec contact, affaire et auteur.',
    query: [
      str('contactId'),
      str('dealId'),
      oneOf('type', CrmActivityType),
      oneOf('direction', CrmActivityDirection),
      str('createdBy'),
      bool('hasNextAction'),
      str('search'),
      date('startDate'),
      date('endDate'),
      ...PAGINATION
    ],
    source: ['controllers/crm-controller.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/crm/calendar': {
    summary:
      'Agenda CRM entre deux dates (from et to obligatoires, 366 jours au plus) : relances prévues et visites de biens.',
    query: [date('from'), date('to'), oneOf('scope', ['GLOBAL', 'MINE']), str('types')],
    source: ['controllers/crm-calendar-controller.ts']
  },
  'GET /api/tenants/:tenantId/crm/contacts': {
    summary:
      'Contacts CRM, archivés compris sauf filtre status ; 20 par page, total = nombre de contacts filtrés. status, contactType, role : valeurs séparables par des virgules.',
    query: [
      oneOf('status', CrmContactStatus),
      oneOf('contactType', CrmContactType),
      oneOf('role', CrmContactRoleType),
      oneOf('maturityLevel', MaturityLevel),
      oneOf('leadSource', LeadSource),
      str('source'),
      str('assignedTo'),
      str('tag'),
      str('tagIds'),
      str('search'),
      date('startDate'),
      date('endDate'),
      bool('hasActiveDeal'),
      bool('hasUpcomingActivity'),
      ...PAGINATION
    ],
    source: ['controllers/crm-controller.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/crm/contacts-search/saved': {
    summary: "Recherches de contacts enregistrées : les siennes et celles partagées avec l'équipe ou l'agence.",
    query: []
  },
  'GET /api/tenants/:tenantId/crm/contacts-search/suggestions/:field': {
    summary:
      "Valeurs les plus fréquentes d'un champ de contact ({field} : profession, sectorOfActivity, city, district, locationZone, leadSource).",
    query: [str('query')],
    source: ['controllers/contact-search-controller.ts']
  },
  'GET /api/tenants/:tenantId/crm/contacts/:contactId': {
    summary: "Fiche d'un contact CRM ({contactId}) : coordonnées, rôles actifs, dernières affaires et activités.",
    query: []
  },
  'GET /api/tenants/:tenantId/crm/contacts/:contactId/tags': {
    summary: 'Tags posés sur un contact CRM ({contactId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/crm/dashboard': {
    summary:
      'Tableau de bord CRM : indicateurs, pipeline des affaires, entonnoir de conversion, évolution et actions à traiter.',
    query: []
  },
  'GET /api/tenants/:tenantId/crm/deals': {
    summary:
      "Affaires CRM (achat, location, vente), gagnées et perdues comprises ; 20 par page ; total = nombre d'affaires, pas un montant. type et stage : listes à virgules.",
    query: [
      oneOf('type', CrmDealType),
      oneOf('stage', CrmDealStage),
      str('assignedTo'),
      str('contactId'),
      str('search'),
      num('budgetMin'),
      num('budgetMax'),
      date('startDate'),
      date('endDate'),
      ...PAGINATION
    ],
    source: ['controllers/crm-controller.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/crm/deals/:dealId': {
    summary: "Fiche d'une affaire CRM ({dealId}) : contact, étape, budget, dernières activités et biens proposés.",
    query: []
  },
  'GET /api/tenants/:tenantId/crm/deals/:dealId/matches': {
    summary: "Biens rapprochés d'une affaire ({dealId}), classés par score de correspondance.",
    query: []
  },
  'GET /api/tenants/:tenantId/crm/tags': {
    summary: "Liste des tags de contacts de l'agence.",
    query: []
  },
  'GET /api/tenants/:tenantId/dashboard': {
    summary:
      "Tableau de bord de l'agence : biens (archivés compris), clients, loyers encaissés et attendus, impayés, maintenance, syndic et file à traiter.",
    query: []
  },

  // Générateur de documents et identité
  'GET /api/tenants/:tenantId/document-generator/catalog': {
    summary: "Catalogue des types de documents que l'utilisateur peut générer, rangés par catégorie.",
    query: []
  },
  'GET /api/tenants/:tenantId/document-generator/entities/:entity': {
    summary:
      'Éléments à choisir pour générer un document ({entity} : property, lease, contact, owner, tenantClient, vendor, syndicate, coOwner, maintenanceTicket, user).',
    query: [str('search'), str('propertyId'), str('leaseId'), num('limit')],
    source: ['controllers/document-generator-controller.ts']
  },
  'GET /api/tenants/:tenantId/document-generator/history': {
    summary: 'Historique paginé des documents générés : numéro, titre, type, statut (annulé ou non), bien et auteur.',
    query: [num('page'), num('pageSize'), str('typeKey'), str('propertyId')],
    source: ['controllers/document-generator-controller.ts']
  },
  'GET /api/tenants/:tenantId/document-generator/history/:id/download': {
    summary: "Fichier d'un document déjà généré, à télécharger (contenu binaire ; {id} : document généré).",
    query: []
  },
  'GET /api/tenants/:tenantId/document-identity': {
    summary: "Identité visuelle des documents de l'agence : présence du logo, de la signature et du cachet.",
    query: []
  },
  'GET /api/tenants/:tenantId/document-identity/images/:kind': {
    summary: "Image de la signature ou du cachet de l'agence (fichier binaire ; {kind} : signature ou stamp).",
    query: []
  },

  // Abonnement, formulaires, divers
  'GET /api/tenants/:tenantId/entitlements': {
    summary: "Droits de l'abonnement de l'agence : modules actifs, mode lecture seule, capacités et consommation.",
    query: [str('fresh')],
    source: ['controllers/subscription-v2-controller.ts']
  },
  'GET /api/tenants/:tenantId/forms/:formKey/modes': {
    summary: "Mode de chaque champ d'un formulaire de l'agence, tel que paramétré ({formKey} : clé du formulaire).",
    query: []
  },
  'GET /api/tenants/:tenantId/help-feedback': {
    summary:
      "Synthèse des avis et questions de l'agence sur les fiches d'aide, sur les derniers jours (30 par défaut).",
    query: fromZod(listHelpFeedbackQuerySchema)
  },
  'GET /api/tenants/:tenantId/mandates': {
    summary: "Liste des mandats actifs sur les biens de l'agence, avec le bien et le propriétaire.",
    query: []
  },
  'GET /api/tenants/:tenantId/members/assignable': {
    summary: 'Liste minimale des collaborateurs actifs à qui affecter un dossier : identifiant, nom et rôles.',
    query: []
  },
  'GET /api/tenants/:tenantId/onboarding': {
    summary: "Avancement du démarrage de l'agence : objectifs à accomplir et ceux déjà faits.",
    query: [bool('fresh')],
    source: ['controllers/onboarding-controller.ts']
  },

  // Comptes propriétaires et relevés de gérance
  'GET /api/tenants/:tenantId/owner-accounts': {
    summary:
      "Comptes de tous les propriétaires de l'agence, sans pagination : solde dû (à reverser) à chacun, dernier mouvement et dernier reversement validé.",
    query: []
  },
  'GET /api/tenants/:tenantId/owner-accounts/:ownerClientId': {
    summary: "Compte d'un propriétaire ({ownerClientId}) : solde, mouvements et reversements.",
    query: []
  },
  'GET /api/tenants/:tenantId/owner-statements': {
    summary:
      'Relevés de gérance, brouillons compris ; sans page ni limit : 200 au plus, sans total. period* : AAAA-MM ; status : un ou plusieurs, séparés par des virgules.',
    query: [oneOf('status', ['DRAFT', 'SENT', 'PAID']), ...fromZod(listOwnerStatementsQuerySchema, ['status'])],
    source: ['lib/patrimoine/schemas.ts']
  },
  'GET /api/tenants/:tenantId/owner-statements/:statementId': {
    summary: "Détail d'un relevé de gérance ({statementId}) : propriétaire, lignes par bien et montants.",
    query: []
  },
  'GET /api/tenants/:tenantId/owner-statements/eligible-properties': {
    summary: 'Biens pouvant figurer sur un relevé de gérance du propriétaire choisi (ownerContactId obligatoire).',
    query: [str('ownerContactId')],
    source: ['controllers/owner-statements-controller.ts']
  },
  'GET /api/tenants/:tenantId/public-profile': {
    summary: "Profil public de l'agence : nom et coordonnées affichés à l'extérieur.",
    query: []
  },

  // Gestion locative
  'GET /api/tenants/:tenantId/rental/deposits/:depositId/movements': {
    summary:
      "Mouvements d'un dépôt de garantie ({depositId}) : encaissements, retenues et remboursements, avec auteur.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/documents': {
    summary:
      "Documents locatifs générés (quittances de loyer, reçus, contrats), tous statuts, annulés compris ; 50 par page. from/to : date d'émission AAAA-MM-JJ.",
    query: [
      oneOf('type', RentalDocumentType),
      oneOf('status', RentalDocumentStatus),
      str('leaseId'),
      str('installmentId'),
      str('paymentId'),
      str('search'),
      date('from'),
      date('to'),
      ...PAGINATION
    ],
    source: ['controllers/rental-document-controller.ts', 'lib/rental/document-list-filters.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/rental/documents/:documentId': {
    summary: "Fiche d'un document locatif ({documentId}) : type, numéro, statut et rattachements.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/installments': {
    summary:
      "Échéances de loyer, brouillons et annulées comprises ; impayés échus : overdue=true. 50 par page ; total = nombre d'échéances, pas un montant.",
    query: [str('leaseId'), ...INSTALLMENT_QUERY],
    source: INSTALLMENT_SOURCE
  },
  'GET /api/tenants/:tenantId/rental/installments/:installmentId': {
    summary: "Détail d'une échéance de loyer ({installmentId}) : loyer, charges, pénalité, montant payé et statut.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/installments/:installmentId/reminders': {
    summary: 'Historique des relances de paiement envoyées au locataire pour une échéance ({installmentId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases': {
    summary:
      'Baux de tous statuts (brouillons, terminés, annulés compris) avec bien, locataire et loyer ; 50 par page ; total = nombre de baux filtrés.',
    query: [
      oneOf('status', RentalLeaseStatus),
      str('propertyId'),
      str('primaryRenterClientId'),
      str('search'),
      ...PAGINATION
    ],
    source: ['controllers/rental-controller.ts', 'lib/rental/lease-list-filters.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId': {
    summary:
      "Fiche d'un bail ({leaseId}) : bien, locataire, propriétaire, dates, loyer et conditions. N'inclut que les 10 premières échéances et les 10 derniers documents : liste complète par leases/{leaseId}/installments et rental/documents?leaseId.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/co-renters': {
    summary: "Colocataires d'un bail ({leaseId}).",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/deposit': {
    summary:
      "Dépôt de garantie d'un bail ({leaseId}) : montant attendu, encaissé, solde et retenues de l'état des lieux de sortie.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/events': {
    summary: "Histoire d'un bail ({leaseId}) : révisions de loyer, renouvellements, avenants et résiliation.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/final-settlement': {
    summary: "Solde de tout compte d'un bail ({leaseId}) : dépôt de garantie détenu, impayés et retenues de sortie.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/inspections': {
    summary: "États des lieux d'entrée et de sortie d'un bail ({leaseId}).",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/inspections/:id/photos/:photoId/file': {
    summary:
      "Fichier image d'une photo d'état des lieux (binaire ; {leaseId} : bail, {id} : état des lieux, {photoId} : photo).",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/inspections/compare': {
    summary: "Comparaison des états des lieux d'entrée et de sortie d'un bail ({leaseId}), avec synthèse des écarts.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/installments': {
    summary: "Échéances de loyer d'un bail ({leaseId}) : montants dus et payés, statut et retards.",
    query: INSTALLMENT_QUERY,
    source: INSTALLMENT_SOURCE
  },
  'GET /api/tenants/:tenantId/rental/leases/:leaseId/management-terms': {
    summary:
      "Honoraires de gestion d'un bail ({leaseId}) : conditions propres, conditions appliquées et agent commissionné.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/online-payments': {
    summary:
      'Paiements de loyer en ligne (mobile money), tous statuts par défaut, avec motif de vérification ; 20 par page, 100 au plus. from/to AAAA-MM-JJ.',
    query: [
      oneOf('status', ['PENDING', 'SUCCESS', 'FAILED', 'CANCELED', 'EXPIRED', 'REVIEW']),
      oneOf('reviewKind', RentalOnlineReviewKind),
      str('search'),
      str('leaseId'),
      date('from'),
      date('to'),
      num('page'),
      num('pageSize')
    ],
    source: ['lib/rental/online-review/queries.ts']
  },
  'GET /api/tenants/:tenantId/rental/online-payments/:checkoutId': {
    summary: "Détail d'un paiement de loyer en ligne ({checkoutId}) : statut, journal et paiement rattaché.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/online-payments/availability': {
    summary: "Indique si le paiement de loyer en ligne est utilisable pour l'agence, et sinon pourquoi.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/online-payments/summary': {
    summary: 'Compteurs des paiements de loyer en ligne par statut et par motif de vérification à traiter.',
    query: []
  },
  'GET /api/tenants/:tenantId/rental/payment-declarations': {
    summary:
      "Paiements déclarés par les locataires, en attente par défaut (status=ALL : tous) ; 100 par page, 500 au plus. flagged=true n'examine que les 500 plus anciennes.",
    query: [
      oneOf('status', [...Object.values(PaymentDeclarationStatus), 'ALL']),
      bool('flagged'),
      str('receivingNumberId'),
      str('leaseId'),
      str('declaredBy'),
      str('search'),
      oneOf('method', RentalPaymentMethod),
      date('startDate'),
      date('endDate'),
      date('from'),
      date('to'),
      num('page'),
      num('limit'),
      num('pageSize')
    ],
    source: ['controllers/rental-payment-declaration-controller.ts', 'lib/rental/payment-list-filters.ts']
  },
  'GET /api/tenants/:tenantId/rental/payment-declarations/:declarationId': {
    summary: "Détail d'une déclaration de paiement de loyer ({declarationId}) : montant, moyen, statut et bail.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/payment-declarations/pending-count': {
    summary: 'Nombre de déclarations de paiement en attente de vérification, dont celles en retard de traitement.',
    query: []
  },
  'GET /api/tenants/:tenantId/rental/payments': {
    summary:
      'Paiements de loyer (règlements reçus des locataires), TOUS statuts (échoués, annulés compris), 50 par page. Encaissé réel : receivedFrom/receivedTo ; startDate/endDate = date de saisie.',
    query: [
      str('leaseId'),
      str('renterClientId'),
      oneOf('status', RentalPaymentStatus),
      oneOf('method', RentalPaymentMethod),
      date('startDate'),
      date('endDate'),
      date('receivedFrom'),
      date('receivedTo'),
      num('minAmount'),
      num('maxAmount'),
      str('search'),
      ...PAGINATION
    ],
    source: ['controllers/rental-payment-controller.ts', 'lib/rental/payment-list-filters.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/rental/payments/:paymentId': {
    summary: "Détail d'un paiement de loyer ({paymentId}) : montant, moyen, statut, affectation et quittance.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/penalties': {
    summary:
      'Pénalités de retard ; 50 par page, 100 au plus ; total = nombre de pénalités, pas un montant. from/to : date de calcul AAAA-MM-JJ.',
    query: [
      str('leaseId'),
      str('installmentId'),
      str('search'),
      date('from'),
      date('to'),
      bool('adjusted'),
      bool('hasJustification'),
      num('minAmount'),
      num('maxAmount'),
      ...PAGINATION
    ],
    source: ['controllers/rental-penalty-controller.ts']
  },
  'GET /api/tenants/:tenantId/rental/penalties/:penaltyId': {
    summary: "Détail d'une pénalité de retard ({penaltyId}) : montant, échéance concernée et ajustement.",
    query: []
  },
  'GET /api/tenants/:tenantId/rental/penalties/:penaltyId/justification': {
    summary: 'Fichier justificatif joint à une pénalité ({penaltyId}), à télécharger (contenu binaire).',
    query: []
  },

  // Ventes
  'GET /api/tenants/:tenantId/sales/agreements': {
    summary: 'Compromis de vente, tous statuts ; sans page ni limit : liste entière.',
    query: [oneOf('status', SaleAgreementStatus), ...PAGINATION],
    source: ['controllers/sales-controller.ts']
  },
  'GET /api/tenants/:tenantId/sales/agreements/:id': {
    summary: "Détail d'un compromis de vente ({id}) : conditions suspensives, échéancier de paiement et commission.",
    query: []
  },
  'GET /api/tenants/:tenantId/sales/commissions': {
    summary:
      'Commissions de vente avec totaux (TTC, encaissé, restant) de toute la sélection, annulées comprises sauf filtre status (liste à virgules).',
    query: [
      oneOf('status', SaleCommissionStatus),
      oneOf('payer', ['SELLER', 'BUYER']),
      str('search'),
      date('from'),
      date('to'),
      num('minAmount'),
      num('maxAmount'),
      bool('unpaid'),
      ...PAGINATION
    ],
    source: ['controllers/sales-controller.ts']
  },
  'GET /api/tenants/:tenantId/sales/commissions/:id': {
    summary: "Détail d'une commission de vente ({id}) avec ses encaissements.",
    query: []
  },
  'GET /api/tenants/:tenantId/sales/mandates': {
    summary:
      'Mandats de vente, tous statuts (bien, type, prix demandé, échéance) ; sans page ni limit : liste entière. status et type : listes à virgules.',
    query: [
      oneOf('status', SaleMandateStatus),
      oneOf('type', ['SIMPLE', 'EXCLUSIVE']),
      str('propertyId'),
      str('search'),
      date('startFrom'),
      date('startTo'),
      date('endFrom'),
      date('endTo'),
      num('minPrice'),
      num('maxPrice'),
      bool('expired'),
      ...PAGINATION
    ],
    source: ['controllers/sales-controller.ts']
  },
  'GET /api/tenants/:tenantId/sales/mandates/:id': {
    summary: "Détail d'un mandat de vente ({id}) : covendeurs, offres reçues, compromis et commission.",
    query: []
  },
  'GET /api/tenants/:tenantId/sales/pipeline': {
    summary:
      'Synthèse des ventes : mandats actifs et leur valeur, offres en cours, compromis signés, ventes du mois et commissions.',
    query: []
  },

  // Réglages
  'GET /api/tenants/:tenantId/settings/finance': {
    summary: "Réglages financiers de l'agence : TVA, taux d'honoraires de gestion et comptes comptables.",
    query: []
  },
  'GET /api/tenants/:tenantId/settings/finance/agents': {
    summary: "Taux de commission de chaque collaborateur actif de l'agence.",
    query: []
  },
  'GET /api/tenants/:tenantId/settings/finance/owners': {
    summary: "Conditions d'honoraires de gestion et statut fiscal de chaque propriétaire, avec son nombre de baux.",
    query: []
  },
  'GET /api/tenants/:tenantId/settings/forms': {
    summary: "Paramétrage des formulaires de l'agence : champs de chaque formulaire et leur mode.",
    query: []
  },
  'GET /api/tenants/:tenantId/settings/owner-portal': {
    summary: 'Réglages du portail propriétaire : rubriques du patrimoine visibles par les propriétaires.',
    query: []
  },

  // Abonnement de l'agence
  'GET /api/tenants/:tenantId/subscription/checkouts/:codePaiement': {
    summary: "Statut d'un paiement en ligne d'une facture d'abonnement ({codePaiement} : code du paiement).",
    query: []
  },
  'GET /api/tenants/:tenantId/subscription/extension-offers': {
    summary: "Extensions que l'agence peut ajouter à son abonnement, avec prix mensuel et capacités.",
    query: []
  },
  'GET /api/tenants/:tenantId/subscription/extension-requests': {
    summary: "Demandes d'extension d'abonnement faites par l'agence et leur statut.",
    query: []
  },
  'GET /api/tenants/:tenantId/subscription/invoices': {
    summary: "Liste paginée des factures d'abonnement ImmoTopia de l'agence (hors brouillons).",
    query: [
      oneOf('status', InvoiceStatus),
      oneOf('nature', PlatformInvoiceNature),
      str('search'),
      date('from'),
      date('to'),
      num('minAmount'),
      num('maxAmount'),
      ...PAGINATION
    ],
    source: ['controllers/platform-invoice-controller.ts']
  },
  'GET /api/tenants/:tenantId/subscription/invoices/:invoiceId': {
    summary: "Détail d'une facture d'abonnement de l'agence ({invoiceId}) : lignes, montants et statut.",
    query: []
  },
  'GET /api/tenants/:tenantId/subscription/invoices/:invoiceId/payment': {
    summary: "Règlement enregistré pour une facture d'abonnement ({invoiceId}), ou rien si elle n'est pas payée.",
    query: []
  },
  'GET /api/tenants/:tenantId/subscription/invoices/:invoiceId/pdf': {
    summary: "PDF d'une facture d'abonnement ({invoiceId}), en français ou copie arabe (translation=ar).",
    query: [oneOf('translation', ['ar'])],
    source: ['controllers/platform-invoice-controller.ts']
  },
  'GET /api/tenants/:tenantId/subscription/payment-availability': {
    summary: "Indique si le paiement en ligne de l'abonnement est disponible, et dans quel mode.",
    query: []
  },

  // Collaborateurs
  'GET /api/tenants/:tenantId/users': {
    summary:
      "Collaborateurs de l'agence, tous statuts d'adhésion sauf filtre status, avec courriel et rôles ; 20 par page.",
    query: [str('search'), oneOf('status', MembershipStatus), str('roleId'), ...PAGINATION],
    source: ['controllers/membership-controller.ts', PAGINATION_HELPER]
  },
  'GET /api/tenants/:tenantId/users/:userId': {
    summary: "Fiche d'un collaborateur ({userId}) : statut d'adhésion, rôles, dernière connexion.",
    query: []
  }
};
