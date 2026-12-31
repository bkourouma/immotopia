import {
  DocumentTemplateStatus,
  DocumentType,
  MaintenanceTicketCategory,
  MaintenanceTicketPriority,
  MaintenanceTicketStatus,
  PropertyOwnershipType,
  PropertyStatus,
  PropertyTransactionMode,
  PropertyType,
  WorkProgramStatus
} from '@prisma/client';
import { accessLogQuerySchema, grantsQuerySchema } from '../../../external-access/schemas';
import {
  listAssetsQuerySchema,
  listDebtsQuerySchema,
  netWorthHistoryQuerySchema,
  netWorthQuerySchema
} from '../../../patrimoine/asset-schemas';
import { cashPlanQuerySchema } from '../../../patrimoine/cash-plan-schemas';
import { listHoldingEntitiesQuerySchema } from '../../../patrimoine/entities/schemas';
import { netWorthExportQuerySchema } from '../../../patrimoine/export/net-worth-schema';
import {
  exportMaintenanceLogQuerySchema,
  listMaintenanceLogQuerySchema
} from '../../../patrimoine/insurance/maintenance-log-schemas';
import { listClaimsQuerySchema, listPoliciesQuerySchema } from '../../../patrimoine/insurance/schemas';
import { listLandRegularizationsQuerySchema } from '../../../patrimoine/land/schemas';
import {
  exportQuerySchema,
  listTenantWorkProgramsQuerySchema,
  projectionOverridesSchema
} from '../../../patrimoine/schemas';
import {
  propertyTaxEstimateQuerySchema,
  taxEstimateQuerySchema,
  taxParametersQuerySchema
} from '../../../patrimoine/tax/schemas';
import { bool, date, fromZod, num, oneOf, str, type RouteDescriptions } from './types';

const TICKET_CONTROLLER = 'controllers/maintenance-ticket-controller.ts';
const PAGINATION = 'utils/pagination-helper.ts';

/** Filtres communs aux deux listes de tickets de maintenance. */
const ticketFilters = [
  oneOf('status', MaintenanceTicketStatus),
  oneOf('priority', MaintenanceTicketPriority),
  oneOf('category', MaintenanceTicketCategory),
  str('propertyId'),
  str('search'),
  date('dateFrom'),
  date('dateTo'),
  num('page'),
  num('limit')
];

