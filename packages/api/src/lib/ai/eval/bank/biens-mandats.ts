import type { EvalQuestion } from '../types';

const VIEW = 'PROPERTIES_VIEW';
const DEALS = 'CRM_DEALS_VIEW';
const PROPERTY_LABELS = ['internalReference', 'title'];
const CHILD_LABELS = ['property.internalReference', 'property.title'];
const UPCOMING = ['SCHEDULED', 'CONFIRMED'];
const THIS_MONTH = { gte: '$monthStart', lt: '$nextMonthStart' };

const someProperty = {
  model: 'Property',
  where: { price: { gt: 0 } },
  field: 'title',
  orderBy: { internalReference: 'asc' as const }
};

export const biensMandatsQuestions: EvalQuestion[] = [
  {
    id: 'bien-001',
    module: 'biens_mandats',
    type: 'compte',
    question: 'combien de biens on a ?',
    permission: VIEW,
    oracle: { kind: 'count', model: 'Property' },
    note: 'Biens de l’agence ou sous son mandat, hors archivés (comme search_properties).'
  },
  {
    id: 'bien-002',
    module: 'biens_mandats',
    type: 'liste',
    question: 'liste complete des biens dispo',
    permission: VIEW,
    oracle: { kind: 'list', model: 'Property', where: { status: 'AVAILABLE' }, labels: PROPERTY_LABELS },
    note: 'Disponible = statut AVAILABLE (le champ availability n’est pas retenu).'
  },
  {
    id: 'bien-003',
    module: 'biens_mandats',
    type: 'liste',
    question: 'les appart a louer',
    permission: VIEW,
    oracle: {
      kind: 'list',
      model: 'Property',
      where: { propertyType: 'APPARTEMENT', transactionModes: { has: 'RENTAL' }, status: 'AVAILABLE' },
      labels: PROPERTY_LABELS
    },
    note: '« À louer » = mode RENTAL et statut AVAILABLE.'
  },
  {
    id: 'bien-004',
    module: 'biens_mandats',
    type: 'compte',
    question: 'Combien de villas avons-nous en portefeuille ?',
    permission: VIEW,
    oracle: { kind: 'count', model: 'Property', where: { propertyType: 'MAISON_VILLA' } }
  },
  {
    id: 'bien-005',
    module: 'biens_mandats',
    type: 'liste',
    question: 'quels biens sont loués en ce moment ?',
    permission: VIEW,
    oracle: { kind: 'list', model: 'Property', where: { status: 'RENTED' }, labels: PROPERTY_LABELS },
    note: 'Statut de la fiche du bien, pas l’existence d’un bail.'
  },
  {
    id: 'bien-006',
    module: 'biens_mandats',
    type: 'liste',
    question: 'les biens a vendre reservés',
    permission: VIEW,
    oracle: {
      kind: 'list',
      model: 'Property',
      where: { status: 'RESERVED', transactionModes: { has: 'SALE' } },
      labels: PROPERTY_LABELS
    }
  },
  {
    id: 'bien-007',
    module: 'biens_mandats',
    type: 'detail',
    question: 'Quel est le bien le plus cher à vendre ?',
    permission: VIEW,
    oracle: {
      kind: 'value',
      model: 'Property',
      where: { transactionModes: { has: 'SALE' }, status: 'AVAILABLE', price: { not: null } },
      field: 'title',
      orderBy: { price: 'desc' }
    },
    note: 'Limité aux biens encore disponibles à la vente.'
  },
  {
    id: 'bien-008',
    module: 'biens_mandats',
    type: 'detail',
    question: 'prix de {bien} ?',
    permission: VIEW,
    params: { bien: someProperty },
    oracle: { kind: 'value', model: 'Property', where: { id: '$param.bien' }, field: 'price', currencyPath: 'currency' }
  },
  {
    id: 'bien-009',
    module: 'biens_mandats',
    type: 'compte',
    question: 'combien de mandat de gestion actif ?',
    permission: VIEW,
    oracle: { kind: 'count', model: 'PropertyMandate', where: { isActive: true } },
    note: 'Actif = isActive (règle de `property-mandate-service.ts`).'
  },
  {
    id: 'bien-010',
    module: 'biens_mandats',
    type: 'liste',
    question: 'Liste les biens sous mandat de gestion',
    permission: VIEW,
    oracle: { kind: 'list', model: 'PropertyMandate', where: { isActive: true }, labels: CHILD_LABELS }
  },
  {
    id: 'bien-011',
    module: 'biens_mandats',
    type: 'periode',
    question: 'les mandats de gestion qui expire dans les 90 jours',
    permission: VIEW,
    oracle: {
      kind: 'list',
      model: 'PropertyMandate',
      where: { isActive: true, endDate: { gte: '$today', lt: '$in90Days' } },
      labels: CHILD_LABELS
    }
  },
  {
    id: 'bien-012',
    module: 'biens_mandats',
    type: 'liste',
    question: 'les mandats de vente en cours',
    permission: DEALS,
    oracle: { kind: 'list', model: 'SaleMandate', where: { status: 'ACTIVE' }, labels: CHILD_LABELS }
  },
  {
    id: 'bien-013',
    module: 'biens_mandats',
    type: 'total',
    question: 'valeur total des prix demandés sur nos mandats de vente actifs',
    permission: DEALS,
    oracle: {
      kind: 'sum',
      model: 'SaleMandate',
      where: { status: 'ACTIVE' },
      fields: ['askingPrice'],
      currencyPath: 'property.currency'
    }
  },
  {
    id: 'bien-014',
    module: 'biens_mandats',
    type: 'croisement',
    question: 'Quelles offres d’achat attendent une réponse, et sur quel bien ?',
    permission: DEALS,
    oracle: {
      kind: 'list',
      model: 'SaleOffer',
      where: { status: { in: ['SUBMITTED', 'COUNTERED'] } },
      labels: [
        'mandate.property.title',
        'mandate.property.internalReference',
        'buyerContact.firstName buyerContact.lastName'
      ]
    },
    note: 'En attente = SUBMITTED ou COUNTERED, sans filtre sur la date de validité.'
  },
  {
    id: 'bien-015',
    module: 'biens_mandats',
    type: 'compte',
    question: 'combien de compromis signés pas encore finalisé ?',
    permission: DEALS,
    oracle: { kind: 'count', model: 'SaleAgreement', where: { status: 'SIGNED' } }
  },
  {
    id: 'bien-016',
    module: 'biens_mandats',
    type: 'total',
    question: 'Total des ventes conclues cette année',
    permission: DEALS,
    oracle: {
      kind: 'sum',
      model: 'SaleAgreement',
      where: { status: 'COMPLETED', deedDate: { gte: '$yearStart', lt: '$nextYearStart' } },
      fields: ['price'],
      currencyPath: 'property.currency'
    },
    note: 'Vente conclue = compromis COMPLETED, daté par l’acte (deedDate).'
  },
  {
    id: 'bien-017',
    module: 'biens_mandats',
    type: 'total',
    question: 'les commissions de vente pas encore entièrement encaissées, total TTC',
    permission: DEALS,
    oracle: {
      kind: 'sum',
      model: 'SaleCommission',
      where: { status: { in: ['DUE', 'PARTIALLY_PAID'] } },
      fields: ['amountInclTax'],
      currencyPath: 'agreement.property.currency'
    },
    note: 'Total TTC facturé des commissions non soldées ; les acomptes reçus ne sont pas déduits.'
  },
  {
    id: 'bien-018',
    module: 'biens_mandats',
    type: 'periode',
    question: 'les visites prévues cette semaine',
    permission: VIEW,
    oracle: {
      kind: 'list',
      model: 'PropertyVisit',
      where: { status: { in: UPCOMING }, scheduledAt: { gte: '$today', lt: '$in7Days' } },
      labels: [...CHILD_LABELS, 'contact.firstName contact.lastName']
    },
    note: 'Cette semaine = les 7 prochains jours.'
  },
  {
    id: 'bien-019',
    module: 'biens_mandats',
    type: 'compte',
    question: 'combien de visites effectuées ce mois ci ?',
    permission: VIEW,
    oracle: { kind: 'count', model: 'PropertyVisit', where: { status: 'DONE', scheduledAt: THIS_MONTH } }
  },
  {
    id: 'bien-020',
    module: 'biens_mandats',
    type: 'liste',
    question: 'qui nest pas venu à sa visite le mois passé ?',
    permission: VIEW,
    oracle: {
      kind: 'list',
      model: 'PropertyVisit',
      where: { status: 'NO_SHOW', scheduledAt: { gte: '$lastMonthStart', lt: '$monthStart' } },
      labels: [...CHILD_LABELS, 'contact.firstName contact.lastName']
    }
  },
  {
    id: 'bien-021',
    module: 'biens_mandats',
    type: 'croisement',
    question: 'les biens dispo qui ont eu aucune visite',
    permission: VIEW,
    oracle: {
      kind: 'list',
      model: 'Property',
      where: { status: 'AVAILABLE', visits: { none: { tenantId: '$tenantId' } } },
      labels: PROPERTY_LABELS
    }
  },
  {
    id: 'bien-022',
    module: 'biens_mandats',
    type: 'detail',
    question: 'programme une visite demain pour {bien}',
    permission: 'PROPERTIES_VISITS_SCHEDULE',
    params: { bien: someProperty },
    criteria: { anyOf: ['visite'] },
    counterQuestionAllowed: true,
    note: 'Demande d’écriture : demander l’heure et le visiteur est normal.'
  }
];
