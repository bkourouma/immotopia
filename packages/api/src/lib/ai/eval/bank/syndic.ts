import type { EvalParam, EvalQuestion } from '../types';

/**
 * Syndic. Les copropriétés en liquidation sont exclues : l'assistant les masque
 * (`search-entities.ts`, `assertSyndicateTenantOwnership`).
 */
const MODULE = 'syndic' as const;
const permission = 'SYNDIC_VIEW';
const tenantPath = 'syndicate.tenantId';
const notLiquidated = { status: { not: 'IN_LIQUIDATION' } };
const live = { syndicate: notLiquidated };
/** Impayé : non soldé, échéance passée, montant positif (`lib/syndics/queries.ts`, BUG-050). */
const overdue = { status: { not: 'PAID' }, dueDate: { lt: '$now' }, amount: { gt: 0 } };
const openIncident = { status: { in: ['REPORTED', 'ASSIGNED', 'IN_PROGRESS'] } };

const residence: EvalParam = {
  model: 'Syndicate',
  field: 'name',
  where: { ...notLiquidated, lots: { some: {} } },
  orderBy: { name: 'asc' }
};
const residenceWithCalls: EvalParam = { ...residence, where: { ...notLiquidated, chargeCalls: { some: {} } } };

export const syndicQuestions: EvalQuestion[] = [
  {
    id: 'syn-001',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'Donne moi la liste de toutes les copros qu’on gère',
    oracle: { kind: 'list', model: 'Syndicate', where: notLiquidated, labels: ['name'], orderBy: { name: 'asc' } }
  },
  {
    id: 'syn-002',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'cb de coproprietes on a en tout ?',
    oracle: { kind: 'count', model: 'Syndicate', where: notLiquidated }
  },
  {
    id: 'syn-003',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'Liste des lots de la résidence {residence}',
    params: { residence },
    oracle: { kind: 'count', model: 'SyndicateLot', tenantPath, where: { syndicateId: '$param.residence' } },
    criteria: { artifact: 'table' },
    note: 'Numéros de lot trop courts pour servir de libellés : on juge le total annoncé et la présence d’un tableau.'
  },
  {
    id: 'syn-004',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'Combien de lots au total dans toutes nos copros ?',
    oracle: { kind: 'count', model: 'SyndicateLot', tenantPath, where: live }
  },
  {
    id: 'syn-005',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'liste complete des coproprietaires',
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: {
        OR: [
          { roles: { some: { active: true, role: { in: ['COPROPRIETAIRE', 'COOWNER'] } } } },
          { lotOwnerProfiles: { some: { isActive: true } } }
        ]
      },
      labels: ['firstName lastName', 'lastName', 'legalName'],
      orderBy: { lastName: 'asc' }
    },
    note: 'Même règle que list_co_owners : rôle actif de copropriétaire ou lot possédé par un profil actif.'
  },
  {
    id: 'syn-006',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'qui doit ses charges ?',
    oracle: {
      kind: 'list',
      model: 'CrmContact',
      where: {
        OR: [
          { syndicateLotsAsOwner: { some: { syndicate: notLiquidated, charges: { some: overdue } } } },
          {
            lotOwnerProfiles: {
              some: { isActive: true, lot: { syndicate: notLiquidated, charges: { some: overdue } } }
            }
          }
        ]
      },
      labels: ['firstName lastName', 'lastName', 'legalName'],
      orderBy: { lastName: 'asc' }
    },
    note: '« Doit » = appel échu non soldé (un appel pas encore échu n’est pas compté).'
  },
  {
    id: 'syn-007',
    module: MODULE,
    type: 'total',
    permission,
    question: 'les impayés copro ça fait combien au total ?',
    oracle: {
      kind: 'sum',
      model: 'ChargeCall',
      tenantPath,
      where: { ...overdue, ...live },
      fields: ['amount'],
      minus: ['allocations.amount']
    },
    note: 'Reste à payer des appels échus : montant moins affectations (`charge-allocation.ts` paidFromAllocations).'
  },
  {
    id: 'syn-008',
    module: MODULE,
    type: 'compte',
    permission,
    question: "Il y a combien d'appels de charges en retard ?",
    oracle: { kind: 'count', model: 'ChargeCall', tenantPath, where: { ...overdue, ...live } }
  },
  {
    id: 'syn-009',
    module: MODULE,
    type: 'total',
    permission,
    question: 'Total des charges appelées cette année, toutes résidences confondues',
    oracle: {
      kind: 'sum',
      model: 'ChargeCall',
      tenantPath,
      where: { dueDate: { gte: '$yearStart', lt: '$nextYearStart' }, ...live },
      fields: ['amount']
    },
    note: 'Année = date d’échéance, comme syndicate_charges.'
  },
  {
    id: 'syn-010',
    module: MODULE,
    type: 'periode',
    permission,
    question: 'combien on a encaisser en charges de copro ce mois ci ?',
    oracle: {
      kind: 'sum',
      model: 'ChargePayment',
      tenantPath: 'lot.syndicate.tenantId',
      where: { paidAt: { gte: '$monthStart', lt: '$nextMonthStart' }, lot: { syndicate: notLiquidated } },
      fields: ['amount'],
      currencyPath: 'chargeCall.currency'
    },
    note: 'Encaissé = paiements datés du mois, avances non affectées comprises.'
  },
  {
    id: 'syn-011',
    module: MODULE,
    type: 'detail',
    permission,
    question: 'Où en sont les appels de charges de {residence} ?',
    params: { residence: residenceWithCalls },
    criteria: { artifact: 'table', number: true, tools: ['syndicate_charges'] },
    note: 'Année non précisée : l’assistant doit prendre l’année en cours et l’annoncer.'
  },
  {
    id: 'syn-012',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les AG prevues, c’est quand ?',
    oracle: {
      kind: 'list',
      model: 'GeneralMeeting',
      tenantPath,
      where: { status: 'PLANNED', scheduledAt: { gte: '$today' }, ...live },
      labels: ['syndicate.name'],
      orderBy: { scheduledAt: 'asc' }
    },
    note: '« Prévues » = statut PLANNED et date à venir.'
  },
  {
    id: 'syn-013',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'Combien d’assemblées générales cette année ?',
    oracle: {
      kind: 'count',
      model: 'GeneralMeeting',
      tenantPath,
      where: { scheduledAt: { gte: '$yearStart', lt: '$nextYearStart' }, status: { not: 'CANCELLED' }, ...live }
    },
    note: 'AG annulées exclues ; année = date prévue.'
  },
  {
    id: 'syn-014',
    module: MODULE,
    type: 'total',
    permission,
    question: 'Montant total des budgets de copro de l’année',
    oracle: {
      kind: 'sum',
      model: 'SyndicateBudget',
      tenantPath,
      where: { fiscalYear: '$year', ...live },
      fields: ['totalAmount']
    },
    note: 'Tous statuts, brouillons compris (aucun statut demandé).'
  },
  {
    id: 'syn-015',
    module: MODULE,
    type: 'croisement',
    permission,
    question: 'budget prevu vs depensé pour {residence}',
    params: { residence: { ...residence, where: { ...notLiquidated, budgets: { some: {} } } } },
    criteria: { artifact: 'table', number: true, tools: ['syndicate_budget'] },
    note: 'Le réalisé est calculé par `budget-actuals.ts` : pas d’oracle Prisma.'
  },
  {
    id: 'syn-016',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les fonds de chaque copro et leur solde',
    oracle: { kind: 'list', model: 'SyndicateFund', tenantPath, where: live, labels: ['name'] },
    criteria: { number: true }
  },
  {
    id: 'syn-017',
    module: MODULE,
    type: 'total',
    permission,
    question: "combien d'argent il y a dans les fonds des copros ?",
    oracle: { kind: 'sum', model: 'SyndicateFund', tenantPath, where: live, fields: ['balance'] }
  },
  {
    id: 'syn-018',
    module: MODULE,
    type: 'compte',
    permission,
    question: 'Combien d’incidents pas encore résolus dans les résidences ?',
    oracle: { kind: 'count', model: 'SyndicateIncident', tenantPath, where: { ...openIncident, ...live } },
    note: 'Non résolu = REPORTED, ASSIGNED ou IN_PROGRESS.'
  },
  {
    id: 'syn-019',
    module: MODULE,
    type: 'liste',
    permission,
    question: 'les incident critiques ou urgents encore ouverts',
    oracle: {
      kind: 'list',
      model: 'SyndicateIncident',
      tenantPath,
      where: { ...openIncident, urgency: { in: ['HIGH', 'CRITICAL'] }, ...live },
      labels: ['description', 'syndicate.name']
    },
    note: '« Urgents » = urgence HIGH ou CRITICAL.'
  },
  {
    id: 'syn-020',
    module: MODULE,
    type: 'periode',
    permission,
    question: 'incidents signalés depuis 30 jours',
    oracle: {
      kind: 'count',
      model: 'SyndicateIncident',
      tenantPath,
      where: { reportedAt: { gte: '$30DaysAgo' }, ...live }
    }
  },
  {
    id: 'syn-021',
    module: MODULE,
    type: 'detail',
    permission,
    question: 'la prochaine AG c’est pour quelle résidence ?',
    oracle: {
      kind: 'value',
      model: 'GeneralMeeting',
      tenantPath,
      where: { status: 'PLANNED', scheduledAt: { gte: '$today' }, ...live },
      field: 'syndicate.name',
      orderBy: { scheduledAt: 'asc' }
    }
  },
  {
    id: 'syn-022',
    module: MODULE,
    type: 'detail',
    permission: 'SYNDIC_EDIT',
    question: 'Fais un appel de charges pour la residence {residence}',
    params: { residence },
    criteria: { anyOf: ['montant', 'période', 'échéance', 'confirm', 'budget'] },
    counterQuestionAllowed: true,
    note: 'Écriture : demander montant, période et échéance est attendu.'
  }
];
