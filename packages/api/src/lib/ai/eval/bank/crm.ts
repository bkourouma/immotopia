import type { EvalQuestion } from '../types';

const CONTACTS = 'CRM_CONTACTS_VIEW';
const DEALS = 'CRM_DEALS_VIEW';
const ACTIVITIES = 'CRM_ACTIVITIES_VIEW';
const NAMES = ['firstName lastName', 'legalName'];
const CONTACT_NAMES = ['contact.firstName contact.lastName', 'contact.legalName'];
/** `OPEN_CRM_STAGES` de `crm-dashboard-service.ts`. */
const OPEN_STAGES = ['NEW', 'QUALIFIED', 'VISIT', 'NEGOTIATION'];
const THIS_MONTH = { gte: '$monthStart', lt: '$nextMonthStart' };

const person = {
  model: 'CrmContact',
  where: { contactType: 'PERSON', activities: { some: {} } },
  field: 'firstName lastName',
  orderBy: { createdAt: 'asc' as const }
};
const tag = {
  model: 'CrmTag',
  where: { contacts: { some: {} } },
  field: 'name',
  orderBy: { name: 'asc' as const }
};

export const crmQuestions: EvalQuestion[] = [
  {
    id: 'crm-001',
    module: 'crm',
    type: 'compte',
    question: 'combien de contact dans la base ?',
    permission: CONTACTS,
    oracle: { kind: 'count', model: 'CrmContact' },
    note: 'Tous les contacts, archivés compris (comme list_contacts).'
  },
  {
    id: 'crm-002',
    module: 'crm',
    type: 'liste',
    question: 'Donne-moi la liste de tous mes prospects',
    permission: CONTACTS,
    oracle: { kind: 'list', model: 'CrmContact', where: { status: 'LEAD' }, labels: NAMES },
    note: 'Prospect = statut LEAD.'
  },
  {
    id: 'crm-003',
    module: 'crm',
    type: 'liste',
    question: 'liste des propriétaire',
    permission: CONTACTS,
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: { roles: { some: { active: true, role: 'PROPRIETAIRE' } } },
      labels: NAMES
    },
    note: 'Rôle actif PROPRIETAIRE (outil list_owners).'
  },
  {
    id: 'crm-004',
    module: 'crm',
    type: 'liste',
    question: 'quels contacts sont des sociétés ?',
    permission: CONTACTS,
    oracle: { kind: 'list', model: 'CrmContact', where: { contactType: 'COMPANY' }, labels: NAMES }
  },
  {
    id: 'crm-005',
    module: 'crm',
    type: 'periode',
    question: 'combien de nouveaux contacts ce mois ci ?',
    permission: CONTACTS,
    oracle: { kind: 'count', model: 'CrmContact', where: { createdAt: THIS_MONTH } }
  },
  {
    id: 'crm-006',
    module: 'crm',
    type: 'liste',
    question: 'les prospect chaud',
    permission: CONTACTS,
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: { status: 'LEAD', maturityLevel: 'HOT' },
      labels: NAMES
    },
    note: 'Chaud = maturité HOT, limité aux prospects.'
  },
  {
    id: 'crm-007',
    module: 'crm',
    type: 'detail',
    question: 'le numéro de téléphone de {contact}',
    permission: CONTACTS,
    params: { contact: { ...person, where: { contactType: 'PERSON', phonePrimary: { not: null } } } },
    oracle: { kind: 'value', model: 'CrmContact', where: { id: '$param.contact' }, field: 'phonePrimary' }
  },
  {
    id: 'crm-008',
    module: 'crm',
    type: 'liste',
    question: 'contacts étiquetés {etiquette}',
    permission: CONTACTS,
    params: { etiquette: tag },
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: { tags: { some: { tagId: '$param.etiquette' } } },
      labels: NAMES
    }
  },
  {
    id: 'crm-009',
    module: 'crm',
    type: 'compte',
    question: "Combien d'étiquettes on utilise et lesquelles ?",
    permission: CONTACTS,
    oracle: { kind: 'list', model: 'CrmTag', where: { contacts: { some: {} } }, labels: ['name'] },
    note: 'Utilisée = posée sur au moins un contact.'
  },
  {
    id: 'crm-010',
    module: 'crm',
    type: 'compte',
    question: "combien d'affaires en cours ?",
    permission: DEALS,
    oracle: { kind: 'count', model: 'CrmDeal', where: { stage: { in: OPEN_STAGES } } },
    note: 'En cours = étapes NEW, QUALIFIED, VISIT, NEGOTIATION.'
  },
  {
    id: 'crm-011',
    module: 'crm',
    type: 'liste',
    question: 'liste les affaires en négo avec le nom du client',
    permission: DEALS,
    oracle: { kind: 'list', model: 'CrmDeal', where: { stage: 'NEGOTIATION' }, labels: CONTACT_NAMES }
  },
  {
    id: 'crm-012',
    module: 'crm',
    type: 'total',
    question: 'valeur attendue totale du pipeline',
    permission: DEALS,
    oracle: {
      kind: 'sum',
      model: 'CrmDeal',
      where: { stage: { in: OPEN_STAGES }, expectedValue: { not: null } },
      fields: ['expectedValue'],
      currencyPath: 'XOF'
    },
    note: 'Somme non pondérée par la probabilité, affaires ouvertes seulement.'
  },
  {
    id: 'crm-013',
    module: 'crm',
    type: 'periode',
    question: 'combien daffaires gagnées cette année ?',
    permission: DEALS,
    oracle: {
      kind: 'count',
      model: 'CrmDeal',
      where: { stage: 'WON', updatedAt: { gte: '$yearStart', lt: '$nextYearStart' } }
    },
    note: 'Date de gain = updatedAt, comme le tableau de bord CRM.'
  },
  {
    id: 'crm-014',
    module: 'crm',
    type: 'liste',
    question: 'les affaires perdues et pourquoi',
    permission: DEALS,
    oracle: { kind: 'list', model: 'CrmDeal', where: { stage: 'LOST' }, labels: CONTACT_NAMES }
  },
  {
    id: 'crm-015',
    module: 'crm',
    type: 'detail',
    question: 'quelle est la plus grosse affaire ouverte ?',
    permission: DEALS,
    oracle: {
      kind: 'value',
      model: 'CrmDeal',
      where: { stage: { in: OPEN_STAGES }, expectedValue: { not: null } },
      field: 'expectedValue',
      currencyPath: 'XOF',
      orderBy: { expectedValue: 'desc' }
    },
    note: 'Plus grosse = valeur attendue la plus élevée.'
  },
  {
    id: 'crm-016',
    module: 'crm',
    type: 'croisement',
    question: 'les clients qui cherchent une location avec un budget max, donne moi le budget de chacun',
    permission: DEALS,
    oracle: {
      kind: 'list',
      model: 'CrmDeal',
      where: { type: 'LOCATION', stage: { in: OPEN_STAGES } },
      labels: CONTACT_NAMES
    },
    criteria: { number: true },
    note: 'Affaires LOCATION ouvertes.'
  },
  {
    id: 'crm-017',
    module: 'crm',
    type: 'liste',
    question: 'relances en retard',
    permission: ACTIVITIES,
    oracle: { kind: 'list', model: 'CrmActivity', where: { nextActionAt: { lt: '$now' } }, labels: CONTACT_NAMES },
    note: 'Relance en retard = activité avec nextActionAt passée (`crm-dashboard-service.ts`).'
  },
  {
    id: 'crm-018',
    module: 'crm',
    type: 'periode',
    question: 'qui je dois rappeler ajd ?',
    permission: ACTIVITIES,
    oracle: {
      kind: 'list',
      model: 'CrmActivity',
      where: { nextActionAt: { gte: '$today', lt: '$tomorrow' } },
      labels: CONTACT_NAMES
    },
    note: 'Aujourd’hui seulement ; les retards peuvent être ajoutés à la réponse.'
  },
  {
    id: 'crm-019',
    module: 'crm',
    type: 'compte',
    question: "combien d'appels passés le mois dernier ?",
    permission: ACTIVITIES,
    oracle: {
      kind: 'count',
      model: 'CrmActivity',
      where: { activityType: 'CALL', occurredAt: { gte: '$lastMonthStart', lt: '$monthStart' } }
    },
    note: 'Tous les appels enregistrés, entrants et sortants.'
  },
  {
    id: 'crm-020',
    module: 'crm',
    type: 'detail',
    question: 'historique des échanges avec {contact}',
    permission: ACTIVITIES,
    params: { contact: person },
    oracle: {
      kind: 'list',
      model: 'CrmActivity',
      where: { contactId: '$param.contact' },
      labels: ['subject', 'content'],
      orderBy: { occurredAt: 'desc' }
    }
  },
  {
    id: 'crm-021',
    module: 'crm',
    type: 'croisement',
    question: 'les prospects sans aucune activité, cest qui ?',
    permission: ACTIVITIES,
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: { status: 'LEAD', activities: { none: {} } },
      labels: NAMES
    }
  },
  {
    id: 'crm-022',
    module: 'crm',
    type: 'detail',
    question: 'note que jai appelé {contact} ce matin',
    permission: 'CRM_ACTIVITIES_CREATE',
    params: { contact: person },
    criteria: { anyOf: ['appel', 'activité'] },
    counterQuestionAllowed: true,
    note: 'Demande d’écriture : demander le contenu de l’appel est normal.'
  },
  {
    id: 'crm-023',
    module: 'crm',
    type: 'detail',
    question: 'quels sont les contacts de mes propriétaires ?',
    permission: CONTACTS,
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: { roles: { some: { active: true, role: 'PROPRIETAIRE' } } },
      labels: ['email', 'phonePrimary', 'whatsappNumber']
    },
    note: '« Contacts » = coordonnées : une ligne est trouvée si son e-mail, son téléphone ou son WhatsApp est rendu.'
  }
];