export const PATRIMOINE_DESCRIPTIONS: RouteDescriptions = {
  // Documents
  'GET /api/tenants/:tenantId/documents/:id/download': {
    summary:
      'Fichier Word (DOCX) d’un document locatif déjà généré (contrat, quittance, relevé…) ; {id} : le document.',
    query: []
  },
  'GET /api/tenants/:tenantId/documents/templates': {
    summary: 'Liste des modèles de documents utilisables par l’agence, filtrable par type de document et statut.',
    query: [oneOf('docType', DocumentType), oneOf('status', DocumentTemplateStatus)],
    source: ['controllers/document-template-controller.ts']
  },
  'GET /api/tenants/:tenantId/documents/templates/availability': {
    summary:
      'Indique si un modèle utilisable existe pour un type de document (bail, quittance, relevé) avant de le générer ; sourceKey désigne le bail.',
    query: [
      oneOf('docType', ['LEASE_CONTRACT', 'LEASE_HABITATION', 'LEASE_COMMERCIAL', 'RENT_RECEIPT', 'RENT_STATEMENT']),
      str('sourceKey')
    ],
    source: ['controllers/document-template-controller.ts']
  },

  // Maintenance
  'GET /api/tenants/:tenantId/maintenance/admin/properties/:propertyId/maintenance': {
    summary: 'Historique des tickets de maintenance d’un bien ({propertyId}), filtrable par statut et catégorie.',
    query: [oneOf('status', MaintenanceTicketStatus), oneOf('category', MaintenanceTicketCategory)],
    source: [TICKET_CONTROLLER]
  },
  'GET /api/tenants/:tenantId/maintenance/admin/tickets': {
    summary:
      'Tickets de maintenance de l’agence, tous statuts par défaut ; 20 par page, 100 au plus ; total = nombre de tickets filtrés. dateFrom/dateTo : date de création, AAAA-MM-JJ.',
    query: [...ticketFilters, str('assignedVendorId')],
    source: [TICKET_CONTROLLER, PAGINATION]
  },
  'GET /api/tenants/:tenantId/maintenance/admin/tickets/:ticketId': {
    summary: 'Fiche d’un ticket de maintenance ({ticketId}) vue par le gestionnaire, avec ses délais contractuels.',
    query: []
  },
  'GET /api/tenants/:tenantId/maintenance/admin/vendors': {
    summary:
      'Prestataires de maintenance de l’agence, actifs et inactifs sauf filtre isActive ; recherche ; 20 par page, 100 au plus.',
    query: [bool('isActive'), str('search'), num('page'), num('limit')],
    source: ['controllers/maintenance-vendor-controller.ts', PAGINATION]
  },
  'GET /api/tenants/:tenantId/maintenance/admin/vendors/:vendorId': {
    summary: 'Fiche d’un prestataire de maintenance ({vendorId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/maintenance/files/:attachmentId': {
    summary: 'Fichier joint (photo ou PDF) d’un ticket de maintenance ; {attachmentId} : la pièce jointe.',
    query: []
  },
  'GET /api/tenants/:tenantId/maintenance/tenant/tickets': {
    summary:
      'Liste paginée des tickets de maintenance du demandeur (locataire) ; un administrateur peut cibler un contact avec tenantContactId.',
    query: [...ticketFilters, str('leaseId'), str('tenantContactId')],
    source: [TICKET_CONTROLLER, PAGINATION]
  },
  'GET /api/tenants/:tenantId/maintenance/tenant/tickets/:ticketId': {
    summary: 'Fiche d’un ticket de maintenance ({ticketId}) vue côté demandeur (locataire).',
    query: [str('tenantContactId')],
    source: [TICKET_CONTROLLER]
  },
  'GET /api/tenants/:tenantId/maintenance/vendors/active': {
    summary: 'Liste des prestataires de maintenance actifs de l’agence, pour en choisir un.',
    query: []
  },

  // Patrimoine : actifs, dettes, valeur nette
  'GET /api/tenants/:tenantId/patrimoine/assets': {
    summary:
      'Actifs du patrimoine (immobiliers ou non), cédés compris, archivés exclus. Sans page ni limit : 500 au plus, sans total. assetClasses : liste séparée par des virgules.',
    query: fromZod(listAssetsQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/assets/:assetId': {
    summary: 'Fiche d’un actif du patrimoine ({assetId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/assets/:assetId/holdings': {
    summary: 'Entités détentrices d’un actif ({assetId}) et leurs quotes-parts.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/assets/:assetId/valuations': {
    summary: 'Historique des valorisations d’un actif ({assetId}), de la plus récente à la plus ancienne.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/cash-plan': {
    summary:
      'Plan de trésorerie prévisionnel sur 12 ou 24 mois des biens détenus par l’agence (loyers, prêts, travaux, dépenses), global ou pour un bien.',
    query: fromZod(cashPlanQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/debts': {
    summary:
      'Dettes et prêts du patrimoine, soldés compris, sans pagination ; les prêts d’un bien sans actif n’y figurent pas. Filtre par actif, ou dettes sans actif (unattached).',
    query: fromZod(listDebtsQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/entities': {
    summary:
      'Entités détentrices (sociétés, personnes…), actives seulement sauf includeInactive=true ; recherche et filtres ; sans pagination.',
    query: fromZod(listHoldingEntitiesQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/entities/:entityId': {
    summary: 'Fiche d’une entité détentrice ({entityId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/entities/:entityId/consolidation': {
    summary: 'Situation consolidée des biens immobiliers détenus par une entité ({entityId}), au prorata de ses parts.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/entities/:entityId/tax-estimate': {
    summary: 'Estimation fiscale annuelle des biens détenus par une entité détentrice ({entityId}).',
    query: fromZod(taxEstimateQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/export': {
    summary: 'Fichier PDF ou Excel du patrimoine immobilier détenu par l’agence (synthèse et biens).',
    query: fromZod(exportQuerySchema)
  },

  // Accès externes
  'GET /api/tenants/:tenantId/patrimoine/external-access': {
    summary:
      'Accès externes au patrimoine, révoqués et expirés compris ; 25 par page. statuses (ACTIVE, EXPIRING, EXPIRED, REVOKED) et types : listes séparées par des virgules.',
    query: fromZod(grantsQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/external-access/:grantId': {
    summary: 'Détail d’un accès externe ({grantId}) : bénéficiaire et biens, entités et documents partagés.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/external-access/:grantId/access-log': {
    summary: 'Journal paginé des consultations et actions d’un accès externe ({grantId}).',
    query: fromZod(accessLogQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/external-access/property-documents/:propertyId': {
    summary: 'Liste des documents d’un bien ({propertyId}) pouvant être partagés dans un accès externe.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/external-access/scope-options': {
    summary: 'Choix proposés pour définir un accès externe : propriétaires, biens et entités détentrices partageables.',
    query: []
  },

  // Assurances, sinistres, foncier, carnet d'entretien
  'GET /api/tenants/:tenantId/patrimoine/insurance/claims': {
    summary:
      'Sinistres déclarés, filtrables par bien, police, statut et texte. Sans page : 200 au plus (500 avec limit), sans total ; avec page : page et total.',
    query: fromZod(listClaimsQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/insurance/claims/:claimId': {
    summary: 'Fiche d’un sinistre ({claimId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/insurance/policies': {
    summary:
      'Polices d’assurance des biens, tous statuts, triées par échéance, filtrables par bien et statut ; 1000 au plus, sans pagination.',
    query: fromZod(listPoliciesQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/insurance/policies/:policyId': {
    summary: 'Fiche d’une police d’assurance ({policyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/land-regularizations': {
    summary: 'Liste des dossiers de régularisation foncière, filtrable par bien et statut.',
    query: fromZod(listLandRegularizationsQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/land-regularizations/:regularizationId': {
    summary: 'Détail d’un dossier de régularisation foncière ({regularizationId}) et de ses étapes.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/land-tracks': {
    summary: 'Filières de régularisation foncière disponibles et leurs étapes prédéfinies.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/maintenance-log': {
    summary: 'Carnet d’entretien d’un bien (propertyId obligatoire), filtrable par catégorie.',
    query: fromZod(listMaintenanceLogQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/maintenance-log/export': {
    summary: 'Fichier CSV du carnet d’entretien d’un bien (propertyId obligatoire).',
    query: fromZod(exportMaintenanceLogQuerySchema)
  },

  // Valeur nette, synthèses, projections, fiscalité
  'GET /api/tenants/:tenantId/patrimoine/net-worth': {
    summary:
      'Valeur nette à une date (asOf AAAA-MM-JJ, défaut aujourd’hui) : total des actifs, total des dettes (prêts actifs ou en défaut), détail et actifs exclus.',
    query: fromZod(netWorthQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/net-worth/export': {
    summary: 'Fichier PDF ou Excel de la situation patrimoniale (actifs, dettes, valeur nette) à une date.',
    query: fromZod(netWorthExportQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/net-worth/history': {
    summary:
      'Actifs, dettes et valeur nette mois par mois ; from/to AAAA-MM-JJ, 12 mois par défaut, 60 au plus ; step=month seul. Dettes au capital restant dû d’aujourd’hui.',
    query: [date('from'), date('to'), ...fromZod(netWorthHistoryQuerySchema, ['from', 'to'])],
    source: ['lib/patrimoine/asset-schemas.ts']
  },
  'GET /api/tenants/:tenantId/patrimoine/overview': {
    summary:
      'Synthèse des seuls biens détenus par l’agence (hors biens de clients) : valeur, dettes, loyers annualisés, charges non capitalisées de l’année, occupation.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/performance': {
    summary:
      'Avec propertyId : rendements, plus-value latente, projection et ratios bancaires du bien ; sans : seulement les chiffres de la synthèse du patrimoine, sans rendement.',
    query: [str('propertyId'), ...fromZod(projectionOverridesSchema)],
    source: ['controllers/patrimoine-controller.ts']
  },
  'GET /api/tenants/:tenantId/patrimoine/properties/:propertyId/holdings': {
    summary: 'Entités détentrices d’un bien ({propertyId}) et leurs quotes-parts.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/properties/:propertyId/tax-estimate': {
    summary: 'Estimation de la fiscalité annuelle d’un bien ({propertyId}), selon l’année et le pays.',
    query: fromZod(propertyTaxEstimateQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/properties/:propertyId/tax-profile': {
    summary: 'Profil fiscal d’un bien ({propertyId}) : pays, bâti ou non, occupation, valeur locative et exonération.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/scenarios': {
    summary: 'Liste des scénarios de projection du patrimoine enregistrés.',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/scenarios/:scenarioId': {
    summary: 'Détail d’un scénario de projection enregistré ({scenarioId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/patrimoine/tax-parameters': {
    summary: 'Paramètres fiscaux d’un pays pour une année, et années disponibles.',
    query: fromZod(taxParametersQuerySchema)
  },
  'GET /api/tenants/:tenantId/patrimoine/usage': {
    summary: 'Consommation du quota d’actifs : offre en cours, nombre d’actifs, limite et possibilité d’en ajouter.',
    query: []
  },

  // Biens
  'GET /api/tenants/:tenantId/properties': {
    summary:
      'Biens (appartements, maisons, terrains…) à louer ou à vendre : ceux de l’agence ET les annonces publiques publiées de propriétaires indépendants ; tous statuts sauf archivé par défaut ; 20 par page. Son total n’est PAS le nombre de biens de l’agence.',
    query: [
      oneOf('propertyType', PropertyType),
      oneOf('ownershipType', PropertyOwnershipType),
      oneOf('status', PropertyStatus),
      oneOf('transactionMode', PropertyTransactionMode),
      str('q'),
      str('city'),
      num('minPrice'),
      num('maxPrice'),
      num('minSurface'),
      num('maxSurface'),
      num('minRooms'),
      num('maxRooms'),
      num('minBedrooms'),
      num('maxBedrooms'),
      num('page'),
      num('limit')
    ],
    source: ['controllers/property-controller.ts', PAGINATION]
  },
  'GET /api/tenants/:tenantId/properties/:id': {
    summary: 'Fiche complète d’un bien ({id}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:id/documents': {
    summary: 'Liste des documents d’un bien ({id}), documents expirés compris sauf si includeExpired vaut false.',
    query: [bool('includeExpired')],
    source: ['controllers/property-document-controller.ts']
  },
  'GET /api/tenants/:tenantId/properties/:id/documents/:documentId/file': {
    summary: 'Fichier d’un document ({documentId}) rattaché à un bien ({id}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:id/mandates': {
    summary: 'Mandats de gestion d’un bien ({id}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:id/media': {
    summary: 'Photos et autres médias d’un bien ({id}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:id/quality': {
    summary: 'Score de qualité de la fiche d’un bien ({id}), recalculé, avec le détail par critère.',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:id/status/history': {
    summary: 'Historique des changements de statut d’un bien ({id}), 50 entrées par défaut.',
    query: [num('limit')],
    source: ['controllers/property-status-controller.ts']
  },
  'GET /api/tenants/:tenantId/properties/:id/sub-properties': {
    summary: 'Liste des sous-biens (lots, unités) rattachés à un bien parent ({id}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:id/visits': {
    summary: 'Visites programmées ou passées d’un bien ({id}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/expenses': {
    summary: 'Liste des dépenses et charges enregistrées sur un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/expenses/:expenseId': {
    summary: 'Détail d’une dépense ({expenseId}) d’un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/loans': {
    summary: 'Liste des prêts (dettes) rattachés à un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/loans/:loanId': {
    summary: 'Détail d’un prêt ({loanId}) d’un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/ownership': {
    summary: 'Propriétaires d’un bien ({propertyId}) et leurs quotes-parts d’indivision.',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/patrimoine/export': {
    summary: 'Fichier PDF ou Excel du dossier patrimonial d’un bien ({propertyId}).',
    query: fromZod(exportQuerySchema)
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/valuations': {
    summary: 'Historique des valorisations d’un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/valuations/:valuationId': {
    summary: 'Détail d’une valorisation ({valuationId}) d’un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/work-programs': {
    summary: 'Liste des programmes de travaux d’un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/work-programs/:programId': {
    summary: 'Détail d’un programme de travaux ({programId}) d’un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/yield': {
    summary:
      'Rendements brut, net et net-net d’un bien ({propertyId}), plus-value latente, projection et ratios bancaires.',
    query: fromZod(projectionOverridesSchema)
  },
  'GET /api/tenants/:tenantId/properties/:propertyId/yield/assumptions': {
    summary: 'Hypothèses de projection du rendement enregistrées pour un bien ({propertyId}).',
    query: []
  },
  'GET /api/tenants/:tenantId/properties/visits/calendar': {
    summary:
      'Visites de biens de l’agence (startDate/endDate AAAA-MM-JJ, 30 jours à venir par défaut, 366 au plus), filtrables par agent ; 2000 visites au plus.',
    query: [date('startDate'), date('endDate'), str('assignedToUserId')],
    source: ['controllers/property-visit-controller.ts']
  },
  'GET /api/tenants/:tenantId/work-programs': {
    summary:
      'Travaux de tous les biens ; 25 par page, 100 au plus. status : un ou plusieurs, séparés par des virgules ; dates AAAA-MM-JJ. upcoming=true (prévus/en cours) ignore les autres filtres.',
    query: [
      oneOf('status', WorkProgramStatus),
      date('plannedFrom'),
      date('plannedTo'),
      ...fromZod(listTenantWorkProgramsQuerySchema, ['status', 'plannedFrom', 'plannedTo'])
    ],
    source: ['lib/patrimoine/schemas.ts']
  }
};
